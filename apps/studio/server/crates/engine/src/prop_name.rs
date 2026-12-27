//! The names that a property of a component can have. `prop-name.ts` has the same rules.

const WORDS: &str = "arguments as async await break case catch class const continue debugger default \
    delete do else enum eval export extends false finally for function if implements import in \
    instanceof interface let new null package private protected public return static super switch \
    this throw true try typeof undefined var void while with yield";

/// What others call it.
fn usual(name: &str) -> Option<&'static str> {
    Some(match name {
        "children" => "content",
        "class" | "className" | "style" => "look",
        "for" => "htmlFor",
        "key" => "itemKey",
        "ref" => "elementRef",
        _ => return None,
    })
}

fn is_plain(name: &str) -> bool {
    name.starts_with(|c: char| c.is_ascii_lowercase())
        && name.chars().all(|c| c.is_ascii_alphanumeric())
}

fn is_free(name: &str) -> bool {
    is_plain(name) && !WORDS.split(' ').any(|word| word == name) && usual(name).is_none()
}

/// A name like this one that a property can have, or nothing if none of it is left.
fn better_name(name: &str) -> Option<String> {
    if let Some(name) = usual(name) {
        return Some(name.into());
    }
    let mut own = String::new();
    for word in name.split(|c: char| !c.is_ascii_alphanumeric()) {
        if own.is_empty() {
            own += word;
        } else {
            let (first, rest) = word.split_at(word.len().min(1));
            own += &first.to_ascii_uppercase();
            own += rest;
        }
    }
    let own = own.trim_start_matches(|c: char| c.is_ascii_digit());
    let capitals = own.len()
        - own
            .trim_start_matches(|c: char| c.is_ascii_uppercase())
            .len();
    // The last one belongs to the word behind it.
    let is_word = own[capitals..].starts_with(|c: char| c.is_ascii_lowercase());
    let low = if is_word && capitals > 1 {
        capitals - 1
    } else {
        capitals
    };
    let own = own[..low].to_ascii_lowercase() + &own[low..];
    if own.is_empty() {
        return None;
    }
    if is_free(&own) {
        return Some(own);
    }
    Some(usual(&own).map_or_else(|| format!("{own}Value"), Into::into))
}

pub fn suggestion(name: Option<&str>) -> String {
    match name {
        Some(name) => format!(" Choose another name, such as {name}."),
        None => " Choose another name.".into(),
    }
}

/// Why no property of a component can have a name, or nothing.
pub fn problem_with(name: &str) -> Option<String> {
    if is_free(name) {
        return None;
    }
    let why = match name {
        "key" | "ref" => format!("React keeps the name {name} for itself."),
        "children" => "The name children is for what is inside of the component.".into(),
        "className" | "style" => {
            format!("The name {name} is for how an element looks, which React and Studio count on.")
        }
        _ if is_plain(name) => format!("{name} is a word of the language."),
        _ if !name.chars().all(|c| c.is_ascii_alphanumeric()) => {
            "A name has only letters from A to Z and digits.".into()
        }
        _ if name.starts_with(|c: char| c.is_ascii_uppercase()) => {
            "A name with a capital letter in front is one of a component.".into()
        }
        _ => "A name starts with a letter.".into(),
    };
    Some(why + &suggestion(better_name(name).as_deref()))
}
