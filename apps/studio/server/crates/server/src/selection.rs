//! What people have selected on their screens, so that an AI session can be told "this".

use std::collections::BTreeMap;

use serde_json::{Value, json};

use crate::engine_api::{Allow, RangeKind, Scope, ScopeTarget, guarded};
use crate::error::{Code, Failure, Outcome};
use crate::protocol::{SelectionPublish, SessionKind};
use crate::studio::{Actor, Core};

/// The attribute with the name that a person gave a layer.
const NAME: &str = "data-nox-name";

const NODE_LIMIT: usize = 100;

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

/// An opening tag on one line, without the end if it is long. It tells an element from the others
/// of its kind.
fn opening(source: &str) -> Option<String> {
    const LIMIT: usize = 160;
    if !source.starts_with('<') {
        return None;
    }
    let (mut depth, mut quote, mut last) = (0, None, ' ');
    let mut end = source.len();
    for (at, c) in source.char_indices() {
        match (quote, c) {
            (Some(open), _) if open == c => quote = None,
            (Some(_), _) => {}
            (None, '"' | '\'' | '`') => quote = Some(c),
            (None, '{') => depth += 1,
            (None, '}') => depth -= 1,
            (None, '>') if depth == 0 && last != '=' => {
                end = at + 1;
                break;
            }
            _ => {}
        }
        last = c;
    }
    let line = source[..end]
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if line.chars().count() <= LIMIT {
        return Some(line);
    }
    Some(line.chars().take(LIMIT - 1).collect::<String>() + "…")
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
                let nodes: Vec<_> = wanted.node.iter().chain(&wanted.others).collect();
                if nodes.len() > NODE_LIMIT || (wanted.node.is_none() && !nodes.is_empty()) {
                    return Err(Failure::new(
                        Code::InvalidRequest,
                        "A selection has 1 to 100 nodes, or none for the whole screen.",
                    ));
                }
                let mut places = self.places(working.source, path, &nodes)?.into_iter();
                if let (Some(Value::Object(place)), Some(view)) =
                    (places.next(), view.as_object_mut())
                {
                    view.extend(place);
                }
                let others: Vec<_> = places.collect();
                if !others.is_empty() {
                    view["others"] = json!(others);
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

    /// The component, name, line, opening tag and byte range of each node.
    fn places(&self, source: &str, path: &str, nodes: &[&String]) -> Outcome<Vec<Value>> {
        if nodes.is_empty() {
            return Ok(Vec::new());
        }
        let model = self.inspect(source, path)?;
        let everything = Scope {
            targets: vec![ScopeTarget::File],
            allow: Allow {
                jsx: true,
                logic: false,
            },
            imports: Vec::new(),
        };
        let ranges = guarded(|| self.engine.ranges(source, &everything))?.unwrap_or_default();
        let place = |node: &&String| {
            let Some(layer) = model.layers.iter().find(|l| l.id == **node) else {
                return Err(Failure::new(
                    Code::InvalidRequest,
                    "This revision has no such node.",
                ));
            };
            let is_it = |id: Option<&str>| id == Some(node.as_str());
            let handle = ranges
                .iter()
                .find(|r| r.kind == RangeKind::Element && is_it(r.node.as_deref()));
            let start = source.char_indices().scan(0, |units, (at, c)| {
                // The model counts in UTF-16 units.
                let before = *units;
                *units += c.len_utf16();
                Some((before, at))
            });
            let start = { start }.find(|(units, _)| *units >= layer.start);
            let start = start.map_or(source.len(), |(_, at)| at);
            let mut place = json!({
                "node": node,
                "name": layer.name,
                "line": layer.line,
                "tag": opening(source.get(start..).unwrap_or_default()),
                "component": handle.map(|h| &h.symbol),
                "range": handle.map(|h| h.range),
            });
            // What the person calls it.
            let named = layer.fields.iter().find(|f| f.name == NAME);
            let label = named.and_then(|f| f.value.as_ref()).map(|v| json!(v));
            if let Some(label) = label.filter(|v| v.as_str().is_some_and(|s| !s.is_empty())) {
                place["label"] = label;
            }
            Ok(place)
        };
        nodes.iter().map(place).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::opening;

    #[test]
    fn an_opening_tag_ends_where_it_ends() {
        let tag = |source: &str| opening(source).unwrap_or_default();
        assert_eq!(
            tag("<Card\n  name=\"a > b\"\n>\n  text</Card>"),
            "<Card name=\"a > b\" >"
        );
        assert_eq!(
            tag("<A on={() => go()} b={<i>x</i>} />rest"),
            "<A on={() => go()} b={<i>x</i>} />"
        );
        assert_eq!(
            tag(&format!("<A b=\"{}\" />", "x".repeat(300)))
                .chars()
                .count(),
            160
        );
        assert_eq!(opening(".a { color: red }"), None);
    }
}
