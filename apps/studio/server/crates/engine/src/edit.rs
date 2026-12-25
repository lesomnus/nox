use crate::parse::{Import, Range};
use crate::print::{is_blank, is_space};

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
    /// The start of an element that stays the same node under another name.
    pub renamed: Option<usize>,
    relocation: Relocation,
}

#[derive(Debug)]
enum Relocation {
    /// Ordered by position, never overlapping.
    Changes(Vec<Change>),
    /// Subtrees with their new start.
    Subtrees(Vec<(Range, usize)>),
    /// One element with its new start and the changes inside it.
    Element {
        range: Range,
        start: usize,
        inner: Vec<Change>,
        around: Vec<Change>,
    },
}

fn apply(source: &str, changes: &[Change]) -> String {
    let mut result = String::with_capacity(source.len() + 64);
    let mut end = 0;
    for change in changes {
        result += slice(source, end, change.range.start);
        result += &change.text;
        end = change.range.end;
    }
    result + slice(source, end, source.len())
}

fn locate(changes: &[Change], at: usize) -> Option<usize> {
    if changes.iter().any(|c| c.range.contains(at)) {
        return None;
    }
    let passed = changes.iter().filter(|c| c.range.end <= at);
    Some(passed.fold(at, |to, c| to + c.text.len() - c.range.len()))
}

fn slice(source: &str, start: usize, end: usize) -> &str {
    Range { start, end }.of(source)
}

impl Edited {
    /// The changes never overlap.
    pub fn new(source: &str, mut changes: Vec<Change>) -> Self {
        changes.sort_by_key(|c| c.range.start);
        Self {
            source: apply(source, &changes),
            renamed: None,
            relocation: Relocation::Changes(changes),
        }
    }

    /// Moves an element to a place outside itself, following the indentation there.
    pub fn relocate(source: &str, range: Range, target: &Placement, verbatim: &[Range]) -> Self {
        let inner = reindent(source, range, &target.indent, verbatim);
        let mut text = apply(source, &inner);
        let tail = source.len() - range.end;
        text = slice(&text, range.start, text.len() - tail).into();
        let cut = removal(source, range);
        let shift = if cut.range.start < target.at {
            cut.range.len()
        } else {
            0
        };
        let start = target.at + target.before.len() - shift;
        let mut around = vec![cut, target.insert(&text)];
        around.sort_by_key(|c| c.range.start);
        Self {
            source: apply(source, &around),
            renamed: None,
            relocation: Relocation::Element {
                range,
                start,
                inner,
                around,
            },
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
            renamed: None,
            relocation: Relocation::Subtrees(subtrees),
        }
    }

    /// Bytes removed plus bytes inserted. Siblings that change places count as neither.
    pub fn bytes(&self) -> usize {
        let changes = match &self.relocation {
            Relocation::Changes(changes) => changes,
            Relocation::Element { around, .. } => around,
            Relocation::Subtrees(_) => return 0,
        };
        changes.iter().map(|c| c.range.len() + c.text.len()).sum()
    }

    /// The new position of an element that starts at `at`, or none when the edit removed it.
    pub fn locate(&self, at: usize) -> Option<usize> {
        match &self.relocation {
            Relocation::Changes(changes) => locate(changes, at),
            Relocation::Subtrees(subtrees) => Some(
                subtrees
                    .iter()
                    .find(|(range, _)| range.contains(at))
                    .map_or(at, |(range, start)| start + at - range.start),
            ),
            Relocation::Element {
                range,
                start,
                inner,
                ..
            } if range.contains(at) => locate(inner, at).map(|to| start + to - range.start),
            Relocation::Element { around, .. } => locate(around, at),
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

pub const BLANKS: [char; 2] = [' ', '\t'];

pub fn newline(source: &str) -> &'static str {
    if source.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    }
}

pub fn step(indent: &str) -> &'static str {
    if indent.contains('\t') { "\t" } else { "  " }
}

fn before_on_line(source: &str, at: usize) -> &str {
    let before = slice(source, 0, at);
    &before[before.rfind('\n').map_or(0, |i| i + 1)..]
}

pub fn after_on_line(source: &str, at: usize) -> &str {
    let after = slice(source, at, source.len());
    &after[..after.find('\n').unwrap_or(after.len())]
}

pub fn indent_of(source: &str, at: usize) -> &str {
    let line = before_on_line(source, at);
    &line[..line.len() - line.trim_start_matches(BLANKS).len()]
}

pub fn starts_line(source: &str, at: usize) -> bool {
    is_blank(before_on_line(source, at))
}

/// The element has its lines to itself.
pub fn is_block(source: &str, range: Range) -> bool {
    starts_line(source, range.start) && is_blank(after_on_line(source, range.end))
}

/// Where an element becomes one of a container, and what goes around it.
#[derive(Debug)]
pub struct Placement {
    at: usize,
    pub indent: String,
    before: String,
    after: String,
}

impl Placement {
    /// `elements` are the JSX elements directly inside the container. Without `next`, the element
    /// becomes the last one, before the closing tag at `closing`.
    pub fn new(
        source: &str,
        container: Range,
        closing: usize,
        elements: &[Range],
        is_empty: bool,
        next: Option<Range>,
    ) -> Self {
        let newline = newline(source);
        let at = next.map_or(closing, |next| next.start);
        let indent = indent_of(source, at);
        let after = format!("{newline}{indent}");
        if !starts_line(source, at) {
            if !is_empty || !is_block(source, container) {
                return Self {
                    at,
                    indent: indent.into(),
                    before: String::new(),
                    after: String::new(),
                };
            }
            // Open up an empty element that has its line to itself.
            let inner = format!("{indent}{}", step(indent));
            return Self {
                at,
                before: format!("{newline}{inner}"),
                indent: inner,
                after,
            };
        }
        if next.is_some() {
            return Self {
                at,
                indent: indent.into(),
                before: String::new(),
                after,
            };
        }
        // Line up with the last element, or start one level deeper than the closing tag.
        let sibling = elements
            .last()
            .filter(|last| starts_line(source, last.start))
            .map(|last| indent_of(source, last.start))
            .filter(|sibling| sibling.len() > indent.len() && sibling.starts_with(indent));
        let inner = sibling.map_or_else(|| format!("{indent}{}", step(indent)), Into::into);
        Self {
            at,
            before: inner[indent.len()..].into(),
            indent: inner,
            after,
        }
    }

    pub fn insert(&self, text: &str) -> Change {
        Change::insert(self.at, format!("{}{text}{}", self.before, self.after))
    }
}

/// Moves the lines after the first to another indentation, except inside `verbatim` text.
pub fn reindent(source: &str, range: Range, to: &str, verbatim: &[Range]) -> Vec<Change> {
    let from = indent_of(source, range.start);
    if from == to {
        return Vec::new();
    }
    range
        .of(source)
        .match_indices('\n')
        .map(|(offset, _)| range.start + offset)
        .filter(|at| !verbatim.iter().any(|r| r.contains(*at)))
        .map(|at| at + 1)
        .filter(|line| {
            slice(source, *line, source.len()).starts_with(from)
                && !is_blank(after_on_line(source, *line))
        })
        .map(|line| Change {
            range: Range {
                start: line,
                end: line + from.len(),
            },
            text: to.into(),
        })
        .collect()
}

pub fn removal(source: &str, range: Range) -> Change {
    let before = before_on_line(source, range.start);
    let after = after_on_line(source, range.end);
    let (leading, trailing) = if is_block(source, range) {
        let newline = usize::from(range.end + after.len() < source.len());
        (before.len(), after.len() + newline)
    } else {
        // Blanks at the start and the end of a line mean nothing in JSX.
        let leading = before.len() - before.trim_end_matches(BLANKS).len();
        let trailing = after.len() - after.trim_start_matches(BLANKS).len();
        (
            if is_blank(after) { leading } else { 0 },
            if is_blank(before) { trailing } else { 0 },
        )
    };
    Change {
        range: Range {
            start: range.start - leading,
            end: range.end + trailing,
        },
        text: String::new(),
    }
}

/// `renamed` are changes inside the copy.
pub fn copy(source: &str, range: Range, renamed: &[Change]) -> Change {
    let text = apply(&source[..range.end], renamed);
    let text = &text[range.start..];
    Change::insert(
        range.end,
        if is_block(source, range) {
            let indent = indent_of(source, range.start);
            format!("{}{indent}{text}", newline(source))
        } else {
            text.into()
        },
    )
}

/// Puts an element between an opening and a closing tag.
pub fn surround(
    source: &str,
    range: Range,
    open: &str,
    close: &str,
    verbatim: &[Range],
) -> Vec<Change> {
    if !is_block(source, range) {
        return vec![
            Change::insert(range.start, open.into()),
            Change::insert(range.end, close.into()),
        ];
    }
    let newline = newline(source);
    let indent = indent_of(source, range.start);
    let inner = format!("{indent}{}", step(indent));
    let mut changes = vec![Change::insert(
        range.start,
        format!("{open}{newline}{inner}"),
    )];
    changes.extend(reindent(source, range, &inner, verbatim));
    changes.push(Change::insert(
        range.end,
        format!("{newline}{indent}{close}"),
    ));
    changes
}
