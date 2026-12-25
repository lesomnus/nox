//! Adds and changes attributes. The TypeScript engine has the same rules in `attribute.ts`.

use crate::edit::{BLANKS, Change, after_on_line, indent_of, newline, starts_line};
use crate::error::EditError;
use crate::model::Value;
use crate::parse::{Attribute, Element, Initializer, Literal, Range};
use crate::print::{self, is_blank};
use crate::text::{attribute_of, rewrite_attribute};

/// The attributes with a name. There is more than one only by mistake.
pub fn named<'e>(
    element: &'e Element,
    key: &str,
) -> impl Iterator<Item = (Range, &'e Option<(Range, Initializer)>)> {
    element.attributes.iter().filter_map(move |a| match a {
        Attribute::Named {
            name, range, value, ..
        } if name == key => Some((*range, value)),
        _ => None,
    })
}

/// Whether the rest of a line is one comment.
fn is_comment(rest: &str) -> bool {
    let text = rest.trim_start_matches(BLANKS);
    text.starts_with("//")
        || text
            .strip_prefix("/*")
            .and_then(|body| body.split_once("*/"))
            .is_some_and(|(_, after)| after.trim_start_matches(BLANKS).is_empty())
}

/// Adds an attribute after the last one that `order` puts in front of it, or else in front of the
/// first one that comes later. It gets a line of its own when its neighbor has one. A line may
/// become too long: moving the other attributes to new lines is left to the formatter.
pub fn add(source: &str, element: &Element, name: &str, value: &Value, order: &[&str]) -> Change {
    let text = match value {
        Value::Boolean(true) => name.into(),
        _ => format!("{name}={}", print::attribute(value, '"')),
    };
    let attributes = &element.attributes;
    let place = |a: &&Attribute| {
        a.name()
            .and_then(|name| order.iter().position(|n| *n == name))
    };
    let own = order.iter().position(|n| *n == name);
    let previous = attributes.iter().rfind(|a| {
        let place = place(a);
        place.is_some() && place < own
    });
    let next = attributes
        .iter()
        .find(|a| place(a) > own)
        .filter(|_| previous.is_none());
    let Some(near) = previous
        .or(next)
        .or(attributes.last())
        .map(Attribute::range)
    else {
        return Change::insert(element.name_end, format!(" {text}"));
    };
    let line = starts_line(source, near.start)
        .then(|| format!("{}{}", newline(source), indent_of(source, near.start)));
    let gap = line.as_deref().unwrap_or(" ");
    if next.is_some() {
        return Change::insert(near.start, format!("{text}{gap}"));
    }
    let rest = after_on_line(source, near.end);
    let rest = rest.strip_suffix('\r').unwrap_or(rest);
    // A comment at the end of the line stays with the attribute it is about.
    let comment = if line.is_some() && is_comment(rest) {
        rest.len()
    } else {
        0
    };
    Change::insert(near.end + comment, format!("{gap}{text}"))
}

/// Whether nothing but an expression is between the braces.
fn fills_braces(source: &str, outer: Range, inner: Range) -> bool {
    let blank = |start, end| is_blank(Range { start, end }.of(source));
    blank(outer.start + 1, inner.start) && blank(inner.end, outer.end - 1)
}

fn quote(source: &str, range: Range) -> char {
    if range.of(source).starts_with('\'') {
        '\''
    } else {
        '"'
    }
}

/// Replaces the value of an attribute that has a literal.
pub fn change(source: &str, attribute: &Attribute, value: &Value) -> Result<Change, EditError> {
    let Attribute::Named {
        range,
        name_end,
        value: initializer,
        ..
    } = attribute
    else {
        return Err(EditError::LockedProperty);
    };
    let is_structure = matches!(value, Value::List(_) | Value::Record(_));
    let replace = |range: Range, text: String| Ok(Change { range, text });
    match initializer {
        None => Ok(Change::insert(
            range.end,
            format!("={}", print::attribute(value, '"')),
        )),
        Some((outer, Initializer::Quoted)) => {
            let quote = quote(source, *outer);
            if let Value::Text(text) = value {
                let raw = &source[outer.start + 1..outer.end - 1];
                let kept = (attribute_of(raw) != raw)
                    .then(|| rewrite_attribute(raw, text, quote))
                    .flatten();
                if let Some(kept) = kept {
                    return replace(*outer, format!("{quote}{kept}{quote}"));
                }
            }
            replace(*outer, print::attribute(value, quote))
        }
        Some((_, Initializer::Expression(inner, _))) if is_structure => {
            replace(*inner, print::json(value))
        }
        Some((_, Initializer::Expression(inner, Literal::Text(_)))) => {
            replace(*inner, print::literal(value, quote(source, *inner)))
        }
        // Drop the braces around a literal, unless they also hold a comment.
        Some((outer, Initializer::Expression(inner, _)))
            if fills_braces(source, *outer, *inner) =>
        {
            match value {
                Value::Boolean(true) => replace(
                    Range {
                        start: *name_end,
                        end: range.end,
                    },
                    String::new(),
                ),
                Value::Text(_) => replace(*outer, print::attribute(value, '"')),
                _ => replace(*inner, print::literal(value, '"')),
            }
        }
        Some((_, Initializer::Expression(inner, _))) => replace(*inner, print::literal(value, '"')),
        // Elements are never literals, so the property was locked.
        Some((_, Initializer::Other)) => Err(EditError::LockedProperty),
    }
}
