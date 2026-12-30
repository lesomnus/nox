//! The text between the tags of an element. The TypeScript engine has the same rules in
//! `content.ts`.

use crate::catalog::Kind;
use crate::document::Lines;
use crate::edit::Change;
use crate::error::EditError;
use crate::model::{Property, Value};
use crate::parse::{Child, Element, Literal, Parsed, Range};
use crate::print::{self, is_blank, is_space};
use crate::style::Style;
use crate::text::{Atom, excerpt, read_as_is, read_text, rewrite_text, text_of};

/// A child that says something. White space and comments between the others do not.
struct Piece {
    range: Range,
    kind: PieceKind,
}

enum PieceKind {
    Text(String),
    /// `{"text"}`, with the range of the string.
    Quoted(String, Range),
    Code,
    Element,
    /// Code with elements in it.
    Elements,
}

impl Piece {
    fn value(&self) -> Option<&str> {
        match &self.kind {
            PieceKind::Text(value) | PieceKind::Quoted(value, _) => Some(value),
            _ => None,
        }
    }

    fn written(&self) -> Option<&str> {
        self.value().filter(|value| !is_blank(value))
    }
}

pub struct Content<'d> {
    source: &'d str,
    element: Range,
    /// Between the tags. None without a closing tag.
    inner: Option<Range>,
    pieces: Vec<Piece>,
    /// Including white space and comments.
    count: usize,
}

fn field(name: String) -> Property {
    Property {
        name,
        kind: Some(Kind::Text),
        ..Property::default()
    }
}

impl<'d> Content<'d> {
    pub fn read(source: &'d str, parsed: &Parsed, element: &Element) -> Self {
        let piece = |child: &Child| {
            let (range, kind) = match child {
                Child::Empty => return None,
                Child::Element(range) => (*range, PieceKind::Element),
                Child::Text(range) => match text_of(range.of(source)) {
                    Some(text) if text.is_empty() => return None,
                    Some(text) => (*range, PieceKind::Text(text)),
                    None => (*range, PieceKind::Code),
                },
                Child::Expression(range, inner, Literal::Text(text)) => {
                    (*range, PieceKind::Quoted(text.clone(), *inner))
                }
                Child::Expression(range, ..) if parsed.has_element(*range) => {
                    (*range, PieceKind::Elements)
                }
                Child::Expression(range, ..) => (*range, PieceKind::Code),
            };
            Some(Piece { range, kind })
        };
        Self {
            source,
            element: element.range,
            inner: element.closing.map(|closing| Range {
                start: element.opening.end,
                end: closing,
            }),
            pieces: element.children.iter().filter_map(piece).collect(),
            count: element.children.len(),
        }
    }

    /// The text as `content`, and what tells the layer from others. Text next to expressions or
    /// elements is locked as a whole, and its literal parts are `content.0` and so on. `only` says
    /// that the component holds nothing but text and small elements. Children that are layers by
    /// themselves are not repeated as text.
    pub fn describe(
        &self,
        only: bool,
        is_layer: impl Fn(Range) -> bool,
        lines: &Lines,
    ) -> (Vec<Property>, Option<String>) {
        let nothing = (Vec::new(), None);
        let Some(inner) = self.inner else {
            return nothing;
        };
        let text = |name: String, value: &str| Property {
            value: Some(Value::Text(value.into())),
            ..field(name)
        };
        let all = &self.pieces;
        match all.as_slice() {
            [] if only && is_blank(inner.of(self.source)) => {
                return (vec![text("content".into(), "")], None);
            }
            [] => return nothing,
            [piece] => {
                if let Some(value) = piece.value() {
                    if is_blank(value) && !matches!(piece.kind, PieceKind::Quoted(..)) {
                        return nothing;
                    }
                    return (vec![text("content".into(), value)], Some(value.into()));
                }
            }
            _ => {}
        }
        let is_layer = |p: &&Piece| matches!(p.kind, PieceKind::Element) && is_layer(p.range);
        let layers = all.iter().filter(is_layer).count();
        let says = |p: &Piece| p.written().is_some() || matches!(p.kind, PieceKind::Code);
        if layers == all.len() || (!only && !all.iter().any(says)) {
            return nothing;
        }
        let lock = |name: String, range: Range| {
            let text = range.of(self.source);
            let blank = text.len() - text.trim_start_matches(is_space).len();
            Property {
                locked: Some(excerpt(text, 200)),
                line: Some(lines.at(range.start + blank)),
                ..field(name)
            }
        };
        let mut fields = vec![lock("content".into(), inner)];
        if all.len() > 1 && all.iter().any(|p| p.written().is_some()) {
            // A space between elements is no place, but it counts for the names.
            let mut spaces = 0;
            for (index, piece) in all.iter().enumerate() {
                let name = format!("content.{index}");
                match (piece.written(), piece.value()) {
                    (Some(value), _) => fields.push(Property {
                        place: (spaces > 0).then_some(index - spaces),
                        ..text(name, value)
                    }),
                    (None, Some(_)) => {
                        let is_space = matches!(piece.kind, PieceKind::Text(_))
                            && is_blank(piece.range.of(self.source));
                        spaces += usize::from(is_space);
                    }
                    (None, None) => fields.push(lock(name, piece.range)),
                }
            }
        }
        // The source of other layers says little about this one.
        let hides = layers > 0 || all.iter().any(|p| matches!(p.kind, PieceKind::Elements));
        let label = if hides {
            all.iter()
                .find_map(Piece::written)
                .filter(|_| all.len() > 1)
                .map(Into::into)
        } else {
            fields[0].locked.clone()
        };
        (fields, label)
    }

    /// The text that is all an element has, as it is in the source, and what stands for it.
    pub fn sole(&self) -> Option<Range> {
        match self.pieces.as_slice() {
            [piece] if piece.value().is_some() => Some(piece.range),
            _ => None,
        }
    }

    /// What a content field means, and whether that is everything.
    fn piece(&self, name: &str) -> Result<(&Piece, bool), EditError> {
        let part = name.strip_prefix("content.");
        let index = match part {
            Some(index) => index.parse().ok(),
            None => (name == "content" && self.pieces.len() == 1).then_some(0),
        };
        let piece = index.and_then(|index: usize| self.pieces.get(index));
        let piece = piece.ok_or(EditError::UnknownProperty)?;
        Ok((piece, part.is_none()))
    }

    /// Puts tags around some characters of a text, or up to its end. Everything else stays as it is
    /// in the source, and white space at the ends of these characters stays outside.
    pub fn wrap(
        &self,
        name: &str,
        (start, end): (usize, Option<usize>),
        (open, close): (&str, &str),
    ) -> Result<Change, EditError> {
        let around = |range: Range| Change {
            range,
            text: format!("{open}{}{close}", range.of(self.source)),
        };
        let is_whole = start == 0 && end.is_none();
        // Texts and code next to each other are one text to whoever reads them.
        if name == "content" && self.pieces.len() > 1 {
            let is_words = |p: &Piece| !matches!(p.kind, PieceKind::Element | PieceKind::Elements);
            let inner = self.inner.ok_or(EditError::LockedProperty)?;
            if !is_whole || !self.pieces.iter().all(is_words) {
                return Err(EditError::LockedProperty);
            }
            let raw = inner.of(self.source);
            let start = inner.start + raw.len() - raw.trim_start_matches(is_space).len();
            let end = inner.start + raw.trim_end_matches(is_space).len();
            return Ok(around(Range { start, end }));
        }
        let (piece, _) = self.piece(name)?;
        // Code has no characters to count.
        if matches!(piece.kind, PieceKind::Code) && is_whole {
            return Ok(around(piece.range));
        }
        let raw = piece.range.of(self.source);
        let atoms = match &piece.kind {
            PieceKind::Text(_) => read_text(raw),
            PieceKind::Quoted(value, _) => read_as_is(value),
            _ => return Err(EditError::LockedProperty),
        };
        let mut end = end.unwrap_or(atoms.len());
        let mut start = start;
        if end > atoms.len() || start >= end {
            return Err(EditError::InvalidValue);
        }
        while start < end && is_space(atoms[start].char) {
            start += 1;
        }
        while start < end && is_space(atoms[end - 1].char) {
            end -= 1;
        }
        if start == end {
            return Err(EditError::InvalidValue);
        }
        let (from, to) = (atoms[start].start, atoms[end - 1].end);
        if let PieceKind::Quoted(value, _) = &piece.kind {
            let part = |text: &str| match text {
                "" => String::new(),
                _ => print::expression(text),
            };
            let (before, inner, after) = (&value[..from], &value[from..to], &value[to..]);
            let is_plain = |c: char| {
                !matches!(c, '<' | '>' | '{' | '}' | '&' | '\u{a0}') && !print::is_control(c)
            };
            let inner = if inner.chars().all(is_plain) {
                inner.into()
            } else {
                part(inner)
            };
            return Ok(Change {
                range: piece.range,
                text: format!("{}{open}{inner}{close}{}", part(before), part(after)),
            });
        }
        // The space that a line break stands for is lost next to a tag.
        let is_break = |atom: Option<&Atom>| {
            atom.is_some_and(|a| a.char == ' ' && raw[a.start..a.end].contains('\n'))
        };
        let before = start.checked_sub(1).and_then(|at| atoms.get(at));
        let before = before.filter(|a| is_break(Some(a)));
        let first = before.map_or(from, |a| a.start);
        let lead = before.map_or(String::new(), |a| {
            format!("{{\" \"}}{}", &raw[a.start..a.end])
        });
        let trail = if is_break(atoms.get(end)) {
            "{\" \"}"
        } else {
            ""
        };
        Ok(Change {
            range: Range {
                start: piece.range.start + first,
                end: piece.range.start + to,
            },
            text: format!("{lead}{open}{}{close}{trail}", &raw[from..to]),
        })
    }

    /// Replaces the text of a content field that is not locked.
    pub fn change(&self, name: &str, value: &str, style: &Style) -> Result<Change, EditError> {
        let inner = self.inner.ok_or(EditError::LockedProperty)?;
        if self.pieces.is_empty() {
            return Ok(Change {
                range: inner,
                text: if is_blank(value) {
                    print::expression(value)
                } else {
                    rewrite_text(self.source, inner, value, style, Some(self.element))
                },
            });
        }
        let (piece, is_sole) = self.piece(name)?;
        match &piece.kind {
            PieceKind::Quoted(old, range) => {
                let quote = if range.of(self.source).starts_with('\'') {
                    '\''
                } else {
                    '"'
                };
                Ok(Change {
                    range: *range,
                    text: print::string(value, Some((quote, old.as_str()))),
                })
            }
            PieceKind::Text(_) => {
                // A comment next to the text is not white space, so the text is not alone.
                let is_alone = is_sole && self.count == 1;
                let element = is_alone.then_some(self.element);
                Ok(Change {
                    range: piece.range,
                    text: rewrite_text(self.source, piece.range, value, style, element),
                })
            }
            _ => Err(EditError::LockedProperty),
        }
    }
}
