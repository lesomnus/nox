//! A new component made of elements of a screen. `extract.ts` has the same rules.

use oxc::allocator::Allocator;
use oxc::ast::ast::*;
use oxc::ast_visit::Visit;
use oxc::parser::Parser;
use oxc::span::{GetSpan, SourceType};
use std::collections::HashSet;

use crate::edit::{Change, apply, newline};
use crate::error::EditError;
use crate::imports::{self, Used, joined, spread};
use crate::locals::PropType;
use crate::parse::{Range, read_import};
use crate::style::Style;

/// What a new component is called and where it goes.
pub struct Extraction<'e> {
    pub name: &'e str,
    /// The last of the siblings.
    pub to: &'e str,
    /// The file that has the component already.
    pub module: Option<&'e str>,
    /// For the code of a file of its own.
    pub exported: bool,
}

/// Refuses a name that no new component can have.
pub fn check_name(name: &str, module: Option<&str>) -> Result<(), EditError> {
    let is_fine = name.starts_with(|c: char| c.is_ascii_uppercase())
        && name.chars().all(|c| c.is_ascii_alphanumeric());
    let is_near = module.is_none_or(|module| {
        module.strip_prefix("./").is_some_and(|file| {
            let is_part = |c: char| c.is_ascii_alphanumeric() || "_$.-".contains(c);
            !file.is_empty() && file.chars().all(is_part)
        })
    });
    if is_fine && is_near {
        Ok(())
    } else {
        Err(EditError::InvalidName)
    }
}

/// The code around what a component returns.
pub struct Around {
    pub before: String,
    pub after: String,
    /// The indentation of what it returns.
    pub indent: String,
}

/// How the code of a component is written.
pub struct Writer<'w> {
    pub source: &'w str,
    pub style: &'w Style,
    pub semicolons: bool,
}

impl Writer<'_> {
    fn flat(&self, (name, kind): &(String, PropType)) -> String {
        match kind {
            PropType::Text(text) => format!("{name}: {text}"),
            PropType::Object(members) => {
                let members: Vec<_> = (members.iter())
                    .map(|(name, plain)| format!("{name}: {plain}"))
                    .collect();
                format!("{name}: {{{0}{1}{0}}}", self.style.pad, members.join("; "))
            }
        }
    }

    /// The code of a function up to its body, the way Prettier writes it.
    fn signature(&self, name: &str, props: &[(String, PropType)], exported: bool) -> String {
        let newline = newline(self.source);
        let unit = self.style.deeper("", self.source);
        let (pad, comma) = (self.style.pad, self.style.comma);
        let end = if self.semicolons { ";" } else { "" };
        let export = if exported { "export " } else { "" };
        let head = format!("{export}function {name}(");
        if props.is_empty() {
            return format!("{head}) {{");
        }
        let names: Vec<&str> = props.iter().map(|(name, _)| name.as_str()).collect();
        let types: Vec<String> = props.iter().map(|prop| self.flat(prop)).collect();
        let (all, flat) = (names.join(", "), types.join("; "));
        let short = format!("{head}{{{pad}{all}{pad}}}: {{{pad}{flat}{pad}}}) {{");
        if self.style.columns(&short) <= self.style.width {
            return short;
        }
        let line = |(prop, flat): (&(String, PropType), &String)| {
            let text = format!("{unit}{flat}{end}");
            match &prop.1 {
                PropType::Object(members) if self.style.columns(&text) > self.style.width => {
                    let members: String = (members.iter())
                        .map(|(name, plain)| format!("{unit}{unit}{name}: {plain}{end}{newline}"))
                        .collect();
                    format!(
                        "{unit}{}: {{{newline}{members}{unit}}}{end}{newline}",
                        prop.0
                    )
                }
                _ => text + newline,
            }
        };
        let types: String = props.iter().zip(&types).map(line).collect();
        let names: Vec<_> = names.iter().map(|name| format!("{unit}{name}")).collect();
        let names = names.join(&format!(",{newline}"));
        format!("{head}{{{newline}{names}{comma}{newline}}}: {{{newline}{types}}}) {{")
    }

    pub fn around(
        &self,
        name: &str,
        props: &[(String, PropType)],
        exported: bool,
        several: bool,
        lines: bool,
    ) -> Around {
        let newline = newline(self.source);
        let unit = self.style.deeper("", self.source);
        let end = if self.semicolons { ";" } else { "" };
        let head = format!(
            "{}{newline}{unit}return ",
            self.signature(name, props, exported)
        );
        let inner = format!("{unit}{unit}");
        if several {
            let deeper = format!("{inner}{unit}");
            return Around {
                before: format!("{head}({newline}{inner}<>{newline}{deeper}"),
                after: format!("{newline}{inner}</>{newline}{unit}){end}{newline}}}"),
                indent: deeper,
            };
        }
        if lines {
            return Around {
                before: format!("{head}({newline}{inner}"),
                after: format!("{newline}{unit}){end}{newline}}}"),
                indent: inner,
            };
        }
        Around {
            before: head,
            after: format!("{end}{newline}}}"),
            indent: unit.into(),
        }
    }
}

fn read<T>(source: &str, look: impl FnOnce(&Program) -> T) -> T {
    let allocator = Allocator::default();
    look(
        &Parser::new(&allocator, source, SourceType::tsx())
            .parse()
            .program,
    )
}

fn local<'e>(specifier: &'e ImportDeclarationSpecifier) -> &'e str {
    let local = match specifier {
        ImportDeclarationSpecifier::ImportSpecifier(it) => &it.local,
        ImportDeclarationSpecifier::ImportDefaultSpecifier(it) => &it.local,
        ImportDeclarationSpecifier::ImportNamespaceSpecifier(it) => &it.local,
    };
    local.name.as_str()
}

fn declarations<'e, 'a>(
    program: &'e Program<'a>,
) -> impl Iterator<Item = &'e ImportDeclaration<'a>> {
    program.body.iter().filter_map(|statement| match statement {
        Statement::ImportDeclaration(it) => Some(&**it),
        _ => None,
    })
}

/// The imported names that nothing uses, whatever they are.
pub fn idle(source: &str) -> Vec<String> {
    read(source, |program| {
        let mut used = Used::default();
        used.visit_program(program);
        declarations(program)
            .flat_map(|it| it.specifiers.iter().flatten())
            .map(|specifier| local(specifier).to_owned())
            .filter(|name| !used.0.contains(name))
            .collect()
    })
}

/// The source without the import of a name.
pub fn without(source: &str, name: &str, style: &Style) -> String {
    let change = read(source, |program| {
        declarations(program).find_map(|it| {
            let all = it.specifiers.as_ref()?;
            let found = all.iter().find(|s| local(s) == name)?;
            if let ImportDeclarationSpecifier::ImportSpecifier(found) = found {
                let import = read_import(it)?;
                let own = Range::from(found.span);
                let index = import.names.iter().position(|n| n.range == own)?;
                return imports::remove(source, &import, index, style);
            }
            let [first, .., last] = all.as_slice() else {
                return Some(imports::cut(source, it.span.into()));
            };
            let range = if matches!(found, ImportDeclarationSpecifier::ImportDefaultSpecifier(_)) {
                let start = first.span().end as usize;
                // The braces or the star after the comma.
                let rest = source[start..].find(',')? + start + 1;
                let blank = source[rest..].len()
                    - (source[rest..].trim_start_matches(crate::print::is_space)).len();
                Range {
                    start: first.span().start as usize,
                    end: rest + blank,
                }
            } else {
                Range {
                    start: first.span().end as usize,
                    end: last.span().end as usize,
                }
            };
            Some(Change {
                range,
                text: String::new(),
            })
        })
    });
    change.map_or_else(|| source.into(), |change| apply(source, &[change]))
}

/// An import with only the names that something needs, or nothing without one of them.
fn carry(
    source: &str,
    it: &ImportDeclaration,
    needs: &impl Fn(&str) -> bool,
    style: &Style,
) -> Option<String> {
    let (mut parts, mut names) = (Vec::new(), Vec::new());
    for specifier in it.specifiers.iter().flatten().filter(|s| needs(local(s))) {
        match specifier {
            ImportDeclarationSpecifier::ImportSpecifier(it) => {
                names.push(Range::from(it.span).of(source));
            }
            ImportDeclarationSpecifier::ImportNamespaceSpecifier(_) => {
                parts.push(format!("* as {}", local(specifier)));
            }
            ImportDeclarationSpecifier::ImportDefaultSpecifier(_) => {
                parts.push(local(specifier).to_owned());
            }
        }
    }
    if parts.is_empty() && names.is_empty() {
        return None;
    }
    let kind = if it.import_kind.is_type() {
        "type "
    } else {
        ""
    };
    let module = Range::from(it.source.span).of(source);
    let with = it.with_clause.as_ref().map_or(String::new(), |with| {
        let range = Range {
            start: it.source.span.end as usize,
            end: with.span.end as usize,
        };
        range.of(source).to_owned()
    });
    let end = if Range::from(it.span).of(source).ends_with(';') {
        ";"
    } else {
        ""
    };
    let line = |list: Option<String>| {
        let parts: Vec<_> = parts.iter().cloned().chain(list).collect();
        format!("import {kind}{} from {module}{with}{end}", parts.join(", "))
    };
    if names.is_empty() {
        return Some(line(None));
    }
    let short = line(Some(joined(&names, style)));
    Some(if style.columns(&short) > style.width && names.len() > 1 {
        line(Some(spread(source, &names, style)))
    } else {
        short
    })
}

/// The top of a new file with the imports of another one that it needs.
pub fn carried(source: &str, imports: &HashSet<String>, style: &Style) -> String {
    let idle = idle(source);
    // The classic transform of JSX needs a name that nothing else seems to use.
    let needs = |name: &str| {
        imports.contains(name) || (name == "React" && idle.iter().any(|own| own == name))
    };
    let newline = newline(source);
    read(source, |program| {
        let mut text = String::new();
        for directive in &program.directives {
            text += Range::from(directive.span).of(source);
            text += newline;
            text += newline;
        }
        let mut lines = declarations(program)
            .filter_map(|it| carry(source, it, &needs, style))
            .peekable();
        let is_any = lines.peek().is_some();
        for line in lines {
            text += &line;
            text += newline;
        }
        if is_any {
            text += newline;
        }
        text
    })
}

/// The code of an exported function at the top of a file.
pub fn function_named(source: &str, name: &str) -> Option<String> {
    read(source, |program| {
        program.body.iter().find_map(|statement| match statement {
            Statement::ExportDeclaration(it) => match &it.declaration {
                Declaration::FunctionDeclaration(function)
                    if function.id.as_ref().is_some_and(|id| id.name == name) =>
                {
                    Some(Range::from(it.span).of(source).to_owned())
                }
                _ => None,
            },
            _ => None,
        })
    })
}

/// Where the statement around a position ends.
pub fn end_of_statement(source: &str, at: usize) -> usize {
    read(source, |program| {
        let mut ends = program.body.iter().map(|s| s.span().end as usize);
        ends.find(|end| at < *end).unwrap_or(source.len())
    })
}
