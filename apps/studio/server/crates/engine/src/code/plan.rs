//! Turns a code command into the one change it makes.

use oxc::syntax::identifier::is_identifier_name;
use oxc::syntax::keyword::is_reserved_keyword;

use super::error::CodeError;
use super::model::{ImportRef, SymbolKind};
use super::outline::{component, find};
use super::snippet::{self, Nature, Snippet, nature};
use super::syntax::{Element, Function, Import, Item, Syntax, encloses, read};
use super::verify::is_top;
use crate::edit::{Change, Placement, is_block};
use crate::imports;
use crate::parse::{self, Range};
use crate::print::{is_blank, is_space};
use crate::style::Style;

type Plan = Result<Option<Change>, CodeError>;

pub struct File<'a> {
    pub source: &'a str,
    pub syntax: &'a Syntax,
    /// How long a line of new code can be.
    pub style: Style,
}

/// The white space at the start of the line that `at` is on.
fn indent(source: &str, at: usize) -> &str {
    let line = rest_of(source, line_start(source, at));
    let end = line
        .find(|c: char| !matches!(c, ' ' | '\t'))
        .unwrap_or(line.len());
    line.get(..end).unwrap_or_default()
}

fn line_start(source: &str, at: usize) -> usize {
    let before = source.get(..at).unwrap_or_default();
    let start = before.rfind('\n').map_or(0, |i| i + 1);
    if start == 0 && source.starts_with('\u{feff}') {
        3
    } else {
        start
    }
}

fn rest_of(source: &str, at: usize) -> &str {
    source.get(at..).unwrap_or_default()
}

fn starts_line(source: &str, at: usize) -> bool {
    let start = line_start(source, at);
    is_blank(source.get(start..at).unwrap_or_default())
}

pub fn valid_name(name: &str) -> Result<(), CodeError> {
    if is_identifier_name(name) && !is_reserved_keyword(name) {
        Ok(())
    } else {
        Err(CodeError::InvalidName(name.into()))
    }
}

fn valid_attribute(name: &str) -> bool {
    let part = |part: &str| {
        part.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_' || c == '$')
            && part
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '$' | '-'))
    };
    match name.split_once(':') {
        Some((space, name)) => part(space) && part(name),
        None => part(name),
    }
}

const FUNCTION: &str = "one function declaration or one const that holds a function";
const CONST: &str = "one const declaration";
const SAME: &str = "one declaration with the same name and nature";

impl<'a> File<'a> {
    fn newline(&self) -> &'static str {
        if self.source.contains("\r\n") {
            "\r\n"
        } else {
            "\n"
        }
    }

    /// One more level of indentation.
    fn step(&self) -> &'static str {
        let tabs = self.source.lines().any(|line| line.starts_with('\t'));
        if tabs { "\t" } else { "  " }
    }

    fn text(&self, range: Range) -> &'a str {
        range.of(self.source)
    }

    /// Whether statements like these end with a semicolon here.
    fn semicolon<'i>(&self, items: impl IntoIterator<Item = &'i Item>) -> &'static str {
        let mut statements = items
            .into_iter()
            .filter(|i| {
                matches!(
                    nature(i),
                    Nature::Value | Nature::Import | Nature::Statement
                )
            })
            .peekable();
        let written = statements.peek().is_none()
            || statements.any(|item| self.text(item.range).ends_with(';'));
        if written { ";" } else { "" }
    }

    fn replace(&self, range: Range, snippet: &Snippet) -> Plan {
        let indent = indent(self.source, range.start);
        Ok(self.change(range, snippet.indented(indent, self.newline())))
    }

    fn change(&self, range: Range, text: String) -> Option<Change> {
        (self.text(range) != text).then_some(Change { range, text })
    }

    pub fn replace_declaration(&self, symbol: &str, code: &str) -> Plan {
        let entry = find(self.syntax, symbol)?;
        let item = entry.item(self.syntax).ok_or(CodeError::UnsupportedTarget(
            "Edit the JSX by its nodes or its range.",
        ))?;
        if matches!(nature(item), Nature::Import | Nature::Export) {
            return Err(CodeError::UnsupportedTarget(
                "Use the import commands. Exports cannot be edited.",
            ));
        }
        let (snippet, replacement) = snippet::statement(code, SAME)?;
        if !snippet::matches(item, &replacement) {
            return Err(CodeError::InvalidSnippet(SAME));
        }
        self.replace(item.declaration, &snippet)
    }

    pub fn replace_body(&self, symbol: &str, code: &str) -> Plan {
        let entry = find(self.syntax, symbol)?;
        let function = entry
            .item(self.syntax)
            .and_then(|item| item.function.as_ref())
            .ok_or(CodeError::UnsupportedTarget("This is not a function."))?;
        self.replace(function.body, &snippet::body(code, function)?)
    }

    pub fn add_function(&self, name: Option<&str>, code: &str, after: Option<&str>) -> Plan {
        let (snippet, item) = snippet::statement(code, FUNCTION)?;
        if nature(&item) != Nature::Function || item.function.is_none() {
            return Err(CodeError::InvalidSnippet(FUNCTION));
        }
        self.add(name, &snippet, &item, after)
    }

    pub fn add_const(&self, name: Option<&str>, code: &str, after: Option<&str>) -> Plan {
        let (snippet, item) = snippet::statement(code, CONST)?;
        if !item.constant || item.declarators != 1 || nature(&item) != Nature::Value {
            return Err(CodeError::InvalidSnippet(CONST));
        }
        self.add(name, &snippet, &item, after)
    }

    fn add(&self, name: Option<&str>, snippet: &Snippet, new: &Item, after: Option<&str>) -> Plan {
        let Some(name) = name else {
            return self.add_on_top(snippet, new, after);
        };
        let (owner, function) = component(self.syntax, name)?;
        self.check_new(owner, &new.names)?;
        let items = &function.items;
        // Hooks must run before any return. Everything else can wait until the last one.
        let early = first_return(function);
        let end = match items.last() {
            Some(last) if function.returns.contains(&last.range) => items.len() - 1,
            _ => items.len(),
        };
        let limit = if new.hook { early } else { end };
        let anchor = match after {
            Some(after) => {
                let entry = find(self.syntax, &format!("{}.{after}", owner.label))?;
                let index = entry
                    .inner
                    .ok_or_else(|| CodeError::UnknownSymbol(after.into()))?;
                Some(index)
            }
            None => limit.checked_sub(1),
        };
        self.place(function, anchor, snippet, new, limit)
    }

    /// Adds a declaration to the file itself: after `after`, or else after the imports.
    fn add_on_top(&self, snippet: &Snippet, new: &Item, after: Option<&str>) -> Plan {
        if new.hook {
            return Err(CodeError::UnsupportedTarget(
                "A hook only works in a component. Name it as `component`.",
            ));
        }
        if let Some(name) = new.names.iter().find(|name| is_top(self.syntax, name)) {
            return Err(CodeError::NameConflict(name.clone()));
        }
        let newline = self.newline();
        let text = snippet.indented("", newline);
        let previous = match after {
            Some(after) => {
                let entry = find(self.syntax, after)?;
                if !entry.is_top() {
                    return Err(CodeError::UnsupportedTarget(
                        "`after` has to be at the top level of the file, like the new one.",
                    ));
                }
                Some(entry.range)
            }
            None => {
                let mut imports = self.syntax.items.iter().filter(|i| i.import.is_some());
                let last = imports.next_back().map(|item| item.range);
                last.or(self.syntax.directives.last().copied())
            }
        };
        let Some(previous) = previous else {
            let start = self.syntax.items.first().map(|item| item.range.start);
            let at = start.unwrap_or(self.source.len());
            return Ok(Some(Change::insert(
                at,
                format!("{text}{newline}{newline}"),
            )));
        };
        let end = self.line_end(previous.end);
        let rest = rest_of(self.source, end);
        let blank = format!("{newline}{newline}");
        let gap = if rest.starts_with(&blank) || rest.trim().is_empty() {
            ""
        } else if rest.starts_with(newline) {
            newline
        } else {
            &blank
        };
        Ok(Some(Change::insert(end, format!("{blank}{text}{gap}"))))
    }

    pub fn add_state(
        &self,
        name: &str,
        state: &str,
        setter: Option<&str>,
        value_type: Option<&str>,
        init: Option<&str>,
    ) -> Plan {
        valid_name(state)?;
        let setter = match setter {
            Some(setter) => setter.to_string(),
            None => {
                let mut rest = state.chars();
                let first = rest.next().map(char::to_uppercase);
                format!(
                    "set{}{}",
                    first.into_iter().flatten().collect::<String>(),
                    rest.as_str()
                )
            }
        };
        valid_name(&setter)?;
        let value_type = value_type.map(snippet::type_annotation).transpose()?;
        let init = init.map(snippet::expression).transpose()?;
        let (owner, function) = component(self.syntax, name)?;
        self.check_new(owner, &[state.to_string(), setter.clone()])?;

        let hook = self.use_state()?;
        let value_type = value_type.map(|t| format!("<{t}>")).unwrap_or_default();
        let init = init.map(|i| i.text).unwrap_or_default();
        let semicolon = self.semicolon(&function.items);
        let start = function
            .items
            .first()
            .map_or(function.body.start, |i| i.range.start);
        let indent = indent(self.source, start);
        let names = format!("{state}, {setter}");
        let code = self.state_code(
            &names,
            &format!("{hook}{value_type}"),
            init,
            semicolon,
            indent,
        );
        let (snippet, new) = snippet::statement(&code, CONST)?;

        // After the other states, and after everything the initial value needs.
        let used = snippet::references(init);
        let limit = first_return(function);
        let anchor = function
            .items
            .iter()
            .enumerate()
            .filter(|(index, item)| {
                (item.kind == SymbolKind::State && *index < limit)
                    || item.names.iter().any(|n| used.contains(n))
            })
            .map(|(index, _)| index)
            .next_back();
        self.place(function, anchor, &snippet, &new, limit)
    }

    /// The names go on lines of their own if they are too long, and so does the value.
    fn state_code(&self, names: &str, hook: &str, init: &str, end: &str, indent: &str) -> String {
        let style = &self.style;
        let fits =
            |line: &str| style.columns(indent).saturating_add(style.columns(line)) <= style.width;
        let flat = format!("const [{names}] = {hook}({init}){end}");
        if fits(&flat) || init.contains('\n') {
            return flat;
        }
        let unit = style.deeper(indent, self.source);
        let newline = format!("{}{indent}", self.newline());
        let below = |parts: &[&str], comma: &str| {
            let lines = parts.join(&format!(",{newline}{unit}"));
            format!("{newline}{unit}{lines}{comma}{newline}")
        };
        let mut start = format!("const [{names}] = {hook}(");
        if !fits(&start) {
            let names: Vec<&str> = names.split(", ").collect();
            start = format!("const [{}] = {hook}(", below(&names, style.comma));
            let line = format!("] = {hook}({init}){end}");
            if fits(&line) {
                return format!("{start}{init}){end}");
            }
        }
        if init.is_empty() {
            return format!("{start}){end}");
        }
        format!("{start}{}){end}", below(&[init], style.last))
    }

    /// How this file calls `useState`.
    pub fn use_state(&self) -> Result<String, CodeError> {
        let imports = self.syntax.items.iter().filter_map(|i| i.import.as_ref());
        let imports: Vec<&Import> = imports
            .filter(|i| i.module == "react" && !i.type_only)
            .collect();
        let named = imports
            .iter()
            .flat_map(|i| &i.names)
            .find(|n| n.imported == "useState" && !n.is_type);
        if let Some(named) = named {
            return Ok(named.local.clone());
        }
        imports
            .iter()
            .find_map(|i| i.default.as_ref().or(i.namespace.as_ref()))
            .map(|(_, local)| format!("{local}.useState"))
            .ok_or_else(|| CodeError::MissingImport("useState from react".into()))
    }

    /// A new name must not take over what the component already uses from the file.
    fn check_new(&self, owner: &Item, names: &[String]) -> Result<(), CodeError> {
        for name in names {
            let used = self
                .syntax
                .references
                .iter()
                .any(|(used, at)| used == name && owner.range.contains(*at));
            if used && is_top(self.syntax, name) {
                return Err(CodeError::NameConflict(name.clone()));
            }
        }
        Ok(())
    }

    fn place(
        &self,
        function: &Function,
        anchor: Option<usize>,
        snippet: &Snippet,
        new: &Item,
        limit: usize,
    ) -> Plan {
        if new.hook && anchor.is_some_and(|index| index >= limit) {
            return Err(CodeError::UnsupportedTarget(
                "A hook has to come before the first return of the component.",
            ));
        }
        let previous = anchor
            .and_then(|index| function.items.get(index))
            .map(|item| item.range)
            .or(function.directives.last().copied());
        let first = function
            .directives
            .first()
            .copied()
            .or(function.items.first().map(|item| item.range));
        let base = match first {
            Some(first) if starts_line(self.source, first.start) => {
                indent(self.source, first.start).to_string()
            }
            _ => format!(
                "{}{}",
                indent(self.source, function.body.start),
                self.step()
            ),
        };
        let open = Range {
            start: function.body.start,
            end: function.body.start + 1,
        };
        Ok(Some(self.after(
            previous.unwrap_or(open),
            &base,
            snippet,
            new,
        )))
    }

    /// Adds a statement on the line after `previous`, or on the same line if more code follows there.
    fn after(&self, previous: Range, base: &str, snippet: &Snippet, new: &Item) -> Change {
        let newline = self.newline();
        let end = self.line_end(previous.end);
        let rest = rest_of(self.source, end);
        if rest.is_empty() || rest.starts_with(['\n', '\r']) {
            let text = snippet.indented(base, newline);
            return Change::insert(end, format!("{newline}{base}{text}"));
        }
        let ends = |text: &str| text.ends_with([';', '{', '}']);
        let before = if ends(self.text(previous)) { " " } else { "; " };
        let text = snippet.indented(indent(self.source, previous.start), newline);
        // A function declaration ends itself. Everything else needs a semicolon before more code.
        let declared = nature(new) == Nature::Function && !new.constant;
        let after = if declared || text.ends_with(';') {
            ""
        } else {
            ";"
        };
        let gap = if rest_of(self.source, previous.end).starts_with(char::is_whitespace) {
            ""
        } else {
            " "
        };
        Change::insert(previous.end, format!("{before}{text}{after}{gap}"))
    }

    /// Skips spaces and comments after `at` that are on the same line.
    fn line_end(&self, at: usize) -> usize {
        let mut end = at;
        loop {
            let rest = rest_of(self.source, end);
            let gap = rest.len() - rest.trim_start_matches([' ', '\t']).len();
            let comment = self.syntax.comments.iter().find(|c| c.start == end + gap);
            match comment {
                Some(comment) if !self.text(*comment).contains('\n') => end = comment.end,
                _ if matches!(rest.as_bytes().get(gap), None | Some(b'\n' | b'\r')) => {
                    return end + gap;
                }
                _ => return at,
            }
        }
    }

    pub fn remove_declaration(&self, symbol: &str) -> Plan {
        let entry = find(self.syntax, symbol)?;
        let item = entry
            .item(self.syntax)
            .filter(|_| entry.inner.is_some())
            .ok_or(CodeError::UnsupportedTarget(
                "Only declarations inside a component can be removed.",
            ))?;
        let owner = self.syntax.items.get(entry.owner);
        let owner = owner.ok_or_else(|| CodeError::UnknownSymbol(symbol.into()))?;
        let used = self.syntax.references.iter().find(|(name, at)| {
            item.names.contains(name) && owner.range.contains(*at) && !item.range.contains(*at)
        });
        if let Some((name, _)) = used {
            return Err(CodeError::StillReferenced(name.clone()));
        }
        Ok(Some(self.removal(item.range)))
    }

    /// Removes the whole line if nothing else is on it.
    fn removal(&self, range: Range) -> Change {
        let rest = rest_of(self.source, range.end);
        let blank = rest.len() - rest.trim_start_matches([' ', '\t']).len();
        let after = rest.get(blank..).unwrap_or_default();
        let newline = ["\r\n", "\n"].iter().find(|n| after.starts_with(**n));
        let own_line = starts_line(self.source, range.start);
        let range = match newline {
            _ if own_line && (newline.is_some() || after.is_empty()) => Range {
                start: line_start(self.source, range.start),
                end: range.end + blank + newline.map_or(0, |n| n.len()),
            },
            _ if own_line => Range {
                start: range.start,
                end: range.end + blank,
            },
            _ => {
                let before = self.source.get(..range.start).unwrap_or_default();
                Range {
                    start: before.trim_end_matches([' ', '\t']).len(),
                    end: range.end,
                }
            }
        };
        Change {
            range,
            text: String::new(),
        }
    }

    pub fn add_import(
        &self,
        module: &str,
        name: &str,
        alias: Option<&str>,
        type_only: bool,
    ) -> Plan {
        let quoted = |c: char| matches!(c, '"' | '\'' | '\\' | '\u{2028}' | '\u{2029}');
        if module.is_empty() || module.contains(|c: char| c.is_control() || quoted(c)) {
            return Err(CodeError::InvalidName(module.into()));
        }
        let special = matches!(name, "default" | "*");
        if !special && !is_identifier_name(name) {
            return Err(CodeError::InvalidName(name.into()));
        }
        let local = match alias {
            Some(alias) => alias,
            None if special => {
                return Err(CodeError::UnsupportedTarget(
                    "Give the default export or namespace a name with `alias`.",
                ));
            }
            None => name,
        };
        valid_name(local)?;

        let imports = || {
            let items = self.syntax.items.iter();
            items.filter_map(|item| Some((item, item.import.as_ref()?)))
        };
        let wanted = ImportRef {
            module: module.into(),
            name: name.into(),
            local: Some(local.into()),
            type_only,
        };
        let existing = imports().flat_map(|(_, import)| import.refs()).find(|r| {
            (&r.module, &r.name, &r.local) == (&wanted.module, &wanted.name, &wanted.local)
        });
        let mut upgrade = None;
        if let Some(existing) = existing {
            // A value import serves types as well.
            if type_only || !existing.type_only {
                return Ok(None);
            }
            upgrade = imports()
                .filter(|(_, import)| import.module == module && !import.type_only)
                .flat_map(|(_, import)| &import.names)
                .find(|n| n.is_type && n.local == local);
            if upgrade.is_none() {
                return Err(CodeError::NameConflict(local.into()));
            }
        } else if is_top(self.syntax, local) {
            return Err(CodeError::NameConflict(local.into()));
        }
        let specifier = if local == name {
            name.to_string()
        } else {
            format!("{name} as {local}")
        };
        if let Some(name) = upgrade {
            return Ok(self.change(name.range, specifier));
        }

        let candidates =
            || imports().filter(|(_, i)| i.module == module && i.plain && i.namespace.is_none());
        let merged = match name {
            "*" => None,
            "default" => candidates()
                .find(|(_, i)| {
                    i.default.is_none() && !i.type_only && !type_only && !i.names.is_empty()
                })
                .and_then(|(item, _)| self.find('{', item.range.start, item.range.end))
                .map(|brace| Change::insert(brace, format!("{local}, "))),
            _ => {
                let same =
                    candidates().find(|(_, i)| i.type_only == type_only && !i.names.is_empty());
                let mixed = || candidates().find(|(_, i)| !i.type_only && !i.names.is_empty());
                match same.or_else(|| type_only.then(mixed).flatten()) {
                    Some((_, import)) => {
                        let prefix = if type_only && !import.type_only {
                            "type "
                        } else {
                            ""
                        };
                        self.extend(import, &format!("{prefix}{specifier}"))
                    }
                    None => candidates()
                        .find(|(item, i)| {
                            !i.type_only
                                && !type_only
                                && i.default.as_ref().is_some_and(|(default, _)| {
                                    self.find('{', default.end, item.range.end).is_none()
                                })
                        })
                        .and_then(|(_, i)| i.default.as_ref())
                        .map(|(default, _)| {
                            Change::insert(default.end, format!(", {{ {specifier} }}"))
                        }),
                }
            }
        };
        if merged.is_some() {
            return Ok(merged);
        }

        let clause = match name {
            "default" => local.to_string(),
            "*" => format!("* as {local}"),
            _ => format!("{{ {specifier} }}"),
        };
        let keyword = if type_only { "import type" } else { "import" };
        let last = imports().next_back();
        let quote = last
            .and_then(|(_, import)| self.text(import.source).chars().next())
            .or_else(|| self.style.quoted("").chars().next())
            .unwrap_or('"');
        let semicolon = match last {
            Some((item, _)) => self.semicolon([item]),
            None => self.semicolon(&self.syntax.items),
        };
        let code = format!("{keyword} {clause} from {quote}{module}{quote}{semicolon}");
        if module == "react" {
            // Where the file shows where: at the top if React is there, and in the order of the
            // names of its packages. A single package shows no order, and React goes above it. In
            // any other order it goes to the end like everything else.
            let is_own =
                |module: &str| module.starts_with(['.', '/', '~', '#']) || module.starts_with("@/");
            let packages: Vec<_> = imports().filter(|(_, i)| !is_own(&i.module)).collect();
            let is_react = |module: &str| {
                let rest = module.strip_prefix("react");
                rest.is_some_and(|rest| rest.is_empty() || rest.starts_with(['-', '/']))
            };
            let is_top = imports().next().is_some_and(|(_, i)| is_react(&i.module));
            let is_sorted = packages.is_sorted_by_key(|(_, i)| &i.module);
            let next = if is_top || packages.is_empty() {
                imports().next()
            } else if packages.len() == 1 {
                packages.first().copied()
            } else if is_sorted {
                let next = packages.iter().find(|(_, i)| i.module.as_str() > module);
                if let (None, Some((above, _))) = (next, packages.last()) {
                    return Ok(Some(self.new_import(Some(above.range), code)));
                }
                next.copied()
            } else {
                None
            };
            // A comment for the next line stays with it.
            let is_bound = |at: usize| {
                let mut before = self.source[..at].lines().rev().map(str::trim);
                before.next().is_some_and(|line| {
                    line.starts_with("//") && line.contains('@') || line.contains("-next-line")
                })
            };
            if let Some((next, _)) = next.filter(|(next, _)| !is_bound(next.range.start)) {
                let newline = self.newline();
                return Ok(Some(Change::insert(
                    next.range.start,
                    format!("{code}{newline}"),
                )));
            }
        }
        Ok(Some(
            self.new_import(last.map(|(item, _)| item.range), code),
        ))
    }

    /// A change inside of an import, which gets the layout of the file if it had that before.
    pub fn laid_import(&self, change: Change) -> Change {
        let mut items = self.syntax.items.iter().filter(|i| i.import.is_some());
        let inside = |item: &&Item| {
            item.range.start < change.range.start && change.range.end <= item.range.end
        };
        let Some(range) = items.find(inside).map(|item| item.range) else {
            return change;
        };
        let old = self.text(range);
        let (head, tail) = (
            old.get(..change.range.start - range.start),
            old.get(change.range.end - range.start..),
        );
        let new = [head, Some(&change.text), tail].map(Option::unwrap_or_default);
        match (self.import_line(old), self.import_line(&new.concat())) {
            (Some(laid), Some(text)) if laid == old => {
                let mut change = super::difference(old, &text);
                change.range.start += range.start;
                change.range.end += range.start;
                change
            }
            _ => change,
        }
    }

    /// An import the way Prettier prints it, or nothing if it has more than names.
    fn import_line(&self, code: &str) -> Option<String> {
        let syntax = read(code)?;
        let [item] = syntax.items.as_slice() else {
            return None;
        };
        let import = item.import.as_ref()?;
        let end = code.get(import.source.end..)?;
        if !import.plain || !syntax.comments.is_empty() || !matches!(end, "" | ";") {
            return None;
        }
        let names: Vec<&str> = import.names.iter().map(|n| n.range.of(code)).collect();
        let default = import.default.as_ref().map(|(_, local)| local.clone());
        let namespace = (import.namespace.as_ref()).map(|(_, local)| format!("* as {local}"));
        let line = |list: String| {
            let list = (!names.is_empty()).then_some(list);
            let parts = [default.clone(), namespace.clone(), list];
            let parts: Vec<String> = parts.into_iter().flatten().collect();
            let keyword = if import.type_only {
                "import type"
            } else {
                "import"
            };
            let source = import.source.of(code);
            format!("{keyword} {} from {source}{end}", parts.join(", "))
        };
        let flat = line(imports::joined(&names, &self.style));
        let is_single = names.len() == 1 && default.is_none();
        if names.is_empty() || is_single || self.style.columns(&flat) <= self.style.width {
            return Some(flat);
        }
        Some(line(imports::spread(self.source, &names, &self.style)))
    }

    fn extend(&self, import: &Import, name: &str) -> Option<Change> {
        let copy = |n: &parse::ImportedName| parse::ImportedName {
            range: n.range,
            imported: n.imported.clone(),
            local: n.local.clone(),
            is_type: n.is_type,
        };
        let import = parse::Import {
            module: import.module.clone(),
            range: Range { start: 0, end: 0 },
            default: None,
            namespace: None,
            names: import.names.iter().map(copy).collect(),
        };
        imports::extend(self.source, &import, &[name], &self.style)
    }

    fn new_import(&self, last: Option<Range>, code: String) -> Change {
        let newline = self.newline();
        let above = last.or(self.syntax.directives.last().copied());
        if let Some(above) = above {
            let end = self.line_end(above.end);
            let rest = rest_of(self.source, end);
            if rest.is_empty() || rest.starts_with(['\n', '\r']) {
                return Change::insert(end, format!("{newline}{code}"));
            }
            return Change::insert(above.end, format!("{newline}{code}{newline}"));
        }
        // Comments at the top, such as a license, stay there. One that documents the first
        // statement stays with it.
        let first = self.syntax.items.first().map(|i| i.range.start);
        let at = first.map(|first| {
            let documented = self.syntax.comments.iter().rev().find(|c| c.end <= first);
            match documented {
                Some(comment)
                    if self.text(*comment).starts_with("/**")
                        && !self.text(*comment).contains("@jsx")
                        && self
                            .source
                            .get(comment.end..first)
                            .is_some_and(|gap| gap.matches('\n').count() == 1) =>
                {
                    comment.start
                }
                _ => first,
            }
        });
        match at {
            Some(at) => Change::insert(at, format!("{code}{newline}{newline}")),
            None => Change::insert(self.source.len().max(self.syntax.start), {
                let blank = is_blank(self.source) || self.source.ends_with('\n');
                format!("{}{code}{newline}", if blank { "" } else { newline })
            }),
        }
    }

    /// The first `token` in the range that is not in a comment.
    fn find(&self, token: char, start: usize, end: usize) -> Option<usize> {
        let text = self.source.get(start..end)?;
        text.char_indices()
            .filter(|(_, c)| *c == token)
            .map(|(at, _)| start + at)
            .find(|at| !self.syntax.comments.iter().any(|c| c.contains(*at)))
    }

    pub fn remove_import(&self, module: &str, name: &str, alias: Option<&str>) -> Plan {
        let mut found = Vec::new();
        for item in &self.syntax.items {
            let Some(import) = item.import.as_ref().filter(|i| i.module == module) else {
                continue;
            };
            let fits = |imported: &str, local: &str| {
                imported == name && alias.is_none_or(|alias| alias == local)
            };
            let default = import.default.iter().map(|(r, l)| (*r, "default", l));
            let namespace = import.namespace.iter().map(|(r, l)| (*r, "*", l));
            let names = import.names.iter();
            let names = names.map(|n| (n.range, n.imported.as_str(), &n.local));
            let all: Vec<_> = default.chain(namespace).chain(names).collect();
            for (range, _, local) in all.iter().filter(|(_, i, l)| fits(i, l)) {
                found.push((item, import, *range, (*local).clone(), all.len()));
            }
        }
        let symbol = || format!("{name} from {module}");
        let (item, import, range, local, count) = match found.pop() {
            Some(only) if found.is_empty() => only,
            Some(_) => return Err(CodeError::AmbiguousSymbol(symbol())),
            None => return Err(CodeError::UnknownSymbol(symbol())),
        };
        // Shadowing could make a use harmless, but refusing is safe.
        if self
            .syntax
            .references
            .iter()
            .any(|(used, _)| *used == local)
        {
            return Err(CodeError::StillReferenced(local));
        }
        if count == 1 {
            return Ok(Some(self.removal(item.range)));
        }
        let malformed = || CodeError::Edit(crate::error::EditError::Syntax);
        let range = if import.default.as_ref().is_some_and(|(r, _)| *r == range) {
            // `Default, { … }` or `Default, * as name`.
            let end = match &import.namespace {
                Some((namespace, _)) => namespace.start,
                None => self
                    .find('{', range.end, item.range.end)
                    .ok_or_else(malformed)?,
            };
            Range {
                start: range.start,
                end,
            }
        } else if import.namespace.is_some() || import.names.len() == 1 {
            let start = import.default.as_ref().map(|(r, _)| r.end);
            let end = match import.namespace {
                Some(_) => range.end,
                None => self
                    .find('}', range.end, item.range.end)
                    .map(|at| at + 1)
                    .ok_or_else(malformed)?,
            };
            Range {
                start: start.ok_or_else(malformed)?,
                end,
            }
        } else {
            let index = import.names.iter().position(|n| n.range == range);
            let index = index.ok_or_else(malformed)?;
            match (import.names.get(index + 1), index.checked_sub(1)) {
                (Some(next), _) => Range {
                    start: range.start,
                    end: next.range.start,
                },
                (None, Some(previous)) => Range {
                    start: import.names[previous].range.end,
                    end: range.end,
                },
                (None, None) => return Err(malformed()),
            }
        };
        Ok(Some(Change {
            range,
            text: String::new(),
        }))
    }

    pub fn element(&self, start: usize) -> Result<&'a Element, CodeError> {
        self.syntax
            .elements
            .iter()
            .find(|e| e.range.start == start)
            .ok_or(CodeError::Edit(crate::error::EditError::UnknownNode))
    }

    pub fn set_attribute(&self, node: usize, name: &str, code: &str) -> Plan {
        if !valid_attribute(name) {
            return Err(CodeError::InvalidName(name.into()));
        }
        let snippet = snippet::expression(code)?;
        let element = self.element(node)?;
        let mut existing = element
            .attributes
            .iter()
            .filter(|(key, ..)| key.as_deref() == Some(name));
        let current = existing.next();
        if existing.next().is_some() {
            return Err(CodeError::AmbiguousSymbol(name.into()));
        }
        let at = match (current, element.attributes.last()) {
            (Some((_, range, _)), _) | (None, Some((_, range, _))) => range.start,
            (None, None) => element.opening.start,
        };
        let value = snippet.indented(indent(self.source, at), self.newline());
        Ok(match current {
            Some((_, _, Some(range))) => self.change(*range, format!("{{{value}}}")),
            Some((_, range, None)) => self.change(*range, format!("{name}={{{value}}}")),
            None => {
                let last = element.attributes.last();
                match last {
                    // One attribute per line stays that way.
                    Some((_, last, _)) if starts_line(self.source, last.start) => {
                        let indent = indent(self.source, last.start);
                        let newline = self.newline();
                        let text = format!("{newline}{indent}{name}={{{value}}}");
                        Some(Change::insert(last.end, text))
                    }
                    last => {
                        let end = last.map_or(element.name_end, |(_, range, _)| range.end);
                        Some(Change::insert(end, format!(" {name}={{{value}}}")))
                    }
                }
            }
        })
    }

    pub fn remove_attribute(&self, node: usize, name: &str) -> Plan {
        let element = self.element(node)?;
        let mut start = element.name_end;
        for (key, range, _) in &element.attributes {
            if key.as_deref() == Some(name) {
                // White space goes with it, and a comment stays.
                let gap = Range {
                    start,
                    end: range.start,
                };
                let range = Range {
                    start: if is_blank(self.text(gap)) {
                        start
                    } else {
                        range.start
                    },
                    end: range.end,
                };
                return Ok(self.change(range, String::new()));
            }
            start = range.end;
        }
        Ok(None)
    }

    /// `<Stack />` gets a closing tag for its first child.
    fn open_up(&self, element: &Element, snippet: &Snippet) -> Change {
        let newline = self.newline();
        let range = element.opening;
        let slash = range.end - 2;
        let head = Range {
            start: range.start,
            end: slash,
        };
        let start = range.start + self.text(head).trim_end_matches(is_space).len();
        let gap = Range { start, end: slash };
        // The tag of a line comment has a line of its own.
        let open = if self.text(gap).contains('\n') {
            format!("{newline}{}>", indent(self.source, slash))
        } else {
            ">".into()
        };
        let outer = indent(self.source, range.start);
        let name = self.text(element.name);
        let text = if is_block(self.source, range) {
            let inner = format!("{outer}{}", self.step());
            let text = snippet.indented(&inner, newline);
            format!("{open}{newline}{inner}{text}{newline}{outer}</{name}>")
        } else {
            format!("{open}{}</{name}>", snippet.indented(outer, newline))
        };
        Change {
            range: Range {
                start,
                end: range.end,
            },
            text,
        }
    }

    /// Elements at a place that somebody else worked out.
    pub fn put_jsx(&self, place: &Placement, code: &str) -> Plan {
        let text = snippet::elements(code)?.indented(&place.indent, self.newline());
        Ok(Some(place.insert(&text)))
    }

    pub fn insert_jsx(&self, node: usize, index: Option<usize>, code: &str) -> Plan {
        let snippet = snippet::elements(code)?;
        let fragment = self.syntax.fragments.iter().find(|e| e.range.start == node);
        let element = fragment.map_or_else(|| self.element(node), Ok)?;
        let newline = self.newline();
        let count = element.children.len();
        let index = index.unwrap_or(count);
        if index > count {
            return Err(CodeError::InvalidIndex);
        }
        let Some(closing) = element.closing else {
            return Ok(Some(self.open_up(element, &snippet)));
        };
        if let Some(next) = element.children.get(index) {
            let indent = indent(self.source, next.start);
            let text = snippet.indented(indent, newline);
            return Ok(Some(Change::insert(
                next.start,
                if starts_line(self.source, next.start) {
                    format!("{text}{newline}{indent}")
                } else {
                    text
                },
            )));
        }
        let outer = indent(self.source, closing);
        if !starts_line(self.source, closing) {
            let text = snippet.indented(outer, newline);
            return Ok(Some(Change::insert(closing, text)));
        }
        // Line up with the last child. The closing tag's own indentation is already there.
        let last = element.children.last();
        let step = last
            .filter(|last| starts_line(self.source, last.start))
            .and_then(|last| indent(self.source, last.start).strip_prefix(outer))
            .filter(|step| !step.is_empty())
            .unwrap_or(self.step());
        let text = snippet.indented(&format!("{outer}{step}"), newline);
        Ok(Some(Change::insert(
            closing,
            format!("{step}{text}{newline}{outer}"),
        )))
    }
}

/// The index of the first statement that can return.
fn first_return(function: &Function) -> usize {
    function
        .items
        .iter()
        .position(|item| function.returns.iter().any(|r| encloses(item.range, *r)))
        .unwrap_or(function.items.len())
}
