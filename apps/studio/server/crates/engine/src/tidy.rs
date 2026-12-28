//! Lays out elements the way Prettier does, as far as an edit can change them. Code it does not
//! know stays as it is. The TypeScript engine has the same rules in `tidy.ts`.

use std::cell::RefCell;
use std::collections::HashSet;

use crate::edit::{
    Change, after_on_line, apply, before_on_line, indent_of, newline, reindent, starts_line,
};
use crate::parse::{
    Attribute, Branch, Child, Conditional, Context, Element, Handler, Held, Initializer, Literal,
    Member, Parsed, Passed, Range,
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
    /// Elements and braces on lines of their own, some of them after an empty line.
    Items(Vec<(usize, bool)>),
    /// Text, with what is next to it: pieces, and a gap after each but the last.
    Flow(Vec<Piece>, Vec<Gap>),
    /// What only moves as a whole.
    Mixed(Option<String>),
}

#[derive(Clone, Copy, PartialEq)]
enum Piece {
    Nothing,
    Word(Range),
    /// An element or braces, with its index among the children.
    Child(usize),
}

/// What is between two pieces.
#[derive(Clone, Copy, PartialEq)]
enum Gap {
    /// A space that a line break can stand for.
    Word,
    None,
    Line,
    /// A space that a line break needs as code.
    Space,
}

impl Gap {
    fn flat(self) -> &'static str {
        match self {
            Self::Word | Self::Space => " ",
            Self::None | Self::Line => "",
        }
    }
}

/// A piece with the spaces that are code.
struct Filled {
    before: bool,
    piece: Piece,
    after: bool,
}

/// Text that is more than a line break between two elements.
fn is_meant(text: &str) -> bool {
    !(is_blank(text) && has_break(text))
}

/// Whether the value of a member goes below its name where it has no room.
fn goes_below(value: &Literal) -> bool {
    match value {
        Literal::Text(_) | Literal::Short => true,
        Literal::Number(value) => value.is_sign_negative(),
        Literal::List(items) => items.is_empty(),
        Literal::Object(members) => members.is_empty(),
        _ => false,
    }
}

/// What is in front of an arrow, with the parameters if they are nothing but names in parentheses.
struct Sign<'s> {
    before: &'s str,
    names: Vec<&'s str>,
    /// On one line, unless something else than the names is not.
    flat: String,
}

impl<'s> Sign<'s> {
    /// `text` ends with the arrow. The names can be on one line or on their own.
    fn new(text: &'s str) -> Self {
        let named = || {
            let (before, list) = text.rsplit_once('(')?;
            let list = list.strip_suffix("=>")?.trim_end_matches(SPACES);
            let list = list.strip_suffix(')')?.trim_matches(SPACES);
            let list = list.strip_suffix(',').unwrap_or(list);
            let names: Vec<&str> = list.split(',').map(|n| n.trim_matches(SPACES)).collect();
            let is_name = |name: &&str| {
                let mut letters = name.chars();
                !name.is_empty() && letters.all(|c| c.is_alphanumeric() || matches!(c, '_' | '$'))
            };
            (names.iter().all(is_name)).then_some((before, names))
        };
        match named() {
            Some((before, names)) => Self {
                before,
                flat: format!("{before}({}) =>", names.join(", ")),
                names,
            },
            None => Self {
                before: "",
                names: Vec::new(),
                flat: text.into(),
            },
        }
    }
}

/// Whether there are several spaces between two words of a line.
fn has_wide_space(text: &str) -> bool {
    let mut lines = text.split('\n').map(|line| line.trim_matches(SPACES));
    lines.any(|line| {
        let is_space = |c| matches!(c, ' ' | '\t');
        let line = line.as_bytes();
        (line.windows(2)).any(|pair| pair.iter().all(|byte| is_space(char::from(*byte))))
    })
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

    /// A name that can be missing with what is there instead, if braces have nothing else.
    fn fallback(&self, outer: Range, literal: &Literal) -> Option<(&'t str, &'t str)> {
        let Literal::Fallback(left, right) = literal else {
            return None;
        };
        let text = |start, end| Range { start, end }.of(self.source);
        let sign = text(left.end, right.start).trim_matches(SPACES);
        let is_tight = is_blank(text(outer.start + 1, left.start))
            && sign == "??"
            && is_blank(text(right.end, outer.end - 1));
        let name = left.of(self.source);
        (is_tight && !has_break(name)).then(|| (name, right.of(self.source)))
    }

    /// A property of a property, which has lines for the names that have no room next to the others.
    fn chained(&self, text: &str, indent: &str, end: &str) -> String {
        let is_letter = |c: char| c.is_alphanumeric() || matches!(c, '_' | '$');
        let names: Vec<&str> = text.split('.').collect();
        let is_name = |name: &&str| !name.is_empty() && name.chars().all(is_letter);
        if names.len() < 3 || !names.iter().all(is_name) {
            return text.into();
        }
        let style = &self.style;
        let below = format!("{indent}{}", style.step(indent));
        let mut result = names[0].to_string();
        let mut line = format!("{indent}{}", names[0]);
        for (i, name) in names.iter().enumerate().skip(1) {
            let after = if i + 1 == names.len() { end } else { "" };
            if style.columns(&format!("{line}.{name}{after}")) > style.width {
                result += newline(self.source);
                result += &below;
                line.clone_from(&below);
            }
            result += &format!(".{name}");
            line += &format!(".{name}");
        }
        result
    }

    /// A name or another short value that braces between tags have nothing else than.
    fn short(&self, node: &Element, child: usize) -> Option<&'t str> {
        let Child::Expression(_, inner, literal) = &node.children[child] else {
            return None;
        };
        let is_short = match literal {
            Literal::Number(_) | Literal::Boolean(_) | Literal::Short => true,
            Literal::Text(text) => !is_blank(text),
            _ => false,
        };
        let outer = node.places[child];
        let text = |start, end| Range { start, end }.of(self.source);
        let short = inner.of(self.source);
        (is_short
            && is_blank(text(outer.start + 1, inner.start))
            && is_blank(text(inner.end, outer.end - 1))
            && !has_break(short))
        .then_some(short)
    }

    /// A child as it would be on a line, if it has room there.
    fn on_line(&self, node: &Element, child: usize) -> String {
        match self.short(node, child) {
            Some(short) => format!("{{{short}}}"),
            None => node.places[child].of(self.source).into(),
        }
    }

    /// Braces between tags that start at the column `used`.
    fn braced(
        &self,
        node: &Element,
        child: usize,
        indent: &str,
        used: usize,
        after: usize,
    ) -> String {
        let range = node.places[child];
        if let Some(short) = self.short(node, child) {
            let (newline, style) = (newline(self.source), &self.style);
            return if used + style.columns(short) + 2 + after <= style.width {
                format!("{{{short}}}")
            } else {
                let inner = format!("{indent}{}", style.step(indent));
                let short = self.chained(short, &inner, "");
                format!("{{{newline}{inner}{short}{newline}{indent}}}")
            };
        }
        let found = match &node.children[child] {
            Child::Expression(_, _, literal) => self.fallback(range, literal),
            _ => None,
        };
        let Some((left, right)) = found else {
            return self.moved(range, indent);
        };
        let (newline, style) = (newline(self.source), &self.style);
        let flat = format!("{{{left} ?? {right}}}");
        if used + style.columns(&flat) + after <= style.width {
            return flat;
        }
        format!(
            "{{{left} ??{newline}{indent}{}{right}}}",
            style.step(indent)
        )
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
            _ => {
                let open = Range {
                    start: range.start,
                    end: first.start,
                };
                self.style.keeps_breaks && has_break(open.of(self.source))
            }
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
            for (i, part) in parts.iter().enumerate() {
                let is_last = i + 1 == parts.len();
                let comma = if is_last { self.style.comma } else { "," };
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
                        || self.style.columns(&inner) + self.style.columns(flat) + comma.len()
                            <= self.style.width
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
        let label = name.strip_suffix(": ").filter(|name| {
            // Prettier leaves it where that would save next to nothing.
            let is_long = self.style.columns(name) >= self.style.columns("\t") + 3;
            goes_below(literal) && is_long && !name.contains('/')
        });
        if let (Some(label), Some(flat)) = (label, &value.flat) {
            let (label, below) = (label.to_string(), flat.clone());
            return Printed {
                flat: Some(format!("{name}{flat}")),
                broken: Box::new(move |indent| {
                    let (newline, step) = (newline(self.source), self.style.step(indent));
                    format!("{label}:{newline}{indent}{step}{below}")
                }),
            };
        }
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
        if let Attribute::Named {
            range,
            value: Some((outer, Initializer::Expression(_, Literal::Handler(handler)))),
            ..
        } = attribute
            && let Some(printed) = self.handler(*range, *outer, handler)
        {
            return printed;
        }
        if let Attribute::Named {
            range,
            value: Some((outer, Initializer::Expression(_, literal))),
            ..
        } = attribute
            && let Some((left, right)) = self.fallback(*outer, literal)
        {
            let name = Range {
                start: range.start,
                end: outer.start + 1,
            };
            let name = name.of(self.source);
            let flat = format!("{left} ?? {right}");
            return Printed {
                flat: Some(format!("{name}{flat}}}")),
                broken: Box::new(move |indent| {
                    let (newline, style) = (newline(self.source), &self.style);
                    let inner = format!("{indent}{}", style.step(indent));
                    let text = if style.columns(&inner) + style.columns(&flat) <= style.width {
                        flat.clone()
                    } else {
                        format!("{left} ??{newline}{inner}{right}")
                    };
                    format!("{name}{newline}{inner}{text}{newline}{indent}}}")
                }),
            };
        }
        // Even a number goes below its braces where it has no room.
        if let Attribute::Named {
            range,
            value: Some((outer, Initializer::Expression(inner, literal))),
            ..
        } = attribute
            && matches!(
                literal,
                Literal::Number(_) | Literal::Boolean(_) | Literal::Text(_) | Literal::Short
            )
        {
            let text = |start, end| Range { start, end }.of(self.source);
            let (name, value) = (text(range.start, outer.start + 1), inner.of(self.source));
            let is_tight = is_blank(text(outer.start + 1, inner.start))
                && is_blank(text(inner.end, outer.end - 1));
            if is_tight && !has_break(name) && !has_break(value) {
                let newline = newline(self.source);
                return Printed {
                    flat: Some(format!("{name}{value}}}")),
                    broken: Box::new(move |indent| {
                        let inner = format!("{indent}{}", self.style.step(indent));
                        let value = self.chained(value, &inner, "");
                        format!("{name}{newline}{inner}{value}{newline}{indent}}}")
                    }),
                };
            }
        }
        self.whole(attribute.range())
    }

    /// A handler that is one call, which can go below its parameters and have its arguments below.
    fn handler(&self, attribute: Range, outer: Range, it: &'t Handler) -> Option<Printed<'_>> {
        let source = self.source;
        let text = |start, end| Range { start, end }.of(source);
        let head = text(attribute.start, it.body.start).trim_end_matches(is_space);
        let sign = Sign::new(head);
        if !head.ends_with("=>") || has_break(&sign.flat) {
            return None;
        }
        let head = sign.flat.clone();
        let newline = newline(source);
        let style = &self.style;
        // The start with the parameters below it, if they have no room next to it.
        let head_at = move |indent: &str| {
            let is_wide = style.columns(indent) + style.columns(&sign.flat) > style.width;
            if sign.names.is_empty() || !is_wide {
                return sign.flat.clone();
            }
            let inner = format!("{newline}{indent}{}", style.step(indent));
            let names = sign.names.join(&format!(",{inner}"));
            let before = sign.before;
            format!("{before}({inner}{names}{}{newline}{indent}) =>", style.last)
        };
        // The body next to the parameters, if those are below their start and leave room.
        let beside = move |head: &str, indent: &str, body: &str| {
            let end = format!("{indent}) => {body}}}");
            (has_break(head) && style.columns(&end) <= style.width)
                .then(|| format!("{head} {body}}}"))
        };
        let Some(call) = &it.call else {
            if !is_blank(text(it.body.end, outer.end - 1)) {
                return None;
            }
            let value = it.body.of(source);
            return Some(Printed {
                flat: Some(format!("{head} {value}}}")),
                broken: Box::new(move |indent| {
                    let (head, step) = (head_at(indent), style.step(indent));
                    beside(&head, indent, value).unwrap_or_else(|| {
                        format!("{head}{newline}{indent}{step}{value}{newline}{indent}}}")
                    })
                }),
            });
        };
        let called = call.callee.of(source);
        // The arguments on one line, those that are functions with their parts.
        let parts: Vec<(String, Option<(Sign, &str)>)> = (call.args.iter())
            .map(|(arg, body)| {
                let whole = || (arg.of(source).to_string(), None);
                let Some(body) = body else { return whole() };
                let sign = text(arg.start, *body).trim_end_matches(is_space);
                if sign.contains("//") || sign.contains("/*") {
                    return whole();
                }
                let (sign, body) = (Sign::new(sign), text(*body, arg.end));
                (format!("{} {body}", sign.flat), Some((sign, body)))
            })
            .collect();
        let is_gap = |text: &str| text.chars().all(|c| c == ',' || is_space(c));
        // Comments keep their place.
        let mut end = call.callee.end;
        let mut gaps = Vec::new();
        for (arg, _) in &call.args {
            gaps.push(text(end, arg.start));
            end = arg.end;
        }
        gaps.push(text(end, it.body.end));
        let last = gaps.len() - 1;
        let is_plain = (gaps.iter().enumerate()).all(|(index, gap)| {
            let gap = if index == 0 {
                gap.trim_start_matches(is_space).strip_prefix('(')
            } else {
                Some(*gap)
            };
            let gap = gap.and_then(|gap| {
                if index == last {
                    gap.strip_suffix(')')
                } else {
                    Some(gap)
                }
            });
            gap.is_some_and(is_gap)
        });
        if !is_plain
            || !is_gap(text(it.body.end, outer.end - 1))
            || has_break(called)
            || parts.iter().any(|(part, _)| has_break(part))
        {
            return None;
        }
        let flats: Vec<&str> = parts.iter().map(|(part, _)| part.as_str()).collect();
        let call = format!("{called}({})", flats.join(", "));
        let flat = Some(format!("{head} {call}}}"));
        let broken = move |indent: &str| {
            let head = head_at(indent);
            if let Some(near) = beside(&head, indent, &call) {
                return near;
            }
            let inner = format!("{indent}{}", style.step(indent));
            if parts.is_empty() || style.columns(&inner) + style.columns(&call) <= style.width {
                return format!("{head}{newline}{inner}{call}{newline}{indent}}}");
            }
            let deeper = format!("{inner}{}", style.step(&inner));
            let below = format!("{newline}{deeper}{}", style.step(&deeper));
            let lines = parts.iter().enumerate().map(|(index, (part, function))| {
                let is_last = index + 1 == parts.len();
                let end = if is_last { style.last } else { "," };
                let line = format!("{deeper}{part}{end}");
                if style.columns(&line) <= style.width {
                    return line;
                }
                let Some((sign, body)) = function else {
                    return format!("{deeper}{}{end}", self.chained(part, &deeper, end));
                };
                let flat = format!("{deeper}{}", sign.flat);
                if sign.names.is_empty() || style.columns(&flat) <= style.width {
                    return format!("{flat}{below}{body}{end}");
                }
                // They have no room next to each other either.
                let names = sign.names.join(&format!(",{below}"));
                let close = format!("{deeper}) =>");
                let is_beside = style.columns(&format!("{close} {body}{end}")) <= style.width;
                let gap = if is_beside { " " } else { &below };
                let (before, last) = (sign.before, style.last);
                format!("{deeper}{before}({below}{names}{last}{newline}{close}{gap}{body}{end}")
            });
            let lines = lines.collect::<Vec<_>>().join(newline);
            format!(
                "{head}{newline}{inner}{called}({newline}{lines}{newline}{inner}){newline}{indent}}}"
            )
        };
        Some(Printed {
            flat,
            broken: Box::new(broken),
        })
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
        // The bracket can be behind the last one.
        let is_bracket = self.style.same_line && close == ">";
        for (index, Printed { flat, broken }) in parts.iter().enumerate() {
            let is_last = is_bracket && index + 1 == parts.len();
            let bracket = if is_last { 1 + after } else { 0 };
            let fits = |flat: &&String| {
                self.style.columns(&inner) + self.style.columns(flat) + bracket <= self.style.width
            };
            let line = (flat.as_ref().filter(fits)).map_or_else(|| broken(&inner), Clone::clone);
            text += &format!("{newline}{inner}{line}");
        }
        if is_bracket {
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
        // Prettier never breaks around one.
        let mut shown = children().filter(is_shown);
        if let (Some((Child::Expression(_, _, Literal::Template), _)), None) =
            (shown.next(), shown.next())
        {
            let text = self.inner(node).of(source).trim_matches(SPACES);
            return Content::Mixed((!has_break(text)).then(|| text.into()));
        }
        // Prettier would write these spaces in another way.
        let is_wide = |(child, range): (&Child, &Range)| {
            matches!(child, Child::Text(_)) && has_wide_space(range.of(source))
        };
        if children().any(is_wide) {
            return Content::Mixed(None);
        }
        self.flow(node)
    }

    /// The pieces and gaps of text, in the steps of `printJsxChildren` of Prettier.
    fn flow(&self, node: &Element) -> Content {
        let source = self.source;
        let text_of = |index: usize| {
            let range = *node.places.get(index)?;
            match &node.children[index] {
                Child::Text(_) => Some((range.start, range.of(source))),
                Child::Expression(_, _, Literal::Text(text))
                    if text == " " && range.end - range.start == 5 =>
                {
                    Some((range.start, " "))
                }
                _ => None,
            }
        };
        let is_tag = |index: usize| {
            matches!(node.children.get(index), Some(Child::Element(range))
                if self.parsed.element_at(range.start)
                    .is_some_and(|e| self.parsed.elements[e].closing.is_none()))
        };
        let is_short = |word: &str| word.encode_utf16().count() == 1;
        let after_space = |word: &str, next: usize| {
            if is_short(word) && !is_tag(next) {
                Gap::None
            } else {
                Gap::Line
            }
        };
        let after_word = |word: &str, child: usize| {
            if (is_tag(child) || is_tag(child + 1)) && !is_short(word) {
                Gap::Line
            } else {
                Gap::None
            }
        };
        let mut pieces = vec![Piece::Nothing];
        let mut gaps: Vec<Gap> = Vec::new();
        for index in 0..node.children.len() {
            let Some((start, text)) = text_of(index) else {
                if let Some(last) = pieces.last_mut() {
                    *last = Piece::Child(index);
                }
                let after = text_of(index + 1).filter(|(_, text)| is_meant(text));
                gaps.push(after.map_or(Gap::Line, |(_, text)| {
                    let word = text.split(SPACES).find(|word| !word.is_empty());
                    after_word(word.unwrap_or_default(), index)
                }));
                pieces.push(Piece::Nothing);
                continue;
            };
            if !is_meant(text) {
                if text.matches('\n').count() > 1 {
                    gaps.push(Gap::Line);
                    pieces.push(Piece::Nothing);
                }
                continue;
            }
            let mut words: Vec<Range> = Vec::new();
            let mut at = start;
            for word in text.split(SPACES) {
                let end = at + word.len();
                if !word.is_empty() {
                    words.push(Range { start: at, end });
                }
                at = end + 1;
            }
            let lead = &text[..text.len() - text.trim_start_matches(SPACES).len()];
            let around = |blank: &str, word: Option<&Range>| {
                if has_break(blank) {
                    after_space(word.map_or("", |word| word.of(source)), index + 1)
                } else {
                    Gap::Space
                }
            };
            if !lead.is_empty() {
                gaps.push(around(lead, words.first()));
                pieces.push(Piece::Nothing);
            }
            let Some(last) = words.last().copied() else {
                continue;
            };
            pieces.pop();
            gaps.extend(std::iter::repeat_n(Gap::Word, words.len() - 1));
            pieces.extend(words.iter().copied().map(Piece::Word));
            let trail = &text[text.trim_end_matches(SPACES).len()..];
            gaps.push(if trail.is_empty() {
                after_word(last.of(source), index)
            } else {
                around(trail, Some(&last))
            });
            pieces.push(Piece::Nothing);
        }
        // Two gaps with nothing between them are one.
        for index in (1..gaps.len()).rev() {
            // Both can be gone.
            if index >= gaps.len() || pieces[index] != Piece::Nothing {
                continue;
            }
            let (one, two) = (gaps[index - 1], gaps[index]);
            if two == Gap::Space || (one != two && one != Gap::Space) || one == Gap::Line {
                gaps.remove(index - 1);
                pieces.remove(index);
            } else if one == Gap::Space {
                gaps.remove(index);
                pieces.remove(index);
            }
        }
        while pieces.last() == Some(&Piece::Nothing) {
            if gaps.last() == Some(&Gap::Space) {
                break;
            }
            pieces.pop();
            gaps.pop();
        }
        let first = pieces.iter().zip(&gaps);
        let loose = first.take_while(|(p, g)| **p == Piece::Nothing && **g != Gap::Space);
        let loose = loose.count();
        pieces.drain(..loose);
        gaps.drain(..loose);
        Content::Flow(pieces, gaps)
    }

    /// Text on as few lines as it takes, the first one after the indentation.
    fn fill(
        &self,
        node: &Element,
        (pieces, gaps): (&[Piece], &[Gap]),
        indent: &str,
        visits: Visits,
    ) -> String {
        let style = &self.style;
        let space = style.space();
        let new = |piece: Piece| Filled {
            before: false,
            piece,
            after: false,
        };
        let mut filled: Vec<Filled> = Vec::new();
        // With whether the space is code.
        let mut between: Vec<(Gap, bool)> = Vec::new();
        let mut is_before = false;
        for (index, piece) in pieces.iter().enumerate() {
            let is_last = index + 1 == pieces.len();
            if let Some(last) = filled.last_mut().filter(|_| is_before) {
                last.piece = *piece;
            } else if !(is_last && index > 0 && *piece == Piece::Nothing) {
                filled.push(new(*piece));
            }
            is_before = false;
            let Some(gap) = gaps.get(index) else { continue };
            if *gap == Gap::Space {
                if index + 2 == pieces.len() && pieces[index + 1] == Piece::Nothing {
                    if let Some(last) = filled.last_mut() {
                        last.after = true;
                    }
                    continue;
                }
                if *piece == Piece::Nothing {
                    if index == 0 {
                        between.push((Gap::Line, true));
                        continue;
                    }
                    if gaps[index - 1] == Gap::Line {
                        if let Some(last) = filled.last_mut() {
                            last.before = true;
                        }
                        is_before = true;
                        continue;
                    }
                }
            }
            between.push((*gap, false));
        }
        let element_of = |piece: Piece| match piece {
            Piece::Child(child) => match &node.children[child] {
                Child::Element(range) => self.parsed.element_at(range.start),
                _ => None,
            },
            _ => None,
        };
        // With `next`, the piece is laid out on its own for that many columns behind it.
        let print = |filled: &Filled, used: usize, next: Option<usize>| {
            let lead = if filled.before { &space } else { "" };
            let used = used + style.columns(lead);
            // Prettier puts a space at the end and the piece in front of it together.
            let end = if filled.after { &space } else { "" };
            let behind = next.unwrap_or_else(|| style.columns(end));
            let text = |own: bool| match filled.piece {
                Piece::Nothing => String::new(),
                Piece::Word(range) => range.of(self.source).into(),
                Piece::Child(child) => {
                    let element = element_of(filled.piece);
                    let visits = |other: usize| (own && Some(other) == element) || visits(other);
                    (element.and_then(|e| self.element(e, indent, used, behind, &visits)))
                        .unwrap_or_else(|| self.braced(node, child, indent, used, behind))
                }
            };
            let mut printed = text(next.is_some());
            if filled.after
                && !has_break(&printed)
                && used + style.columns(&printed) + behind > style.width
            {
                printed = text(true);
            }
            format!("{lead}{printed}{end}")
        };
        // What Prettier can break inside of.
        let is_group = |filled: &Filled| match filled.piece {
            Piece::Child(_) => element_of(filled.piece).is_none_or(|index| {
                let element = &self.parsed.elements[index];
                element.fragment || !element.children.is_empty() || !element.attributes.is_empty()
            }),
            _ => false,
        };
        let fits_at =
            |text: &str, used: usize| !has_break(text) && used + style.columns(text) <= style.width;
        let wide = style.columns(&space);
        // What has to be on the line behind a piece that ends at `used`.
        let behind = |index: usize, used: usize| {
            let (Some((gap, _)), Some(next)) = (between.get(index), filled.get(index + 1)) else {
                return 0;
            };
            if filled[index].after {
                return 0;
            }
            let after = used + gap.flat().len();
            let text = print(next, after, None);
            if *gap == Gap::Line || !fits_at(&text, after) {
                return if *gap == Gap::Space { wide } else { 0 };
            }
            if is_group(next) {
                return 0;
            }
            let is_space = !next.after && matches!(between.get(index + 1), Some((Gap::Space, _)));
            gap.flat().len() + style.columns(&text) + if is_space { wide } else { 0 }
        };
        // A piece that has room on its line, but not together with what is behind it. Prettier only
        // looks at that for the first group after a line that it breaks for sure.
        let crowded = |index: usize, used: usize| {
            let flat = print(&filled[index], used, Some(0));
            if !fits_at(&flat, used) {
                return None;
            }
            let end = used + style.columns(&flat);
            let next = behind(index, end);
            (end + next > style.width).then(|| (print(&filled[index], used, Some(next)), end))
        };
        let newline = newline(self.source);
        let start = style.columns(indent);
        let (mut text, mut used) = (String::new(), start);
        let mut is_first = false;
        for (index, piece) in filled.iter().enumerate() {
            let is_measured = is_first && is_group(piece);
            is_first &= !is_measured;
            let tight = is_measured.then(|| crowded(index, used)).flatten();
            // Prettier decides about the gap as if the piece were on one line.
            let (printed, end) = match tight {
                Some((printed, end)) => (printed, Some(end)),
                None => (print(piece, used, None), None),
            };
            let fits = end.is_some() || fits_at(&printed, used);
            used = match printed.rsplit_once('\n') {
                Some((_, last)) => style.columns(last),
                None => used + style.columns(&printed),
            };
            text += &printed;
            let (Some((gap, is_code)), Some(next)) = (between.get(index), filled.get(index + 1))
            else {
                break;
            };
            let after = end.unwrap_or(used) + gap.flat().len();
            is_first |= *gap == Gap::Line && fits;
            let has_room = || {
                fits_at(&print(next, after, None), after)
                    || (is_first && is_group(next) && crowded(index + 1, after).is_some())
            };
            if *gap != Gap::Line && fits && has_room() {
                text += gap.flat();
                used += gap.flat().len();
            } else {
                if *is_code || *gap == Gap::Space {
                    text += &space;
                }
                text += newline;
                text += indent;
                used = start;
            }
        }
        text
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
        let is_flow = matches!(content, Content::Flow(..));
        let braces = |c: &&Child| match c {
            // It counts as text.
            Child::Expression(range, _, Literal::Text(text)) => {
                !is_flow || text != " " || range.end - range.start != 5
            }
            Child::Empty | Child::Expression(..) => true,
            _ => false,
        };
        let is_forced = has_break(&open)
            || node.attributes.len() > 1
            || node.elements().next().is_some()
            || node.children.iter().filter(braces).count() > 1
            || matches!(&content, Content::Flow(_, gaps) if gaps.contains(&Gap::Line));
        let flat = match &content {
            Content::Nothing => None,
            Content::Flow(pieces, gaps) => {
                let gaps = gaps.iter().map(|gap| gap.flat()).chain([""]);
                let text = |piece: &Piece| match piece {
                    Piece::Nothing => String::new(),
                    Piece::Word(range) => range.of(source).into(),
                    Piece::Child(child) => self.on_line(node, *child),
                };
                let parts = pieces.iter().zip(gaps);
                Some(
                    parts
                        .flat_map(|(piece, gap)| [text(piece), gap.to_string()])
                        .collect(),
                )
            }
            Content::Mixed(flat) => flat.clone(),
            Content::Items(items) => Some(
                (items.iter())
                    .map(|(child, _)| self.on_line(node, *child))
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
            Content::Flow(pieces, gaps) => {
                let text = self.fill(node, (&pieces, &gaps), &inner, visits);
                lines.push(format!("{inner}{text}"));
            }
            Content::Items(items) => {
                for (child, apart) in items {
                    let element = match node.children[child] {
                        Child::Element(range) => self.parsed.element_at(range.start),
                        _ => None,
                    };
                    // What cannot be laid out stays as it is.
                    let text = element
                        .and_then(|e| {
                            self.element(e, &inner, self.style.columns(&inner), 0, visits)
                        })
                        .unwrap_or_else(|| {
                            let used = self.style.columns(&inner);
                            self.braced(node, child, &inner, used, 0)
                        });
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

    /// The arguments of a call in braces that are a function with an element, whose parentheses are
    /// at `body`, with the indentation of the element and what goes around it. The function goes on
    /// lines of its own if its start has no room behind the name.
    fn passing(
        &self,
        passed: &Passed,
        body: Range,
    ) -> Option<(Range, String, impl Fn(String) -> String + use<'_, 't>)> {
        let (source, style) = (self.source, &self.style);
        let text = |start, end| Range { start, end }.of(source);
        let Passed {
            braces,
            call,
            open,
            start,
        } = *passed;
        let head = text(start, body.start).trim_end_matches(is_space);
        // Names, which can have a type that is a name. They can be on one line or on their own.
        let is_word = |word: &str| {
            let is_letter = |c: char| c.is_alphanumeric() || matches!(c, '_' | '$');
            !word.is_empty() && word.chars().all(is_letter)
        };
        let is_name = |name: &&str| match name.split_once(": ") {
            Some((name, kind)) => is_word(name) && is_word(kind),
            None => is_word(name),
        };
        let named = (head.strip_suffix("=>"))
            .and_then(|head| head.trim_end_matches(SPACES).strip_suffix(')'))
            .and_then(|head| head.split_once('('))
            .and_then(|(before, list)| {
                let list = list.trim_matches(SPACES);
                let list = list.strip_suffix(',').unwrap_or(list);
                let names: Vec<&str> = list.split(',').map(|n| n.trim_matches(SPACES)).collect();
                names.iter().all(is_name).then_some((before, names))
            });
        let sign = named.as_ref().map_or_else(
            || head.to_string(),
            |(before, names)| format!("{before}({}) =>", names.join(", ")),
        );
        let end = text(body.end, call.end).strip_suffix(')')?;
        if !head.ends_with("=>")
            || sign.contains("//")
            || sign.contains("/*")
            || has_break(&sign)
            || braces + 1 != call.start
            || has_break(text(braces, open))
            || text(open, start).trim_matches(SPACES) != "("
            || !end.chars().all(|c| is_space(c) || c == ',')
        {
            return None;
        }
        let newline = newline(source);
        let before = before_on_line(source, braces);
        let indent = indent_of(source, braces);
        let inner = format!("{indent}{}", style.step(indent));
        let head = format!("{before}{}({sign} (", text(braces, open));
        let is_beside = style.columns(&head) <= style.width;
        let is_short = style.columns(&format!("{inner}{sign} (")) <= style.width;
        // A single object with nothing but names breaks inside of its braces.
        let is_member = |c: char| c.is_alphanumeric() || matches!(c, '_' | '$' | ',' | ' ');
        let members = (sign.rsplit_once("({"))
            .and_then(|(before, rest)| Some((before, rest.strip_suffix("}) =>")?)))
            .filter(|(_, names)| !names.is_empty() && names.chars().all(is_member));
        // Nothing can break in a name without parentheses, or in empty ones.
        let is_fixed = (sign.strip_suffix(" =>"))
            .is_some_and(|name| !name.strip_suffix("()").unwrap_or(name).contains(['(', ')']));
        if !is_beside && !is_short && named.is_none() && members.is_none() && !is_fixed {
            return None;
        }
        let deeper = if is_beside {
            inner.clone()
        } else {
            format!("{inner}{}", style.step(&inner))
        };
        let range = Range {
            start: open,
            end: call.end,
        };
        // The start on lines of its own, where the parameters can need theirs as well.
        let next = format!(",{newline}{deeper}");
        let sign = match (&named, members) {
            _ if is_beside || is_short || is_fixed => sign,
            (Some((before, names)), _) => {
                let (names, last) = (names.join(&next), style.last);
                format!("{before}({newline}{deeper}{names}{last}{newline}{inner}) =>")
            }
            (None, Some((before, names))) => {
                let names: Vec<&str> = names.split(',').map(str::trim).collect();
                let (names, comma) = (names.join(&next), style.comma);
                format!("{before}({{{newline}{deeper}{names}{comma}{newline}{inner}}}) =>")
            }
            (None, None) => return None,
        };
        let place = deeper.clone();
        let around = move |text: String| {
            if is_beside {
                format!("({sign} ({newline}{inner}{text}{newline}{indent}))")
            } else {
                let last = style.last;
                format!(
                    "({newline}{inner}{sign} ({newline}{deeper}{text}{newline}{inner}){last}{newline}{indent})"
                )
            }
        };
        Some((range, place, around))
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
        if !matches!(node.context, Context::Prefix | Context::Callback(_)) {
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
        if !matches!(node.context, Context::Callback(_))
            && let Some(flat) =
                self.element(index, indent, self.style.columns(before), after, visits)
            && !has_break(&flat)
            // A tag with nothing but a string never breaks, but its parentheses do.
            && self.style.columns(before) + self.style.columns(&flat) + after <= self.style.width
        {
            return Some(change(region, flat));
        }
        if let Context::Callback(Some(passed)) = node.context
            && let Some((range, deeper, around)) = self.passing(&passed, region)
        {
            let text = self.element(index, &deeper, self.style.columns(&deeper), 0, visits)?;
            return Some(change(range, around(text)));
        }
        let newline = newline(source);
        let inner = format!("{indent}{}", self.style.step(indent));
        let text = self.element(index, &inner, self.style.columns(&inner), 0, visits)?;
        Some(change(
            region,
            format!("({newline}{inner}{text}{newline}{indent})"),
        ))
    }

    /// The element that has another one in its text, which decides about its line.
    fn flows(&self, index: usize) -> Option<usize> {
        let node = &self.parsed.elements[index];
        if node.context != Context::Element {
            return None;
        }
        let mut before = self.parsed.elements[..index].iter();
        let parent = before.rposition(|e| e.range.contains(node.range.start))?;
        let content = self.content(&self.parsed.elements[parent]);
        matches!(content, Content::Flow(..)).then_some(parent)
    }

    /// The element that has another one in its text or as the whole value of a property.
    fn owner(&self, index: usize) -> Option<usize> {
        if let Some(parent) = self.flows(index) {
            return Some(parent);
        }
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
        // The tag lays out the value of a property, and a text what is in it.
        while let Some(owner) = chain.last().and_then(|index| self.owner(*index)) {
            chain.push(owner);
        }
        (chain.last())
            .and_then(|index| self.lay(*index, &|other| chain.contains(&other)))
            .is_some_and(|laid| laid.range.of(self.source) == laid.text)
    }

    /// Whether an element is in code whose length decides about the lines of the element around it:
    /// in a text, or with nothing next to it.
    fn decides(&self, node: &Element, at: usize) -> bool {
        let mut children = node.children.iter().zip(&node.places);
        let is_code = children
            .any(|(child, range)| matches!(child, Child::Expression(..)) && range.contains(at));
        is_code
            && match self.content(node) {
                Content::Flow(..) => true,
                Content::Items(items) => items.len() == 1,
                _ => false,
            }
    }

    /// The elements around one that start on the same line, or that it can bring onto one. The
    /// innermost is first.
    pub fn around(&self, at: usize) -> Vec<usize> {
        let Some(index) = self.parsed.element_at(at) else {
            return Vec::new();
        };
        let line = self.line(at);
        // How a property breaks depends on the tag that has it.
        let mut inner = at;
        let mut child = index;
        (self.parsed.elements[..index].iter().enumerate().rev())
            .filter(|(_, e)| e.range.contains(at))
            .filter(|(index, e)| {
                let is_flow = self.flows(std::mem::replace(&mut child, *index)) == Some(*index);
                let is_held = e
                    .opening
                    .contains(std::mem::replace(&mut inner, e.range.start));
                is_held || is_flow || e.range.start >= line || self.decides(e, at)
            })
            .map(|(_, e)| e.range.start)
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
