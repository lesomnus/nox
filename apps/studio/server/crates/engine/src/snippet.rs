//! Elements that were copied from any screen.

use std::collections::{HashMap, HashSet};

use crate::catalog::{Catalog, Component};
use crate::document::Lines;
use crate::edit::{Change, Edited};
use crate::error::EditError;
use crate::literal::{Structure, is_structured, scalar};
use crate::model::{Part, Value};
use crate::nesting::Placed;
use crate::parse::{Attribute, Child, Element, Initializer, Literal, Parsed, Range, Tag, parse};
use crate::print::{is_blank, is_space};
use crate::text::attribute_of;

/// Bounds that keep a snippet from exhausting the stack of a parser. In UTF-16 units and tags.
const LENGTH: usize = 64 * 1024;
const TAGS: usize = 400;
const PREFIX: &str = "(<>";
const SUFFIX: &str = "</>)";

/// Components go by their catalog names, and nothing but literal values the catalog allows gets
/// through, so pasting never brings code into the file. Elements of HTML can only have others of
/// HTML in them.
#[derive(Debug)]
pub struct Snippet {
    /// The snippet between `PREFIX` and `SUFFIX`, which every range refers to.
    source: String,
    inner: Range,
    /// The outermost components and tags of HTML in order.
    pub roots: Vec<String>,
    /// Every tag name in the order of the source.
    tags: Vec<(Range, String)>,
    /// Strings, whose line breaks are part of the value.
    verbatim: Vec<Range>,
}

impl Snippet {
    pub fn read(given: &str, catalog: &Catalog) -> Result<Self, EditError> {
        Self::read_as(given, catalog, false)
    }

    /// What the catalog begins with, which can have handlers for the app to replace, and an element
    /// as the value of a property.
    pub fn starter(given: &str, catalog: &Catalog) -> Result<Self, EditError> {
        Self::read_as(given, catalog, true)
    }

    fn read_as(given: &str, catalog: &Catalog, idle: bool) -> Result<Self, EditError> {
        let text = given.trim_matches(is_space);
        if given.encode_utf16().count() > LENGTH || text.matches('<').count() > TAGS {
            return Err(EditError::InvalidSnippet);
        }
        let source = format!("{PREFIX}{text}{SUFFIX}");
        let inner = Range {
            start: PREFIX.len(),
            end: PREFIX.len() + text.len(),
        };
        let parsed = parse(&source);
        let mut snippet = Self {
            source,
            inner,
            roots: Vec::new(),
            tags: Vec::new(),
            verbatim: Vec::new(),
        };
        if snippet.fill(parsed, catalog, idle).is_none() || snippet.roots.is_empty() {
            return Err(EditError::InvalidSnippet);
        }
        Ok(snippet)
    }

    /// Takes over the elements, or nothing if there is anything else.
    fn fill(&mut self, parsed: Parsed, catalog: &Catalog, idle: bool) -> Option<()> {
        if parsed.broken {
            return None;
        }
        // The first one is the fragment that the snippet is in.
        let elements = parsed.elements.get(1..)?;
        let mut names: HashMap<usize, &Component> = HashMap::new();
        let mut controls = HashSet::new();
        let mut html = HashSet::new();
        // What is directly in an element of HTML.
        let mut inside = HashSet::new();
        let mut end = self.inner.start;
        for element in elements {
            let is_root = element.range.start >= end;
            if is_root {
                end = element.range.end;
            }
            let is_inside = inside.contains(&element.range.start);
            let own = plain(element, catalog, &self.source)
                .filter(|own| is_inside || (is_root && !CONTROLS.contains(&own.name.as_str())));
            if let Some(own) = own {
                check_html(element, own, &self.source)?;
                html.insert(element.range.start);
                inside.extend(element.elements().map(|child| child.start));
                continue;
            }
            if is_inside {
                return None;
            }
            if let Some(tag) = control(element, &self.source) {
                check_control(element, tag, &self.source)?;
                controls.insert(element.range.start);
            } else {
                names.insert(element.range.start, component(element, catalog)?);
            }
        }
        let mut end = self.inner.start;
        for element in elements {
            let Some(own) = names.get(&element.range.start) else {
                if element.range.start >= end {
                    // A field without its label is not worth much.
                    if !html.contains(&element.range.start) {
                        return None;
                    }
                    self.blank(end, element.range.start)?;
                    self.roots.push(element.name.of(&self.source).into());
                    end = element.range.end;
                }
                continue;
            };
            let held = |at: Range| elements.iter().find(|it| idle && it.range == at);
            for attribute in &element.attributes {
                if let Attribute::Named { name, value, .. } = attribute
                    && let Some((_, Initializer::Expression(at, _))) = value
                    && let Some(held) = held(*at)
                {
                    let held = Placed::named(&names.get(&held.range.start)?.name);
                    let parent = Some(Placed::named(&own.name));
                    catalog.accepts_in(parent, name, &held).ok()?;
                }
            }
            let is_held = |at: Range| held(at).is_some();
            check(element, own, &self.source, catalog, idle, is_held)?;
            for child in element.elements() {
                if controls.contains(&child.start) {
                    if own.name != "FormField" {
                        return None;
                    }
                    continue;
                }
                let child = names.get(&child.start)?;
                if !own.container
                    || (catalog
                        .accepts(Some(Placed::named(&own.name)), &Placed::named(&child.name)))
                    .is_err()
                {
                    return None;
                }
            }
            for name in [Some(element.name), element.closing_name] {
                self.tags.extend(name.map(|at| (at, own.name.clone())));
            }
            // Whatever is between the outermost elements must be blank, so there is nothing else.
            if element.range.start >= end {
                self.blank(end, element.range.start)?;
                self.roots.push(own.name.clone());
                end = element.range.end;
            }
        }
        self.blank(end, self.inner.end)?;
        self.tags.sort_by_key(|(range, _)| range.start);
        self.verbatim = parsed.verbatim;
        Some(())
    }

    fn blank(&self, start: usize, end: usize) -> Option<()> {
        is_blank(Range { start, end }.of(&self.source)).then_some(())
    }

    /// Every component once, in the order it first appears.
    pub fn names(&self) -> Vec<&str> {
        let mut seen = HashSet::new();
        let names = self.tags.iter().map(|(_, name)| name.as_str());
        names.filter(|name| seen.insert(*name)).collect()
    }

    /// The text with the file's name for each component, indented for its place.
    pub fn print(&self, tags: &HashMap<&str, String>, indent: &str, newline: &str) -> String {
        let line_of = |at: usize| {
            let rest = Range {
                start: at,
                end: self.inner.end,
            }
            .of(&self.source);
            &rest[..rest.find('\n').unwrap_or(rest.len())]
        };
        let blanks = |line: &str| line.len() - line.trim_start_matches([' ', '\t']).len();
        let breaks: Vec<(usize, &str)> = self
            .source
            .match_indices('\n')
            .map(|(at, _)| at)
            .filter(|at| !self.verbatim.iter().any(|r| r.contains(*at)))
            .map(|at| (at, line_of(at + 1)))
            .collect();
        // What the whole snippet was indented by where it comes from.
        let base = breaks
            .iter()
            .filter(|(_, line)| !is_blank(line))
            .map(|(_, line)| blanks(line))
            .min()
            .unwrap_or(0);
        let lines = breaks.iter().map(|(at, line)| {
            let start = at - usize::from(self.source[..*at].ends_with('\r'));
            let (cut, indent) = if is_blank(line) {
                (blanks(line), "")
            } else {
                (base, indent)
            };
            Change {
                range: Range {
                    start,
                    end: at + 1 + cut,
                },
                text: format!("{newline}{indent}"),
            }
        });
        let renamed = self.tags.iter().filter_map(|(range, name)| {
            Some(Change {
                range: *range,
                text: tags.get(name.as_str())?.clone(),
            })
        });
        let code = Edited::new(&self.source, lines.chain(renamed).collect()).source;
        code[PREFIX.len()..code.len() - SUFFIX.len()].into()
    }
}

fn component<'c>(element: &Element, catalog: &'c Catalog) -> Option<&'c Component> {
    match &element.tag {
        Tag::Name(name) if element.name_end == element.name.end => catalog.component(name),
        _ => None,
    }
}

/// A native text control. A field without its control would be of no use.
fn control<'s>(element: &Element, source: &'s str) -> Option<&'s str> {
    let tag = element.name.of(source);
    (element.name_end == element.name.end && CONTROLS.contains(&tag)).then_some(tag)
}

/// An element of HTML that can also be inserted.
fn plain<'c>(element: &Element, catalog: &'c Catalog, source: &str) -> Option<&'c Component> {
    let tag = element.name.of(source);
    let own = catalog.html(Some(tag))?;
    (element.name_end == element.name.end && own.content.template.is_some()).then_some(own)
}

/// Its attributes and the text in it. Nothing of it can load something or run.
fn check_html(element: &Element, own: &Component, source: &str) -> Option<()> {
    let tag = own.name.as_str();
    let is_control = CONTROLS.contains(&tag);
    let mut seen = HashSet::new();
    for attribute in &element.attributes {
        let Attribute::Named { name, value, .. } = attribute else {
            return None;
        };
        if !seen.insert(name) {
            return None;
        }
        if name == "style" {
            let Some((_, Initializer::Expression(_, Literal::Object(members)))) = value else {
                return None;
            };
            let mut values = members.iter().map(|m| (&m.name, m.value.as_ref()));
            let fits = values.all(|(name, value)| {
                name.is_some() && value.is_some_and(|(_, value)| is_style(value))
            });
            if !fits {
                return None;
            }
            continue;
        }
        let value = literal(source, value.as_ref())?;
        let fits = match (name.as_str(), &value) {
            ("className" | "title" | "aria-label", Value::Text(text)) => {
                text.encode_utf16().count() <= 512
            }
            ("className" | "title" | "aria-label", _) => false,
            ("type", Value::Text(text)) if tag == "button" => {
                ["button", "submit", "reset"].contains(&text.as_str())
            }
            _ => is_control && control_takes(tag, name, &value),
        };
        if !fits {
            return None;
        }
    }
    let children = &element.children;
    if !own.container && !own.text && !children.is_empty() {
        return None;
    }
    let mut children = children.iter();
    let fits = children.all(|child| match child {
        Child::Text(range) => own.text || is_blank(range.of(source)),
        Child::Expression(_, _, Literal::Text(_) | Literal::Number(_)) => own.text,
        Child::Element(_) => true,
        Child::Expression(..) | Child::Empty => false,
    });
    fits.then_some(())
}

/// The value of a style that cannot name an address, not even with an escape.
fn is_style(value: &Literal) -> bool {
    match scalar(value) {
        Some(Value::Number(_)) => true,
        Some(Value::Text(text)) => {
            let plain = |c: char| {
                c.is_ascii_alphanumeric() || c.is_ascii_whitespace() || "_#%.,()+*/-".contains(c)
            };
            let lower = text.to_ascii_lowercase();
            text.len() <= 256
                && text.chars().all(plain)
                && !["url", "image", "src"]
                    .iter()
                    .any(|word| lower.contains(word))
        }
        _ => false,
    }
}

const CONTROLS: [&str; 2] = ["input", "textarea"];
const CONTROL_TYPES: [&str; 9] = [
    "date", "email", "number", "password", "search", "tel", "text", "time", "url",
];

fn control_takes(tag: &str, name: &str, value: &Value) -> bool {
    match (name, value) {
        ("type", Value::Text(text)) => tag == "input" && CONTROL_TYPES.contains(&text.as_str()),
        ("required" | "disabled", Value::Boolean(_)) => true,
        ("rows", Value::Number(rows)) => tag == "textarea" && *rows > 0.0 && rows.fract() == 0.0,
        ("name" | "placeholder" | "aria-label", Value::Text(text)) => {
            text.encode_utf16().count() <= 512
        }
        _ => false,
    }
}

/// It keeps its name, has nothing inside, and only properties that say what it is for.
fn check_control(element: &Element, tag: &str, source: &str) -> Option<()> {
    let mut seen = HashSet::new();
    for attribute in &element.attributes {
        let Attribute::Named { name, value, .. } = attribute else {
            return None;
        };
        let fits = control_takes(tag, name, &literal(source, value.as_ref())?);
        if !fits || !seen.insert(name) {
            return None;
        }
    }
    element.children.is_empty().then_some(())
}

/// The value of an attribute that is one string, number or boolean.
fn literal(source: &str, value: Option<&(Range, Initializer)>) -> Option<Value> {
    match value {
        None => Some(Value::Boolean(true)),
        Some((range, Initializer::Quoted)) => {
            let raw = &source[range.start + 1..range.end - 1];
            Some(Value::Text(attribute_of(raw)))
        }
        Some((_, Initializer::Expression(_, literal))) => scalar(literal),
        // An element is never a literal.
        Some((_, Initializer::Other)) => None,
    }
}

/// Lists and objects of nothing but fixed values.
fn is_data(literal: &Literal) -> bool {
    match literal {
        Literal::Object(members) => {
            let mut values = members.iter().map(|m| m.value.as_ref());
            values.all(|value| value.is_some_and(|(_, value)| is_data(value)))
        }
        Literal::List(items) => items.iter().all(|(_, item)| is_data(item)),
        other => scalar(other).is_some(),
    }
}

/// The properties of an element and the text in it.
fn check(
    element: &Element,
    own: &Component,
    source: &str,
    catalog: &Catalog,
    idle: bool,
    is_held: impl Fn(Range) -> bool,
) -> Option<()> {
    let mut seen = HashSet::new();
    let lines = Lines::new(source);
    for attribute in &element.attributes {
        let Attribute::Named { name, value, .. } = attribute else {
            return None;
        };
        if !seen.insert(name) {
            return None;
        }
        if matches!(value, Some((_, Initializer::Expression(at, _))) if is_held(*at)) {
            continue;
        }
        let field = own.fields.iter().find(|f| f.name == *name);
        if let Some((_, Initializer::Expression(at, _))) = value
            && name == "style"
            && catalog.begins_with_style(at.of(source))
        {
            continue;
        }
        if let Some((_, Initializer::Expression(_, literal))) = value
            && idle
            && (name == "style" || (field.is_none() && own.has_binding(name)))
        {
            if is_data(literal) {
                continue;
            }
            return None;
        }
        let Some(field) = field else {
            let Some((_, Initializer::Expression(range, _))) = value else {
                return None;
            };
            if idle && own.has_event(name) && range.of(source) == "() => {}" {
                continue;
            }
            return None;
        };
        if let Some((_, Initializer::Expression(range, literal))) = value
            && is_structured(&field.spec, literal)
        {
            let structure = Structure {
                source,
                catalog,
                lines: &lines,
                spec: &field.spec,
                range: *range,
                literal,
            };
            if structure.parts().iter().any(Part::has_lock) {
                return None;
            }
            continue;
        }
        let value = literal(source, value.as_ref())?;
        if !field.spec.accepts(&value, catalog) {
            return None;
        }
    }
    element
        .children
        .iter()
        .all(|child| match child {
            Child::Text(range) => own.text || is_blank(range.of(source)),
            Child::Expression(_, _, Literal::Text(_) | Literal::Number(_)) => own.text,
            Child::Element(_) => true,
            Child::Expression(..) | Child::Empty => false,
        })
        .then_some(())
}
