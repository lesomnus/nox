//! Which bytes of a file a scope covers.

use super::model::{Scope, SymbolKind, Target};
use super::outline::entries;
use super::syntax::{Item, Syntax, encloses};
use crate::parse::Range;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Access {
    Full,
    /// Ordered and disjoint. Empty means none.
    Parts(Vec<Range>),
}

impl Access {
    pub fn covers(&self, range: Range) -> bool {
        match self {
            Self::Full => true,
            Self::Parts(parts) => parts.iter().any(|part| encloses(*part, range)),
        }
    }
}

/// `const a = 1, b = 2` is one statement, so the scope has to name all of its variables.
fn named(item: &Item, wanted: impl Fn(&str) -> bool) -> bool {
    if item.declarators > 1 {
        item.names.iter().all(|n| wanted(n))
    } else {
        wanted(&item.label) || item.names.iter().any(|n| wanted(n))
    }
}

/// What the scope allows in a top-level item. Imports have rules of their own.
pub fn access(syntax: &Syntax, index: usize, scope: &Scope) -> Access {
    let none = Access::Parts(Vec::new());
    let Some(item) = syntax.items.get(index) else {
        return none;
    };
    if item.kind == SymbolKind::Import {
        return none;
    }
    let targets = &scope.targets;
    let full = |name: &str| {
        targets.iter().any(|target| match target {
            Target::Component(target) => target == name,
            Target::Function(target) => target == name && item.function.is_some(),
            Target::File | Target::Jsx(_) => false,
        })
    };
    if targets.contains(&Target::File) || named(item, full) {
        return Access::Full;
    }
    let mut parts = Vec::new();
    for entry in entries(syntax).iter().filter(|e| e.owner == index) {
        let part = match entry.item(syntax) {
            Some(part) if entry.inner.is_some() && part.function.is_some() => part,
            _ => continue,
        };
        let handler = |name: &str| {
            targets.iter().any(|target| {
                matches!(target, Target::Function(target) if target
                    .split_once('.')
                    .is_some_and(|(owner, inner)| owner == item.label && inner == name))
            })
        };
        if named(part, handler) {
            parts.push(part.range);
        }
    }
    let jsx = |name: &str| {
        targets
            .iter()
            .any(|target| matches!(target, Target::Jsx(target) if target == name))
    };
    if named(item, jsx) {
        let inside = syntax.jsx.iter().filter(|j| encloses(item.range, **j));
        parts.extend(inside.copied());
    }
    // A handler comes before the JSX inside of it.
    parts.sort_by_key(|part| (part.start, usize::MAX - part.end));
    let mut disjoint: Vec<Range> = Vec::new();
    for part in parts {
        if disjoint.last().is_none_or(|last| last.end <= part.start) {
            disjoint.push(part);
        }
    }
    Access::Parts(disjoint)
}

pub fn imports_allowed(scope: &Scope, module: &str) -> bool {
    scope
        .imports
        .iter()
        .any(|allowed| allowed == "*" || (!module.is_empty() && allowed == module))
}
