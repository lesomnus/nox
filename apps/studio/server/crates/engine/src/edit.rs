use crate::parse::{Import, Range};
use crate::print::is_space;

#[derive(Debug)]
pub struct Change {
    pub range: Range,
    pub text: String,
}

impl Change {
    pub fn insert(at: usize, text: String) -> Self {
        Self {
            range: Range { start: at, end: at },
            text,
        }
    }
}

/// A new version of the source and where its elements went.
#[derive(Debug)]
pub struct Edited {
    pub source: String,
    relocation: Relocation,
}

#[derive(Debug)]
enum Relocation {
    /// Ordered by position, never overlapping.
    Changes(Vec<Change>),
    /// Subtrees with their new start.
    Subtrees(Vec<(Range, usize)>),
}

fn slice(source: &str, start: usize, end: usize) -> &str {
    Range { start, end }.of(source)
}

impl Edited {
    pub fn new(source: &str, changes: Vec<Change>) -> Self {
        let mut result = String::with_capacity(source.len() + 64);
        let mut end = 0;
        for change in &changes {
            result += slice(source, end, change.range.start);
            result += &change.text;
            end = change.range.end;
        }
        result += slice(source, end, source.len());
        Self {
            source: result,
            relocation: Relocation::Changes(changes),
        }
    }

    /// Moves one sibling to the place of another. Whitespace between the siblings stays where it is.
    pub fn reorder(source: &str, group: &[Range], from: usize, to: usize) -> Self {
        let mut ordered = group.to_vec();
        let moved = ordered.remove(from);
        ordered.insert(to, moved);
        let mut result = String::with_capacity(source.len());
        let mut subtrees = Vec::with_capacity(group.len());
        let mut end = 0;
        for (slot, child) in group.iter().zip(ordered) {
            result += slice(source, end, slot.start);
            subtrees.push((child, result.len()));
            result += child.of(source);
            end = slot.end;
        }
        result += slice(source, end, source.len());
        Self {
            source: result,
            relocation: Relocation::Subtrees(subtrees),
        }
    }

    /// The new position of an element that starts at `at`.
    pub fn locate(&self, at: usize) -> usize {
        match &self.relocation {
            Relocation::Changes(changes) => changes
                .iter()
                .filter(|c| c.range.end <= at)
                .fold(at, |to, c| to + c.text.len() - c.range.len()),
            Relocation::Subtrees(subtrees) => subtrees
                .iter()
                .find(|(range, _)| range.contains(at))
                .map_or(at, |(range, start)| start + at - range.start),
        }
    }
}

/// Adds a name after the last one, repeating the spacing in front of it so that one name per line stays that way.
pub fn extend_import(source: &str, import: &Import, name: &str) -> Option<Change> {
    let last = import.names.last()?.range;
    let before = slice(source, 0, last.start);
    let space = &before[before.trim_end_matches(is_space).len()..];
    let separator = match space.rfind('\n') {
        Some(newline) => {
            let start = newline - usize::from(space[..newline].ends_with('\r'));
            &space[start..]
        }
        None if import.names.len() > 1 => space,
        None => " ",
    };
    Some(Change::insert(last.end, format!(",{separator}{name}")))
}

/// Places a snippet before the closing tag at `at`, on its own line when the tag has one.
pub fn insert_before_closing(source: &str, at: usize, snippet: &str) -> Change {
    let newline = if source.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };
    let before = slice(source, 0, at);
    let indent = &before[before.rfind('\n').map_or(0, |i| i + 1)..];
    Change::insert(
        at,
        if indent.contains(|c| !is_space(c)) {
            snippet.into()
        } else {
            let step = if indent.contains('\t') { "\t" } else { "  " };
            format!("{step}{snippet}{newline}{indent}")
        },
    )
}
