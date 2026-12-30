//! Code from the caller, parsed on its own before it gets near the file.

use oxc::ast::ast::{Expression, JSXChild, Statement};
use oxc::span::GetSpan;

use super::error::CodeError;
use super::model::SymbolKind;
use super::syntax::{Export, Function, Item, read, with_program};
use crate::parse::Range;
use crate::print::{is_blank, is_space};

/// Longer code could exhaust the stack of the parser.
pub const LIMIT: usize = 64 * 1024;

#[derive(Debug)]
pub struct Snippet<'t> {
    pub text: &'t str,
    /// Content of template literals, where white space matters.
    templates: Vec<Range>,
}

impl<'t> Snippet<'t> {
    /// Finds the templates after `prefix`, which gives the code the context it needs.
    pub fn new(prefix: &str, text: &'t str, suffix: &str) -> Self {
        let source = [prefix, text, suffix].concat();
        let templates = read(&source).map(|s| s.templates).unwrap_or_default();
        let shifted = templates.into_iter().map(|t| Range {
            start: t.start.saturating_sub(prefix.len()),
            end: t.end.saturating_sub(prefix.len()),
        });
        Self {
            text,
            templates: shifted.collect(),
        }
    }

    /// The text with the indentation and line breaks of the place it goes to.
    ///
    /// Code that already has the indentation, because it was copied from there, stays as it is.
    pub fn indented(&self, indent: &str, newline: &str) -> String {
        let mut lines = Vec::new();
        let mut at = 0;
        for line in self.text.split_inclusive('\n') {
            let content = line.trim_end_matches(['\n', '\r']);
            let fixed = self
                .templates
                .iter()
                .any(|t| t.start <= at && at <= t.end && at > 0);
            lines.push((content, fixed));
            at += line.len();
        }
        let placed = lines
            .iter()
            .skip(1)
            .filter(|(line, fixed)| !fixed && !is_blank(line))
            .all(|(line, _)| line.starts_with(indent));
        let mut result = String::with_capacity(self.text.len() + lines.len() * indent.len());
        for (index, (line, fixed)) in lines.into_iter().enumerate() {
            if index > 0 {
                result += newline;
                if !placed && !fixed && !is_blank(line) {
                    result += indent;
                }
            }
            result += line;
        }
        result
    }
}

fn trim(text: &str) -> Result<&str, CodeError> {
    if text.len() > LIMIT {
        return Err(CodeError::TooComplex);
    }
    Ok(text.trim_matches(is_space))
}

/// What can take the place of what.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Nature {
    Function,
    Class,
    Type,
    Value,
    Import,
    Export,
    Statement,
}

pub fn nature(item: &Item) -> Nature {
    match item.kind {
        SymbolKind::Component | SymbolKind::Function | SymbolKind::Handler => Nature::Function,
        SymbolKind::Class => Nature::Class,
        SymbolKind::Type => Nature::Type,
        SymbolKind::Constant | SymbolKind::Variable | SymbolKind::State | SymbolKind::Hook => {
            Nature::Value
        }
        SymbolKind::Import => Nature::Import,
        SymbolKind::Export => Nature::Export,
        SymbolKind::Statement | SymbolKind::Jsx => Nature::Statement,
    }
}

pub fn matches(a: &Item, b: &Item) -> bool {
    nature(a) == nature(b)
        && a.names == b.names
        && (!a.names.is_empty() || a.label == b.label)
        && a.function.is_some() == b.function.is_some()
}

/// Exactly one statement without `export`.
pub fn statement<'t>(
    text: &'t str,
    expected: &'static str,
) -> Result<(Snippet<'t>, Item), CodeError> {
    let text = trim(text)?;
    let invalid = CodeError::InvalidSnippet(expected);
    // An import exists only at the top level. Everything else is judged as part of a component.
    let top = with_program(text, |p| match p.body.as_slice() {
        [Statement::ImportDeclaration(_)] => Some(true),
        [_] => Some(false),
        _ => None,
    });
    let Some(Some(is_import)) = top else {
        return Err(invalid);
    };
    let mut syntax = read(text).ok_or_else(|| invalid.clone())?;
    if !syntax.directives.is_empty() || syntax.start != 0 {
        return Err(invalid);
    }
    if !is_import {
        // Only a function body tells state, hooks and handlers apart.
        let wrapped = format!("async function _() {{\n{text}\n}}");
        let inner = read(&wrapped)
            .and_then(|s| s.items.into_iter().next())
            .and_then(|i| i.function)
            .map(|f| f.items);
        if let Some(Ok([item])) = inner.map(<[Item; 1]>::try_from) {
            syntax.items = vec![item];
        }
    }
    let item = syntax.items.pop().ok_or_else(|| invalid.clone())?;
    if item.export != Export::No || item.kind == SymbolKind::Export {
        return Err(invalid);
    }
    Ok((
        Snippet {
            text,
            templates: syntax.templates,
        },
        item,
    ))
}

/// The body for `function`: a block, or an expression if the function has one now.
pub fn body<'t>(text: &'t str, function: &Function) -> Result<Snippet<'t>, CodeError> {
    let text = trim(text)?;
    if !function.block && !text.starts_with('{') {
        return expression(text);
    }
    let invalid = CodeError::InvalidSnippet("one block with its braces");
    let prefix = format!(
        "{}function{} _() ",
        if function.is_async { "async " } else { "" },
        if function.generator { "*" } else { "" },
    );
    let source = format!("{prefix}{text}");
    let whole = Range {
        start: prefix.len(),
        end: source.len(),
    };
    let fits = with_program(&source, |p| match p.body.as_slice() {
        [Statement::FunctionDeclaration(it)] => it
            .body
            .as_ref()
            .is_some_and(|body| Range::from(body.span) == whole),
        _ => false,
    });
    if fits != Some(true) {
        return Err(invalid);
    }
    Ok(Snippet::new(&prefix, text, ""))
}

fn parenthesized<'t>(
    text: &'t str,
    expected: &'static str,
    accepts: impl FnOnce(&Expression) -> bool,
) -> Result<Snippet<'t>, CodeError> {
    let text = trim(text)?;
    // The line break keeps a comment at the end from hiding the parenthesis.
    let source = format!("({text}\n)");
    let whole = Range {
        start: 0,
        end: source.len(),
    };
    let inner = Range {
        start: 1,
        end: 1 + text.len(),
    };
    let fits = with_program(&source, |p| {
        let [Statement::ExpressionStatement(it)] = p.body.as_slice() else {
            return false;
        };
        let Expression::ParenthesizedExpression(outer) = &it.expression else {
            return false;
        };
        Range::from(outer.span) == whole
            && Range::from(outer.expression.span()) == inner
            && accepts(&outer.expression)
    });
    if fits != Some(true) {
        return Err(CodeError::InvalidSnippet(expected));
    }
    Ok(Snippet::new("(", text, "\n)"))
}

pub fn expression(text: &str) -> Result<Snippet<'_>, CodeError> {
    parenthesized(text, "one expression", |e| {
        !matches!(e, Expression::SequenceExpression(_))
    })
}

pub fn element(text: &str) -> Result<Snippet<'_>, CodeError> {
    parenthesized(text, "one JSX element", |e| {
        matches!(e, Expression::JSXElement(_))
    })
}

/// One element, or several next to each other, also in a fragment that only holds them together.
pub fn elements(text: &str) -> Result<Snippet<'_>, CodeError> {
    const EXPECTED: &str = "one JSX element, or several next to each other";
    let text = trim(text)?;
    let inner = text.strip_prefix("<>").and_then(|t| t.strip_suffix("</>"));
    let text = inner.map_or(text, |inner| inner.trim_matches(is_space));
    let one = parenthesized(text, EXPECTED, |e| matches!(e, Expression::JSXElement(_)));
    if one.is_ok() {
        return one;
    }
    let source = format!("<>{text}</>");
    let whole = Range {
        start: 0,
        end: source.len(),
    };
    let fits = with_program(&source, |p| {
        let [Statement::ExpressionStatement(it)] = p.body.as_slice() else {
            return false;
        };
        let Expression::JSXFragment(fragment) = &it.expression else {
            return false;
        };
        let is_element = |child: &JSXChild| match child {
            JSXChild::Element(_) => true,
            JSXChild::Text(text) => is_blank(&text.value),
            _ => false,
        };
        let has_element = |c: &JSXChild| matches!(c, JSXChild::Element(_));
        Range::from(fragment.span) == whole
            && fragment.children.iter().all(is_element)
            && fragment.children.iter().any(has_element)
    });
    if fits != Some(true) {
        return Err(CodeError::InvalidSnippet(EXPECTED));
    }
    Ok(Snippet::new("<>", text, "</>"))
}

/// The tags of one element that has no children.
pub fn around(text: &str) -> Result<(&str, &str), CodeError> {
    const EXPECTED: &str = "one JSX element with a closing tag and no children";
    let text = trim(text)?;
    let is_empty = |e: &Expression| matches!(e, Expression::JSXElement(e) if e.children.is_empty());
    parenthesized(text, EXPECTED, is_empty)?;
    let closing = text
        .rfind("</")
        .filter(|at| text.starts_with('<') && text[..*at].ends_with('>'));
    closing
        .map(|at| text.split_at(at))
        .ok_or(CodeError::InvalidSnippet(EXPECTED))
}

pub fn element_or_fragment(text: &str) -> Result<Snippet<'_>, CodeError> {
    parenthesized(text, "one JSX element or fragment", |e| e.is_jsx())
}

pub fn type_annotation(text: &str) -> Result<&str, CodeError> {
    let text = trim(text)?;
    let prefix = "type _ = ";
    let source = format!("{prefix}{text}");
    let whole = Range {
        start: prefix.len(),
        end: source.len(),
    };
    let fits = with_program(&source, |p| match p.body.as_slice() {
        [Statement::TSTypeAliasDeclaration(it)] => Range::from(it.type_annotation.span()) == whole,
        _ => false,
    });
    if fits != Some(true) {
        return Err(CodeError::InvalidSnippet("one type"));
    }
    Ok(text)
}

/// Names that an expression uses.
pub fn references(expression: &str) -> Vec<String> {
    read(&format!("({expression}\n)"))
        .map(|s| s.references.into_iter().map(|(name, _)| name).collect())
        .unwrap_or_default()
}
