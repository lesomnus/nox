//! The components of the app that is edited. The TypeScript engine has the same rules in
//! `tooling/catalog/project.ts`.

use serde::Deserialize;

use crate::catalog::Component;

#[derive(Debug, Clone, Default, Deserialize)]
pub struct Project {
    #[serde(default)]
    pub components: Vec<ProjectComponent>,
    /// How a file can name a directory of the app: `@/` and `/src/`.
    #[serde(default)]
    pub aliases: Vec<(String, String)>,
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
    /// The names of the layers it can be put into. Any container without them.
    #[serde(default)]
    pub parents: Option<Vec<String>>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ProjectPreset {
    pub id: String,
    pub template: String,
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
    /// The module that an import in a file of the app means. `file` is relative to the root.
    fn module_of(&self, file: &str, specifier: &str) -> String {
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
        let bare = [".ts", ".tsx", ".js", ".jsx"]
            .iter()
            .find_map(|end| path.strip_suffix(end))
            .unwrap_or(&path);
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

    /// Whether a module exports any of the components.
    pub fn has_module(&self, file: &str, module: &str) -> bool {
        let path = self.module_of(file, module);
        self.components.iter().any(|c| c.modules.contains(&path))
    }

    /// How a file imports a module: like its other imports, or relative to itself.
    pub fn specifier_of(&self, file: &str, module: &str, used: &[&str]) -> String {
        let Some(path) = module.strip_prefix('/') else {
            return module.into();
        };
        for (name, target) in &self.aliases {
            if let Some(rest) = module.strip_prefix(target.as_str())
                && used.iter().any(|u| u.starts_with(name.as_str()))
            {
                return format!("{name}{rest}");
            }
        }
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
}
