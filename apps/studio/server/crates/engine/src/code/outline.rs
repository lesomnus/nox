//! Stable names for the parts of a file.

use std::collections::HashMap;

use super::error::CodeError;
use super::model::{Outline, Symbol, SymbolKind};
use super::syntax::{Function, Item, Syntax, read};
use crate::document::revision;
use crate::parse::Range;

/// A named part: a top-level item, a statement inside its function, or JSX it returns.
#[derive(Debug, Clone)]
pub struct Entry {
    pub name: String,
    pub kind: SymbolKind,
    pub range: Range,
    /// An index into [`Syntax::items`].
    pub owner: usize,
    /// An index into the items of the owner's function.
    pub inner: Option<usize>,
}

impl Entry {
    pub fn item<'s>(&self, syntax: &'s Syntax) -> Option<&'s Item> {
        if self.kind == SymbolKind::Jsx {
            return None;
        }
        let owner = syntax.items.get(self.owner)?;
        match self.inner {
            None => Some(owner),
            Some(inner) => owner.function.as_ref()?.items.get(inner),
        }
    }

    pub fn is_top(&self) -> bool {
        self.inner.is_none() && self.kind != SymbolKind::Jsx
    }
}

/// Every named part in source order, each owner before its parts.
pub fn entries(syntax: &Syntax) -> Vec<Entry> {
    let mut entries = Vec::new();
    let tops = numbered(syntax.items.iter().map(|i| i.label.clone()).collect());
    for (owner, (item, name)) in syntax.items.iter().zip(tops).enumerate() {
        entries.push(Entry {
            name: name.clone(),
            kind: item.kind,
            range: item.range,
            owner,
            inner: None,
        });
        let Some(function) = &item.function else {
            continue;
        };
        let named = function.items.iter().enumerate();
        let named = named.filter(|(_, i)| i.kind != SymbolKind::Statement);
        let mut parts: Vec<_> = named
            .map(|(inner, item)| (item.label.clone(), item.kind, item.range, Some(inner)))
            .chain(
                function
                    .jsx
                    .iter()
                    .map(|range| ("jsx".to_string(), SymbolKind::Jsx, *range, None)),
            )
            .collect();
        parts.sort_by_key(|(_, _, range, _)| range.start);
        let names = numbered(parts.iter().map(|(label, ..)| label.clone()).collect());
        for ((_, kind, range, inner), part) in parts.into_iter().zip(names) {
            entries.push(Entry {
                name: format!("{name}.{part}"),
                kind,
                range,
                owner,
                inner,
            });
        }
    }
    entries
}

/// Adds `#1`, `#2` and so on to names that are not unique, so that none of them is picked by accident.
fn numbered(names: Vec<String>) -> Vec<String> {
    let mut counts: HashMap<String, usize> = HashMap::new();
    for name in &names {
        *counts.entry(name.clone()).or_default() += 1;
    }
    let mut seen: HashMap<String, usize> = HashMap::new();
    names
        .into_iter()
        .map(|name| {
            if counts.get(&name).is_none_or(|count| *count < 2) {
                return name;
            }
            let number = seen.entry(name.clone()).or_default();
            *number += 1;
            format!("{name}#{number}")
        })
        .collect()
}

/// Finds a part by its name or by any other name it binds, such as `Card.setOpen`.
pub fn find(syntax: &Syntax, name: &str) -> Result<Entry, CodeError> {
    let entries = entries(syntax);
    if let Some(entry) = entries.iter().find(|e| e.name == name) {
        return Ok(entry.clone());
    }
    let (owner, binding) = match name.split_once('.') {
        Some((owner, binding)) => (Some(owner), binding),
        None => (None, name),
    };
    let owns = |entry: &Entry| match owner {
        None => entry.is_top() && entry.kind != SymbolKind::Import,
        Some(owner) => {
            entry.inner.is_some()
                && syntax
                    .items
                    .get(entry.owner)
                    .is_some_and(|i| i.label == owner)
        }
    };
    let mut found = entries.iter().filter(|entry| {
        owns(entry)
            && entry.item(syntax).is_some_and(|item| {
                item.label == binding || item.names.iter().any(|n| n == binding)
            })
    });
    match (found.next(), found.next()) {
        (Some(entry), None) => Ok(entry.clone()),
        (Some(_), Some(_)) => Err(CodeError::AmbiguousSymbol(name.into())),
        _ => Err(CodeError::UnknownSymbol(name.into())),
    }
}

/// The function of a component, which must have a block to add statements to.
pub fn component<'s>(
    syntax: &'s Syntax,
    name: &str,
) -> Result<(&'s Item, &'s Function), CodeError> {
    let entry = find(syntax, name)?;
    let item = entry.item(syntax).filter(|_| entry.is_top());
    let item = item.ok_or_else(|| CodeError::UnknownSymbol(name.into()))?;
    match &item.function {
        Some(function) if function.block => Ok((item, function)),
        Some(_) => Err(CodeError::UnsupportedTarget(
            "This arrow function returns an expression. Give it a body in braces first.",
        )),
        None => Err(CodeError::UnsupportedTarget("This is not a function.")),
    }
}

pub fn outline(source: &str, file: &str) -> Outline {
    let syntax = read(source).unwrap_or_default();
    let mut symbols: Vec<Symbol> = Vec::new();
    for entry in entries(&syntax) {
        let item = entry.item(&syntax);
        let bindings = item.map(|i| i.names.clone()).unwrap_or_default();
        let imports = item.and_then(|i| i.import.as_ref());
        let is_import = imports.is_some();
        let symbol = Symbol {
            kind: entry.kind,
            range: entry.range.into(),
            bindings: if is_import || bindings.len() < 2 {
                Vec::new()
            } else {
                bindings
            },
            imports: imports.map(|i| i.refs()).unwrap_or_default(),
            children: Vec::new(),
            name: entry.name.clone(),
        };
        match symbols.last_mut() {
            Some(owner) if !entry.is_top() => owner.children.push(symbol),
            _ => symbols.push(symbol),
        }
    }
    Outline {
        file: file.into(),
        revision: revision(source),
        symbols,
    }
}
