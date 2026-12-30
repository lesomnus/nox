//! What HTML does not allow, with the reason for a person. The TypeScript engine has the same rules
//! in `tooling/catalog/nesting.ts`.

use crate::catalog::{Catalog, Component};
use crate::model::{Layer, Value};

/// An element as the rules see it.
#[derive(Debug, Clone, Copy, Default)]
pub struct Placed<'a> {
    /// The name in the catalog or the tag of HTML. None for any other component.
    pub name: Option<&'a str>,
    /// What a person calls it.
    pub title: &'a str,
    /// The tag that a component of the app renders around everything else.
    pub root: Option<&'a str>,
    /// Whether it is told to be a button.
    pub button: bool,
    /// Whether it is told to be a part of a form.
    pub fieldset: bool,
}

impl<'a> Placed<'a> {
    pub fn named(name: &'a str) -> Self {
        Self {
            name: Some(name),
            title: name,
            ..Self::default()
        }
    }

    fn tag(&self) -> Option<&'a str> {
        self.root.or(self.name)
    }

    fn is_form(&self) -> bool {
        self.tag() == Some("form")
            || self.name == Some("CommentComposer")
            || self.name == Some("Form") && !self.fieldset
    }
}

/// `a, b or c`.
fn several<'s>(names: impl Iterator<Item = &'s str>) -> String {
    let names: Vec<&str> = names.collect();
    match names.split_last() {
        Some((last, rest)) if !rest.is_empty() => format!("{} or {last}", rest.join(", ")),
        _ => names.concat(),
    }
}

impl Catalog {
    fn takes_input(&self, place: &Placed) -> bool {
        (self.html(place.tag()))
            .or_else(|| self.component(place.name?))
            .is_some_and(|it| it.interactive)
            || place.name == Some("Section") && place.button
    }

    /// Whether controls go into it, so that it cannot be in one either.
    fn holds_controls(&self, place: &Placed) -> bool {
        (place.name)
            .and_then(|name| self.component(name))
            .is_some_and(|it| it.controls)
    }

    /// Why HTML does not allow an element directly inside another. A component of Nox goes wherever
    /// content does. What any other component shows is unknown, so it can be anywhere.
    fn content_problem(&self, child: &Placed, parent: &Placed) -> Option<String> {
        let (outer, inner) = (self.html(parent.name), self.html(child.tag()));
        let is_part = |tag: &Component| tag.content.is.is_empty();
        if let Some(outer) = outer {
            let is_nox = child
                .name
                .is_some_and(|name| self.component(name).is_some());
            if inner.is_none() && !is_nox {
                return None;
            }
            let fits = |held: &String| match inner {
                Some(inner) => *held == inner.name || inner.content.is.contains(held),
                None => matches!(held.as_str(), "flow" | "phrasing"),
            };
            if outer.content.holds.iter().any(fits) {
                return None;
            }
        } else if parent.name.is_none() {
            return None;
        }
        let title = child.title;
        if let Some(inner) = inner.filter(|inner| is_part(inner)) {
            let homes = self.html.tags.iter();
            let homes = homes.filter(|tag| tag.content.holds.contains(&inner.name));
            let homes = several(homes.map(|tag| tag.name.as_str()));
            return Some(format!("{title} belongs directly inside {homes}."));
        }
        let outer = outer?;
        let (parent, holds) = (&outer.name, &outer.content.holds);
        Some(if holds.is_empty() {
            format!("{parent} holds nothing else.")
        } else if holds.iter().any(|held| held == "phrasing") {
            format!(
                "{parent} holds only text and what goes on a line of text, and {title} is a block."
            )
        } else {
            let holds = several(holds.iter().map(String::as_str));
            format!("{parent} holds only {holds}.")
        })
    }

    /// Why HTML does not allow an element somewhere inside these, whatever is in between.
    fn inside_problem(&self, place: &Placed, path: &[Placed]) -> Option<String> {
        let (tag, title) = (place.tag(), place.title);
        if tag == Some("form") && path.iter().any(|a| a.tag() == tag) {
            return Some("A form cannot be inside another form.".into());
        }
        if place.name == Some("CommentComposer") && path.iter().any(Placed::is_form) {
            return Some(format!(
                "{title} is a form, and a form cannot be inside another form."
            ));
        }
        // A link holds what the element around it does.
        let around = path.iter().rposition(|a| a.name != Some("a"));
        if let Some(around) = around.filter(|around| around + 1 < path.len())
            && let Some(problem) = self.content_problem(place, &path[around])
        {
            return Some(problem);
        }
        let is_block = self.html(tag).is_some_and(|tag| {
            let is = |word: &str| tag.content.is.iter().any(|is| is == word);
            is("flow") && !is("phrasing")
        });
        let is_edge = |a: &&Placed| {
            let edges = ["p", "button", "td", "th", "caption"];
            a.tag().is_some_and(|tag| edges.contains(&tag))
        };
        if is_block && path.iter().rev().find(is_edge).and_then(Placed::tag) == Some("p") {
            return Some(if tag == Some("p") {
                "A p cannot be inside another p.".into()
            } else {
                format!("{title} cannot be inside a p, which ends where a block begins.")
            });
        }
        if !self.takes_input(place) && !self.holds_controls(place) {
            return None;
        }
        let outer = path.iter().rev().find(|a| self.takes_input(a))?;
        Some(format!(
            "{title} cannot be inside {}. A control cannot contain another control.",
            outer.title
        ))
    }

    /// Why HTML does not allow an element in another one, as a child or as the value of a property.
    pub(crate) fn html_problem(
        &self,
        child: &Placed,
        parent: Option<Placed>,
        slot: bool,
    ) -> Option<String> {
        let parent = parent.unwrap_or_default();
        let direct = if slot {
            None
        } else {
            self.content_problem(child, &parent)
        };
        direct.or_else(|| self.inside_problem(child, &[parent]))
    }

    /// A layer for these rules.
    pub(crate) fn placed<'a>(&'a self, layer: &'a Layer) -> Placed<'a> {
        if layer.drawing || layer.fragment {
            return Placed::default();
        }
        if layer.local || layer.external {
            let own = layer.project.as_ref().and_then(|id| {
                let of_file = &self.project.locals;
                let all = if layer.local {
                    of_file
                } else {
                    &self.project.components
                };
                all.iter().find(|component| component.id == *id)
            });
            return Placed {
                title: &layer.name,
                root: own.and_then(|own| own.root.as_deref()),
                ..Placed::default()
            };
        }
        let mut fields = layer.fields.iter();
        let kind = fields.find(|field| field.name == "as");
        let kind = kind.and_then(|field| field.value.as_ref());
        let is = |tag| matches!(kind, Some(Value::Text(text)) if text == tag);
        Placed {
            button: is("button"),
            fieldset: is("fieldset"),
            ..Placed::named(&layer.name)
        }
    }

    /// What HTML does not allow in a file, whatever is in between, with how often, in
    /// the order of the file.
    pub(crate) fn nesting(&self, layers: &[Layer]) -> Vec<(String, usize)> {
        let mut found: Vec<(String, usize)> = Vec::new();
        // With the depth of each. A fragment is nothing on the page.
        let mut path: Vec<(usize, Placed)> = Vec::new();
        for layer in layers {
            while path.last().is_some_and(|(depth, _)| *depth >= layer.depth) {
                path.pop();
            }
            if layer.fragment {
                continue;
            }
            let place = self.placed(layer);
            let around: Vec<Placed> = path.iter().map(|(_, place)| *place).collect();
            if let Some(problem) = self.inside_problem(&place, &around) {
                match found.iter_mut().find(|(known, _)| *known == problem) {
                    Some((_, count)) => *count += 1,
                    None => found.push((problem, 1)),
                }
            }
            path.push((layer.depth, place));
        }
        found
    }
}
