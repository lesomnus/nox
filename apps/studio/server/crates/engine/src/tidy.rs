//! Lays out elements the way Prettier does, as far as an edit can change them. Code it does not
//! know stays as it is. The TypeScript engine has the same rules in `tidy.ts`.

use std::cell::RefCell;
use std::collections::HashSet;

use crate::edit::{
    Change, after_on_line, apply, before_on_line, indent_of, newline, reindent, starts_line,
};
use crate::parse::{
    Attribute, Branch, Child, Conditional, Context, Element, Held, Initializer, Literal, Member,
    Parsed, Range,
};
use crate::print::is_space;
use crate::style::Style;

const SPACES: [char; 4] = [' ', '\t', '\r', '\n'];

fn is_blank(text: &str) -> bool {
    text.trim_start_matches(SPACES).is_empty()
}

fn has_break(text: &str) -> bool {
    text.contains('\n')
}

/// What is between the tags.
enum Content {
    Nothing,
    /// Words, and braces between spaces, which count as words.
    Words(Vec<String>),
    /// Elements and braces on lines of their own, some of them after an empty line.
    Items(Vec<(usize, bool)>),
    /// Text next to code, which only moves as a whole.
    Mixed(Option<String>),
}

/// What to print on one line, unless it has to break, and how it breaks.
struct Printed<'p> {
    flat: Option<String>,
    broken: Box<dyn Fn(&str) -> String + 'p>,
}

type Visits<'v> = &'v dyn Fn(usize) -> bool;

/// The layout of a file that was parsed.
pub struct Tidy<'t> {
    pub source: &'t str,
    pub parsed: &'t Parsed,
    pub style: Style,
}

impl<'t> Tidy<'t> {
    /// The source of a node whose first line moves to another indentation.
    fn moved(&self, range: Range, indent: &str) -> String {
        let text = range.of(self.source);
        if !has_break(text) {
            return text.into();
        }
        let mut changes = reindent(self.source, range, indent, &self.parsed.verbatim);
        for change in &mut changes {
            change.range.start -= range.start;
            change.range.end -= range.start;
        }
        apply(text, &changes)
    }

    fn whole(&self, range: Range) -> Printed<'_> {
        let text = range.of(self.source);
        Printed {
            flat: (!has_break(text)).then(|| text.into()),
            broken: Box::new(move |indent| self.moved(range, indent)),
        }
    }

    fn literal(&self, range: Range, literal: &'t Literal) -> Printed<'_> {
        let (is_list, items): (bool, Vec<Range>) = match literal {
            Literal::List(items) => (true, items.iter().map(|(range, _)| *range).collect()),
            Literal::Object(members) => (false, members.iter().map(|m| m.range).collect()),
            _ => return self.whole(range),
        };
        let Some(first) = items.first() else {
            return self.whole(range);
        };
        // Comments and empty lines stay where they are.
        let mut end = range.start + 1;
        for (start, next) in (items.iter().map(|i| (i.start, i.end))).chain([(range.end - 1, 0)]) {
            let gap = Range {
                start: end,
                end: start,
            }
            .of(self.source);
            if !gap.chars().all(|c| c == ',' || is_space(c)) || gap.matches('\n').count() > 1 {
                return self.whole(range);
            }
            end = next;
        }
        let parts: Vec<Printed> = match literal {
            Literal::List(items) => (items.iter())
                .map(|(range, item)| self.literal(*range, item))
                .collect(),
            Literal::Object(members) => members.iter().map(|m| self.member(m)).collect(),
            _ => Vec::new(),
        };
        let is_forced = match literal {
            Literal::List(items) => {
                let all = |size: fn(&Literal) -> usize| items.iter().all(|(_, i)| size(i) > 1);
                items.len() > 1
                    && (all(|item| match item {
                        Literal::Object(members) => members.len(),
                        _ => 0,
                    }) || all(|item| match item {
                        Literal::List(items) => items.len(),
                        _ => 0,
                    }))
            }
            _ => has_break(
                Range {
                    start: range.start,
                    end: first.start,
                }
                .of(self.source),
            ),
        };
        let is_numbers = matches!(literal, Literal::List(items) if items.len() > 1
            && items.iter().all(|(_, item)| matches!(item, Literal::Number(_))));
        let flat = if is_forced {
            None
        } else {
            let flats: Option<Vec<&str>> = parts.iter().map(|p| p.flat.as_deref()).collect();
            flats.map(|flats| {
                let flats = flats.join(", ");
                if is_list {
                    format!("[{flats}]")
                } else {
                    {
                        let pad = self.style.pad;
                        format!("{{{pad}{flats}{pad}}}")
                    }
                }
            })
        };
        let newline = newline(self.source);
        let broken = move |indent: &str| {
            let inner = format!("{indent}{}", self.style.step(indent));
            let mut lines: Vec<String> = Vec::new();
            for part in &parts {
                let flat = part.flat.as_deref();
                if let Some(flat) = flat
                    && is_numbers
                    && let Some(last) = lines.last_mut()
                    && self.style.columns(last) + 1 + self.style.columns(flat) < self.style.width
                {
                    *last = format!("{last} {flat},");
                    continue;
                }
                let fits = flat.filter(|flat| {
                    is_numbers
                        || self.style.columns(&inner) + self.style.columns(flat) < self.style.width
                });
                let text = fits.map_or_else(|| (part.broken)(&inner), Into::into);
                lines.push(format!("{inner}{text},"));
            }
            let (open, close) = if is_list { ('[', ']') } else { ('{', '}') };
            let mut lines = lines.join(newline);
            if self.style.comma.is_empty() {
                lines.pop();
            }
            format!("{open}{newline}{lines}{newline}{indent}{close}")
        };
        Printed {
            flat,
            broken: Box::new(broken),
        }
    }

    fn member(&self, member: &'t Member) -> Printed<'_> {
        let Some((range, literal)) = &member.value else {
            return self.whole(member.range);
        };
        // A comment in front of the value goes with it.
        let name = Range {
            start: member.range.start,
            end: range.start,
        }
        .of(self.source);
        let name = match name.trim_end_matches(is_space).strip_suffix(':') {
            Some(name) => format!("{}: ", name.trim_end_matches(is_space)),
            None => name.into(),
        };
        if has_break(&name) {
            return self.whole(member.range);
        }
        let value = self.literal(*range, literal);
        Printed {
            flat: value.flat.map(|flat| format!("{name}{flat}")),
            broken: Box::new(move |indent| format!("{name}{}", (value.broken)(indent))),
        }
    }

    /// An element as the value of a property, with lines of its own if it has several.
    fn held(&self, held: &Held, visits: Visits, indent: Option<&str>) -> Option<String> {
        let start = held.shown.range.start;
        let name = Range {
            start,
            end: held.value.start,
        };
        let name = name.of(self.source).trim_end_matches(is_space);
        let print = |indent: &str, used: usize| {
            (self.parsed.element_at(held.shown.element))
                .filter(|_| held.alone)
                .and_then(|element| self.element(element, indent, used, 0, visits))
                .unwrap_or_else(|| self.moved(held.value, indent))
        };
        let Some(indent) = indent else {
            let flat = print("", 0);
            return (!has_break(&flat)).then(|| format!("{name}{flat}}}"));
        };
        let inner = format!("{indent}{}", self.style.step(indent));
        let (text, newline) = (
            print(&inner, self.style.columns(&inner)),
            newline(self.source),
        );
        Some(format!("{name}{newline}{inner}{text}{newline}{indent}}}"))
    }

    fn attribute(&self, attribute: &'t Attribute) -> Printed<'_> {
        if let Attribute::Named {
            range,
            value: Some((outer, Initializer::Expression(inner, literal))),
            ..
        } = attribute
            && matches!(literal, Literal::List(_) | Literal::Object(_))
            && inner.start == outer.start + 1
            && inner.end == outer.end - 1
        {
            let value = self.literal(*inner, literal);
            let name = Range {
                start: range.start,
                end: inner.start,
            }
            .of(self.source);
            return Printed {
                flat: value.flat.map(|flat| format!("{name}{flat}}}")),
                broken: Box::new(move |indent| format!("{name}{}}}", (value.broken)(indent))),
            };
        }
        self.whole(attribute.range())
    }

    /// The opening tag, or nothing if it has comments. `after` are the columns that follow.
    fn opening(
        &self,
        node: &'t Element,
        indent: &str,
        used: usize,
        after: usize,
        visits: Visits,
    ) -> Option<String> {
        let source = self.source;
        if node.fragment {
            return Some(node.opening.of(source).into());
        }
        let blank = |start, end| is_blank(Range { start, end }.of(source));
        let close = if node.closing.is_some() { ">" } else { "/>" };
        let last = if node.closing.is_some() { ">" } else { " />" };
        let mut end = node.name_end;
        let name = Range {
            start: node.range.start,
            end,
        }
        .of(source);
        if has_break(name) {
            return None;
        }
        for attribute in &node.attributes {
            let range = attribute.range();
            if !blank(end, range.start) {
                return None;
            }
            end = range.end;
        }
        if !blank(end, node.opening.end - close.len()) {
            return None;
        }
        if node.attributes.is_empty() {
            return Some(format!("{name}{last}"));
        }
        let part = |(index, attribute): (usize, &'t Attribute)| {
            let held = node
                .held
                .iter()
                .find(|h| h.attribute == index && (h.alone || h.condition));
            let Some(held) = held else {
                return self.attribute(attribute);
            };
            Printed {
                flat: self.held(held, visits, None),
                broken: Box::new(move |indent| {
                    self.held(held, visits, Some(indent)).unwrap_or_default()
                }),
            }
        };
        let parts: Vec<Printed> = node.attributes.iter().enumerate().map(part).collect();
        let is_string = matches!(
            node.attributes.as_slice(),
            [Attribute::Named {
                value: Some((_, Initializer::Quoted)),
                ..
            }]
        );
        let is_split = self.style.single && parts.len() > 1;
        let flats: Option<Vec<&str>> = parts.iter().map(|p| p.flat.as_deref()).collect();
        if let Some(flats) = flats {
            let flat = format!("{name} {}{last}", flats.join(" "));
            if !is_split
                && (is_string || used + self.style.columns(&flat) + after <= self.style.width)
            {
                return Some(flat);
            }
        }
        let newline = newline(source);
        let inner = format!("{indent}{}", self.style.step(indent));
        let mut text = String::from(name);
        for Printed { flat, broken } in &parts {
            let fits = |flat: &&String| {
                self.style.columns(&inner) + self.style.columns(flat) <= self.style.width
            };
            let line = (flat.as_ref().filter(fits)).map_or_else(|| broken(&inner), Clone::clone);
            text += &format!("{newline}{inner}{line}");
        }
        if self.style.same_line && close == ">" {
            return Some(text + close);
        }
        Some(format!("{text}{newline}{indent}{close}"))
    }

    fn content(&self, node: &Element) -> Content {
        let source = self.source;
        let children = || node.children.iter().zip(&node.places);
        let is_shown = |(child, range): &(&Child, &Range)| {
            !matches!(child, Child::Text(_)) || !is_blank(range.of(source))
        };
        let mut is_mixed = children().filter(is_shown).any(|(child, _)| match child {
            Child::Text(_) | Child::Expression(_, _, Literal::Template) => true,
            Child::Expression(_, _, Literal::Text(text)) => is_blank(text),
            _ => false,
        });
        let mut items: Vec<(usize, bool)> = Vec::new();
        let mut apart = false;
        for (index, (child, range)) in children().enumerate() {
            let text = range.of(source);
            if is_shown(&(child, range)) {
                items.push((index, apart && !items.is_empty()));
                apart = false;
            } else if has_break(text) {
                apart = text.matches('\n').count() > 1;
            } else {
                // A space on a line means one.
                is_mixed = true;
            }
        }
        if !is_mixed {
            return if items.is_empty() {
                Content::Nothing
            } else {
                Content::Items(items)
            };
        }
        if node.children.iter().any(|c| matches!(c, Child::Element(_))) {
            return Content::Mixed(None);
        }
        let mut flat = String::new();
        let mut words: Vec<String> = Vec::new();
        for (child, range) in children() {
            let raw = range.of(source);
            if !matches!(child, Child::Text(_)) {
                if has_break(raw) {
                    return Content::Mixed(None);
                }
                flat += raw;
                words.push(raw.into());
                continue;
            }
            let bytes = raw.as_bytes();
            let is_blank = |at: usize| matches!(bytes.get(at), Some(b' ' | b'\t'));
            let mut at = 0;
            while at < raw.len() {
                let rest = &raw[at..];
                let blanks = rest.len() - rest.trim_start_matches(SPACES).len();
                if blanks > 0 {
                    // Prettier would write these spaces in another way.
                    let all = (at..at + blanks).all(is_blank);
                    if all && blanks > 1 && at > 0 && at + blanks < raw.len() {
                        return Content::Mixed(None);
                    }
                    flat.push(' ');
                    at += blanks;
                } else {
                    let word = rest.split(SPACES).next().unwrap_or(rest);
                    flat += word;
                    words.push(word.into());
                    at += word.len();
                }
            }
        }
        let inner = self.inner(node);
        let text = inner.of(source);
        let lead = &text[..text.len() - text.trim_start_matches(SPACES).len()];
        let trail = &text[text.trim_end_matches(SPACES).len()..];
        if [lead, trail].iter().any(|s| !s.is_empty() && !has_break(s)) {
            return Content::Mixed(None);
        }
        let flat = flat.strip_prefix(' ').unwrap_or(&flat);
        let flat = flat.strip_suffix(' ').unwrap_or(flat);
        if words.join(" ") == flat {
            Content::Words(words)
        } else {
            Content::Mixed(Some(flat.into()))
        }
    }

    /// Everything between the tags.
    fn inner(&self, node: &Element) -> Range {
        Range {
            start: node.opening.end,
            end: node.closing.unwrap_or(node.opening.end),
        }
    }

    /// An element that starts at the column `used`, on a line with this indentation, or nothing if
    /// it has something this cannot lay out.
    fn element(
        &self,
        index: usize,
        indent: &str,
        used: usize,
        after: usize,
        visits: Visits,
    ) -> Option<String> {
        let source = self.source;
        let node = &self.parsed.elements[index];
        if !visits(index) {
            return Some(self.moved(node.range, indent));
        }
        let Some(closing) = node.closing else {
            return self.opening(node, indent, used, after, visits);
        };
        let content = self.content(node);
        let close = Range {
            start: closing,
            end: node.range.end,
        }
        .of(source);
        if has_break(close) {
            return None;
        }
        if matches!(content, Content::Nothing) {
            let open = self.opening(
                node,
                indent,
                used,
                self.style.columns(close) + after,
                visits,
            )?;
            return Some(open + close);
        }
        let newline = newline(source);
        let inner = format!("{indent}{}", self.style.step(indent));
        let open = self.opening(node, indent, used, 0, visits)?;
        let braces = |c: &&Child| matches!(c, Child::Empty | Child::Expression(..));
        let is_forced = has_break(&open)
            || node.attributes.len() > 1
            || node.elements().next().is_some()
            || node.children.iter().filter(braces).count() > 1;
        let flat = match &content {
            Content::Nothing => None,
            Content::Words(words) => Some(words.join(" ")),
            Content::Mixed(flat) => flat.clone(),
            Content::Items(items) => Some(
                (items.iter())
                    .map(|(child, _)| node.places[*child].of(source))
                    .collect(),
            ),
        };
        if !is_forced
            && let Some(flat) = flat.as_ref().filter(|flat| !has_break(flat))
            && used
                + self.style.columns(&open)
                + self.style.columns(flat)
                + self.style.columns(close)
                + after
                <= self.style.width
        {
            return Some(format!("{open}{flat}{close}"));
        }
        let mut lines: Vec<String> = Vec::new();
        match content {
            Content::Nothing => {}
            Content::Words(words) => {
                // Only between two words does a line break stand for a space.
                let mut is_code = false;
                for word in words {
                    let was = std::mem::replace(&mut is_code, word.starts_with('{'));
                    match lines.last_mut() {
                        Some(last)
                            if self.style.columns(last) + 1 + self.style.columns(&word)
                                <= self.style.width =>
                        {
                            last.push(' ');
                            last.push_str(&word);
                        }
                        Some(_) if was || is_code => return None,
                        _ => lines.push(format!("{inner}{word}")),
                    }
                }
            }
            Content::Items(items) => {
                for (child, apart) in items {
                    let range = node.places[child];
                    let element = match node.children[child] {
                        Child::Element(range) => self.parsed.element_at(range.start),
                        _ => None,
                    };
                    // What cannot be laid out stays as it is.
                    let text = element
                        .and_then(|e| {
                            self.element(e, &inner, self.style.columns(&inner), 0, visits)
                        })
                        .unwrap_or_else(|| self.moved(range, &inner));
                    let gap = if apart { newline } else { "" };
                    lines.push(format!("{gap}{inner}{text}"));
                }
            }
            Content::Mixed(_) => {
                let range = self.inner(node);
                let text = range.of(source);
                let lead = text.len() - text.trim_start_matches(SPACES).len();
                let trail = text.trim_end_matches(SPACES).len();
                if has_break(&text[..lead]) && has_break(&text[trail..]) {
                    let range = Range {
                        start: range.start + lead,
                        end: range.start + trail,
                    };
                    lines.push(format!("{inner}{}", self.moved(range, &inner)));
                } else {
                    let flat = flat?;
                    if self.style.columns(&inner) + self.style.columns(&flat) > self.style.width {
                        return None;
                    }
                    lines.push(format!("{inner}{flat}"));
                }
            }
        }
        let lines = lines.join(newline);
        Some(format!("{open}{newline}{lines}{newline}{indent}{close}"))
    }

    /// The columns of the rest of a line.
    fn after(&self, at: usize) -> usize {
        let rest = after_on_line(self.source, at);
        self.style.columns(rest.strip_suffix('\r').unwrap_or(rest))
    }

    /// A condition in braces with an element in one of its branches or in both.
    fn branches(&self, it: &Conditional, visits: Visits) -> Option<Change> {
        let source = self.source;
        let (yes, no) = (it.yes, it.no);
        let test = it.test.of(source);
        if !it.free || has_break(test) || yes.1 == Branch::Other || no.1 == Branch::Other {
            return None;
        }
        // Comments keep their place.
        let signs = [
            (it.test.end, yes.0.start),
            (yes.0.end, no.0.start),
            (no.0.end, it.range.end),
        ];
        let is_sign = |c: char| is_space(c) || matches!(c, '(' | ')' | '?' | ':');
        if !(signs.iter()).all(|(start, end)| source[*start..*end].chars().all(is_sign)) {
            return None;
        }
        let indent = indent_of(source, it.range.start);
        let newline = newline(source);
        let inner = format!("{indent}{}", self.style.step(indent));
        let print = |(range, kind): (Range, Branch), indent: &str, used: usize| {
            if kind == Branch::Element {
                let element = self.parsed.element_at(range.start)?;
                self.element(element, indent, used, 0, visits)
            } else {
                Some(range.of(source).into())
            }
        };
        let change = |text: String| {
            Some(Change {
                range: it.range,
                text,
            })
        };
        if let (Some(a), Some(b)) = (print(yes, indent, 0), print(no, indent, 0)) {
            let flat = format!("{test} ? {a} : {b}");
            let before = self.style.columns(before_on_line(source, it.range.start));
            if !has_break(&flat)
                && before + self.style.columns(&flat) + self.after(it.range.end) <= self.style.width
            {
                return change(flat);
            }
        }
        let part = |branch: (Range, Branch)| {
            if branch.1 == Branch::Nothing {
                return Some(branch.0.of(source).to_string());
            }
            let text = print(branch, &inner, self.style.columns(&inner))?;
            Some(format!("({newline}{inner}{text}{newline}{indent})"))
        };
        change(format!("{test} ? {} : {}", part(yes)?, part(no)?))
    }

    /// Lays out an element where it is in the code around it.
    fn lay(&self, index: usize, visits: Visits) -> Option<Change> {
        let source = self.source;
        let node = &self.parsed.elements[index];
        let (own, region) = (node.range, node.outer);
        let before = before_on_line(source, region.start);
        let after = self.after(region.end);
        let indent = indent_of(source, region.start);
        let change = |range: Range, text: String| Change { range, text };
        let is_child = node.context == Context::Element;
        if is_child || (region == own && is_blank(before)) {
            let rest = after_on_line(source, region.end);
            if !is_blank(before)
                || (is_child && !is_blank(rest))
                || !matches!(node.context, Context::Element | Context::List)
            {
                return None;
            }
            let text = self.element(index, indent, self.style.columns(indent), after, visits)?;
            return Some(change(own, text));
        }
        if !matches!(node.context, Context::Prefix | Context::Callback) {
            if let Context::Condition(condition) = node.context
                && let Some(both) = self.branches(&self.parsed.conditionals[condition], visits)
            {
                return Some(both);
            }
            let in_parentheses = region != own
                && is_blank(after_on_line(source, region.start + 1))
                && starts_line(source, own.start)
                && starts_line(source, region.end - 1);
            if !in_parentheses {
                return None;
            }
            let inner = indent_of(source, own.start);
            let text = self.element(index, inner, self.style.columns(inner), 0, visits)?;
            return Some(change(own, text));
        }
        // The braces of a property get lines of their own first.
        let mut holders = self.parsed.elements[..index].iter().rev();
        let value = holders.find_map(|element| {
            let mut held = element.held.iter();
            held.find(|h| h.condition && h.shown.element == own.start)
        });
        if value.is_some_and(|held| !starts_line(source, held.value.start)) {
            return None;
        }
        // A callback in braces always has its element on lines of its own.
        if node.context != Context::Callback
            && let Some(flat) =
                self.element(index, indent, self.style.columns(before), after, visits)
            && !has_break(&flat)
        {
            return Some(change(region, flat));
        }
        let newline = newline(source);
        let inner = format!("{indent}{}", self.style.step(indent));
        let text = self.element(index, &inner, self.style.columns(&inner), 0, visits)?;
        Some(change(
            region,
            format!("({newline}{inner}{text}{newline}{indent})"),
        ))
    }

    /// The element that has another one as the whole value of a property.
    fn owner(&self, index: usize) -> Option<usize> {
        let at = self.start(index);
        self.parsed.elements[..index].iter().rposition(|element| {
            let mut held = element.held.iter();
            held.any(|held| held.alone && held.value.start == at)
        })
    }

    fn start(&self, index: usize) -> usize {
        self.parsed.elements[index].range.start
    }

    /// Where every element starts, in order.
    pub fn starts(&self) -> Vec<usize> {
        self.parsed.elements.iter().map(|e| e.range.start).collect()
    }

    fn line(&self, at: usize) -> usize {
        at - before_on_line(self.source, at).len()
    }

    /// Whether the line has no room for what is on it.
    pub fn is_long(&self, at: usize) -> bool {
        self.style.columns(before_on_line(self.source, at)) + self.after(at) > self.style.width
    }

    /// Whether Prettier would leave an element as it is, apart from what is inside of it.
    pub fn is_tidy(&self, at: usize) -> bool {
        let mut chain: Vec<usize> = self.parsed.element_at(at).into_iter().collect();
        // The tag lays out the value of a property.
        while let Some(owner) = chain.last().and_then(|index| self.owner(*index)) {
            chain.push(owner);
        }
        (chain.last())
            .and_then(|index| self.lay(*index, &|other| chain.contains(&other)))
            .is_some_and(|laid| laid.range.of(self.source) == laid.text)
    }

    /// The elements around one that start on the same line, the innermost first.
    pub fn around(&self, at: usize) -> Vec<usize> {
        let Some(index) = self.parsed.element_at(at) else {
            return Vec::new();
        };
        let line = self.line(at);
        // How a property breaks depends on the tag that has it.
        let mut inner = at;
        (self.parsed.elements[..index].iter().rev())
            .filter(|e| e.range.contains(at))
            .filter(|e| {
                let is_held = e
                    .opening
                    .contains(std::mem::replace(&mut inner, e.range.start));
                is_held || e.range.start >= line
            })
            .map(|e| e.range.start)
            .collect()
    }

    /// Lays out the elements in `tidy`, and the lines with the elements in `long` if they are too
    /// long. It takes another round to reach an element inside of code inside of another one.
    pub fn arrange(&self, tidy: &[usize], long: &[usize]) -> Vec<Change> {
        let mut changes: Vec<Change> = Vec::new();
        let mut reached: HashSet<usize> = HashSet::new();
        let mut add = |index: usize, visits: Visits, reached: &mut HashSet<usize>| {
            let visited = RefCell::new(Vec::new());
            let laid = self.lay(index, &|element| {
                let visit = visits(element);
                if visit {
                    visited.borrow_mut().push(element);
                }
                visit
            });
            let Some(laid) = laid else {
                return false;
            };
            reached.extend(visited.into_inner());
            let is_free = (changes.iter())
                .all(|c| laid.range.end <= c.range.start || c.range.end <= laid.range.start);
            if is_free && laid.range.of(self.source) != laid.text {
                changes.push(laid);
            }
            true
        };
        let wanted: HashSet<usize> = tidy.iter().copied().collect();
        for index in 0..self.parsed.elements.len() {
            if wanted.contains(&index) && !reached.contains(&index) {
                add(index, &|element| wanted.contains(&element), &mut reached);
            }
        }
        for index in long.iter().chain(tidy) {
            let at = self.start(*index);
            if reached.contains(index) || !self.is_long(at) {
                continue;
            }
            let line = self.line(at);
            let starts = |element: usize| self.line(self.start(element)) == line;
            // The outermost element on the line that can be laid out.
            let around = self.around(at).into_iter().rev();
            for start in around.chain([at]) {
                let element = self.parsed.element_at(start);
                if element.is_some_and(|e| starts(e) && add(e, &starts, &mut reached)) {
                    break;
                }
            }
        }
        changes
    }
}
