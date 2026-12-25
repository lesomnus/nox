use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value as Json};
use sha2::{Digest, Sha256};

use crate::catalog::Catalog;
use crate::edit::{Change, Edited, extend_import, insert_before_closing};
use crate::error::EditError;
use crate::model::{Action, Layer, Model, NodeRemap, Property, Value};
use crate::parse::{Attribute, Child, Element, Initializer, Literal, Parsed, Range, Tag, parse};
use crate::print;
use crate::scope::Scopes;

pub fn revision(source: &str) -> String {
    Sha256::digest(source.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// An inspected source file.
pub struct Document<'a> {
    source: &'a str,
    catalog: &'a Catalog,
    parsed: Parsed,
    pub model: Model,
    /// The element of each layer, as an index into `parsed.elements`.
    elements: Vec<usize>,
}

impl<'a> Document<'a> {
    pub fn new(source: &'a str, file: &str, catalog: &'a Catalog) -> Self {
        let parsed = parse(source);
        let mut document = Self {
            source,
            catalog,
            parsed,
            model: Model {
                revision: revision(source),
                layers: Vec::new(),
                file: file.into(),
            },
            elements: Vec::new(),
        };
        (document.model.layers, document.elements) = document.layers();
        document
    }

    fn layers(&self) -> (Vec<Layer>, Vec<usize>) {
        let scopes = Scopes::new(&self.parsed);
        let lines = Lines::new(self.source);
        let mut layers: Vec<Layer> = Vec::new();
        let mut elements = Vec::new();
        // The ends of the enclosing layers.
        let mut parents: Vec<usize> = Vec::new();
        for (index, element) in self.parsed.elements.iter().enumerate() {
            let start = element.range.start;
            while parents.last().is_some_and(|end| *end <= start) {
                parents.pop();
            }
            let Some(component) = self
                .component(&element.tag, start, &scopes)
                .and_then(|name| self.catalog.component(name))
            else {
                continue;
            };
            let shared = scopes.is_shared(start);
            let fixed = !element.repeated && !shared;
            let mut fields: Vec<Property> = component
                .fields
                .iter()
                .map(|f| self.property(element, &f.name, &f.spec, shared))
                .collect();
            if fixed
                && matches!(component.name.as_str(), "Text" | "Button")
                && let Some(text) = self.content(element)
            {
                let kind = ("kind".to_string(), Json::from("text"));
                let content = Property {
                    spec: Map::from_iter([kind]),
                    name: "content".into(),
                    value: Some(Value::Text(text)),
                    locked: None,
                };
                fields.insert(0, content);
            }
            layers.push(Layer {
                id: format!("n{}", layers.len()),
                name: component.name.clone(),
                container: fixed
                    && component.container
                    && element.closing.is_some()
                    && !element.attributes.iter().any(|a| match a {
                        Attribute::Spread(_) => true,
                        Attribute::Named { name, .. } => name == "children",
                    }),
                line: lines.at(start),
                depth: parents.len(),
                opening: element.opening.of(self.source).into(),
                fields,
                reorder_group: None,
            });
            elements.push(index);
            parents.push(element.range.end);
        }
        // Only expose direct siblings the source rewriter can move safely.
        let by_start: HashMap<usize, usize> = elements
            .iter()
            .enumerate()
            .map(|(layer, element)| (self.parsed.elements[*element].range.start, layer))
            .collect();
        for (layer, element) in elements.iter().enumerate() {
            if !layers[layer].container {
                continue;
            }
            let group: Vec<usize> = self
                .siblings(&self.parsed.elements[*element])
                .iter()
                .filter_map(|range| by_start.get(&range.start).copied())
                .collect();
            if group.len() > 1 {
                for item in group {
                    layers[item].reorder_group = Some(layers[layer].id.clone());
                }
            }
        }
        (layers, elements)
    }

    /// The catalog name behind a tag, unless a local declaration shadows the import.
    fn component<'s>(&'s self, tag: &'s Tag, at: usize, scopes: &Scopes) -> Option<&'s str> {
        match tag {
            Tag::Name(local) if !scopes.is_declared(local, at) => self
                .names()
                .rfind(|(name, _)| name == local)
                .map(|(_, component)| component),
            Tag::Member(object, name)
                if self.namespaces().any(|n| n == object) && !scopes.is_declared(object, at) =>
            {
                Some(name)
            }
            _ => None,
        }
    }

    fn imports(&self) -> impl DoubleEndedIterator<Item = &crate::parse::Import> {
        self.parsed
            .imports
            .iter()
            .filter(|i| i.module == self.catalog.module)
    }

    /// Local names of imported components.
    fn names(&self) -> impl DoubleEndedIterator<Item = (&str, &str)> {
        self.imports()
            .flat_map(|i| &i.names)
            .filter(|n| !n.is_type && self.catalog.component(&n.imported).is_some())
            .map(|n| (n.local.as_str(), n.imported.as_str()))
    }

    fn namespaces(&self) -> impl Iterator<Item = &str> {
        self.imports().filter_map(|i| i.namespace.as_deref())
    }

    fn property(
        &self,
        element: &Element,
        key: &str,
        spec: &Map<String, Json>,
        shared: bool,
    ) -> Property {
        let mut property = Property {
            spec: spec.clone(),
            name: key.into(),
            value: None,
            locked: None,
        };
        let mut attributes = named(element, key);
        if let Some((_, value)) = attributes.next() {
            property.value = self.literal(value);
            let valid = property
                .value
                .as_ref()
                .is_some_and(|v| property.accepts(v, self.catalog));
            if !valid {
                property.locked = Some(match value {
                    Some((range, _)) => range.of(self.source).into(),
                    None => "Expression".into(),
                });
            }
        }
        let duplicate = attributes.next().is_some();
        let spread = element
            .attributes
            .iter()
            .any(|a| matches!(a, Attribute::Spread(_)));
        // The widest reason wins.
        for (applies, reason) in [
            (shared, "Shared component"),
            (spread, "Spread props"),
            (element.repeated, "Shared expression"),
            (duplicate, "Duplicate attribute"),
        ] {
            if applies {
                property.locked = Some(reason.into());
                break;
            }
        }
        property
    }

    fn literal(&self, value: &Option<(Range, Initializer)>) -> Option<Value> {
        let Some((range, initializer)) = value else {
            return Some(Value::Boolean(true));
        };
        match initializer {
            Initializer::Quoted => {
                let inner = Range {
                    start: range.start + 1,
                    end: range.end - 1,
                };
                let raw = inner.of(self.source);
                // Entities are decoded at runtime, so the raw text is not the value.
                (!has_entity(raw)).then(|| Value::Text(raw.into()))
            }
            Initializer::Expression(_, Literal::Boolean(value)) => Some(Value::Boolean(*value)),
            Initializer::Expression(_, Literal::Number(value)) => Some(Value::Number(*value)),
            Initializer::Expression(_, Literal::Text(value)) => Some(Value::Text(value.clone())),
            Initializer::Expression(_, Literal::Other) | Initializer::Other => None,
        }
    }

    fn content(&self, element: &Element) -> Option<String> {
        match element.children.as_slice() {
            [Child::Text(range)] => {
                let text = range.of(self.source);
                (!text.contains(['&', '\n', '\r'])).then(|| text.into())
            }
            [Child::Expression(_, Literal::Text(text))] => Some(text.clone()),
            _ => None,
        }
    }

    /// Never move a child through an expression or a comment whose ownership is unclear.
    fn siblings(&self, parent: &Element) -> Vec<Range> {
        parent
            .children
            .iter()
            .filter(|child| match child {
                Child::Text(range) => !print::is_blank(range.of(self.source)),
                _ => true,
            })
            .map(|child| match child {
                Child::Element(range) => Some(*range),
                _ => None,
            })
            .collect::<Option<_>>()
            .unwrap_or_default()
    }

    pub fn preview(&self) -> String {
        // Type arguments belong to the tag name, so the attribute goes after them.
        let marks = self.model.layers.iter().zip(&self.elements);
        let marks = marks
            .map(|(layer, element)| {
                Change::insert(
                    self.parsed.elements[*element].name_end,
                    format!(" data-nox-node=\"{}\"", layer.id),
                )
            })
            .collect();
        let mut code = Edited::new(self.source, marks).source;
        code += "\nexport const __nox=";
        code += &print::model(&self.model);
        code += ";\n";
        code
    }

    pub fn check_syntax(&self) -> Result<(), EditError> {
        if self.parsed.broken {
            Err(EditError::Syntax)
        } else {
            Ok(())
        }
    }

    fn find(&self, id: &str) -> Result<(&Layer, &Element), EditError> {
        self.check_syntax()?;
        self.model
            .layers
            .iter()
            .zip(&self.elements)
            .find(|(layer, _)| layer.id == id)
            .map(|(layer, element)| (layer, &self.parsed.elements[*element]))
            .ok_or(EditError::UnknownNode)
    }

    pub fn perform(&self, action: &Action) -> Result<Edited, EditError> {
        match action {
            Action::Set { id, name, value } => self.set(id, name, value),
            Action::Insert { id, name } => self.insert(id, name),
            Action::Move { id, to } => self.reorder(id, to),
            Action::Undo | Action::Redo => Err(EditError::UnsupportedCommand),
        }
    }

    fn set(&self, id: &str, key: &str, value: &Value) -> Result<Edited, EditError> {
        let (layer, element) = self.find(id)?;
        let field = layer
            .fields
            .iter()
            .find(|f| f.name == key)
            .ok_or(EditError::UnknownProperty)?;
        if field.locked.is_some() {
            return Err(EditError::LockedProperty);
        }
        if !field.accepts(value, self.catalog) {
            return Err(EditError::InvalidValue);
        }
        if field.value.as_ref() == Some(value) {
            return Ok(Edited::new(self.source, Vec::new()));
        }
        let change = match (key, value, element.children.first()) {
            ("content", Value::Text(text), Some(Child::Text(range))) => Change {
                range: *range,
                text: print::content(text),
            },
            ("content", value, Some(Child::Expression(range, _))) => Change {
                range: *range,
                text: print::literal(value, self.quote(*range)),
            },
            _ => self.attribute(element, key, value)?,
        };
        Ok(Edited::new(self.source, vec![change]))
    }

    /// The quote character a string literal starts with.
    fn quote(&self, range: Range) -> char {
        if range.of(self.source).starts_with('\'') {
            '\''
        } else {
            '"'
        }
    }

    fn attribute(&self, element: &Element, key: &str, value: &Value) -> Result<Change, EditError> {
        let Some((attribute, initializer)) = named(element, key).next() else {
            let last = element.attributes.last();
            let end = last.map_or(element.name_end, |a| a.range().end);
            let text = format!(" {key}={}", print::attribute(value, '"'));
            return Ok(Change::insert(end, text));
        };
        Ok(match initializer {
            None => Change::insert(attribute.end, format!("={}", print::attribute(value, '"'))),
            Some((range, Initializer::Quoted)) => Change {
                range: *range,
                text: print::attribute(value, self.quote(*range)),
            },
            Some((_, Initializer::Expression(range, Literal::Text(_)))) => Change {
                range: *range,
                text: print::literal(value, self.quote(*range)),
            },
            // Drop the braces around a number that becomes a token, unless they also hold a comment.
            Some((outer, Initializer::Expression(range, _)))
                if matches!(value, Value::Text(_)) && self.fills_braces(*outer, *range) =>
            {
                Change {
                    range: *outer,
                    text: print::attribute(value, '"'),
                }
            }
            Some((_, Initializer::Expression(range, _))) => Change {
                range: *range,
                text: print::literal(value, '"'),
            },
            // Elements are never literals, so the property was locked.
            Some((_, Initializer::Other)) => return Err(EditError::LockedProperty),
        })
    }

    fn fills_braces(&self, outer: Range, inner: Range) -> bool {
        [
            (outer.start + 1, inner.start),
            (inner.end, outer.end.saturating_sub(1)),
        ]
        .into_iter()
        .all(|(start, end)| print::is_blank(Range { start, end }.of(self.source)))
    }

    fn insert(&self, id: &str, name: &str) -> Result<Edited, EditError> {
        let (layer, element) = self.find(id)?;
        let closing = match element.closing {
            Some(closing) if layer.container => closing,
            _ => return Err(EditError::NotContainer),
        };
        // Snippets are selected by name, never supplied as code by the client.
        let preset = self
            .catalog
            .available(&layer.name, name)
            .ok_or(EditError::UnavailableComponent)?;
        let scopes = Scopes::new(&self.parsed);
        let visible = |local: &str| !scopes.is_declared(local, element.range.start);
        let existing = self
            .names()
            .find(|(local, component)| *component == name && visible(local))
            .map(|(local, _)| local.to_string())
            .or_else(|| {
                self.namespaces()
                    .find(|local| visible(local))
                    .map(|local| format!("{local}.{name}"))
            });
        let snippet = preset
            .template
            .replace("{tag}", existing.as_deref().unwrap_or(name));
        let addition = insert_before_closing(self.source, closing, &snippet);
        if existing.is_some() {
            return Ok(Edited::new(self.source, vec![addition]));
        }
        if self.parsed.names.contains(name) {
            return Err(EditError::NameConflict(name.into()));
        }
        let import = self
            .imports()
            .find_map(|import| extend_import(self.source, import, name))
            .ok_or(EditError::MissingImport)?;
        Ok(Edited::new(self.source, vec![import, addition]))
    }

    fn reorder(&self, id: &str, to: &str) -> Result<Edited, EditError> {
        let (_, element) = self.find(id)?;
        let (_, destination) = self.find(to)?;
        let containers = self
            .model
            .layers
            .iter()
            .zip(&self.elements)
            .filter(|(layer, _)| layer.container);
        for (_, parent) in containers {
            let group = self.siblings(&self.parsed.elements[*parent]);
            let position = |e: &Element| group.iter().position(|range| *range == e.range);
            if let (Some(from), Some(to)) = (position(element), position(destination)) {
                return Ok(Edited::reorder(self.source, &group, from, to));
            }
        }
        Err(EditError::NotSiblings)
    }

    fn start(&self, layer: usize) -> usize {
        self.parsed.elements[self.elements[layer]].range.start
    }

    /// Follows every node to the node that starts at its new position in `after`.
    pub fn remap(&self, edited: &Edited, after: &Document) -> Vec<NodeRemap> {
        let by_start: HashMap<usize, &Layer> = after
            .model
            .layers
            .iter()
            .enumerate()
            .map(|(index, layer)| (after.start(index), layer))
            .collect();
        let layers = self.model.layers.iter().enumerate();
        layers
            .map(|(index, layer)| NodeRemap {
                from: layer.id.clone(),
                to: by_start
                    .get(&edited.locate(self.start(index)))
                    .filter(|target| target.name == layer.name)
                    .map(|target| target.id.clone()),
            })
            .collect()
    }
}

fn named<'e>(
    element: &'e Element,
    key: &str,
) -> impl Iterator<Item = (Range, &'e Option<(Range, Initializer)>)> {
    element.attributes.iter().filter_map(move |a| match a {
        Attribute::Named { name, range, value } if name == key => Some((*range, value)),
        _ => None,
    })
}

/// Whether the text has a character reference such as `&amp;` or `&#38;`.
fn has_entity(text: &str) -> bool {
    text.split('&').skip(1).any(|rest| {
        let Some((name, _)) = rest.split_once(';') else {
            return false;
        };
        let all = |digits: &str, test: fn(&char) -> bool| {
            !digits.is_empty() && digits.chars().all(|c| test(&c))
        };
        match name.strip_prefix('#') {
            Some(code) => {
                all(code, char::is_ascii_digit)
                    || code
                        .strip_prefix(['x', 'X'])
                        .is_some_and(|hex| all(hex, char::is_ascii_hexdigit))
            }
            None => {
                name.starts_with(|c: char| c.is_ascii_alphabetic())
                    && all(name, char::is_ascii_alphanumeric)
            }
        }
    })
}

/// Line numbers with the terminators JavaScript recognizes.
struct Lines(Vec<usize>);

impl Lines {
    fn new(source: &str) -> Self {
        let ends = source.char_indices().filter_map(|(at, c)| {
            let end = at + c.len_utf8();
            match c {
                '\r' if source[end..].starts_with('\n') => None,
                '\n' | '\r' | '\u{2028}' | '\u{2029}' => Some(end),
                _ => None,
            }
        });
        Self(ends.collect())
    }

    fn at(&self, position: usize) -> usize {
        self.0.partition_point(|end| *end <= position) + 1
    }
}

/// IDs of the original source and what they are called after the commands so far.
pub struct Tracker {
    nodes: Vec<NodeRemap>,
}

impl Tracker {
    pub fn new(model: &Model) -> Self {
        let nodes = model.layers.iter().map(|layer| NodeRemap {
            from: layer.id.clone(),
            to: Some(layer.id.clone()),
        });
        Self {
            nodes: nodes.collect(),
        }
    }

    fn current(&self, id: &str) -> Result<String, EditError> {
        let node = self.nodes.iter().find(|n| n.from == id);
        let node = node.ok_or(EditError::UnknownNode)?;
        node.to.clone().ok_or(EditError::StaleNode)
    }

    /// The same action with the IDs of the current source.
    pub fn translate(&self, action: &Action) -> Result<Action, EditError> {
        let mut action = action.clone();
        match &mut action {
            Action::Set { id, .. } | Action::Insert { id, .. } => *id = self.current(id)?,
            Action::Move { id, to } => {
                *id = self.current(id)?;
                *to = self.current(to)?;
            }
            Action::Undo | Action::Redo => {}
        }
        Ok(action)
    }

    pub fn follow(&mut self, step: Vec<NodeRemap>) {
        let step: HashMap<String, Option<String>> =
            step.into_iter().map(|n| (n.from, n.to)).collect();
        for node in &mut self.nodes {
            node.to = node
                .to
                .as_ref()
                .and_then(|to| step.get(to).cloned().flatten());
        }
        debug_assert!({
            let mut seen = HashSet::new();
            self.nodes
                .iter()
                .flat_map(|n| &n.to)
                .all(|to| seen.insert(to))
        });
    }

    pub fn finish(self) -> Vec<NodeRemap> {
        self.nodes
    }
}
