//! Turns file system notifications into a comparison of open documents with the disk.
//!
//! Notifications only say when to look. Watching directories, not files, is what makes an
//! atomic replacement by an IDE visible: the watched file itself is gone after one.

use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::Weak;
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::time::Duration;

use notify::event::{AccessKind, AccessMode, EventKind};
use notify::{RecursiveMode, Watcher as _};

use crate::studio::Studio;

/// Notifications closer together than this are handled at once.
const QUIET: Duration = Duration::from_millis(30);

enum Signal {
    Watch(PathBuf),
    Changed,
    Stop,
}

/// Held by the core. Dropping it ends the watching thread.
pub(crate) struct Watcher(Sender<Signal>);

impl Watcher {
    pub fn new() -> (Self, Watching) {
        let (sender, receiver) = channel();
        let watching = Watching {
            sender: sender.clone(),
            receiver,
        };
        (Self(sender), watching)
    }

    pub fn watch(&self, directory: PathBuf) {
        // Without the thread, polling still finds changes.
        let _ = self.0.send(Signal::Watch(directory));
    }
}

impl Drop for Watcher {
    fn drop(&mut self) {
        let _ = self.0.send(Signal::Stop);
    }
}

pub(crate) struct Watching {
    sender: Sender<Signal>,
    receiver: Receiver<Signal>,
}

impl Watching {
    pub fn start(self, studio: Weak<Studio>) -> std::io::Result<()> {
        let sender = self.sender;
        let notifier = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
            // Reading a document also notifies; reacting to that would never end.
            let relevant = event.map_or(true, |e| {
                !e.kind.is_access()
                    || e.kind == EventKind::Access(AccessKind::Close(AccessMode::Write))
            });
            if relevant {
                let _ = sender.send(Signal::Changed);
            }
        });
        let mut notifier = match notifier {
            Ok(notifier) => notifier,
            Err(error) => {
                eprintln!("nox-studio-server: file watching is unavailable, polling: {error}");
                return Ok(());
            }
        };
        let receiver = self.receiver;
        std::thread::Builder::new()
            .name("watch".into())
            .spawn(move || {
                let mut watched = BTreeSet::new();
                while let Ok(first) = receiver.recv() {
                    let mut signal = Some(first);
                    while let Some(next) = signal {
                        match next {
                            Signal::Stop => return,
                            Signal::Changed => {}
                            Signal::Watch(directory) => {
                                if !watched.contains(&directory) {
                                    match notifier.watch(&directory, RecursiveMode::NonRecursive) {
                                        Ok(()) => {
                                            watched.insert(directory);
                                        }
                                        Err(error) => eprintln!(
                                            "nox-studio-server: cannot watch a directory, polling: {error}"
                                        ),
                                    }
                                }
                            }
                        }
                        signal = match receiver.recv_timeout(QUIET) {
                            Ok(next) => Some(next),
                            Err(RecvTimeoutError::Timeout) => None,
                            Err(RecvTimeoutError::Disconnected) => return,
                        };
                    }
                    // This also covers a save between opening a document and watching it.
                    match studio.upgrade() {
                        Some(studio) => studio.refresh(),
                        None => return,
                    }
                }
            })?;
        Ok(())
    }
}
