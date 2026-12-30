use crate::parse::{Element, Range};
use crate::print::{is_blank, is_space};
use crate::style::Style;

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
    /// The old starts of the elements whose layout the edit may have changed.
    pub touched: Vec<usize>,
    /// The elements that start here are new.
    pub fresh: Option<Range>,
    /// New elements in other places.
    pub added: Vec<usize>,
    relocation: Relocation,
    /// Where every element started before and after the layout.
    laid: Option<(Vec<usize>, Vec<usize>)>,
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
        /// Whether the code around it is new, and not only in another place.
        written: bool,
    },
}

pub fn apply(source: &str, changes: &[Change]) -> String {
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
            touched: Vec::new(),
            fresh: None,
            added: Vec::new(),
            laid: None,
            relocation: Relocation::Changes(changes),
        }
    }

    /// Moves an element to a place outside itself, following the indentation there. `cut` is what
    /// goes away at the old place.
    pub fn relocate(
        source: &str,
        range: Range,
        target: &Placement,
        verbatim: &[Range],
        cut: Change,
    ) -> Self {
        let inner = reindent(source, range, &target.indent, verbatim);
        let mut text = apply(source, &inner);
        let tail = source.len() - range.end;
        text = slice(&text, range.start, text.len() - tail).into();
        let shift = if cut.range.start < target.range.start {
            cut.range.len()
        } else {
            0
        };
        let start = target.range.start + target.before.len() - shift;
        let mut around = vec![cut, target.insert(&text)];
        around.sort_by_key(|c| c.range.start);
        Self {
            source: apply(source, &around),
            renamed: None,
            touched: Vec::new(),
            fresh: None,
            added: Vec::new(),
            laid: None,
            relocation: Relocation::Element {
                range,
                start,
                inner,
                around,
                written: false,
            },
        }
    }

    /// Moves elements behind `at`, between `before` and `after`, and puts something else in their
    /// place. The changes in `inner` are about them.
    pub fn extract(
        source: &str,
        range: Range,
        instead: String,
        inner: Vec<Change>,
        (at, before, after): (usize, &str, &str),
    ) -> Self {
        let text = apply(source, &inner);
        let text = slice(&text, range.start, text.len() - (source.len() - range.end));
        let start = at + instead.len() - range.len() + before.len();
        let around = vec![
            Change {
                range,
                text: instead,
            },
            Change::insert(at, format!("{before}{text}{after}")),
        ];
        Self {
            source: apply(source, &around),
            renamed: None,
            touched: Vec::new(),
            fresh: Some(Range {
                start: range.start,
                end: range.start + 1,
            }),
            added: Vec::new(),
            laid: None,
            relocation: Relocation::Element {
                range,
                start,
                inner,
                around,
                written: false,
            },
        }
    }

    /// Moves what is in `range` to a place that the change with this index already has it at, with
    /// `offset` bytes of new code in front of it. The changes are in order, and those in `inner` are
    /// about what moves.
    pub fn carry(
        source: &str,
        range: Range,
        offset: usize,
        inner: Vec<Change>,
        around: Vec<Change>,
        holder: usize,
    ) -> Self {
        let before = around[..holder].iter();
        let to = around[holder].range.start + offset;
        let start = before.fold(to, |at, c| at + c.text.len() - c.range.len());
        Self {
            source: apply(source, &around),
            renamed: None,
            touched: Vec::new(),
            fresh: None,
            added: Vec::new(),
            laid: None,
            relocation: Relocation::Element {
                range,
                start,
                inner,
                around,
                written: true,
            },
        }
    }

    /// Where the element that `extract` or `carry` moved is now.
    pub fn target(&self) -> Option<usize> {
        match &self.relocation {
            Relocation::Element { start, .. } => Some(*start),
            _ => None,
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
            touched: Vec::new(),
            fresh: None,
            added: Vec::new(),
            laid: None,
            relocation: Relocation::Subtrees(subtrees),
        }
    }

    /// The changes and what they touch, if that is all there is to it.
    pub fn into_changes(self) -> Option<(Vec<Change>, Vec<usize>)> {
        let is_plain = self.renamed.is_none()
            && self.fresh.is_none()
            && self.added.is_empty()
            && self.laid.is_none();
        match self.relocation {
            Relocation::Changes(changes) if is_plain => Some((changes, self.touched)),
            _ => None,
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

    /// Where the new source has text that an edit wrote, or no longer has some.
    pub fn written(&self) -> Vec<Range> {
        let (Relocation::Changes(changes)
        | Relocation::Element {
            around: changes,
            written: true,
            ..
        }) = &self.relocation
        else {
            return Vec::new();
        };
        let (mut added, mut removed) = (0, 0);
        let mut written = Vec::new();
        for change in changes {
            let start = change.range.start + added - removed;
            let end = start + change.text.len();
            written.push(Range { start, end });
            added += change.text.len();
            removed += change.range.len();
        }
        written
    }

    pub fn touching(mut self, touched: Vec<usize>) -> Self {
        self.touched = touched;
        self
    }

    /// Takes over a layout of the same elements. The starts are those of every element.
    pub fn lay(&mut self, source: String, before: Vec<usize>, after: Vec<usize>) {
        self.source = source;
        self.laid = Some((before, after));
    }

    /// The new position of an element that starts at `at`, or none when the edit removed it.
    pub fn locate(&self, at: usize) -> Option<usize> {
        let to = self.moved(at)?;
        match &self.laid {
            Some((before, after)) => before.binary_search(&to).ok().map(|index| after[index]),
            None => Some(to),
        }
    }

    fn moved(&self, at: usize) -> Option<usize> {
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

/// What a file indents by, where there is no line to look at.
pub fn unit_of(source: &str) -> &str {
    if source.lines().any(|line| line.starts_with('\t')) {
        return "\t";
    }
    let units = source.split('\n').filter_map(|line| {
        let rest = line.trim_start_matches(' ');
        let size = line.len() - rest.len();
        let is_code = !rest.is_empty() && !rest.starts_with(['*', '\r']);
        ((2..=8).contains(&size) && is_code).then(|| &line[..size])
    });
    units.into_iter().next().unwrap_or("  ")
}

pub fn before_on_line(source: &str, at: usize) -> &str {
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

/// The `{""}` that is all there is between two tags. That is what a text leaves that was emptied,
/// and it says nothing, so what comes into the element takes its place.
pub fn emptied(source: &str, start: usize, end: usize) -> Option<Range> {
    let inner = slice(source, start, end);
    let rest = inner.trim_start_matches(is_space);
    let text = rest.trim_end_matches(is_space);
    let is_gap = |space: &str| space.is_empty() || space.contains('\n');
    let before = &inner[..inner.len() - rest.len()];
    let fits = matches!(text, r#"{""}"# | "{''}") && is_gap(before) && is_gap(&rest[text.len()..]);
    let start = start + before.len();
    fits.then_some(Range {
        start,
        end: start + text.len(),
    })
}

/// Where an element becomes one of a container, and what goes around it.
#[derive(Debug)]
pub struct Placement {
    /// Ends after its start when the element had no closing tag.
    pub range: Range,
    pub indent: String,
    pub before: String,
    pub after: String,
}

impl Placement {
    /// In place of code that shows nothing.
    pub fn instead(range: Range, indent: String) -> Self {
        Self {
            range,
            indent,
            before: String::new(),
            after: String::new(),
        }
    }

    /// `children` are the elements and the braces around code that count as one. Without `index`,
    /// the element becomes the last one.
    pub fn new(
        source: &str,
        parent: &Element,
        children: &[Range],
        index: Option<usize>,
        style: &Style,
    ) -> Self {
        let newline = newline(source);
        let Some(closing) = parent.closing else {
            // `<Stack />` gets a closing tag.
            let outer = parent.range;
            let slash = outer.end - 2;
            let start = outer.start
                + slice(source, outer.start, slash)
                    .trim_end_matches(is_space)
                    .len();
            let indent = indent_of(source, outer.start);
            let inner = format!("{indent}{}", style.step(indent));
            let tag = parent.name.of(source);
            // The tag of a line comment has a line of its own.
            let open = if slice(source, start, slash).contains('\n') {
                format!("{newline}{}>", indent_of(source, slash))
            } else {
                ">".into()
            };
            let range = Range {
                start,
                end: outer.end,
            };
            return if is_block(source, outer) {
                Self {
                    range,
                    before: format!("{open}{newline}{inner}"),
                    after: format!("{newline}{indent}</{tag}>"),
                    indent: inner,
                }
            } else {
                Self {
                    range,
                    before: open,
                    after: format!("</{tag}>"),
                    indent: indent.into(),
                }
            };
        };
        if let Some(range) = emptied(source, parent.opening.end, closing) {
            let indent = indent_of(source, range.start);
            let inner = format!("{indent}{}", style.step(indent));
            return if is_block(source, parent.range) && !starts_line(source, range.start) {
                Self {
                    range,
                    before: format!("{newline}{inner}"),
                    after: format!("{newline}{indent}"),
                    indent: inner,
                }
            } else {
                Self::instead(range, indent.into())
            };
        }
        let next = index.and_then(|index| children.get(index));
        let at = next.map_or(closing, |next| next.start);
        let range = Range { start: at, end: at };
        let indent = indent_of(source, at);
        let after = format!("{newline}{indent}");
        if !starts_line(source, at) {
            if !parent.children.is_empty() || !is_block(source, parent.range) {
                return Self {
                    range,
                    indent: indent.into(),
                    before: String::new(),
                    after: String::new(),
                };
            }
            // Open up an empty element that has its line to itself.
            let inner = format!("{indent}{}", style.step(indent));
            return Self {
                range,
                before: format!("{newline}{inner}"),
                indent: inner,
                after,
            };
        }
        if next.is_some() {
            return Self {
                range,
                indent: indent.into(),
                before: String::new(),
                after,
            };
        }
        // Line up with the last child, or start one level deeper than the closing tag.
        let sibling = children
            .last()
            .filter(|last| starts_line(source, last.start))
            .map(|last| indent_of(source, last.start))
            .filter(|sibling| sibling.len() > indent.len() && sibling.starts_with(indent));
        let inner = sibling.map_or_else(|| format!("{indent}{}", style.step(indent)), Into::into);
        Self {
            range,
            before: inner[indent.len()..].into(),
            indent: inner,
            after,
        }
    }

    pub fn insert(&self, text: &str) -> Change {
        Change {
            range: self.range,
            text: format!("{}{text}{}", self.before, self.after),
        }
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
            // Of the spaces around it, one stays.
            if is_blank(before) || (leading > 0 && !is_blank(after)) {
                trailing
            } else {
                0
            },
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

/// Whether there is nothing in a line but comments in braces.
fn is_commented(mut rest: &str) -> bool {
    loop {
        rest = rest.trim_start_matches(BLANKS);
        if rest.is_empty() {
            return true;
        }
        let comment = rest.strip_prefix("{/*").and_then(|r| r.split_once("*/"));
        match comment.and_then(|(_, after)| after.strip_prefix('}')) {
            Some(after) => rest = after,
            None => return false,
        }
    }
}

/// `renamed` are changes inside the copy.
pub fn copy(source: &str, range: Range, renamed: &[Change]) -> Change {
    let text = apply(&source[..range.end], renamed);
    let text = &text[range.start..];
    let rest = &source[range.end..];
    let rest = &rest[..rest.find(['\r', '\n']).unwrap_or(rest.len())];
    // A comment at the end of the line stays with the element it is about.
    if !starts_line(source, range.start) || !is_commented(rest) {
        return Change::insert(range.end, text.into());
    }
    let at = if is_blank(rest) { 0 } else { rest.len() };
    let indent = indent_of(source, range.start);
    Change::insert(range.end + at, format!("{}{indent}{text}", newline(source)))
}

/// Puts an element between an opening and a closing tag.
pub fn surround(
    source: &str,
    range: Range,
    open: &str,
    close: &str,
    verbatim: &[Range],
    style: &Style,
) -> Vec<Change> {
    if !is_block(source, range) {
        return vec![
            Change::insert(range.start, open.into()),
            Change::insert(range.end, close.into()),
        ];
    }
    let newline = newline(source);
    let indent = indent_of(source, range.start);
    let inner = format!("{indent}{}", style.step(indent));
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
