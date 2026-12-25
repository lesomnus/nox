//! Static DOM IDs. The TypeScript engine has the same rules in `ids.ts`.

use std::collections::{HashMap, HashSet};

use crate::document::Lines;
use crate::edit::Change;
use crate::model::Problem;
use crate::parse::{Attribute, Element, Initializer, Literal, Range};

/// A DOM ID, or a list of them, that is written as a string.
pub struct Use {
    range: Range,
    text: String,
    defines: bool,
    /// Not every render has it.
    conditional: bool,
}

/// Whether an attribute has an ID as its value, and if so whether it is the one that defines it.
fn role(attribute: &str) -> Option<bool> {
    match attribute {
        "id" | "titleId" => Some(true),
        "htmlFor"
        | "aria-labelledby"
        | "aria-describedby"
        | "aria-controls"
        | "aria-owns"
        | "aria-activedescendant"
        | "aria-details"
        | "aria-errormessage"
        | "aria-flowto" => Some(false),
        _ => None,
    }
}

/// Every static ID in the source, in order.
pub fn ids_in(source: &str, elements: &[Element]) -> Vec<Use> {
    let mut uses: Vec<Use> = Vec::new();
    for element in elements {
        for attribute in &element.attributes {
            let Attribute::Named {
                name,
                value: Some((outer, value)),
                ..
            } = attribute
            else {
                continue;
            };
            let Some(defines) = role(name) else { continue };
            let quoted = match value {
                Initializer::Quoted => *outer,
                Initializer::Expression(range, Literal::Text(_)) => *range,
                _ => continue,
            };
            let range = Range {
                start: quoted.start + 1,
                end: quoted.end - 1,
            };
            uses.push(Use {
                range,
                text: range.of(source).into(),
                defines,
                conditional: element.conditional,
            });
        }
    }
    uses.sort_by_key(|u| u.range.start);
    uses
}

fn is_within(range: Range, it: &Use) -> bool {
    range.start <= it.range.start && it.range.end <= range.end
}

fn defined(uses: &[Use]) -> HashSet<String> {
    (uses.iter().filter(|u| u.defines))
        .map(|u| u.text.clone())
        .collect()
}

/// A name next to an ID that nothing has yet: `name-2` continues with `name-3`.
fn next_name(text: &str, taken: &mut HashSet<String>) -> String {
    let base = text.trim_end_matches(|c: char| c.is_ascii_digit());
    let base = match base.strip_suffix('-') {
        Some(base) if !base.is_empty() && !text.ends_with('-') => base,
        _ => text,
    };
    let mut number = 2;
    while taken.contains(&format!("{base}-{number}")) {
        number += 1;
    }
    let name = format!("{base}-{number}");
    taken.insert(name.clone());
    name
}

fn renamed(it: &Use, names: &HashMap<&str, String>) -> Option<Change> {
    let ids = (it.text.split(' ')).map(|id| names.get(id).map_or(id, String::as_str));
    let text = ids.collect::<Vec<_>>().join(" ");
    (it.text != text).then_some(Change {
        range: it.range,
        text,
    })
}

/// Gives the IDs that a copy of the range defines new names, wherever the copy uses them.
pub fn rename_ids(uses: &[Use], range: Range) -> Vec<Change> {
    let mut taken = defined(uses);
    let inside = || uses.iter().filter(|u| is_within(range, u));
    let mut names: HashMap<&str, String> = HashMap::new();
    for Use { text, .. } in inside().filter(|u| u.defines && !u.text.is_empty()) {
        if !names.contains_key(text.as_str()) {
            names.insert(text, next_name(text, &mut taken));
        }
    }
    inside().filter_map(|u| renamed(u, &names)).collect()
}

/// Gives the IDs of an element that something before it has already new names. `around` is the
/// element and those around it, from the inside out. References follow in the widest of them where
/// no other element has the ID.
pub fn renumber_ids(uses: &[Use], around: &[Range]) -> Vec<Change> {
    let Some(own) = around.first() else {
        return Vec::new();
    };
    let mut taken = defined(uses);
    let mut changes = Vec::new();
    for (index, it) in uses.iter().enumerate() {
        let same = |i: usize| uses[i].defines && uses[i].text == it.text;
        if !it.defines || it.text.is_empty() || !is_within(*own, it) || !(0..index).any(same) {
            continue;
        }
        let alone = |range: &&Range| {
            !(0..uses.len()).any(|i| i != index && same(i) && is_within(**range, &uses[i]))
        };
        let widest = around.iter().rfind(alone);
        let names = HashMap::from([(it.text.as_str(), next_name(&it.text, &mut taken))]);
        let follows = |i: usize| {
            i == index || (!uses[i].defines && widest.is_some_and(|r| is_within(*r, &uses[i])))
        };
        for i in (0..uses.len()).filter(|i| follows(*i)) {
            if let Some(change) = renamed(&uses[i], &names)
                && !changes.iter().any(|c: &Change| c.range == change.range)
            {
                changes.push(change);
            }
        }
    }
    changes
}

/// IDs that more than one element has at the same time.
pub fn duplicate_ids(
    uses: &[Use],
    lines: &Lines,
    layer_at: impl Fn(usize) -> Option<String>,
) -> Vec<Problem> {
    let mut seen: HashMap<&str, usize> = HashMap::new();
    let mut problems = Vec::new();
    for it in uses
        .iter()
        .filter(|u| u.defines && !u.conditional && !u.text.is_empty())
    {
        let line = lines.at(it.range.start);
        let Some(first) = seen.get(it.text.as_str()) else {
            seen.insert(&it.text, line);
            continue;
        };
        problems.push(Problem {
            code: "duplicate_id".into(),
            message: format!("The id \"{}\" is already used on line {first}.", it.text),
            line,
            layer: layer_at(it.range.start),
        });
    }
    problems
}
