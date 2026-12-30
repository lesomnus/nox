use std::borrow::Cow;
use std::cell::RefCell;
use std::collections::{BTreeSet, HashMap, HashSet};

use sha2::{Digest, Sha256};

use crate::attribute::{self, named};
use crate::catalog::{Catalog, Component, Field, Kind, Preset, Spec};
use crate::classes;
use crate::content::Content;
use crate::edit::{
    Change, Edited, Placement, after_on_line, apply, before_on_line, copy, indent_of, newline,
    reindent, removal, starts_line, surround,
};
use crate::error::EditError;
use crate::expose::{self, Added, MARK, Prop};
use crate::extract::{self, Extraction, Writer};
use crate::ids::{Use, duplicate_ids, ids_in, rename_ids, renumber_ids};
use crate::imports::{self, Clause};
use crate::literal::{Structure, check, first_part, is_structured, normal, scalar};
use crate::locals::{self, Locals};
use crate::model::{
    Action, Declared, Definition, Layer, LayerScope, ListChange, Members, Model, NodeRemap,
    Placement as Reason, Property, Scoped, Step, Value,
};
use crate::nesting::Placed;
use crate::parse::{
    Around, Attribute, CHILDREN, Child, Context, Element, Held, Initializer, Inside, Like, Literal,
    Parsed, Place, PropType, Props, Range, Slot, Tag, is_reserved, parse,
};
use crate::print;
use crate::project::{
    Drafted, DraftedProp, ProjectComponent, module_of_file, path_from, relative_to,
};
use crate::root::{ROOT, Root, is_blank_element};
use crate::scope::Scopes;
use crate::snippet::Snippet;
use crate::style::Style;
use crate::text::{attribute_of, excerpt};
use crate::tidy::Tidy;
use crate::types::{Type, word};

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
        /// With an index into the components of the app.
        own: Option<usize>,
        /// The same in the draft of its file.
        drafted: Option<usize>,
    },
    /// With an index into the elements of HTML in the catalog.
    Html(usize),
    /// A part of an `<svg>`, with its position among the elements.
    Drawing(usize),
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

/// Whether the source has given a property another type than the one that is known.
fn is_other(known: &Spec, now: &Spec) -> bool {
    let simple = |it: &Spec| matches!(it.kind, Kind::Choice | Kind::Number | Kind::Boolean);
    let options =
        |it: &Spec| -> BTreeSet<String> { it.options.iter().flatten().cloned().collect() };
    match (simple(known), simple(now)) {
        (false, false) => false,
        (true, true) if known.kind == now.kind => options(known) != options(now),
        _ => true,
    }
}

/// `more` in place of what is known, unless only its source tells what it is. `newer` is what the
/// source says after it changed.
fn learn<'d>(
    specs: &mut Specs<'d>,
    more: impl Iterator<Item = (&'d str, &'d Spec, Option<&'d str>)>,
    newer: bool,
) {
    for (name, spec, like) in more {
        match specs.iter_mut().find(|(n, _)| *n == name) {
            // The catalog says more about a property than the types of the app do.
            Some(known) if like.is_some() || (newer && is_other(known.1, spec)) => known.1 = spec,
            Some(_) => {}
            None => specs.push((name, spec)),
        }
    }
}

fn spec_of<'d>(specs: &Specs<'d>, name: &str) -> Option<&'d Spec> {
    specs
        .iter()
        .find(|(n, _)| *n == name)
        .map(|(_, spec)| *spec)
}

const APART: EditError =
    EditError::NotSiblings("Only direct siblings in a container can be reordered.");

/// Whether a change leaves the places of others alone.
fn is_beside(change: &Change, others: &[Change]) -> bool {
    let own = change.range;
    (others.iter()).all(|c| own.end <= c.range.start || c.range.end <= own.start)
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
    /// What each layer allows.
    access: Vec<Access>,
    /// What each element is, if it is a layer.
    origins: Vec<Option<Origin>>,
    /// The layer of each element.
    layers: Vec<Option<usize>>,
    /// The element each element is a child of, and the place among its children.
    parents: Vec<Option<(usize, usize)>>,
    /// The place of each element among the children of its parent, which texts have as well.
    places: Vec<Option<usize>>,
    /// The element each element is the value of a property of, and the place among those.
    holders: Vec<Option<(usize, usize)>>,
    ids: Vec<Use>,
    /// How new code is written.
    style: Style,
}

/// What a layer allows.
struct Access {
    /// Rendered in one place only, so an edit changes a single element.
    fixed: bool,
    /// Opts in to editing all copies of an element that is not fixed.
    scope: Option<LayerScope>,
    /// Whether its children can be edited, one by one or in all copies.
    container: bool,
}

impl Access {
    fn is_open(&self, scope: Option<LayerScope>) -> bool {
        self.fixed || (self.scope.is_some() && self.scope == scope)
    }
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
        let mut places = vec![None; parsed.elements.len()];
        for (parent, element) in parsed.elements.iter().enumerate() {
            let mut around = spots(&source, element).into_iter().enumerate();
            for (index, slot) in element.slots.iter().enumerate() {
                let place = around.find(|(_, range)| *range == slot.range);
                if let Some(child) = parsed.element_at(slot.element) {
                    parents[child] = Some((parent, index));
                    places[child] = place.map(|(place, _)| place);
                }
            }
        }
        let mut holders = vec![None; parsed.elements.len()];
        for (parent, element) in parsed.elements.iter().enumerate() {
            for (index, held) in element.held.iter().enumerate() {
                if let Some(child) = parsed.element_at(held.shown.element) {
                    holders[child] = Some((parent, index));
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
            access: Vec::new(),
            origins: Vec::new(),
            layers: vec![None; parsed.elements.len()],
            parents,
            places,
            holders,
            ids: ids_in(&source, &parsed.elements),
            source,
            parsed,
            style: catalog.format.of(file),
        };
        document.resolve();
        document.read();
        document
    }

    /// Gives the props that have the type of a property of an element what the catalog says.
    fn resolve(&mut self) {
        let mut types = std::mem::take(&mut self.parsed.types);
        let mut declarations = std::mem::take(&mut self.parsed.declarations);
        let imported = self.imported();
        let own = declarations.iter_mut().filter_map(|d| match &mut d.props {
            Some(Props::Members(fields)) => Some(fields),
            _ => None,
        });
        for fields in types.values_mut().flatten().chain(own) {
            fields.retain_mut(|it| {
                let Some(of) = &it.of else { return true };
                let Some(found) = self.like(of, &imported) else {
                    return false;
                };
                let required = it.spec.required;
                it.spec = found.1.clone();
                it.spec.required = required;
                // It applies inside of the component, which can have another.
                it.spec.default = None;
                it.spec.coded = false;
                it.like = Some(found.0);
                true
            });
        }
        self.parsed.types = types;
        self.parsed.declarations = declarations;
    }

    /// The property of the catalog with the name that the model has for it.
    fn like(&self, of: &Like, imported: &HashMap<&str, Imported>) -> Option<(String, &'a Spec)> {
        let from = |object: &str| {
            imported
                .get(object)
                .filter(|i| i.module == self.catalog.module)
        };
        let component = match &of.tag {
            Tag::Html(name) => self.catalog.html.tags.get(self.catalog.tag(name)?),
            Tag::Name(name) => {
                let name = from(name)?.name;
                self.catalog.components.get(self.catalog.index_of(name)?)
            }
            Tag::Member(object, name) => {
                from(object).filter(|i| i.name == "*")?;
                self.catalog.components.get(self.catalog.index_of(name)?)
            }
            Tag::Other => None,
        }?;
        let field = component.fields.iter().find(|f| f.name == of.name)?;
        Some((format!("{}.{}", component.name, field.name), &field.spec))
    }

    /// What the source says about the props of a component.
    fn declared(&self, index: usize) -> impl Iterator<Item = &PropType> {
        let members = self.members(index).iter();
        members.filter(|it| !is_reserved(&it.name))
    }

    fn members(&self, index: usize) -> &[PropType] {
        let members = match &self.parsed.declarations[index].props {
            Some(Props::Members(members)) => Some(members),
            Some(Props::Named(name, _)) => self.parsed.types.get(name).and_then(Option::as_ref),
            None => None,
        };
        members.map_or(&[], Vec::as_slice)
    }

    /// What the source says about what goes between the tags of a component.
    fn takes(&self, index: usize) -> Option<Inside> {
        match &self.parsed.declarations[index].props {
            Some(Props::Named(_, true)) => Some(Inside::Any),
            _ => Inside::of(self.members(index)),
        }
    }

    /// The names of all props of a component, if the source tells them.
    fn every(&self, index: usize) -> Option<Vec<String>> {
        let own = self.parsed.declarations[index].every.as_ref()?;
        let mut names = own.names.clone();
        let mut rest = own.rest.as_ref();
        // A type can name another one, which would not end if they named each other.
        for _ in 0..8 {
            let Some(name) = rest else {
                return Some(names);
            };
            let next = self.parsed.complete.get(name)?;
            names.extend(next.names.iter().cloned());
            rest = next.rest.as_ref();
        }
        None
    }

    fn draft(&self, origin: &Origin) -> Option<&'a Drafted> {
        let Origin::External { drafted, .. } = origin else {
            return None;
        };
        self.catalog.project.drafts.get((*drafted)?)
    }

    /// Whether the source of a component changed since the types of the app were read.
    fn is_newer(&self, origin: &Origin) -> bool {
        match origin {
            Origin::Local(_) => {
                let read = &self.catalog.project.read;
                (read.get(&self.model.file)).is_some_and(|known| *known != self.model.revision)
            }
            _ => self.draft(origin).is_some(),
        }
    }

    /// The names of all props of a component whose types are not read yet.
    fn every_now(&self, origin: &Origin) -> Option<Vec<String>> {
        if !self.is_newer(origin) {
            return None;
        }
        match origin {
            Origin::Local(index) => self.every(*index),
            _ => self.draft(origin)?.every.clone(),
        }
    }

    /// What goes between the tags of a component of the app. The types of the app are read some
    /// time after the source, which can take more or less by now.
    fn taken(&self, origin: &Origin) -> Option<Inside> {
        let own = self.own(origin);
        let known = own.and_then(|c| match &c.component {
            it if it.container => Some(Inside::Any),
            it => it.text.then_some(Inside::Text),
        });
        if own.is_some_and(|c| c.decided) {
            return known;
        }
        let now = match origin {
            Origin::Local(index) => self.takes(*index),
            _ => self.draft(origin).and_then(|d| d.inside),
        };
        if !self.is_newer(origin) {
            return known.or(now);
        }
        let takes = |names: Vec<String>| names.iter().any(|name| name == CHILDREN);
        if now.is_none() && !self.every_now(origin).is_none_or(takes) {
            return None;
        }
        now.or(known)
    }

    /// The components that the file exports, for the files that use them.
    pub(crate) fn drafted(&self) -> Vec<Drafted> {
        let exports = self.parsed.exports.iter();
        let drafted = |(local, export): &(String, String)| {
            Some(Drafted {
                export: export.clone(),
                ..self.drafted_as(local)?
            })
        };
        exports.filter_map(drafted).collect()
    }

    /// What the source says about a component by its name in the file.
    pub(crate) fn drafted_as(&self, name: &str) -> Option<Drafted> {
        let mut declarations = self.parsed.declarations.iter().enumerate();
        let (index, declared) = declarations.find(|(_, d)| d.is_top && d.name == name)?;
        let props = self.declared(index).map(|it| {
            let given = declared.defaults.iter().rev().find(|(n, _)| *n == it.name);
            let mut spec = it.spec.clone();
            if let Some((_, value)) = given {
                spec.default.clone_from(value);
                spec.coded = value.is_none();
            }
            DraftedProp {
                name: it.name.clone(),
                spec,
                like: it.like.clone(),
            }
        });
        Some(Drafted {
            module: module_of_file(&self.model.file),
            export: name.into(),
            props: props.collect(),
            inside: self.takes(index),
            every: self.every(index),
        })
    }

    /// Where each layer starts, in bytes.
    pub fn starts(&self) -> impl Iterator<Item = (&str, usize)> {
        let ids = self.model.layers.iter().map(|layer| layer.id.as_str());
        ids.zip(
            self.elements
                .iter()
                .map(|e| self.parsed.elements[*e].range.start),
        )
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
        let (mut known, mut tags, mut others) = (0, 0, 0);
        let mut layers = Vec::new();
        let mut elements = Vec::new();
        let mut access = Vec::new();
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
                Origin::Html(_) | Origin::Drawing(_) => ("h", &mut tags),
                _ => ("x", &mut others),
            };
            let id = format!("{letter}{count}");
            *count += 1;
            let (layer, allowed) =
                self.layer(id, index, origin, &origins, around.len(), &scopes, &units);
            by_element[index] = Some(layers.len());
            layers.push(layer);
            elements.push(index);
            access.push(allowed);
            around.push(element.range.end);
        }
        // Only expose direct siblings the source rewriter can move safely.
        for layer in 0..layers.len() {
            if !access[layer].container {
                continue;
            }
            let element = &self.parsed.elements[elements[layer]];
            let spots = self.siblings(element);
            let group: Vec<usize> = element
                .slots
                .iter()
                .filter(|_| !spots.is_empty())
                .filter_map(|slot| by_element[self.parsed.element_at(slot.element)?])
                .collect();
            if group.len() > 1 || spots.len() > element.slots.len() {
                let id = layers[layer].id.clone();
                for item in group {
                    // The list as a whole changes places, whatever repeats what is in it.
                    if access[item].fixed {
                        layers[item].reorder_group = Some(id.clone());
                    } else if let Some(scoped) = &mut layers[item].scoped {
                        scoped.reorder_group = Some(id.clone());
                    }
                }
            }
        }
        let closest = |at: usize| {
            let holds = |element: &&usize| self.parsed.elements[**element].range.contains(at);
            let element = elements.iter().rfind(holds)?;
            Some(layers[by_element[*element]?].id.clone())
        };
        self.model.empty = self.shows_nothing(&origins);
        self.model.problems = duplicate_ids(&self.ids, &self.lines, closest);
        self.model.components = self.components(&units);
        self.model.layers = layers;
        self.elements = elements;
        self.access = access;
        self.layers = by_element;
        self.origins = origins;
    }

    /// The declarations that are components.
    fn components(&self, units: &Units) -> Vec<Declared> {
        let found = self.parsed.declarations.iter().filter(|d| d.is_component);
        let exports = |name: &str| {
            let own = self
                .parsed
                .exports
                .iter()
                .filter(|(local, _)| local == name);
            own.map(|(_, exported)| exported.clone()).collect()
        };
        found
            .map(|it| Declared {
                name: it.name.clone(),
                line: self.lines.at(it.at),
                start: units.at(it.at),
                end: units.at(it.range.end),
                top: it.is_top,
                exports: if it.is_top {
                    exports(&it.name)
                } else {
                    Vec::new()
                },
            })
            .collect()
    }

    /// What an action replaces that stands for no element at all, such as a `null`.
    pub(crate) fn vacant(&self, action: &Action) -> Option<Range> {
        match (action, self.parsed.root) {
            (Action::Insert { id, .. } | Action::Paste { id, .. }, Some(Root::Nothing(range)))
                if id == ROOT =>
            {
                Some(range)
            }
            _ => None,
        }
    }

    fn shows_nothing(&self, origins: &[Option<Origin>]) -> bool {
        match self.parsed.root {
            None => false,
            Some(Root::Nothing(_)) => true,
            Some(Root::Element(start)) => self.parsed.element_at(start).is_some_and(|index| {
                matches!(origins[index], None | Some(Origin::Fragment))
                    && is_blank_element(&self.source, &self.parsed.elements[index])
            }),
        }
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
            Tag::Html(_) if element.drawing => {
                return self
                    .parsed
                    .element_at(element.range.start)
                    .map(Origin::Drawing);
            }
            Tag::Html(name) => return self.catalog.tag(name).map(Origin::Html),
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
            own: self.catalog.project.find(&self.model.file, module, name),
            drafted: self.catalog.project.draft(&self.model.file, module, name),
        })
    }

    fn component(&self, origin: &Origin) -> Option<&'a Component> {
        match origin {
            Origin::Catalog(index) => self.catalog.components.get(*index),
            Origin::Html(index) => self.catalog.html.tags.get(*index),
            _ => None,
        }
    }

    /// The component of the app that a layer is an instance of.
    fn own(&self, origin: &Origin) -> Option<&'a ProjectComponent> {
        match origin {
            Origin::External { own, .. } => self.catalog.project.components.get((*own)?),
            Origin::Local(index) => {
                let declared = &self.parsed.declarations[*index];
                let project = &self.catalog.project;
                (declared.is_top)
                    .then(|| project.local(&self.model.file, &declared.name))
                    .flatten()
            }
            _ => None,
        }
    }

    fn drafted_props(&self, origin: &Origin) -> &'a [DraftedProp] {
        self.draft(origin).map_or(&[], |d| d.props.as_slice())
    }

    /// The property of an element whose type a property has, by the source of the component.
    fn like_of(&self, origin: &Origin, name: &str) -> Option<&String> {
        match origin {
            Origin::Local(index) => {
                let mut declared = self.declared(*index);
                declared.find(|it| it.name == name)?.like.as_ref()
            }
            _ => {
                let mut drafted = self.drafted_props(origin).iter();
                drafted.find(|it| it.name == name)?.like.as_ref()
            }
        }
    }

    /// What a component of this file gives a property that is not there.
    fn default_in(&self, origin: &Origin, name: &str) -> Option<Option<&Value>> {
        let Origin::Local(index) = origin else {
            return None;
        };
        let mut given = self.parsed.declarations[*index].defaults.iter().rev();
        given
            .find(|(n, _)| n == name)
            .map(|(_, value)| value.as_ref())
    }

    fn specs<'d>(&'d self, element: &'d Element, origin: &Origin) -> Specs<'d> {
        let mut specs: Specs = match origin {
            Origin::Fragment | Origin::Drawing(_) => return Vec::new(),
            Origin::Html(index) if self.catalog.html.tags[*index].content.still => {
                return Vec::new();
            }
            Origin::Catalog(_) | Origin::Html(_) => {
                let fields = self.component(origin).map(|c| c.fields.as_slice());
                let fields = fields.unwrap_or_default().iter();
                let fields = fields.map(|f| (f.name.as_str(), &f.spec)).collect();
                if matches!(origin, Origin::Catalog(_)) {
                    return fields;
                }
                fields
            }
            // The types of the app are read some time after the source, which can have more by now.
            Origin::External { .. } | Origin::Local(_) => {
                let own = self.own(origin).map(|c| c.component.fields.as_slice());
                let fields = own.unwrap_or_default().iter();
                let mut specs: Specs = fields.map(|f| (f.name.as_str(), &f.spec)).collect();
                let newer = self.is_newer(origin);
                if let Some(names) = self.every_now(origin) {
                    specs.retain(|(name, _)| names.iter().any(|n| n == name));
                }
                if let Origin::Local(index) = origin {
                    let declared = self.declared(*index);
                    learn(
                        &mut specs,
                        declared.map(|it| (it.name.as_str(), &it.spec, it.like.as_deref())),
                        newer,
                    );
                }
                let drafted = self.drafted_props(origin).iter();
                learn(
                    &mut specs,
                    drafted.map(|it| (it.name.as_str(), &it.spec, it.like.as_deref())),
                    newer,
                );
                specs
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
    ) -> (Layer, Access) {
        let element = &self.parsed.elements[index];
        let start = element.range.start;
        let component = self.component(origin);
        let own = self.own(origin).map(|c| &c.component);
        let inside = self.taken(origin);
        let is_fragment = matches!(origin, Origin::Fragment);
        let spread = element.has_spread();
        let shared = scopes.shared_at(start);
        let is_drawing = matches!(origin, Origin::Drawing(_));
        let fixed = !element.repeated && shared.is_none() && !is_drawing;
        let scope = match shared {
            _ if is_drawing => None,
            Some(_) => Some(LayerScope::Definition),
            None => element.repeated.then_some(LayerScope::Template),
        };
        // The widest reason wins.
        let everywhere = if is_drawing {
            Some("Part of a drawing")
        } else if shared.is_some() {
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
            None => (!is_fragment && !is_drawing).then_some(inside == Some(Inside::Text)),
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
        if !is_drawing && (component.is_none() || !element.attributes.is_empty()) {
            for (name, spec) in self.specs(element, origin) {
                let mut attributes = named(element, name);
                let mut field = match attributes.next() {
                    Some(attribute) => {
                        let field = self.property(name, spec, attribute);
                        if matches!(origin, Origin::Html(_)) {
                            self.number(field, spec)
                        } else {
                            field
                        }
                    }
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
                if component.is_none_or(|c| c.fields.iter().all(|f| f.name != name)) {
                    field.kind = Some(spec.kind);
                    field.options.clone_from(&spec.options);
                    field.signed = spec.signed;
                    field.required = spec.required;
                    field.slot = spec.slot;
                    let given = self.default_in(origin, name);
                    field.like = self.like_of(origin, name).cloned();
                    // The types of the app can know it from a comment.
                    let known = own.and_then(|c| c.fields.iter().find(|f| f.name == name));
                    let known = known.map_or(spec, |f| &f.spec);
                    let usual = spec.default.as_ref().or(known.default.as_ref());
                    field.default = given.flatten().or(usual).cloned();
                    field.coded =
                        field.default.is_none() && (given.is_some() || spec.coded || known.coded);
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
        let place = self.places[index];
        let is_direct = element.context == Context::Element;
        let held = self.held(index);
        let prop = held.and_then(|(parent, held)| parent.attributes[held.attribute].name());
        let is_removable = place.is_none() && held.is_none() && self.branch(element).is_some();
        let container = match component {
            // A line of text has places as soon as something stands among the text.
            Some(component) => {
                component.container
                    || (matches!(origin, Origin::Html(_))
                        && component.text
                        && element.elements().next().is_some())
            }
            None => {
                !is_drawing
                    && (is_fragment
                        || inside == Some(Inside::Any)
                        || element.elements().next().is_some())
            }
        } && !(element.attributes.iter())
            .any(|a| a.name().is_none_or(|name| name == "children"));
        let is_list = (self.parents[index])
            .map(|(parent, place)| &self.parsed.elements[parent].slots[place])
            .or(held.map(|(_, held)| &held.shown))
            .is_some_and(|slot| slot.list);
        let line = self.lines.at(start);
        let mut layer = Layer {
            id,
            name: match origin {
                Origin::Fragment => "Fragment".into(),
                Origin::External { name, .. } => name.clone(),
                Origin::Local(index) => self.parsed.declarations[*index].name.clone(),
                Origin::Drawing(index) => match &self.parsed.elements[*index].tag {
                    Tag::Html(name) => name.clone(),
                    _ => String::new(),
                },
                Origin::Catalog(_) | Origin::Html(_) => {
                    component.map(|c| c.name.clone()).unwrap_or_default()
                }
            },
            line,
            start: units.at(start),
            end: units.at(element.range.end),
            opening_end: units.at(element.opening.end),
            depth,
            index: place.filter(|_| fixed),
            prop: prop.filter(|_| fixed).map(Into::into),
            placement: None,
            removable: fixed && is_removable,
            scoped: scope
                .filter(|_| place.is_some() || prop.is_some() || is_removable || container)
                .map(|scope| Scoped {
                    scope,
                    index: place,
                    prop: prop.map(Into::into),
                    reorder_group: None,
                    container,
                    removable: is_removable,
                    list: is_list,
                }),
            reorder_group: None,
            container: fixed && container,
            label,
            locked: everywhere.filter(|_| !is_fragment).map(Into::into),
            scope: scope.filter(|_| !spread && !is_fragment),
            repeated: element.repeated,
            local: false,
            definition: None,
            external: false,
            module: None,
            project: None,
            html: matches!(origin, Origin::Html(_) | Origin::Drawing(_)),
            drawing: matches!(origin, Origin::Drawing(_)),
            fragment: is_fragment,
            fields,
        };
        match origin {
            Origin::Local(index) => {
                let start = self.parsed.declarations[*index].at;
                layer.local = true;
                layer.project = self.own(origin).map(|c| c.id.clone());
                layer.definition = Some(Definition {
                    line: self.lines.at(start),
                    start: units.at(start),
                });
            }
            Origin::External { module, .. } => {
                layer.external = true;
                layer.module = Some(module.clone());
                layer.project = self.own(origin).map(|c| c.id.clone());
            }
            Origin::Catalog(_) | Origin::Html(_) | Origin::Drawing(_) | Origin::Fragment => {}
        }
        if !(fixed && is_direct) {
            layer.placement = if layer.drawing {
                Some(Reason {
                    by: "drawing".into(),
                    reason: "Part of a drawing".into(),
                    line,
                })
            } else if let Some(shared) = shared {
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
        let access = Access {
            fixed,
            scope,
            container,
        };
        (layer, access)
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
            property.single = spec.kind == Kind::Breakpoints
                && matches!(structure.literal, crate::parse::Literal::Object(_));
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

    /// An attribute of HTML says the same with `width="24"` as with `width={24}`.
    fn number(&self, property: Property, spec: &Spec) -> Property {
        let Some(Value::Text(text)) = &property.value else {
            return property;
        };
        let is_digits = |part: &str| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit());
        let is_number = match text.split_once('.') {
            Some((whole, rest)) => is_digits(whole) && is_digits(rest),
            None => is_digits(text),
        };
        if spec.kind != Kind::Number || property.locked.is_none() || !is_number {
            return property;
        }
        match text.parse().map(Value::Number) {
            Ok(value) if spec.accepts(&value, self.catalog) => Property {
                value: Some(value),
                locked: None,
                line: None,
                ..property
            },
            _ => property,
        }
    }

    /// Never move a child through an expression or a comment whose ownership is unclear.
    fn siblings(&self, parent: &Element) -> Vec<Range> {
        let spots = spots(&self.source, parent);
        if self.visible(parent).len() == spots.len() {
            spots
        } else {
            Vec::new()
        }
    }

    /// The branch of a condition that an element is, with its parentheses, if the other one stays.
    fn branch(&self, element: &Element) -> Option<Range> {
        let Context::Condition(index) = element.context else {
            return None;
        };
        let test = self.parsed.conditionals[index].test;
        (!test.contains(element.outer.start)).then_some(element.outer)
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

    /// Edits the source and lays out what changed, the way it was laid out before. With the new
    /// document, if the source changed.
    pub fn perform(&self, action: &Action) -> Result<(Edited, Option<Document<'a>>), EditError> {
        let edited = self.edit(action)?;
        if edited.source == self.source {
            return Ok((edited, None));
        }
        let (edited, after) = self.arranged(edited);
        // A copy adds nothing that is not there already.
        let places = matches!(
            action,
            Action::Insert { .. }
                | Action::Paste { .. }
                | Action::Reparent { .. }
                | Action::Wrap { .. }
                | Action::Unwrap { .. }
                | Action::Extract { .. }
                | Action::Retag { .. }
        );
        if places {
            self.check_nesting(&after)?;
        }
        Ok((edited, Some(after)))
    }

    /// Refuses what HTML does not allow, unless this version has it as well.
    fn check_nesting(&self, after: &Document) -> Result<(), EditError> {
        let before = self.catalog.nesting(&self.model.layers);
        let problems = self.catalog.nesting(&after.model.layers).into_iter();
        let mut new = problems.filter(|(problem, count)| {
            let old = before.iter().find(|(known, _)| known == problem);
            old.is_none_or(|(_, old)| old < count)
        });
        new.next().map_or(Ok(()), |(problem, _)| {
            Err(EditError::UnavailableComponent(Some(problem)))
        })
    }

    /// Lays out what an edit changed, the way it was laid out before.
    pub fn arranged(&self, mut edited: Edited) -> (Edited, Document<'a>) {
        let read = |source: String| Document::new(source, &self.model.file, self.catalog);
        let mut after = read(edited.source.clone());
        if after.parsed.broken {
            return (edited, after);
        }
        // An element keeps its number, and `starts` are the places right after the edit.
        let starts = after.tidy().starts();
        let styled = (after.style).restyle(&after.source, &after.parsed, &edited.written());
        if !styled.is_empty() {
            after = read(apply(&after.source, &styled));
            edited.lay(
                after.source.to_string(),
                starts.clone(),
                after.tidy().starts(),
            );
        }
        if edited.touched.is_empty() && edited.fresh.is_none() {
            return (edited, after);
        }
        // Elements are followed by their number, because layout never changes their order.
        let old = self.tidy();
        let around = edited.touched.iter().flat_map(|at| old.around(*at));
        let all = edited.touched.iter().copied().chain(around);
        let (mut tidy, mut long) = (Vec::new(), Vec::new());
        let places = after.tidy().starts();
        for at in all {
            let number = edited
                .locate(at)
                .and_then(|to| places.binary_search(&to).ok());
            let Some(number) = number else { continue };
            if old.is_tidy(at) {
                tidy.push(number);
            } else if !old.is_long(at) {
                long.push(number);
            }
        }
        tidy.extend((edited.added.iter()).filter_map(|at| starts.binary_search(at).ok()));
        if let Some(fresh) = edited.fresh {
            let is_new = |number: &usize| fresh.contains(starts[*number]);
            tidy.extend((0..starts.len()).filter(is_new));
        }
        for _ in 0..32 {
            let mut changes = after.tidy().arrange(&tidy, &long);
            if changes.is_empty() {
                break;
            }
            changes.sort_by_key(|c| c.range.start);
            let next = read(apply(&after.source, &changes));
            // Never expected. The edit is right without a layout as well.
            if next.parsed.broken || next.parsed.elements.len() != starts.len() {
                break;
            }
            after = next;
        }
        if after.source != edited.source {
            let laid = after.tidy().starts();
            edited.lay(after.source.to_string(), starts, laid);
        }
        (edited, after)
    }

    fn tidy(&self) -> Tidy<'_> {
        Tidy {
            source: &self.source,
            parsed: &self.parsed,
            style: self.style,
        }
    }

    pub(crate) fn edit(&self, action: &Action) -> Result<Edited, EditError> {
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
            Action::Class {
                id,
                add,
                remove,
                scope,
            } => self.change_classes(id, add, remove, *scope),
            Action::List {
                id,
                name,
                op,
                index,
                to,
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
                    ListChange::Move => {
                        let structure = target.structure.ok_or(EditError::InvalidPath)?;
                        let (Some(index), Some(to)) = (*index, *to) else {
                            return Err(EditError::InvalidIndex);
                        };
                        let change = structure.shift(path, index, to)?;
                        Ok(self.inside(target.element, change))
                    }
                }
            }
            Action::Insert {
                id,
                name,
                index,
                scope,
                slot,
            } => self.insert(id, name, *index, *scope, slot.as_deref()),
            Action::Move { id, to, scope } => self.reorder(id, to, *scope),
            Action::Reparent {
                id,
                parent,
                index,
                scope,
                slot,
            } => self.reparent(id, parent, *index, *scope, slot.as_deref()),
            Action::Wrap {
                id,
                name,
                source,
                to,
                scope,
            } => self.wrap(
                id,
                name,
                source.as_deref(),
                to.as_ref().unwrap_or(id),
                *scope,
            ),
            Action::Extract {
                id,
                name,
                to,
                module,
                scope,
            } => {
                let extraction = Extraction {
                    name,
                    to: to.as_ref().unwrap_or(id),
                    module: module.as_deref(),
                    exported: false,
                };
                self.extract(id, &extraction, *scope)
            }
            Action::Expose {
                id,
                name,
                prop,
                scope,
            } => self.expose(id, name, prop, *scope),
            Action::Unwrap { id, scope } => self.unwrap(id, *scope),
            Action::Retag { id, name, scope } => self.retag(id, name, *scope),
            Action::Paste {
                id,
                source,
                index,
                scope,
                slot,
            } => self.paste(id, source, *index, *scope, slot.as_deref()),
            Action::Duplicate { id, scope } => {
                let (parent, slot) = self.child(self.single(id, *scope)?)?;
                let renamed = rename_ids(&self.ids, slot.range);
                let edited = self.edited(Some(copy(&self.source, slot.range, &renamed)));
                Ok(edited.touching(vec![parent.range.start]))
            }
            Action::Renumber { id } => {
                let own = self.element(self.position(id)?).range;
                let holds = |e: &&Element| e.range.start <= own.start && own.end <= e.range.end;
                // From the inside out.
                let around: Vec<Range> = (self.parsed.elements.iter().filter(holds))
                    .map(|e| e.range)
                    .rev()
                    .collect();
                Ok(Edited::new(&self.source, renumber_ids(&self.ids, &around)))
            }
            Action::Remove { id, scope } => {
                let layer = self.single(id, *scope)?;
                if self.held(self.elements[layer]).is_some() {
                    let moving = self.movable(layer)?;
                    let edited = self.edited(Some(moving.cut));
                    return Ok(edited.touching(vec![moving.parent.range.start]));
                }
                if self.parents[self.elements[layer]].is_none()
                    && let Some(range) = self.branch(self.element(layer))
                {
                    let text = "null".into();
                    return Ok(self.edited(Some(Change { range, text })));
                }
                let (parent, slot) = self.child(layer)?;
                let edited = self.edited(Some(removal(&self.source, slot.range)));
                Ok(edited.touching(vec![parent.range.start]))
            }
            Action::Rule { .. } | Action::Batch { .. } | Action::Undo | Action::Redo => {
                Err(EditError::UnsupportedCommand)
            }
        }
    }

    fn edited(&self, change: Option<Change>) -> Edited {
        Edited::new(&self.source, change.into_iter().collect())
    }

    /// A change inside an element, which may change its layout.
    fn inside(&self, element: &Element, change: Option<Change>) -> Edited {
        self.edited(change).touching(vec![element.range.start])
    }

    /// Where the elements in a range start.
    fn starts_in(&self, range: Range) -> impl Iterator<Item = usize> {
        let starts = self.parsed.elements.iter().map(|e| e.range.start);
        starts.filter(move |at| range.contains(*at))
    }

    /// Puts new source at a place next to other changes.
    fn put(
        &self,
        parent: Option<&Element>,
        target: &Placement,
        text: &str,
        mut changes: Vec<Change>,
    ) -> Edited {
        let start = shift(&changes, target.range.start) + target.before.len();
        changes.push(target.insert(text));
        let mut edited = Edited::new(&self.source, changes).touching(
            parent
                .map(|parent| parent.range.start)
                .into_iter()
                .collect(),
        );
        edited.fresh = Some(Range {
            start,
            end: start + text.len(),
        });
        edited
    }

    /// The layer with an ID, unless code renders it more than once and the command does not want
    /// to change all copies.
    fn single(&self, id: &str, scope: Option<LayerScope>) -> Result<usize, EditError> {
        let index = self.position(id)?;
        if self.access[index].is_open(scope) {
            Ok(index)
        } else {
            Err(EditError::SharedNode(self.because(index)))
        }
    }

    fn container(&self, id: &str, scope: Option<LayerScope>) -> Result<usize, EditError> {
        let index = self.position(id)?;
        let access = &self.access[index];
        if access.container && access.is_open(scope) {
            Ok(index)
        } else {
            Err(EditError::NotContainer)
        }
    }

    /// Whether a layer is a line of text that something new can be in, such as a line break.
    fn is_line_for(&self, id: &str, scope: Option<LayerScope>, names: &[&str]) -> bool {
        let Ok(index) = self.position(id) else {
            return false;
        };
        self.access[index].is_open(scope)
            && (self.known(index)).is_some_and(|line| self.catalog.is_line_for(line, names))
    }

    /// Why a layer has to stay as it is, and what can be done instead.
    fn because(&self, layer: usize) -> String {
        let Some(placement) = &self.model.layers[layer].placement else {
            return "Code renders this layer more than once. Change it in the source.".into();
        };
        let reason = &placement.reason;
        match placement.by.as_str() {
            "root" => {
                format!("{reason}, so nothing can be next to it. Put a container around it first.")
            }
            "prop" => {
                "This is a property of the layer around it. Select that one to change it.".into()
            }
            _ => format!("{reason}. Change it in the source."),
        }
    }

    /// The parent and the place of an element that can leave it without changing the code around.
    fn child(&self, layer: usize) -> Result<(&Element, &Slot), EditError> {
        let (parent, index) = self.parents[self.elements[layer]]
            .ok_or_else(|| EditError::NotChild(self.because(layer)))?;
        let parent = &self.parsed.elements[parent];
        Ok((parent, &parent.slots[index]))
    }

    /// The element that has this one as the value of a property.
    fn held(&self, element: usize) -> Option<(&Element, &Held)> {
        let (parent, index) = self.holders[element]?;
        let parent = &self.parsed.elements[parent];
        Some((parent, &parent.held[index]))
    }

    /// What moves with an element that can leave its place, and what goes away there.
    fn movable(&self, layer: usize) -> Result<Moving<'_>, EditError> {
        let index = self.elements[layer];
        let Some((parent, held)) = self.held(index) else {
            let (parent, slot) = self.child(layer)?;
            return Ok(Moving {
                parent,
                range: slot.range,
                cut: removal(&self.source, slot.range),
                braces: slot.element != slot.range.start,
                code: false,
                child: true,
            });
        };
        let attribute = &parent.attributes[held.attribute];
        let (holder, _) = self.holders[index].unwrap_or_default();
        let origin = self.origins[holder].as_ref();
        let specs = origin.map(|o| self.specs(parent, o)).unwrap_or_default();
        if (attribute.name().and_then(|name| spec_of(&specs, name))).is_some_and(|s| s.required) {
            return Err(EditError::RequiredProperty);
        }
        Ok(Moving {
            parent,
            range: held.value,
            cut: self.cut(parent, attribute.range()),
            braces: false,
            code: !held.alone,
            child: false,
        })
    }

    /// Where a property of a layer can take an element, and whether nothing is there.
    fn opening(
        &self,
        id: &str,
        name: &str,
        scope: Option<LayerScope>,
    ) -> Result<(usize, Placement, bool), EditError> {
        let layer = self.single(id, scope)?;
        let index = self.elements[layer];
        let element = &self.parsed.elements[index];
        let origin = (self.origins[index].as_ref())
            .filter(|origin| {
                !matches!(
                    origin,
                    Origin::Html(_) | Origin::Drawing(_) | Origin::Fragment
                )
            })
            .ok_or(EditError::UnknownProperty)?;
        let specs = self.specs(element, origin);
        let spec = spec_of(&specs, name).ok_or(EditError::UnknownProperty)?;
        let is_held = (element.held.iter())
            .any(|held| element.attributes[held.attribute].name() == Some(name));
        if !spec.takes_elements() && !is_held {
            return Err(EditError::UnknownProperty);
        }
        if element.has_spread() || named(element, name).nth(1).is_some() {
            return Err(EditError::LockedProperty);
        }
        let attribute = element.attributes.iter().find(|a| a.name() == Some(name));
        let Some(Attribute::Named {
            range,
            name_end,
            value,
            ..
        }) = attribute
        else {
            let text = format!("{name}={{\0}}");
            let added = attribute::add_text(&self.source, element, name, &text, &[]);
            let (before, after) = added.text.split_once('\0').unwrap_or_default();
            let target = Placement {
                range: added.range,
                indent: indent_of(&self.source, added.range.start).into(),
                before: before.into(),
                after: after.into(),
            };
            return Ok((layer, target, true));
        };
        let (is_nothing, is_text) = match value {
            Some((_, Initializer::Quoted)) => (false, true),
            Some((_, Initializer::Expression(range, literal))) => (
                matches!(range.of(&self.source), "null" | "undefined" | "false"),
                matches!(scalar(literal), Some(Value::Text(_))),
            ),
            _ => (false, false),
        };
        if !is_held && !is_nothing && !is_text {
            return Err(EditError::LockedProperty);
        }
        let target = Placement {
            range: Range {
                start: *name_end,
                end: range.end,
            },
            indent: indent_of(&self.source, *name_end).into(),
            before: "={".into(),
            after: "}".into(),
        };
        Ok((layer, target, is_nothing))
    }

    /// Whether a component can be where an element is.
    fn stays(&self, layer: usize, child: &Placed) -> Result<(), EditError> {
        let index = self.elements[layer];
        if let Some((parent, held)) = self.held(index) {
            let around = self.holders[index].and_then(|(parent, _)| self.layers[parent]);
            let prop = parent.attributes[held.attribute].name().unwrap_or_default();
            let Some(around) = around else {
                return Ok(());
            };
            return (self.catalog).accepts_in(Some(self.placed(around)), prop, child);
        }
        let around = self.around(layer);
        if around.is_none() {
            return Ok(());
        }
        self.can_hold(around, child)
    }

    /// Whether a component can be a child of an element. A fragment holds what the layer around it
    /// does.
    fn can_hold(&self, element: Option<usize>, child: &Placed) -> Result<(), EditError> {
        if let Some(index) = element
            && let Some(layer) = self.layers[index]
            && self.model.layers[layer].fragment
        {
            if let Some((parent, held)) = self.held(index) {
                let around = self.holders[index].and_then(|(parent, _)| self.layers[parent]);
                let around = around.map(|around| self.placed(around));
                let prop = parent.attributes[held.attribute].name().unwrap_or_default();
                return self.catalog.accepts_in(around, prop, child);
            }
            return self.can_hold(self.parents[index].map(|(parent, _)| parent), child);
        }
        let parent = element.and_then(|index| Some(self.placed(self.layers[index]?)));
        self.catalog.accepts(parent, child)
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
        let added = attribute::add(&self.source, target.element, name, value, &order);
        self.inside(target.element, Some(added))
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
        if let ([Step::Name(step)], None, Kind::Style | Kind::Object) =
            (path, target.attribute, target.spec.kind)
        {
            let style = Value::Record(Members(vec![(step.clone(), value.clone())]));
            let style = normal(target.spec, &style);
            check(target.spec, &style, self.catalog)?;
            return Ok(self.attribute(&target, name, &style));
        }
        if !path.is_empty() {
            let structure = target.structure.ok_or(EditError::InvalidPath)?;
            return Ok(self.inside(target.element, structure.set(path, value)?));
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
            return content
                .change(name, text, &self.style)
                .map(|c| self.inside(target.element, Some(c)));
        }
        if is_same && target.attribute.is_some() {
            return Ok(self.edited(None));
        }
        let value = &normal(target.spec, value);
        let is_same = target
            .field
            .is_some_and(|f| f.value.as_ref() == Some(value));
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
        attribute::change(&self.source, attribute, value)
            .map(|c| self.inside(target.element, Some(c)))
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
            let change = structure.unset(path)?;
            // An empty style says nothing.
            if let Some(attribute) = target.attribute
                && change.is_some()
                && target.spec.kind == Kind::Style
                && structure.parts().len() == 1
            {
                return Ok(self.without(target.element, attribute.range()));
            }
            return Ok(self.inside(target.element, change));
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

    /// Changes some classes and leaves the others. Code that chooses between classes is not touched.
    fn change_classes(
        &self,
        id: &str,
        add: &[String],
        remove: &[String],
        scope: Option<LayerScope>,
    ) -> Result<Edited, EditError> {
        const NAME: &str = "className";
        let target = self.target(id, NAME, scope)?;
        if !add.iter().chain(remove).all(|name| classes::is_name(name)) {
            return Err(EditError::InvalidValue);
        }
        let text = match target.field.and_then(|f| f.value.as_ref()) {
            Some(Value::Text(text)) => text,
            None if target.attribute.is_none() => "",
            _ => return Err(EditError::LockedProperty),
        };
        let now = classes::split(text);
        let next = classes::change(&now, add, remove);
        if next == now {
            Ok(self.edited(None))
        } else if next.is_empty() {
            self.unset(id, NAME, &[], scope)
        } else {
            self.set(id, NAME, &Value::Text(next.join(" ")), &[], scope)
        }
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
            return Ok(self.inside(target.element, structure.insert(path, index, value)?));
        }
        let takes_list =
            matches!(target.spec.kind, Kind::Breakpoints | Kind::List) || target.spec.tracks;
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
            return Ok(self.inside(target.element, removed));
        }
        if target.spec.required {
            return Err(EditError::RequiredProperty);
        }
        Ok(self.without(target.element, attribute.range()))
    }

    /// Removes an attribute.
    fn without(&self, element: &Element, range: Range) -> Edited {
        self.inside(element, Some(self.cut(element, range)))
    }

    fn cut(&self, element: &Element, range: Range) -> Change {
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
        if print::is_blank(gap.of(&self.source)) {
            Change {
                range: Range {
                    start: previous,
                    end: range.end,
                },
                text: String::new(),
            }
        } else {
            removal(&self.source, range)
        }
    }

    /// Where a new child goes: inside a layer, or in what the screen shows. Without an element, it
    /// takes the place of nothing.
    fn place(
        &self,
        id: &str,
        index: Option<usize>,
        scope: Option<LayerScope>,
        slot: Option<&str>,
        given: &[Placed],
    ) -> Result<(Placement, Option<&Element>), EditError> {
        let holds = |element: Option<usize>| {
            let mut given = given.iter();
            given.try_for_each(|place| self.can_hold(element, place))
        };
        if let Some(slot) = slot {
            let (layer, target, _) = self.opening(id, slot, scope)?;
            let parent = Some(self.placed(layer));
            for place in given {
                self.catalog.accepts_in(parent, slot, place)?;
            }
            return Ok((target, Some(self.element(layer))));
        }
        let inside = |element: usize| {
            holds(Some(element))?;
            let element = &self.parsed.elements[element];
            Ok((self.placement(element, index)?, Some(element)))
        };
        if id != ROOT {
            let names: Vec<&str> = given.iter().filter_map(|place| place.name).collect();
            let layer = if self.is_line_for(id, scope, &names) {
                self.position(id)?
            } else {
                self.container(id, scope)?
            };
            return inside(self.elements[layer]);
        }
        self.check_syntax()?;
        let blank = match self.parsed.root.ok_or(EditError::NoRoot)? {
            Root::Nothing(range) => range,
            Root::Element(start) => {
                let index = self.parsed.element_at(start).ok_or(EditError::NoRoot)?;
                let element = &self.parsed.elements[index];
                if !(element.fragment && is_blank_element(&self.source, element)) {
                    if let Some(layer) = self.layers[index] {
                        self.container(&self.model.layers[layer].id, scope)?;
                    }
                    return inside(index);
                }
                element.range
            }
        };
        if index.is_some_and(|index| index > 0) {
            return Err(EditError::InvalidIndex);
        }
        holds(None)?;
        let indent = indent_of(&self.source, blank.start).into();
        Ok((Placement::instead(blank, indent), None))
    }

    /// Where a child of what the screen shows goes, and where that starts unless it is nothing.
    pub(crate) fn root_place(
        &self,
        index: Option<usize>,
    ) -> Result<(Placement, Option<usize>), EditError> {
        let (place, element) = self.place(ROOT, index, None, None, &[])?;
        Ok((place, element.map(|element| element.range.start)))
    }

    /// One more level of indentation.
    fn deeper(&self, indent: &str) -> String {
        format!("{indent}{}", self.style.deeper(indent, &self.source))
    }

    /// Refuses a place that cannot get anything, whatever it is.
    fn reach(
        &self,
        id: &str,
        scope: Option<LayerScope>,
        slot: Option<&str>,
    ) -> Result<(), EditError> {
        match slot {
            Some(slot) => self.opening(id, slot, scope).map(drop),
            None if id == ROOT => Ok(()),
            None => self.container(id, scope).map(drop),
        }
    }

    /// Puts tags around characters of a text in the element that starts at `node`.
    pub(crate) fn wrap_text(
        &self,
        node: usize,
        name: &str,
        characters: (usize, Option<usize>),
        tags: (&str, &str),
    ) -> Result<Change, EditError> {
        let element = self.parsed.element_at(node).ok_or(EditError::UnknownNode)?;
        let element = &self.parsed.elements[element];
        Content::read(&self.source, &self.parsed, element).wrap(name, characters, tags)
    }

    fn placement(&self, parent: &Element, index: Option<usize>) -> Result<Placement, EditError> {
        let spots = spots(&self.source, parent);
        if index.is_some_and(|index| index > spots.len()) {
            return Err(EditError::InvalidIndex);
        }
        Ok(Placement::new(
            &self.source,
            parent,
            &spots,
            index,
            &self.style,
        ))
    }

    /// The name a component has at `at`, and whether it has to be imported.
    fn reference(&self, name: &str, at: usize) -> Result<(String, bool), EditError> {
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
            return Ok((tag, false));
        }
        if self.parsed.names.contains(name) {
            return Err(EditError::NameConflict(name.into()));
        }
        Ok((name.into(), true))
    }

    /// The first import with names in braces, which can take another one.
    fn extendable(&self) -> Option<&crate::parse::Import> {
        self.imports().find(|import| !import.names.is_empty())
    }

    /// The components that are imported as they are, with the import and their place in it.
    fn known_names(&self) -> impl Iterator<Item = (&str, &crate::parse::Import, usize)> {
        self.imports().flat_map(|import| {
            let names = import.names.iter().enumerate();
            let names = names.filter(|(_, n)| {
                !n.is_type && n.local == n.imported && self.catalog.component(&n.local).is_some()
            });
            names.map(move |(index, n)| (n.local.as_str(), import, index))
        })
    }

    /// The imported components that this version uses and the next one does not.
    pub fn dropped(&self, after: &Document) -> Vec<String> {
        let unused: Vec<_> = (after.known_names())
            .filter(|(name, ..)| !after.parsed.used.contains(*name))
            .map(|(name, ..)| name)
            .collect();
        let used = self
            .known_names()
            .filter(|(name, ..)| self.parsed.used.contains(*name));
        used.filter(|(name, ..)| unused.contains(name))
            .map(|(name, ..)| name.to_owned())
            .collect()
    }

    /// The source without the import of a component, if nothing uses that.
    pub fn without_import(&self, name: &str) -> Option<String> {
        if self.parsed.used.contains(name) {
            return None;
        }
        let (_, import, index) = self.known_names().find(|(own, ..)| *own == name)?;
        let change = imports::remove(&self.source, import, index, &self.style)?;
        Some(apply(&self.source, &[change]))
    }

    /// The imports that nothing needs any more after elements went into another file.
    pub fn orphans(&self, action: &Action, after: &Document) -> Vec<String> {
        let Action::Extract {
            module: Some(_), ..
        } = action
        else {
            return Vec::new();
        };
        self.idle_in(&after.source)
    }

    /// The names that this version uses and that another one only imports.
    pub(crate) fn idle_in(&self, other: &str) -> Vec<String> {
        let old = extract::idle(&self.source);
        let mut new = extract::idle(other);
        new.retain(|name| !old.contains(name));
        new
    }

    /// Text whose lines are part of a value.
    pub(crate) fn verbatim(&self) -> &[Range] {
        &self.parsed.verbatim
    }

    /// Where an `extract` of these layers takes its code from.
    pub(crate) fn stretch(&self, id: &str, to: &str) -> Result<Range, EditError> {
        Ok(self.extracted(self.position(id)?, to)?.0)
    }

    /// The source with other elements in place of a layer and those next to it. They get the layout
    /// of the file, if the layer had it.
    pub(crate) fn replaced(&self, id: &str, range: Range, text: String) -> Option<String> {
        let layer = self.position(id).ok()?;
        let at = self.element(layer).range.start;
        let mut around = self.tidy().around(at);
        around.extend(self.direct(layer).map(|parent| parent.range.start));
        let tidy = self.tidy().is_tidy(at);
        let length = text.len();
        let mut edited = self.edited(Some(Change { range, text })).touching(around);
        edited.fresh = tidy.then_some(Range {
            start: range.start,
            end: range.start + length,
        });
        let (_, after) = self.arranged(edited);
        (!after.parsed.broken).then(|| after.source.into_owned())
    }

    /// The source without the import of any name, if nothing uses that.
    pub fn without_name(&self, name: &str) -> Option<String> {
        let is_idle = extract::idle(&self.source).iter().any(|own| own == name);
        is_idle.then(|| extract::without(&self.source, name, &self.style))
    }

    /// The change that imports components.
    fn import(&self, names: &[&str]) -> Option<Change> {
        if names.is_empty() {
            return None;
        }
        match self.extendable() {
            Some(import) => imports::extend(&self.source, import, names, &self.style),
            None => Some(self.new_import(Clause::Names(names), &self.catalog.module)),
        }
    }

    fn new_import(&self, clause: Clause, module: &str) -> Change {
        imports::create(&self.source, &self.parsed.head, module, clause, &self.style)
    }

    /// How a file names another one, in the way of the imports of this one.
    fn named_in(&self, file: &str, path: &str) -> String {
        let project = &self.catalog.project;
        let used: Vec<&str> = self.parsed.modules.iter().map(String::as_str).collect();
        project.specifier_of(file, &project.from_of(path, &used), &used)
    }

    /// How this file imports a new one, given its path from here, such as `./card`.
    pub(crate) fn beside(&self, module: &str) -> String {
        let file = &self.model.file;
        self.named_in(file, &path_from(file, &format!("{module}.tsx")))
    }

    /// The name of a component of the app at `at`, and the import it may need.
    fn reference_own(&self, own: usize, at: usize) -> (String, Option<Change>) {
        let project = &self.catalog.project;
        let component = &project.components[own];
        let (name, export) = (&component.component.name, &component.export);
        let file = &self.model.file;
        let is_it = |module: &str, name: &str| project.find(file, module, name) == Some(own);
        let scopes = Scopes::new(&self.parsed);
        // A file does not import itself.
        if component.modules.contains(&module_of_file(file))
            && let Some(declared) = scopes.resolve(name, at)
            && self.parsed.declarations[declared].is_top
        {
            return (name.clone(), None);
        }
        for (local, module, name) in &self.parsed.bindings {
            if scopes.is_declared(local, at) {
                continue;
            }
            if is_it(module, name) {
                return (local.into(), None);
            }
            if name == "*" && is_it(module, export) {
                return (format!("{local}.{export}"), None);
            }
        }
        let mut tag = name.clone();
        let mut number = 2;
        while self.parsed.names.contains(&tag) {
            tag = format!("{name}{number}");
            number += 1;
        }
        let named = if tag == *export {
            tag.clone()
        } else {
            format!("{export} as {tag}")
        };
        let is_default = export == "default";
        let same = (self.parsed.imports.iter())
            .find(|i| !is_default && !i.names.is_empty() && is_it(&i.module, export));
        if let Some(same) = same {
            let import = imports::extend(&self.source, same, &[&named], &self.style);
            return (tag, import);
        }
        let used: Vec<&str> = self.parsed.modules.iter().map(String::as_str).collect();
        let module = project.specifier_of(file, &component.from, &used);
        let names = [named.as_str()];
        let clause = if is_default {
            Clause::Default(&tag)
        } else {
            Clause::Names(&names)
        };
        let import = self.new_import(clause, &module);
        (tag, Some(import))
    }

    /// The code of a preset, the tag in it and the import it may need.
    fn snippet(
        &self,
        preset: &Preset,
        at: usize,
    ) -> Result<(String, String, Option<Change>), EditError> {
        let (tag, is_missing) = self.reference(preset.component(), at)?;
        let import = is_missing.then(|| self.import(&[preset.component()]));
        Ok((
            preset.template.replace("{tag}", &tag),
            tag,
            import.flatten(),
        ))
    }

    /// The catalog name of a layer. The name of any other component means nothing to the catalog.
    fn known(&self, layer: usize) -> Option<&str> {
        let layer = &self.model.layers[layer];
        let is_known = !layer.drawing && !layer.local && !layer.external && !layer.fragment;
        is_known.then_some(layer.name.as_str())
    }

    /// The same for the rules of HTML.
    fn placed(&self, layer: usize) -> Placed<'_> {
        self.catalog.placed(&self.model.layers[layer])
    }

    /// Copied elements with the names they have at `at`. Adds what has to be imported.
    fn printed<'s>(
        &self,
        snippet: &'s Snippet,
        at: usize,
        indent: &str,
        missing: &mut Vec<&'s str>,
    ) -> Result<String, EditError> {
        let mut tags = HashMap::new();
        for name in snippet.names() {
            let (tag, is_missing) = self.reference(name, at)?;
            if is_missing {
                missing.push(name);
            }
            tags.insert(name, tag);
        }
        Ok(snippet.print(&tags, indent, newline(&self.source)))
    }

    fn insert(
        &self,
        id: &str,
        name: &str,
        index: Option<usize>,
        scope: Option<LayerScope>,
        slot: Option<&str>,
    ) -> Result<Edited, EditError> {
        let project = &self.catalog.project.components;
        let own = project.iter().enumerate();
        if let Some((own, template)) = own.filter_map(|(i, c)| Some((i, c.template(name)?))).next()
        {
            let place = Placed {
                title: &project[own].component.name,
                root: project[own].root.as_deref(),
                ..Placed::default()
            };
            let (target, element) = self.place(id, index, scope, slot, &[place])?;
            let layer = element.and_then(|element| self.parsed.element_at(element.range.start));
            let layer = layer.and_then(|element| self.layers[element]);
            let parent = layer.map(|layer| &self.model.layers[layer].name);
            let parents = project[own].parents.as_ref();
            if parents.is_some_and(|p| parent.is_none_or(|parent| !p.contains(parent))) {
                return Err(EditError::UnavailableComponent(None));
            }
            let at = element.map_or(target.range.start, |element| element.range.start);
            let (tag, import) = self.reference_own(own, at);
            let code = template.replace("{tag}", &tag);
            return Ok(self.put(element, &target, &code, Vec::from_iter(import)));
        }
        // Snippets are selected by name, never supplied as code by the client.
        let preset = self.catalog.preset(name);
        let plain = self.catalog.template(name).filter(|_| preset.is_none());
        let Some(component) = preset.map(Preset::component).or(plain.map(|_| name)) else {
            self.reach(id, scope, slot)?;
            return Err(self.catalog.unavailable(name));
        };
        let (target, element) = self.place(id, index, scope, slot, &[Placed::named(component)])?;
        let at = element.map_or(target.range.start, |element| element.range.start);
        let section = element.filter(|_| slot.is_none());
        let cells = section.map_or(Vec::new(), |section| self.cells_for(component, section));
        let Some(preset) = preset else {
            let cells = cells.iter().filter_map(|cell| self.catalog.template(cell));
            let cells: String = cells.collect();
            let code = if cells.is_empty() {
                plain.unwrap_or_default().to_owned()
            } else {
                format!("<tr>{cells}</tr>")
            };
            return Ok(self.put(element, &target, &code, Vec::new()));
        };
        if !cells.is_empty() {
            return self.insert_row(preset, &cells, element, &target);
        }
        let Some(starter) = &preset.starter else {
            let (snippet, _, import) = self.snippet(preset, at)?;
            return Ok(self.put(element, &target, &snippet, Vec::from_iter(import)));
        };
        let starter = Snippet::starter(starter, self.catalog)?;
        let (tag, is_missing) = self.reference(preset.component(), at)?;
        let mut missing = Vec::from_iter(is_missing.then(|| preset.component()));
        let (outer, newline) = (&target.indent, newline(&self.source));
        let inner = self.deeper(outer);
        let content = self.printed(&starter, at, &inner, &mut missing)?;
        let code = preset.template.replace("{tag}", &tag);
        let open = code.strip_suffix(" />").unwrap_or(&code);
        let code = format!("{open}>{newline}{inner}{content}{newline}{outer}</{tag}>");
        let import = Vec::from_iter(self.import(&missing));
        Ok(self.put(element, &target, &code, import))
    }

    /// The cells of a new row, as many as another row of the same table has.
    fn cells_for(&self, row: &str, section: &Element) -> Vec<&'static str> {
        let kinds = match row {
            "TableRow" => ["TableHead", "TableCell"],
            "tr" => ["th", "td"],
            _ => return Vec::new(),
        };
        let name = |element: usize| {
            let layer = self.layers[element]?;
            self.known(layer)
        };
        let children = |element: usize| {
            let slots = self.parsed.elements[element].slots.iter();
            slots.filter_map(|slot| self.parsed.element_at(slot.element))
        };
        let Some(section) = self.parsed.element_at(section.range.start) else {
            return Vec::new();
        };
        let rows_in = |section: usize| children(section).filter(|e| name(*e) == Some(row));
        let own: Vec<usize> = rows_in(section).collect();
        let table = self.parents[section].map(|(table, _)| table);
        let table = table.filter(|table| matches!(name(*table), Some("Table" | "table")));
        let others = table.into_iter().flat_map(children).flat_map(rows_in);
        let usual = match name(section) {
            Some("TableHeader" | "thead") => kinds[0],
            _ => kinds[1],
        };
        for (index, other) in own.iter().copied().chain(others).enumerate() {
            let element = &self.parsed.elements[other];
            if element.slots.is_empty() {
                continue;
            }
            // Code decides how many there are.
            let is_open = element.slots.iter().any(|slot| slot.list);
            if is_open || self.visible(element).len() > element.slots.len() {
                return Vec::new();
            }
            let cells = element.slots.iter().flat_map(|slot| {
                let cell = self.parsed.element_at(slot.element);
                let written = cell.and_then(name);
                let kind = kinds.into_iter().find(|kind| written == Some(kind));
                let kind = kind.filter(|_| index < own.len()).unwrap_or(usual);
                let layer = cell.and_then(|cell| self.layers[cell]);
                let count = layer.map_or(1, |layer| self.span(layer));
                std::iter::repeat_n(kind, count)
            });
            return cells.collect();
        }
        Vec::new()
    }

    /// How many columns a cell takes.
    fn span(&self, layer: usize) -> usize {
        let fields = &self.model.layers[layer].fields;
        let value = fields.iter().find(|f| f.name == "colSpan");
        match value.and_then(|field| field.value.as_ref()) {
            #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
            Some(Value::Number(count)) => count.clamp(1.0, 100.0) as usize,
            _ => 1,
        }
    }

    fn insert_row(
        &self,
        preset: &Preset,
        cells: &[&'static str],
        element: Option<&Element>,
        target: &Placement,
    ) -> Result<Edited, EditError> {
        let at = element.map_or(target.range.start, |element| element.range.start);
        let (tag, is_missing) = self.reference(preset.component(), at)?;
        let mut missing = Vec::from_iter(is_missing.then(|| preset.component()));
        let mut tags: Vec<(&str, String)> = Vec::new();
        for cell in cells {
            if tags.iter().any(|(name, _)| name == cell) {
                continue;
            }
            let (tag, is_missing) = self.reference(cell, at)?;
            missing.extend(is_missing.then_some(*cell));
            tags.push((cell, tag));
        }
        let code = preset.template.replace("{tag}", &tag);
        let mut code = format!("{}>", code.strip_suffix(" />").unwrap_or(&code));
        for cell in cells {
            let tag = tags.iter().find(|(name, _)| name == cell);
            if let (Some((_, tag)), Some(cell)) = (tag, self.catalog.preset(cell)) {
                code += &cell.template.replace("{tag}", tag);
            }
        }
        code += &format!("</{tag}>");
        let import = Vec::from_iter(self.import(&missing));
        Ok(self.put(element, target, &code, import))
    }

    fn reparent(
        &self,
        id: &str,
        to: &str,
        index: Option<usize>,
        scope: Option<LayerScope>,
        into: Option<&str>,
    ) -> Result<Edited, EditError> {
        let layer = self.single(id, scope)?;
        let moving = self.movable(layer)?;
        let (parent, range) = (moving.parent, moving.range);
        let opened = into.map(|slot| self.opening(to, slot, scope)).transpose()?;
        let to = match &opened {
            Some((layer, ..)) => *layer,
            None if self
                .known(layer)
                .is_some_and(|tag| self.is_line_for(to, scope, &[tag])) =>
            {
                self.position(to)?
            }
            None => self.container(to, scope)?,
        };
        let container = self.element(to);
        if range.contains(container.range.start) {
            return Err(EditError::OwnDescendant);
        }
        let is_slot = opened.is_some();
        let (mut target, is_empty) = match opened {
            Some((_, target, is_empty)) => (target, is_empty),
            None => (self.placement(container, index)?, true),
        };
        if let Some(prop) = into {
            let own = &self.model.layers[layer];
            let own = (own.prop.as_ref()).or(own.scoped.as_ref().and_then(|s| s.prop.as_ref()));
            if parent.range == container.range && own.is_some_and(|own| own == prop) {
                return Ok(self.edited(None));
            }
            if !is_empty {
                return Err(EditError::OccupiedSlot);
            }
            let (parent, child) = (self.placed(to), self.placed(layer));
            self.catalog.accepts_in(Some(parent), prop, &child)?;
        } else if moving.child && parent.range == container.range {
            let spots = spots(&self.source, container);
            let from = spots.iter().position(|spot| *spot == range);
            let to = index.unwrap_or(spots.len());
            if from.is_some_and(|from| to == from || to == from + 1) {
                return Ok(self.edited(None));
            }
            // The spaces next to a text stay where they are.
            let group = self.siblings(container);
            if let Some(from) = from.filter(|_| group.len() > container.slots.len()) {
                let to = if to > from { to - 1 } else { to };
                let edited = Edited::reorder(&self.source, &group, from, to);
                return Ok(edited.touching(vec![container.range.start]));
            }
        } else {
            self.can_hold(Some(self.elements[to]), &self.placed(layer))?;
        }
        let scopes = Scopes::new(&self.parsed);
        if !scopes.is_same_scope(range.start, container.range.start) {
            return Err(EditError::DifferentScope);
        }
        let mut touched = vec![parent.range.start, container.range.start];
        touched.extend(self.starts_in(range));
        if is_slot && moving.braces {
            // The braces around the code become those of the property.
            target.before.pop();
            target.after.remove(0);
        } else if !is_slot && moving.code {
            target.before.push('{');
            target.after.insert(0, '}');
        }
        let verbatim = &self.parsed.verbatim;
        let edited = Edited::relocate(&self.source, range, &target, verbatim, moving.cut);
        Ok(edited.touching(touched))
    }

    /// The element around an element, if that is a layer.
    fn around(&self, layer: usize) -> Option<usize> {
        let (parent, _) = self.parents[self.elements[layer]]?;
        self.layers[parent].map(|_| parent)
    }

    /// Whether every layer among these elements can be directly inside `parent`.
    fn all_fit(
        &self,
        parent: &str,
        elements: impl Iterator<Item = Range>,
    ) -> Result<(), EditError> {
        let parent = Placed::named(parent);
        self.all(elements, |child| self.catalog.accepts(Some(parent), child))
    }

    fn all(
        &self,
        mut elements: impl Iterator<Item = Range>,
        fits: impl Fn(&Placed) -> Result<(), EditError>,
    ) -> Result<(), EditError> {
        elements.try_for_each(|range| {
            let element = self.parsed.element_at(range.start);
            let layer = element.and_then(|element| self.layers[element]);
            layer.map_or(Ok(()), |layer| fits(&self.placed(layer)))
        })
    }

    /// The children that are not blank text, and where they are.
    fn visible<'e>(&self, element: &'e Element) -> Vec<(&'e Child, Range)> {
        visible(&self.source, element).collect()
    }

    /// The element that a layer is a child of, without code in between.
    fn direct(&self, layer: usize) -> Option<&Element> {
        self.parents[self.elements[layer]]
            .map(|(parent, _)| &self.parsed.elements[parent])
            .filter(|_| self.element(layer).context == Context::Element)
    }

    /// A layer and its siblings up to another one.
    fn run(&self, layer: usize, last: &Element) -> Result<Vec<Range>, EditError> {
        let element = self.element(layer);
        if element.range == last.range {
            return Ok(vec![element.range]);
        }
        let apart = || EditError::NotSiblings("Only elements next to each other can become one.");
        let children = self.visible(self.direct(layer).ok_or_else(apart)?);
        let place = |e: &Element| children.iter().position(|(_, range)| *range == e.range);
        let (Some(from), Some(to)) = (place(element), place(last)) else {
            return Err(apart());
        };
        let between = &children[from.min(to)..=from.max(to)];
        // Never take code along whose ownership is unclear.
        if !between.iter().all(|(c, _)| matches!(c, Child::Element(_))) {
            return Err(apart());
        }
        Ok(between.iter().map(|(_, range)| *range).collect())
    }

    /// What becomes a component: a layer up to a sibling with the code that decides about them. The
    /// key stays with its instance.
    fn extracted(&self, layer: usize, to: &str) -> Result<(Range, Option<Change>), EditError> {
        let (own, last) = (self.elements[layer], self.elements[self.position(to)?]);
        if own == last {
            let element = self.element(layer);
            return Ok((element.range, self.key(element)));
        }
        let slot = |element: usize| {
            let (parent, place) = self.parents[element]?;
            let slot = &self.parsed.elements[parent].slots[place];
            Some((parent, slot.range, slot.list))
        };
        match (slot(own), slot(last)) {
            (Some((parent, one, in_list)), Some((other, two, with_list))) if parent == other => {
                if in_list || with_list {
                    return Err(EditError::NotSiblings(
                        "One of these elements is there for every item of a list. Select only that one, or the element around them.",
                    ));
                }
                let range = Range {
                    start: one.start.min(two.start),
                    end: one.end.max(two.end),
                };
                Ok((range, None))
            }
            _ => Err(EditError::NotSiblings(
                "Select elements that are next to each other.",
            )),
        }
    }

    /// The source of a file with the component that an `extract` with a module is about.
    pub fn extract_file(
        &self,
        id: &str,
        name: &str,
        to: &str,
        module: Option<&str>,
        scope: Option<LayerScope>,
    ) -> Result<String, EditError> {
        extract::check_name(name, &self.model.file, module)?;
        let home = path_from(
            &self.model.file,
            &format!("{}.tsx", module.unwrap_or("./new")),
        );
        let extraction = Extraction {
            name,
            to,
            module: None,
            exported: true,
        };
        let edited = self.extract(id, &extraction, scope)?;
        let (_, after) = self.arranged(edited);
        let (range, key) = self.extracted(self.position(id)?, to)?;
        let locals = Locals::read(&self.source, &self.style);
        let needs = locals.needs(range, key.map(|k| k.range), true)?;
        let code = extract::function_named(&after.source, name).unwrap_or_default();
        let types: Vec<&str> = needs.types.iter().map(String::as_str).collect();
        let types = (!types.is_empty()).then(|| {
            let module = self.named_in(&home, &self.model.file);
            imports::types(
                &self.source,
                &self.parsed.head,
                &module,
                &types,
                &self.style,
            )
        });
        let folder = |path: &str| path.rfind('/').map(|at| path[..at].to_owned());
        let is_near = folder(&home) == folder(&self.model.file);
        let called = |module: &str| {
            let is_relative = matches!(module, "." | "..")
                || module.starts_with("./")
                || module.starts_with("../");
            if is_near || !is_relative {
                return module.to_owned();
            }
            relative_to(&home, &path_from(&self.model.file, module))
        };
        let top = extract::carried(&self.source, &needs.imports, &called, types, &self.style);
        Ok(format!("{top}{code}{}", newline(&self.source)))
    }

    fn extract(
        &self,
        id: &str,
        given: &Extraction,
        scope: Option<LayerScope>,
    ) -> Result<Edited, EditError> {
        self.position(given.to)?;
        let layer = self.single(id, scope)?;
        let element = self.element(layer);
        let (range, key) = self.extracted(layer, given.to)?;
        let name = given.name;
        extract::check_name(name, &self.model.file, given.module)?;
        if self.parsed.names.contains(name) {
            let why = format!("{name} already means something else in this file.");
            return Err(EditError::NameTaken(why));
        }
        self.stays(layer, &Placed::default())?;
        let without = key.as_ref().map(|key| key.range);
        let (exported, module) = (given.exported, given.module);
        let alone = exported || module.is_some();
        let locals = Locals::read(&self.source, &self.style);
        let needs = locals.needs(range, without, alone)?;
        // The code of a prop goes on the lines of the instance.
        let line = indent_of(&self.source, range.start);
        let given = |prop: &locals::Prop| {
            let name = &prop.own.name;
            let Some(own) = needs.moved.iter().find(|m| m.text == *name) else {
                return format!(" {name}={{{}}}", prop.value);
            };
            let changes = reindent(&self.source, own.range, line, &self.parsed.verbatim);
            let text = apply(&self.source, &changes);
            let end = text.len() - (self.source.len() - own.range.end);
            format!(" {name}={{{}}}", &text[own.range.start..end])
        };
        let props: String = needs.props.iter().map(given).collect();
        let moved = key.as_ref().map_or("", |key| key.text.as_str());
        let instance = format!("<{name}{moved}{props} />");
        let mut touched = self.tidy().around(range.start);
        touched.extend(self.direct(layer).map(|parent| parent.range.start));
        touched.extend(self.starts_in(range));
        if let Some(module) = module {
            let module = self.beside(module);
            let mut changes = vec![self.new_import(Clause::Names(&[name]), &module)];
            let types = &needs.types;
            changes.extend(extract::export_types(
                &self.source,
                types,
                self.end(),
                &self.style,
            ));
            let start = shift(&changes, range.start);
            changes.push(Change {
                range,
                text: instance,
            });
            let mut edited = Edited::new(&self.source, changes).touching(touched);
            edited.fresh = Some(Range {
                start,
                end: start + 1,
            });
            return Ok(edited);
        }
        let end = extract::end_of_statement(&self.source, element.range.start);
        let rest = after_on_line(&self.source, end);
        let rest = rest.strip_suffix('\r').unwrap_or(rest);
        let tail = rest.trim_start_matches([' ', '\t']);
        let free = tail.is_empty() || tail.starts_with("//");
        let at = end + if free { rest.len() } else { 0 };
        let newline = newline(&self.source);
        let several = element.range != range;
        let writer = Writer {
            source: &self.source,
            style: &self.style,
            semicolons: imports::has_semicolons(&self.source, &self.parsed.head, &self.style),
        };
        let lines = range.of(&self.source).contains('\n');
        let own: Vec<_> = needs.props.iter().map(|prop| prop.own.clone()).collect();
        let around = writer.around(name, &own, exported, several, lines);
        let mut inner = reindent(&self.source, range, &around.indent, &self.parsed.verbatim);
        let mut others = needs.moved;
        others.extend(key.map(|key| Change {
            range: key.range,
            text: String::new(),
        }));
        inner.retain(|c| is_beside(c, &others));
        inner.extend(others);
        inner.sort_by_key(|c| c.range.start);
        let before = format!("{newline}{newline}{}", around.before);
        let after = around.after + if free { "" } else { newline };
        let mut edited =
            Edited::extract(&self.source, range, instance, inner, (at, &before, &after));
        if several && let Some(start) = edited.target() {
            edited.added = vec![start - newline.len() - around.indent.len() - 2];
        }
        Ok(edited.touching(touched))
    }

    fn wrap(
        &self,
        id: &str,
        name: &str,
        source: Option<&str>,
        to: &str,
        scope: Option<LayerScope>,
    ) -> Result<Edited, EditError> {
        let last = self.element(self.position(to)?);
        let layer = self.single(id, scope)?;
        let element = self.element(layer);
        let direct = self.direct(layer);
        let run = self.run(layer, last)?;
        let is_container = |name| self.catalog.component(name).is_some_and(|c| c.container);
        let preset = self
            .catalog
            .preset(name)
            .filter(|preset| is_container(preset.component()));
        // An element of HTML that begins empty.
        let plain = (self.catalog.template(name)).filter(|_| {
            preset.is_none() && self.catalog.html(Some(name)).is_some_and(|c| c.container)
        });
        let component = (preset.map(Preset::component).or(plain.map(|_| name)))
            .ok_or_else(|| self.catalog.unavailable(name))?;
        self.all_fit(component, run.iter().copied())?;
        self.stays(layer, &Placed::named(component))?;
        let (mut snippet, tag, import) = match (preset, plain) {
            (Some(preset), _) => self.snippet(preset, element.range.start)?,
            (None, plain) => (plain.unwrap_or_default().into(), name.into(), None),
        };
        if let Some(source) = source {
            let given = Snippet::read(source, self.catalog)?;
            if given.roots != [component] {
                return Err(EditError::InvalidSnippet(None));
            }
            // The import is known already.
            snippet = self.printed(&given, element.range.start, "", &mut Vec::new())?;
        }
        // Presets with content of their own have no place for the element.
        let open = (snippet.strip_suffix(" />")).ok_or(EditError::UnavailableComponent(None))?;
        // The outermost element of an item is the one React looks for a key on.
        let key = self.key(element).filter(|_| run.len() == 1);
        let (head, attributes) = open.split_at(1 + tag.len());
        let text = key.as_ref().map_or("", |key| key.text.as_str());
        let open = format!("{head}{text}{attributes}>");
        let range = Range {
            start: element.range.start.min(last.range.start),
            end: element.range.end.max(last.range.end),
        };
        let start = shift(import.as_slice(), range.start);
        let close = format!("</{tag}>");
        let mut changes = surround(
            &self.source,
            range,
            &open,
            &close,
            &self.parsed.verbatim,
            &self.style,
        );
        changes.extend(import);
        changes.extend(key.map(|key| Change {
            range: key.range,
            text: String::new(),
        }));
        let mut touched = self.tidy().around(range.start);
        touched.extend(direct.map(|parent| parent.range.start));
        touched.extend(self.starts_in(range));
        let mut edited = Edited::new(&self.source, changes).touching(touched);
        edited.fresh = Some(Range {
            start,
            end: start + 1,
        });
        Ok(edited)
    }

    /// The `key` of an element with the space in front of it.
    fn key(&self, element: &Element) -> Option<Change> {
        let attributes = &element.attributes;
        let index = attributes.iter().position(|a| a.name() == Some("key"))?;
        let start = match index {
            0 => element.name_end,
            _ => attributes[index - 1].range().end,
        };
        let own = attributes[index].range();
        let gap = Range {
            start,
            end: own.start,
        };
        print::is_blank(gap.of(&self.source)).then(|| Change {
            range: Range {
                start,
                end: own.end,
            },
            text: format!(" {}", own.of(&self.source)),
        })
    }

    /// Makes a value of an element, or what is inside of it, a property of the component around it.
    fn expose(
        &self,
        id: &str,
        name: &str,
        prop: &str,
        scope: Option<LayerScope>,
    ) -> Result<Edited, EditError> {
        if name == "children" {
            return self.expose_children(id, prop, scope);
        }
        expose::check_prop(prop)?;
        let target = self.target(id, name, scope)?;
        // It belongs to the layer in Studio, and means nothing to the app.
        if name == "data-nox-name" {
            return Err(EditError::LockedProperty);
        }
        let element = target.element;
        let set = target.field.and_then(|field| field.value.as_ref());
        let place = if target.is_content {
            let sole = Content::read(&self.source, &self.parsed, element).sole();
            let sole = sole.filter(|_| name == "content" && set.is_some());
            Some(sole.ok_or(EditError::InvalidPath)?)
        } else {
            target.attribute.map(Attribute::range)
        };
        if place.is_some() && set.is_none() {
            return Err(EditError::NeedsScope(format!(
                "Only a text, a number, a choice or a switch can become a property, and {name} has several parts. Add the property in the source."
            )));
        }
        // Without a value, the property hands on what a use gives it, and otherwise nothing changes.
        if place.is_none() && target.spec.required {
            return Err(EditError::NeedsScope(format!(
                "This component needs {name} and does not have it. Set it first."
            )));
        }
        let value = set.or(target.spec.default.as_ref());
        let layer = self.position(id)?;
        let origin = self.origins[self.elements[layer]].as_ref();
        let layer = &self.model.layers[layer];
        let end = self.end();
        let start = element.range.start;
        let literal = value.map(|value| print::literal(value, None));
        let default = |_: &str| literal.clone().unwrap_or_default();
        let added = expose::component_around(&self.source, start, |component| {
            if start < component.body() {
                return Err(EditError::LockedProperty);
            }
            let is_html = matches!(origin, Some(Origin::Html(_)));
            let is_text = target.is_content || (is_html && is_plain_text(name));
            let kind = if is_text {
                word("string")
            } else {
                let is_known = match origin {
                    Some(Origin::Html(_)) => true,
                    Some(Origin::Catalog(_)) => !expose::depends_on_others(&layer.name, name),
                    _ => false,
                };
                if !is_known {
                    return Err(EditError::NeedsScope(format!(
                        "Studio cannot tell the type of {name}. Add the property in the source."
                    )));
                }
                let of = if is_html {
                    self.style.quoted(&layer.name)
                } else {
                    format!("typeof {}", element.name.of(&self.source))
                };
                let props = component.react_type("ComponentProps")?;
                let of = Type::Generic(props, None, vec![word(&of)]);
                Type::Index(Box::new(of), self.style.quoted(name))
            };
            let prop = Prop {
                name: prop,
                kind,
                value: literal.is_some().then_some(&default),
                tall: false,
            };
            component.add_prop(&prop, &self.style, end)
        })?;
        let given = match (&added.value, &literal) {
            (Some(value), Some(literal)) => format!("{value} ?? {literal}"),
            (Some(value), None) => value.clone(),
            (None, _) => prop.into(),
        };
        let text = if target.is_content {
            format!("{{{given}}}")
        } else {
            format!("{name}={{{given}}}")
        };
        let own = match place {
            Some(range) => Change { range, text },
            None => {
                let order: Vec<&str> = target.specs.iter().map(|(name, _)| *name).collect();
                attribute::add_text(&self.source, element, name, &text, &order)
            }
        };
        Ok(self.exposed(added, vec![own], vec![start]))
    }

    /// The changes for a new prop with those that use it, and the code that they move.
    fn exposed(&self, added: Added, own: Vec<Change>, mut touched: Vec<usize>) -> Edited {
        let mut moved = Vec::new();
        if let Some(range) = added.deeper {
            touched.extend(self.starts_in(range));
            let line = range.start - before_on_line(&self.source, range.start).len();
            let indent = indent_of(&self.source, line);
            let to = format!("{indent}{}", self.style.deeper(indent, &self.source));
            moved = reindent(&self.source, range, &to, &self.parsed.verbatim);
            moved.retain(|c| c.range.start < range.end && is_beside(c, &own));
        }
        let changes = added.changes.into_iter().chain(own).chain(moved);
        Edited::new(&self.source, changes.collect()).touching(touched)
    }

    /// After the statements of the file.
    fn end(&self) -> &'static str {
        if imports::has_semicolons(&self.source, &self.parsed.head, &self.style) {
            ";"
        } else {
            ""
        }
    }

    fn expose_children(
        &self,
        id: &str,
        prop: &str,
        scope: Option<LayerScope>,
    ) -> Result<Edited, EditError> {
        if prop != "children" {
            let why = "What is inside of a component is called children.";
            return Err(EditError::InvalidName(why.into()));
        }
        let layer = self.single(id, scope)?;
        let element = self.element(layer);
        let origin = self.origins[self.elements[layer]].as_ref();
        let is_known = matches!(origin, Some(Origin::Html(_) | Origin::Catalog(_)));
        let content = self.visible(element);
        let (Some(closing), Some(first), true) = (element.closing, content.first(), is_known)
        else {
            return Err(EditError::NotContainer);
        };
        let place = Range {
            start: element.opening.end,
            end: closing,
        };
        let start = element.range.start;
        let fields = &self.model.layers[layer].fields;
        let only = fields.iter().find(|field| field.name == "content");
        let only = only.and_then(|field| field.value.as_ref());
        let sole = Content::read(&self.source, &self.parsed, element).sole();
        let instead = format!("{{{prop}}}");
        let (source, style, end) = (&*self.source, &self.style, self.end());
        // What is wrong with the component comes first.
        let (kind, is_apart) = expose::component_around(source, start, |component| {
            if start < component.body() {
                return Err(EditError::NotContainer);
            }
            Ok((
                word(&component.react_type("ReactNode")?),
                component.is_apart(),
            ))
        })?;
        let add = |value: Option<&dyn Fn(&str) -> String>, tall| {
            let prop = Prop {
                name: prop,
                kind: kind.clone(),
                value,
                tall,
            };
            expose::component_around(source, start, |it| it.add_prop(&prop, style, end))
        };
        if let (Some(text @ Value::Text(_)), Some(range)) = (only, sole) {
            let literal = print::literal(text, None);
            let added = add(Some(&|_| literal.clone()), false)?;
            let text = match &added.value {
                Some(value) => format!("{{{value} ?? {literal}}}"),
                None => instead,
            };
            return Ok(self.exposed(added, vec![Change { range, text }], vec![start]));
        }
        let range = expose::trimmed(source, place);
        let is_element = |child: &Child| matches!(child, Child::Element(_));
        let one = content.len() == 1 && is_element(first.0) && first.1 == range;
        let braces = (content.iter())
            .filter(|(child, _)| matches!(child, Child::Expression(..) | Child::Empty))
            .count();
        let lines = range.of(source).contains('\n');
        let tall = lines || (!one && (content.iter().any(|(c, _)| is_element(c)) || braces > 1));
        let newline = newline(source);
        let locals = Locals::read(source, style);
        // A default in front of the body cannot use what is in there.
        if is_apart || !locals.is_free(range) {
            if let Some(hook) = locals.hook_in(range) {
                return Err(EditError::NeedsScope(format!(
                    "{hook} has to run every time, also when a use has other content. Move it to the top of the component first."
                )));
            }
            let added = add(None, false)?;
            let indent = indent_of(source, range.start);
            let unit = style.deeper(indent, source);
            let outer = if starts_line(source, range.start) {
                indent.to_owned()
            } else {
                format!("{indent}{unit}")
            };
            let inner = format!("{outer}{unit}");
            let deep = if one {
                inner.clone()
            } else {
                format!("{inner}{unit}")
            };
            let open = format!("{{{} ?? ", added.value.as_deref().unwrap_or(prop));
            let (before, after) = if one {
                (format!("({newline}{inner}"), format!("{newline}{outer})}}"))
            } else if tall {
                (
                    format!("({newline}{inner}<>{newline}{deep}"),
                    format!("{newline}{inner}</>{newline}{outer})}}"),
                )
            } else {
                ("<>".into(), "</>}".into())
            };
            let lead = before.len() - before.find("<>").unwrap_or_default();
            let mut changes = vec![Change::insert(range.start, open + &before)];
            if tall || one {
                changes.extend(reindent(source, range, &deep, &self.parsed.verbatim));
            }
            changes.push(Change::insert(range.end, after));
            let mut touched = vec![start];
            touched.extend(self.starts_in(range));
            let mut edited = self.exposed(added, changes, touched);
            if !one && let Some(start) = edited.locate(range.start) {
                edited.added = vec![start - lead];
            }
            return Ok(edited);
        }
        let deep = RefCell::new(String::new());
        let value = |indent: &str| {
            let unit = style.deeper(indent, source);
            let inner = format!("{indent}{unit}");
            let deeper = if one {
                inner.clone()
            } else {
                format!("{inner}{unit}")
            };
            let flat = range.of(source);
            let text = match (tall, one) {
                (false, true) => format!("{MARK}{flat}"),
                (false, false) => format!("<>{MARK}{flat}</>"),
                (true, true) => format!("({newline}{inner}{MARK}{newline}{indent})"),
                (true, false) => format!(
                    "({newline}{inner}<>{newline}{deeper}{MARK}{newline}{inner}</>{newline}{indent})"
                ),
            };
            deep.replace(deeper);
            text
        };
        let mut changes = add(Some(&value), tall)?.changes;
        changes.push(Change {
            range: place,
            text: instead,
        });
        changes.sort_by_key(|c| c.range.start);
        let inner = reindent(source, range, &deep.borrow(), &self.parsed.verbatim);
        let moved = apply(source, &inner);
        let moved = &moved[range.start..moved.len() - (source.len() - range.end)];
        let holder = changes.iter().position(|c| c.text.contains(MARK));
        let holder = holder.ok_or(EditError::Syntax)?;
        let offset = changes[holder].text.find(MARK).unwrap_or_default();
        let lead = &changes[holder].text[..offset];
        let lead = (lead.trim_end_matches([' ', '\t', '\r', '\n']))
            .strip_suffix("<>")
            .filter(|_| !one)
            .map(|before| offset - before.len());
        let text = if tall { moved } else { "" };
        changes[holder].text = changes[holder].text.replacen(MARK, text, 1);
        let mut touched = vec![start];
        touched.extend(self.starts_in(range));
        let mut edited = Edited::carry(source, range, offset, inner, changes, holder);
        if let (Some(lead), Some(start)) = (lead, edited.target()) {
            edited.added = vec![start - lead];
        }
        Ok(edited.touching(touched))
    }

    fn unwrap(&self, id: &str, scope: Option<LayerScope>) -> Result<Edited, EditError> {
        let position = self.single(id, scope)?;
        let element = self.element(position);
        if !self.access[position].container {
            return Err(EditError::NotContainer);
        }
        let content = self.visible(element);
        // Where code expects one value, one element has to remain.
        let is_direct = element.context == Context::Element;
        let held = self.held(self.elements[position]);
        let is_whole = matches!(content[..], [(Child::Element(_), _)]);
        // The value of a property can be a fragment, which has no place for the key of a list.
        let is_free = held.is_some_and(|(_, held)| !held.shown.list)
            && !content.is_empty()
            && !self.model.layers[position].fragment;
        if !is_direct && !is_whole && !is_free {
            return Err(EditError::NotChild(
                "Code expects a single element here".into(),
            ));
        }
        self.all(shown(element), |child| self.stays(position, child))?;
        let outer = element.range;
        let mut touched = Vec::new();
        if is_direct {
            let parent = self.parents[self.elements[position]];
            touched.extend(parent.map(|(parent, _)| self.parsed.elements[parent].range.start));
        }
        touched.extend(self.starts_in(outer).skip(1));
        touched.extend(held.map(|(parent, _)| parent.range.start));
        if !is_direct
            && !is_whole
            && let Some(closing) = element.closing
        {
            let tag = |start, end, text: &str| Change {
                range: Range { start, end },
                text: text.into(),
            };
            let changes = vec![
                tag(outer.start, element.opening.end, "<>"),
                tag(closing, outer.end, "</>"),
            ];
            let mut edited = Edited::new(&self.source, changes).touching(touched);
            edited.fresh = Some(Range {
                start: outer.start,
                end: outer.start + 1,
            });
            return Ok(edited);
        }
        let (Some((_, first)), Some((_, last))) = (content.first(), content.last()) else {
            let edited = self.edited(Some(removal(&self.source, outer)));
            return Ok(edited.touching(touched));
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
        // What is left takes over the key.
        if let [(Child::Element(only), _)] = content[..]
            && let Some(heir) = self.parsed.element_at(only.start)
            && let heir = &self.parsed.elements[heir]
            && !heir.fragment
            && self.key(heir).is_none()
            && let Some(key) = self.key(element)
        {
            changes.push(Change::insert(heir.name_end, key.text));
        }
        Ok(Edited::new(&self.source, changes).touching(touched))
    }

    fn retag(&self, id: &str, name: &str, scope: Option<LayerScope>) -> Result<Edited, EditError> {
        let position = self.single(id, scope)?;
        let (layer, element) = (&self.model.layers[position], self.element(position));
        if layer.html {
            return self.retag_html(position, name);
        }
        if !self.access[position].container {
            return Err(EditError::NotContainer);
        }
        // The catalog cannot tell what the properties of any other component mean.
        let own = self
            .known(position)
            .and_then(|name| self.catalog.component(name))
            .ok_or(EditError::UnavailableComponent(None))?;
        let next = self
            .catalog
            .component(name)
            .filter(|component| component.container)
            .ok_or_else(|| self.catalog.unavailable(name))?;
        if next.name == layer.name {
            return Ok(Edited::new(&self.source, Vec::new()));
        }
        let holds_text = |(child, _): &(&Child, Range)| matches!(child, Child::Text(_));
        self.stays(position, &Placed::named(name))?;
        self.all_fit(name, shown(element))?;
        let fits = (next.text || !self.visible(element).iter().any(holds_text))
            && next
                .fields
                .iter()
                .all(|f| !f.spec.required || named(element, &f.name).next().is_some());
        if !fits {
            return Err(EditError::UnavailableComponent(None));
        }
        let (tag, is_missing) = self.reference(name, element.range.start)?;
        let import = is_missing.then(|| self.import(&[name])).flatten();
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
        let mut edited = Edited::new(&self.source, changes).touching(vec![element.range.start]);
        edited.renamed = Some(element.range.start);
        Ok(edited)
    }

    /// Tags that can stand in for each other have the same attributes, so all of them stay.
    fn retag_html(&self, position: usize, name: &str) -> Result<Edited, EditError> {
        let (layer, element) = (&self.model.layers[position], self.element(position));
        if name == layer.name {
            return Ok(Edited::new(&self.source, Vec::new()));
        }
        let swap = |name: &str| {
            let tag = &self.catalog.html.tags[self.catalog.tag(name)?];
            tag.content.swap.as_deref()
        };
        if swap(name).is_none_or(|word| swap(&layer.name) != Some(word)) {
            return Err(EditError::UnavailableComponent(None));
        }
        self.stays(position, &Placed::named(name))?;
        self.all_fit(name, shown(element))?;
        let names = [Some(element.name), element.closing_name];
        let changes = (names.into_iter().flatten())
            .map(|range| Change {
                range,
                text: name.into(),
            })
            .collect();
        let mut edited = Edited::new(&self.source, changes).touching(vec![element.range.start]);
        edited.renamed = Some(element.range.start);
        Ok(edited)
    }

    fn paste(
        &self,
        id: &str,
        text: &str,
        index: Option<usize>,
        scope: Option<LayerScope>,
        slot: Option<&str>,
    ) -> Result<Edited, EditError> {
        self.reach(id, scope, slot)?;
        let snippet = Snippet::read(text, self.catalog)?;
        let roots: Vec<&str> = snippet.roots.iter().map(String::as_str).collect();
        let places: Vec<Placed> = roots.iter().map(|name| Placed::named(name)).collect();
        let (target, element) = self.place(id, index, scope, slot, &places)?;
        let mut missing = Vec::new();
        let at = element.map_or(target.range.start, |element| element.range.start);
        // A component returns one element.
        let several = element.is_none() && snippet.roots.len() > 1;
        let code = if several {
            let (outer, newline) = (&target.indent, newline(&self.source));
            let inner = self.deeper(outer);
            let content = self.printed(&snippet, at, &inner, &mut missing)?;
            format!("<>{newline}{inner}{content}{newline}{outer}</>")
        } else {
            let content = self.printed(&snippet, at, &target.indent, &mut missing)?;
            if slot.is_some() && snippet.roots.len() > 1 {
                format!("<>{content}</>")
            } else {
                content
            }
        };
        let import = Vec::from_iter(self.import(&missing));
        Ok(self.put(element, &target, &code, import))
    }

    fn reorder(&self, id: &str, to: &str, scope: Option<LayerScope>) -> Result<Edited, EditError> {
        let layer = self.position(id)?;
        let destination = self.element(self.position(to)?);
        let (parent, _) = self.parents[self.elements[layer]].ok_or(APART)?;
        self.layers[parent]
            .map(|parent| &self.access[parent])
            .filter(|parent| parent.container && parent.is_open(scope))
            .ok_or(APART)?;
        let group = self.siblings(&self.parsed.elements[parent]);
        let slots = &self.parsed.elements[parent].slots;
        let position = |e: &Element| {
            let slot = slots.iter().find(|s| s.element == e.range.start)?;
            group.iter().position(|range| *range == slot.range)
        };
        match (position(self.element(layer)), position(destination)) {
            (Some(from), Some(to)) => {
                let edited = Edited::reorder(&self.source, &group, from, to);
                Ok(edited.touching(vec![self.parsed.elements[parent].range.start]))
            }
            _ => Err(APART),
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

/// An element that leaves its place.
struct Moving<'d> {
    parent: &'d Element,
    range: Range,
    /// What goes away with it.
    cut: Change,
    /// It has braces of its own, as code between tags does.
    braces: bool,
    /// It needs braces between tags.
    code: bool,
    /// Between tags, and not the value of a property.
    child: bool,
}

/// The children that are not blank text.
fn visible<'e>(source: &str, element: &'e Element) -> impl Iterator<Item = (&'e Child, Range)> {
    let children = element.children.iter().zip(element.places.iter().copied());
    children.filter(|(child, range)| {
        !matches!(child, Child::Text(_)) || !print::is_blank(range.of(source))
    })
}

/// The children that something can come before or after, in order. `Layer::index` counts them. Text
/// and `{"text"}` have a place next to the slots.
fn spots(source: &str, parent: &Element) -> Vec<Range> {
    let mut slots = parent.slots.iter().map(|slot| slot.range).peekable();
    let spot = |(child, range): (&Child, Range)| match child {
        Child::Text(_) => Some(trimmed(source, range)),
        Child::Expression(_, _, Literal::Text(_)) => Some(range),
        _ => slots.next_if_eq(&range),
    };
    visible(source, parent).filter_map(spot).collect()
}

/// A text without the space around it.
fn trimmed(source: &str, range: Range) -> Range {
    let text = range.of(source);
    let start = range.start + text.len() - text.trim_start_matches(print::is_space).len();
    Range {
        start,
        end: start + text.trim_matches(print::is_space).len(),
    }
}

/// The elements that the children of an element show.
fn shown(element: &Element) -> impl Iterator<Item = Range> {
    element.slots.iter().map(|slot| Range {
        start: slot.element,
        end: slot.range.end,
    })
}

/// Attributes of HTML that are a text, whatever element has them.
fn is_plain_text(name: &str) -> bool {
    matches!(
        name,
        "id" | "className"
            | "title"
            | "alt"
            | "href"
            | "src"
            | "placeholder"
            | "name"
            | "lang"
            | "aria-label"
    ) || name.starts_with("data-")
}

/// Where a position is after changes in front of it.
fn shift(changes: &[Change], at: usize) -> usize {
    let passed = changes.iter().filter(|c| c.range.end <= at);
    passed.fold(at, |to, c| to + c.text.len() - c.range.len())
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
    pub fn new(source: &str) -> Self {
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
#[derive(Clone)]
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
        if id == ROOT {
            return Ok(id.into());
        }
        let node = self.nodes.iter().find(|n| n.from == id);
        let node = node.ok_or(EditError::UnknownNode)?;
        node.to.clone().ok_or(EditError::StaleNode)
    }

    /// The same action with the IDs of the current source.
    pub fn translate(&self, action: &Action) -> Result<Action, EditError> {
        let mut action = action.clone();
        match &mut action {
            Action::Wrap { id, to, .. } | Action::Extract { id, to, .. } => {
                *id = self.current(id)?;
                if let Some(to) = to {
                    *to = self.current(to)?;
                }
            }
            Action::Set { id, .. }
            | Action::Unset { id, .. }
            | Action::Class { id, .. }
            | Action::List { id, .. }
            | Action::Insert { id, .. }
            | Action::Expose { id, .. }
            | Action::Unwrap { id, .. }
            | Action::Retag { id, .. }
            | Action::Paste { id, .. }
            | Action::Duplicate { id, .. }
            | Action::Remove { id, .. }
            | Action::Renumber { id } => *id = self.current(id)?,
            Action::Move { id, to, .. } | Action::Reparent { id, parent: to, .. } => {
                *id = self.current(id)?;
                *to = self.current(to)?;
            }
            Action::Rule { .. } | Action::Batch { .. } | Action::Undo | Action::Redo => {}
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
