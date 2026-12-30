//! Addresses in fixed values that can come from anywhere, such as the clipboard.
//!
//! Nothing that is pasted loads a file from another computer or runs, so nobody has to agree to it
//! as to code. See `reach.rs` for that. Matches `src/source/address.ts` of the page.

/// What a CSS value loads something with, or runs.
const LOADERS: [&str; 7] = [
    "url(",
    "image(",
    "image-set(",
    "src(",
    "@import",
    "expression(",
    "-moz-binding",
];
/// What a person reads and no browser looks into.
const WORDS: [&str; 6] = ["title", "alt", "label", "name", "value", "defaultValue"];
const UNKNOWN: &str = "is an address that Studio does not know";

/// Text of CSS without its escapes.
pub(crate) fn unescaped(text: &str) -> String {
    let mut plain = String::new();
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '\\' {
            plain.push(c);
            continue;
        }
        let mut digits = String::new();
        while digits.len() < 6
            && let Some(digit) = chars.next_if(char::is_ascii_hexdigit)
        {
            digits.push(digit);
        }
        match u32::from_str_radix(&digits, 16) {
            Ok(code) => {
                plain.extend(char::from_u32(code));
                chars.next_if(char::is_ascii_whitespace);
            }
            Err(_) => plain.extend(chars.next()),
        }
    }
    plain
}

/// Whether a value of CSS, or a class that has one in it, can name a file.
fn loads(text: &str) -> bool {
    let css = unescaped(text).to_ascii_lowercase();
    LOADERS.iter().any(|word| css.contains(word))
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Lead {
    Own,
    Site,
    Data,
    Contact,
    Other,
}

/// Where an address leads, as a browser reads it.
fn lead_of(text: &str) -> Lead {
    let url: String = text
        .trim_start_matches(|c: char| c <= ' ')
        .chars()
        .filter(|c| !matches!(c, '\t' | '\n' | '\r'))
        .map(|c| if c == '\\' { '/' } else { c })
        .collect();
    let scheme = url.split_once(':').map(|(scheme, _)| scheme).filter(|s| {
        s.starts_with(|c: char| c.is_ascii_alphabetic())
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.'))
    });
    match scheme.map(str::to_ascii_lowercase).as_deref() {
        None if url.starts_with("//") => Lead::Site,
        None => Lead::Own,
        Some("http" | "https") => Lead::Site,
        Some("data") => Lead::Data,
        Some("mailto" | "tel" | "sms") => Lead::Contact,
        Some(_) => Lead::Other,
    }
}

/// Why a fixed value of a property cannot come from anywhere, whatever the element. A link can lead
/// anywhere, because only a person follows it.
pub(crate) fn problem(name: &str, text: &str) -> Option<&'static str> {
    let lower = name.to_ascii_lowercase();
    if ["src", "poster", "action", "formaction"].contains(&lower.as_str()) {
        return match lead_of(text) {
            Lead::Own | Lead::Data => None,
            Lead::Site => Some("points to another site"),
            Lead::Contact | Lead::Other => Some(UNKNOWN),
        };
    }
    if lower.ends_with("srcset") {
        return Some("names files");
    }
    if lower.ends_with("href") {
        let leads = matches!(lead_of(text), Lead::Own | Lead::Site | Lead::Contact);
        return (!leads).then_some(UNKNOWN);
    }
    let is_words = WORDS.contains(&name) || name.starts_with("aria-") || name.starts_with("data-");
    (!is_words && loads(text)).then_some("loads a file from an address")
}
