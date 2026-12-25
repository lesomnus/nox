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

/// Gives the IDs that a copy of the range defines new names, wherever the copy uses them.
pub fn rename_ids(uses: &[Use], range: Range) -> Vec<Change> {
    let mut taken: HashSet<String> = (uses.iter())
        .filter(|u| u.defines)
        .map(|u| u.text.clone())
        .collect();
    let inside = || {
        let holds = |u: &&Use| range.start <= u.range.start && u.range.end <= range.end;
        uses.iter().filter(holds)
    };
    let mut names: HashMap<&str, String> = HashMap::new();
    for Use { text, .. } in inside().filter(|u| u.defines && !u.text.is_empty()) {
        if names.contains_key(text.as_str()) {
            continue;
        }
        // `name-2` continues with `name-3`.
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
        names.insert(text, name);
    }
    let renamed = inside().map(|u| {
        let ids = u
            .text
            .split(' ')
            .map(|id| names.get(id).map_or(id, String::as_str));
        (u, ids.collect::<Vec<_>>().join(" "))
    });
    renamed
        .filter(|(u, text)| u.text != *text)
        .map(|(u, text)| Change {
            range: u.range,
            text,
        })
        .collect()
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
