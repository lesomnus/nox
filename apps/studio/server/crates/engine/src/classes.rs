//! Changes some classes of a list. The TypeScript engine has the same rules in `classes.ts`.

/// What separates classes in HTML.
const BLANK: [char; 5] = [' ', '\t', '\n', '\u{c}', '\r'];

pub fn split(text: &str) -> Vec<&str> {
    text.split(BLANK).filter(|name| !name.is_empty()).collect()
}

pub fn is_name(name: &str) -> bool {
    !name.is_empty() && !name.contains(BLANK)
}

/// The class list after a change. The classes to add take the place of the first one that goes, or
/// go to the end. Every other class stays as it is and where it is.
pub fn change<'a>(list: &[&'a str], add: &'a [String], remove: &[String]) -> Vec<&'a str> {
    let goes = |name: &str| remove.iter().any(|r| r == name);
    let mut next: Vec<&str> = list.iter().copied().filter(|name| !goes(name)).collect();
    let mut fresh: Vec<&str> = Vec::new();
    for name in add {
        if !next.contains(&name.as_str()) && !fresh.contains(&name.as_str()) {
            fresh.push(name);
        }
    }
    // Everything in front of the first one that goes stays.
    let first = list.iter().position(|name| goes(name));
    let at = first.unwrap_or(next.len());
    next.splice(at..at, fresh);
    next
}
