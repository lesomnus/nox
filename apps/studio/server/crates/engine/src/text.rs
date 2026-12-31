//! Literal text in JSX: what a person reads in it, and how to change that with few changes to the
//! source. The TypeScript engine has the same rules in `text.ts`.

use std::borrow::Cow;

use oxc::syntax::xml_entities::XML_ENTITIES;

use crate::edit::{BLANKS, indent_of, is_block, newline};
use crate::parse::Range;
use crate::print::{self, is_control, is_space};
use crate::style::Style;

/// One character of the text and where the source has it.
pub struct Atom {
    pub char: char,
    pub start: usize,
    pub end: usize,
}

/// The character reference at the start of the text, and its length.
fn decode(text: &str) -> Option<(char, usize)> {
    let body = text.strip_prefix('&')?;
    let length = body
        .bytes()
        .take_while(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'#'))
        .count();
    if !body[length..].starts_with(';') {
        return None;
    }
    let name = &body[..length];
    let number = |digits: &str, radix| {
        let valid = !digits.is_empty() && digits.chars().all(|c| c.is_digit(radix));
        valid.then(|| u32::from_str_radix(digits, radix).ok())?
    };
    let char = match name.strip_prefix('#') {
        Some(code) => match code.strip_prefix('x') {
            Some(hex) => char::from_u32(number(hex, 16)?)?,
            None => char::from_u32(number(code, 10)?)?,
        },
        None => *XML_ENTITIES.get(name)?,
    };
    // Zero is not a character of its own.
    (char != '\0').then_some((char, length + 2))
}

/// The text of an attribute, whose character references stand for characters.
pub fn decoded(raw: &str) -> String {
    let mut atoms = Vec::new();
    read(raw, 0, raw.len(), &mut atoms);
    atoms.into_iter().map(|atom| atom.char).collect()
}

fn read(source: &str, start: usize, end: usize, atoms: &mut Vec<Atom>) {
    let mut at = start;
    while let Some(next) = source[at..end].chars().next() {
        let found = (next == '&').then(|| decode(&source[at..end])).flatten();
        let (char, length) = found.unwrap_or((next, next.len_utf8()));
        atoms.push(Atom {
            char,
            start: at,
            end: at + length,
        });
        at += length;
    }
}

fn is_margin(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\r')
}

/// What JSX makes of literal text: lines are trimmed, and joined with one space.
pub fn read_text(raw: &str) -> Vec<Atom> {
    let mut atoms: Vec<Atom> = Vec::new();
    let mut start = 0;
    let mut lines = raw.split('\n').peekable();
    while let Some(line) = lines.next() {
        let mut inner = line;
        if start > 0 {
            inner = inner.trim_start_matches(is_margin);
        }
        let from = start + line.len() - inner.len();
        if lines.peek().is_some() {
            inner = inner.trim_end_matches(is_margin);
        }
        if !inner.is_empty() {
            if let Some(last) = atoms.last().map(|a| a.end) {
                atoms.push(Atom {
                    char: ' ',
                    start: last,
                    end: from,
                });
            }
            read(raw, from, from + inner.len(), &mut atoms);
        }
        start += line.len() + 1;
    }
    atoms
}

/// The characters of a text in which nothing stands for something else.
pub fn read_as_is(text: &str) -> Vec<Atom> {
    text.char_indices()
        .map(|(start, char)| Atom {
            char,
            start,
            end: start + char.len_utf8(),
        })
        .collect()
}

fn join(atoms: &[Atom]) -> String {
    atoms.iter().map(|a| a.char).collect()
}

/// The text a person reads, or nothing when it has line breaks that tools disagree on.
pub fn text_of(raw: &str) -> Option<String> {
    let odd = raw.contains(['\u{2028}', '\u{2029}'])
        || raw
            .match_indices('\r')
            .any(|(at, _)| !raw[at + 1..].starts_with('\n'));
    (!odd).then(|| join(&read_text(raw)))
}

/// The value of a quoted attribute.
pub fn attribute_of(raw: &str) -> String {
    if !raw.contains('&') {
        return raw.into();
    }
    let mut atoms = Vec::new();
    read(raw, 0, raw.len(), &mut atoms);
    join(&atoms)
}

/// Writes only the characters that differ, so that untouched character references and line breaks
/// stay as they are. Also returns where the first change is.
fn splice(
    raw: &str,
    old: &[Atom],
    value: &str,
    escape: impl Fn(char) -> Option<&'static str>,
) -> Option<(String, usize)> {
    let next: Vec<char> = value.chars().collect();
    let common =
        |pairs: &mut dyn Iterator<Item = (char, char)>| pairs.take_while(|(a, b)| a == b).count();
    let chars = || old.iter().map(|a| a.char);
    let head = common(&mut chars().zip(next.iter().copied()));
    let rest = old.len().min(next.len()) - head;
    let tail = common(&mut chars().rev().zip(next.iter().rev().copied()).take(rest));
    let start = match head {
        0 => old.first().map_or(0, |a| a.start),
        _ => old[head - 1].end,
    };
    let end = match tail {
        0 => old.last().map_or(raw.len(), |a| a.end),
        _ => old[old.len() - tail].start,
    };
    let middle = &next[head..next.len() - tail];
    if middle.iter().any(|c| is_control(*c)) {
        return None;
    }
    let mut text = String::new();
    for (at, char) in middle.iter().enumerate() {
        if *char == '&' {
            // Written as it is unless what follows would make it a character reference.
            let follows: String = middle[at + 1..].iter().collect();
            let plain = decode(&format!("&{follows}{}", &raw[end..])).is_none();
            text += if plain { "&" } else { "&amp;" };
        } else if let Some(escaped) = escape(*char) {
            text += escaped;
        } else {
            text.push(*char);
        }
    }
    Some((format!("{}{text}{}", &raw[..start], &raw[end..]), start))
}

fn text_escape(char: char) -> Option<&'static str> {
    Some(match char {
        '<' => "&lt;",
        '>' => "&gt;",
        '{' => "&#123;",
        '}' => "&#125;",
        '\u{a0}' => "&nbsp;",
        _ => return None,
    })
}

/// The new text between quotes, or nothing when it needs an expression. New quotes in it stand for
/// themselves.
pub fn rewrite_attribute(raw: &str, value: &str) -> Option<String> {
    let mut old = Vec::new();
    read(raw, 0, raw.len(), &mut old);
    let (text, _) = splice(raw, &old, value, |_| None)?;
    (attribute_of(&text) == value).then_some(text)
}

pub fn is_wide(char: char) -> bool {
    matches!(u32::from(char),
        0x1100..=0x115f
        | 0x2e80..=0x303e
        | 0x3040..=0xa4cf
        | 0xac00..=0xd7a3
        | 0xf900..=0xfaff
        | 0xfe30..=0xfe6f
        | 0xff00..=0xff60
        | 0xffe0..=0xffe6
        | 0x1f300..=0x1f64f
        | 0x1f900..=0x1f9ff
        | 0x20000..=0x3fffd)
}

/// As many words as fit, but at least one, and the rest.
fn fill<'t>(style: &Style, text: &'t str, room: usize, after: usize) -> (&'t str, &'t str) {
    let columns = |text: &str| style.columns(text);
    if columns(text) + after <= room {
        return (text, "");
    }
    let bytes = text.as_bytes();
    let is_blank = |at: usize| matches!(bytes.get(at), Some(b' ' | b'\t'));
    let mut best = None;
    for (at, _) in text.match_indices(' ') {
        // A line break stands for exactly one space.
        if at == 0 || at == text.len() - 1 || is_blank(at - 1) || is_blank(at + 1) {
            continue;
        }
        if best.is_some() && columns(&text[..at]) > room {
            break;
        }
        best = Some(at);
    }
    best.map_or((text, ""), |at| (&text[..at], &text[at + 1..]))
}

/// The rest of the line after a position, without its line break.
fn rest_of_line(source: &str, at: usize) -> &str {
    let rest = &source[at..];
    &rest[..rest.find(['\r', '\n']).unwrap_or(rest.len())]
}

fn margin(line: &str) -> &str {
    &line[..line.len() - line.trim_start_matches(BLANKS).len()]
}

/// Breaks the changed line where it became too long. What does not fit moves to the start of the
/// next line, until a line has room for it.
fn wrap(source: &str, range: Range, old: &str, text: String, at: usize, style: &Style) -> String {
    let (columns, limit) = (|text: &str| style.columns(text), style.width);
    let newline = newline(source);
    let line = source[..range.start].rfind('\n').map_or(0, |i| i + 1);
    let before = &source[line..range.start];
    let after = rest_of_line(source, range.end);
    let lines: Vec<&str> = text.split('\n').collect();
    let index = text[..at].matches('\n').count();
    let bare = |line: &'_ str| line.trim_end_matches(is_margin).len();
    let extent = |all: &[&str]| {
        let own = if index < all.len() - 1 {
            columns(&all[index][..bare(all[index])])
        } else {
            columns(all[index]) + columns(after)
        };
        own + if index > 0 { 0 } else { columns(before) }
    };
    let was: Vec<&str> = old.split('\n').collect();
    let width = extent(&lines);
    if width <= limit || (index < was.len() && width <= extent(&was)) {
        return text;
    }
    // Somebody breaks these lines by hand, or at another width. The words around the change stay.
    let is_over = |(i, line): (usize, &&str)| {
        let is_last = i == was.len() - 1;
        let indent = margin(line);
        let words = if is_last { line } else { &line[..bare(line)] };
        let words = words.trim_start_matches(BLANKS);
        let taken = columns(indent) + if i > 0 { 0 } else { columns(before) };
        let after = if is_last { columns(after) } else { 0 };
        !fill(style, words, limit.saturating_sub(taken), after)
            .1
            .is_empty()
    };
    if was.iter().enumerate().any(is_over) {
        return text;
    }
    let found = margin(lines.get(index.max(1)).copied().unwrap_or_default());
    let own = indent_of(source, range.start);
    let indent = if index > 0 || !found.is_empty() {
        found.to_string()
    } else {
        format!("{own}{}", style.step(own))
    };
    // The words of a line. The last one ends where the closing tag starts.
    let words = |i: usize| {
        if i < lines.len() - 1 {
            &lines[i][..bare(lines[i])]
        } else {
            lines[i]
        }
    };
    let mut wrapped: Vec<String> = Vec::new();
    let mut rest = match index {
        0 => words(0).to_string(),
        _ => words(index).get(found.len()..).unwrap_or_default().into(),
    };
    let mut next = index + 1;
    while !rest.is_empty() {
        let inside = !wrapped.is_empty() || index > 0;
        let last = next == lines.len();
        let taken = columns(if inside { &indent } else { before });
        let after = if last { columns(after) } else { 0 };
        let (head, tail) = fill(style, &rest, limit.saturating_sub(taken), after);
        wrapped.push(format!("{}{head}", if inside { &indent } else { "" }));
        rest = tail.to_string();
        if rest.is_empty() || last || print::is_blank(lines[next]) {
            continue;
        }
        rest = format!("{rest} {}", words(next).trim_start_matches(BLANKS));
        next += 1;
    }
    let mut result = String::with_capacity(text.len() + 32);
    for line in &lines[..index] {
        result += line;
        result += "\n";
    }
    result += &wrapped.join(newline);
    if next < lines.len() {
        result += newline;
        result += &lines[next..].join("\n");
    }
    result
}

/// Gives long text in an element that has its lines to itself lines of its own.
fn open(source: &str, element: Range, text: &str, style: &Style) -> String {
    let (columns, width) = (|text: &str| style.columns(text), style.width);
    let newline = newline(source);
    let indent = indent_of(source, element.start);
    let inner = format!("{indent}{}", style.step(indent));
    let room = width.saturating_sub(columns(&inner));
    let mut result = String::new();
    let mut rest = text;
    while !rest.is_empty() {
        let (head, tail) = fill(style, rest, room, 0);
        result += newline;
        result += &inner;
        result += head;
        rest = tail;
    }
    result + newline + indent
}

/// The new source of literal text at `range`. `element` is given when the text is all there is
/// between its tags.
pub fn rewrite_text(
    source: &str,
    range: Range,
    value: &str,
    style: &Style,
    element: Option<Range>,
) -> String {
    let (columns, limit) = (|text: &str| style.columns(text), style.width);
    let raw = range.of(source);
    let old = read_text(raw);
    let first = old.first().map_or(0, |a| a.start);
    let last = old.last().map_or(raw.len(), |a| a.end);
    let quoted = || {
        format!(
            "{}{}{}",
            &raw[..first],
            print::expression(value),
            &raw[last..]
        )
    };
    let mut text = value;
    let (mut lead, mut trail) = ("", "");
    if element.is_some() {
        if print::is_blank(value) {
            return quoted();
        }
        // Formatters drop or move spaces next to a tag.
        let moves = |next: Option<char>, now: Option<&Atom>| {
            next.is_some_and(|c| is_space(c) && c != '\u{a0}') && now.map(|a| a.char) != next
        };
        if moves(value.chars().next(), old.first()) || moves(value.chars().last(), old.last()) {
            return quoted();
        }
    } else {
        // A space next to a line break only survives as an expression.
        if let Some(rest) = text.strip_prefix(' ')
            && raw[..first].contains('\n')
        {
            (lead, text) = ("{\" \"}", rest);
        }
        if let Some(rest) = text.strip_suffix(' ')
            && raw[last..].contains('\n')
        {
            (trail, text) = ("{\" \"}", rest);
        }
    }
    let Some((mut result, at)) = splice(raw, &old, text, text_escape) else {
        return quoted();
    };
    if raw.contains('\n') {
        result = wrap(source, range, raw, result, at, style);
    } else if let Some(element) = element
        && !result.starts_with(is_space)
        && !result.ends_with(is_space)
        && is_block(source, element)
        && result.contains(' ')
    {
        let line = source[..range.start].rfind('\n').map_or(0, |i| i + 1);
        let around = columns(&source[line..range.start]) + columns(rest_of_line(source, range.end));
        let width = around + columns(&result);
        // One that was too long before is as somebody wants it.
        let was_over = around + columns(raw) > limit && raw.contains(' ');
        if width > limit && width > around + columns(raw) && !was_over {
            result = open(source, element, &result, style);
        }
    }
    if text_of(&result).as_deref() != Some(text) {
        return quoted();
    }
    if lead.is_empty() && trail.is_empty() {
        return result;
    }
    let atoms = read_text(&result);
    let first = atoms.first().map_or(0, |a| a.start);
    let last = atoms.last().map_or(result.len(), |a| a.end);
    let (before, middle, after) = (&result[..first], &result[first..last], &result[last..]);
    format!("{before}{lead}{middle}{trail}{after}")
}

/// Source on one line, cut to a length that fits into a model.
pub fn excerpt(source: &str, limit: usize) -> String {
    let text: Cow<str> = if source.contains('\n') {
        let lines = source.split('\n').map(|line| line.trim_matches(is_margin));
        Cow::Owned(
            lines
                .filter(|l| !l.is_empty())
                .collect::<Vec<_>>()
                .join(" "),
        )
    } else {
        Cow::Borrowed(source.trim_matches(is_margin))
    };
    if text.chars().nth(limit).is_none() {
        return text.into();
    }
    let end = text.char_indices().nth(limit - 1).map_or(0, |(at, _)| at);
    format!("{}…", text[..end].trim_end_matches(' '))
}
