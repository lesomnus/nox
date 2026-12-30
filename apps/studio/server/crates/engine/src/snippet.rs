//! Elements that were copied from any screen.

use std::collections::{HashMap, HashSet};

use crate::address;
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
            return Err(EditError::InvalidSnippet(None));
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
        (snippet.fill(parsed, catalog, idle)).map_err(EditError::InvalidSnippet)?;
        if snippet.roots.is_empty() {
            return Err(EditError::InvalidSnippet(None));
        }
        Ok(snippet)
    }

    /// Takes over the elements, or tells what else there is.
    fn fill(&mut self, parsed: Parsed, catalog: &Catalog, idle: bool) -> Refused {
        if parsed.broken {
            return Err(None);
        }
        // The first one is the fragment that the snippet is in.
        let elements = parsed.elements.get(1..).ok_or(None)?;
        let names: HashMap<usize, &Component> = (elements.iter())
            .filter_map(|element| Some((element.range.start, component(element, catalog)?)))
            .collect();
        // The names of the components that elements are in, and what is directly in one of HTML.
        let mut parents: HashMap<usize, &str> = HashMap::new();
        let mut inside = HashSet::new();
        // What the labels name, wherever they are.
        let source = self.source.clone();
        let labels: HashSet<String> = (elements.iter())
            .filter(|element| is_plain(element) && element.name.of(&source) == "label")
            .filter_map(|element| id_in(element, "htmlFor", &source))
            .collect();
        let is_labelled = |element: &Element| {
            id_in(element, "id", &source).is_some_and(|id| labels.contains(&id))
        };
        let mut end = self.inner.start;
        for element in elements {
            let at = element.range.start;
            let is_root = at >= end;
            if is_root {
                // Whatever is between the outermost elements must be blank.
                self.blank(end, at)?;
                end = element.range.end;
            }
            let tag = element.name.of(&self.source);
            let html = catalog.html(Some(tag)).filter(|_| is_plain(element));
            if inside.contains(&at)
                || is_root && html.is_some() && (!CONTROLS.contains(&tag) || is_labelled(element))
            {
                if names.contains_key(&at) {
                    let only = "is in an element of HTML, which only takes others";
                    return because(format!("{tag} {only}"));
                }
                let own = html.ok_or_else(|| unknown(element, &self.source))?;
                check_html(element, own, &self.source, catalog)?;
                inside.extend(element.elements().map(|child| child.start));
                if is_root {
                    self.roots.push(tag.into());
                }
                continue;
            }
            if html.is_some() {
                let Some(parent) = parents.get(&at) else {
                    // A field without its label is not worth much.
                    return because(format!("{tag} has no label around it"));
                };
                if !CONTROLS.contains(&tag) {
                    return because(format!("{tag} is in {parent}, which only takes components"));
                }
                check_control(element, tag, parent, &self.source)?;
                continue;
            }
            let own = *names
                .get(&at)
                .ok_or_else(|| unknown(element, &self.source))?;
            if let Some(parent) = parents.get(&at) {
                let holds = catalog.component(parent).is_some_and(|p| p.container);
                let child = Placed::named(&own.name);
                let fits = catalog.accepts(Some(Placed::named(parent)), &child);
                if !holds || fits.is_err() {
                    return because(format!("{} does not belong in {parent}", own.name));
                }
            }
            let held = |at: Range| elements.iter().find(|it| idle && it.range == at);
            for attribute in &element.attributes {
                if let Attribute::Named { name, value, .. } = attribute
                    && let Some((_, Initializer::Expression(at, _))) = value
                    && let Some(held) = held(*at)
                {
                    let held = names.get(&held.range.start).ok_or(None)?;
                    let parent = Some(Placed::named(&own.name));
                    (catalog.accepts_in(parent, name, &Placed::named(&held.name)))
                        .map_err(|_| Some(format!("{} {name} {OTHER}", own.name)))?;
                }
            }
            let is_held = |at: Range| held(at).is_some();
            check(element, own, &self.source, catalog, idle, is_held)?;
            parents.extend((element.elements()).map(|child| (child.start, own.name.as_str())));
            for name in [Some(element.name), element.closing_name] {
                self.tags.extend(name.map(|at| (at, own.name.clone())));
            }
            if is_root {
                self.roots.push(own.name.clone());
            }
        }
        self.blank(end, self.inner.end)?;
        self.tags.sort_by_key(|(range, _)| range.start);
        self.verbatim = parsed.verbatim;
        Ok(())
    }

    fn blank(&self, start: usize, end: usize) -> Refused {
        let is_blank = is_blank(Range { start, end }.of(&self.source));
        if is_blank { Ok(()) } else { Err(None) }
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

/// Why something cannot be pasted, if it is one part of it.
type Refused = Result<(), Option<String>>;
fn because(why: String) -> Refused {
    Err(Some(why))
}
const FIXED: &str = "is not a fixed value";
const OTHER: &str = "is not a property that can come from anywhere";
const VALUE: &str = "has a value that it cannot have";
/// The longest text of a property in UTF-16 units. Addresses can have pictures in them.
const LONG: usize = 8192;
fn unknown(element: &Element, source: &str) -> Option<String> {
    let tag = if element.range.of(source).starts_with("<>") {
        "A fragment"
    } else {
        source[element.name.start..element.name_end].trim()
    };
    Some(format!(
        "{tag} is neither a component of Nox nor an element that Studio knows"
    ))
}

fn is_plain(element: &Element) -> bool {
    element.name_end == element.name.end
}
fn component<'c>(element: &Element, catalog: &'c Catalog) -> Option<&'c Component> {
    match &element.tag {
        Tag::Name(name) if is_plain(element) => catalog.component(name),
        _ => None,
    }
}

/// The attributes with their names, each of them once.
fn attributes<'e>(
    element: &'e Element,
    tag: &str,
    mut problem: impl FnMut(&'e str, Option<&'e (Range, Initializer)>) -> Option<String>,
) -> Refused {
    let mut seen = HashSet::new();
    for attribute in &element.attributes {
        let Attribute::Named { name, value, .. } = attribute else {
            return because(format!("{tag} takes properties from code"));
        };
        let why = if seen.insert(name) {
            problem(name, value.as_ref())
        } else {
            Some("is there twice".into())
        };
        if let Some(why) = why {
            return because(format!("{tag} {name} {why}"));
        }
    }
    Ok(())
}

/// The text and the values between the tags.
fn check_children(element: &Element, own: &Component, source: &str) -> Refused {
    let tag = &own.name;
    for child in &element.children {
        let holds = match child {
            Child::Text(range) => own.text || is_blank(range.of(source)),
            Child::Expression(_, _, Literal::Text(_) | Literal::Number(_)) => own.text,
            Child::Element(_) => true,
            Child::Expression(..) | Child::Empty => {
                return because(format!(
                    "{tag} holds something other than text and elements"
                ));
            }
        };
        if !holds {
            return because(format!("{tag} holds no text"));
        }
    }
    Ok(())
}

/// The attributes of an element of HTML and the text in it. Nothing of it can load something from
/// another computer or run.
fn check_html(element: &Element, own: &Component, source: &str, catalog: &Catalog) -> Refused {
    let tag = own.name.as_str();
    attributes(element, tag, |name, value| {
        match name {
            "class" => return Some("is called className here".into()),
            "for" => return Some("is called htmlFor here".into()),
            "style" => {
                let Some((_, Initializer::Expression(_, Literal::Object(members)))) = value else {
                    return Some(FIXED.into());
                };
                let mut values = members.iter().map(|m| (&m.name, m.value.as_ref()));
                let fits = values.all(|(name, value)| {
                    let value = value.and_then(|(_, value)| scalar(value));
                    name.is_some() && matches!(value, Some(Value::Text(_) | Value::Number(_)))
                });
                return if fits {
                    address_in(name, source, value)
                } else {
                    Some(FIXED.into())
                };
            }
            _ => {}
        }
        let Some(fixed) = literal(source, value) else {
            return Some(FIXED.into());
        };
        if matches!(&fixed, Value::Text(text) if text.encode_utf16().count() > LONG) {
            return Some("is too long".into());
        }
        let field = own.fields.iter().find(|field| field.name == name);
        let fits = match field {
            Some(field) => field.spec.accepts(&fixed, catalog),
            None => is_common(name) || CONTROLS.contains(&tag) && control_takes(tag, name, &fixed),
        };
        if !fits {
            let is_value = field.is_some() && value.is_some();
            return Some(if is_value { VALUE } else { OTHER }.into());
        }
        address_in(name, source, value)
    })?;
    if !own.container && !own.text && !element.children.is_empty() {
        return because(format!("{tag} holds nothing"));
    }
    check_children(element, own, source)
}

/// What any element of HTML may have besides its properties in the catalog.
fn is_common(name: &str) -> bool {
    let is_word = |rest: &str| {
        !rest.is_empty()
            && rest
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
    };
    matches!(name, "className" | "title" | "role" | "lang" | "dir")
        || ["aria-", "data-"]
            .iter()
            .any(|start| name.strip_prefix(start).is_some_and(is_word))
}

/// What `address::problem` says about any of the texts in a fixed value.
fn address_in(name: &str, source: &str, value: Option<&(Range, Initializer)>) -> Option<String> {
    fn visit(name: &str, value: &Literal) -> Option<String> {
        match value {
            Literal::Object(members) => members.iter().find_map(|member| {
                let (_, value) = member.value.as_ref()?;
                let name = member.name.as_deref().unwrap_or_default();
                Some(format!("{name} {}", visit(name, value)?))
            }),
            Literal::List(items) => items.iter().find_map(|(_, item)| visit(name, item)),
            other => match scalar(other)? {
                Value::Text(text) => address::problem(name, &text).map(Into::into),
                _ => None,
            },
        }
    }
    match value {
        Some((_, Initializer::Expression(_, literal))) => visit(name, literal),
        value => match literal(source, value)? {
            Value::Text(text) => address::problem(name, &text).map(Into::into),
            _ => None,
        },
    }
}

const CONTROLS: [&str; 2] = ["input", "textarea"];
const CONTROL_TYPES: [&str; 9] = [
    "date", "email", "number", "password", "search", "tel", "text", "time", "url",
];

/// The text of an attribute that a label and its control share.
fn id_in(element: &Element, wanted: &str, source: &str) -> Option<String> {
    let value = element
        .attributes
        .iter()
        .find_map(|attribute| match attribute {
            Attribute::Named { name, value, .. } if name == wanted => {
                literal(source, value.as_ref())
            }
            _ => None,
        })?;
    match value {
        Value::Text(text) if !text.is_empty() => Some(text),
        _ => None,
    }
}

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
fn check_control(element: &Element, tag: &str, parent: &str, source: &str) -> Refused {
    if parent != "FormField" {
        return because(format!("{tag} is in {parent} and not in FormField"));
    }
    if !element.children.is_empty() {
        return because(format!("{tag} holds nothing"));
    }
    attributes(element, tag, |name, value| {
        let Some(fixed) = literal(source, value) else {
            return Some(FIXED.into());
        };
        (!control_takes(tag, name, &fixed)).then(|| OTHER.into())
    })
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
) -> Refused {
    let lines = Lines::new(source);
    attributes(element, &own.name, |name, value| {
        if matches!(value, Some((_, Initializer::Expression(at, _))) if is_held(*at)) {
            return None;
        }
        let field = own.fields.iter().find(|f| f.name == *name);
        let address = || (!idle).then(|| address_in(name, source, value)).flatten();
        if let Some((_, Initializer::Expression(at, _))) = value
            && name == "style"
            && catalog.begins_with_style(at.of(source))
        {
            return address();
        }
        if let Some((_, Initializer::Expression(_, literal))) = value
            && idle
            && (name == "style" || (field.is_none() && own.has_binding(name)))
        {
            return (!is_data(literal)).then(|| FIXED.into());
        }
        let Some(field) = field else {
            return match value {
                Some((_, Initializer::Expression(range, literal))) => {
                    if idle && own.has_event(name) && range.of(source) == "() => {}" {
                        None
                    } else if is_data(literal) {
                        Some(OTHER.into())
                    } else {
                        Some(FIXED.into())
                    }
                }
                Some((_, Initializer::Other)) => Some(FIXED.into()),
                _ => Some(OTHER.into()),
            };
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
                return Some(FIXED.into());
            }
            return address();
        }
        let Some(fixed) = literal(source, value) else {
            return Some(FIXED.into());
        };
        if !field.spec.accepts(&fixed, catalog) {
            return Some(VALUE.into());
        }
        address()
    })?;
    check_children(element, own, source)
}
