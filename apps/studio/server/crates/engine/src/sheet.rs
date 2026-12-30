//! Reads and edits CSS files, CSS Modules and plain ones alike. A rule is a layer and its
//! declarations are the fields, so that the commands `set` and `unset` and everything around them
//! work like in a screen. The TypeScript engine has the same in `sheet.ts`.

use crate::catalog::{Catalog, Spec};
use crate::code::{ChangeKind, ChangeSummary, CodeError, Scope, SymbolChange, Target};
use crate::document::revision;
use crate::edit::{Change, apply, before_on_line, indent_of, newline, starts_line, unit_of};
use crate::error::EditError;
use crate::literal::check;
use crate::model::{Action, Command, Layer, Model, NodeRemap, Property, Step, Value};
use crate::parse::Range;
use crate::print::{is_control, nested};

pub fn is_sheet(file: &str) -> bool {
    file.ends_with(".css")
}

struct Declaration<'a> {
    name: &'a str,
    value: &'a str,
    start: usize,
    /// Where the value is.
    from: usize,
    to: usize,
    /// After the semicolon, if there is one.
    stop: usize,
}

struct Rule<'a> {
    prelude: String,
    start: usize,
    /// After the brace that opens it.
    open: usize,
    /// At the brace that closes it.
    close: usize,
    parent: Option<usize>,
    depth: usize,
    /// Where the first rule inside starts.
    inner: Option<usize>,
    declarations: Vec<Declaration<'a>>,
}

fn is_space(byte: u8) -> bool {
    matches!(byte, b' ' | b'\t' | b'\r' | b'\n' | b'\x0c')
}

/// After the comment that starts here.
fn comment_end(source: &str, at: usize) -> Option<usize> {
    Some(at + 2 + source.get(at + 2..)?.find("*/")? + 2)
}

/// After white space and comments. Nothing for a comment without an end.
fn skip(source: &str, mut at: usize) -> Option<usize> {
    let bytes = source.as_bytes();
    loop {
        if bytes.get(at).is_some_and(|b| is_space(*b)) {
            at += 1;
        } else if bytes[at..].starts_with(b"/*") {
            at = comment_end(source, at)?;
        } else {
            return Some(at);
        }
    }
}

/// Where a statement ends and where its first colon is. Nothing if something stays open.
fn statement(source: &str, mut at: usize) -> Option<(usize, Option<usize>)> {
    let bytes = source.as_bytes();
    let mut open = Vec::new();
    let mut colon = None;
    while let Some(&byte) = bytes.get(at) {
        match byte {
            b'\\' => at += 1,
            b'"' | b'\'' => {
                at += 1;
                while *bytes.get(at)? != byte {
                    match bytes[at] {
                        b'\n' => return None,
                        b'\\' => at += 2,
                        _ => at += 1,
                    }
                }
            }
            b'/' if bytes.get(at + 1) == Some(&b'*') => at = comment_end(source, at)? - 1,
            b'(' => open.push(b')'),
            b'[' => open.push(b']'),
            b')' | b']' => {
                if open.pop() != Some(byte) {
                    return None;
                }
            }
            b'{' | b'}' | b';' if open.is_empty() => break,
            b':' if open.is_empty() && colon.is_none() => colon = Some(at),
            _ => {}
        }
        at += 1;
    }
    open.is_empty().then_some((at.min(bytes.len()), colon))
}

fn trim_end(source: &str, from: usize, mut to: usize) -> usize {
    while to > from && is_space(source.as_bytes()[to - 1]) {
        to -= 1;
    }
    to
}

/// With one space wherever there is white space.
fn collapse(text: &str) -> String {
    let mut result = String::with_capacity(text.len());
    let mut gap = false;
    for c in text.chars() {
        let space = c.is_ascii() && is_space(c as u8);
        if !space {
            result.push(c);
        } else if !gap {
            result.push(' ');
        }
        gap = space;
    }
    result
}

/// The rules in the order they start. Nothing for a file with a syntax error.
fn read(source: &str) -> Option<Vec<Rule<'_>>> {
    let bytes = source.as_bytes();
    let mut rules: Vec<Rule> = Vec::new();
    let mut stack: Vec<usize> = Vec::new();
    let mut at = if source.starts_with('\u{feff}') { 3 } else { 0 };
    loop {
        at = skip(source, at)?;
        let Some(&byte) = bytes.get(at) else {
            return stack.is_empty().then_some(rules);
        };
        if byte == b';' {
            at += 1;
            continue;
        }
        if byte == b'}' {
            rules[stack.pop()?].close = at;
            at += 1;
            continue;
        }
        let start = at;
        let (end, colon) = statement(source, start)?;
        let parent = stack.last().copied();
        let to = trim_end(source, start, end);
        if bytes.get(end) == Some(&b'{') {
            if let Some(parent) = parent {
                rules[parent].inner.get_or_insert(start);
            }
            rules.push(Rule {
                prelude: collapse(&source[start..to]),
                start,
                open: end + 1,
                close: 0,
                parent,
                depth: stack.len(),
                inner: None,
                declarations: Vec::new(),
            });
            stack.push(rules.len() - 1);
            at = end + 1;
            continue;
        }
        at = end;
        if byte == b'@' {
            continue;
        }
        let (parent, colon) = (parent?, colon?);
        let name = &source[start..trim_end(source, start, colon)];
        let is_part = |b: u8| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-');
        if name.is_empty() || !name.bytes().all(is_part) {
            return None;
        }
        let mut from = colon + 1;
        while from < to && is_space(bytes[from]) {
            from += 1;
        }
        let to = to.max(from);
        rules[parent].declarations.push(Declaration {
            name,
            value: &source[from..to],
            start,
            from,
            to,
            stop: if bytes.get(end) == Some(&b';') {
                end + 1
            } else {
                to
            },
        });
    }
}

/// What an editor can say about a style, which is the same as in the `style` of an element.
fn spec_of<'c>(catalog: &'c Catalog, name: &str) -> Option<&'c Spec> {
    let mut key = String::with_capacity(name.len());
    for (index, word) in name.split('-').enumerate() {
        if word.is_empty() || !word.bytes().all(|b| b.is_ascii_lowercase()) {
            return None;
        }
        let (first, rest) = word.split_at(1);
        key += &if index == 0 {
            first.to_owned()
        } else {
            first.to_ascii_uppercase()
        };
        key += rest;
    }
    let fields = &catalog.style()?.fields;
    fields.iter().find(|(n, _)| *n == key).map(|(_, spec)| spec)
}

fn line_of(source: &str, at: usize) -> usize {
    source[..at].matches('\n').count() + 1
}

fn is_class(prelude: &str) -> bool {
    let Some(name) = prelude.strip_prefix('.') else {
        return false;
    };
    let rest = name.strip_prefix('-').unwrap_or(name);
    rest.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_')
        && (rest.chars()).all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-'))
}

/// Whether a rule is a media query that stands in no other rule.
fn is_query(rule: &Rule) -> bool {
    let mut words = (rule.prelude).split(|c: char| c.is_whitespace() || c == '(');
    let is_media = (words.next()).is_some_and(|w| w.eq_ignore_ascii_case("@media"));
    is_media && rule.parent.is_none()
}

/// Why a rule cannot be edited, because it counts for more than one class or only sometimes. One
/// that only a media query is around can be: its query says when it counts.
fn lock_of(source: &str, rules: &[Rule], index: usize) -> Option<String> {
    let rule = &rules[index];
    if rule.prelude.starts_with('@') {
        return Some("An at-rule".into());
    }
    let query = rule.parent.map(|parent| &rules[parent]);
    if let Some(around) = query.filter(|around| !is_query(around)) {
        return Some(format!("Inside {}", around.prelude));
    }
    if !is_class(&rule.prelude) {
        let at = rule.prelude.find(':').unwrap_or(0);
        let (class, state) = rule.prelude.split_at(at);
        let is_state = |c: char| c.is_ascii_alphabetic() || matches!(c, ':' | '-');
        return Some(if is_class(class) && state.chars().all(is_state) {
            format!("A rule for {state}")
        } else {
            "Not a single class".into()
        });
    }
    // The same query can be there more than once. Its last rule is the one that counts.
    let is_same = |other: &Rule| {
        let around = other.parent.map(|parent| &rules[parent]);
        other.prelude == rule.prelude
            && around.is_none_or(is_query)
            && around.map(|a| &a.prelude) == query.map(|q| &q.prelude)
    };
    let mut others = rules.iter().enumerate().filter(|(i, _)| *i != index);
    let (_, other) = others.find(|(_, r)| is_same(r))?;
    let line = line_of(source, other.start);
    Some(format!(
        "Another rule for {} is on line {line}",
        rule.prelude
    ))
}

fn declaration_lock(
    source: &str,
    catalog: &Catalog,
    rule: &Rule,
    declaration: &Declaration,
) -> Option<String> {
    let Declaration { name, value, .. } = declaration;
    if spec_of(catalog, name).is_none() {
        return Some("Edit it in the source".into());
    }
    if value.contains("/*") {
        return Some("Has a comment".into());
    }
    if value.contains('!') {
        return Some("Marked as important".into());
    }
    let other =
        (rule.declarations.iter()).find(|d| d.start != declaration.start && d.name == *name)?;
    let line = line_of(source, other.start);
    Some(format!("Also set on line {line}"))
}

pub fn is_broken(source: &str) -> bool {
    read(source).is_none()
}

pub fn inspect(source: &str, file: &str, catalog: &Catalog) -> Model {
    let rules = read(source).unwrap_or_default();
    // JavaScript counts UTF-16 units.
    let units = |at: usize| source[..at].encode_utf16().count();
    let layer = |(index, rule): (usize, &Rule)| {
        let field = |declaration: &Declaration| Property {
            name: declaration.name.into(),
            value: Some(Value::Text(declaration.value.into())),
            locked: declaration_lock(source, catalog, rule, declaration),
            line: Some(line_of(source, declaration.start)),
            ..Property::default()
        };
        Layer {
            id: format!("r{index}"),
            name: rule.prelude.clone(),
            line: line_of(source, rule.start),
            start: units(rule.start),
            end: units(rule.close + 1),
            opening_end: units(rule.inner.unwrap_or(rule.close + 1)),
            depth: rule.depth,
            locked: lock_of(source, &rules, index),
            fields: rule.declarations.iter().map(field).collect(),
            ..Layer::default()
        }
    };
    Model {
        revision: revision(source),
        file: file.into(),
        layers: rules.iter().enumerate().map(layer).collect(),
        ..Model::default()
    }
}

/// What a file says for a value. A number has the unit that the property takes.
fn text_of(spec: &Spec, value: &Value, catalog: &Catalog) -> Result<String, EditError> {
    check(spec, value, catalog)?;
    match value {
        Value::Number(number) => {
            let digits = nested(value);
            let pixels = spec.unit.as_deref() == Some("px") && *number != 0.0;
            Ok(if pixels { digits + "px" } else { digits })
        }
        Value::Text(text) => {
            let is_unsafe =
                |c| is_control(c) || matches!(c, ';' | '{' | '}' | '<' | '>' | '\\' | '!');
            let ends = [text.bytes().next(), text.bytes().next_back()];
            if ends.iter().any(|b| b.is_none_or(is_space))
                || text.contains("/*")
                || text.contains(is_unsafe)
            {
                return Err(EditError::InvalidValue);
            }
            Ok(text.clone())
        }
        _ => Err(EditError::InvalidValue),
    }
}

/// The comment behind a declaration on the same line, which belongs to it.
fn trailing_comment(rest: &str) -> usize {
    let blanks = rest.len() - rest.trim_start_matches([' ', '\t']).len();
    let Some(inner) = rest[blanks..].strip_prefix("/*") else {
        return 0;
    };
    let Some(end) = inner.find("*/") else {
        return 0;
    };
    let after = inner[end + 2..].trim_start_matches([' ', '\t']);
    if inner[..end].contains('\n') || !(after.starts_with('\n') || after.starts_with("\r\n")) {
        return 0;
    }
    blanks + 2 + end + 2
}

/// Where a new declaration goes: after the others of the rule, laid out like them.
fn added(source: &str, rule: &Rule, text: &str) -> Change {
    let line = newline(source);
    let Some(last) = rule.declarations.last() else {
        let outer = indent_of(source, rule.start);
        let inner = format!("{line}{outer}{}{text};", unit_of(source));
        let (start, close) = (rule.open, rule.close);
        if trim_end(source, start, close) != start {
            return Change::insert(start, inner);
        }
        return Change {
            range: Range { start, end: close },
            text: inner + line + outer,
        };
    };
    let ended = last.stop > last.to;
    let end = if ended { "" } else { ";" };
    if !starts_line(source, last.start) {
        return Change::insert(last.stop, format!("{end} {text};"));
    }
    let mut at = last.stop;
    if ended {
        at += trailing_comment(&source[at..]);
    }
    let indent = indent_of(source, last.start);
    Change::insert(at, format!("{end}{line}{indent}{text};"))
}

/// Without a declaration, and without its line if there is nothing else on it. A comment behind it
/// stays, in the place of the declaration.
fn removed(source: &str, declaration: &Declaration) -> Change {
    let &Declaration { start, stop, .. } = declaration;
    let rest = &source[stop..];
    let after = rest.trim_start_matches([' ', '\t']);
    let blanks = rest.len() - after.len();
    let line = if after.starts_with("\r\n") {
        Some(2)
    } else if after.starts_with('\n') {
        Some(1)
    } else {
        after.is_empty().then_some(0)
    };
    let range = match line {
        Some(line) if starts_line(source, start) => Range {
            start: start - before_on_line(source, start).len(),
            end: stop + blanks + line,
        },
        None if starts_line(source, start) => Range {
            start,
            end: stop + blanks,
        },
        _ => Range {
            start: source[..start].trim_end_matches([' ', '\t']).len(),
            end: stop,
        },
    };
    Change {
        range,
        text: String::new(),
    }
}

/// A query without what does not change it, to tell whether two are the same.
fn bare(query: &str) -> String {
    let kept = query.chars().filter(|c| !c.is_ascii_whitespace());
    kept.collect::<String>().to_ascii_lowercase()
}

/// What follows `@media`.
fn query_in(rule: &Rule) -> String {
    bare(&rule.prelude["@media".len()..])
}

/// The one width that a query is about, if it is about nothing else, and whether the pages up to it
/// are meant.
fn edge_of(query: &str) -> Option<(bool, f64)> {
    let query = bare(query);
    let inner = query.strip_prefix('(')?.strip_suffix(')')?;
    let after = |prefix: &str| inner.strip_prefix(prefix);
    let range = |sign: &str| after(sign).map(|rest| rest.strip_prefix('=').unwrap_or(rest));
    let (is_up_to, length) = if let Some(rest) = after("min-width:").or_else(|| range("width>")) {
        (false, rest)
    } else {
        (true, after("max-width:").or_else(|| range("width<"))?)
    };
    let units = [("px", 1.0), ("rem", 16.0), ("em", 16.0)];
    let mut parts = units.iter();
    let (digits, size) =
        parts.find_map(|(unit, size)| length.strip_suffix(unit).map(|d| (d, size)))?;
    let (whole, part) = digits.split_once('.').unwrap_or((digits, "0"));
    let is_number = |text: &str| !text.is_empty() && text.bytes().all(|b| b.is_ascii_digit());
    (is_number(whole) && is_number(part)).then_some(())?;
    Some((is_up_to, digits.parse::<f64>().ok()? * size))
}

/// Whether a rule in `later` has to come after one in `query`, as it is for less of the widths.
fn is_narrower(later: &str, query: &str) -> bool {
    match (edge_of(later), edge_of(query)) {
        (Some((true, a)), Some((true, b))) => a < b,
        (Some((false, a)), Some((false, b))) => a > b,
        _ => false,
    }
}

/// Whether a selector names a class, alone or with something else.
fn names(prelude: &str, name: &str) -> bool {
    prelude.match_indices(name).any(|(at, _)| {
        let rest = &prelude[at + name.len()..];
        !rest.starts_with(|c: char| c.is_ascii_alphanumeric() || matches!(c, '_' | '-'))
    })
}

/// In front of a rule and the comments right above it.
fn above(source: &str, mut at: usize) -> usize {
    loop {
        let end = trim_end(source, 0, at);
        let lines = source[end..at].matches('\n').count();
        let open = source[..end].rfind("/*");
        match open {
            Some(open)
                if lines == 1 && source[..end].ends_with("*/") && starts_line(source, open) =>
            {
                at = open;
            }
            _ => return at,
        }
    }
}

/// Where a new rule for a class goes, in a media query or in none: after those that it wins over
/// and before those that win over it. A query that is there already is used if it is in between.
fn new_rule(source: &str, rules: &[Rule], name: &str, query: Option<&str>, text: &str) -> Change {
    let line = newline(source);
    let unit = unit_of(source);
    let rule_in = |indent: &str| {
        let said = match text {
            "" => String::new(),
            _ => format!("{indent}{unit}{text};{line}"),
        };
        format!("{indent}{name} {{{line}{said}{indent}}}")
    };
    let at_end = |said: String| {
        let start = if source.starts_with('\u{feff}') { 3 } else { 0 };
        let to = trim_end(source, start, source.len());
        let gap = if to > start {
            line.repeat(2)
        } else {
            String::new()
        };
        Change {
            range: Range {
                start: to,
                end: source.len(),
            },
            text: gap + &said + line,
        }
    };
    let before = |rule: &Rule, said: String| {
        Change::insert(above(source, rule.start), said + &line.repeat(2))
    };
    let mut own: Vec<&Rule> = Vec::new();
    for rule in rules.iter().filter(|r| names(&r.prelude, name)) {
        let mut top = rule;
        while let Some(parent) = top.parent {
            top = &rules[parent];
        }
        if own.last().is_none_or(|last| last.start != top.start) {
            own.push(top);
        }
    }
    let Some(query) = query else {
        return match own.first() {
            Some(first) => before(first, rule_in("")),
            None => at_end(rule_in("")),
        };
    };
    let wins = |rule: &&&Rule| is_query(rule) && is_narrower(&query_in(rule), query);
    let next = own.len() - own.iter().rev().take_while(wins).count();
    let first = own.get(next);
    let last = next.checked_sub(1).map(|i| own[i]);
    let block = rules.iter().rev().find(|r| {
        is_query(r)
            && query_in(r) == bare(query)
            && last.is_none_or(|last| r.start > last.start)
            && first.is_none_or(|first| r.start < first.start)
    });
    if let Some(block) = block {
        let start = trim_end(source, block.open, block.close);
        let outer = indent_of(source, block.start);
        let gap = line.repeat(if start == block.open { 1 } else { 2 });
        let said = rule_in(&format!("{outer}{unit}"));
        return Change {
            range: Range {
                start,
                end: block.close,
            },
            text: format!("{gap}{said}{line}{outer}"),
        };
    }
    let said = format!("@media {query} {{{line}{}{line}}}", rule_in(unit));
    let Some(last) = last else {
        return match first {
            Some(first) => before(first, said),
            None => at_end(said),
        };
    };
    let mut start = last.close + 1;
    start += trailing_comment(&source[start..]);
    // Something can follow on the same line, or right on the next one.
    let ends = |text: &str| text.is_empty() || text.starts_with('\n') || text.starts_with("\r\n");
    let rest = source[start..].trim_start_matches([' ', '\t']);
    let (end, gap) = if !ends(rest) {
        (source.len() - rest.len(), 2)
    } else {
        let after = rest.trim_start_matches('\r').strip_prefix('\n');
        let next = after.map_or("", |a| a.trim_start_matches([' ', '\t']));
        (start, usize::from(!ends(next)))
    };
    let (blank, gap) = (line.repeat(2), line.repeat(gap));
    Change {
        range: Range { start, end },
        text: format!("{blank}{said}{gap}"),
    }
}

/// Without a rule and the space in front of it, or behind the first one.
fn without_rule(source: &str, rule: &Rule) -> Change {
    let before = trim_end(source, 0, rule.start);
    let end = rule.close + 1;
    let is_first = before == 0 || source[..before].ends_with(['{', '\u{feff}']);
    let (start, end) = if is_first {
        let blanks = source.as_bytes()[end..]
            .iter()
            .take_while(|&&b| is_space(b));
        let end = end + blanks.count();
        let is_only = source[end..].starts_with('}');
        (if is_only { before } else { rule.start }, end)
    } else {
        (before, end)
    };
    Change {
        range: Range { start, end },
        text: String::new(),
    }
}

/// Applies steps, or none of them. `rule` makes rules and `remove` takes them away, which is what
/// the others are called differently after.
pub fn edit(
    source: &str,
    steps: &[(usize, &Action)],
    catalog: &Catalog,
) -> Result<(String, Vec<NodeRemap>), (usize, EditError)> {
    let first = steps.first().map_or(0, |(index, _)| *index);
    let count = read(source).ok_or((first, EditError::Syntax))?.len();
    // Where each rule is now, or nothing for one that is gone.
    let mut places: Vec<Option<usize>> = (0..count).map(Some).collect();
    let mut source = source.to_owned();
    for (index, action) in steps {
        source = step(&source, action, catalog, &mut places).map_err(|error| (*index, error))?;
    }
    let nodes = places.iter().enumerate().map(|(from, to)| NodeRemap {
        from: format!("r{from}"),
        to: to.map(|to| format!("r{to}")),
    });
    Ok((source, nodes.collect()))
}

fn step(
    source: &str,
    action: &Action,
    catalog: &Catalog,
    places: &mut [Option<usize>],
) -> Result<String, EditError> {
    let rules = read(source).ok_or(EditError::Syntax)?;
    let place = |id: &str| {
        let found = (0..places.len()).find(|i| id == format!("r{i}"));
        found.and_then(|i| places[i]).ok_or(EditError::UnknownNode)
    };
    match action {
        Action::Set {
            id,
            name,
            value,
            path,
            ..
        } => declare(
            source,
            &rules,
            place(id)?,
            (name, Some(value)),
            path,
            catalog,
        ),
        Action::Unset { id, name, path, .. } => {
            declare(source, &rules, place(id)?, (name, None), path, catalog)
        }
        Action::Remove { id, .. } => {
            let at = place(id)?;
            let rule = &rules[at];
            if lock_of(source, &rules, at).is_some() || rule.inner.is_some() {
                return Err(EditError::LockedProperty);
            }
            let mut first = at;
            let mut next = apply(source, &[without_rule(source, rule)]);
            let left = read(&next).ok_or(EditError::InvalidValue)?;
            // A query without a rule says nothing. One with a comment stays.
            let around = rule.parent.filter(|p| p + 1 == at).map(|p| &left[p]);
            if let Some(around) = around
                && trim_end(&next, around.open, around.close) == around.open
            {
                let change = without_rule(&next, around);
                next = apply(&next, &[change]);
                first = at - 1;
            }
            let gone = at + 1 - first;
            if read(&next).map(|r| r.len()) != Some(rules.len() - gone) {
                return Err(EditError::InvalidValue);
            }
            for place in places.iter_mut() {
                *place = place
                    .filter(|p| !(first..=at).contains(p))
                    .map(|p| if p > at { p - gone } else { p });
            }
            Ok(next)
        }
        Action::Rule {
            id,
            query,
            name,
            value,
        } => {
            let query = query.as_deref();
            let is_plain = |c: char| c.is_ascii_alphanumeric() || " ().:<>=,%-".contains(c);
            let is_sound = |q: &str| !q.is_empty() && q.len() <= 200 && q.chars().all(is_plain);
            if !is_class(id) || !query.is_none_or(is_sound) {
                return Err(EditError::InvalidValue);
            }
            let is_same = |rule: &Rule| {
                let around = rule.parent.map(|parent| &rules[parent]);
                rule.prelude == *id
                    && match (query, around) {
                        (None, None) => true,
                        (Some(query), Some(around)) => {
                            is_query(around) && query_in(around) == bare(query)
                        }
                        _ => false,
                    }
            };
            let name = name.as_deref().filter(|n| !n.is_empty());
            let spec = name.map(|n| spec_of(catalog, n).ok_or(EditError::UnknownProperty));
            let spec = spec.transpose()?;
            if let Some(at) = rules.iter().position(is_same) {
                let Some(name) = name else {
                    return Ok(source.into());
                };
                let value = value.as_ref().ok_or(EditError::InvalidValue)?;
                return declare(source, &rules, at, (name, Some(value)), &[], catalog);
            }
            let text = match (name, spec) {
                (Some(name), Some(spec)) => {
                    let value = value.as_ref().ok_or(EditError::InvalidValue)?;
                    format!("{name}: {}", text_of(spec, value, catalog)?)
                }
                _ => String::new(),
            };
            let change = new_rule(source, &rules, id, query, &text);
            let before = (rules.iter())
                .filter(|r| r.start < change.range.start)
                .count();
            let next = apply(source, &[change]);
            // Whatever the query contains, it must be nothing else than that.
            let more = read(&next).and_then(|after| {
                let more = after.len().checked_sub(rules.len())?;
                let made = after.get((before + more).checked_sub(1)?)?;
                let said = made.declarations.iter();
                let said: Vec<_> = said.map(|d| format!("{}: {}", d.name, d.value)).collect();
                let is_there = match (query, made.parent.map(|parent| &after[parent])) {
                    (None, None) => true,
                    (Some(query), Some(around)) => {
                        is_query(around) && query_in(around) == bare(query)
                    }
                    _ => false,
                };
                let is_right = made.prelude == *id && said.join(",") == text;
                let is_one = more == 1 || (more == 2 && query.is_some());
                (is_there && is_right && is_one).then_some(more)
            });
            let more = more.ok_or(EditError::InvalidValue)?;
            for place in places.iter_mut().flatten().filter(|p| **p >= before) {
                *place += more;
            }
            Ok(next)
        }
        _ => Err(EditError::UnsupportedCommand),
    }
}

/// Changes one declaration of a rule, or takes it away without a value.
fn declare(
    source: &str,
    rules: &[Rule],
    at: usize,
    (name, value): (&str, Option<&Value>),
    path: &[Step],
    catalog: &Catalog,
) -> Result<String, EditError> {
    let rule = &rules[at];
    if !path.is_empty() {
        return Err(EditError::InvalidPath);
    }
    let old = rule.declarations.iter().find(|d| d.name == name);
    let is_locked = |d: &Declaration| declaration_lock(source, catalog, rule, d).is_some();
    if lock_of(source, rules, at).is_some() || old.is_some_and(is_locked) {
        return Err(EditError::LockedProperty);
    }
    let spec = spec_of(catalog, name).ok_or(EditError::UnknownProperty)?;
    let text = value.map(|v| text_of(spec, v, catalog)).transpose()?;
    let count = rule.declarations.len();
    let (change, wanted) = match (&text, old) {
        (None, None) => return Ok(source.into()),
        (None, Some(old)) => (removed(source, old), count - 1),
        (Some(text), Some(old)) => {
            let range = Range {
                start: old.from,
                end: old.to,
            };
            let text = text.clone();
            (Change { range, text }, count)
        }
        (Some(text), None) => (added(source, rule, &format!("{name}: {text}")), count + 1),
    };
    let next = apply(source, &[change]);
    // Whatever a value contains, it must not reach beyond its declaration.
    let sound = read(&next).is_some_and(|after| {
        after.len() == rules.len() && {
            let now = &after[at].declarations;
            let found = now.iter().find(|d| d.name == name).map(|d| d.value);
            now.len() == wanted && found == text.as_deref()
        }
    });
    if sound {
        Ok(next)
    } else {
        Err(EditError::InvalidValue)
    }
}

/// The rules that differ, by their selectors.
pub fn summarize(before: &str, after: &str, file: &str, bytes: usize) -> ChangeSummary {
    let (old, new) = (
        read(before).unwrap_or_default(),
        read(after).unwrap_or_default(),
    );
    let says = |rule: &Rule| -> Vec<(String, String)> {
        let own = rule.declarations.iter();
        own.map(|d| (d.name.into(), d.value.into())).collect()
    };
    let symbol = |rule: &Rule, change| SymbolChange {
        name: rule.prelude.clone(),
        change,
    };
    let symbols = if old.len() == new.len() {
        (old.iter().zip(&new))
            .filter(|(a, b)| a.prelude != b.prelude || says(a) != says(b))
            .map(|(_, b)| symbol(b, ChangeKind::Modified))
            .collect()
    } else {
        // The same selector can be there in several queries.
        let places = |rules: &[Rule]| -> Vec<(Option<String>, String)> {
            let around = |r: &Rule| r.parent.map(|p| rules[p].prelude.clone());
            rules
                .iter()
                .map(|r| (around(r), r.prelude.clone()))
                .collect()
        };
        let missing = |from: &[Rule], other: &[Rule], change| -> Vec<SymbolChange> {
            let others = places(other);
            (from.iter().zip(places(from)))
                .filter(|(_, place)| !others.contains(place))
                .map(|(r, _)| r)
                .map(|r| symbol(r, change))
                .collect()
        };
        let mut all = missing(&old, &new, ChangeKind::Removed);
        all.extend(missing(&new, &old, ChangeKind::Added));
        all
    };
    ChangeSummary {
        file: file.into(),
        symbols_changed: symbols,
        bytes_changed: bytes,
        ..ChangeSummary::default()
    }
}

/// The look of a file is the same kind of change as the elements it is for.
pub fn permit(scope: &Scope, source: &str, action: &Action) -> Result<(), CodeError> {
    if !scope.targets.contains(&Target::File) {
        let id = match action {
            Action::Set { id, .. }
            | Action::Unset { id, .. }
            | Action::Rule { id, .. }
            | Action::Remove { id, .. } => id.as_str(),
            _ => "",
        };
        let rules = read(source).unwrap_or_default();
        let at = id.strip_prefix('r').and_then(|i| i.parse::<usize>().ok());
        let rule = at.and_then(|i| rules.get(i));
        let name = rule.map_or_else(|| id.to_owned(), |r| r.prelude.clone());
        return Err(CodeError::OutOfScope(name));
    }
    if !scope.allow.jsx {
        return Err(CodeError::OperationDenied("JSX"));
    }
    Ok(())
}

/// Whether a task may write all of a style sheet.
pub fn permit_all(scope: &Scope) -> Result<(), CodeError> {
    if !scope.targets.contains(&Target::File) {
        return Err(CodeError::OutOfScope("the style sheet".into()));
    }
    if !scope.allow.jsx {
        return Err(CodeError::OperationDenied("JSX"));
    }
    Ok(())
}

/// What the rules are called in another text, or nothing if one of the two has a syntax error.
/// Those before and after the place that differs are the same.
pub fn moved(before: &str, after: &str) -> Option<Vec<NodeRemap>> {
    let (old, new) = (read(before)?, read(after)?);
    let same = |(a, b): &(&Rule, &Rule)| a.prelude == b.prelude && a.depth == b.depth;
    let most = old.len().min(new.len());
    let first = old.iter().zip(&new).take_while(same).count();
    let rest = old.iter().rev().zip(new.iter().rev());
    let last = rest.take(most - first).take_while(same).count();
    let to = |i: usize| {
        if i < first {
            Some(i)
        } else if i + last >= old.len() {
            Some(i + new.len() - old.len())
        } else {
            None
        }
    };
    let nodes = (0..old.len()).map(|i| NodeRemap {
        from: format!("r{i}"),
        to: to(i).map(|i| format!("r{i}")),
    });
    Some(nodes.collect())
}

/// The commands without batches around them. History belongs to the server.
pub fn flatten<'a>(command: &'a Command, steps: &mut Vec<&'a Action>) {
    match &command.action {
        Action::Batch { commands } => commands.iter().for_each(|c| flatten(c, steps)),
        action => steps.push(action),
    }
}
