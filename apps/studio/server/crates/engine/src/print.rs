use oxc::syntax::identifier::is_identifier_name;

use crate::model::{Members, Value};
use crate::text::rewrite_attribute;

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
pub fn nested(value: &Value) -> String {
    match value {
        Value::Boolean(value) => value.to_string(),
        Value::Number(value) => number(*value),
        Value::Text(text) => string(text, None),
        Value::List(items) => {
            let items: Vec<String> = items.iter().map(nested).collect();
            format!("[{}]", items.join(", "))
        }
        Value::Record(Members(members)) => {
            let member =
                |(own, value): &(String, Value)| format!("{}: {}", name(own), nested(value));
            let members: Vec<String> = members.iter().map(member).collect();
            if members.is_empty() {
                return "{}".into();
            }
            format!("{{ {} }}", members.join(", "))
        }
    }
}

/// The name of a member of an object. Prettier leaves the quotes of rare letters.
pub fn name(name: &str) -> String {
    let is_rare = |c: char| c > '\u{ffff}' || matches!(c, '\u{200c}' | '\u{200d}');
    if is_identifier_name(name) && !name.contains(is_rare) {
        name.into()
    } else {
        string(name, None)
    }
}

fn number(value: f64) -> String {
    if value == 0.0 {
        return "0".into();
    }
    ryu_js::Buffer::new().format(value).replace("e+", "e")
}

/// The quotes around a string that Prettier picks: the usual ones, unless the others need fewer
/// escapes.
pub fn quote_for(value: &str, usual: char) -> char {
    let other = if usual == '"' { '\'' } else { '"' };
    let count = |quote: char| value.matches(quote).count();
    if count(usual) > count(other) {
        other
    } else {
        usual
    }
}

/// The usual quotes of a file, given the ones around a string of it.
fn usual_quote((quote, old): (char, &str)) -> char {
    if quote == '\'' && quote_for(old, '"') == '\'' {
        '"'
    } else {
        quote
    }
}

/// A string in JavaScript. `old` is the quote and the value of the string it replaces.
pub fn string(value: &str, old: Option<(char, &str)>) -> String {
    let quote = quote_for(value, old.map_or('"', usual_quote));
    let json = serde_json::Value::from(value).to_string();
    if quote == '"' {
        return json;
    }
    let mut text = String::with_capacity(json.len() + 2);
    text.push('\'');
    let mut chars = json[1..json.len() - 1].chars();
    while let Some(char) = chars.next() {
        match char {
            '\\' => match chars.next() {
                Some('"') => text.push('"'),
                next => {
                    text.push('\\');
                    text.extend(next);
                }
            },
            '\'' => text.push_str("\\'"),
            _ => text.push(char),
        }
    }
    text.push('\'');
    text
}

/// Text that JSX would read differently without quotes.
pub fn expression(value: &str) -> String {
    format!("{{{}}}", string(value, None))
}

/// A whole attribute initializer, such as `"md"` or `{8}`. `old` is the quote and the source of
/// what was between the quotes, which keeps its spelling.
pub fn attribute(value: &Value, old: Option<(char, &str)>) -> String {
    let Value::Text(value) = value else {
        return format!("{{{}}}", nested(value));
    };
    let Some(raw) = rewrite_attribute(old.map_or("", |(_, raw)| raw), value) else {
        return expression(value);
    };
    let plain = |text: &str| text.replace("&quot;", "\"").replace("&apos;", "'");
    let text = plain(&raw);
    let usual = old.map_or('"', |(quote, raw)| usual_quote((quote, &plain(raw))));
    let quote = quote_for(&text, usual);
    let escaped = if quote == '"' { "&quot;" } else { "&apos;" };
    format!("{quote}{}{quote}", text.replace(quote, escaped))
}

/// A literal that is already inside an expression.
pub fn literal(value: &Value, old: Option<(char, &str)>) -> String {
    match value {
        Value::Text(text) => string(text, old),
        _ => nested(value),
    }
}
