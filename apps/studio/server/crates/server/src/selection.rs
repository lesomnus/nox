//! What people have selected on their screens, so that an AI session can be told "this".

use std::collections::BTreeMap;

use serde_json::{Value, json};

use crate::engine_api::{Allow, RangeKind, Scope, ScopeTarget, guarded};
use crate::error::{Code, Failure, Outcome};
use crate::protocol::{SelectionPublish, SessionKind};
use crate::studio::{Actor, Core};

/// The attribute with the name that a person gave a layer.
const NAME: &str = "data-nox-name";

/// By session. A selection belongs to the revision it names, which may be over.
#[derive(Default)]
pub struct Selections(BTreeMap<String, Value>);

impl Selections {
    pub fn views(&self) -> Vec<Value> {
        self.0
            .iter()
            .map(|(session, selection)| json!({ "session": session, "selection": selection }))
            .collect()
    }

    pub fn forget(&mut self, session: &str) {
        self.0.remove(session);
    }
}

impl Core {
    pub(crate) fn select(&mut self, actor: &Actor, params: SelectionPublish) -> Outcome<Value> {
        if actor.kind != SessionKind::Human {
            return Err(Failure::new(
                Code::Forbidden,
                "Only a human session has a selection.",
            ));
        }
        let selection = match params.selection {
            None => Value::Null,
            Some(wanted) => {
                let path = &self.document(&wanted.document)?.relative;
                let working = self.working(&wanted.document)?;
                if working.revision != wanted.revision {
                    return Err(Failure::new(
                        Code::RevisionConflict,
                        "The selection is from another revision of the working document.",
                    )
                    .with(json!({ "document": wanted.document, "revision": working.revision })));
                }
                let mut view = json!({
                    "document": wanted.document,
                    "path": path,
                    "revision": wanted.revision,
                    "node": wanted.node,
                });
                if let Some(node) = &wanted.node {
                    let place = self.place(working.source, path, node)?;
                    for (name, value) in place {
                        view[name] = value;
                    }
                }
                view
            }
        };
        let changed = match &selection {
            Value::Null => self.selections.0.remove(&actor.id).is_some(),
            _ => {
                let before = self
                    .selections
                    .0
                    .insert(actor.id.clone(), selection.clone());
                before.as_ref() != Some(&selection)
            }
        };
        if changed {
            self.emit(
                "selection.changed",
                json!({ "session": actor.id, "selection": selection }),
            );
        }
        Ok(json!({ "selection": selection }))
    }

    /// The component, name, line and byte range of a node.
    fn place(&self, source: &str, path: &str, node: &str) -> Outcome<Vec<(&'static str, Value)>> {
        let model = self.inspect(source, path)?;
        let Some(layer) = model.layers.iter().find(|l| l.id == node) else {
            return Err(Failure::new(
                Code::InvalidRequest,
                "This revision has no such node.",
            ));
        };
        let everything = Scope {
            targets: vec![ScopeTarget::File],
            allow: Allow {
                jsx: true,
                logic: false,
            },
            imports: Vec::new(),
        };
        let ranges = guarded(|| self.engine.ranges(source, &everything))?.unwrap_or_default();
        let handle = ranges
            .into_iter()
            .find(|r| r.kind == RangeKind::Element && r.node.as_deref() == Some(node));
        let named = layer.fields.iter().find(|f| f.name == NAME);
        let label = named.and_then(|f| f.value.as_ref()).map(|v| json!(v));
        let label = label.filter(|v| v.as_str().is_some_and(|s| !s.is_empty()));
        let mut place = vec![
            ("name", json!(layer.name)),
            ("line", json!(layer.line)),
            ("component", json!(handle.as_ref().map(|h| &h.symbol))),
            ("range", json!(handle.as_ref().map(|h| h.range))),
        ];
        // What the person calls it.
        place.extend(label.map(|label| ("label", label)));
        Ok(place)
    }
}
