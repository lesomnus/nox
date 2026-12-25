use crate::parse::{Parsed, Range};

#[derive(Debug)]
pub struct Declaration {
    pub name: String,
    pub range: Range,
    /// The enclosing block.
    pub scope: Range,
}

#[derive(Debug)]
pub struct Reference {
    pub name: String,
    pub at: usize,
    pub repeated: bool,
}

/// Local declarations by name and enclosing block, and which of them are rendered more than once.
pub struct Scopes<'a> {
    declarations: &'a [Declaration],
    regions: &'a [Range],
    shared: Vec<bool>,
}

impl<'a> Scopes<'a> {
    pub fn new(parsed: &'a Parsed) -> Self {
        let declarations = &parsed.declarations;
        let mut uses: Vec<Vec<&Reference>> = declarations.iter().map(|_| Vec::new()).collect();
        for reference in &parsed.references {
            if let Some(target) = find(declarations, &reference.name, reference.at) {
                uses[target].push(reference);
            }
        }
        let shared = declarations
            .iter()
            .zip(&uses)
            .map(|(target, refs)| {
                refs.len() > 1
                    || refs
                        .iter()
                        .any(|r| r.repeated || target.range.contains(r.at))
            })
            .collect();
        let mut scopes = Self {
            declarations,
            regions: &parsed.regions,
            shared,
        };
        // Whatever a shared component renders is shared as well.
        while let Some(target) = (0..uses.len())
            .find(|&i| !scopes.shared[i] && uses[i].iter().any(|r| scopes.is_shared(r.at)))
        {
            scopes.shared[target] = true;
        }
        scopes
    }

    pub fn is_declared(&self, name: &str, at: usize) -> bool {
        find(self.declarations, name, at).is_some()
    }

    /// Whether both places see the same local names.
    pub fn is_same_scope(&self, a: usize, b: usize) -> bool {
        let closest = |at| {
            self.regions
                .iter()
                .filter(|r| r.contains(at))
                .min_by_key(|r| r.len())
        };
        closest(a) == closest(b)
    }

    pub fn is_shared(&self, at: usize) -> bool {
        self.declarations
            .iter()
            .zip(&self.shared)
            .any(|(d, shared)| *shared && d.range.contains(at))
    }
}

fn find(declarations: &[Declaration], name: &str, at: usize) -> Option<usize> {
    declarations
        .iter()
        .enumerate()
        .filter(|(_, d)| d.name == name && d.scope.contains(at))
        .min_by_key(|(_, d)| d.scope.len())
        .map(|(index, _)| index)
}
