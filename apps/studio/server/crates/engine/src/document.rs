use std::borrow::Cow;
use std::collections::{HashMap, HashSet};

use sha2::{Digest, Sha256};

use crate::attribute::{self, named};
use crate::catalog::{Catalog, Component, Field, Kind, Preset, Spec};
use crate::content::Content;
use crate::edit::{
    Change, Edited, Placement, copy, extend_import, indent_of, newline, reindent, removal, surround,
};
use crate::error::EditError;
use crate::ids::{Use, duplicate_ids, ids_in, rename_ids};
use crate::literal::{Structure, check, first_part, is_structured, scalar};
use crate::model::{
    Action, Definition, Layer, LayerScope, ListChange, Model, NodeRemap, Placement as Reason,
    Property, Step, Value,
};
use crate::parse::{
    Around, Attribute, Child, Element, Initializer, Parsed, Place, Props, Range, Tag, is_reserved,
    parse,
};
use crate::print;
use crate::scope::Scopes;
use crate::snippet::Snippet;
use crate::text::{attribute_of, excerpt};

pub fn revision(source: &str) -> String {
    Sha256::digest(source.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// What an element is an instance of.
#[derive(Clone)]
enum Origin {
    /// With an index into the components of the catalog.
    Catalog(usize),
    /// A component of the file, with an index into its declarations.
    Local(usize),
    External {
        name: String,
        module: String,
    },
    Fragment,
}

/// The names that the file imports.
struct Imported<'d> {
    module: &'d str,
    name: &'d str,
}

static TEXT: Spec = Spec::new(Kind::Text);
static BOOLEAN: Spec = Spec::new(Kind::Boolean);
static NUMBER: Spec = Spec::new(Kind::Number).signed();

/// The properties that tell one layer from another, the most telling first.
const TELLING: [&str; 6] = ["title", "label", "aria-label", "alt", "placeholder", "name"];

/// Methods that call what they get for every item.
const REPEATS: [&str; 5] = ["map", "flatMap", "forEach", "from", "reduce"];

/// Every property an element can have, in the order of the catalog.
type Specs<'d> = Vec<(&'d str, &'d Spec)>;

fn spec_of<'d>(specs: &Specs<'d>, name: &str) -> Option<&'d Spec> {
    specs
        .iter()
        .find(|(n, _)| *n == name)
        .map(|(_, spec)| *spec)
}

/// An inspected source file.
pub struct Document<'a> {
    source: Cow<'a, str>,
    catalog: &'a Catalog,
    parsed: Parsed,
    lines: Lines,
    pub model: Model,
    /// The element of each layer, as an index into `parsed.elements`.
    elements: Vec<usize>,
    /// Whether each layer is rendered in one place only, so an edit changes a single element.
    fixed: Vec<bool>,
    /// What each element is, if it is a layer.
    origins: Vec<Option<Origin>>,
    /// The layer of each element.
    layers: Vec<Option<usize>>,
    /// The element directly around each element, and the place among its children.
    parents: Vec<Option<(usize, usize)>>,
    ids: Vec<Use>,
}

/// A property that a command can change.
struct Target<'d> {
    element: &'d Element,
    spec: &'d Spec,
    specs: Specs<'d>,
    field: Option<&'d Property>,
    attribute: Option<&'d Attribute>,
    /// The array or object that is edited part by part.
    structure: Option<Structure<'d>>,
    /// The text between the tags.
    is_content: bool,
}

impl<'a> Document<'a> {
    pub fn new(source: impl Into<Cow<'a, str>>, file: &str, catalog: &'a Catalog) -> Self {
        let source = source.into();
        let parsed = parse(&source);
        let mut parents = vec![None; parsed.elements.len()];
        for (parent, element) in parsed.elements.iter().enumerate() {
            for (index, child) in element.elements().enumerate() {
                if let Some(child) = parsed.element_at(child.start) {
                    parents[child] = Some((parent, index));
                }
            }
        }
        let mut document = Self {
            catalog,
            lines: Lines::new(&source),
            model: Model {
                revision: revision(&source),
                file: file.into(),
                ..Model::default()
            },
            elements: Vec::new(),
            fixed: Vec::new(),
            origins: Vec::new(),
            layers: vec![None; parsed.elements.len()],
            parents,
            ids: ids_in(&source, &parsed.elements),
            source,
            parsed,
        };
        document.read();
        document
    }

    pub fn source(&self) -> &str {
        &self.source
    }

    /// Finds the layers.
    fn read(&mut self) {
        let scopes = Scopes::new(&self.parsed);
        let units = Units::new(&self.source);
        let imported = self.imported();
        let origins: Vec<Option<Origin>> = (self.parsed.elements.iter())
            .map(|element| self.origin(element, &scopes, &imported))
            .collect();
        let (mut known, mut others) = (0, 0);
        let mut layers = Vec::new();
        let mut elements = Vec::new();
        let mut fixed = Vec::new();
        let mut by_element = vec![None; origins.len()];
        // The ends of the enclosing layers.
        let mut around: Vec<usize> = Vec::new();
        for (index, element) in self.parsed.elements.iter().enumerate() {
            while around.last().is_some_and(|end| *end <= element.range.start) {
                around.pop();
            }
            let Some(origin) = &origins[index] else {
                continue;
            };
            let (letter, count) = match origin {
                Origin::Catalog(_) => ("n", &mut known),
                _ => ("x", &mut others),
            };
            let id = format!("{letter}{count}");
            *count += 1;
            let (layer, is_fixed) =
                self.layer(id, index, origin, &origins, around.len(), &scopes, &units);
            by_element[index] = Some(layers.len());
            layers.push(layer);
            elements.push(index);
            fixed.push(is_fixed);
            around.push(element.range.end);
        }
        // Only expose direct siblings the source rewriter can move safely.
        for layer in 0..layers.len() {
            if !layers[layer].container {
                continue;
            }
            let group: Vec<usize> = self
                .siblings(&self.parsed.elements[elements[layer]])
                .iter()
                .filter_map(|range| by_element[self.parsed.element_at(range.start)?])
                .collect();
            if group.len() > 1 {
                let id = layers[layer].id.clone();
                for item in group {
                    layers[item].reorder_group = Some(id.clone());
                }
            }
        }
        let closest = |at: usize| {
            let holds = |element: &&usize| self.parsed.elements[**element].range.contains(at);
            let element = elements.iter().rfind(holds)?;
            Some(layers[by_element[*element]?].id.clone())
        };
        self.model.problems = duplicate_ids(&self.ids, &self.lines, closest);
        self.model.layers = layers;
        self.elements = elements;
        self.fixed = fixed;
        self.layers = by_element;
        self.origins = origins;
    }

    fn imported(&self) -> HashMap<&str, Imported<'_>> {
        let mut found = HashMap::new();
        for (local, module) in &self.parsed.defaults {
            let name = "default";
            found.insert(local.as_str(), Imported { module, name });
        }
        for import in &self.parsed.imports {
            let module = import.module.as_str();
            if let Some(local) = &import.namespace {
                found.insert(local.as_str(), Imported { module, name: "*" });
            }
            for it in import.names.iter().filter(|n| !n.is_type) {
                let name = it.imported.as_str();
                found.insert(it.local.as_str(), Imported { module, name });
            }
        }
        found
    }

    /// What a tag of the catalog, the file or another module stands for.
    fn origin(
        &self,
        element: &Element,
        scopes: &Scopes,
        imported: &HashMap<&str, Imported>,
    ) -> Option<Origin> {
        if element.fragment {
            return Some(Origin::Fragment);
        }
        let (object, member) = match &element.tag {
            Tag::Name(name) => (name.as_str(), None),
            Tag::Member(object, name) => (object.as_str(), Some(name.as_str())),
            Tag::Other => return None,
        };
        if let Some(declaration) = scopes.resolve(object, element.range.start + 1) {
            return member.is_none().then_some(Origin::Local(declaration));
        }
        let Imported { module, name } = *imported.get(object)?;
        let is_namespace = name == "*" || (module == "react" && name == "default");
        if member.is_some() && !is_namespace {
            return None;
        }
        let name = member.unwrap_or(name);
        if module == "react" && name == "Fragment" {
            return Some(Origin::Fragment);
        }
        if module == self.catalog.module
            && let Some(index) = self.catalog.index_of(name)
        {
            return Some(Origin::Catalog(index));
        }
        Some(Origin::External {
            name: member.map_or_else(|| object.into(), |name| format!("{object}.{name}")),
            module: module.into(),
        })
    }

    fn component(&self, origin: &Origin) -> Option<&'a Component> {
        match origin {
            Origin::Catalog(index) => self.catalog.components.get(*index),
            _ => None,
        }
    }

    fn specs<'d>(&'d self, element: &'d Element, origin: &Origin) -> Specs<'d> {
        let mut specs: Specs = match origin {
            Origin::Fragment => return Vec::new(),
            Origin::Catalog(_) => {
                let fields = self.component(origin).map(|c| c.fields.as_slice());
                let fields = fields.unwrap_or_default().iter();
                return fields.map(|f| (f.name.as_str(), &f.spec)).collect();
            }
            Origin::External { .. } => Vec::new(),
            Origin::Local(index) => {
                let members = match &self.parsed.declarations[*index].props {
                    Some(Props::Members(members)) => Some(members),
                    Some(Props::Named(name)) => {
                        self.parsed.types.get(name).and_then(Option::as_ref)
                    }
                    None => None,
                };
                let members = members.into_iter().flatten();
                members.map(|(name, spec)| (name.as_str(), spec)).collect()
            }
        };
        for attribute in &element.attributes {
            let Attribute::Named { name, value, .. } = attribute else {
                continue;
            };
            let is_event = (name.strip_prefix("on"))
                .is_some_and(|rest| rest.starts_with(|c: char| c.is_ascii_uppercase()));
            if is_event || is_reserved(name) || spec_of(&specs, name).is_some() {
                continue;
            }
            // The kind the attribute seems to have.
            let value = match value {
                None => Some(Value::Boolean(true)),
                Some((_, Initializer::Expression(_, literal))) => scalar(literal),
                Some(_) => None,
            };
            let spec = match value {
                Some(Value::Boolean(_)) => &BOOLEAN,
                Some(Value::Number(_)) => &NUMBER,
                _ => &TEXT,
            };
            specs.push((name, spec));
        }
        specs
    }

    #[allow(clippy::too_many_arguments)]
    fn layer(
        &self,
        id: String,
        index: usize,
        origin: &Origin,
        origins: &[Option<Origin>],
        depth: usize,
        scopes: &Scopes,
        units: &Units,
    ) -> (Layer, bool) {
        let element = &self.parsed.elements[index];
        let start = element.range.start;
        let component = self.component(origin);
        let is_fragment = matches!(origin, Origin::Fragment);
        let spread = element.has_spread();
        let shared = scopes.shared_at(start);
        let fixed = !element.repeated && shared.is_none();
        let scope = match shared {
            Some(_) => Some(LayerScope::Definition),
            None => element.repeated.then_some(LayerScope::Template),
        };
        // The widest reason wins.
        let everywhere = if shared.is_some() {
            Some("Shared component")
        } else if spread {
            Some("Spread props")
        } else {
            element.repeated.then_some("Shared expression")
        };
        // Its own source says more about a property than the reason all of them share.
        let lock = |mut field: Property, by_tag: bool| {
            let reason = everywhere.filter(|_| by_tag || !spread || scope.is_some());
            if field.locked.is_none()
                && let Some(reason) = reason
            {
                field.locked = Some(reason.into());
                field.unlock = scope.filter(|_| !(by_tag && spread));
            }
            field
        };
        let content = match component {
            Some(component) => component.text.then_some(!component.open),
            None => (!is_fragment).then_some(false),
        };
        let content = content.map(|only| {
            let is_layer = |range: Range| {
                let element = self.parsed.element_at(range.start);
                element.is_some_and(|index| origins[index].is_some())
            };
            Content::read(&self.source, &self.parsed, element).describe(only, is_layer, &self.lines)
        });
        let (fields, text) = content.unwrap_or_default();
        let mut fields: Vec<Property> = fields.into_iter().map(|f| lock(f, false)).collect();
        if component.is_none() || !element.attributes.is_empty() {
            for (name, spec) in self.specs(element, origin) {
                let mut attributes = named(element, name);
                let mut field = match attributes.next() {
                    Some(attribute) => self.property(name, spec, attribute),
                    None if component.is_some() => continue,
                    None => Property {
                        name: name.into(),
                        ..Property::default()
                    },
                };
                if let Some((second, _)) = attributes.next() {
                    field.locked = Some("Duplicate attribute".into());
                    field.line = Some(self.lines.at(second.start));
                }
                if component.is_none() {
                    field.kind = Some(spec.kind);
                    field.options.clone_from(&spec.options);
                    field.signed = spec.signed;
                    field.required = spec.required;
                }
                fields.push(lock(field, true));
            }
        }
        let values = TELLING.iter().map(|name| {
            let field = fields.iter().find(|f| f.name == *name);
            match field.and_then(|f| f.value.as_ref()) {
                Some(Value::Text(text)) => Some(text.as_str()),
                _ => None,
            }
        });
        let label = std::iter::once(text.as_deref())
            .chain(values)
            .flatten()
            .find(|text| !print::is_blank(text))
            .map(|text| excerpt(text, 40));
        let place = self.parents[index]
            .map(|(_, place)| place)
            .filter(|_| fixed);
        let line = self.lines.at(start);
        let mut layer = Layer {
            id,
            name: match origin {
                Origin::Fragment => "Fragment".into(),
                Origin::External { name, .. } => name.clone(),
                Origin::Local(index) => self.parsed.declarations[*index].name.clone(),
                Origin::Catalog(_) => component.map(|c| c.name.clone()).unwrap_or_default(),
            },
            line,
            start: units.at(start),
            end: units.at(element.range.end),
            opening_end: units.at(element.opening.end),
            depth,
            index: place,
            placement: None,
            reorder_group: None,
            container: fixed
                && element.closing.is_some()
                && match component {
                    Some(component) => component.container,
                    None => is_fragment || element.elements().next().is_some(),
                }
                && !(element.attributes.iter())
                    .any(|a| a.name().is_none_or(|name| name == "children")),
            label,
            locked: everywhere.filter(|_| !is_fragment).map(Into::into),
            scope: scope.filter(|_| !spread && !is_fragment),
            repeated: element.repeated,
            local: false,
            definition: None,
            external: false,
            module: None,
            fragment: is_fragment,
            fields,
        };
        match origin {
            Origin::Local(index) => {
                let start = self.parsed.declarations[*index].at;
                layer.local = true;
                layer.definition = Some(Definition {
                    line: self.lines.at(start),
                    start: units.at(start),
                });
            }
            Origin::External { module, .. } => {
                layer.external = true;
                layer.module = Some(module.clone());
            }
            Origin::Catalog(_) | Origin::Fragment => {}
        }
        if place.is_none() {
            layer.placement = if let Some(shared) = shared {
                let line = self.lines.at(shared.at);
                let name = &shared.name;
                Some(Reason {
                    by: "component".into(),
                    reason: format!("Inside {name}, which is used more than once (line {line})"),
                    line,
                })
            } else if element.repeated {
                element.call.as_ref().map(|p| self.reason(p))
            } else {
                element.place.as_ref().map(|p| self.reason(p))
            };
        }
        (layer, fixed)
    }

    fn reason(&self, place: &Place) -> Reason {
        let line = self.lines.at(place.at);
        let (by, text) = match &place.by {
            Around::Condition => ("condition", "Inside a condition".into()),
            Around::Loop => ("loop", "Repeated by a loop".into()),
            Around::Call(name) if REPEATS.contains(&name.as_str()) => {
                ("repeat", format!("Repeated by .{name}"))
            }
            Around::Call(name) if name.is_empty() => ("call", "Passed to a call".into()),
            Around::Call(name) => ("call", format!("Passed to {name}()")),
            Around::Prop => {
                return Reason {
                    by: "prop".into(),
                    reason: "Passed as a prop".into(),
                    line,
                };
            }
            Around::Expression => ("expression", "Inside an expression".into()),
            Around::Root => ("root", "The outermost layer of its component".into()),
            Around::Variable(name) => ("variable", format!("Stored in {name}")),
        };
        Reason {
            by: by.into(),
            reason: format!("{text} (line {line})"),
            line,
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

    /// The structure an attribute has as its value.
    fn structure<'d>(
        &'d self,
        spec: &'d Spec,
        value: Option<&'d (Range, Initializer)>,
    ) -> Option<Structure<'d>> {
        match value {
            Some((_, Initializer::Expression(range, literal))) if is_structured(spec, literal) => {
                Some(Structure {
                    source: &self.source,
                    catalog: self.catalog,
                    lines: &self.lines,
                    spec,
                    range: *range,
                    literal,
                })
            }
            _ => None,
        }
    }

    fn property(
        &self,
        name: &str,
        spec: &Spec,
        (range, value): (Range, &Option<(Range, Initializer)>),
    ) -> Property {
        let mut property = Property {
            name: name.into(),
            ..Property::default()
        };
        if let Some(structure) = self.structure(spec, value.as_ref()) {
            property.parts = Some(structure.parts());
            property.source = Some(structure.range.of(&self.source).into());
            property.single = matches!(structure.literal, crate::parse::Literal::Object(_));
            return property;
        }
        property.value = match value {
            None => Some(Value::Boolean(true)),
            Some((range, Initializer::Quoted)) => {
                let raw = &self.source[range.start + 1..range.end - 1];
                Some(Value::Text(attribute_of(raw)))
            }
            Some((_, Initializer::Expression(_, literal))) => scalar(literal),
            Some((_, Initializer::Other)) => None,
        };
        let accepted = (property.value.as_ref()).is_some_and(|v| spec.accepts(v, self.catalog));
        if !accepted {
            let written = value.as_ref().map(|(range, _)| *range);
            property.locked = Some(match written {
                Some(range) => range.of(&self.source).into(),
                None => "Expression".into(),
            });
            property.line = Some(self.lines.at(written.unwrap_or(range).start));
        }
        property
    }

    /// Never move a child through an expression or a comment whose ownership is unclear.
    fn siblings(&self, parent: &Element) -> Vec<Range> {
        parent
            .children
            .iter()
            .filter(|child| match child {
                Child::Text(range) => !print::is_blank(range.of(&self.source)),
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
            .filter(|(layer, _)| !layer.fragment && layer.module.as_deref() != Some("react"))
            .map(|(layer, element)| {
                // A component of the app may pass its props on to an element with a mark of its own.
                let name = if layer.local || layer.external {
                    "instance"
                } else {
                    "node"
                };
                Change::insert(
                    self.parsed.elements[*element].name_end,
                    format!(" data-nox-{name}=\"{}\"", layer.id),
                )
            })
            .collect();
        Edited::new(&self.source, marks).source
    }

    pub fn check_syntax(&self) -> Result<(), EditError> {
        if self.parsed.broken {
            Err(EditError::Syntax)
        } else {
            Ok(())
        }
    }

    /// The index of a layer.
    fn position(&self, id: &str) -> Result<usize, EditError> {
        self.check_syntax()?;
        let position = self.model.layers.iter().position(|layer| layer.id == id);
        position.ok_or(EditError::UnknownNode)
    }

    fn element(&self, layer: usize) -> &Element {
        &self.parsed.elements[self.elements[layer]]
    }

    pub fn perform(&self, action: &Action) -> Result<Edited, EditError> {
        match action {
            Action::Set {
                id,
                name,
                value,
                path,
                scope,
            } => self.set(id, name, value, path, *scope),
            Action::Unset {
                id,
                name,
                path,
                scope,
            } => self.unset(id, name, path, *scope),
            Action::List {
                id,
                name,
                op,
                index,
                value,
                path,
                scope,
            } => {
                let target = self.target(id, name, *scope)?;
                match op {
                    ListChange::Insert => {
                        let value = value.as_ref().ok_or(EditError::InvalidValue)?;
                        self.add(&target, name, path, *index, value)
                    }
                    ListChange::Remove => {
                        self.take(&target, path, index.ok_or(EditError::InvalidIndex)?)
                    }
                }
            }
            Action::Insert { id, name, index } => self.insert(id, name, *index),
            Action::Move { id, to } => self.reorder(id, to),
            Action::Reparent { id, parent, index } => self.reparent(id, parent, *index),
            Action::Wrap { id, name, to } => self.wrap(id, name, to.as_ref().unwrap_or(id)),
            Action::Unwrap { id } => self.unwrap(id),
            Action::Retag { id, name } => self.retag(id, name),
            Action::Paste { id, source, index } => self.paste(id, source, *index),
            Action::Duplicate { id } => {
                let range = self.element(self.child(id)?).range;
                let renamed = rename_ids(&self.ids, range);
                Ok(self.edited(Some(copy(&self.source, range, &renamed))))
            }
            Action::Remove { id } => {
                let range = self.element(self.child(id)?).range;
                Ok(self.edited(Some(removal(&self.source, range))))
            }
            Action::Batch { .. } | Action::Undo | Action::Redo => {
                Err(EditError::UnsupportedCommand)
            }
        }
    }

    fn edited(&self, change: Option<Change>) -> Edited {
        Edited::new(&self.source, change.into_iter().collect())
    }

    /// The layer with an ID, unless code renders it more than once.
    fn single(&self, id: &str) -> Result<usize, EditError> {
        let index = self.position(id)?;
        if self.fixed[index] {
            Ok(index)
        } else {
            Err(EditError::SharedNode(self.because(index)))
        }
    }

    fn because(&self, layer: usize) -> String {
        let placement = self.model.layers[layer].placement.as_ref();
        placement.map_or("Code renders this layer more than once".into(), |p| {
            p.reason.clone()
        })
    }

    /// An element that can leave its place without changing the code around it.
    fn child(&self, id: &str) -> Result<usize, EditError> {
        let index = self.single(id)?;
        if self.model.layers[index].index.is_none() {
            return Err(EditError::NotChild(self.because(index)));
        }
        Ok(index)
    }

    /// A property that a command with this scope can change.
    fn target(
        &self,
        id: &str,
        name: &str,
        scope: Option<LayerScope>,
    ) -> Result<Target<'_>, EditError> {
        let index = self.position(id)?;
        let (layer, element) = (&self.model.layers[index], self.element(index));
        let origin = self.origins[self.elements[index]].as_ref();
        let specs = origin.map(|o| self.specs(element, o)).unwrap_or_default();
        let field = layer.fields.iter().find(|f| f.name == name);
        let own = spec_of(&specs, name);
        let is_content = own.is_none() && field.is_some();
        let spec = own
            .or(is_content.then_some(&TEXT))
            .ok_or(EditError::UnknownProperty)?;
        let (locked, unlock) = match field {
            Some(field) => (field.locked.is_some(), field.unlock),
            None => (layer.locked.is_some(), layer.scope),
        };
        if locked && (unlock.is_none() || unlock != scope) {
            return Err(EditError::LockedProperty);
        }
        let attribute = element.attributes.iter().find(|a| a.name() == Some(name));
        let value = match attribute {
            Some(Attribute::Named { value, .. }) => value.as_ref(),
            _ => None,
        };
        Ok(Target {
            element,
            spec,
            specs,
            field,
            attribute,
            structure: self.structure(spec, value),
            is_content,
        })
    }

    /// Writes a property that the element does not have.
    fn attribute(&self, target: &Target, name: &str, value: &Value) -> Edited {
        let order: Vec<&str> = target.specs.iter().map(|(name, _)| *name).collect();
        self.edited(Some(attribute::add(
            &self.source,
            target.element,
            name,
            value,
            &order,
        )))
    }

    fn set(
        &self,
        id: &str,
        name: &str,
        value: &Value,
        path: &[Step],
        scope: Option<LayerScope>,
    ) -> Result<Edited, EditError> {
        let target = self.target(id, name, scope)?;
        if !path.is_empty() {
            let structure = target.structure.ok_or(EditError::InvalidPath)?;
            return Ok(self.edited(structure.set(path, value)?));
        }
        let is_same = target
            .field
            .is_some_and(|f| f.value.as_ref() == Some(value));
        if target.is_content {
            // Text can be longer than any property.
            let Value::Text(text) = value else {
                return Err(EditError::InvalidValue);
            };
            if text.encode_utf16().count() > 10_000 {
                return Err(EditError::InvalidValue);
            }
            if is_same {
                return Ok(self.edited(None));
            }
            let content = Content::read(&self.source, &self.parsed, target.element);
            return content.change(name, text).map(|c| self.edited(Some(c)));
        }
        check(target.spec, value, self.catalog)?;
        if let Some(structure) = target.structure
            && structure.equals(value)?
        {
            return Ok(self.edited(None));
        }
        let Some(attribute) = target.attribute else {
            return Ok(self.attribute(&target, name, value));
        };
        if is_same {
            return Ok(self.edited(None));
        }
        attribute::change(&self.source, attribute, value).map(|c| self.edited(Some(c)))
    }

    fn unset(
        &self,
        id: &str,
        name: &str,
        path: &[Step],
        scope: Option<LayerScope>,
    ) -> Result<Edited, EditError> {
        let target = self.target(id, name, scope)?;
        if !path.is_empty() {
            let structure = target.structure.ok_or(EditError::InvalidPath)?;
            return Ok(self.edited(structure.unset(path)?));
        }
        if target.spec.required || target.is_content {
            return Err(EditError::RequiredProperty);
        }
        let Some(attribute) = target.attribute else {
            return Ok(self.edited(None));
        };
        let parts = target.structure.map(|s| s.parts()).unwrap_or_default();
        if parts.iter().any(crate::model::Part::has_lock) {
            return Err(EditError::LockedProperty);
        }
        Ok(self.without(target.element, attribute.range()))
    }

    /// Adds a rule or a track.
    fn add(
        &self,
        target: &Target,
        name: &str,
        path: &[Step],
        index: Option<usize>,
        value: &Value,
    ) -> Result<Edited, EditError> {
        if let Some(structure) = target.structure {
            return Ok(self.edited(structure.insert(path, index, value)?));
        }
        let takes_list = target.spec.kind == Kind::Breakpoints || target.spec.tracks;
        if target.attribute.is_some() || !path.is_empty() || !takes_list {
            return Err(EditError::InvalidPath);
        }
        if index.is_some_and(|i| i > 0) {
            return Err(EditError::InvalidIndex);
        }
        let value = first_part(target.spec, value, self.catalog)?;
        Ok(self.attribute(target, name, &value))
    }

    /// Removes a rule or a track, and the property with the last one.
    fn take(&self, target: &Target, path: &[Step], index: usize) -> Result<Edited, EditError> {
        let (Some(structure), Some(attribute)) = (target.structure, target.attribute) else {
            return Err(EditError::InvalidPath);
        };
        let removed = structure.remove(path, index)?;
        if removed.is_some() || !path.is_empty() {
            return Ok(self.edited(removed));
        }
        if target.spec.required {
            return Err(EditError::RequiredProperty);
        }
        Ok(self.without(target.element, attribute.range()))
    }

    /// Removes an attribute.
    fn without(&self, element: &Element, range: Range) -> Edited {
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
        self.edited(Some(if print::is_blank(gap.of(&self.source)) {
            Change {
                range: Range {
                    start: previous,
                    end: range.end,
                },
                text: String::new(),
            }
        } else {
            removal(&self.source, range)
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
            &self.source,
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
            .find_map(|import| extend_import(&self.source, import, name))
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

    /// The catalog name of a layer. The name of any other component means nothing to the catalog.
    fn known(&self, layer: usize) -> Option<&str> {
        let layer = &self.model.layers[layer];
        (!layer.local && !layer.external && !layer.fragment).then_some(layer.name.as_str())
    }

    /// The catalog name of the layer around the children of an element. A fragment holds what the
    /// layer around it does.
    fn holder(&self, mut element: Option<usize>) -> Option<&str> {
        while let Some(index) = element {
            let layer = self.layers[index]?;
            if !self.model.layers[layer].fragment {
                return self.known(layer);
            }
            element = self.parents[index].map(|(parent, _)| parent);
        }
        None
    }

    fn insert(&self, id: &str, name: &str, index: Option<usize>) -> Result<Edited, EditError> {
        let position = self.position(id)?;
        if !self.model.layers[position].container {
            return Err(EditError::NotContainer);
        }
        let element = self.element(position);
        // Snippets are selected by name, never supplied as code by the client.
        let preset = self
            .catalog
            .preset(name)
            .filter(|preset| preset.fits(self.holder(Some(self.elements[position]))))
            .ok_or(EditError::UnavailableComponent)?;
        let target = self.placement(element, index)?;
        let (snippet, _, import) = self.snippet(preset, element.range.start)?;
        let mut changes = vec![target.insert(&snippet)];
        changes.extend(import);
        Ok(Edited::new(&self.source, changes))
    }

    fn reparent(&self, id: &str, to: &str, index: Option<usize>) -> Result<Edited, EditError> {
        let layer = self.child(id)?;
        let element = self.element(layer);
        let parent = self.position(to)?;
        let container = self.element(parent);
        if !self.model.layers[parent].container {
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
                return Ok(self.edited(None));
            }
        } else if !(self.catalog)
            .accepts(self.holder(Some(self.elements[parent])), self.known(layer))
        {
            return Err(EditError::UnavailableComponent);
        }
        let scopes = Scopes::new(&self.parsed);
        if !scopes.is_same_scope(element.range.start, container.range.start) {
            return Err(EditError::DifferentScope);
        }
        Ok(Edited::relocate(
            &self.source,
            element.range,
            &target,
            &self.parsed.verbatim,
        ))
    }

    /// The element around an element, if that is a layer.
    fn around(&self, layer: usize) -> Option<usize> {
        let (parent, _) = self.parents[self.elements[layer]]?;
        self.layers[parent].map(|_| parent)
    }

    /// Whether every layer among these elements can be directly inside `parent`.
    fn all_fit(&self, parent: Option<&str>, mut elements: impl Iterator<Item = Range>) -> bool {
        elements.all(|range| {
            let element = self.parsed.element_at(range.start);
            let layer = element.and_then(|element| self.layers[element]);
            layer.is_none_or(|layer| self.catalog.accepts(parent, self.known(layer)))
        })
    }

    /// The children that are not blank text, and where they are.
    fn visible<'e>(&self, element: &'e Element) -> Vec<(&'e Child, Range)> {
        let children = element.children.iter().zip(element.places.iter().copied());
        children
            .filter(|(child, range)| {
                !matches!(child, Child::Text(_)) || !print::is_blank(range.of(&self.source))
            })
            .collect()
    }

    fn wrap(&self, id: &str, name: &str, to: &str) -> Result<Edited, EditError> {
        self.position(id)?;
        let last = self.element(self.position(to)?);
        let layer = self.single(id)?;
        let element = self.element(layer);
        let mut run = vec![element.range];
        if element.range != last.range {
            let (parent, _) = self.parents[self.elements[layer]].ok_or(EditError::NotSiblings)?;
            let children = self.visible(&self.parsed.elements[parent]);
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
        let around = self.around(layer);
        let is_container = |name| self.catalog.component(name).is_some_and(|c| c.container);
        let preset = self
            .catalog
            .preset(name)
            .filter(|preset| {
                is_container(preset.component())
                    && self.all_fit(Some(preset.component()), run.iter().copied())
                    && (around.is_none() || preset.fits(self.holder(around)))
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
        let mut changes = surround(&self.source, range, open, &close, &self.parsed.verbatim);
        changes.extend(import);
        Ok(Edited::new(&self.source, changes))
    }

    fn unwrap(&self, id: &str) -> Result<Edited, EditError> {
        let position = self.single(id)?;
        let (layer, element) = (&self.model.layers[position], self.element(position));
        if !layer.container {
            return Err(EditError::NotContainer);
        }
        let content = self.visible(element);
        // Where code expects one value, one element has to remain.
        if layer.index.is_none() && !matches!(content[..], [(Child::Element(_), _)]) {
            return Err(EditError::NotChild(
                "Code expects a single element here".into(),
            ));
        }
        let around = self.around(position);
        if around.is_some() && !self.all_fit(self.holder(around), element.elements()) {
            return Err(EditError::UnavailableComponent);
        }
        let outer = element.range;
        let (Some((_, first)), Some((_, last))) = (content.first(), content.last()) else {
            return Ok(self.edited(Some(removal(&self.source, outer))));
        };
        // White space next to the tags goes away with them.
        let text = Range {
            start: first.start,
            end: last.end,
        }
        .of(&self.source);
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
            &self.source,
            inner,
            indent_of(&self.source, outer.start),
            &self.parsed.verbatim,
        ));
        changes.push(cut(inner.end, outer.end));
        Ok(Edited::new(&self.source, changes))
    }

    fn retag(&self, id: &str, name: &str) -> Result<Edited, EditError> {
        let position = self.single(id)?;
        let (layer, element) = (&self.model.layers[position], self.element(position));
        if !layer.container {
            return Err(EditError::NotContainer);
        }
        // The catalog cannot tell what the properties of any other component mean.
        let own = self
            .known(position)
            .and_then(|name| self.catalog.component(name))
            .ok_or(EditError::UnavailableComponent)?;
        let next = self
            .catalog
            .component(name)
            .filter(|component| component.container)
            .ok_or(EditError::UnavailableComponent)?;
        if next.name == layer.name {
            return Ok(Edited::new(&self.source, Vec::new()));
        }
        let holds_text = |(child, _): &(&Child, Range)| matches!(child, Child::Text(_));
        let around = self.around(position);
        let fits = (around.is_none() || self.catalog.accepts(self.holder(around), Some(name)))
            && self.all_fit(Some(name), element.elements())
            && (next.text || !self.visible(element).iter().any(holds_text))
            && next
                .fields
                .iter()
                .all(|f| !f.spec.required || named(element, &f.name).next().is_some());
        if !fits {
            return Err(EditError::UnavailableComponent);
        }
        let (tag, import) = self.reference(name, element.range.start)?;
        let keeps = |property: &Property| {
            let field = |of: &'a Component| of.fields.iter().find(|f| f.name == property.name);
            let Some(Field { spec, .. }) = field(next) else {
                return false;
            };
            // Rules for other widths name properties of the old component.
            if spec.kind == Kind::Breakpoints {
                return false;
            }
            if property.locked.is_some() {
                return field(own).is_some_and(|old| old.spec.kind == spec.kind);
            }
            // Only tracks have parts besides the rules.
            if property.parts.is_some() {
                return spec.tracks;
            }
            (property.value.as_ref()).is_some_and(|value| spec.accepts(value, self.catalog))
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
            let commented = !print::is_blank(gap.of(&self.source));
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
        let mut edited = Edited::new(&self.source, changes);
        edited.renamed = Some(element.range.start);
        Ok(edited)
    }

    fn paste(&self, id: &str, text: &str, index: Option<usize>) -> Result<Edited, EditError> {
        let position = self.position(id)?;
        let element = self.element(position);
        if !self.model.layers[position].container {
            return Err(EditError::NotContainer);
        }
        let snippet = Snippet::read(text, self.catalog)?;
        let parent = self.holder(Some(self.elements[position]));
        let accepts = |name: &String| self.catalog.accepts(parent, Some(name));
        if !snippet.roots.iter().all(accepts) {
            return Err(EditError::UnavailableComponent);
        }
        let target = self.placement(element, index)?;
        let mut changes = Vec::new();
        let mut tags = HashMap::new();
        for name in snippet.names() {
            let (tag, import) = self.reference(name, element.range.start)?;
            changes.extend(import);
            tags.insert(name, tag);
        }
        let code = snippet.print(&tags, &target.indent, newline(&self.source));
        changes.push(target.insert(&code));
        Ok(Edited::new(&self.source, changes))
    }

    fn reorder(&self, id: &str, to: &str) -> Result<Edited, EditError> {
        let layer = self.position(id)?;
        let destination = self.element(self.position(to)?);
        let parent = self.parents[self.elements[layer]]
            .and_then(|(parent, _)| self.layers[parent])
            .filter(|parent| self.model.layers[*parent].container)
            .ok_or(EditError::NotSiblings)?;
        let group = self.siblings(self.element(parent));
        let position = |e: &Element| group.iter().position(|range| *range == e.range);
        match (position(self.element(layer)), position(destination)) {
            (Some(from), Some(to)) => Ok(Edited::reorder(&self.source, &group, from, to)),
            _ => Err(EditError::NotSiblings),
        }
    }

    fn start(&self, layer: usize) -> usize {
        self.element(layer).range.start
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
pub struct Lines(Vec<usize>);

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

    pub fn at(&self, position: usize) -> usize {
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
            | Action::List { id, .. }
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
