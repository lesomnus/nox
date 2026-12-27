//! Checks applied to every edit, whatever it was meant to do.

use std::collections::HashMap;
use std::hash::Hash;

use super::access::{Access, access, imports_allowed};
use super::error::CodeError;
use super::model::{ChangeKind, ChangeSummary, ImportRef, Scope, SymbolChange, SymbolKind};
use super::outline::{Entry, entries};
use super::snippet::nature;
use super::syntax::{Export, Import, Item, Syntax, encloses};
use crate::edit::Change;
use crate::parse::Range;
use crate::print::is_space;

/// Deeper code could exhaust the stack of whatever reads the file next.
const DEPTH: usize = 400;

/// One version of a file.
#[derive(Debug, Clone, Copy)]
pub struct Version<'a> {
    pub source: &'a str,
    pub syntax: &'a Syntax,
    /// Where a screen shows nothing, such as a `null`, and its first element is about to go.
    pub vacant: Option<Range>,
    /// The component that a design command just made.
    pub made: Option<&'a str>,
    /// Whether the design command lets another file import the types of this one.
    pub lent: bool,
}

impl Version<'_> {
    /// The outermost JSX in order, and what stands in for it.
    fn jsx(&self) -> Vec<Range> {
        let mut jsx: Vec<_> = self.syntax.jsx.iter().copied().chain(self.vacant).collect();
        jsx.sort_by_key(|range| range.start);
        jsx.into_iter()
            .map(|range| {
                if Some(range) == self.vacant {
                    parenthesized(self.source, range)
                } else {
                    laid_out(self.source, range)
                }
            })
            .collect()
    }
}

/// Where a position goes. An insertion pushes what starts there, but does not extend what ends there.
fn shift(changes: &[Change], range: Range) -> Range {
    let by = |applies: &dyn Fn(Range) -> bool, at: usize| {
        let moved = changes.iter().filter(|c| applies(c.range));
        moved.fold(at, |at, c| at + c.text.len() - c.range.len())
    };
    Range {
        start: by(&|c| c.end <= range.start, range.start),
        end: by(&|c| c.end <= range.end && c.start < range.end, range.end),
    }
}

/// The replacements in the new source.
fn replaced(changes: &[Change]) -> Vec<Range> {
    let mut grown = 0;
    let mut shrunk = 0;
    let ranges = changes.iter().map(|change| {
        let start = change.range.start + grown - shrunk;
        grown += change.text.len();
        shrunk += change.range.len();
        Range {
            start,
            end: start + change.text.len(),
        }
    });
    ranges.collect()
}

/// The bytes outside the changes, and everything the parser made of them, stayed the same.
///
/// `changes` must be ordered and disjoint.
pub fn boundaries(before: Version, after: Version, changes: &[Change]) -> Result<(), CodeError> {
    let targets = replaced(changes);
    let mut old = 0;
    let mut new = 0;
    for (change, target) in changes.iter().zip(&targets) {
        if before.source.get(old..change.range.start) != after.source.get(new..target.start)
            || after.source.get(target.start..target.end) != Some(&change.text)
        {
            return Err(CodeError::BoundaryEscape);
        }
        old = change.range.end;
        new = target.end;
    }
    if before.source.get(old..) != after.source.get(new..) {
        return Err(CodeError::BoundaryEscape);
    }

    // A node that surrounds a change grows with it. One inside it is the caller's business.
    let kept = |range: Range, inside: &[Range]| {
        range.len() > 0 && !inside.iter().any(|c| encloses(*c, range))
    };
    let sources: Vec<Range> = changes.iter().map(|c| c.range).collect();
    let nodes = before.syntax.nodes.iter();
    let nodes = nodes
        .filter(|(_, range)| kept(*range, &sources))
        .map(|(kind, range)| (*kind, shift(changes, *range)));
    let expected = after.syntax.nodes.iter().copied();
    let expected = expected.filter(|(_, range)| kept(*range, &targets));
    if !nodes.eq(expected) {
        return Err(CodeError::BoundaryEscape);
    }
    let comments = before.syntax.comments.iter().copied();
    let comments = comments
        .filter(|range| kept(*range, &sources))
        .map(|range| shift(changes, range));
    let expected = after.syntax.comments.iter().copied();
    if !comments.eq(expected.filter(|range| kept(*range, &targets))) {
        return Err(CodeError::BoundaryEscape);
    }
    // JSX text can be split by a new child, so only what it covers is compared.
    let texts = before.syntax.texts.iter();
    let texts = texts
        .flat_map(|text| without(*text, &sources))
        .map(|text| shift(changes, text));
    let expected = after.syntax.texts.iter();
    let expected = expected.flat_map(|text| without(*text, &targets));
    if !merged(texts).into_iter().eq(merged(expected)) {
        return Err(CodeError::BoundaryEscape);
    }
    Ok(())
}

/// No component got another one inside, which React would make anew on every render. One that is
/// there already is left alone.
pub fn nesting(before: &Syntax, after: &Syntax) -> Result<(), CodeError> {
    let nested = |syntax: &Syntax| {
        let owners = syntax.items.iter();
        let inside = owners.filter_map(|owner| Some((owner, owner.function.as_ref()?)));
        let all = inside.flat_map(|(owner, function)| {
            let makes_jsx =
                |item: &&Item| item.function.as_ref().is_some_and(|f| !f.jsx.is_empty());
            let is_named = |item: &&Item| item.label.starts_with(|c: char| c.is_uppercase());
            let found = function.items.iter().filter(makes_jsx).filter(is_named);
            found.map(|item| (owner.label.clone(), item.label.clone()))
        });
        all.collect::<Vec<_>>()
    };
    let old = nested(before);
    match nested(after).into_iter().find(|n| !old.contains(n)) {
        Some((_, name)) => Err(CodeError::NestedComponent(name)),
        None => Ok(()),
    }
}

/// The parts of `range` outside of `cuts`, which also divide it where they are empty.
fn without(range: Range, cuts: &[Range]) -> Vec<Range> {
    let mut rest = Vec::new();
    let mut start = range.start;
    for cut in cuts {
        if cut.end < start || cut.start > range.end {
            continue;
        }
        rest.push(Range {
            start,
            end: cut.start.max(start),
        });
        start = cut.end.max(start);
    }
    rest.push(Range {
        start,
        end: range.end.max(start),
    });
    rest.retain(|part| part.len() > 0);
    rest
}

fn merged(ranges: impl Iterator<Item = Range>) -> Vec<Range> {
    let mut result: Vec<Range> = Vec::new();
    for range in ranges {
        match result.last_mut() {
            Some(last) if last.end == range.start => last.end = range.end,
            _ => result.push(range),
        }
    }
    result
}

/// The items that both versions have, in order. Imports are compared by what they import.
fn pairs<'a>(before: Version<'a>, after: Version<'a>) -> Result<Vec<(usize, usize)>, CodeError> {
    let indices = |version: Version<'a>| {
        let items = version.syntax.items.iter().enumerate();
        items
            .filter(|(_, item)| item.import.is_none() && !is_made(version, item))
            .filter(|(_, item)| !is_lent(before, version, item))
            .map(|(index, _)| index)
            .collect::<Vec<_>>()
    };
    let (old, new) = (indices(before), indices(after));
    let same = |a: &Item, b: &Item| {
        (a.export == b.export || is_exported(before, after, a, b))
            && nature(a) == nature(b)
            && a.names == b.names
            && a.label == b.label
    };
    let pairs: Vec<_> = old.iter().copied().zip(new.iter().copied()).collect();
    let equal = pairs
        .iter()
        .all(|(a, b)| same(&before.syntax.items[*a], &after.syntax.items[*b]));
    if old.len() != new.len() || !equal {
        return Err(CodeError::BoundaryEscape);
    }
    Ok(pairs)
}

fn is_made(version: Version, item: &Item) -> bool {
    (version.made).is_some_and(|made| item.names.iter().any(|name| name == made))
}

/// Whether an item only makes a type of the file one that others can import.
fn is_lent(before: Version, version: Version, item: &Item) -> bool {
    let text = item.range.of(version.source);
    let mut old = before.syntax.items.iter();
    version.lent
        && item.kind == SymbolKind::Export
        && text.starts_with("export type {")
        && !old.any(|old| old.range.of(before.source) == text)
}

/// Whether a type is the same as before, but for the `export` in front of it.
fn is_exported(before: Version, after: Version, a: &Item, b: &Item) -> bool {
    after.lent
        && (a.kind, a.export, b.export) == (SymbolKind::Type, Export::No, Export::Named)
        && a.declaration.of(before.source) == b.declaration.of(after.source)
}

/// JSX with the parentheses around it, which only matter for its layout: an element of several lines
/// has them, one on a single line does not. Nothing but white space can be between them, so a
/// comment there still counts as code. No code means something else with them, since JSX cannot
/// follow a name the way the arguments of a call do.
fn parenthesized(source: &str, jsx: Range) -> Range {
    let before = source[..jsx.start].trim_end_matches(is_space);
    let after = source[jsx.end..].trim_start_matches(is_space);
    match (before.strip_suffix('('), after.strip_prefix(')')) {
        (Some(before), Some(after)) => Range {
            start: before.len(),
            end: source.len() - after.len(),
        },
        _ => jsx,
    }
}

fn laid_out(source: &str, jsx: Range) -> Range {
    if jsx.of(source).starts_with('<') {
        parenthesized(source, jsx)
    } else {
        jsx
    }
}

/// The text of `range` with a mark in place of each part.
fn masked(source: &str, range: Range, parts: &[Range]) -> String {
    let mut result = String::new();
    let mut start = range.start;
    let parts = parts.iter().map(|part| laid_out(source, *part));
    for part in parts.filter(|part| encloses(range, *part)) {
        let end = part.start;
        result += Range { start, end }.of(source);
        result.push('\0');
        start = part.end;
    }
    let end = range.end;
    result += Range { start, end }.of(source);
    result
}

/// JSX and logic of an item that differ.
fn aspects(before: Version, after: Version, old: &Item, new: &Item) -> (bool, bool) {
    let logic = masked(before.source, old.range, &before.jsx())
        != masked(after.source, new.range, &after.jsx());
    let jsx = |version: Version, item: &Item| {
        let jsx = version.jsx().into_iter();
        jsx.filter(|j| encloses(item.range, *j))
            .map(|j| j.of(version.source).to_string())
            .collect::<Vec<_>>()
    };
    (jsx(before, old) != jsx(after, new), logic)
}

/// `free` is a module that the command may import from without permission.
pub fn permissions(
    before: Version,
    after: Version,
    scope: &Scope,
    free: impl Fn(&str) -> bool,
) -> Result<(), CodeError> {
    if after.syntax.depth > DEPTH.max(before.syntax.depth) {
        return Err(CodeError::TooComplex);
    }
    for (index, item) in after.syntax.items.iter().enumerate() {
        let is_new = is_made(after, item) || is_lent(before, after, item);
        if is_new && access(after.syntax, index, scope) != Access::Full {
            return Err(CodeError::OutOfScope(item.label.clone()));
        }
    }
    for (old, new) in pairs(before, after)? {
        let (a, b) = (&before.syntax.items[old], &after.syntax.items[new]);
        if a.range.of(before.source) == b.range.of(after.source) {
            continue;
        }
        let allowed = match (
            access(before.syntax, old, scope),
            access(after.syntax, new, scope),
        ) {
            (Access::Full, Access::Full) => true,
            (Access::Parts(old), Access::Parts(new)) => {
                !old.is_empty()
                    && masked(before.source, a.range, &old) == masked(after.source, b.range, &new)
            }
            _ => false,
        };
        if !allowed {
            return Err(CodeError::OutOfScope(a.label.clone()));
        }
        if is_exported(before, after, a, b) {
            continue;
        }
        let (jsx, logic) = aspects(before, after, a, b);
        if jsx && !scope.allow.jsx {
            return Err(CodeError::OperationDenied("JSX"));
        }
        if logic && !scope.allow.logic {
            return Err(CodeError::OperationDenied("logic"));
        }
    }

    let permit = |module: &str| {
        if imports_allowed(scope, module) || free(module) {
            Ok(())
        } else {
            Err(CodeError::ImportDenied(module.into()))
        }
    };
    let (added, removed) = imports(before, after);
    for import in added.iter().chain(&removed) {
        permit(&import.module)?;
    }
    // The way something is imported matters as well, such as import attributes.
    let texts = |version: Version| {
        let items = version.syntax.items.iter();
        items
            .filter_map(|item| {
                Some((
                    item.range.of(version.source).to_string(),
                    item.import.as_ref()?.module.clone(),
                ))
            })
            .collect::<Vec<_>>()
    };
    let (added, removed) = difference(texts(before), texts(after));
    for (_, module) in added.iter().chain(&removed) {
        permit(module)?;
    }
    names(before, after, scope)
}

/// New and lost names must not change the meaning of code that the edit did not touch.
fn names(before: Version, after: Version, scope: &Scope) -> Result<(), CodeError> {
    let (added, _) = difference(
        before.syntax.duplicates.clone(),
        after.syntax.duplicates.clone(),
    );
    if let Some(name) = added.into_iter().next() {
        return Err(CodeError::NameConflict(name));
    }
    let locals = |version: Version| {
        let imports = version.syntax.items.iter().filter(|i| i.import.is_some());
        imports.flat_map(|i| i.names.clone()).collect::<Vec<_>>()
    };
    let (added, removed) = difference(locals(before), locals(after));
    if added.is_empty() && removed.is_empty() {
        return Ok(());
    }
    for (index, item) in before.syntax.items.iter().enumerate() {
        let access = access(before.syntax, index, scope);
        for (name, at) in free_references(before.syntax, item, &added) {
            let range = Range {
                start: at,
                end: at + name.len(),
            };
            if !access.covers(range) && !is_top(before.syntax, name) {
                return Err(CodeError::NameConflict(name.clone()));
            }
        }
    }
    for item in &after.syntax.items {
        for (name, _) in free_references(after.syntax, item, &removed) {
            if !is_top(after.syntax, name) {
                return Err(CodeError::StillReferenced(name.clone()));
            }
        }
    }
    Ok(())
}

pub fn is_top(syntax: &Syntax, name: &str) -> bool {
    let mut names = syntax.items.iter().flat_map(|i| &i.names);
    names.any(|n| n == name)
}

/// Which of `names` an item uses and does not declare itself.
fn free_references<'s>(
    syntax: &'s Syntax,
    item: &'s Item,
    names: &'s [String],
) -> impl Iterator<Item = (&'s String, usize)> {
    let inside = |at: usize| item.range.contains(at);
    let references = syntax.references.iter();
    references
        .filter(move |(name, at)| {
            names.contains(name)
                && inside(*at)
                && !syntax
                    .bindings
                    .iter()
                    .any(|(bound, at)| inside(*at) && bound == name)
        })
        .map(|(name, at)| (name, *at))
}

/// What `after` has more of, and what it has less of.
fn difference<T: Clone + Eq + Hash>(before: Vec<T>, after: Vec<T>) -> (Vec<T>, Vec<T>) {
    let minus = |from: &[T], other: &[T]| {
        let mut counts: HashMap<&T, usize> = HashMap::new();
        for item in other {
            *counts.entry(item).or_default() += 1;
        }
        let left = from.iter().filter(|item| match counts.get_mut(item) {
            Some(count) if *count > 0 => {
                *count -= 1;
                false
            }
            _ => true,
        });
        left.cloned().collect()
    };
    (minus(&after, &before), minus(&before, &after))
}

fn imports(before: Version, after: Version) -> (Vec<ImportRef>, Vec<ImportRef>) {
    let all = |version: Version| {
        let items = version.syntax.items.iter();
        let imports = items
            .filter_map(|i| i.import.as_ref())
            .flat_map(Import::refs);
        imports
            .chain(version.syntax.loads.iter().cloned())
            .collect::<Vec<_>>()
    };
    difference(all(before), all(after))
}

fn compact(text: &str) -> String {
    text.chars().filter(|c| !is_space(*c)).collect()
}

pub fn summary(before: Version, after: Version, file: &str, bytes: usize) -> ChangeSummary {
    let (imports_added, imports_removed) = imports(before, after);
    let elements = |version: Version| {
        let elements = &version.syntax.elements;
        let ends: HashMap<usize, usize> = elements
            .iter()
            .map(|e| (e.range.start, e.range.end))
            .collect();
        let own = elements.iter().map(|element| {
            let children: Vec<Range> = element
                .children
                .iter()
                .copied()
                .filter(|child| ends.get(&child.start) == Some(&child.end))
                .collect();
            compact(&masked(version.source, element.range, &children)).replace('\0', "")
        });
        own.collect::<Vec<_>>()
    };
    let (added, removed) = difference(elements(before), elements(after));
    let symbols_changed = symbols(before, after);
    let mut jsx_nodes_changed = added.len().max(removed.len());
    if jsx_nodes_changed == 0 {
        // Elements that only changed places.
        let text = |version: Version| {
            let jsx = version.syntax.jsx.iter();
            jsx.map(|j| j.of(version.source).to_string())
                .collect::<Vec<_>>()
        };
        jsx_nodes_changed = usize::from(text(before) != text(after));
    }
    ChangeSummary {
        file: file.into(),
        symbols_changed,
        imports_added,
        imports_removed,
        jsx_nodes_changed,
        bytes_changed: bytes,
    }
}

fn symbols(before: Version, after: Version) -> Vec<SymbolChange> {
    let named = |version: Version| {
        let entries = entries(version.syntax).into_iter();
        entries
            .filter(|e| !version.syntax.items[e.owner].import.is_some())
            .collect::<Vec<Entry>>()
    };
    let (old, new) = (named(before), named(after));
    let previous: HashMap<&str, &Entry> = old.iter().map(|e| (e.name.as_str(), e)).collect();
    let current: HashMap<&str, &Entry> = new.iter().map(|e| (e.name.as_str(), e)).collect();
    let change = |name: &str, change| SymbolChange {
        name: name.into(),
        change,
    };
    let mut changes = Vec::new();
    for entry in &new {
        let Some(old_entry) = previous.get(entry.name.as_str()) else {
            changes.push(change(&entry.name, ChangeKind::Added));
            continue;
        };
        let (was, is) = (
            old_entry.range.of(before.source),
            entry.range.of(after.source),
        );
        if was == is {
            continue;
        }
        if entry.is_top() {
            // Name an owner only for what none of its parts accounts for.
            let own = |version: Version, entries: &[Entry], owner: &Entry| {
                let parts: Vec<Range> = entries
                    .iter()
                    .filter(|e| !e.is_top() && e.owner == owner.owner)
                    .map(|e| e.range)
                    .collect();
                compact(&masked_disjoint(version.source, owner.range, &parts))
            };
            let parts_differ = new
                .iter()
                .filter(|e| !e.is_top() && e.owner == entry.owner)
                .any(|e| {
                    previous
                        .get(e.name.as_str())
                        .is_none_or(|old| old.range.of(before.source) != e.range.of(after.source))
                })
                || old.iter().any(|e| {
                    !e.is_top()
                        && e.owner == old_entry.owner
                        && !current.contains_key(e.name.as_str())
                });
            let own_differs = own(before, &old, old_entry) != own(after, &new, entry);
            if parts_differ && !own_differs {
                continue;
            }
        }
        changes.push(change(&entry.name, ChangeKind::Modified));
    }
    let lost = old
        .iter()
        .filter(|e| !current.contains_key(e.name.as_str()));
    changes.extend(lost.map(|e| change(&e.name, ChangeKind::Removed)));
    changes
}

/// Like [`masked`] without the marks, for parts that may contain each other.
fn masked_disjoint(source: &str, range: Range, parts: &[Range]) -> String {
    let mut result = String::new();
    let mut start = range.start;
    for part in parts {
        if part.start >= start {
            let end = part.start;
            result += Range { start, end }.of(source);
        }
        start = start.max(part.end);
    }
    let end = range.end;
    result += Range { start, end }.of(source);
    result
}
