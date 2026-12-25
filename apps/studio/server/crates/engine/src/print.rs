use std::io;

use serde::Serialize;

use crate::model::{Model, Value};

/// The characters `String.prototype.trim` removes, which differ from Unicode white space in Rust.
pub fn is_space(c: char) -> bool {
    matches!(
        c,
        '\t'..='\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}'
            | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}' | '\u{feff}'
    )
}

pub fn is_blank(text: &str) -> bool {
    text.chars().all(is_space)
}

/// Tabs, line breaks and other characters that need an escape.
pub fn is_control(c: char) -> bool {
    matches!(c, '\0'..='\u{1f}' | '\u{7f}' | '\u{2028}' | '\u{2029}')
}

fn json(value: &Value) -> String {
    match value {
        Value::Boolean(value) => value.to_string(),
        Value::Number(value) => number(*value),
        Value::Text(text) => serde_json::Value::from(text.as_str()).to_string(),
    }
}

fn number(value: f64) -> String {
    if value == 0.0 {
        return "0".into();
    }
    ryu_js::Buffer::new().format(value).into()
}

/// Literal JSX text, or an expression when JSX would read it differently.
pub fn content(text: &str) -> String {
    let plain = !text.is_empty()
        && !text.starts_with(is_space)
        && !text.ends_with(is_space)
        && !text.contains(|c| is_control(c) || matches!(c, '{' | '}' | '<' | '>' | '&'));
    if plain {
        text.into()
    } else {
        format!("{{{}}}", json(&Value::Text(text.into())))
    }
}

/// A whole attribute initializer, such as `"md"` or `{8}`. The current quote style wins when it can hold the value.
pub fn attribute(value: &Value, quote: char) -> String {
    if let Value::Text(text) = value
        && !text.contains(|c| is_control(c) || matches!(c, '\\' | '&'))
        && let Some(q) = [quote, '"'].into_iter().find(|q| !text.contains(*q))
    {
        return format!("{q}{text}{q}");
    }
    format!("{{{}}}", json(value))
}

/// A literal that is already inside an expression.
pub fn literal(value: &Value, quote: char) -> String {
    match value {
        Value::Text(text) if !text.contains(|c| is_control(c) || c == '\\' || c == quote) => {
            format!("{quote}{text}{quote}")
        }
        _ => json(value),
    }
}

/// Prints like `JSON.stringify`.
struct JavaScript;

impl serde_json::ser::Formatter for JavaScript {
    fn write_f64<W: ?Sized + io::Write>(&mut self, writer: &mut W, value: f64) -> io::Result<()> {
        writer.write_all(number(value).as_bytes())
    }
}

pub fn model(model: &Model) -> String {
    let mut out = Vec::new();
    let mut serializer = serde_json::Serializer::with_formatter(&mut out, JavaScript);
    // Writing strings and numbers to memory has no way to fail.
    let _ = model.serialize(&mut serializer);
    String::from_utf8(out).unwrap_or_default()
}
