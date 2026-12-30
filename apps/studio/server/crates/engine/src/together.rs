//! Many changes at once, such as a value for every selected layer.
//!
//! One after another, each of them reads the whole file again, so a thousand of them would take a
//! thousand times as long as one. Those that have nothing to do with each other are made in one step,
//! with the same result. Whatever cannot be, including what is wrong, is left to the slow way.

use std::collections::{HashMap, HashSet};

use crate::document::{Document, Tracker};
use crate::edit::{Change, Edited};
use crate::model::Action;

/// Fewer are fast enough one by one.
const FEW: usize = 8;

fn is_apart(action: &Action) -> Option<&str> {
    match action {
        Action::Set { id, .. }
        | Action::Unset { id, .. }
        | Action::Class { id, .. }
        | Action::Remove { id, .. } => Some(id),
        _ => None,
    }
}

/// How many of the first actions are about one layer each. They can be made in any order as long as
/// those of one layer keep theirs.
pub fn run_of(actions: &[&Action]) -> usize {
    let is_other = |action: &&Action| is_apart(action).is_none();
    actions.iter().position(is_other).unwrap_or(actions.len())
}

/// The actions in rounds, each with at most one for a layer. None if that is not worth it.
fn rounds<'c>(actions: &[&'c Action]) -> Option<Vec<Vec<&'c Action>>> {
    let mut rounds: Vec<Vec<&Action>> = Vec::new();
    let mut made: HashMap<&str, usize> = HashMap::new();
    for action in actions {
        let round = made.entry(is_apart(action)?).or_default();
        if rounds.len() == *round {
            rounds.push(Vec::new());
        }
        rounds[*round].push(action);
        *round += 1;
    }
    (rounds.len() * FEW <= actions.len()).then_some(rounds)
}

/// What came of actions that were made together.
pub struct Together<'a> {
    pub tracker: Tracker,
    /// The new version, if that is another one.
    pub document: Option<Document<'a>>,
    /// How many bytes the actions wrote or removed.
    pub bytes: usize,
}

/// Makes the actions of a run. None if they have to be made one by one.
pub fn make<'a>(
    document: &Document<'a>,
    tracker: &Tracker,
    actions: &[&Action],
) -> Option<Together<'a>> {
    let mut done = Together {
        tracker: tracker.clone(),
        document: None,
        bytes: 0,
    };
    for round in rounds(actions)? {
        let now = done.document.as_ref().unwrap_or(document);
        let own: Result<Vec<_>, _> = (round.iter())
            .map(|action| done.tracker.translate(action))
            .collect();
        let (edited, after) = now.together(&own.ok()?)?;
        done.bytes += edited.bytes();
        let step = now.remap(&edited, after.as_ref().unwrap_or(now));
        done.tracker.follow(step);
        done.document = after.or(done.document);
    }
    Some(done)
}

impl<'a> Document<'a> {
    /// Makes changes of different layers in one step. None if one of them is refused, or if they
    /// meet.
    fn together(&self, actions: &[Action]) -> Option<(Edited, Option<Document<'a>>)> {
        let mut changes: Vec<Change> = Vec::new();
        let mut touched = Vec::new();
        for action in actions {
            let (own, around) = self.edit(action).ok()?.into_changes()?;
            changes.extend(own);
            touched.extend(around);
        }
        changes.retain(|c| c.range.of(self.source()) != c.text);
        changes.sort_by_key(|c| (c.range.start, c.range.end));
        let meet = |pair: &[Change]| {
            let [one, next] = pair else { return false };
            // Two of them at one place, or one that removes what the other one changes.
            next.range.start < one.range.end || next.range.start == one.range.start
        };
        if changes.windows(2).any(meet) {
            return None;
        }
        let mut seen = HashSet::new();
        touched.retain(|at| seen.insert(*at));
        let edited = Edited::new(self.source(), changes).touching(touched);
        if edited.source == self.source() {
            return Some((edited, None));
        }
        let (edited, after) = self.arranged(edited);
        (after.check_syntax().is_ok()).then_some((edited, Some(after)))
    }
}
