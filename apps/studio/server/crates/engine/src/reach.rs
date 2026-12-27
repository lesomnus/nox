//! What a version of a file can reach: addresses, modules and parts of the browser.
//!
//! This is advice for the person who lets the code of an agent run, and not a sandbox. It reads the
//! source and does not run it. Where it cannot tell, it says so and asks: a feature that is looked
//! up by a computed name, or passed on under another one, counts as one that may reach the network.
//! It does not look into the modules that a file imports.

use std::collections::{BTreeSet, HashSet};

use oxc::allocator::Allocator;
use oxc::ast::AstKind;
use oxc::ast::ast::*;
use oxc::parser::Parser;
use oxc::semantic::{NodeId, Semantic, SemanticBuilder, SymbolId};
use oxc::span::{GetSpan, SourceType, Span};
use serde::{Deserialize, Serialize};

use crate::document::revision;
use crate::sheet::is_sheet;
use crate::text::decoded;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Reach {
    /// Sends or loads something.
    Network,
    /// Loads a module.
    Import,
    /// Loads a module that only Node has.
    Node,
    /// Data that the browser keeps: storage, cookies and databases.
    Storage,
    Clipboard,
    /// Other windows, and messages to them.
    Window,
    /// Runs a text as code.
    Code,
    /// Makes elements from a text.
    Html,
}

/// Why nobody can tell what is reached.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Unclear {
    /// The address is worked out at run time.
    Address,
    /// A feature of the browser is passed on under another name.
    Alias,
    /// A feature of the browser is looked up by a computed name.
    Computed,
    /// A text becomes code or elements, which can do anything.
    Text,
    /// The file could not be read.
    Unreadable,
}

/// One thing that a file can do.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Capability {
    pub kind: Reach,
    /// What does it, such as `fetch` or `<img>`, or the module that is loaded.
    pub name: String,
    /// The other computer, with its port if the address names one.
    pub host: Option<String>,
    /// The address, as far as the source tells.
    pub address: Option<String>,
    pub unclear: Option<Unclear>,
    /// What a person has to agree to by name. Without it, seeing it is enough.
    pub grant: Option<String>,
    /// Starts at 1.
    pub line: u32,
    /// The module is a package that the project does not name.
    #[serde(default)]
    pub missing: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Address {
    /// Another computer, or another port of this one.
    Host(String, String),
    /// The server that the page comes from.
    Own(String),
    /// Nothing leaves the page.
    Local,
    Unknown,
}

struct Found {
    capability: Capability,
    /// Equal for the same thing in two versions.
    key: String,
    /// Only a text that looks like an address, wherever it goes.
    named: bool,
}

/// What `after` can do that `before` could not, in the order of the source.
pub fn capabilities(before: &str, after: &str, file: &str) -> Vec<Capability> {
    if before == after {
        return Vec::new();
    }
    let Some(found) = read(after, file) else {
        return vec![Capability {
            kind: Reach::Code,
            name: "file".into(),
            host: None,
            address: None,
            unclear: Some(Unclear::Unreadable),
            grant: Some(runtime(after)),
            line: 1,
            missing: false,
        }];
    };
    // Without a version that can be read, everything is new.
    let known = read(before, file).unwrap_or_default();
    let keys: HashSet<_> = known.iter().map(|f| f.key.as_str()).collect();
    let called: HashSet<_> = known
        .iter()
        .filter(|f| !f.named)
        .filter_map(|f| f.capability.host.as_deref())
        .collect();
    let mut seen = HashSet::new();
    let mut new: Vec<_> = found
        .into_iter()
        .filter(|f| !keys.contains(f.key.as_str()) && seen.insert(f.key.clone()))
        .map(|mut f| {
            if f.capability
                .host
                .as_deref()
                .is_some_and(|h| called.contains(h))
            {
                f.capability.grant = None;
            }
            f.capability
        })
        .collect();
    new.sort_by_key(|c| c.line);
    new
}

fn runtime(what: &str) -> String {
    let plain: String = what.chars().filter(|c| !c.is_whitespace()).collect();
    format!("runtime:{}", &revision(&plain)[..12])
}

fn line_of(source: &str, at: u32) -> u32 {
    let before = source.get(..at as usize).unwrap_or(source);
    u32::try_from(before.bytes().filter(|b| *b == b'\n').count()).map_or(u32::MAX, |n| n + 1)
}

/// Nothing if the file has a syntax error.
fn read(source: &str, file: &str) -> Option<Vec<Found>> {
    if is_sheet(file) {
        return Some(read_sheet(source));
    }
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, source, SourceType::tsx()).parse();
    if parsed.fatal_error || parsed.diagnostics.has_errors() {
        return None;
    }
    let semantic = SemanticBuilder::new()
        .with_build_nodes(true)
        .build(&parsed.program)
        .semantic;
    let mut reader = Reader {
        source,
        semantic,
        found: Vec::new(),
        told: Vec::new(),
        requests: Vec::new(),
        opened: false,
    };
    reader.run();
    let mut found = reader.found;
    // The text of an address that is known to be called says nothing more.
    let called: BTreeSet<_> = found
        .iter()
        .filter(|f| !f.named)
        .filter_map(|f| f.capability.host.clone())
        .collect();
    found.retain(|f| {
        !f.named
            || f.capability
                .host
                .as_ref()
                .is_none_or(|h| !called.contains(h))
    });
    Some(found)
}

fn read_sheet(source: &str) -> Vec<Found> {
    let mut plain = String::with_capacity(source.len());
    let mut rest = source;
    while let Some(at) = rest.find("/*") {
        plain.push_str(&rest[..at]);
        let end = rest[at..].find("*/").map_or(rest.len(), |end| at + end + 2);
        plain.extend(rest[at..end].chars().filter(|c| *c == '\n'));
        rest = &rest[end..];
    }
    plain.push_str(rest);
    let mut found = Vec::new();
    for (index, line) in plain.split(';').enumerate() {
        let start: usize = plain
            .split(';')
            .take(index)
            .map(|part| part.len() + 1)
            .sum();
        let blank = line.len() - line.trim_start().len();
        let at = u32::try_from(start + blank).unwrap_or(u32::MAX);
        for address in css_addresses(line) {
            let line = line_of(&plain, at);
            found.extend(network("a style", address, line, || line_text(&plain, at)));
        }
    }
    found
}

fn line_text(source: &str, at: u32) -> String {
    let rest = source.get(at as usize..).unwrap_or_default();
    rest.lines().next().unwrap_or_default().to_owned()
}

/// `unknown` is what the address is made of, by which it is known again.
fn network(
    name: &str,
    address: Address,
    line: u32,
    unknown: impl FnOnce() -> String,
) -> Option<Found> {
    let mut capability = Capability {
        kind: Reach::Network,
        name: name.into(),
        host: None,
        address: None,
        unclear: None,
        grant: None,
        line,
        missing: false,
    };
    let key = match address {
        Address::Local => return None,
        Address::Host(host, url) => {
            capability.grant = Some(host.clone());
            capability.address = Some(url);
            let key = format!("host {name} {host}");
            capability.host = Some(host);
            key
        }
        Address::Own(url) => {
            let key = format!("own {name} {url}");
            capability.address = Some(url);
            key
        }
        Address::Unknown => {
            let grant = runtime(&unknown());
            capability.unclear = Some(Unclear::Address);
            capability.grant = Some(grant.clone());
            format!("unknown {name} {grant}")
        }
    };
    Some(Found {
        capability,
        key,
        named: false,
    })
}

/// What a browser makes of an address. `complete` is false if only its start is known.
fn address_of(text: &str, complete: bool) -> Address {
    // The parser of URLs drops these, wherever they are.
    let url: String = text
        .trim_start_matches(|c: char| c <= ' ')
        .chars()
        .filter(|c| !matches!(c, '\t' | '\n' | '\r'))
        .map(|c| if c == '\\' { '/' } else { c })
        .collect();
    let scheme = url.find(':').map(|at| url[..at].to_ascii_lowercase());
    let scheme = scheme.filter(|s| {
        s.starts_with(|c: char| c.is_ascii_alphabetic())
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.'))
    });
    let rest = match scheme.as_deref() {
        Some("http" | "https" | "ws" | "wss" | "ftp") => {
            let after = &url[url.find(':').map_or(0, |at| at + 1)..];
            after.trim_start_matches('/')
        }
        Some("data" | "blob" | "about" | "mailto" | "tel" | "sms") => return Address::Local,
        Some(_) => return Address::Unknown,
        None => match url.strip_prefix("//") {
            Some(after) => after.trim_start_matches('/'),
            None => {
                // A single slash can be the first of two. Without a colon before the first one, there
                // is no scheme.
                let own = url != "/" && url.contains(['/', '?', '#']);
                return if own || complete {
                    Address::Own(url)
                } else {
                    Address::Unknown
                };
            }
        },
    };
    let end = rest.find(['/', '?', '#']);
    if end.is_none() && !complete {
        return Address::Unknown;
    }
    let authority = &rest[..end.unwrap_or(rest.len())];
    let host = authority
        .rsplit('@')
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    // Browsers decode and translate other names. Showing such a one as it is could mislead.
    let plain = |c: char| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ':');
    let bracketed = host.starts_with('[')
        && host
            .chars()
            .all(|c| c.is_ascii_hexdigit() || matches!(c, '[' | ']' | ':' | '.'));
    if host.is_empty() || !(bracketed || host.chars().all(plain)) {
        return Address::Unknown;
    }
    let host = match scheme.as_deref() {
        Some("http" | "ws") => host.strip_suffix(":80").unwrap_or(&host),
        Some("https" | "wss") => host.strip_suffix(":443").unwrap_or(&host),
        _ => &host,
    };
    Address::Host(host.to_owned(), url)
}

/// The addresses that a piece of CSS loads. Those of the page itself are left out.
fn css_addresses(text: &str) -> Vec<Address> {
    let mut plain = String::new();
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '\\' {
            plain.push(c);
            continue;
        }
        let mut digits = String::new();
        while digits.len() < 6
            && let Some(digit) = chars.next_if(char::is_ascii_hexdigit)
        {
            digits.push(digit);
        }
        match u32::from_str_radix(&digits, 16) {
            Ok(code) => {
                plain.extend(char::from_u32(code));
                chars.next_if(char::is_ascii_whitespace);
            }
            Err(_) => plain.extend(chars.next()),
        }
    }
    let lower = plain.to_ascii_lowercase();
    let mut found = Vec::new();
    let mut add = |url: &str, complete: bool| {
        let address = address_of(url, complete);
        if !matches!(address, Address::Own(_) | Address::Local) {
            found.push(address);
        }
    };
    for (at, _) in lower.match_indices("url(") {
        let rest = plain[at + 4..].trim_start();
        let (url, complete) = match rest.chars().next() {
            Some(quote @ ('"' | '\'')) => match rest[1..].find(quote) {
                Some(end) => (&rest[1..=end], true),
                None => (&rest[1..], false),
            },
            _ => match rest.find(')') {
                Some(end) => (rest[..end].trim_end(), true),
                None => (rest, false),
            },
        };
        add(url, complete);
    }
    for start in ["@import", "image-set(", "src("] {
        for (at, _) in lower.match_indices(start) {
            let mut rest = &plain[at + start.len()..];
            while let Some(from) = rest.find(['"', '\'']) {
                let quote = &rest[from..=from];
                let inner = &rest[from + 1..];
                let end = inner.find(quote);
                add(&inner[..end.unwrap_or(inner.len())], end.is_some());
                rest = end.map_or("", |end| &inner[end + 1..]);
            }
        }
    }
    found
}

/// The package that a specifier names, unless it is a file or an alias.
pub fn package_of(specifier: &str) -> Option<&str> {
    let path = specifier.split(['?', '#']).next()?;
    let mut parts = path.match_indices('/').map(|(at, _)| at);
    let end = if path.starts_with('@') {
        let first = parts.next()?;
        if first == 1 {
            return None;
        }
        parts.next()
    } else {
        parts.next()
    };
    let name = &path[..end.unwrap_or(path.len())];
    let valid = |c: char| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '/' | '@');
    let named = name.starts_with(|c: char| c.is_ascii_alphanumeric() || c == '@');
    (named && name.chars().all(valid)).then_some(name)
}

const NODE: [&str; 43] = [
    "assert",
    "async_hooks",
    "buffer",
    "child_process",
    "cluster",
    "console",
    "constants",
    "crypto",
    "dgram",
    "diagnostics_channel",
    "dns",
    "domain",
    "events",
    "fs",
    "http",
    "http2",
    "https",
    "inspector",
    "module",
    "net",
    "os",
    "path",
    "perf_hooks",
    "process",
    "punycode",
    "querystring",
    "readline",
    "repl",
    "sqlite",
    "stream",
    "string_decoder",
    "sys",
    "test",
    "timers",
    "tls",
    "trace_events",
    "tty",
    "url",
    "util",
    "v8",
    "vm",
    "worker_threads",
    "zlib",
];
fn is_node(specifier: &str) -> bool {
    specifier.starts_with("node:") || package_of(specifier).is_some_and(|name| NODE.contains(&name))
}

/// Names of the global object, or of that of another window.
const WINDOWS: [&str; 7] = [
    "window",
    "globalThis",
    "self",
    "frames",
    "parent",
    "top",
    "opener",
];
const OTHER_WINDOWS: [&str; 5] = ["parent", "top", "opener", "frames", "contentWindow"];
/// What sends or loads something, or lets code do so out of sight.
const SENDERS: [&str; 20] = [
    "fetch",
    "fetchLater",
    "XMLHttpRequest",
    "WebSocket",
    "WebSocketStream",
    "EventSource",
    "WebTransport",
    "RTCPeerConnection",
    "webkitRTCPeerConnection",
    "Worker",
    "SharedWorker",
    "importScripts",
    "Request",
    "Image",
    "Audio",
    "navigator.sendBeacon",
    "navigator.serviceWorker",
    "open",
    "eval",
    "Function",
];
const STORES: [&str; 6] = [
    "localStorage",
    "sessionStorage",
    "indexedDB",
    "caches",
    "cookieStore",
    "document.cookie",
];
/// Attributes that a browser loads, whatever the element.
const LOADED: [&str; 8] = [
    "src",
    "srcset",
    "imagesrcset",
    "poster",
    "ping",
    "background",
    "action",
    "formaction",
];
/// Elements whose `href` is loaded and not followed.
const LINKED: [&str; 6] = ["link", "base", "image", "use", "feimage", "script"];
/// Elements that load what a property names, so that properties from elsewhere matter.
const LOADERS: [&str; 15] = [
    "img", "script", "iframe", "link", "base", "source", "video", "audio", "track", "embed",
    "object", "input", "form", "image", "use",
];
/// Properties of any object that lead to code, elements or addresses.
const HIDDEN: [&str; 16] = [
    "constructor",
    "innerHTML",
    "outerHTML",
    "srcdoc",
    "src",
    "srcset",
    "setAttribute",
    "insertAdjacentHTML",
    "createContextualFragment",
    "defaultView",
    "contentWindow",
    "ownerDocument",
    "contentDocument",
    "fetch",
    "eval",
    "sendBeacon",
];
const METHODS: [&str; 7] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

/// A part of the browser.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Global {
    Window(String),
    Named(String),
}
impl Global {
    fn of(name: &str) -> Self {
        if WINDOWS.contains(&name) {
            Self::Window(name.into())
        } else {
            Self::Named(name.into())
        }
    }
    fn member(&self, name: &str) -> Self {
        match self {
            Self::Window(_) => Self::of(name),
            Self::Named(_) if name == "defaultView" => Self::Window(name.into()),
            Self::Named(path) if path == "document" && name == "location" => {
                Self::Named(name.into())
            }
            Self::Named(path) => Self::Named(format!("{path}.{name}")),
        }
    }
    fn name(&self) -> &str {
        let (Self::Window(name) | Self::Named(name)) = self;
        name
    }
    fn sends(&self) -> bool {
        matches!(self, Self::Named(path) if SENDERS.contains(&path.as_str()))
    }
    /// Holds features by their names.
    fn holds(&self) -> bool {
        matches!(self, Self::Window(_)) || matches!(self.name(), "document" | "navigator")
    }
}

#[derive(Debug, Default)]
struct Fold {
    text: String,
    /// Nothing follows the text.
    complete: bool,
}

/// How deep names are followed to what they stand for.
const DEPTH: usize = 12;
/// How many names an unknown address is described by.
const NAMES: usize = 200;

struct Reader<'s, 'a> {
    source: &'s str,
    semantic: Semantic<'a>,
    found: Vec<Found>,
    /// Texts whose address was told by what uses them.
    told: Vec<Span>,
    /// Places that make an `XMLHttpRequest`, whose address comes later.
    requests: Vec<Span>,
    opened: bool,
}

impl<'a> Reader<'_, 'a> {
    fn run(&mut self) {
        let ids: Vec<NodeId> = self.semantic.nodes().iter().map(|n| n.id()).collect();
        for id in ids {
            match self.semantic.nodes().kind(id) {
                AstKind::IdentifierReference(it) => {
                    if let Some(global) = self.of_identifier(it, 0) {
                        self.follow(id, it.span, global);
                    }
                }
                AstKind::StaticMemberExpression(it) => self.member(id, it),
                AstKind::ComputedMemberExpression(it) => {
                    // Written like this to be overlooked.
                    let name = self.fold(&it.expression, 0);
                    if name.complete && HIDDEN.contains(&name.text.as_str()) {
                        let shown = format!("[\"{}\"]", name.text);
                        self.unknown(Reach::Network, &shown, Unclear::Computed, it.span, it.span);
                    }
                }
                AstKind::CallExpression(it) => self.call(it),
                AstKind::AssignmentExpression(it) => self.assign(it),
                AstKind::ImportExpression(it) => self.lazy(it),
                AstKind::ImportDeclaration(it) => {
                    let specifiers = it.specifiers.as_ref();
                    let types = specifiers.is_some_and(|all| {
                        !all.is_empty()
                            && all.iter().all(|s| {
                                matches!(s, ImportDeclarationSpecifier::ImportSpecifier(s) if s.import_kind.is_type())
                            })
                    });
                    if !it.import_kind.is_type() && !types {
                        self.module(it.source.value.as_str().unwrap_or_default(), it.span);
                    }
                }
                AstKind::ExportAllDeclaration(it) if !it.export_kind.is_type() => {
                    self.module(it.source.value.as_str().unwrap_or_default(), it.span);
                }
                AstKind::ExportFromDeclaration(it) if !it.export_kind.is_type() => {
                    self.module(it.source.value.as_str().unwrap_or_default(), it.span);
                }
                AstKind::TSExternalModuleReference(it) => {
                    self.module(it.expression.value.as_str().unwrap_or_default(), it.span);
                }
                AstKind::JSXOpeningElement(it) => self.element(it),
                AstKind::StringLiteral(it) => self.text(id, it),
                AstKind::TemplateLiteral(it) => {
                    for quasi in &it.quasis {
                        self.css(&cooked(quasi), quasi.span, it.span);
                    }
                    self.composed(id, it.span);
                }
                AstKind::BinaryExpression(it) if it.operator == BinaryOperator::Addition => {
                    self.composed(id, it.span);
                }
                AstKind::JSXText(it) => {
                    let text = decoded(it.value.as_str());
                    self.css(&text, it.span, it.span);
                }
                _ => {}
            }
        }
        if !self.opened {
            for span in std::mem::take(&mut self.requests) {
                self.unknown(
                    Reach::Network,
                    "XMLHttpRequest",
                    Unclear::Address,
                    span,
                    span,
                );
            }
        }
    }

    fn slice(&self, span: Span) -> &str {
        self.source
            .get(span.start as usize..span.end as usize)
            .unwrap_or_default()
    }

    fn add(&mut self, kind: Reach, name: &str, span: Span) {
        self.found.push(Found {
            capability: Capability {
                kind,
                name: name.into(),
                host: None,
                address: None,
                unclear: None,
                grant: None,
                line: line_of(self.source, span.start),
                missing: false,
            },
            key: format!("{kind:?} {name}"),
            named: false,
        });
    }

    /// `about` is what decides about it.
    fn unknown(&mut self, kind: Reach, name: &str, unclear: Unclear, about: Span, at: Span) {
        let grant = runtime(&format!("{name} {}", self.described(about)));
        self.found.push(Found {
            capability: Capability {
                kind,
                name: name.into(),
                host: None,
                address: None,
                unclear: Some(unclear),
                grant: Some(grant.clone()),
                line: line_of(self.source, at.start),
                missing: false,
            },
            key: format!("{unclear:?} {grant}"),
            named: false,
        });
    }

    /// An expression with everything that its names stand for in this file.
    fn described(&self, about: Span) -> String {
        let nodes = self.semantic.nodes();
        let scoping = self.semantic.scoping();
        let names = |span: Span| {
            nodes.iter().filter_map(move |node| match node.kind() {
                AstKind::IdentifierReference(it) if span.contains_inclusive(it.span) => {
                    scoping.get_reference(it.reference_id.get()?).symbol_id()
                }
                _ => None,
            })
        };
        let mut text = self.slice(about).to_owned();
        let mut waiting: Vec<SymbolId> = names(about).collect();
        let mut seen = BTreeSet::new();
        while let Some(symbol) = waiting.pop() {
            if seen.len() >= NAMES || !seen.insert(symbol) {
                continue;
            }
            for span in self.makers(symbol) {
                text.push('\n');
                text.push_str(self.slice(span));
                // A component or a handler in it is described by its own text.
                waiting.extend(names(span));
            }
        }
        text
    }

    /// Where a name gets what it stands for: its declaration, and what changes it later.
    fn makers(&self, symbol: SymbolId) -> Vec<Span> {
        let nodes = self.semantic.nodes();
        let declared = self.semantic.symbol_declaration(symbol);
        let mut spans = vec![declared.kind().span()];
        spans.extend(self.writes(symbol));
        // The setter of a state changes the state.
        if let AstKind::VariableDeclarator(it) = declared.kind()
            && let BindingPattern::ArrayPattern(pattern) = &it.id
            && let Some(ArrayPatternElement::BindingIdentifier(setter)) = pattern.elements.get(1)
            && let Some(setter) = setter.symbol_id.get()
            && setter != symbol
        {
            for reference in self.semantic.symbol_references(setter) {
                let parent = nodes.parent_kind(reference.node_id());
                if let AstKind::CallExpression(call) = parent {
                    spans.push(call.span);
                }
            }
        }
        spans
    }

    /// What changes the value of a name after its declaration, or something inside of it.
    fn writes(&self, symbol: SymbolId) -> Vec<Span> {
        let nodes = self.semantic.nodes();
        let mut spans = Vec::new();
        for reference in self.semantic.symbol_references(symbol) {
            let mut inner = reference.node_id();
            let mut method = None;
            loop {
                let id = nodes.parent_id(inner);
                if id == inner {
                    break;
                }
                let span = nodes.kind(inner).span();
                match nodes.kind(id) {
                    AstKind::StaticMemberExpression(it) if it.object.span() == span => {
                        method = Some(it.property.name.as_str());
                    }
                    AstKind::ComputedMemberExpression(it) if it.object.span() == span => {
                        method = None;
                    }
                    kind if is_wrapper(&kind) => {}
                    AstKind::AssignmentExpression(it) if it.left.span() == span => {
                        spans.push(it.span);
                        break;
                    }
                    AstKind::UpdateExpression(it) => {
                        spans.push(it.span);
                        break;
                    }
                    AstKind::CallExpression(it) => {
                        const CHANGE: [&str; 9] = [
                            "push", "unshift", "splice", "set", "append", "fill", "reverse",
                            "sort", "assign",
                        ];
                        let own =
                            it.callee.span() == span && method.is_some_and(|m| CHANGE.contains(&m));
                        // `Object.assign(target, …)`
                        let given = matches!(&it.callee, Expression::StaticMemberExpression(c)
                            if c.property.name == "assign" || c.property.name == "defineProperty");
                        if own || given {
                            spans.push(it.span);
                        }
                        break;
                    }
                    _ => break,
                }
                inner = id;
            }
        }
        spans
    }

    /// What a name stands for if that never changes.
    fn constant(&self, it: &IdentifierReference<'a>) -> Option<&'a Expression<'a>> {
        let scoping = self.semantic.scoping();
        let symbol = scoping.get_reference(it.reference_id.get()?).symbol_id()?;
        if scoping.symbol_is_mutated(symbol) {
            return None;
        }
        let AstKind::VariableDeclarator(declared) = self.semantic.symbol_declaration(symbol).kind()
        else {
            return None;
        };
        let BindingPattern::BindingIdentifier(id) = &declared.id else {
            return None;
        };
        (id.symbol_id.get() == Some(symbol))
            .then_some(declared.init.as_ref())
            .flatten()
    }

    /// The part of the browser that a name means. A name that the file declares hides it.
    fn of_identifier(&self, it: &IdentifierReference<'a>, depth: usize) -> Option<Global> {
        let scoping = self.semantic.scoping();
        let reference = scoping.get_reference(it.reference_id.get()?);
        if !reference.is_value() {
            return None;
        }
        if reference.symbol_id().is_none() {
            return Some(Global::of(it.name.as_str()));
        }
        // Another name for something that matters. The rest is of no interest.
        let global = self.global(self.constant(it)?, depth + 1)?;
        (global.holds() || global.sends()).then_some(global)
    }

    fn global(&self, it: &Expression<'a>, depth: usize) -> Option<Global> {
        if depth > DEPTH {
            return None;
        }
        match it.get_inner_expression() {
            Expression::Identifier(it) => self.of_identifier(it, depth),
            Expression::StaticMemberExpression(it) => match it.property.name.as_str() {
                name @ ("defaultView" | "contentWindow") => Some(Global::Window(name.into())),
                "ownerDocument" | "contentDocument" => Some(Global::Named("document".into())),
                name => Some(self.global(&it.object, depth + 1)?.member(name)),
            },
            Expression::ChainExpression(it) => match &it.expression {
                ChainElement::StaticMemberExpression(it) => Some(
                    self.global(&it.object, depth + 1)?
                        .member(it.property.name.as_str()),
                ),
                _ => None,
            },
            _ => None,
        }
    }

    /// Goes from a part of the browser to what is done with it.
    fn follow(&mut self, id: NodeId, span: Span, global: Global) {
        let (mut inner, mut at, mut global) = (id, span, global);
        loop {
            self.mention(&global, at);
            let mut outer = self.semantic.nodes().parent_id(inner);
            while is_wrapper(&self.semantic.nodes().kind(outer)) {
                at = self.semantic.nodes().kind(outer).span();
                outer = self.semantic.nodes().parent_id(outer);
            }
            let kind = self.semantic.nodes().kind(outer);
            match kind {
                AstKind::StaticMemberExpression(it) if it.object.span() == at => {
                    let name = it.property.name.as_str();
                    let constant = name.chars().all(|c| c.is_ascii_uppercase() || c == '_');
                    if global.sends() && !constant {
                        // Such as `fetch.call` and `fetch.bind`.
                        return self.aliased(&global, it.span);
                    }
                    global = global.member(name);
                    at = it.span;
                    inner = outer;
                }
                AstKind::ComputedMemberExpression(it) if it.object.span() == at => {
                    if global.holds() {
                        let name = format!("{}[…]", global.name());
                        let kind = Reach::Network;
                        return self.unknown(kind, &name, Unclear::Computed, it.span, it.span);
                    }
                    if global.sends() {
                        self.aliased(&global, it.span);
                    }
                    return;
                }
                _ => return self.used(&kind, &global, at),
            }
        }
    }

    /// Something that matters wherever it stands.
    fn mention(&mut self, global: &Global, at: Span) {
        match global {
            Global::Window(name) if OTHER_WINDOWS.contains(&name.as_str()) => {
                self.add(Reach::Window, &format!("window.{name}"), at);
            }
            Global::Window(_) => {}
            Global::Named(path) => match path.as_str() {
                name if STORES.contains(&name) => self.add(Reach::Storage, name, at),
                "navigator.clipboard" | "document.execCommand" => {
                    self.add(Reach::Clipboard, path, at);
                }
                "BroadcastChannel" => self.add(Reach::Window, path, at),
                "RTCPeerConnection" | "webkitRTCPeerConnection" => {
                    self.unknown(Reach::Network, path, Unclear::Address, at, at);
                }
                _ => {}
            },
        }
    }

    fn aliased(&mut self, global: &Global, at: Span) {
        self.unknown(Reach::Network, global.name(), Unclear::Alias, at, at);
    }

    /// What is done with a part of the browser at the end of its name.
    fn used(&mut self, kind: &AstKind<'a>, global: &Global, at: Span) {
        let name = global.name();
        match kind {
            AstKind::CallExpression(it) if it.callee.span() == at => {
                self.called(name, &it.arguments, it.span);
            }
            AstKind::NewExpression(it) if it.callee.span() == at => {
                self.called(name, &it.arguments, it.span);
            }
            AstKind::AssignmentExpression(it) if it.left.span() == at => {
                if matches!(name, "location" | "location.href") {
                    self.addresses("location", &it.right, it.span);
                }
            }
            AstKind::UnaryExpression(it)
                if matches!(
                    it.operator,
                    UnaryOperator::Typeof | UnaryOperator::LogicalNot | UnaryOperator::Void
                ) => {}
            AstKind::BinaryExpression(_) | AstKind::ExpressionStatement(_) => {}
            AstKind::LogicalExpression(it)
                if it.operator == LogicalOperator::And && it.left.span() == at => {}
            AstKind::IfStatement(it) if it.test.span() == at => {}
            AstKind::ConditionalExpression(it) if it.test.span() == at => {}
            AstKind::VariableDeclarator(it)
                if let BindingPattern::ObjectPattern(pattern) = &it.id
                    && it.init.as_ref().is_some_and(|i| i.span() == at) =>
            {
                for property in &pattern.properties {
                    match name_of(&property.key) {
                        Some(key) => {
                            let part = global.member(&key);
                            self.mention(&part, property.span);
                            if part.sends() || part.holds() {
                                self.aliased(&part, property.span);
                            }
                        }
                        _ if global.holds() => self.aliased(global, property.span),
                        _ => {}
                    }
                }
                if pattern.rest.is_some() && global.holds() {
                    self.aliased(global, it.span);
                }
            }
            _ if global.sends() || global.holds() => self.aliased(global, at),
            _ => {}
        }
    }

    fn called(&mut self, name: &str, arguments: &[Argument<'a>], at: Span) {
        let first = arguments.first().and_then(Argument::as_expression);
        match name {
            "eval" | "Function" => {
                self.unknown(Reach::Code, name, Unclear::Text, at, at);
            }
            "XMLHttpRequest" => self.requests.push(at),
            "Image" => {}
            "fetch"
            | "fetchLater"
            | "Request"
            | "WebSocket"
            | "WebSocketStream"
            | "EventSource"
            | "WebTransport"
            | "Worker"
            | "SharedWorker"
            | "importScripts"
            | "Audio"
            | "open"
            | "navigator.sendBeacon"
            | "navigator.serviceWorker.register"
            | "location.assign"
            | "location.replace"
            | "navigation.navigate" => {
                // `fetch(...given)`
                if first.is_none() && !arguments.is_empty() {
                    self.unknown(Reach::Network, name, Unclear::Address, at, at);
                }
                let count = if name == "importScripts" {
                    arguments.len()
                } else {
                    1
                };
                for argument in arguments.iter().take(count) {
                    if let Some(argument) = argument.as_expression() {
                        self.addresses(name, argument, at);
                    }
                }
            }
            "setTimeout" | "setInterval" => {
                if let Some(first) = first
                    && (matches!(
                        first.get_inner_expression(),
                        Expression::TemplateLiteral(_) | Expression::BinaryExpression(_)
                    ) || !self.fold(first, 0).text.is_empty())
                {
                    self.unknown(Reach::Code, name, Unclear::Text, at, at);
                }
            }
            "document.write" | "document.writeln" => {
                self.unknown(Reach::Html, name, Unclear::Text, at, at);
            }
            "postMessage" => self.add(Reach::Window, name, at),
            // Its text runs once it is in the document.
            "document.createElement" | "document.createElementNS" => {
                let given = arguments.iter().take(2).filter_map(Argument::as_expression);
                let is_script =
                    |it: &Expression<'a>| self.fold(it, 0).text.eq_ignore_ascii_case("script");
                if given.into_iter().any(is_script) {
                    self.unknown(Reach::Code, "<script>", Unclear::Text, at, at);
                }
            }
            "require" => {
                if let Some(first) = first {
                    let Fold { text, complete } = self.fold(first, 0);
                    if complete {
                        self.module(&text, at);
                    } else {
                        self.unknown(Reach::Network, name, Unclear::Address, first.span(), at);
                    }
                }
            }
            _ => {}
        }
    }

    /// Ways to a window, a document or a compiler that start anywhere.
    fn member(&mut self, id: NodeId, it: &StaticMemberExpression<'a>) {
        match it.property.name.as_str() {
            name @ ("defaultView" | "contentWindow") => {
                self.follow(id, it.span, Global::Window(name.into()));
            }
            "ownerDocument" | "contentDocument" => {
                self.follow(id, it.span, Global::Named("document".into()));
            }
            "constructor" => {
                let nodes = self.semantic.nodes();
                let callee = match nodes.parent_kind(id) {
                    AstKind::CallExpression(call) => call.callee.span() == it.span,
                    AstKind::NewExpression(call) => call.callee.span() == it.span,
                    _ => false,
                };
                if callee {
                    self.unknown(Reach::Code, "constructor", Unclear::Text, it.span, it.span);
                }
            }
            _ => {}
        }
    }

    /// Methods that matter whatever they are called on.
    fn call(&mut self, it: &CallExpression<'a>) {
        let argument = |at: usize| it.arguments.get(at).and_then(Argument::as_expression);
        let (method, object) = match it.callee.get_inner_expression() {
            Expression::StaticMemberExpression(callee) => {
                (callee.property.name.as_str(), Some(&callee.object))
            }
            Expression::Identifier(callee) => (callee.name.as_str(), None),
            _ => return,
        };
        if matches!(
            method,
            "createElement" | "cloneElement" | "jsx" | "jsxs" | "jsxDEV"
        ) {
            if let (Some(tag), Some(props)) = (argument(0), argument(1)) {
                let tag = self.fold(tag, 0);
                let tag = if tag.complete {
                    tag.text
                } else {
                    String::new()
                };
                match props.get_inner_expression() {
                    Expression::ObjectExpression(props) => self.properties(&tag, props),
                    Expression::NullLiteral(_) => {}
                    _ => self.spread(&tag, props),
                }
            }
            return;
        }
        let Some(object) = object else { return };
        // Vite makes an import of every file that fits.
        if matches!(object, Expression::ImportMeta(_)) && method == "glob" {
            let patterns: Vec<_> = match argument(0).map(Expression::get_inner_expression) {
                Some(Expression::ArrayExpression(all)) => {
                    let items = all.elements.iter();
                    items.filter_map(|e| e.as_expression()).collect()
                }
                one => one.into_iter().collect(),
            };
            for pattern in patterns {
                let Fold { text, .. } = self.fold(pattern, 0);
                self.add(Reach::Import, &text, it.span);
            }
            return;
        }
        let on = self.global(object, 0);
        match method {
            "open" if it.arguments.len() > 1 && on.is_none() => {
                let (Some(verb), Some(url)) = (argument(0), argument(1)) else {
                    return;
                };
                let verb = self.fold(verb, 0);
                let known = METHODS.contains(&verb.text.to_ascii_uppercase().as_str());
                if known || (!verb.complete && self.source.contains("XMLHttpRequest")) {
                    self.opened = true;
                    self.addresses("XMLHttpRequest", url, it.span);
                }
            }
            "postMessage" if !matches!(on, Some(Global::Window(_))) => {
                self.add(Reach::Window, method, it.span)
            }
            "setAttribute" | "setAttributeNS" => {
                let from = usize::from(method == "setAttributeNS");
                let (Some(name), Some(value)) = (argument(from), argument(from + 1)) else {
                    return;
                };
                let folded = self.fold(name, 0);
                let name = folded.text.to_ascii_lowercase();
                if !folded.complete {
                    self.unknown(Reach::Network, method, Unclear::Computed, it.span, it.span);
                } else if name == "srcdoc" {
                    self.unknown(Reach::Html, "srcdoc", Unclear::Text, value.span(), it.span);
                } else if LOADED.contains(&name.as_str())
                    || matches!(name.as_str(), "href" | "xlink:href" | "data")
                {
                    self.addresses(&name, value, it.span);
                }
            }
            "insertAdjacentHTML" | "createContextualFragment" | "setHTMLUnsafe" => {
                self.unknown(Reach::Html, method, Unclear::Text, it.span, it.span);
            }
            "addModule" => {
                if let Some(url) = argument(0) {
                    self.addresses(method, url, it.span);
                }
            }
            _ => {}
        }
    }

    fn assign(&mut self, it: &AssignmentExpression<'a>) {
        let AssignmentTarget::StaticMemberExpression(target) = &it.left else {
            return;
        };
        match target.property.name.as_str() {
            name @ ("innerHTML" | "outerHTML" | "srcdoc") => {
                self.unknown(Reach::Html, name, Unclear::Text, it.right.span(), it.span);
            }
            name @ ("src" | "srcset" | "poster") => self.addresses(name, &it.right, it.span),
            name @ ("href" | "action" | "formAction") => {
                // The one of the page itself is read in `used`.
                let page = self.global(&target.object, 0);
                if page.is_none_or(|g| g.name() != "location") {
                    self.addresses(name, &it.right, it.span);
                }
            }
            _ => {}
        }
    }

    fn lazy(&mut self, it: &ImportExpression<'a>) {
        let Fold { text, complete } = self.fold(&it.source, 0);
        self.told.push(it.source.span());
        // `./pages/${name}.tsx` is one of the files of the project.
        let inside = text.starts_with("./") || text.starts_with("../") || text.starts_with("@/");
        if complete {
            self.module(&text, it.span);
        } else if inside {
            self.module(&format!("{text}…"), it.span);
        } else {
            let about = it.source.span();
            self.unknown(Reach::Network, "import()", Unclear::Address, about, it.span);
        }
    }

    fn module(&mut self, specifier: &str, at: Span) {
        let scheme = specifier.split(':').next().unwrap_or_default();
        if specifier.starts_with("//") || matches!(scheme, "http" | "https") {
            let line = line_of(self.source, at.start);
            let address = address_of(specifier, true);
            let found = network("import", address, line, || specifier.to_owned());
            self.found.extend(found);
        } else if matches!(scheme, "data" | "blob") && specifier.contains(':') {
            self.unknown(Reach::Code, "import", Unclear::Text, at, at);
        } else if is_node(specifier) {
            self.add(Reach::Node, specifier, at);
        } else {
            self.add(Reach::Import, specifier, at);
        }
    }

    fn element(&mut self, it: &JSXOpeningElement<'a>) {
        let tag = match &it.name {
            JSXElementName::Identifier(name) => name.name.to_ascii_lowercase(),
            JSXElementName::NamespacedName(name) => {
                format!("{}:{}", name.namespace.name, name.name.name).to_ascii_lowercase()
            }
            // Components have names with a capital, or a dot.
            _ => self.slice(it.name.span()).to_owned(),
        };
        for item in &it.attributes {
            let attribute = match item {
                JSXAttributeItem::SpreadAttribute(it) => {
                    match it.argument.get_inner_expression() {
                        Expression::ObjectExpression(props) => self.properties(&tag, props),
                        props => self.spread(&tag, props),
                    }
                    continue;
                }
                JSXAttributeItem::Attribute(it) => it,
            };
            let name = match &attribute.name {
                JSXAttributeName::Identifier(name) => name.name.to_string(),
                JSXAttributeName::NamespacedName(name) => {
                    format!("{}:{}", name.namespace.name, name.name.name)
                }
            };
            match &attribute.value {
                Some(JSXAttributeValue::StringLiteral(value)) => {
                    let text = decoded(&value.value.display().to_string());
                    if !is_loaded(&tag, &name) {
                        continue;
                    }
                    self.told.push(value.span);
                    for address in candidates(&name, &text, true) {
                        self.address(&format!("<{tag}>"), address, value.span, attribute.span);
                    }
                }
                Some(JSXAttributeValue::ExpressionContainer(value)) => {
                    if let Some(value) = value.expression.as_expression() {
                        self.property(&tag, &name, value, attribute.span);
                    }
                }
                _ => {}
            }
        }
    }

    fn properties(&mut self, tag: &str, it: &ObjectExpression<'a>) {
        for property in &it.properties {
            match property {
                ObjectPropertyKind::ObjectProperty(it) => match name_of(&it.key) {
                    Some(name) => self.property(tag, &name, &it.value, it.span),
                    None => self.spread(tag, &it.value),
                },
                ObjectPropertyKind::SpreadProperty(it) => self.spread(tag, &it.argument),
                // A method, or a getter that works out the value.
                ObjectPropertyKind::MethodProperty(it) => {
                    let name = name_of(&it.key).unwrap_or_default();
                    if LOADERS.contains(&tag) && (name.is_empty() || is_loaded(tag, &name)) {
                        let shown = format!("<{tag}>");
                        self.unknown(Reach::Network, &shown, Unclear::Address, it.span, it.span);
                    }
                }
            }
        }
    }

    /// Properties that come from somewhere else.
    fn spread(&mut self, tag: &str, it: &Expression<'a>) {
        if LOADERS.contains(&tag) {
            let name = format!("<{tag}>");
            let about = it.span();
            self.unknown(Reach::Network, &name, Unclear::Address, about, about);
        }
    }

    fn property(&mut self, tag: &str, name: &str, value: &Expression<'a>, at: Span) {
        if name == "dangerouslySetInnerHTML" || name.eq_ignore_ascii_case("srcdoc") {
            return self.unknown(Reach::Html, name, Unclear::Text, value.span(), at);
        }
        if !is_loaded(tag, name) {
            return;
        }
        // React calls it, and nothing is sent.
        if name.to_ascii_lowercase().ends_with("action") && self.is_function(value) {
            return;
        }
        let shown = if tag.is_empty() {
            name.to_owned()
        } else {
            format!("<{tag}>")
        };
        if name.eq_ignore_ascii_case("srcset") || name.eq_ignore_ascii_case("imagesrcset") {
            let Fold { text, complete } = self.fold(value, 0);
            let all = candidates(name, &text, complete);
            if !all.is_empty() {
                self.told.push(value.span());
                for address in all {
                    self.address(&shown, address, value.span(), at);
                }
                return;
            }
        }
        self.addresses(&shown, value, at);
    }

    /// A function, or the one that `useActionState` gives.
    fn is_function(&self, it: &Expression<'a>) -> bool {
        let Expression::Identifier(it) = it.get_inner_expression() else {
            return matches!(
                it.get_inner_expression(),
                Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_)
            );
        };
        let scoping = self.semantic.scoping();
        let symbol = it
            .reference_id
            .get()
            .and_then(|id| scoping.get_reference(id).symbol_id());
        let Some(symbol) = symbol else { return false };
        match self.semantic.symbol_declaration(symbol).kind() {
            AstKind::Function(_) => true,
            AstKind::VariableDeclarator(declared) => match &declared.init {
                Some(Expression::CallExpression(call)) => {
                    let name = self.slice(call.callee.span());
                    name.ends_with("useActionState") || name.ends_with("useCallback")
                }
                Some(init) => matches!(
                    init.get_inner_expression(),
                    Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_)
                ),
                None => false,
            },
            _ => false,
        }
    }

    /// Tells every address that an expression can have.
    fn addresses(&mut self, name: &str, it: &Expression<'a>, at: Span) {
        let mut all = Vec::new();
        self.resolve(it, 0, &mut all);
        if !all.contains(&Address::Unknown) {
            self.told.push(it.span());
        }
        all.dedup();
        for address in all {
            self.address(name, address, it.span(), at);
        }
    }

    fn address(&mut self, name: &str, address: Address, about: Span, at: Span) {
        if address == Address::Unknown {
            return self.unknown(Reach::Network, name, Unclear::Address, about, at);
        }
        let line = line_of(self.source, at.start);
        self.found.extend(network(name, address, line, String::new));
    }

    fn resolve(&self, it: &Expression<'a>, depth: usize, all: &mut Vec<Address>) {
        if depth > DEPTH {
            return all.push(Address::Unknown);
        }
        let Fold { text, complete } = self.fold(it, depth);
        if complete || !text.is_empty() {
            return all.push(address_of(&text, complete));
        }
        match it.get_inner_expression() {
            Expression::ConditionalExpression(it) => {
                self.resolve(&it.consequent, depth + 1, all);
                self.resolve(&it.alternate, depth + 1, all);
            }
            Expression::LogicalExpression(it) => {
                if it.operator != LogicalOperator::And {
                    self.resolve(&it.left, depth + 1, all);
                }
                self.resolve(&it.right, depth + 1, all);
            }
            Expression::NullLiteral(_) => {}
            Expression::Identifier(name) if name.name == "undefined" => {}
            Expression::Identifier(name) => {
                if let Some(value) = self.constant(name) {
                    return self.resolve(value, depth + 1, all);
                }
                all.push(if self.is_asset(name) {
                    Address::Local
                } else {
                    Address::Unknown
                });
            }
            Expression::NewExpression(made) => {
                let argument = |at: usize| made.arguments.get(at).and_then(Argument::as_expression);
                let callee = self.slice(made.callee.span());
                match (callee, argument(0), argument(1)) {
                    ("URL", Some(path), base) => {
                        let start = all.len();
                        self.resolve(path, depth + 1, all);
                        let own = all[start..].iter().all(|a| matches!(a, Address::Own(_)));
                        if let (true, Some(base)) = (own, base)
                            && self.slice(base.span()) != "import.meta.url"
                        {
                            all.truncate(start);
                            self.resolve(base, depth + 1, all);
                        }
                    }
                    ("Request", Some(url), _) => self.resolve(url, depth + 1, all),
                    _ => all.push(Address::Unknown),
                }
            }
            Expression::CallExpression(call) => {
                let first = call.arguments.first().and_then(Argument::as_expression);
                match (self.slice(call.callee.span()), first, &call.callee) {
                    ("URL.createObjectURL", ..) => all.push(Address::Local),
                    ("String" | "encodeURI", Some(inner), _) => {
                        self.resolve(inner, depth + 1, all);
                    }
                    (_, None, Expression::StaticMemberExpression(callee))
                        if matches!(callee.property.name.as_str(), "toString" | "trim") =>
                    {
                        self.resolve(&callee.object, depth + 1, all);
                    }
                    _ => all.push(Address::Unknown),
                }
            }
            Expression::StaticMemberExpression(it) if it.property.name == "href" => {
                self.resolve(&it.object, depth + 1, all);
            }
            _ => all.push(Address::Unknown),
        }
    }

    /// A picture or another file of the project, which Vite turns into its address.
    fn is_asset(&self, it: &IdentifierReference<'a>) -> bool {
        let scoping = self.semantic.scoping();
        let nodes = self.semantic.nodes();
        let symbol = it
            .reference_id
            .get()
            .and_then(|id| scoping.get_reference(id).symbol_id());
        let Some(symbol) = symbol else { return false };
        let declared = self.semantic.symbol_declaration(symbol).id();
        let AstKind::ImportDefaultSpecifier(_) = nodes.kind(declared) else {
            return false;
        };
        let AstKind::ImportDeclaration(it) = nodes.parent_kind(declared) else {
            return false;
        };
        let source = it.source.value.as_str().unwrap_or_default();
        let (path, query) = source.split_once('?').unwrap_or((source, ""));
        let extension = path.rsplit('.').next().unwrap_or_default();
        let code = matches!(
            extension,
            "js" | "jsx" | "ts" | "tsx" | "mjs" | "cjs" | "mts" | "cts" | "json" | "css"
        );
        query == "url"
            || (query.is_empty() && !code && path.contains('.') && !extension.contains('/'))
    }

    /// The text that an expression makes, as far as the source tells from its start on.
    fn fold(&self, it: &Expression<'a>, depth: usize) -> Fold {
        let nothing = Fold::default();
        if depth > DEPTH {
            return nothing;
        }
        let join = |parts: &mut dyn Iterator<Item = Fold>| {
            let mut all = Fold {
                text: String::new(),
                complete: true,
            };
            for part in parts {
                all.text.push_str(&part.text);
                if !part.complete {
                    all.complete = false;
                    break;
                }
            }
            all
        };
        let whole = |text: &str| Fold {
            text: text.into(),
            complete: true,
        };
        match it.get_inner_expression() {
            Expression::StringLiteral(it) => whole(&it.value.display().to_string()),
            Expression::NumericLiteral(it) => whole(&it.value.to_string()),
            Expression::TemplateLiteral(it) => {
                let mut parts = it.quasis.iter().enumerate().flat_map(|(at, quasi)| {
                    let value = it.expressions.get(at).map(|e| self.fold(e, depth + 1));
                    std::iter::once(whole(&cooked(quasi))).chain(value)
                });
                join(&mut parts)
            }
            Expression::BinaryExpression(it) if it.operator == BinaryOperator::Addition => {
                let mut parts = [&it.left, &it.right]
                    .into_iter()
                    .map(|side| self.fold(side, depth + 1));
                join(&mut parts)
            }
            Expression::Identifier(it) => self
                .constant(it)
                .map_or(nothing, |value| self.fold(value, depth + 1)),
            Expression::StaticMemberExpression(it) => {
                let Expression::Identifier(object) = it.object.get_inner_expression() else {
                    return nothing;
                };
                let symbol = object
                    .reference_id
                    .get()
                    .and_then(|id| self.semantic.scoping().get_reference(id).symbol_id());
                let Some(Expression::ObjectExpression(object)) =
                    self.constant(object).map(Expression::get_inner_expression)
                else {
                    return nothing;
                };
                if symbol.is_none_or(|symbol| !self.writes(symbol).is_empty()) {
                    return nothing;
                }
                let mut value = None;
                for property in &object.properties {
                    let ObjectPropertyKind::ObjectProperty(property) = property else {
                        return nothing;
                    };
                    match name_of(&property.key) {
                        Some(name) if name == it.property.name.as_str() => {
                            value = Some(&property.value);
                        }
                        Some(_) => {}
                        None => return nothing,
                    }
                }
                value.map_or(nothing, |value| self.fold(value, depth + 1))
            }
            Expression::CallExpression(it) => {
                let Expression::StaticMemberExpression(callee) = &it.callee else {
                    return nothing;
                };
                let given = it.arguments.first().and_then(Argument::as_expression);
                match (callee.property.name.as_str(), &callee.object, given) {
                    ("join", Expression::ArrayExpression(array), Some(given)) => {
                        let between = self.fold(given, depth + 1);
                        let mut parts = array.elements.iter().enumerate().flat_map(|(at, e)| {
                            let value = e
                                .as_expression()
                                .map_or(Fold::default(), |e| self.fold(e, depth + 1));
                            let space = (at > 0).then(|| Fold {
                                text: between.text.clone(),
                                complete: between.complete,
                            });
                            space.into_iter().chain(std::iter::once(value))
                        });
                        join(&mut parts)
                    }
                    ("concat", object, _) => {
                        let first = self.fold(object, depth + 1);
                        if first.text.is_empty() && !first.complete {
                            return nothing;
                        }
                        let rest = it.arguments.iter().map(|a| {
                            a.as_expression()
                                .map_or(Fold::default(), |a| self.fold(a, depth + 1))
                        });
                        join(&mut std::iter::once(first).chain(rest))
                    }
                    _ => nothing,
                }
            }
            _ => nothing,
        }
    }

    fn is_told(&self, span: Span) -> bool {
        self.told.iter().any(|t| t.contains_inclusive(span))
    }

    /// The addresses that CSS in a text loads.
    fn css(&mut self, text: &str, span: Span, about: Span) {
        for address in css_addresses(text) {
            self.address("a style", address, about, span);
        }
    }

    fn text(&mut self, id: NodeId, it: &StringLiteral<'a>) {
        let value = it.value.display().to_string();
        let nodes = self.semantic.nodes();
        let text = match nodes.parent_kind(id) {
            AstKind::JSXAttribute(_) => decoded(&value),
            AstKind::ImportDeclaration(_)
            | AstKind::ExportAllDeclaration(_)
            | AstKind::ExportFromDeclaration(_)
            | AstKind::TSExternalModuleReference(_)
            | AstKind::TSLiteralType(_) => return,
            // Told as a whole.
            AstKind::BinaryExpression(outer) if outer.operator == BinaryOperator::Addition => {
                return self.css(&value, it.span, it.span);
            }
            _ => value,
        };
        self.css(&text, it.span, it.span);
        self.named(id, it.span, &text, true);
    }

    /// A text that is put together.
    fn composed(&mut self, id: NodeId, span: Span) {
        let nodes = self.semantic.nodes();
        if let AstKind::BinaryExpression(outer) = nodes.parent_kind(id)
            && outer.operator == BinaryOperator::Addition
        {
            return;
        }
        let folded = match nodes.kind(id) {
            AstKind::TemplateLiteral(it) => {
                let mut text = String::new();
                let mut complete = true;
                for (at, quasi) in it.quasis.iter().enumerate() {
                    text.push_str(&cooked(quasi));
                    let Some(value) = it.expressions.get(at) else {
                        break;
                    };
                    let value = self.fold(value, 1);
                    text.push_str(&value.text);
                    if !value.complete {
                        complete = false;
                        break;
                    }
                }
                Fold { text, complete }
            }
            AstKind::BinaryExpression(it) => {
                let left = self.fold(&it.left, 1);
                if left.complete {
                    let right = self.fold(&it.right, 1);
                    Fold {
                        text: left.text + &right.text,
                        complete: right.complete,
                    }
                } else {
                    left
                }
            }
            _ => return,
        };
        self.named(id, span, &folded.text, folded.complete);
    }

    /// Tells an address that goes somewhere else than into a request of this file.
    fn named(&mut self, id: NodeId, span: Span, text: &str, complete: bool) {
        let start = text.trim_start().to_ascii_lowercase();
        let schemes = ["http:", "https:", "ws:", "wss:"];
        if !schemes.iter().any(|s| start.starts_with(s)) || self.is_told(span) {
            return;
        }
        let nodes = self.semantic.nodes();
        let mut outer = nodes.parent_id(id);
        while is_wrapper(&nodes.kind(outer))
            || matches!(nodes.kind(outer), AstKind::JSXExpressionContainer(_))
        {
            outer = nodes.parent_id(outer);
        }
        // Somewhere to go to, or a name that looks like an address.
        let passive = |name: &str| {
            let name = name.to_ascii_lowercase();
            name == "href" || name == "to" || name.starts_with("xmlns")
        };
        match nodes.kind(outer) {
            AstKind::JSXAttribute(it) => {
                let name = it.name.span();
                if passive(self.slice(name)) {
                    return;
                }
            }
            AstKind::ObjectProperty(it)
                if it.key.span() == span || name_of(&it.key).is_some_and(|name| passive(&name)) =>
            {
                return;
            }
            AstKind::BinaryExpression(it) if it.operator != BinaryOperator::Addition => return,
            AstKind::SwitchCase(_) => return,
            AstKind::CallExpression(it) => {
                if let Expression::StaticMemberExpression(callee) = &it.callee
                    && matches!(
                        callee.property.name.as_str(),
                        "startsWith" | "includes" | "indexOf" | "endsWith" | "split" | "replace"
                    )
                    && it.arguments.first().is_some_and(|a| a.span() == span)
                {
                    return;
                }
            }
            _ => {}
        }
        let address = address_of(text, complete);
        // The names of the formats of XML.
        if matches!(&address, Address::Host(host, _) if host == "www.w3.org") {
            return;
        }
        let from = self.found.len();
        self.address("address", address, span, span);
        for found in &mut self.found[from..] {
            found.named = true;
        }
    }
}

/// The text of a part of a template. What Unicode does not allow in it is replaced and not left out.
fn cooked(quasi: &TemplateElement) -> String {
    match &quasi.value.cooked {
        Some(text) => text.display().to_string(),
        None => quasi.value.raw.to_string(),
    }
}
fn name_of(key: &PropertyKey) -> Option<String> {
    Some(key.static_name()?.display().to_string())
}

/// Whether an expression stands for the one inside.
fn is_wrapper(kind: &AstKind) -> bool {
    matches!(
        kind,
        AstKind::ParenthesizedExpression(_)
            | AstKind::TSAsExpression(_)
            | AstKind::TSNonNullExpression(_)
            | AstKind::TSSatisfiesExpression(_)
            | AstKind::TSTypeAssertion(_)
            | AstKind::TSInstantiationExpression(_)
            | AstKind::ChainExpression(_)
    )
}

/// Whether a browser loads the address in an attribute. The tag is empty if nobody can tell it.
fn is_loaded(tag: &str, name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    let is_component = tag.contains('.') || tag.starts_with(|c: char| c.is_ascii_uppercase());
    match name.as_str() {
        "src" | "srcset" | "poster" => true,
        "action" => matches!(tag, "" | "form"),
        "data" => matches!(tag, "" | "object"),
        "href" | "xlink:href" | "xlinkhref" => LINKED.contains(&tag),
        _ => !is_component && LOADED.contains(&name.as_str()),
    }
}

/// The addresses in the value of an attribute, which can be a list of them.
fn candidates(name: &str, text: &str, complete: bool) -> Vec<Address> {
    if !name.to_ascii_lowercase().ends_with("srcset") {
        return vec![address_of(text, complete)];
    }
    let parts: Vec<_> = text.split(',').collect();
    let last = parts.len() - 1;
    let urls = parts.iter().enumerate().filter_map(|(at, part)| {
        let part = part.trim_start();
        let url = part.split_whitespace().next()?;
        Some(address_of(
            url,
            complete || at < last || url.len() < part.len(),
        ))
    });
    let mut all: Vec<_> = urls.collect();
    if !complete && !all.contains(&Address::Unknown) {
        all.push(Address::Unknown);
    }
    all
}
