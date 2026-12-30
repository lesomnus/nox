//! The components of the app that is edited. The TypeScript engine has the same rules in
//! `tooling/catalog/project.ts`.

use std::collections::HashMap;

use serde::Deserialize;

use crate::catalog::{Component, Spec};
use crate::parse::Inside;

#[derive(Debug, Clone, Default, Deserialize)]
pub struct Project {
    #[serde(default)]
    pub components: Vec<ProjectComponent>,
    /// What the files declare that are open in the editor, also what they do not export. A layer of
    /// the same file is found by the name of the declaration and the first of `modules`, which is
    /// the file.
    #[serde(default)]
    pub locals: Vec<ProjectComponent>,
    /// How a file can name a directory of the app: `@/` and `/src/`.
    #[serde(default)]
    pub aliases: Vec<(String, String)>,
    /// How most files of the app import others, for one that has no such import yet.
    #[serde(default)]
    pub imports: Imports,
    /// The revision of every file of the app when its types were read, by path.
    #[serde(default)]
    pub read: HashMap<String, String>,
    /// What other files export that changed since then.
    #[serde(skip)]
    pub drafts: Vec<Drafted>,
}

/// A component as the source of its file has it now, which the types of the app do not know yet.
#[derive(Debug, Clone)]
pub struct Drafted {
    /// The module that its file is.
    pub module: String,
    pub export: String,
    pub props: Vec<DraftedProp>,
    pub inside: Option<Inside>,
    /// The names of all its props, if the source tells them.
    pub every: Option<Vec<String>>,
}

#[derive(Debug, Clone)]
pub struct DraftedProp {
    pub name: String,
    pub spec: Spec,
    /// See `Property`.
    pub like: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct Imports {
    /// What they write at the end of a module: nothing, `.js`, or `.tsx` for the extension that it
    /// has.
    pub ending: String,
    /// Whether they use an alias for another directory.
    pub alias: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ProjectComponent {
    /// What an `insert` command names: the module and the export, such as `/src/card#Card`.
    pub id: String,
    #[serde(flatten)]
    pub component: Component,
    /// The exported name, or `default`.
    pub export: String,
    /// The modules that export it. Those of the app start with `/`, from its root and without an
    /// extension. Others are names of packages.
    pub modules: Vec<String>,
    /// What a new import names, with the extension that the app writes: `/src/card.js`.
    pub from: String,
    /// JSX with `{tag}` in place of its name in the file.
    pub template: String,
    /// Other ways to insert it, by what an `insert` command names.
    #[serde(default)]
    pub presets: Vec<ProjectPreset>,
    /// The tag of HTML that it always renders around everything else, if its source says so.
    #[serde(default)]
    pub root: Option<String>,
    /// The names of the layers it can be put into. Any container without them.
    #[serde(default)]
    pub parents: Option<Vec<String>>,
    /// Whether the configuration says what goes inside, whatever the source does.
    #[serde(default)]
    pub decided: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ProjectPreset {
    pub id: String,
    pub template: String,
}

/// The extension of a module of code.
fn code_ending(module: &str) -> Option<&'static str> {
    let endings = [".tsx", ".ts", ".jsx", ".js"];
    endings.into_iter().find(|end| module.ends_with(end))
}

/// The module that a file of the app is.
pub(crate) fn module_of_file(file: &str) -> String {
    let path = format!("/{file}");
    let bare = &path[..path.len() - code_ending(&path).map_or(0, str::len)];
    match bare.strip_suffix("/index") {
        Some(directory) if !directory.is_empty() => directory.into(),
        _ => bare.into(),
    }
}

impl ProjectComponent {
    /// The template that an `insert` command names.
    pub fn template(&self, name: &str) -> Option<&str> {
        if self.id == name {
            return Some(&self.template);
        }
        let preset = self.presets.iter().find(|p| p.id == name)?;
        Some(&preset.template)
    }
}

impl Project {
    /// Whether a file has another content than when the types were read.
    pub fn is_news(&self, file: &str, revision: &str) -> bool {
        self.read.get(file).is_none_or(|known| known != revision)
    }

    /// The module that an import in a file of the app means. `file` is relative to the root.
    pub(crate) fn module_of(&self, file: &str, specifier: &str) -> String {
        let is_relative = matches!(specifier, "." | "..")
            || specifier.starts_with("./")
            || specifier.starts_with("../");
        let path = if is_relative {
            let mut steps: Vec<&str> = file.split('/').collect();
            steps.pop();
            for step in specifier.split('/') {
                match step {
                    ".." => {
                        steps.pop();
                    }
                    "" | "." => {}
                    _ => steps.push(step),
                }
            }
            format!("/{}", steps.join("/"))
        } else {
            let alias = self.aliases.iter().find_map(|(name, target)| {
                let rest = specifier.strip_prefix(name.as_str())?;
                Some(format!("{target}{rest}"))
            });
            alias.unwrap_or_else(|| specifier.into())
        };
        let bare = &path[..path.len() - code_ending(&path).map_or(0, str::len)];
        match bare.strip_suffix("/index") {
            Some(directory) if !directory.is_empty() => directory.into(),
            _ => bare.into(),
        }
    }

    /// The component that an import means.
    pub fn find(&self, file: &str, module: &str, name: &str) -> Option<usize> {
        if self.components.is_empty() {
            return None;
        }
        let path = self.module_of(file, module);
        self.components
            .iter()
            .position(|c| c.export == name && c.modules.contains(&path))
    }

    /// The same in the draft of its file.
    pub(crate) fn draft(&self, file: &str, module: &str, name: &str) -> Option<usize> {
        if self.drafts.is_empty() {
            return None;
        }
        let path = self.module_of(file, module);
        (self.drafts.iter()).position(|d| d.export == name && d.module == path)
    }

    /// The component that a file declares.
    pub fn local(&self, file: &str, name: &str) -> Option<&ProjectComponent> {
        if self.locals.is_empty() {
            return None;
        }
        let module = module_of_file(file);
        let is_it =
            |c: &&ProjectComponent| c.component.name == name && c.modules.first() == Some(&module);
        self.locals.iter().find(is_it)
    }

    /// Whether a module exports any of the components.
    pub fn has_module(&self, file: &str, module: &str) -> bool {
        let path = self.module_of(file, module);
        self.components.iter().any(|c| c.modules.contains(&path))
    }

    /// The imports of other code of the app.
    fn own<'u>(&self, used: &[&'u str]) -> Vec<&'u str> {
        let is_own = |u: &&str| {
            u.starts_with("./")
                || u.starts_with("../")
                || self.aliases.iter().any(|(name, _)| u.starts_with(name))
        };
        // A style sheet or a picture always has one.
        let is_other = |u: &str| {
            let word = |c: char| c.is_ascii_alphanumeric() || c == '_';
            code_ending(u).is_none()
                && (u.rsplit_once('.'))
                    .is_some_and(|(_, end)| !end.is_empty() && end.chars().all(word))
        };
        let own = used.iter().copied().filter(is_own);
        own.filter(|u| !is_other(u)).collect()
    }

    /// What a new import of a file names, as `from` of a component does. `path` is relative to the
    /// root.
    pub fn from_of(&self, path: &str, used: &[&str]) -> String {
        let own = self.own(used);
        let sources = |u: &&str| matches!(code_ending(u), Some(".ts" | ".tsx"));
        let ending = if own.is_empty() {
            self.imports.ending.as_str()
        } else if own.iter().any(|u| code_ending(u).is_none()) {
            ""
        } else if own.iter().any(sources) {
            ".tsx"
        } else {
            ".js"
        };
        match (ending, code_ending(path)) {
            ("", _) => module_of_file(path),
            (".js", Some(end)) => format!("/{}.js", &path[..path.len() - end.len()]),
            _ => format!("/{path}"),
        }
    }

    /// The module with an extension if the file writes those, whatever the rest of the app does.
    fn ending(&self, module: &str, used: &[&str]) -> String {
        let own = self.own(used);
        if own.is_empty() {
            return module.into();
        }
        let ending = code_ending(module);
        if own.iter().any(|u| code_ending(u).is_none()) {
            return module[..module.len() - ending.map_or(0, str::len)].into();
        }
        let sources = |u: &&str| matches!(code_ending(u), Some(".ts" | ".tsx"));
        if ending.is_some() || own.iter().any(sources) {
            return module.into();
        }
        format!("{module}.js")
    }

    /// How a file imports a module: like its other imports, or relative to itself.
    pub fn specifier_of(&self, file: &str, module: &str, used: &[&str]) -> String {
        if !module.starts_with('/') {
            return module.into();
        }
        let module = &self.ending(module, used);
        let path = &module[1..];
        let mut from: Vec<&str> = file.split('/').collect();
        from.pop();
        let to: Vec<&str> = path.split('/').collect();
        let is_near = from == to[..to.len() - 1];
        let is_first = self.own(used).is_empty();
        let aliases = if is_near && used.iter().any(|u| u.starts_with("./")) {
            &[]
        } else {
            self.aliases.as_slice()
        };
        for (name, target) in aliases {
            if let Some(rest) = module.strip_prefix(target.as_str())
                && (used.iter().any(|u| u.starts_with(name.as_str()))
                    || (is_first && !is_near && self.imports.alias))
            {
                return format!("{name}{rest}");
            }
        }
        relative_to(file, path)
    }
}

/// The path that a relative one means in a file. Both are relative to the root.
pub(crate) fn path_from(file: &str, relative: &str) -> String {
    let mut steps: Vec<&str> = file.split('/').collect();
    steps.pop();
    for step in relative.split('/') {
        match step {
            ".." => drop(steps.pop()),
            "" | "." => {}
            _ => steps.push(step),
        }
    }
    steps.join("/")
}

/// How a file names a path relative to itself.
pub(crate) fn relative_to(file: &str, path: &str) -> String {
    let mut from: Vec<&str> = file.split('/').collect();
    from.pop();
    let to: Vec<&str> = path.split('/').collect();
    let shared = (from.iter().zip(&to[..to.len() - 1]))
        .take_while(|(a, b)| a == b)
        .count();
    let up = "../".repeat(from.len() - shared);
    let start = if up.is_empty() { "./" } else { &up };
    format!("{start}{}", to[shared..].join("/"))
}
