//! Commands that connect an element with a state, made of the other code commands.

use oxc::ast::AstType;

use super::error::CodeError;
use super::model::{CodeAction, SymbolKind, Turn};
use super::outline::{component, entries, find};
use super::plan::{File, valid_name};
use super::syntax::{Element, encloses};
use crate::edit::Change;
use crate::error::EditError;
use crate::parse::Range;
use crate::print::quote_for;

pub fn steps(file: &File, node: usize, action: &CodeAction) -> Result<Vec<CodeAction>, CodeError> {
    let element = file.element(node)?;
    let owner = owner(file, element.range)?;
    let set = |id: &String, name: &String, code: String| CodeAction::SetAttribute {
        id: id.clone(),
        name: name.clone(),
        code,
    };
    match action {
        CodeAction::ConnectState {
            id,
            name,
            init,
            value,
            event,
            sets,
            reads,
        } => {
            let changes = |state: &str| match (sets, reads) {
                (None, None) => setter_of(state),
                (Some(value), _) => format!("() => {}({value})", setter_of(state)),
                (_, Some(path)) => format!("(event) => {}(event.{path})", setter_of(state)),
            };
            // One that this module connected can get another state.
            let shown = code(file, element, value);
            let before = shown.filter(|state| {
                code(file, element, event).is_some_and(|text| unbroken(text) == changes(state))
            });
            if before.is_none()
                && (!is_free(file, element, value) || !is_idle(file, element, event))
            {
                return Err(CodeError::UnsupportedTarget(
                    "This is connected to something in the code already.",
                ));
            }
            let mut steps = Vec::new();
            match init {
                Some(init) => {
                    if matches!(file.use_state(), Err(CodeError::MissingImport(_))) {
                        steps.push(CodeAction::AddImport {
                            module: "react".into(),
                            name: "useState".into(),
                            alias: None,
                            type_only: false,
                        });
                    }
                    steps.push(CodeAction::AddState {
                        component: owner.clone(),
                        name: name.clone(),
                        setter: None,
                        value_type: None,
                        init: Some(init.clone()),
                    });
                }
                None => {
                    if !is_state(file, &owner, name) {
                        return Err(CodeError::UnknownSymbol(format!("{owner}.{name}")));
                    }
                }
            }
            steps.push(set(id, value, name.clone()));
            steps.push(set(id, event, changes(name)));
            // Nobody may use the one it had any more.
            if let Some(before) = before.filter(|before| before != name)
                && is_state(file, &owner, before)
            {
                steps.push(CodeAction::RemoveDeclaration {
                    symbol: format!("{owner}.{before}"),
                });
            }
            Ok(steps)
        }
        CodeAction::ConnectEvent {
            id,
            event,
            state,
            to,
            href,
        } => {
            if !is_idle(file, element, event) && !turns(file, &owner, element, event) {
                return Err(CodeError::UnsupportedTarget(
                    "This does something else in the code already.",
                ));
            }
            let (state, to) = match (state, to, href) {
                (None, None, None) => {
                    return Ok(vec![CodeAction::RemoveAttribute {
                        id: id.clone(),
                        name: event.clone(),
                    }]);
                }
                (None, None, Some(href)) => return Ok(vec![set(id, event, visit(href)?)]),
                (Some(state), Some(to), None) => (state, to),
                _ => {
                    return Err(CodeError::UnsupportedTarget(
                        "Name a state and what happens to it, or an address, or neither.",
                    ));
                }
            };
            let entry = find(file.syntax, &format!("{owner}.{state}"))?;
            let names = entry.item(file.syntax).map(|item| item.names.as_slice());
            let setter = match names {
                Some([value, setter]) if entry.kind == SymbolKind::State && value == state => {
                    setter
                }
                _ => return Err(CodeError::UnknownSymbol(format!("{owner}.{state}"))),
            };
            Ok(vec![set(id, event, call(setter, *to))])
        }
        _ => Err(EditError::UnknownNode.into()),
    }
}

/// Whether a component has a state whose names are those that this module would give it.
fn is_state(file: &File, owner: &str, name: &str) -> bool {
    find(file.syntax, &format!("{owner}.{name}")).is_ok_and(|entry| {
        let item = entry.item(file.syntax);
        entry.kind == SymbolKind::State
            && item.is_some_and(|i| i.names == [name.to_owned(), setter_of(name)])
    })
}

/// The changes that give the state behind an attribute another name. None where a name means
/// something else in the component as well, or where it is not up to this module.
pub fn renamed(
    file: &File,
    node: usize,
    value: &str,
    name: &str,
) -> Result<Vec<Change>, CodeError> {
    valid_name(name)?;
    let element = file.element(node)?;
    let Some(before) = code(file, element, value) else {
        return Ok(Vec::new());
    };
    let owner = owner(file, element.range)?;
    if before == name || !is_state(file, &owner, before) {
        return Ok(Vec::new());
    }
    let entry = find(file.syntax, &format!("{owner}.{before}"))?;
    let (Some(item), Some(around)) = (entry.item(file.syntax), file.syntax.items.get(entry.owner))
    else {
        return Ok(Vec::new());
    };
    let names = [
        (before.to_owned(), name.to_owned()),
        (setter_of(before), setter_of(name)),
    ];
    let every = || file.syntax.references.iter().chain(&file.syntax.bindings);
    // A new name must be new in the whole file, and an old one must have no other meaning.
    let taken = every().any(|(n, _)| names.iter().any(|(_, new)| n == new));
    let shadowed = file.syntax.bindings.iter().any(|(n, at)| {
        names.iter().any(|(old, _)| n == old)
            && around.range.contains(*at)
            && !item.range.contains(*at)
    });
    if taken || shadowed {
        return Ok(Vec::new());
    }
    let mut changes: Vec<Change> = every()
        .filter(|(_, at)| around.range.contains(*at))
        .filter_map(|(n, at)| {
            let (old, new) = names.iter().find(|(old, _)| old == n)?;
            let range = Range {
                start: *at,
                end: at + old.len(),
            };
            // `{ open }` stands for both names.
            let short = file
                .syntax
                .nodes
                .iter()
                .any(|(kind, r)| *kind == AstType::ObjectProperty && *r == range);
            let text = if short {
                format!("{old}: {new}")
            } else {
                new.clone()
            };
            Some(Change { range, text })
        })
        .collect();
    changes.sort_by_key(|c| c.range.start);
    changes.dedup_by_key(|c| c.range.start);
    Ok(changes)
}

/// The same name that [`File::add_state`] gives it.
fn setter_of(state: &str) -> String {
    let mut rest = state.chars();
    let first: String = rest
        .next()
        .map(char::to_uppercase)
        .into_iter()
        .flatten()
        .collect();
    format!("set{first}{}", rest.as_str())
}

fn call(setter: &str, to: Turn) -> String {
    match to {
        Turn::On => format!("() => {setter}(true)"),
        Turn::Off => format!("() => {setter}(false)"),
        // The settings of the project decide whether the parentheses stay.
        Turn::Toggle => format!("() => {setter}((value) => !value)"),
    }
}

const VISIT: (&str, &str) = ("() => window.location.assign(", ")");

/// An address that is a path or for a web page, a mail or a call, and never code.
fn visit(href: &str) -> Result<String, CodeError> {
    let scheme = href
        .split(['/', '?', '#'])
        .next()
        .and_then(|start| start.split_once(':'))
        .map(|(scheme, _)| scheme.to_ascii_lowercase());
    let known = scheme.is_none_or(|s| ["http", "https", "mailto", "tel"].contains(&s.as_str()));
    let plain = !href.chars().any(|c| c.is_whitespace() || c.is_control());
    if href.is_empty() || href.len() > 2048 || !known || !plain {
        return Err(CodeError::UnsupportedTarget(
            "Use a path, or an address that starts with https:, mailto: or tel:.",
        ));
    }
    // JSON is a string of JavaScript too.
    let json = || serde_json::to_string(href).map_err(|_| CodeError::InvalidResult);
    let text = match quote_for(href, '"') {
        // Prettier does not escape quotes that need no escape.
        '\'' => format!("'{}'", href.replace('\\', "\\\\").replace('\'', "\\'")),
        _ => json()?,
    };
    Ok(format!("{}{text}{}", VISIT.0, VISIT.1))
}

/// Code with one call as it is written on one line. The layout of a long one has breaks and a comma.
fn unbroken(text: &str) -> String {
    let lines: Vec<&str> = text.lines().map(str::trim).collect();
    let mut joined = String::new();
    for line in lines {
        if joined.ends_with("=>") {
            joined.push(' ');
        }
        if line.starts_with(')') && joined.ends_with(',') {
            joined.pop();
        }
        joined.push_str(line);
    }
    joined
}

/// Whether a text is one string between quotes.
fn is_string(text: &str) -> bool {
    let Some(quote) = text.chars().next().filter(|c| matches!(c, '"' | '\'')) else {
        return false;
    };
    let mut rest = text[1..].chars();
    while let Some(char) = rest.next() {
        match char {
            '\\' => {
                rest.next();
            }
            _ if char == quote => return rest.next().is_none(),
            _ => {}
        }
    }
    false
}

/// The component whose own markup an element is in.
fn owner(file: &File, element: Range) -> Result<String, CodeError> {
    let entry = entries(file.syntax)
        .into_iter()
        .filter(|entry| entry.is_top())
        .find(|entry| encloses(entry.range, element))
        .ok_or(CodeError::UnsupportedTarget("This is not in a component."))?;
    if entry.kind != SymbolKind::Component {
        return Err(CodeError::UnsupportedTarget(
            "Only a function component can have a state. This is something else.",
        ));
    }
    let (_, function) = component(file.syntax, &entry.name)?;
    // A hook in a list or a callback would not run once per render.
    let nested = file.syntax.nodes.iter().any(|(kind, range)| {
        matches!(
            kind,
            AstType::ArrowFunctionExpression | AstType::Function | AstType::Class
        ) && encloses(function.body, *range)
            && *range != function.body
            && encloses(*range, element)
    });
    if nested {
        return Err(CodeError::UnsupportedTarget(
            "This is repeated or made by a function inside the component, so one state would not do. Connect it in code.",
        ));
    }
    Ok(entry.name)
}

fn attribute<'e>(
    element: &'e Element,
    name: &str,
) -> Option<&'e (Option<String>, Range, Option<Range>)> {
    element
        .attributes
        .iter()
        .find(|(key, ..)| key.as_deref() == Some(name))
}

/// Without the braces and white space around it.
fn code<'s>(file: &File<'s>, element: &Element, name: &str) -> Option<&'s str> {
    let (.., value) = attribute(element, name)?;
    let text = value.map_or("true", |range| range.of(file.source)).trim();
    let inner = text.strip_prefix('{').and_then(|t| t.strip_suffix('}'));
    Some(inner.unwrap_or(text).trim())
}

/// Whether an attribute is missing or only has a fixed value.
fn is_free(file: &File, element: &Element, name: &str) -> bool {
    code(file, element, name).is_none_or(|text| {
        let quoted = |mark: char| {
            text.len() > 1
                && text.starts_with(mark)
                && text.ends_with(mark)
                && !text[1..text.len() - 1].contains(mark)
        };
        ["true", "false", "null", "undefined"].contains(&text)
            || text.parse::<f64>().is_ok()
            || quoted('"')
            || quoted('\'')
    })
}

/// Whether a handler is missing or an empty function.
fn is_idle(file: &File, element: &Element, name: &str) -> bool {
    code(file, element, name).is_none_or(|text| {
        let text: String = text.chars().filter(|c| !c.is_whitespace()).collect();
        let Some((parameters, body)) = text.split_once("=>") else {
            return text == "undefined";
        };
        let simple = parameters
            .trim_start_matches('(')
            .trim_end_matches(')')
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, '_' | '$' | ','));
        simple && ["{}", "undefined", "null", "void0"].contains(&body)
    })
}

/// Whether a handler is one that this module writes.
fn turns(file: &File, owner: &str, element: &Element, name: &str) -> bool {
    let Some(text) = code(file, element, name) else {
        return false;
    };
    let text = unbroken(text).replace("(value => !value)", "((value) => !value)");
    let visits = text
        .strip_prefix(VISIT.0)
        .and_then(|t| t.strip_suffix(VISIT.1))
        .is_some_and(is_string);
    if visits {
        return true;
    }
    entries(file.syntax)
        .iter()
        .filter(|e| e.kind == SymbolKind::State && e.name.starts_with(&format!("{owner}.")))
        .filter_map(|e| e.item(file.syntax)?.names.get(1))
        .any(|setter| {
            [Turn::On, Turn::Off, Turn::Toggle]
                .iter()
                .any(|to| call(setter, *to) == text)
        })
}
