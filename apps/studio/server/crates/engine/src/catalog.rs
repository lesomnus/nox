use std::collections::{BTreeMap, HashMap};
use std::fmt;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value as Json};

use crate::css::{LARGEST, Syntax, is_css, is_extreme};
use crate::error::EditError;
use crate::model::Value;
use crate::nesting::Placed;
use crate::print::{is_control, is_space};
use crate::project::Project;
use crate::style::Formats;

/// The components, properties and presets the engine may edit.
///
/// The default is the catalog exported by `tooling/catalog/export.ts`.
#[derive(Debug, Clone, Deserialize)]
pub struct Catalog {
    /// The module that components are imported from.
    pub module: String,
    /// Spacing tokens and their factors.
    pub spacing: Map<String, Json>,
    /// Token names by kind, such as `color`. A field names the kind it accepts.
    #[serde(default)]
    pub tokens: HashMap<String, Vec<String>>,
    /// The names CSS has for colors, in lower case.
    #[serde(default)]
    pub colors: Vec<String>,
    /// What code can write on a component besides what that describes. Without them, nobody can
    /// tell which attributes are wrong.
    #[serde(default)]
    attributes: Vec<String>,
    pub components: Vec<Component>,
    /// The elements of HTML that can be edited.
    #[serde(default)]
    pub(crate) html: Html,
    pub presets: Vec<Preset>,
    /// What the app has besides these.
    #[serde(default)]
    pub project: Project,
    /// How the formatter of the project writes its files.
    #[serde(default)]
    pub format: Formats,
    /// The index of every component by its name.
    #[serde(skip)]
    by_name: HashMap<String, usize>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Component {
    pub name: String,
    /// Whether its children can be edited.
    pub container: bool,
    /// Whether any element can be a child, also one the catalog does not know.
    #[serde(default)]
    pub open: bool,
    /// The elements of HTML that can be a child of one that is not open.
    #[serde(default)]
    pub tags: Vec<String>,
    /// Whether a literal between its tags is allowed. It is edited as `content`.
    #[serde(default)]
    pub text: bool,
    /// The only components that can directly contain it.
    #[serde(default)]
    pub parents: Option<Vec<String>>,
    /// Takes input, so it cannot contain another one that does.
    #[serde(default)]
    pub interactive: bool,
    /// Usually holds something that takes input, so it cannot be inside of that either.
    #[serde(default)]
    pub controls: bool,
    /// Whether it takes the `className` and the `style` of HTML.
    #[serde(default)]
    styled: bool,
    /// Properties that take elements.
    #[serde(default)]
    slots: Vec<String>,
    /// Values that the app supplies.
    #[serde(default)]
    bindings: BTreeMap<String, Json>,
    /// Its handlers.
    #[serde(default)]
    events: BTreeMap<String, Event>,
    /// Properties that no editor offers.
    #[serde(default)]
    omitted: Vec<String>,
    /// Only for a tag of HTML.
    #[serde(flatten)]
    pub content: Content,
    pub fields: Vec<Field>,
}

#[derive(Debug, Clone, Deserialize)]
struct Event {
    signature: String,
}

/// How many letters have to change to turn one name into another.
fn distance(a: &str, b: &str) -> usize {
    let b: Vec<char> = b.chars().collect();
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, from) in a.chars().enumerate() {
        let mut corner = std::mem::replace(&mut row[0], i + 1);
        for (j, to) in b.iter().enumerate() {
            let change = corner + usize::from(from != *to);
            corner = row[j + 1];
            row[j + 1] = change.min(corner + 1).min(row[j] + 1);
        }
    }
    row.last().copied().unwrap_or_default()
}

/// Up to three of these names that somebody may have meant, the nearest first.
pub fn nearest<'n>(name: &str, names: impl Iterator<Item = &'n str>) -> Vec<&'n str> {
    let wanted = name.to_lowercase();
    let mut near: Vec<_> = names
        .map(|name| (distance(&wanted, &name.to_lowercase()), name))
        .filter(|(far, name)| {
            let name = name.to_lowercase();
            let is_part = name.contains(&wanted) || wanted.contains(&name);
            *far <= 1 + wanted.len() / 4 || (is_part && wanted.len() > 2 && name.len() > 2)
        })
        .collect();
    near.sort_unstable();
    near.dedup();
    near.into_iter().take(3).map(|(_, name)| name).collect()
}

impl Component {
    /// Whether it calls a function by this name.
    pub(crate) fn has_event(&self, name: &str) -> bool {
        name.starts_with("on") || self.events.contains_key(name)
    }

    /// Whether it takes a value by this name that is no property of the design.
    pub(crate) fn has_binding(&self, name: &str) -> bool {
        self.bindings.contains_key(name)
    }

    fn names(&self) -> impl Iterator<Item = &str> {
        let fields = self.fields.iter().map(|f| &f.name);
        let others = self.slots.iter().chain(self.bindings.keys());
        let all = fields.chain(others).chain(self.events.keys());
        all.map(String::as_str)
    }

    /// What somebody may have meant who wrote an attribute that the component does not take.
    fn instead_of(&self, name: &str) -> String {
        if name.starts_with("on") {
            let events = self.events.iter();
            let events: Vec<_> = events
                .map(|(name, event)| format!("`{name}`: {}", event.signature))
                .collect();
            return if events.is_empty() {
                "It has no handlers of its own.".into()
            } else {
                format!("Its handlers are {}.", events.join(", "))
            };
        }
        let near = nearest(name, self.names());
        let near: Vec<_> = near.iter().map(|name| format!("`{name}`")).collect();
        if near.is_empty() {
            "The catalog lists what it takes.".into()
        } else {
            format!("Near to it are {}.", near.join(", "))
        }
    }
}

/// What HTML says about a tag. Matches `HtmlInfo` in `tooling/catalog/html.ts`.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct Content {
    /// Its categories. Without any, it belongs only where `holds` names it.
    #[serde(default)]
    pub is: Vec<String>,
    /// The categories and the tags that it takes as children.
    #[serde(default)]
    pub holds: Vec<String>,
    /// Those with the same word can stand in for each other.
    #[serde(default)]
    pub swap: Option<String>,
    /// It has nothing to edit.
    #[serde(default)]
    pub still: bool,
    /// The JSX of a new one, if it can be inserted.
    #[serde(default)]
    pub template: Option<String>,
}

/// Matches `htmlData` in `tooling/catalog/html.ts`.
#[derive(Debug, Clone, Default, Deserialize)]
pub(crate) struct Html {
    /// What every element has.
    common: Vec<Field>,
    pub(crate) tags: Vec<Component>,
}

/// An editable property.
#[derive(Debug, Clone, Deserialize)]
pub struct Field {
    pub name: String,
    #[serde(flatten)]
    pub spec: Spec,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Text,
    Number,
    Space,
    Choice,
    Boolean,
    Color,
    /// One rule or an array of `{ width, ...overrides }`.
    Breakpoints,
    /// An object of CSS properties.
    Style,
    /// An object that the file holds as a literal.
    Object,
    /// An array of `item`.
    List,
    /// Elements and no text.
    Slot,
    /// Only code can give it.
    Function,
}

/// What a property takes. Matches `PropField` in `tooling/catalog/fields.ts`.
#[derive(Debug, Clone, Deserialize)]
pub struct Spec {
    pub kind: Kind,
    #[serde(default)]
    pub options: Option<Vec<String>>,
    #[serde(default)]
    pub keywords: Vec<String>,
    #[serde(default)]
    pub tokens: Option<String>,
    #[serde(default)]
    pub css: bool,
    #[serde(default)]
    pub syntax: Option<Syntax>,
    /// The most lengths a shorthand takes.
    #[serde(default)]
    pub values: Option<usize>,
    #[serde(default)]
    pub tracks: bool,
    /// Also takes a list of tracks in `fr`, and no other CSS.
    #[serde(default)]
    pub fractions: bool,
    #[serde(default)]
    pub signed: bool,
    #[serde(default)]
    pub required: bool,
    /// Text that can also be elements.
    #[serde(default)]
    pub slot: bool,
    /// The only components that fit into a slot.
    #[serde(default)]
    pub accepts: Option<Vec<String>>,
    #[serde(default)]
    pub min: Option<f64>,
    /// Such as `px`. The numbers of a component of the app have none.
    #[serde(default)]
    pub unit: Option<String>,
    /// The properties a breakpoint can change, or those of a style.
    #[serde(default, deserialize_with = "members")]
    pub fields: Vec<(String, Spec)>,
    /// What a member can be whose name the catalog does not know, such as another emoji.
    #[serde(default)]
    pub rest: Option<Box<Spec>>,
    /// Something it needs can only come from code.
    #[serde(default)]
    pub partial: bool,
    /// One of several objects. `fields` has the members of all of them, and an object takes those of
    /// its own.
    #[serde(default)]
    pub variants: Option<Variants>,
    /// What every item of a list is.
    #[serde(default)]
    pub item: Option<Box<Spec>>,
    /// What the types of the app say about a number.
    #[serde(default)]
    pub limits: Limits,
    /// The only numbers it takes.
    #[serde(default)]
    pub allowed: Option<Vec<f64>>,
    /// What applies as long as nobody sets it.
    #[serde(default)]
    pub default: Option<Value>,
    /// Something applies then that only running the code tells.
    #[serde(default)]
    pub coded: bool,
}

/// Several objects that the value of the member `by` tells apart.
#[derive(Debug, Clone, Deserialize)]
pub struct Variants {
    pub by: String,
    #[serde(deserialize_with = "cases")]
    pub cases: Vec<(Value, Spec)>,
}

fn cases<'de, D: serde::Deserializer<'de>>(json: D) -> Result<Vec<(Value, Spec)>, D::Error> {
    #[derive(Deserialize)]
    struct Case {
        value: Value,
        #[serde(deserialize_with = "members")]
        fields: Vec<(String, Spec)>,
        #[serde(default)]
        partial: bool,
    }
    let object = |case: Case| {
        let spec = Spec {
            fields: case.fields,
            partial: case.partial,
            ..Spec::new(Kind::Object)
        };
        (case.value, spec)
    };
    Ok(Vec::deserialize(json)?.into_iter().map(object).collect())
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct Limits {
    min: Option<f64>,
    max: Option<f64>,
}

fn members<'de, D: serde::Deserializer<'de>>(json: D) -> Result<Vec<(String, Spec)>, D::Error> {
    Map::deserialize(json)?
        .into_iter()
        .map(|(name, spec)| Ok((name, serde_json::from_value(spec)?)))
        .collect::<Result<_, _>>()
        .map_err(|e: serde_json::Error| serde::de::Error::custom(e))
}

/// Why a property does not take a value.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Refusal {
    Value,
    Css(Syntax),
    /// The property takes the value, but it is beyond what an edit writes.
    Range,
}

impl Spec {
    pub(crate) const fn new(kind: Kind) -> Self {
        Self {
            kind,
            options: None,
            keywords: Vec::new(),
            tokens: None,
            css: false,
            syntax: None,
            values: None,
            tracks: false,
            fractions: false,
            signed: false,
            required: false,
            slot: false,
            accepts: None,
            min: None,
            unit: None,
            fields: Vec::new(),
            rest: None,
            partial: false,
            variants: None,
            item: None,
            limits: Limits {
                min: None,
                max: None,
            },
            allowed: None,
            default: None,
            coded: false,
        }
    }

    /// A file that has another number still shows it.
    fn is_outside(&self, value: &Value) -> bool {
        let Value::Number(value) = value else {
            return false;
        };
        (self.allowed.as_ref()).is_some_and(|allowed| !allowed.contains(value))
            || self.limits.min.is_some_and(|min| *value < min)
            || self.limits.max.is_some_and(|max| *value > max)
    }

    pub(crate) fn pixels(mut self) -> Self {
        self.unit = Some("px".into());
        self
    }

    pub(crate) const fn signed(mut self) -> Self {
        self.signed = true;
        self
    }

    pub(crate) const fn required(mut self) -> Self {
        self.required = true;
        self
    }

    pub(crate) const fn tracks(mut self) -> Self {
        self.tracks = true;
        self
    }

    /// The CSS the property takes as a string, if any.
    fn css_syntax(&self) -> Option<Syntax> {
        if self.tracks {
            return Some(Syntax::Tracks);
        }
        if self.fractions {
            return Some(Syntax::Fractions);
        }
        let fallback = if self.kind == Kind::Color {
            Syntax::Color
        } else {
            Syntax::Length
        };
        self.css.then(|| self.syntax.unwrap_or(fallback))
    }

    /// Whether elements can be the value.
    pub(crate) fn takes_elements(&self) -> bool {
        self.kind == Kind::Slot || (self.kind == Kind::Text && self.slot)
    }

    /// Whether the property takes a literal. The TypeScript engine has the same rules.
    pub(crate) fn accepts(&self, value: &Value, catalog: &Catalog) -> bool {
        match value {
            Value::Boolean(_) => self.kind == Kind::Boolean,
            Value::Text(text) => match self.kind {
                Kind::Text => text.encode_utf16().count() <= 512,
                Kind::Boolean
                | Kind::Breakpoints
                | Kind::Style
                | Kind::Object
                | Kind::List
                | Kind::Slot
                | Kind::Function => false,
                kind => {
                    let has = |names: &[String]| names.iter().any(|n| n == text);
                    (kind == Kind::Choice && self.options.as_deref().is_some_and(has))
                        || has(&self.keywords)
                        || (self.tokens.as_ref()).is_some_and(|kind| catalog.has_token(kind, text))
                        || (kind == Kind::Space && catalog.spacing.contains_key(text))
                        || self.accepts_css(text, catalog)
                }
            },
            Value::Number(number) => {
                matches!(self.kind, Kind::Number | Kind::Space)
                    && number.is_finite()
                    && (self.signed || *number >= self.min.unwrap_or(0.0))
                    && (self.min.is_none() || number.fract() == 0.0)
            }
            Value::List(_) | Value::Record(_) => false,
        }
    }

    /// Text that is one CSS value of the right type. A mistyped token such as `2xl` is not.
    fn accepts_css(&self, text: &str, catalog: &Catalog) -> bool {
        let is_unsafe = |c| is_control(c) || matches!(c, ';' | '{' | '}' | '<' | '>' | '\\');
        self.css_syntax().is_some_and(|syntax| {
            !text.is_empty()
                && !text.starts_with(is_space)
                && !text.ends_with(is_space)
                && text.encode_utf16().count() <= 256
                && !text.contains(is_unsafe)
                && is_css(text, syntax, self.values, self.signed, &catalog.colors)
        })
    }

    pub(crate) fn check(&self, value: &Value, catalog: &Catalog) -> Result<(), Refusal> {
        if self.is_outside(value) {
            return Err(Refusal::Value);
        }
        if self.accepts(value, catalog) {
            let too_large = match value {
                Value::Number(number) => self.unit.is_some() && number.abs() > LARGEST,
                Value::Text(text) => {
                    self.kind != Kind::Text && self.accepts_css(text, catalog) && is_extreme(text)
                }
                _ => false,
            };
            return if too_large {
                Err(Refusal::Range)
            } else {
                Ok(())
            };
        }
        Err(match (value, self.css_syntax()) {
            (Value::Text(_), Some(syntax)) => Refusal::Css(syntax),
            _ => Refusal::Value,
        })
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct Preset {
    /// Another name for it, which every palette item has.
    #[serde(default)]
    pub id: String,
    /// A component, or the id of an arrangement of one.
    pub name: String,
    /// The component of an arrangement.
    #[serde(default)]
    pub component: Option<String>,
    /// JSX with `{tag}` in place of the local component name.
    pub template: String,
    /// What it holds after an `insert`, as the source of a `paste`.
    #[serde(default)]
    pub starter: Option<String>,
    /// The components that accept it. Every container does when omitted.
    pub parents: Option<Vec<String>>,
    /// Elements that are not in the catalog do not accept it.
    #[serde(default)]
    pub bound: bool,
}

impl Preset {
    pub fn component(&self) -> &str {
        self.component.as_deref().unwrap_or(&self.name)
    }

    /// `parent` is missing when it is not in the catalog.
    pub(crate) fn fits(&self, parent: Option<&str>) -> bool {
        match (parent, &self.parents) {
            (Some(parent), Some(parents)) => parents.iter().any(|p| p == parent),
            (Some(_), None) => true,
            (None, _) => !self.bound,
        }
    }
}

#[derive(Debug)]
pub struct CatalogError(String);

impl fmt::Display for CatalogError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "Invalid catalog: {}", self.0)
    }
}

impl std::error::Error for CatalogError {}

impl Catalog {
    pub fn from_json(json: &str) -> Result<Self, CatalogError> {
        let mut catalog: Self =
            serde_json::from_str(json).map_err(|e| CatalogError(e.to_string()))?;
        for tag in &mut catalog.html.tags {
            tag.open = true;
            if tag.content.still {
                continue;
            }
            tag.fields.extend(catalog.html.common.iter().cloned());
        }
        let looks = (catalog.html.common.iter())
            .filter(|field| matches!(field.name.as_str(), "className" | "style"))
            .cloned()
            .collect::<Vec<_>>();
        for component in catalog.components.iter_mut().filter(|c| c.styled) {
            let name = (component.fields.iter()).position(|field| field.name == "data-nox-name");
            let at = name.unwrap_or(component.fields.len());
            component.fields.splice(at..at, looks.iter().cloned());
        }
        for component in catalog
            .components
            .iter()
            .chain(&catalog.html.tags)
            .chain(catalog.project.components.iter().map(|c| &c.component))
            .chain(catalog.project.locals.iter().map(|c| &c.component))
        {
            for field in &component.fields {
                if field.spec.kind == Kind::Choice && field.spec.options.is_none() {
                    let name = format!("{}.{}", component.name, field.name);
                    return Err(CatalogError(format!("{name} has no usable kind")));
                }
            }
        }
        catalog.by_name = (catalog.components.iter().enumerate())
            .map(|(index, component)| (component.name.clone(), index))
            .collect();
        Ok(catalog)
    }

    /// What a `style` object takes.
    pub(crate) fn style(&self) -> Option<&Spec> {
        let mut common = self.html.common.iter();
        common.find(|f| f.name == "style").map(|f| &f.spec)
    }

    pub(crate) fn index_of(&self, name: &str) -> Option<usize> {
        self.by_name.get(name).copied()
    }

    /// Why a component cannot have an attribute in code, if the catalog knows.
    pub(crate) fn attribute_problem(&self, component: &str, name: &str) -> Option<String> {
        let component = self.component(component)?;
        let plain = name.strip_suffix("Capture").unwrap_or(name);
        let has = |names: &[String]| names.iter().any(|n| n == name || n == plain);
        let is_known = self.attributes.is_empty()
            || name.contains(['-', ':'])
            || matches!(name, "ref" | "key" | "children")
            || component.names().any(|n| n == name)
            || has(&component.omitted)
            || has(&self.attributes);
        (!is_known).then(|| component.instead_of(name))
    }

    pub(crate) fn tag(&self, name: &str) -> Option<usize> {
        self.html.tags.iter().position(|tag| tag.name == name)
    }

    /// Whether a tag is a line of text that the others can be in.
    pub(crate) fn is_line_for(&self, line: &str, tags: &[&str]) -> bool {
        let is_word = |tag: &&str| {
            let tag = self.html(Some(tag));
            tag.is_some_and(|tag| tag.content.is.iter().any(|is| is == "phrasing"))
        };
        let line = self.html(Some(line));
        line.is_some_and(|line| line.text && !line.container) && tags.iter().all(is_word)
    }

    /// The JSX that an `insert` of a tag writes.
    pub(crate) fn template(&self, tag: &str) -> Option<&str> {
        self.html(Some(tag))?.content.template.as_deref()
    }

    /// The arrangements by what somebody would call them as a component, such as `Badge`, with what
    /// an `insert` calls them. Without those whose name is a component by now, which is meant then.
    pub(crate) fn arrangements(&self) -> impl Iterator<Item = (String, &str)> {
        let names = self.presets.iter().map(|preset| preset.name.as_str());
        names.filter_map(|name| {
            let parts = name.strip_prefix("nox.preset.")?.split('-');
            let capital = |part: &str| part[..1].to_uppercase() + &part[1..];
            let short: String = parts.map(capital).collect();
            self.component(&short).is_none().then_some((short, name))
        })
    }

    /// Why a command cannot add what it names: there is no such thing, unlike one that has no place
    /// there.
    pub(crate) fn unavailable(&self, name: &str) -> EditError {
        let is_known = self.component(name).is_some()
            || self.preset(name).is_some()
            || self.tag(name).is_some();
        EditError::UnavailableComponent((!is_known).then(|| {
            let own = self.project.components.iter().map(|c| c.id.as_str());
            let components = self.components.iter().map(|c| c.name.as_str());
            let arrangements: Vec<_> = self.arrangements().collect();
            let short = arrangements.iter().map(|(short, _)| short.as_str());
            let near = nearest(name, short.chain(components).chain(own));
            let near: Vec<_> = near
                .into_iter()
                .map(|near| {
                    let found = arrangements.iter().find(|(short, _)| short == near);
                    found.map_or(near, |(_, id)| *id)
                })
                .collect();
            match near.as_slice() {
                [] => format!("There is no component called {name}."),
                near => format!(
                    "There is no component called {name}. Did you mean {}?",
                    near.join(" or ")
                ),
            }
        }))
    }

    pub(crate) fn component(&self, name: &str) -> Option<&Component> {
        self.index_of(name).map(|index| &self.components[index])
    }

    pub(crate) fn preset(&self, name: &str) -> Option<&Preset> {
        let by_id = self.presets.iter().find(|preset| preset.id == name);
        by_id.or_else(|| self.presets.iter().find(|preset| preset.name == name))
    }

    /// Whether an arrangement begins with this `style`, given as its source. A copy of it can be
    /// pasted then, although a component takes no other one.
    pub(crate) fn begins_with_style(&self, value: &str) -> bool {
        let compact = |code: &str| -> String {
            let code = code.chars().filter(|c| !c.is_whitespace());
            code.map(|c| if c == '\'' { '"' } else { c }).collect()
        };
        let style = format!("style={{{}}}", compact(value));
        let mut starters = self.presets.iter().filter_map(|p| p.starter.as_deref());
        starters.any(|starter| compact(starter).contains(&style))
    }

    pub(crate) fn html(&self, name: Option<&str>) -> Option<&Component> {
        self.tag(name?).map(|index| &self.html.tags[index])
    }

    /// Why `parent` cannot directly contain `child`. Either has no name when nothing is known about
    /// it.
    pub(crate) fn accepts(&self, parent: Option<Placed>, child: &Placed) -> Result<(), EditError> {
        let problem = self.html_problem(child, parent, false);
        if problem.is_some() {
            return Err(EditError::UnavailableComponent(problem));
        }
        let of_nox = |name: Option<&'_ str>| name.is_some_and(|name| self.tag(name).is_none());
        let tag = child.name.unwrap_or_default();
        let parent = parent.and_then(|parent| parent.name);
        let parent = parent.filter(|name| of_nox(Some(name)));
        let child = child.name.filter(|name| of_nox(Some(name)));
        let fits = match (parent, child) {
            (_, Some(child)) => self.preset(child).is_some_and(|preset| preset.fits(parent)),
            (Some(parent), None) => self
                .component(parent)
                .is_some_and(|c| c.open || c.tags.iter().any(|name| name == tag)),
            (None, None) => true,
        };
        if fits {
            Ok(())
        } else {
            Err(EditError::UnavailableComponent(None))
        }
    }

    /// Why a component cannot be the value of a property of `parent`. What the catalog does not
    /// know can be an icon as well as anything else.
    pub(crate) fn accepts_in(
        &self,
        parent: Option<Placed>,
        prop: &str,
        child: &Placed,
    ) -> Result<(), EditError> {
        if child.name.is_none_or(|name| self.component(name).is_none()) {
            return Ok(());
        }
        let problem = self.html_problem(child, parent, true);
        let name = parent.and_then(|parent| parent.name);
        if problem.is_none() && self.fits_slot(name, prop, child.name) {
            Ok(())
        } else {
            Err(EditError::UnavailableComponent(problem))
        }
    }

    fn fits_slot(&self, parent: Option<&str>, prop: &str, child: Option<&str>) -> bool {
        let Some(child) = child.and_then(|name| self.component(name)) else {
            return true;
        };
        let holds = |names: &[String], name: &str| names.iter().any(|n| n == name);
        if (child.parents.as_deref()).is_some_and(|p| !holds(p, parent.unwrap_or_default())) {
            return false;
        }
        let Some(parent) = parent.and_then(|name| self.component(name)) else {
            return true;
        };
        let accepts = (parent.fields.iter())
            .find(|field| field.name == prop && field.spec.takes_elements())
            .is_some_and(|field| {
                (field.spec.accepts.as_deref()).is_none_or(|names| holds(names, &child.name))
            });
        accepts && !(parent.interactive && child.interactive)
    }

    pub(crate) fn has_token(&self, kind: &str, name: &str) -> bool {
        self.tokens
            .get(kind)
            .is_some_and(|names| names.iter().any(|n| n == name))
    }
}

impl Default for Catalog {
    fn default() -> Self {
        // The file is part of the build and covered by tests.
        Self::from_json(include_str!(
            "../../../../../../tooling/catalog/catalog.json"
        ))
        .expect("the bundled catalog is valid")
    }
}
