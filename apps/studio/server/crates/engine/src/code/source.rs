//! The Source API: ranges that a task may replace as text.

use std::collections::HashMap;

use sha2::{Digest, Sha256};

use super::access::{Access, access, imports_allowed};
use super::error::CodeError;
use super::model::{RangeHandle, RangeKind, Scope, SymbolKind};
use super::outline::{entries, find};
use super::snippet::{self, Nature, nature};
use super::syntax::{Syntax, encloses};
use crate::document::revision;
use crate::edit::{Change, indent_of, newline};
use crate::parse::Range;

/// How much of a revision an ID carries.
const PREFIX: usize = 16;

pub fn issue(
    source: &str,
    syntax: &Syntax,
    nodes: &[(String, usize)],
    scope: &Scope,
) -> Vec<RangeHandle> {
    let revision = revision(source);
    let mut handles = Vec::new();
    let elements: HashMap<usize, Range> = syntax
        .elements
        .iter()
        .map(|e| (e.range.start, e.range))
        .collect();
    // An owner comes before its parts, so they share what it computes.
    let mut covered = Access::Parts(Vec::new());
    let mut add = |kind: RangeKind, symbol: &str, node: Option<&str>, range: Range| {
        let key = format!(
            "{revision}\n{kind:?}\n{symbol}\n{}\n{}",
            range.start, range.end
        );
        let digest: String = Sha256::digest(key.as_bytes())
            .iter()
            .take(PREFIX / 2)
            .map(|byte| format!("{byte:02x}"))
            .collect();
        let prefix = revision.get(..PREFIX).unwrap_or_default();
        handles.push(RangeHandle {
            id: format!("{prefix}.{digest}"),
            revision: revision.clone(),
            kind,
            symbol: symbol.into(),
            node: node.map(Into::into),
            range: range.into(),
        });
    };
    for entry in entries(syntax) {
        if entry.is_top() {
            covered = access(syntax, entry.owner, scope);
        }
        let Some(item) = entry.item(syntax) else {
            // Whatever is not JSX in it needs permission for logic, which the check after the edit asks for.
            let jsx = syntax.jsx.contains(&entry.range);
            if scope.allow.jsx && covered.covers(entry.range) && (jsx || scope.allow.logic) {
                add(RangeKind::Jsx, &entry.name, None, entry.range);
            }
            continue;
        };
        if let Some(import) = &item.import {
            if imports_allowed(scope, &import.module) {
                add(RangeKind::Import, &entry.name, None, item.range);
            }
            continue;
        }
        let editable =
            !matches!(nature(item), Nature::Export | Nature::Statement) && !item.label.is_empty();
        if scope.allow.logic && editable && covered.covers(item.range) {
            let kind = if entry.is_top() {
                RangeKind::Declaration
            } else {
                RangeKind::Statement
            };
            // `export default memo(…)` has no declaration that could be replaced by name.
            if !item.names.is_empty() || item.kind == SymbolKind::Hook {
                add(kind, &entry.name, None, item.declaration);
            }
            if let Some(function) = &item.function {
                add(RangeKind::Body, &entry.name, None, function.body);
            }
        }
        if scope.allow.jsx && entry.is_top() {
            for (id, start) in nodes {
                let range = elements.get(start).copied();
                let range = range.filter(|r| encloses(item.range, *r) && covered.covers(*r));
                if let Some(range) = range {
                    add(RangeKind::Element, &entry.name, Some(id), range);
                }
            }
        }
    }
    handles
}

/// Whether an ID was made for this source, without knowing the rest of it.
pub fn is_current(id: &str, source: &str) -> bool {
    let revision = revision(source);
    let prefix = revision.get(..PREFIX);
    id.split_once('.').map(|(given, _)| given) == prefix
}

/// Checks that the text is what the range holds now, then takes it literally, unless it is JSX.
pub fn replace(
    source: &str,
    syntax: &Syntax,
    kind: RangeKind,
    symbol: &str,
    range: Range,
    text: &str,
) -> Result<Option<Change>, CodeError> {
    // JSX gets the layout of the file afterwards, for which its lines have to start where they would.
    let mut jsx = None;
    match kind {
        RangeKind::Declaration | RangeKind::Statement => {
            const SAME: &str = "one declaration with the same name and nature";
            let entry = find(syntax, symbol).map_err(|_| CodeError::StaleRange)?;
            let item = entry.item(syntax).ok_or(CodeError::StaleRange)?;
            let (_, new) = snippet::statement(text, SAME)?;
            if !snippet::matches(item, &new) {
                return Err(CodeError::InvalidSnippet(SAME));
            }
        }
        RangeKind::Body => {
            let entry = find(syntax, symbol).map_err(|_| CodeError::StaleRange)?;
            let function = entry.item(syntax).and_then(|i| i.function.as_ref());
            snippet::body(text, function.ok_or(CodeError::StaleRange)?)?;
        }
        RangeKind::Jsx => {
            if syntax.jsx.contains(&range) {
                jsx = Some(snippet::element_or_fragment(text)?);
            } else {
                snippet::expression(text)?;
            }
        }
        RangeKind::Element => {
            jsx = Some(snippet::element(text)?);
        }
        RangeKind::Import => {
            const IMPORT: &str = "one import declaration";
            let (_, new) = snippet::statement(text, IMPORT)?;
            if new.import.is_none() {
                return Err(CodeError::InvalidSnippet(IMPORT));
            }
        }
    }
    let text = jsx.map_or_else(
        || text.into(),
        |jsx| jsx.indented(indent_of(source, range.start), newline(source)),
    );
    Ok((range.of(source) != text).then_some(Change { range, text }))
}
