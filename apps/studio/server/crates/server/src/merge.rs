//! Taking back one change of a text that others have changed since.
//!
//! Both changes are compared with the text the first one left. Where they touch different places,
//! the result has the later change and not the first one.

use std::collections::BTreeSet;
use std::ops::Range;
use std::time::{Duration, Instant};

use similar::{Algorithm, DiffOp, capture_diff_slices_deadline};

use crate::engine_api::Model;

/// Unchanged pieces shorter than this between two changes are coincidences, such as a quote that
/// both versions of an attribute have.
const COINCIDENCE: usize = 3;
/// A comparison that takes longer ends with larger pieces.
const PATIENCE: Duration = Duration::from_millis(300);

/// One place that differs: bytes of the base and what is there instead.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Hunk {
    pub range: Range<usize>,
    pub text: String,
}

/// Words, runs of white space and single other characters.
fn tokens(text: &str) -> Vec<&str> {
    let class = |c: char| match c {
        c if c.is_alphanumeric() || c == '_' || c == '$' => 0,
        c if c.is_whitespace() => 1,
        _ => 2,
    };
    let mut found = Vec::new();
    let mut start = 0;
    let mut last = None;
    for (at, c) in text.char_indices() {
        let now = class(c);
        if last.is_some_and(|last| last != now || now == 2) {
            found.push(&text[start..at]);
            start = at;
        }
        last = Some(now);
    }
    if start < text.len() {
        found.push(&text[start..]);
    }
    found
}

/// Where each token starts, and the end of the last one.
fn offsets(tokens: &[&str]) -> Vec<usize> {
    let mut at = 0;
    let mut all = vec![0];
    for token in tokens {
        at += token.len();
        all.push(at);
    }
    all
}

/// What has to be replaced in `base` to get `other`, in order.
pub fn hunks(base: &str, other: &str) -> Vec<Hunk> {
    let (a, b) = (tokens(base), tokens(other));
    let deadline = Instant::now().checked_add(PATIENCE);
    let mut spans: Vec<(Range<usize>, Range<usize>)> = Vec::new();
    for op in capture_diff_slices_deadline(Algorithm::Myers, &a, &b, deadline) {
        if matches!(op, DiffOp::Equal { .. }) {
            continue;
        }
        let (old, new) = (op.old_range(), op.new_range());
        match spans.last_mut() {
            Some((before, after)) if old.start - before.end < COINCIDENCE => {
                before.end = old.end;
                after.end = new.end;
            }
            _ => spans.push((old, new)),
        }
    }
    let (from, to) = (offsets(&a), offsets(&b));
    let bytes = |at: &[usize], span: &Range<usize>| at[span.start]..at[span.end];
    spans
        .iter()
        .map(|(old, new)| Hunk {
            range: bytes(&from, old),
            text: other[bytes(&to, new)].to_owned(),
        })
        .collect()
}

/// Whether both hunks can be applied, whichever is first. An insertion at the edge of what the
/// other one replaces is next to it.
fn apart(a: &Hunk, b: &Hunk) -> bool {
    let (a, b) = (&a.range, &b.range);
    if a.is_empty() && b.is_empty() {
        return a.start != b.start;
    }
    a.end <= b.start || b.end <= a.start
}

/// Two names that are added to the same import are no conflict. Moves those of `one` into `other`,
/// and leaves out what both of them did.
pub fn join(base: &str, one: &mut Vec<Hunk>, other: &mut [Hunk]) {
    let import = |at: usize| {
        let line = base[..at].rfind('\n').map_or(0, |n| n + 1);
        base[line..].starts_with("import")
    };
    one.retain(|hunk| {
        if other.contains(hunk) {
            return false;
        }
        let at = &hunk.range;
        let adds = at.is_empty() && import(at.start) && hunk.text.trim_start().starts_with(',');
        let same = other.iter_mut().find(|o| o.range == *at);
        match same {
            Some(added) if adds && added.text.trim_start().starts_with(',') => {
                let names = |text: &str| -> Vec<String> {
                    text.split(',').map(|n| n.trim().to_owned()).collect()
                };
                let known = names(&added.text);
                for name in names(&hunk.text) {
                    if !name.is_empty() && !known.contains(&name) {
                        added.text.push_str(", ");
                        added.text.push_str(&name);
                    }
                }
                false
            }
            _ => true,
        }
    });
}

/// Whether every component that a source uses is named somewhere else in it, as an import or a
/// declaration does.
pub fn names_known(source: &str) -> bool {
    let all = tokens(source);
    let mut used = BTreeSet::new();
    let mut named = BTreeSet::new();
    for (at, token) in all.iter().enumerate() {
        if !token.starts_with(|c: char| c.is_ascii_uppercase()) {
            continue;
        }
        let before = at.checked_sub(1).map(|n| all[n]);
        if matches!(before, Some("<" | "/")) {
            used.insert(*token);
        } else {
            named.insert(*token);
        }
    }
    used.is_subset(&named)
}

/// Whether both hunks can be applied next to all of the others.
pub fn fits(hunk: &Hunk, others: &[Hunk]) -> bool {
    others.iter().all(|other| apart(hunk, other))
}

/// The base with both changes, or nothing if they overlap.
pub fn merge(base: &str, one: &[Hunk], other: &[Hunk]) -> Option<String> {
    if one.iter().any(|a| other.iter().any(|b| !apart(a, b))) {
        return None;
    }
    let mut all: Vec<_> = one.iter().chain(other).collect();
    all.sort_by_key(|h| (h.range.start, h.range.end));
    let mut merged = String::with_capacity(base.len());
    let mut at = 0;
    for hunk in all {
        merged.push_str(&base[at..hunk.range.start]);
        merged.push_str(&hunk.text);
        at = hunk.range.end;
    }
    merged.push_str(&base[at..]);
    Some(merged)
}

/// The tokens of a text without white space, and the gap before each of them and after the last.
fn spaced(text: &str) -> (Vec<&str>, Vec<&str>) {
    let (mut words, mut gaps) = (Vec::new(), Vec::new());
    let mut gap = "";
    for token in tokens(text) {
        if token.trim().is_empty() {
            gap = token;
        } else {
            words.push(token);
            gaps.push(std::mem::take(&mut gap));
        }
    }
    gaps.push(gap);
    (words, gaps)
}

/// How far these tokens can move up and down so that the text around and with them stays the same.
fn slack(tokens: &[&str], at: &Range<usize>) -> (usize, usize) {
    let up = (1..=at.start).take_while(|k| tokens[at.start - k] == tokens[at.end - k]);
    let down =
        (0..tokens.len() - at.end).take_while(|k| tokens[at.start + k] == tokens[at.end + k]);
    (up.count(), down.count())
}

/// Another version of a text with the line breaks of `base` wherever nothing but these differs, or
/// nothing if there is no such place.
pub fn laid_out_like(base: &str, other: &str) -> Option<String> {
    let ((a, before), (b, after)) = (spaced(base), spaced(other));
    let deadline = Instant::now().checked_add(PATIENCE);
    // Where each token of the other version is in the base.
    let mut from: Vec<Option<usize>> = vec![None; b.len()];
    // Where the comparison could just as well have put a change, such as before the `<` of a new
    // tag or before the one of the next tag. The layout there belongs to the change.
    let mut loose = BTreeSet::new();
    for op in capture_diff_slices_deadline(Algorithm::Myers, &a, &b, deadline) {
        let (old, new) = (op.old_range(), op.new_range());
        match op {
            DiffOp::Equal { .. } => {
                for (at, place) in new.zip(old) {
                    from[at] = Some(place);
                }
            }
            DiffOp::Insert { .. } => {
                let (up, down) = slack(&b, &new);
                loose.extend(new.start - up..=new.end + down);
            }
            DiffOp::Delete { .. } => {
                let (up, down) = slack(&a, &old);
                loose.extend(new.start.saturating_sub(up)..=new.start + down);
            }
            DiffOp::Replace { .. } => {}
        }
    }
    let follows = |one: usize, next: usize| {
        let (one, next) = (from.get(one)?.as_ref()?, from.get(next)?.as_ref()?);
        (one + 1 == *next).then_some(*next)
    };
    let mut text = String::with_capacity(other.len());
    let mut at = 0;
    while at < b.len() {
        let last = at.checked_sub(1);
        // A list on several lines has a comma at its end.
        let closes = |token: &&str| matches!(*token, ")" | "]" | "}");
        let is_extra =
            b[at] == "," && b.get(at + 1).is_some_and(closes) && after[at + 1].contains('\n');
        if let Some(place) = last.filter(|_| is_extra).and_then(|l| follows(l, at + 1)) {
            text.push_str(before[place]);
            text.push_str(b[at + 1]);
            at += 2;
            continue;
        }
        let own = after[at];
        let gap = last.filter(|_| !loose.contains(&at)).and_then(|last| {
            let old = before[follows(last, at)?];
            // A space on the line of a tag is a part of the text there.
            let is_text = (b[last] == ">" || b[at] == "<")
                && [old, own]
                    .iter()
                    .any(|g| !g.is_empty() && !g.contains('\n'));
            (!is_text && (old.contains('\n') || own.contains('\n'))).then_some(old)
        });
        text.push_str(gap.unwrap_or(own));
        text.push_str(b[at]);
        at += 1;
    }
    text.push_str(after[b.len()]);
    // In a template, white space is a part of the value.
    let same = other
        .split('`')
        .skip(1)
        .step_by(2)
        .eq(text.split('`').skip(1).step_by(2));
    (same && text != other).then_some(text)
}

/// Something two people should not change without knowing of each other.
#[derive(Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Part {
    /// The opening tag of the layer at this place in the model.
    Tag(usize),
    /// The text between the tags of a layer.
    Content(usize),
    /// A line of code outside every layer.
    Line(usize),
}

/// What the hunks change, by the model of their base. Elements that come and go next to others
/// inside a container are no part of it, and neither are imports.
pub fn parts(base: &str, model: &Model, hunks: &[Hunk]) -> BTreeSet<Part> {
    // The model counts UTF-16 units.
    let units = |at: usize| base[..at].encode_utf16().count();
    hunks
        .iter()
        .filter_map(|hunk| {
            let (start, end) = (units(hunk.range.start), units(hunk.range.end));
            let around = |from: usize, to: usize| {
                if start == end {
                    from < start && start < to
                } else {
                    from <= start && end <= to
                }
            };
            // Layers are listed depth first, so the last one around it is the innermost.
            let inner = model.layers.iter().rposition(|l| around(l.start, l.end));
            let Some(index) = inner else {
                let line = base[..hunk.range.start].matches('\n').count();
                let import = base
                    .lines()
                    .nth(line)
                    .is_some_and(|l| l.starts_with("import"));
                return (!import).then_some(Part::Line(line));
            };
            let layer = &model.layers[index];
            if around(layer.start, layer.opening_end) {
                Some(Part::Tag(index))
            } else {
                let text = layer.fields.iter().any(|f| f.name == "content");
                text.then_some(Part::Content(index))
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn merged(base: &str, one: &str, other: &str) -> Option<String> {
        merge(base, &hunks(base, one), &hunks(base, other))
    }

    #[test]
    fn hunks_lead_to_the_other_text() {
        for (a, b) in [
            ("", "x"),
            ("x", ""),
            ("a b c", "a c"),
            ("<A gap={8}/>", "<A gap={12} wrap/>"),
            ("나 🎨 다", "나 🎨🎨 라"),
        ] {
            assert_eq!(merge(a, &hunks(a, b), &[]).as_deref(), Some(b));
        }
        assert!(hunks("same", "same").is_empty());
    }

    #[test]
    fn changes_in_different_places_are_combined() {
        let base = "<A gap={8}>\n  <B>one</B>\n  <C>two</C>\n</A>";
        assert_eq!(
            merged(
                base,
                &base.replace('8', "16"),
                &base.replace("  <C>two</C>\n", "")
            )
            .as_deref(),
            Some("<A gap={16}>\n  <B>one</B>\n</A>")
        );
        // What goes away can have a new neighbor.
        assert_eq!(merged("a b c", "a c", "a b x c").as_deref(), Some("a x c"));
    }

    #[test]
    fn names_that_two_people_import_are_both_there() {
        let base = "import { A } from \"x\";\n<A />";
        let (one, other) = (
            base.replace("{ A }", "{ A, B }"),
            base.replace("{ A }", "{ A, C, B }"),
        );
        let (mut one, mut other) = (hunks(base, &one), hunks(base, &other));
        join(base, &mut one, &mut other);
        assert!(one.is_empty());
        let mut two = hunks(base, &base.replace("{ A }", "{ A, D }"));
        join(base, &mut two, &mut other);
        let merged = merge(base, &two, &other).unwrap();
        assert_eq!(merged, "import { A, C, B, D } from \"x\";\n<A />");
        assert!(names_known(&merged));
        assert!(!names_known("import { A } from \"x\"; <A><E /></A>"));
    }

    #[test]
    fn only_the_layout_goes_back() {
        let base = "<A gap={8}><B>one</B></A>\nf(a, b)";
        let other = "<A gap={9}>\n  <B>one</B>\n</A>\nf(\n  a,\n  b,\n)";
        assert_eq!(
            laid_out_like(base, other).as_deref(),
            Some("<A gap={9}><B>one</B></A>\nf(a, b)")
        );
        assert_eq!(laid_out_like(base, base), None);
        assert_eq!(laid_out_like("a b", "a  b"), None);
        assert_eq!(laid_out_like("a b", "a\nc"), None);
        // The layout of a new or a removed element is its own.
        let (one, two) = ("<A>\n  <B />\n</A>", "<A>\n  <B />\n  <C />\n</A>");
        assert_eq!(laid_out_like(one, two), None);
        assert_eq!(laid_out_like(two, one), None);
        let twice = "<A>\n  <B />\n  <B />\n</A>";
        assert_eq!(laid_out_like(one, twice), None);
        assert_eq!(laid_out_like(twice, one), None);
        assert_eq!(laid_out_like("<A /> <B />", "<A />\n<B />"), None);
        assert_eq!(laid_out_like("`a b`", "`a\nb`"), None);
    }

    #[test]
    fn overlapping_changes_are_refused() {
        assert_eq!(merged("a 8 b", "a 9 b", "a 10 b"), None);
        assert_eq!(merged("a b", "a x b", "a y b"), None);
        // A change inside of what goes away.
        let base = "<A>\n  <B gap={8} padding={4} />\n</A>";
        let gone = "<A>\n</A>";
        assert_eq!(merged(base, gone, &base.replace('8', "9")), None);
    }
}
