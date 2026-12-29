//! The history on the disk, so that a server that starts again can still undo.
//!
//! `history.jsonl` in the state directory has a line for everything that happened to the history.
//! A save appends to it without flushing. After a power failure the last lines can be missing.
//! That does no harm, because every start compares the files with the revisions that the history
//! left them in, and drops the steps of files that are different.

use std::borrow::Cow;
use std::collections::BTreeMap;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::history::{Entry, Views};

const VERSION: u32 = 1;
/// How much may be appended before the file is written anew.
const GROWTH: usize = 32 * 1024 * 1024;

#[derive(Serialize, Deserialize)]
#[serde(tag = "line", rename_all = "camelCase")]
#[expect(clippy::large_enum_variant)] // One at a time is read or written.
enum Line<'a> {
    Format {
        version: u32,
    },
    /// A new entry, or one that another change became a part of. It is the latest one.
    Entry {
        entry: Cow<'a, Entry>,
    },
    Undone {
        id: u64,
        order: Option<u64>,
    },
    Dropped {
        id: u64,
    },
    /// Every entry that a save outside Studio ended, as clients see it.
    Lost {
        entries: Cow<'a, [Value]>,
    },
    State(Cow<'a, State>),
}

/// What is known besides the entries.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct State {
    /// How many entries there were ever, and how many sessions.
    pub issued: u64,
    pub sessions: u64,
    /// The revision that every document with entries has on the disk.
    pub revisions: BTreeMap<String, String>,
    /// The hashed keys of the sessions that own entries. Whoever has the key gets the session back.
    pub owners: BTreeMap<String, String>,
    /// What each of them sees as one history.
    #[serde(default)]
    pub views: Views,
}

#[derive(Default)]
pub struct Loaded {
    pub entries: Vec<Entry>,
    pub lost: Vec<Value>,
    pub state: State,
}

pub struct Kept {
    path: PathBuf,
    file: Option<File>,
    /// What the file says about each entry: its version, and when it was undone.
    entries: BTreeMap<u64, (u64, Option<u64>)>,
    lost: Vec<Value>,
    state: State,
    appended: usize,
}

impl Kept {
    pub fn new(directory: &Path) -> Self {
        Self {
            path: directory.join("history.jsonl"),
            file: None,
            entries: BTreeMap::new(),
            lost: Vec::new(),
            state: State::default(),
            appended: 0,
        }
    }

    /// Reads as far as the file makes sense.
    pub fn load(&self) -> Loaded {
        let mut loaded = Loaded::default();
        let Ok(bytes) = fs::read(&self.path) else {
            return loaded;
        };
        for (index, line) in bytes.split(|b| *b == b'\n').enumerate() {
            let Ok(line) = serde_json::from_slice::<Line>(line) else {
                break;
            };
            if (index == 0) != matches!(line, Line::Format { version: VERSION }) {
                break;
            }
            let entries = &mut loaded.entries;
            match line {
                Line::Format { .. } => {}
                Line::Entry { entry } => {
                    entries.retain(|e| e.id != entry.id);
                    entries.push(entry.into_owned());
                }
                Line::Undone { id, order } => {
                    if let Some(entry) = entries.iter_mut().find(|e| e.id == id) {
                        entry.undone = order;
                    }
                }
                Line::Dropped { id } => entries.retain(|e| e.id != id),
                Line::Lost { entries } => loaded.lost = entries.into_owned(),
                Line::State(state) => loaded.state = state.into_owned(),
            }
        }
        loaded
    }

    /// Adds what changed since the last time.
    pub fn save<'a>(
        &mut self,
        entries: impl Iterator<Item = &'a Entry> + Clone,
        lost: Vec<Value>,
        state: State,
    ) {
        let anew = self.file.is_none() || self.appended > GROWTH;
        if anew {
            self.entries.clear();
            self.lost.clear();
        }
        let now: BTreeMap<_, _> = entries
            .clone()
            .map(|e| (e.id, (e.version, e.undone)))
            .collect();
        let mut lines = Vec::new();
        if anew {
            lines.push(Line::Format { version: VERSION });
        }
        for id in self.entries.keys().filter(|id| !now.contains_key(id)) {
            lines.push(Line::Dropped { id: *id });
        }
        for entry in entries {
            match self.entries.get(&entry.id) {
                Some((version, _)) if *version != entry.version => {}
                Some((_, undone)) => {
                    if *undone != entry.undone {
                        lines.push(Line::Undone {
                            id: entry.id,
                            order: entry.undone,
                        });
                    }
                    continue;
                }
                None => {}
            }
            lines.push(Line::Entry {
                entry: Cow::Borrowed(entry),
            });
        }
        if lost != self.lost {
            lines.push(Line::Lost {
                entries: Cow::Borrowed(&lost),
            });
        }
        // The last line, so that a part of the others does not pass for the whole.
        if anew || state != self.state {
            lines.push(Line::State(Cow::Borrowed(&state)));
        }
        if lines.is_empty() {
            return;
        }
        let written = write(self.file.as_ref().filter(|_| !anew), &self.path, &lines);
        drop(lines);
        match written {
            Ok((file, bytes)) => {
                self.file = file.or(self.file.take());
                self.appended = if anew { 0 } else { self.appended + bytes };
                (self.entries, self.lost, self.state) = (now, lost, state);
            }
            Err(error) => {
                // The next change writes everything again.
                self.file = None;
                eprintln!("nox-studio-server: could not keep the undo history: {error}");
            }
        }
    }
}

/// Appends to the file, or writes a new one and returns it.
fn write(file: Option<&File>, path: &Path, lines: &[Line]) -> io::Result<(Option<File>, usize)> {
    let mut text = Vec::new();
    for line in lines {
        serde_json::to_writer(&mut text, line)?;
        text.push(b'\n');
    }
    if let Some(mut file) = file {
        file.write_all(&text)?;
        return Ok((None, text.len()));
    }
    let temporary = path.with_extension("tmp");
    let mut options = OpenOptions::new();
    options.write(true).create(true).truncate(true);
    // It has the source of the app, like the files themselves, and who may undo what.
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let mut file = options.open(&temporary)?;
    file.write_all(&text)?;
    fs::rename(temporary, path)?;
    Ok((Some(file), text.len()))
}
