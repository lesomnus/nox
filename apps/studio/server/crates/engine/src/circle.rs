//! Finds components that would render each other without end.

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use crate::Engine;
use crate::parse::{Parsed, Tag, parse};
use crate::scope::{Declaration, Scopes};

/// Reads the file that a module of the app is, such as `/src/card`: its path and its source.
pub type Load<'l> = &'l dyn Fn(&str) -> Option<(String, String)>;

/// Files that pass a name on to each other end somewhere, and so does the app.
const DEPTH: usize = 8;
const LIMIT: usize = 2_000;

/// What a tag names.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
enum Target {
    Here(String),
    There { module: String, name: String },
}
#[derive(Debug, Clone, PartialEq, Eq)]
struct Use {
    target: Target,
    /// Nothing in the code decides whether it is rendered.
    always: bool,
}

struct File {
    /// What each component outside of other code renders.
    components: Vec<(String, Vec<Use>)>,
    /// The exported name and what it is.
    exports: Vec<(String, Target)>,
    /// Modules whose names the file exports as well.
    all: Vec<String>,
}

fn is_component(name: &str) -> bool {
    name.starts_with(|c: char| c.is_ascii_uppercase())
}

/// Not in a component that was declared inside of another one, which may never be used.
fn uses(parsed: &Parsed, scopes: &Scopes, component: &Declaration) -> Vec<Use> {
    let mut found: Vec<Use> = Vec::new();
    let mut add = |object: &str, member: Option<&str>, at: usize, always: bool| {
        let target = match scopes.resolve(object, at) {
            Some(index) if parsed.declarations[index].is_top && member.is_none() => {
                Target::Here(object.into())
            }
            Some(_) => return,
            None => {
                let mut bindings = parsed.bindings.iter();
                let Some((_, module, name)) = bindings.find(|(local, ..)| local == object) else {
                    return;
                };
                let name = match member {
                    Some(member) if name == "*" => member,
                    None if name != "*" => name,
                    _ => return,
                };
                Target::There {
                    module: module.clone(),
                    name: name.into(),
                }
            }
        };
        match found.iter_mut().find(|u| u.target == target) {
            Some(known) => known.always |= always,
            None => found.push(Use { target, always }),
        }
    };
    let within = |at: usize| component.range.contains(at);
    for element in &parsed.elements {
        let at = element.range.start;
        if !within(at) {
            continue;
        }
        // An early `return` can end it before.
        let free = |branch: &usize| within(*branch) && *branch < at;
        let always = !element.conditional && !element.repeated && !parsed.branches.iter().any(free);
        match &element.tag {
            Tag::Name(name) => add(name, None, at + 1, always),
            Tag::Member(object, name) => add(object, Some(name), at + 1, always),
            Tag::Html(_) | Tag::Other => {}
        }
    }
    if !component.is_component {
        // `memo(Card)` renders what it is given.
        for reference in parsed.references.iter().filter(|r| within(r.at)) {
            if is_component(&reference.name) {
                add(&reference.name, None, reference.at, true);
            }
        }
    }
    found
}

fn read(source: &str) -> File {
    let parsed = parse(source);
    let scopes = Scopes::new(&parsed);
    let components = (parsed.declarations.iter())
        .filter(|d| d.is_top && is_component(&d.name))
        .map(|d| (d.name.clone(), uses(&parsed, &scopes, d)))
        .collect();
    let there = |module: &String, name: &String| Target::There {
        module: module.clone(),
        name: name.clone(),
    };
    let passed = parsed.passed.iter();
    let exports = passed
        .filter_map(|(name, exported, module)| Some((exported.clone()?, there(module, name))))
        .chain(parsed.exports.iter().map(|(local, exported)| {
            let mut bindings = parsed.bindings.iter();
            let import = bindings.find(|(name, ..)| name == local);
            let target = match import {
                Some((_, module, name)) => there(module, name),
                None => Target::Here(local.clone()),
            };
            (exported.clone(), target)
        }))
        .collect();
    let whole = parsed.passed.iter().filter(|(_, name, _)| name.is_none());
    File {
        components,
        exports,
        all: whole.map(|(.., module)| module.clone()).collect(),
    }
}

/// A file and the name of a component in it.
type Node = (String, String);

struct Files<'a> {
    engine: &'a Engine,
    load: Load<'a>,
    /// By module, with their paths.
    modules: HashMap<String, Option<String>>,
    files: HashMap<String, Rc<File>>,
    sources: HashMap<String, String>,
}

impl Files<'_> {
    fn open(&mut self, module: &str) -> Option<String> {
        if let Some(known) = self.modules.get(module) {
            return known.clone();
        }
        let loaded = (self.load)(module);
        let path = loaded.map(|(path, source)| {
            // The file of the edit is there already, as it is after it.
            let file = self.files.entry(path.clone());
            file.or_insert_with(|| Rc::new(read(&source)));
            self.sources.insert(path.clone(), source);
            path
        });
        self.modules.insert(module.into(), path.clone());
        path
    }

    /// The component that a name in a file means.
    fn find(&mut self, path: &str, target: &Target, depth: usize) -> Option<Node> {
        let (module, name) = match target {
            Target::Here(name) => return Some((path.into(), name.clone())),
            Target::There { module, name } => (module, name),
        };
        let module = self.engine.catalog.project.module_of(path, module);
        if depth == 0 || !module.starts_with('/') {
            return None;
        }
        let path = self.open(&module)?;
        let file = self.files.get(&path)?.clone();
        if let Some((_, target)) = file.exports.iter().find(|(exported, _)| exported == name) {
            return self.find(&path, target, depth - 1);
        }
        let mut all = file.all.iter().filter(|_| name != "default");
        all.find_map(|module| {
            let target = Target::There {
                module: module.clone(),
                name: name.clone(),
            };
            self.find(&path, &target, depth - 1)
        })
    }

    fn uses(&mut self, (path, name): &Node, always: bool) -> Vec<Node> {
        let Some(file) = self.files.get(path).cloned() else {
            return Vec::new();
        };
        let own = file.components.iter().find(|(own, _)| own == name);
        let uses = own.into_iter().flat_map(|(_, uses)| uses);
        uses.filter(|u| u.always || !always)
            .filter_map(|u| self.find(path, &u.target, DEPTH))
            .collect()
    }

    /// The shortest way from one component to another through what they render.
    fn way(&mut self, from: Node, to: &Node, always: bool) -> Option<Vec<Node>> {
        let mut seen = HashSet::from([from.clone()]);
        let mut ways = vec![vec![from]];
        let mut next = 0;
        while let Some(way) = ways.get(next).cloned() {
            next += 1;
            let last = way.last()?;
            if last == to {
                return Some(way);
            }
            for node in self.uses(last, always) {
                if seen.len() < LIMIT && seen.insert(node.clone()) {
                    ways.push(way.iter().cloned().chain([node]).collect());
                }
            }
        }
        None
    }
}

/// Whether a file can export what another one declares.
fn passes_on(source: &str) -> bool {
    (source.match_indices("export")).any(|(at, word)| {
        source[at + word.len()..]
            .trim_start()
            .starts_with(['{', '*'])
    })
}

impl Engine {
    /// The same engine for a file that uses components whose files changed since the types of the
    /// app were read, so that it knows what they take now. Nothing if there are none.
    pub fn beside(&self, source: &str, file: &str, load: Load) -> Option<Self> {
        if crate::is_sheet(file) {
            return None;
        }
        let project = &self.catalog.project;
        let parsed = parse(source);
        let mut files = Files {
            engine: self,
            load,
            modules: HashMap::new(),
            files: HashMap::new(),
            sources: HashMap::new(),
        };
        let mut used: Vec<(&str, &str)> = Vec::new();
        for (local, module, name) in &parsed.bindings {
            if name != "*" {
                if is_component(local) {
                    used.push((module, name));
                }
                continue;
            }
            for element in &parsed.elements {
                if let Tag::Member(object, name) = &element.tag
                    && object == local
                {
                    used.push((module, name));
                }
            }
        }
        used.sort_unstable();
        used.dedup();
        let mut drafts = Vec::new();
        for (specifier, name) in used {
            let module = project.module_of(file, specifier);
            if !module.starts_with('/') {
                continue;
            }
            let Some((path, text)) = load(&module) else {
                continue;
            };
            if !project.is_news(&path, &crate::document::revision(&text)) && !passes_on(&text) {
                continue;
            }
            let target = Target::There {
                module: specifier.into(),
                name: name.into(),
            };
            let Some((path, own)) = files.find(file, &target, DEPTH) else {
                continue;
            };
            let Some(text) = files.sources.get(&path) else {
                continue;
            };
            if !project.is_news(&path, &crate::document::revision(text)) {
                continue;
            }
            let found = self.document(text, &path).drafted_as(&own);
            drafts.extend(found.map(|it| crate::project::Drafted {
                module,
                export: name.into(),
                ..it
            }));
        }
        if drafts.is_empty() {
            return None;
        }
        let mut next = self.clone();
        next.catalog.project.drafts = drafts;
        Some(next)
    }

    /// What the components that a file exports take, to compare it with another version.
    pub fn shape(&self, source: &str, file: &str) -> String {
        if crate::is_sheet(file) {
            return String::new();
        }
        format!("{:?}", self.document(source, file).drafted())
    }

    /// Why an edit of `file` lets a component render itself without end, if it does. Two of them
    /// may have rendered each other before, which is not up to the edit.
    ///
    /// Code can put a component into itself and still come to an end, as a tree does. With `code`,
    /// only what nothing decides about counts.
    pub fn circle(
        &self,
        file: &str,
        before: &str,
        after: &str,
        code: bool,
        load: Load,
    ) -> Option<String> {
        if crate::is_sheet(file) || before == after {
            return None;
        }
        let known = read(before).components;
        let now = Rc::new(read(after));
        let mut files = Files {
            engine: self,
            load,
            modules: HashMap::new(),
            files: HashMap::from([(file.to_owned(), now.clone())]),
            sources: HashMap::new(),
        };
        for (name, uses) in &now.components {
            let before = known.iter().find(|(own, _)| own == name);
            let is_new = |u: &&Use| {
                let mut before = before.into_iter().flat_map(|(_, uses)| uses);
                !before.any(|b| b.target == u.target && (b.always || !u.always || !code))
            };
            for added in uses.iter().filter(is_new).filter(|u| u.always || !code) {
                let home = (file.to_owned(), name.clone());
                let Some(node) = files.find(file, &added.target, DEPTH) else {
                    continue;
                };
                if let Some(way) = files.way(node, &home, code) {
                    let names: Vec<_> = way.iter().map(|(_, name)| name.as_str()).collect();
                    return Some(reason(&names));
                }
            }
        }
        None
    }
}

/// `way` leads from what is put somewhere to where that is. `src/state/circle.ts` says the same.
fn reason(way: &[&str]) -> String {
    let (Some(first), Some(last)) = (way.first(), way.last()) else {
        return String::new();
    };
    if way.len() < 2 {
        return format!("{first} cannot be inside itself.");
    }
    let steps: Vec<_> = (way.windows(2))
        .map(|pair| format!("{} contains {}", pair[0], pair[1]))
        .collect();
    format!("{first} cannot be inside {last}: {}.", steps.join(", and "))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn circle(files: &[(&str, &str)], file: &str, after: &str, code: bool) -> Option<String> {
        let engine = Engine::new(crate::Catalog::default());
        let source = |path: &str| {
            let mut files = files.iter();
            files.find(|(name, _)| *name == path).map(|(_, s)| *s)
        };
        let load = |module: &str| {
            let names = [
                format!("{}.tsx", &module[1..]),
                format!("{}/index.ts", &module[1..]),
            ];
            let path = names.into_iter().find(|path| source(path).is_some())?;
            let text = source(&path)?.to_owned();
            Some((path, text))
        };
        engine.circle(file, source(file).unwrap_or_default(), after, code, &load)
    }

    const OUTER: &str = "import { Inner } from \"./parts\";\nexport default function Outer() { return <p><Inner /></p>; }\n";
    const PARTS: &str = "export * from \"./more\";\nexport { Inner } from \"./inner\";\n";
    const INNER: &str = "export function Inner() { return <p />; }\n";
    const FILES: [(&str, &str); 3] = [
        ("src/outer.tsx", OUTER),
        ("src/parts/index.ts", PARTS),
        ("src/parts/inner.tsx", INNER),
    ];

    #[test]
    fn a_component_does_not_go_into_what_it_contains() {
        let after =
            "import Out from \"../outer\";\nexport function Inner() { return <p><Out /></p>; }\n";
        let message = "Outer cannot be inside Inner: Outer contains Inner.";
        for code in [false, true] {
            let found = circle(&FILES, "src/parts/inner.tsx", after, code);
            assert_eq!(found.as_deref(), Some(message));
        }
        // Another component of the file may have it.
        let beside = format!(
            "import Out from \"../outer\";\n{INNER}function Page() {{ return <Out />; }}\n"
        );
        assert_eq!(circle(&FILES, "src/parts/inner.tsx", &beside, false), None);
        // It was like this before.
        let mut files = FILES;
        files[2].1 = after;
        let later = after.replace("<p>", "<p id=\"a\">");
        assert_eq!(circle(&files, "src/parts/inner.tsx", &later, false), None);
    }

    #[test]
    fn a_circle_in_one_file_names_every_step() {
        let before = "import * as React from \"react\";\nfunction A() { return <B />; }\nconst B = React.memo(C);\nfunction C() { return <p />; }\n";
        let after = before.replace("<p />", "<p><A /></p>");
        let files = [("a.tsx", before)];
        assert_eq!(
            circle(&files, "a.tsx", &after, false).as_deref(),
            Some("A cannot be inside C: A contains B, and B contains C.")
        );
        let itself = before.replace("<p />", "<p><C /></p>");
        assert_eq!(
            circle(&files, "a.tsx", &itself, false).as_deref(),
            Some("C cannot be inside itself.")
        );
    }

    #[test]
    fn code_can_come_to_an_end() {
        let before = "function Tree({ items }) { return <ul />; }\n";
        let files = [("a.tsx", before)];
        for after in [
            "function Tree({ items }) { return <ul>{items.map((i) => <Tree items={i} />)}</ul>; }\n",
            "function Tree({ items }) { return <ul>{items && <Tree items={items.next} />}</ul>; }\n",
            "function Tree({ items }) { if (!items) return null; return <Tree items={items.next} />; }\n",
        ] {
            assert_eq!(circle(&files, "a.tsx", after, true), None, "{after}");
            assert!(circle(&files, "a.tsx", after, false).is_some(), "{after}");
        }
        let after = "function Tree({ items }) { return <ul><Tree items={items} /></ul>; }\n";
        assert!(circle(&files, "a.tsx", after, true).is_some());
    }
}
