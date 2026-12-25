use crate::model::{Members, Value};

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

/// A literal on one line. Arrays and objects have spaces the way Prettier puts them.
pub fn json(value: &Value) -> String {
    match value {
        Value::Boolean(value) => value.to_string(),
        Value::Number(value) => number(*value),
        Value::Text(text) => serde_json::Value::from(text.as_str()).to_string(),
        Value::List(items) => {
            let items: Vec<String> = items.iter().map(json).collect();
            format!("[{}]", items.join(", "))
        }
        Value::Record(Members(members)) => {
            let member = |(name, value): &(String, Value)| format!("{name}: {}", json(value));
            let members: Vec<String> = members.iter().map(member).collect();
            format!("{{ {} }}", members.join(", "))
        }
    }
}

fn number(value: f64) -> String {
    if value == 0.0 {
        return "0".into();
    }
    ryu_js::Buffer::new().format(value).into()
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
