//! What style sheets give the elements of a screen under a condition only, such as at some widths.
//! Only a browser can tell, so the page of a person does, and an AI session reads it.

use std::collections::BTreeMap;

use serde_json::{Value, json};

use crate::error::{Code, Failure, Outcome};
use crate::protocol::{ConditionsPublish, DocumentRead, SessionKind};
use crate::studio::{Actor, Core};

/// By element and property, with a text for each rule.
pub type Conditions = BTreeMap<String, BTreeMap<String, Vec<String>>>;

const TEXTS_LIMIT: usize = 2000;
const TEXT_LIMIT: usize = 400;

/// What a page said last about a document, with its session.
#[derive(Default)]
pub struct Published(BTreeMap<String, (String, Value)>);

impl Published {
    pub fn forget(&mut self, session: &str) {
        self.0.retain(|_, (owner, _)| owner != session);
    }
}

impl Core {
    pub(crate) fn publish_conditions(
        &mut self,
        actor: &Actor,
        params: ConditionsPublish,
    ) -> Outcome<Value> {
        if actor.kind != SessionKind::Human {
            return Err(Failure::new(
                Code::Forbidden,
                "Only a human session sees the screen.",
            ));
        }
        self.document(&params.document)?;
        let mut texts = params.nodes.values().flat_map(BTreeMap::values).flatten();
        let count = texts.clone().count();
        if count > TEXTS_LIMIT || texts.any(|t| t.chars().count() > TEXT_LIMIT) {
            return Err(Failure::new(
                Code::InvalidRequest,
                "These are more conditions than a screen can have.",
            ));
        }
        let view = json!({ "revision": params.revision, "nodes": params.nodes });
        self.conditions
            .0
            .insert(params.document, (actor.id.clone(), view));
        Ok(json!({}))
    }

    /// Null for a document that no page shows.
    pub(crate) fn read_conditions(&self, params: &DocumentRead) -> Outcome<Value> {
        self.document(&params.document)?;
        let known = self.conditions.0.get(&params.document);
        Ok(json!({ "conditions": known.map(|(_, view)| view) }))
    }
}
