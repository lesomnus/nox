//! Path resolution: one real file has exactly one canonical path, inside the workspace root.

use std::cell::RefCell;
use std::collections::HashMap;
use std::io;
use std::path::{Component, Path, PathBuf};
use std::time::SystemTime;

use ignore::WalkBuilder;
use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::documents::check_size;
use crate::engine_api::is_sheet;
use crate::error::{Code, Failure, Outcome};

/// Same as `revision()` in `apps/studio/src/source/tsx.ts`.
pub fn revision(source: &str) -> String {
    hex::encode(Sha256::digest(source.as_bytes()))
}

pub const STATE_DIR: &str = ".nox-studio";
const PRIVATE_DIRS: [&str; 3] = [".git", "node_modules", STATE_DIR];

/// Build output, for projects without a `.gitignore` that says so.
const OUTPUT_DIRS: [&str; 5] = ["dist", "coverage", "storybook-static", "target", "out"];
/// Nobody looks through a longer list, and a request should not take long.
const LIST_LIMIT: usize = 5_000;

pub struct Workspace {
    root: PathBuf,
    /// Sources of Studio itself, relative to the root with `/` separators.
    own: Vec<String>,
    /// What was found out about files that have not changed since.
    known: RefCell<HashMap<String, Known>>,
}

struct Known {
    modified: Option<SystemTime>,
    size: u64,
    look: Look,
}

/// What the text of a file tells without running it.
#[derive(Clone, Default)]
struct Look {
    /// It has a default export, as screens do.
    screen: bool,
    problem: Option<String>,
}

/// A TSX file that somebody may want to open.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Candidate {
    pub path: String,
    /// It has a default export, as screens do. Other files hold the parts of screens.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub screen: bool,
    /// Why Studio cannot show it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Location {
    pub path: PathBuf,
    /// Relative to the workspace root, with `/` separators.
    pub relative: String,
}

fn outside() -> Failure {
    Failure::new(
        Code::PathOutsideWorkspace,
        "The path is outside the workspace.",
    )
}

/// With `/` separators, if it is valid Unicode.
fn relative(path: &Path) -> Option<String> {
    let parts: Option<Vec<_>> = path.iter().map(|part| part.to_str()).collect();
    Some(parts?.join("/"))
}

/// Whether the text of a file rules out that it is a screen. A quick look, not a parser: it
/// rather offers a file too many.
fn look(path: &str, source: &str) -> Look {
    let refuse = |why: &str| Look {
        screen: false,
        problem: Some(why.to_owned()),
    };
    if path.ends_with(".stories.tsx") {
        return refuse("It describes stories for Storybook, not a screen.");
    }
    // Studio shows the default export, or else one that is named like a component.
    let exported = source.match_indices("export").filter_map(|(at, word)| {
        let is_name = |c: char| c.is_alphanumeric() || c == '_' || c == '$';
        let rest = &source[at + word.len()..];
        (!source[..at].ends_with(is_name) && !rest.starts_with(is_name)).then_some(rest)
    });
    let is_default = |name: &str| name == "default";
    let mut found = false;
    for rest in exported {
        if exports(rest, is_default) {
            return Look {
                screen: true,
                problem: None,
            };
        }
        found |= rest.trim_start().starts_with('*')
            || exports(rest, |name| name.starts_with(char::is_uppercase));
    }
    if found {
        Look::default()
    } else {
        refuse("It exports no component.")
    }
}

/// Whether what follows `export` has such a name.
fn exports(rest: &str, named: impl Fn(&str) -> bool) -> bool {
    let rest = rest.trim_start();
    if let Some(list) = rest.strip_prefix('{') {
        let list = list.split('}').next().unwrap_or_default();
        return list.split(',').any(|item| {
            let item: Vec<_> = item.split_whitespace().collect();
            item.first() != Some(&"type") && item.last().is_some_and(|name| named(name))
        });
    }
    rest.split(|c: char| c.is_whitespace() || c == '*')
        .find(|word| !["", "async", "function", "class", "const", "let", "var"].contains(word))
        .is_some_and(named)
}

/// A name that every file system and import takes as it is.
fn is_file_name(name: &str) -> bool {
    name.len() <= 100
        && name.strip_suffix(".tsx").is_some_and(|stem| {
            stem.starts_with(|c: char| c.is_ascii_alphanumeric())
                && stem
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        })
}

impl Workspace {
    pub fn new(root: &Path, own: &[PathBuf]) -> io::Result<Self> {
        let root = root.canonicalize()?;
        if !root.is_dir() {
            return Err(io::Error::new(
                io::ErrorKind::NotADirectory,
                "the workspace root is not a directory",
            ));
        }
        let own = own
            .iter()
            // One that does not exist or lies elsewhere has nothing to protect.
            .filter_map(|directory| {
                let path = root.join(directory).canonicalize().ok()?;
                relative(path.strip_prefix(&root).ok()?)
            })
            .collect();
        Ok(Self {
            root,
            own,
            known: RefCell::default(),
        })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Resolves a client-supplied path (relative to the root, or absolute inside it).
    pub fn resolve(&self, raw: &str) -> Outcome<Location> {
        if raw.is_empty() || raw.contains('\0') {
            return Err(Failure::new(Code::InvalidRequest, "Invalid path."));
        }
        let joined = self.root.join(raw);
        // Refuse a lexical escape first so that the answer does not reveal what exists outside.
        let mut depth = PathBuf::new();
        for part in joined.components() {
            match part {
                Component::ParentDir => {
                    depth.pop();
                }
                Component::CurDir => {}
                other => depth.push(other),
            }
        }
        if !depth.starts_with(&self.root) {
            return Err(outside());
        }
        let path = joined.canonicalize().map_err(|error| match error.kind() {
            io::ErrorKind::NotFound | io::ErrorKind::NotADirectory => {
                Failure::new(Code::DocumentMissing, "The file does not exist.")
            }
            _ => Failure::io("resolve the path", &error),
        })?;
        let inner = path.strip_prefix(&self.root).map_err(|_| outside())?;
        let mut parts = Vec::new();
        for part in inner.components() {
            let part = part.as_os_str().to_str().ok_or_else(|| {
                Failure::new(Code::UnsupportedFile, "The path is not valid Unicode.")
            })?;
            if PRIVATE_DIRS.contains(&part) {
                return Err(Failure::new(
                    Code::UnsupportedFile,
                    format!("Files in {part} cannot be edited."),
                ));
            }
            parts.push(part);
        }
        let known = path.extension().is_some_and(|e| e == "tsx")
            || path
                .file_name()
                .and_then(|n| n.to_str())
                .is_some_and(is_sheet);
        if !known || !path.is_file() {
            return Err(Failure::new(
                Code::UnsupportedFile,
                "Only TSX and CSS files can be opened.",
            ));
        }
        let relative = parts.join("/");
        if let Some(own) = self.owner(&relative) {
            return Err(Failure::new(
                Code::UnsupportedFile,
                format!("Files in {own} are part of Nox Studio itself."),
            ));
        }
        let location = Location { relative, path };
        self.verify(&location.path)?;
        Ok(location)
    }

    /// Where a new file may go: in a folder that exists, under a name that nothing has yet.
    pub fn vacant(&self, raw: &str) -> Outcome<PathBuf> {
        let (folder, name) = raw.rsplit_once('/').unwrap_or(("", raw));
        if !is_file_name(name) {
            return Err(Failure::new(
                Code::InvalidRequest,
                "A file name starts with a letter or a digit, has only letters, digits, \
                 \".\", \"-\" and \"_\", and ends with .tsx.",
            ));
        }
        // An absolute path or `..` would say more about the machine than the project.
        let plain = Path::new(folder)
            .components()
            .all(|part| matches!(part, Component::Normal(_) | Component::CurDir));
        if !plain || raw.starts_with('/') {
            return Err(outside());
        }
        let directory = self
            .root
            .join(folder)
            .canonicalize()
            .ok()
            .filter(|path| path.is_dir())
            .ok_or_else(|| {
                Failure::new(
                    Code::DocumentMissing,
                    format!("The folder {folder} does not exist."),
                )
            })?;
        // A link may lead anywhere.
        let inner = directory.strip_prefix(&self.root).map_err(|_| outside())?;
        let inner = relative(inner)
            .ok_or_else(|| Failure::new(Code::UnsupportedFile, "The path is not valid Unicode."))?;
        if let Some(part) = inner.split('/').find(|part| PRIVATE_DIRS.contains(part)) {
            return Err(Failure::new(
                Code::UnsupportedFile,
                format!("Files in {part} cannot be edited."),
            ));
        }
        if let Some(own) = self.owner(&format!("{inner}/{name}")) {
            return Err(Failure::new(
                Code::UnsupportedFile,
                format!("Files in {own} are part of Nox Studio itself."),
            ));
        }
        Ok(directory.join(name))
    }

    /// The directory of Studio's own sources that a file is in.
    fn owner(&self, relative: &str) -> Option<&str> {
        self.own
            .iter()
            .find(|own| {
                relative
                    .strip_prefix(own.as_str())
                    .is_some_and(|rest| rest.starts_with('/'))
            })
            .map(String::as_str)
    }

    /// The TSX files to choose from, and whether there are more. Hidden and ignored files,
    /// dependencies, build output, links and Studio's own sources are left out.
    pub fn list(&self) -> (Vec<Candidate>, bool) {
        let mut found = self.walk().filter_map(|entry| {
            let path = entry.path();
            let tsx = path.extension().is_some_and(|e| e == "tsx");
            // A link is another name of a file that is listed itself, or leads outside.
            let file = entry.file_type().is_some_and(|t| t.is_file());
            let relative = relative(path.strip_prefix(&self.root).ok()?)?;
            (tsx && file).then(|| {
                let Look { screen, problem } = self.look(path, &relative);
                Candidate {
                    path: relative,
                    screen,
                    problem,
                }
            })
        });
        let files: Vec<_> = found.by_ref().take(LIST_LIMIT).collect();
        let truncated = found.next().is_some();
        (files, truncated)
    }

    /// Everything in the project that is not hidden, ignored, built or of somebody else.
    fn walk(&self) -> impl Iterator<Item = ignore::DirEntry> + use<> {
        let root = self.root.clone();
        let own = self.own.clone();
        let walk = WalkBuilder::new(&self.root)
            // Ignore files above the root are about another project.
            .parents(false)
            .git_global(false)
            .require_git(false)
            .sort_by_file_name(|a, b| a.cmp(b))
            .filter_entry(move |entry| {
                let name = entry.file_name().to_str().unwrap_or_default();
                let directory = entry.file_type().is_some_and(|t| t.is_dir());
                entry.depth() == 0
                    || !directory
                    || !(PRIVATE_DIRS.contains(&name)
                        || OUTPUT_DIRS.contains(&name)
                        || entry
                            .path()
                            .strip_prefix(&root)
                            .ok()
                            .and_then(relative)
                            .is_some_and(|path| own.contains(&path)))
            })
            .build();
        walk.flatten()
    }

    /// Whether the code of the project seems to import a file. Text that only looks like it counts,
    /// and so does a path of the project that could lead there.
    pub fn is_imported(&self, path: &Path) -> bool {
        let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
            return true;
        };
        let name = format!("/{stem}");
        let quotes = ['"', '\'', '`'];
        // A path from the file itself says exactly what it is about.
        let is_other = |from: &Path, before: &str| {
            let module = before.rfind(quotes).map(|at| &before[at + 1..]);
            let Some(module) = module.filter(|m| m.starts_with('.') && !m.contains('\n')) else {
                return false;
            };
            let mut folder = from.parent().map(Path::to_path_buf).unwrap_or_default();
            for part in module.split('/') {
                match part {
                    "." | "" => {}
                    ".." => {
                        folder.pop();
                    }
                    part => folder.push(part),
                }
            }
            Some(folder.as_path()) != path.parent()
        };
        self.walk().any(|entry| {
            let other = entry.path();
            let code = other
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| ["ts", "tsx", "js", "jsx", "mts", "mjs", "mdx"].contains(&e));
            code && other != path
                && std::fs::read_to_string(other).is_ok_and(|text| {
                    text.match_indices(&name).any(|(at, _)| {
                        let rest = &text[at + name.len()..];
                        rest.starts_with(['"', '\'', '`', '.', '?'])
                            && !is_other(other, &text[..at])
                    })
                })
        })
    }

    /// Whether a file can be shown as a screen, as far as that can be told without running it.
    fn look(&self, path: &Path, relative: &str) -> Look {
        let refuse = |why: String| Look {
            screen: false,
            problem: Some(why),
        };
        if let Err(failure) = self.verify(path) {
            return refuse(failure.message);
        }
        let Ok(metadata) = path.metadata() else {
            return Look::default();
        };
        let (modified, size) = (metadata.modified().ok(), metadata.len());
        if let Some(known) = self.known.borrow().get(relative)
            && known.modified.is_some()
            && known.modified == modified
            && known.size == size
        {
            return known.look.clone();
        }
        let look = if let Err(failure) = check_size(size as usize) {
            refuse(failure.message)
        } else {
            match std::fs::read(path).map(String::from_utf8) {
                Err(_) => refuse("The file cannot be read.".into()),
                Ok(Err(_)) => refuse("The file is not valid UTF-8.".into()),
                Ok(Ok(source)) => look(relative, &source),
            }
        };
        let known = Known {
            modified,
            size,
            look: look.clone(),
        };
        self.known.borrow_mut().insert(relative.to_owned(), known);
        look
    }

    /// Checks that an opened path still leads to that very file and to no other name.
    ///
    /// A directory on the way may have become a symbolic link. A second hard link would be the
    /// same file under another document ID, and replacing the file would break the link.
    pub fn verify(&self, path: &Path) -> Outcome<()> {
        let same = path.canonicalize().is_ok_and(|now| now == path);
        let metadata = path.metadata().ok().filter(|m| same && m.is_file());
        let Some(metadata) = metadata else {
            return Err(Failure::new(
                Code::DocumentMissing,
                "The file does not exist.",
            ));
        };
        #[cfg(unix)]
        if std::os::unix::fs::MetadataExt::nlink(&metadata) > 1 {
            return Err(Failure::new(
                Code::HardLinked,
                "The file has more than one hard link and cannot be edited safely.",
            ));
        }
        #[cfg(not(unix))]
        let _ = metadata;
        Ok(())
    }
}
