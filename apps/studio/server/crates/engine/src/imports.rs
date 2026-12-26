//! Imports that the engine writes itself and takes back. `imports.ts` has the same rules.

use oxc::ast::ast::*;
use oxc::ast_visit::{Visit, walk};
use oxc::span::GetSpan;
use std::collections::HashSet;

use crate::edit::{Change, after_on_line, before_on_line, newline, starts_line};
use crate::parse::{Import, Range};
use crate::print::is_blank;
use crate::style::Style;

/// Every name that the code outside of the imports uses.
#[derive(Default)]
pub struct Used(pub HashSet<String>);

impl<'a> Visit<'a> for Used {
    fn visit_import_declaration(&mut self, _: &ImportDeclaration<'a>) {}

    fn visit_identifier_reference(&mut self, it: &IdentifierReference<'a>) {
        self.0.insert(it.name.to_string());
    }

    fn visit_binding_identifier(&mut self, it: &BindingIdentifier<'a>) {
        self.0.insert(it.name.to_string());
    }

    fn visit_export_specifier(&mut self, it: &ExportSpecifier<'a>) {
        if let ModuleExportName::IdentifierReference(local) = &it.local {
            self.0.insert(local.name.to_string());
        }
    }

    fn visit_program(&mut self, it: &Program<'a>) {
        walk::walk_program(self, it);
    }
}

/// What stands above the code, where a new import goes.
#[derive(Debug, Default)]
pub struct Head {
    /// The last import and the module it names.
    import: Option<(Range, Range)>,
    directive: Option<Range>,
}

impl Head {
    pub fn read(program: &Program) -> Self {
        let mut imports = program.body.iter().filter_map(|s| match s {
            Statement::ImportDeclaration(it) => Some((it.span.into(), it.source.span().into())),
            _ => None,
        });
        Self {
            import: imports.next_back(),
            directive: program.directives.last().map(|d| d.span.into()),
        }
    }
}

/// The names in braces, one per line.
pub fn spread(source: &str, names: &[&str], style: &Style) -> String {
    let (newline, unit) = (newline(source), style.deeper("", source));
    let lines: Vec<_> = (names.iter())
        .map(|name| format!("{newline}{unit}{name}"))
        .collect();
    format!("{{{}{}{newline}}}", lines.join(","), style.comma)
}

pub fn joined(names: &[&str], style: &Style) -> String {
    format!("{{{0}{1}{0}}}", style.pad, names.join(", "))
}

/// Where the braces of an import are.
fn list_of(source: &str, import: &Import) -> Option<Range> {
    let (first, last) = (import.names.first()?.range, import.names.last()?.range);
    Some(Range {
        start: source.get(..first.start)?.rfind('{')?,
        end: last.end + source.get(last.end..)?.find('}')? + 1,
    })
}

/// The columns of the line of an import with something else in place of its names.
fn line_with(source: &str, list: Range, text: &str, style: &Style) -> usize {
    let tail = after_on_line(source, list.end);
    let head = before_on_line(source, list.start);
    style.columns(&format!(
        "{head}{text}{}",
        tail.strip_suffix('\r').unwrap_or(tail)
    ))
}

/// Adds names after the last one, repeating the spacing in front of it so that one name per line
/// stays that way. They get lines of their own if one line has no room for them.
pub fn extend(source: &str, import: &Import, names: &[&str], style: &Style) -> Option<Change> {
    let last = import.names.last()?.range;
    let before = source.get(..last.start)?;
    let space = &before[before.trim_end_matches(crate::print::is_space).len()..];
    let separator = match space.rfind('\n') {
        Some(newline) => {
            let start = newline - usize::from(space[..newline].ends_with('\r'));
            &space[start..]
        }
        None if import.names.len() > 1 => space,
        None => " ",
    };
    let text: String = (names.iter())
        .map(|name| format!(",{separator}{name}"))
        .collect();
    let added = Change::insert(last.end, text);
    let list = list_of(source, import)?;
    let text = list.of(source);
    let old = line_with(source, list, text, style);
    let is_plain = !text.contains(['\n']) && !text.contains("//") && !text.contains("/*");
    if !is_plain
        || old > style.width
        || old.saturating_add(style.columns(&added.text)) <= style.width
    {
        return Some(added);
    }
    let mut all: Vec<&str> = import.names.iter().map(|n| n.range.of(source)).collect();
    all.extend(names);
    Some(Change {
        range: list,
        text: spread(source, &all, style),
    })
}

/// Where the comments at the top end that are not about the first statement.
fn top_of(source: &str) -> usize {
    let mut at = if source.starts_with('\u{feff}') { 3 } else { 0 };
    let blank = |text: &str| -> Option<usize> {
        let rest = text.trim_start_matches([' ', '\t', '\r']);
        rest.starts_with('\n').then(|| text.len() - rest.len() + 1)
    };
    let comment = |text: &str| -> Option<usize> {
        let rest = text.trim_start_matches(crate::print::is_space);
        let start = text.len() - rest.len();
        let end = if rest.starts_with("//") || rest.starts_with("#!") {
            rest.find('\n')?
        } else if rest.starts_with("/*") {
            2 + rest.get(2..)?.find("*/")? + 2
        } else {
            return None;
        };
        let end = start + end;
        let first = end + blank(text.get(end..)?)?;
        Some(first + blank(text.get(first..)?)?)
    };
    while let Some(length) = source.get(at..).and_then(comment) {
        at += length;
    }
    at
}

/// Whether the statements of a file end with a semicolon.
pub fn has_semicolons(source: &str, head: &Head, style: &Style) -> bool {
    match head.import {
        Some((range, _)) => range.of(source).ends_with(';'),
        None => style.semi.unwrap_or_else(|| {
            source.split('\n').any(|line| {
                line.strip_suffix('\r')
                    .unwrap_or(line)
                    .trim_end_matches([' ', '\t'])
                    .ends_with(';')
            })
        }),
    }
}

/// What a new import brings.
pub enum Clause<'a> {
    Default(&'a str),
    Names(&'a [&'a str]),
}

/// An import of its own, for a file without one that could take the names.
pub fn create(source: &str, head: &Head, module: &str, clause: Clause, style: &Style) -> Change {
    let newline = newline(source);
    let last = head.import;
    let like = match (last, head.directive) {
        (Some((_, module)), _) => module.of(source),
        (None, Some(directive)) => directive.of(source),
        _ => "\"",
    };
    let quote = if like.starts_with('\'') { '\'' } else { '"' };
    let end = if has_semicolons(source, head, style) {
        ";"
    } else {
        ""
    };
    let line = |list: String| format!("import {list} from {quote}{module}{quote}{end}");
    let code = match clause {
        Clause::Default(name) => line(name.into()),
        Clause::Names(names) => {
            let short = line(joined(names, style));
            if style.columns(&short) > style.width && names.len() > 1 {
                line(spread(source, names, style))
            } else {
                short
            }
        }
    };
    let Some(above) = last.map(|(range, _)| range).or(head.directive) else {
        return Change::insert(top_of(source), format!("{code}{newline}{newline}"));
    };
    let gap = if last.is_some() { "" } else { newline };
    let rest = after_on_line(source, above.end);
    let rest = rest.strip_suffix('\r').unwrap_or(rest);
    let start = rest.trim_start_matches([' ', '\t']);
    let free = start.is_empty() || start.starts_with("//");
    let (at, after) = if free {
        (above.end + rest.len(), "")
    } else {
        (above.end, newline)
    };
    Change::insert(at, format!("{newline}{gap}{code}{after}"))
}

/// The import of types that a file next to this one has.
pub fn types(source: &str, head: &Head, file: &str, names: &[&str], style: &Style) -> String {
    let own = match head.import {
        Some((_, module)) => module.of(source).to_owned(),
        None => style.quoted(""),
    };
    let quote = if own.starts_with('\'') { '\'' } else { '"' };
    let module = file.rsplit('/').next().unwrap_or(file);
    let module = module.strip_suffix(".tsx").unwrap_or(module);
    let end = if has_semicolons(source, head, style) {
        ";"
    } else {
        ""
    };
    let line = |list: String| format!("import type {list} from {quote}./{module}{quote}{end}");
    let short = line(joined(names, style));
    if style.columns(&short) > style.width && names.len() > 1 {
        line(spread(source, names, style))
    } else {
        short
    }
}

/// Takes a whole import away with its line.
pub fn cut(source: &str, import: Range) -> Change {
    let Range { start, mut end } = import;
    let rest = after_on_line(source, end);
    if starts_line(source, start) && is_blank(rest) {
        end = source.len().min(end + rest.len() + 1);
        // Without anything above it, the empty lines after it would be the first of the file.
        if is_blank(source.get(..start).unwrap_or_default()) {
            for line in source.get(end..).unwrap_or_default().split_inclusive('\n') {
                if !line.ends_with('\n') || !is_blank(line) {
                    break;
                }
                end += line.len();
            }
        }
    }
    Change {
        range: Range { start, end },
        text: String::new(),
    }
}

/// Takes a name out of an import, and the import with its last name.
pub fn remove(source: &str, import: &Import, index: usize, style: &Style) -> Option<Change> {
    let list = list_of(source, import)?;
    let gap = |start, end| Change {
        range: Range { start, end },
        text: String::new(),
    };
    if import.names.len() == 1 {
        if let Some(default) = import.default {
            return Some(gap(default, list.end));
        }
        return Some(cut(source, import.range));
    }
    let names: Vec<&str> = import.names.iter().map(|n| n.range.of(source)).collect();
    let mut left = names.clone();
    left.remove(index);
    let fits =
        |names: &[&str]| line_with(source, list, &joined(names, style), style) <= style.width;
    // One name per line, because one line had no room for them.
    if list.of(source) == spread(source, &names, style) && !fits(&names) && fits(&left) {
        return Some(Change {
            range: list,
            text: joined(&left, style),
        });
    }
    let own = import.names.get(index)?.range;
    Some(match import.names.get(index + 1) {
        Some(next) => gap(own.start, next.range.start),
        None => gap(import.names.get(index.checked_sub(1)?)?.range.end, own.end),
    })
}
