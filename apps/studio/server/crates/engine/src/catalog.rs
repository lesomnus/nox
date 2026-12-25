use std::collections::HashMap;
use std::fmt;

use serde::Deserialize;
use serde_json::{Map, Value as Json};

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
    pub components: Vec<Component>,
    pub presets: Vec<Preset>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Component {
    pub name: String,
    /// Whether its children can be edited.
    pub container: bool,
    /// Whether a literal between its tags is allowed. It is edited as `content`.
    #[serde(default)]
    pub text: bool,
    pub fields: Vec<Field>,
}

/// An editable property. Constraints keep their catalog order so that a model prints the same everywhere.
#[derive(Debug, Clone, Deserialize)]
pub struct Field {
    pub name: String,
    #[serde(flatten)]
    pub spec: Map<String, Json>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Preset {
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
}

impl Preset {
    pub fn component(&self) -> &str {
        self.component.as_deref().unwrap_or(&self.name)
    }

    pub(crate) fn fits(&self, parent: &str) -> bool {
        self.parents
            .as_ref()
            .is_none_or(|parents| parents.iter().any(|p| p == parent))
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
        let catalog: Self = serde_json::from_str(json).map_err(|e| CatalogError(e.to_string()))?;
        for component in &catalog.components {
            for field in &component.fields {
                let options = field.spec.get("options").and_then(Json::as_array);
                let valid = match field.spec.get("kind").and_then(Json::as_str) {
                    Some("choice") => options.is_some_and(|o| o.iter().all(Json::is_string)),
                    kind => kind.is_some(),
                };
                if !valid {
                    let name = format!("{}.{}", component.name, field.name);
                    return Err(CatalogError(format!("{name} has no usable kind")));
                }
            }
        }
        Ok(catalog)
    }

    pub(crate) fn component(&self, name: &str) -> Option<&Component> {
        self.components.iter().find(|c| c.name == name)
    }

    pub(crate) fn preset(&self, name: &str) -> Option<&Preset> {
        self.presets.iter().find(|preset| preset.name == name)
    }

    /// Whether `parent` can directly contain `name`.
    pub(crate) fn accepts(&self, parent: &str, name: &str) -> bool {
        self.preset(name).is_some_and(|preset| preset.fits(parent))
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
