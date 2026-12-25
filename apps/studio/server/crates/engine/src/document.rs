use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value as Json};
use sha2::{Digest, Sha256};

use crate::catalog::Catalog;
use crate::catalog::Preset;
use crate::edit::{
    Change, Edited, Placement, copy, extend_import, indent_of, newline, reindent, removal, surround,
};
use crate::error::EditError;
use crate::model::{Action, Layer, Model, NodeRemap, Property, Value};
use crate::parse::{Attribute, Child, Element, Initializer, Literal, Parsed, Range, Tag, parse};
use crate::print;
use crate::scope::Scopes;
use crate::snippet::Snippet;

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
    /// Whether each layer is rendered in one place only, so an edit changes a single element.
    fixed: Vec<bool>,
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
            fixed: Vec::new(),
        };
        (document.model.layers, document.elements, document.fixed) = document.layers();
        document
    }

    fn layers(&self) -> (Vec<Layer>, Vec<usize>, Vec<bool>) {
        let scopes = Scopes::new(&self.parsed);
        let lines = Lines::new(self.source);
        let units = Units::new(self.source);
        let places: HashMap<usize, usize> = (self.parsed.elements.iter())
            .flat_map(|parent| parent.elements().enumerate())
            .map(|(index, range)| (range.start, index))
            .collect();
        let mut layers: Vec<Layer> = Vec::new();
        let mut elements = Vec::new();
        let mut fixed_layers = Vec::new();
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
                && component.text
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
                start: units.at(start),
                end: units.at(element.range.end),
                depth: parents.len(),
                index: places.get(&start).copied().filter(|_| fixed),
                opening: element.opening.of(self.source).into(),
                fields,
                reorder_group: None,
            });
            elements.push(index);
            fixed_layers.push(fixed);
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
        (layers, elements, fixed_layers)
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
            property.value = literal(self.source, value);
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

    fn content(&self, element: &Element) -> Option<String> {
        match element.children.as_slice() {
            [Child::Text(range)] => {
                let text = range.of(self.source);
                (!text.contains(['&', '\n', '\r']) && !print::is_blank(text)).then(|| text.into())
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
            Action::Unset { id, name } => self.unset(id, name),
            Action::Insert { id, name, index } => self.insert(id, name, *index),
            Action::Move { id, to } => self.reorder(id, to),
            Action::Reparent { id, parent, index } => self.reparent(id, parent, *index),
            Action::Wrap { id, name, to } => self.wrap(id, name, to.as_ref().unwrap_or(id)),
            Action::Unwrap { id } => self.unwrap(id),
            Action::Retag { id, name } => self.retag(id, name),
            Action::Paste { id, source, index } => self.paste(id, source, *index),
            Action::Duplicate { id } => {
                let (_, element) = self.child(id)?;
                Ok(self.edited(copy(self.source, element.range)))
            }
            Action::Remove { id } => {
                let (_, element) = self.child(id)?;
                Ok(self.edited(removal(self.source, element.range)))
            }
            Action::Batch { .. } | Action::Undo | Action::Redo => {
                Err(EditError::UnsupportedCommand)
            }
        }
    }

    fn edited(&self, change: Change) -> Edited {
        Edited::new(self.source, vec![change])
    }

    fn is_fixed(&self, id: &str) -> bool {
        self.model
            .layers
            .iter()
            .zip(&self.fixed)
            .any(|(layer, fixed)| layer.id == id && *fixed)
    }

    /// An element that can leave its place without changing the code around it.
    fn child(&self, id: &str) -> Result<(&Layer, &Element), EditError> {
        let (layer, element) = self.find(id)?;
        if !self.is_fixed(id) {
            Err(EditError::SharedNode)
        } else if layer.index.is_none() {
            Err(EditError::NotChild)
        } else {
            Ok((layer, element))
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

    fn unset(&self, id: &str, key: &str) -> Result<Edited, EditError> {
        let (layer, element) = self.find(id)?;
        let field = layer
            .fields
            .iter()
            .find(|f| f.name == key)
            .ok_or(EditError::UnknownProperty)?;
        if field.locked.is_some() {
            return Err(EditError::LockedProperty);
        }
        if field.has("required") || key == "content" {
            return Err(EditError::RequiredProperty);
        }
        let Some((range, _)) = named(element, key).next() else {
            return Ok(Edited::new(self.source, Vec::new()));
        };
        let ends = element.attributes.iter().map(|a| a.range().end);
        let previous = ends
            .take_while(|end| *end <= range.start)
            .last()
            .unwrap_or(element.name_end);
        let gap = Range {
            start: previous,
            end: range.start,
        };
        // A comment in front of the property stays where it is.
        Ok(self.edited(if print::is_blank(gap.of(self.source)) {
            Change {
                range: Range {
                    start: previous,
                    end: range.end,
                },
                text: String::new(),
            }
        } else {
            removal(self.source, range)
        }))
    }

    fn placement(&self, parent: &Element, index: Option<usize>) -> Result<Placement, EditError> {
        let closing = parent.closing.ok_or(EditError::NotContainer)?;
        let elements: Vec<Range> = parent.elements().collect();
        let next = match index {
            Some(index) if index > elements.len() => return Err(EditError::InvalidIndex),
            Some(index) => elements.get(index).copied(),
            None => None,
        };
        let is_empty = parent.children.is_empty();
        Ok(Placement::new(
            self.source,
            parent.range,
            closing,
            &elements,
            is_empty,
            next,
        ))
    }

    /// The name a component has at `at`, and the import it may need.
    fn reference(&self, name: &str, at: usize) -> Result<(String, Option<Change>), EditError> {
        let scopes = Scopes::new(&self.parsed);
        let visible = |local: &str| !scopes.is_declared(local, at);
        let existing = self
            .names()
            .find(|(local, component)| *component == name && visible(local))
            .map(|(local, _)| local.to_string())
            .or_else(|| {
                self.namespaces()
                    .find(|local| visible(local))
                    .map(|local| format!("{local}.{name}"))
            });
        if let Some(tag) = existing {
            return Ok((tag, None));
        }
        if self.parsed.names.contains(name) {
            return Err(EditError::NameConflict(name.into()));
        }
        let import = self
            .imports()
            .find_map(|import| extend_import(self.source, import, name))
            .ok_or(EditError::MissingImport)?;
        Ok((name.into(), Some(import)))
    }

    /// The code of a preset, the tag in it and the import it may need.
    fn snippet(
        &self,
        preset: &Preset,
        at: usize,
    ) -> Result<(String, String, Option<Change>), EditError> {
        let (tag, import) = self.reference(preset.component(), at)?;
        Ok((preset.template.replace("{tag}", &tag), tag, import))
    }

    /// Copied elements with the names they have at `at`, and the imports they need.
    fn printed(
        &self,
        snippet: &Snippet,
        at: usize,
        indent: &str,
    ) -> Result<(String, Vec<Change>), EditError> {
        let mut imports = Vec::new();
        let mut tags = HashMap::new();
        for name in snippet.names() {
            let (tag, import) = self.reference(name, at)?;
            imports.extend(import);
            tags.insert(name, tag);
        }
        let code = snippet.print(&tags, indent, newline(self.source));
        Ok((code, imports))
    }

    fn insert(&self, id: &str, name: &str, index: Option<usize>) -> Result<Edited, EditError> {
        let (layer, element) = self.find(id)?;
        if !layer.container {
            return Err(EditError::NotContainer);
        }
        // Snippets are selected by name, never supplied as code by the client.
        let preset = self
            .catalog
            .preset(name)
            .filter(|preset| preset.fits(&layer.name))
            .ok_or(EditError::UnavailableComponent)?;
        let target = self.placement(element, index)?;
        let at = element.range.start;
        let (mut code, tag, import) = self.snippet(preset, at)?;
        let mut changes: Vec<Change> = import.into_iter().collect();
        if let Some(starter) = &preset.starter {
            let starter = Snippet::read(starter, self.catalog)?;
            let outer = &target.indent;
            let (inner, imports) = self.printed(&starter, at, &format!("{outer}  "))?;
            changes.extend(imports);
            let close = format!("</{tag}>");
            let open = code.strip_suffix(&close).unwrap_or(&code);
            let newline = newline(self.source);
            code = format!("{open}{newline}{outer}  {inner}{newline}{outer}{close}");
        }
        changes.push(target.insert(&code));
        Ok(Edited::new(self.source, changes))
    }

    /// The JSX element directly around another one.
    fn parent(&self, element: &Element) -> Option<&Element> {
        self.parsed
            .elements
            .iter()
            .find(|parent| parent.elements().any(|range| range == element.range))
    }

    fn reparent(&self, id: &str, to: &str, index: Option<usize>) -> Result<Edited, EditError> {
        let (layer, element) = self.child(id)?;
        let (parent, container) = self.find(to)?;
        if !parent.container {
            return Err(EditError::NotContainer);
        }
        if element.range.contains(container.range.start) {
            return Err(EditError::OwnDescendant);
        }
        let target = self.placement(container, index)?;
        let siblings: Vec<Range> = container.elements().collect();
        if let Some(from) = siblings.iter().position(|range| *range == element.range) {
            let slot = index.unwrap_or(siblings.len());
            if slot == from || slot == from + 1 {
                return Ok(Edited::new(self.source, Vec::new()));
            }
        } else if !self.catalog.accepts(&parent.name, &layer.name) {
            return Err(EditError::UnavailableComponent);
        }
        let scopes = Scopes::new(&self.parsed);
        if !scopes.is_same_scope(element.range.start, container.range.start) {
            return Err(EditError::DifferentScope);
        }
        Ok(Edited::relocate(
            self.source,
            element.range,
            &target,
            &self.parsed.verbatim,
        ))
    }

    fn layer_at(&self, range: Range) -> Option<&Layer> {
        let mut layers = self.model.layers.iter().zip(&self.elements);
        layers
            .find(|(_, index)| self.parsed.elements[**index].range == range)
            .map(|(layer, _)| layer)
    }

    /// The component directly around an element.
    fn around(&self, element: &Element) -> Option<&str> {
        let parent = self.parent(element)?;
        self.layer_at(parent.range).map(|layer| layer.name.as_str())
    }

    /// Whether every component among these elements can be directly inside `parent`.
    fn all_fit(&self, parent: &str, mut elements: impl Iterator<Item = Range>) -> bool {
        elements.all(|range| {
            self.layer_at(range)
                .is_none_or(|layer| self.catalog.accepts(parent, &layer.name))
        })
    }

    /// The children that are not blank text, and where they are.
    fn visible<'e>(&self, element: &'e Element) -> Vec<(&'e Child, Range)> {
        let children = element.children.iter().zip(element.places.iter().copied());
        children
            .filter(|(child, range)| {
                !matches!(child, Child::Text(_)) || !print::is_blank(range.of(self.source))
            })
            .collect()
    }

    fn wrap(&self, id: &str, name: &str, to: &str) -> Result<Edited, EditError> {
        let (_, element) = self.find(id)?;
        let (_, last) = self.find(to)?;
        if !self.is_fixed(id) {
            return Err(EditError::SharedNode);
        }
        let mut run = vec![element.range];
        if element.range != last.range {
            let parent = self.parent(element).ok_or(EditError::NotSiblings)?;
            let children = self.visible(parent);
            let place = |e: &Element| children.iter().position(|(_, range)| *range == e.range);
            let (Some(from), Some(to)) = (place(element), place(last)) else {
                return Err(EditError::NotSiblings);
            };
            let between = &children[from.min(to)..=from.max(to)];
            // Never take code along whose ownership is unclear.
            if !between.iter().all(|(c, _)| matches!(c, Child::Element(_))) {
                return Err(EditError::NotSiblings);
            }
            run = between.iter().map(|(_, range)| *range).collect();
        }
        let around = self.around(element);
        let is_container = |name| self.catalog.component(name).is_some_and(|c| c.container);
        let preset = self
            .catalog
            .preset(name)
            .filter(|preset| {
                is_container(preset.component())
                    && self.all_fit(preset.component(), run.iter().copied())
                    && around.is_none_or(|parent| preset.fits(parent))
            })
            .ok_or(EditError::UnavailableComponent)?;
        let (snippet, tag, import) = self.snippet(preset, element.range.start)?;
        let close = format!("</{tag}>");
        // Presets with content of their own have no place for the element.
        let open = snippet
            .strip_suffix(&close)
            .filter(|open| open.ends_with('>'))
            .ok_or(EditError::UnavailableComponent)?;
        let range = Range {
            start: element.range.start.min(last.range.start),
            end: element.range.end.max(last.range.end),
        };
        let mut changes = surround(self.source, range, open, &close, &self.parsed.verbatim);
        changes.extend(import);
        Ok(Edited::new(self.source, changes))
    }

    fn unwrap(&self, id: &str) -> Result<Edited, EditError> {
        let (layer, element) = self.find(id)?;
        if !self.is_fixed(id) {
            return Err(EditError::SharedNode);
        }
        if !layer.container {
            return Err(EditError::NotContainer);
        }
        let content = self.visible(element);
        // Where code expects one value, one element has to remain.
        if layer.index.is_none() && !matches!(content[..], [(Child::Element(_), _)]) {
            return Err(EditError::NotChild);
        }
        if let Some(around) = self.around(element)
            && !self.all_fit(around, element.elements())
        {
            return Err(EditError::UnavailableComponent);
        }
        let outer = element.range;
        let (Some((_, first)), Some((_, last))) = (content.first(), content.last()) else {
            return Ok(self.edited(removal(self.source, outer)));
        };
        // White space next to the tags goes away with them.
        let text = Range {
            start: first.start,
            end: last.end,
        }
        .of(self.source);
        let inner = Range {
            start: last.end - text.trim_start_matches(print::is_space).len(),
            end: first.start + text.trim_end_matches(print::is_space).len(),
        };
        let cut = |start, end| Change {
            range: Range { start, end },
            text: String::new(),
        };
        let mut changes = vec![cut(outer.start, inner.start)];
        changes.extend(reindent(
            self.source,
            inner,
            indent_of(self.source, outer.start),
            &self.parsed.verbatim,
        ));
        changes.push(cut(inner.end, outer.end));
        Ok(Edited::new(self.source, changes))
    }

    fn retag(&self, id: &str, name: &str) -> Result<Edited, EditError> {
        let (layer, element) = self.find(id)?;
        if !self.is_fixed(id) {
            return Err(EditError::SharedNode);
        }
        if !layer.container {
            return Err(EditError::NotContainer);
        }
        let next = self
            .catalog
            .component(name)
            .filter(|component| component.container)
            .ok_or(EditError::UnavailableComponent)?;
        if next.name == layer.name {
            return Ok(Edited::new(self.source, Vec::new()));
        }
        let holds_text = |(child, _): &(&Child, Range)| matches!(child, Child::Text(_));
        let is_required = |spec: &Map<String, Json>| spec.get("required") == Some(&true.into());
        let fits = self
            .around(element)
            .is_none_or(|parent| self.catalog.accepts(parent, name))
            && self.all_fit(name, element.elements())
            && (next.text || !self.visible(element).iter().any(holds_text))
            && next
                .fields
                .iter()
                .all(|f| !is_required(&f.spec) || named(element, &f.name).next().is_some());
        if !fits {
            return Err(EditError::UnavailableComponent);
        }
        let (tag, import) = self.reference(name, element.range.start)?;
        let keeps = |property: &Property| {
            let Some(field) = next.fields.iter().find(|f| f.name == property.name) else {
                return false;
            };
            let target = Property {
                spec: field.spec.clone(),
                name: field.name.clone(),
                value: None,
                locked: None,
            };
            // Rules for other widths name properties of the old component.
            target.kind() != "breakpoints"
                && match (&property.locked, &property.value) {
                    (Some(_), _) => target.kind() == property.kind(),
                    (None, Some(value)) => target.accepts(value, self.catalog),
                    (None, None) => false,
                }
        };
        let mut changes = Vec::from_iter(import);
        let mut previous = element.name_end;
        for attribute in &element.attributes {
            let range = attribute.range();
            let start = std::mem::replace(&mut previous, range.end);
            let Attribute::Named { name, .. } = attribute else {
                continue;
            };
            let mut fields = layer.fields.iter().filter(|f| f.name != "content");
            if fields.find(|f| f.name == *name).is_none_or(keeps) {
                continue;
            }
            let gap = Range {
                start,
                end: range.start,
            };
            let commented = !print::is_blank(gap.of(self.source));
            changes.push(Change {
                range: Range {
                    start: if commented { range.start } else { start },
                    end: range.end,
                },
                text: String::new(),
            });
        }
        let names = [Some(element.name), element.closing_name];
        changes.extend(names.into_iter().flatten().map(|range| Change {
            range,
            text: tag.clone(),
        }));
        let mut edited = Edited::new(self.source, changes);
        edited.renamed = Some(element.range.start);
        Ok(edited)
    }

    fn paste(&self, id: &str, text: &str, index: Option<usize>) -> Result<Edited, EditError> {
        let (layer, element) = self.find(id)?;
        if !layer.container {
            return Err(EditError::NotContainer);
        }
        let snippet = Snippet::read(text, self.catalog)?;
        let accepts = |name: &String| self.catalog.accepts(&layer.name, name);
        if !snippet.roots.iter().all(accepts) {
            return Err(EditError::UnavailableComponent);
        }
        let target = self.placement(element, index)?;
        let (code, mut changes) = self.printed(&snippet, element.range.start, &target.indent)?;
        changes.push(target.insert(&code));
        Ok(Edited::new(self.source, changes))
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
                to: edited
                    .locate(self.start(index))
                    .and_then(|at| by_start.get(&at))
                    .filter(|target| {
                        target.name == layer.name || edited.renamed == Some(self.start(index))
                    })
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

/// The value of an attribute that never changes.
pub fn literal(source: &str, value: &Option<(Range, Initializer)>) -> Option<Value> {
    let Some((range, initializer)) = value else {
        return Some(Value::Boolean(true));
    };
    match initializer {
        Initializer::Quoted => {
            let inner = Range {
                start: range.start + 1,
                end: range.end - 1,
            };
            let raw = inner.of(source);
            // Entities are decoded at runtime, so the raw text is not the value.
            (!has_entity(raw)).then(|| Value::Text(raw.into()))
        }
        Initializer::Expression(_, Literal::Boolean(value)) => Some(Value::Boolean(*value)),
        Initializer::Expression(_, Literal::Number(value)) => Some(Value::Number(*value)),
        Initializer::Expression(_, Literal::Text(value)) => Some(Value::Text(value.clone())),
        Initializer::Expression(_, Literal::Other) | Initializer::Other => None,
    }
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

/// UTF-16 offsets, which JavaScript uses for strings.
struct Units(Vec<(usize, usize)>);

impl Units {
    fn new(source: &str) -> Self {
        let mut saved = 0;
        let wide = source.char_indices().filter(|(_, c)| !c.is_ascii());
        Self(
            wide.map(|(at, c)| {
                saved += c.len_utf8() - c.len_utf16();
                (at + c.len_utf8(), saved)
            })
            .collect(),
        )
    }

    fn at(&self, position: usize) -> usize {
        let passed = self.0.partition_point(|(end, _)| *end <= position);
        position - passed.checked_sub(1).map_or(0, |last| self.0[last].1)
    }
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
            Action::Wrap { id, to, .. } => {
                *id = self.current(id)?;
                if let Some(to) = to {
                    *to = self.current(to)?;
                }
            }
            Action::Set { id, .. }
            | Action::Unset { id, .. }
            | Action::Insert { id, .. }
            | Action::Unwrap { id }
            | Action::Retag { id, .. }
            | Action::Paste { id, .. }
            | Action::Duplicate { id }
            | Action::Remove { id } => *id = self.current(id)?,
            Action::Move { id, to } | Action::Reparent { id, parent: to, .. } => {
                *id = self.current(id)?;
                *to = self.current(to)?;
            }
            Action::Batch { .. } | Action::Undo | Action::Redo => {}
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
