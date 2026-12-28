//! Takes back a component that was made of a part of a screen, with what was changed in it since.

use std::collections::BTreeSet;

use super::model::{Allow, CodeAction, Scope, Target};
use super::snippet::Snippet;
use super::syntax::{Syntax, read};
use crate::Engine;
use crate::document::Document;
use crate::edit::{apply, indent_of, newline, reindent};
use crate::model::LayerScope;
use crate::parse::Range;
use crate::print::is_space;
use crate::project::{path_from, relative_to};

/// Combines two texts that were made of the same one, or not if they changed the same place.
pub type Merge<'m> = &'m dyn Fn(&str, &str, &str) -> Option<String>;

/// The `extract` that made a component, and the file it was about.
pub struct Extraction<'a> {
    pub source: &'a str,
    pub file: &'a str,
    pub name: &'a str,
    pub id: &'a str,
    pub to: Option<&'a str>,
    pub scope: Option<LayerScope>,
    /// The file of the component, by its path from the other one.
    pub module: &'a str,
}

/// What a component returns, and the rest of its file without the layout.
fn returned(source: &str, name: &str, several: bool) -> Option<(Range, String, Syntax)> {
    let syntax = read(source)?;
    let mut own = syntax.items.iter().filter(|item| item.import.is_none());
    let (item, None) = (own.next()?, own.next()) else {
        return None;
    };
    let function = item.function.as_ref()?;
    let [jsx] = function.jsx.as_slice() else {
        return None;
    };
    if item.names != [name] {
        return None;
    }
    let part = |start, end| Range { start, end }.of(source);
    // Everything counts, also a comment, except for imports.
    let mut rest = String::new();
    let mut end = 0;
    let imports = syntax.items.iter().filter(|item| item.import.is_some());
    let mut left: Vec<Range> = imports.map(|item| item.range).collect();
    left.push(*jsx);
    left.sort_by_key(|range| range.start);
    for range in left {
        rest += part(end, range.start);
        end = range.end;
    }
    rest += part(end, source.len());
    let around = rest
        .chars()
        .filter(|c| !is_space(*c) && !matches!(c, '(' | ')' | ',' | ';'))
        .collect();
    let mut range = *jsx;
    // Several elements are in a fragment, which the screen has no use for.
    let fragment = syntax.fragments.iter().find(|f| f.range == range);
    if let Some(fragment) = fragment.filter(|_| several) {
        let (start, end) = (fragment.opening.end, fragment.closing?);
        let inside = part(start, end);
        range = Range {
            start: start + inside.len() - inside.trim_start_matches(is_space).len(),
            end: start + inside.trim_end_matches(is_space).len(),
        };
    }
    Some((range, around, syntax))
}

/// The names that elements use of what is around them.
fn used(jsx: &str) -> Option<BTreeSet<String>> {
    let syntax = read(&format!("(<>{jsx}</>)"))?;
    let own: BTreeSet<_> = syntax.bindings.iter().map(|(name, _)| name).collect();
    let used = syntax.references.iter().map(|(name, _)| name);
    Some(used.filter(|name| !own.contains(name)).cloned().collect())
}

/// Code as it is at the start of a line.
fn unindented(document: &Document, range: Range) -> String {
    let source = document.source();
    let text = apply(source, &reindent(source, range, "", document.verbatim()));
    let end = text.len() - (source.len() - range.end);
    Range {
        start: range.start,
        end,
    }
    .of(&text)
    .into()
}

impl Engine {
    /// The source before an extraction with what the file of the component has now. `made` is what
    /// the file had at first. Nothing if the screen has no place for the difference, such as a
    /// property or a state of the component.
    pub fn bring_back(
        &self,
        of: &Extraction,
        made: &str,
        now: &str,
        merge: Merge,
    ) -> Option<String> {
        let &Extraction {
            source,
            file,
            name,
            id,
            to,
            scope,
            module,
        } = of;
        let made_here = self
            .extract_file(source, file, name, (id, to), Some(module), scope)
            .ok()?;
        if made_here != made {
            return None;
        }
        let before = self.document(source, file);
        let range = before.stretch(id, to.unwrap_or(id)).ok()?;
        let several = to.is_some_and(|to| to != id);
        let (first, around, _) = returned(made, name, several)?;
        let (last, other, syntax) = returned(now, name, several)?;
        if around != other {
            return None;
        }
        let was = unindented(&before, range);
        let merged = merge(
            &unindented(&self.document(made, file), first),
            &was,
            &unindented(&self.document(now, file), last),
        )?;

        let home = path_from(file, &format!("{module}.tsx"));
        let known = used(&was)?;
        let mut imports = Vec::new();
        for name in used(&merged)?.difference(&known) {
            let refs = syntax.items.iter().filter_map(|item| item.import.as_ref());
            let import = refs
                .flat_map(|import| import.refs())
                .find(|r| r.local.as_ref() == Some(name))?;
            imports.push(import);
        }
        let text = Snippet::new("(<>", &merged, "</>)")
            .indented(indent_of(source, range.start), newline(source));
        let mut result = before.replaced(id, range, text)?;
        let everything = Scope {
            targets: vec![Target::File],
            allow: Allow {
                jsx: true,
                logic: true,
            },
            imports: vec!["*".into()],
        };
        for import in imports {
            let alias = import.local.filter(|local| *local != import.name);
            let is_relative = import.module.starts_with("./") || import.module.starts_with("../");
            let add = CodeAction::AddImport {
                module: if is_relative {
                    relative_to(file, &path_from(&home, &import.module))
                } else {
                    import.module
                },
                name: import.name,
                alias,
                type_only: import.type_only,
            };
            let added = self.edit_code(&result, file, &everything, &add.into());
            result = added.ok()?.source;
        }
        for name in before.idle_in(&result) {
            result = self
                .document(result.as_str(), file)
                .without_name(&name)
                .unwrap_or(result);
        }
        Some(result)
    }
}
