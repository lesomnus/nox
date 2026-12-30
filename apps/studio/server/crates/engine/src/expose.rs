//! Gives a component of the file one more prop, with a default so that its uses stay as they are.
//! `expose.ts` has the same rules.

use oxc::allocator::Allocator;
use oxc::ast::AstKind;
use oxc::ast::ast::*;
use oxc::ast_visit::Visit;
use oxc::parser::Parser;
use oxc::span::{GetSpan, SourceType};
use oxc::syntax::scope::ScopeFlags;

use crate::edit::{BLANKS, Change, after_on_line, apply, before_on_line, indent_of, newline};
use crate::error::EditError;
use crate::parse::{Names, Range, is_wrapper};
use crate::print::is_blank;
use crate::prop_name::{problem_with, suggestion};
use crate::style::Style;
use crate::types::{Layout, Member, Taken, Type, behind, name_in, parameters, read};
use crate::values::called;

fn cannot(why: &str) -> EditError {
    EditError::NeedsScope(format!("{why} Add the property in the source."))
}

/// Refuses a name that no new property can have.
pub fn check_prop(name: &str) -> Result<(), EditError> {
    problem_with(name).map_or(Ok(()), |problem| Err(EditError::InvalidName(problem)))
}

/// Says why a name is taken, with one like it that is not.
fn taken(why: &str, name: &str, is_taken: impl Fn(&str) -> bool) -> EditError {
    // What is inside has no other name.
    if name == "children" {
        return EditError::NameTaken(why.into());
    }
    let next = (2..)
        .map(|n| format!("{name}{n}"))
        .find(|name| !is_taken(name));
    EditError::NameTaken(format!("{why}{}", suggestion(next.as_deref())))
}

/// Whether a property only exists together with others, so that it has no type of its own.
pub fn depends_on_others(component: &str, name: &str) -> bool {
    matches!(
        (component, name),
        ("DatePicker", "defaultValue" | "value")
            | ("Form", "action" | "disabled" | "method")
            | ("LinkButton", "detail" | "inactive")
            | ("Section", "disabled")
    )
}

/// Where the elements go that become a default. It takes no room.
pub const MARK: &str = "\0";

pub struct Prop<'p> {
    pub name: &'p str,
    pub kind: Type,
    /// Its default for a line with this indentation. Without one, the code that uses it has that.
    pub value: Option<&'p dyn Fn(&str) -> String>,
    /// Whether the default needs several lines.
    pub tall: bool,
}

impl Prop<'_> {
    fn item(&self, indent: &str) -> String {
        match self.value {
            Some(value) => format!("{} = {}", self.name, value(indent)),
            None => self.name.into(),
        }
    }

    fn member(&self) -> String {
        format!("{}?: {}", self.name, self.kind.flat())
    }

    /// The same on a line of its own.
    fn member_at(&self, source: &str, style: &Style, end: &str, indent: &str) -> String {
        let layout = Layout {
            base: indent,
            unit: style.deeper(indent, source),
            newline: newline(source),
            end,
        };
        behind(&format!("{}?: ", self.name), &self.kind, layout, style)
    }
}

/// What has to change around the body of a component for it to have one more prop.
#[derive(Default)]
pub struct Added {
    pub changes: Vec<Change>,
    /// The code for its value, if that is no name of its own and has no default yet.
    pub value: Option<String>,
    /// Code that is a level deeper now.
    pub deeper: Option<Range>,
}

impl From<Vec<Change>> for Added {
    fn from(changes: Vec<Change>) -> Self {
        Self {
            changes,
            ..Self::default()
        }
    }
}

/// Every node with the place of the one around it.
#[derive(Default)]
struct Tree<'a> {
    nodes: Vec<(AstKind<'a>, usize)>,
    stack: Vec<usize>,
}

impl<'a> Visit<'a> for Tree<'a> {
    fn enter_node(&mut self, kind: AstKind<'a>) {
        let parent = self.stack.last().copied().unwrap_or_default();
        self.stack.push(self.nodes.len());
        self.nodes.push((kind, parent));
    }

    fn leave_node(&mut self, _: AstKind<'a>) {
        self.stack.pop();
    }
}

/// A name and where it is.
struct Named<'t> {
    text: &'t str,
    span: Span,
}

fn named<'t>(kind: &AstKind<'t>) -> Option<Named<'t>> {
    let (text, span) = match kind {
        AstKind::BindingIdentifier(it) => (it.name.as_str(), it.span),
        AstKind::IdentifierReference(it) => (it.name.as_str(), it.span),
        AstKind::IdentifierName(it) => (it.name.as_str(), it.span),
        AstKind::LabelIdentifier(it) => (it.name.as_str(), it.span),
        AstKind::JSXIdentifier(it) => (it.name.as_str(), it.span),
        _ => return None,
    };
    Some(Named { text, span })
}

/// The function of a component.
struct Component<'a> {
    kind: AstKind<'a>,
    name: Option<&'a str>,
    /// A declaration, and not a value.
    declared: bool,
    /// `memo(…)` or `forwardRef(…)`.
    call: Option<&'a CallExpression<'a>>,
    /// It gets a ref as well.
    forwards: bool,
    /// The type of its properties, if that is not next to them.
    given: Option<&'a TSType<'a>>,
}

impl<'a> Component<'a> {
    fn params(&self) -> Option<&'a FormalParameters<'a>> {
        match self.kind {
            AstKind::Function(it) => Some(&it.params),
            AstKind::ArrowFunctionExpression(it) => Some(&it.params),
            _ => None,
        }
    }

    /// The name of its first parameter, if that has all of the properties.
    fn whole(&self) -> Option<&'a str> {
        match &self.params()?.items.first()?.pattern {
            BindingPattern::BindingIdentifier(it) => Some(it.name.as_str()),
            _ => None,
        }
    }

    fn has_this(&self) -> bool {
        matches!(self.kind, AstKind::Function(it) if it.this_param.is_some())
    }

    fn is_generic(&self) -> bool {
        match self.kind {
            AstKind::Function(it) => it.type_parameters.is_some(),
            AstKind::ArrowFunctionExpression(it) => it.type_parameters.is_some(),
            _ => false,
        }
    }

    /// Where the body starts, and whether it is a block.
    fn body(&self) -> (usize, bool) {
        let (start, is_block) = match self.kind {
            AstKind::Function(it) => (it.body.as_ref().map(|b| b.span.start), true),
            AstKind::ArrowFunctionExpression(it) => (
                Some(it.body.span().start),
                matches!(it.body, ArrowFunctionBody::FunctionBody(_)),
            ),
            _ => (None, true),
        };
        (start.unwrap_or_default() as usize, is_block)
    }

    /// Where the code in front of the parameters starts, after the name.
    fn head(&self) -> usize {
        match self.kind {
            AstKind::Function(it) => it.id.as_ref().map_or(it.span.start, |id| id.span.end),
            _ => self.kind.span().start,
        }
        .try_into()
        .unwrap_or_default()
    }

    fn takes(&self, name: &str) -> bool {
        let mut names = Names::default();
        match self.kind {
            AstKind::Function(it) => names.visit_function(it, ScopeFlags::Function),
            AstKind::ArrowFunctionExpression(it) => names.visit_arrow_function_expression(it),
            _ => {}
        }
        names.0.contains(name)
    }
}

fn is_capital(name: &str) -> bool {
    name.starts_with(|c: char| c.is_ascii_uppercase())
}

/// The first line of a type up to what it takes.
fn title(text: &str) -> &str {
    text.split(['\r', '\n', '<']).next().unwrap_or_default()
}

/// Where a member goes: between the braces of a type, or into new ones behind it.
struct Members<'t> {
    range: Range,
    nodes: &'t [TSSignature<'t>],
    kind: Form,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Form {
    Inline,
    Joined,
    Alias,
    Interface,
}

/// A type that the file declares.
#[derive(Clone, Copy)]
enum Declared<'a> {
    Alias(&'a TSTypeAliasDeclaration<'a>),
    Interface(&'a TSInterfaceDeclaration<'a>),
}

/// The parts of a list between braces, and how they are apart.
struct List<'l> {
    range: Range,
    items: Vec<Range>,
    /// Between two items, on one line and on lines of their own.
    sign: &'l str,
    apart: &'l str,
    /// After the last one, if each has a line.
    last: &'l str,
}

impl List<'_> {
    fn is_broken(&self, source: &str) -> bool {
        let end = self.items.first().map_or(self.range.end, |r| r.start);
        let start = self.range.start;
        Range { start, end }.of(source).contains('\n')
    }

    fn is_plain(&self, source: &str) -> bool {
        let text = self.range.of(source);
        !text.contains("//") && !text.contains("/*")
    }

    /// Its text with changes in it.
    fn flat(&self, source: &str, changes: &[Change]) -> String {
        let text = apply(source, changes);
        let end = text.len() - (source.len() - self.range.end);
        text[self.range.start..end].into()
    }

    /// Gives every item of a list on one line a line of its own, with a new one before `at`.
    fn spread(&self, source: &str, text: &str, at: usize, indent: &str, unit: &str) -> Vec<Change> {
        let newline = newline(source);
        let line = format!("{newline}{indent}{unit}");
        let (apart, last) = (self.apart, self.last);
        let mut start = self.range.start + 1;
        let mut changes = Vec::new();
        for (index, item) in self.items.iter().enumerate() {
            let before = if index > 0 { apart } else { "" };
            let new = if index == at {
                format!("{text}{apart}{line}")
            } else {
                String::new()
            };
            changes.push(Change {
                range: Range {
                    start,
                    end: item.start,
                },
                text: format!("{before}{line}{new}"),
            });
            start = item.end;
        }
        let tail = if at < self.items.len() {
            String::new()
        } else if self.items.is_empty() {
            format!("{line}{text}")
        } else {
            format!("{apart}{line}{text}")
        };
        changes.push(Change {
            range: Range {
                start,
                end: self.range.end - 1,
            },
            text: format!("{tail}{last}{newline}{indent}"),
        });
        changes
    }

    /// Adds a line to a list that has one for every item.
    fn add_line(&self, source: &str, text: &str, at: usize) -> Vec<Change> {
        let newline = newline(source);
        let (apart, last) = (self.apart, self.last);
        if let Some(item) = self.items.get(at) {
            let line = format!("{newline}{}", indent_of(source, item.start));
            return vec![Change::insert(item.start, format!("{text}{apart}{line}"))];
        }
        let Some(item) = self.items.last() else {
            return Vec::new();
        };
        let end = item.end;
        let line = format!("{newline}{}{text}", indent_of(source, item.start));
        let rest = after_on_line(source, end);
        let rest = rest.strip_suffix('\r').unwrap_or(rest);
        let trimmed = rest.trim_start_matches(BLANKS);
        let sign = trimmed.get(..1).filter(|s| matches!(*s, "," | ";"));
        let signed = sign.map_or(0, |sign| rest.len() - trimmed.len() + sign.len());
        // A comment at the end of the line stays with what it is about.
        let after = rest[signed..].trim_start_matches(BLANKS);
        let free = after.is_empty()
            || after.starts_with("//")
            || (after.strip_prefix("/*"))
                .and_then(|comment| comment.split_once("*/"))
                .is_some_and(|(_, tail)| tail.trim_start_matches(BLANKS).is_empty());
        let to = end + if free { rest.len() } else { signed };
        let tail = format!("{line}{}", sign.unwrap_or(last));
        // Members can do without a sign on lines of their own.
        if sign.is_some() || apart.is_empty() {
            return vec![Change::insert(to, tail)];
        }
        if to == end {
            return vec![Change::insert(end, format!("{apart}{tail}"))];
        }
        vec![Change::insert(end, apart.into()), Change::insert(to, tail)]
    }

    /// Adds an item to a list on one line.
    fn add_item(&self, text: &str, at: usize, pad: &str) -> Vec<Change> {
        let sign = self.sign;
        if let Some(item) = self.items.get(at) {
            return vec![Change::insert(item.start, format!("{text}{sign} "))];
        }
        if let Some(item) = self.items.last() {
            return vec![Change::insert(item.end, format!("{sign} {text}"))];
        }
        vec![Change {
            range: Range {
                start: self.range.start + 1,
                end: self.range.end - 1,
            },
            text: format!("{pad}{text}{pad}"),
        }]
    }

    /// Adds an item, with lines of its own for what is in the list or without. `text` gets the
    /// indentation of the line of the item.
    fn add(
        &self,
        source: &str,
        style: &Style,
        text: &dyn Fn(&str) -> String,
        at: usize,
        lines: bool,
    ) -> Vec<Change> {
        if let (true, Some(first)) = (self.is_broken(source), self.items.first()) {
            return self.add_line(source, &text(indent_of(source, first.start)), at);
        }
        if !lines {
            return self.add_item(&text(""), at, style.pad);
        }
        let indent = indent_of(source, self.range.start);
        let unit = style.deeper(indent, source);
        let text = text(&format!("{indent}{unit}"));
        self.spread(source, &text, at, indent, unit)
    }
}

/// A component of a file that is about to get a prop.
pub struct Target<'a, 's> {
    source: &'s str,
    tree: Tree<'a>,
    component: Component<'a>,
}

/// Looks for the component around the element that starts at `at`.
pub fn component_around<T>(
    source: &str,
    at: usize,
    then: impl FnOnce(&Target) -> Result<T, EditError>,
) -> Result<T, EditError> {
    let allocator = Allocator::default();
    let program = Parser::new(&allocator, source, SourceType::tsx())
        .parse()
        .program;
    let mut tree = Tree::default();
    tree.visit_program(&program);
    let component = tree.component(at)?;
    then(&Target {
        source,
        tree,
        component,
    })
}

impl<'a> Tree<'a> {
    fn around(&self, index: usize) -> (usize, AstKind<'a>) {
        let mut at = self.nodes[index].1;
        while matches!(self.nodes[at].0, AstKind::ParenthesizedExpression(_)) {
            at = self.nodes[at].1;
        }
        (at, self.nodes[at].0)
    }

    fn component(&self, at: usize) -> Result<Component<'a>, EditError> {
        let holds = |kind: &AstKind| Range::from(kind.span()).contains(at);
        // From the inside out.
        for (index, (kind, _)) in self.nodes.iter().enumerate().rev() {
            if !holds(kind) {
                continue;
            }
            match kind {
                AstKind::Class(_) => return Err(cannot("This component is a class.")),
                AstKind::Function(it) if it.r#type == FunctionType::FunctionDeclaration => {
                    let name = it.id.as_ref().map(|id| id.name.as_str());
                    let (_, outer) = self.around(index);
                    if name.is_some_and(is_capital)
                        || matches!(outer, AstKind::ExportDefaultDeclaration(_))
                    {
                        return Ok(Component {
                            kind: *kind,
                            name,
                            declared: true,
                            call: None,
                            forwards: false,
                            given: None,
                        });
                    }
                    continue;
                }
                AstKind::Function(_) | AstKind::ArrowFunctionExpression(_) => {}
                _ => continue,
            }
            let own = match kind {
                AstKind::Function(it) => it.id.as_ref().map(|id| id.name.as_str()),
                _ => None,
            };
            let mut found = Component {
                kind: *kind,
                name: own.or_else(|| self.variable(index)),
                declared: false,
                call: None,
                forwards: false,
                given: None,
            };
            let (mut place, mut outer) = self.around(index);
            while let AstKind::CallExpression(call) = outer {
                let name = called(&call.callee).filter(|_| is_wrapper(&call.callee));
                let Some(name) = name else {
                    break;
                };
                found.wrap(name, call)?;
                (place, outer) = self.around(place);
            }
            match outer {
                AstKind::ExportDefaultDeclaration(_) | AstKind::TSExportAssignment(_) => {
                    return Ok(found);
                }
                AstKind::VariableDeclarator(it) if matches!(&it.id, BindingPattern::BindingIdentifier(id) if is_capital(&id.name)) =>
                {
                    if let Some(kind) = &it.type_annotation {
                        let given =
                            props_of(&kind.type_annotation).filter(|_| found.call.is_none());
                        let given = given.ok_or_else(|| {
                            cannot("The type of this component is next to its name.")
                        })?;
                        found.given = Some(given);
                    }
                    return Ok(found);
                }
                _ if found.call.is_some() && own.is_some_and(is_capital) => return Ok(found),
                _ => {}
            }
        }
        Err(cannot("Studio does not find the component of this layer."))
    }

    /// The variable that has a function, whatever is around that.
    fn variable(&self, index: usize) -> Option<&'a str> {
        let (mut place, mut outer) = self.around(index);
        while matches!(outer, AstKind::CallExpression(_)) {
            (place, outer) = self.around(place);
        }
        match outer {
            AstKind::VariableDeclarator(it) => match &it.id {
                BindingPattern::BindingIdentifier(id) => Some(id.name.as_str()),
                _ => None,
            },
            _ => None,
        }
    }

    /// The names of a kind, each with what is around it.
    fn all<'t>(&'t self, name: &'t str) -> impl Iterator<Item = (AstKind<'a>, AstKind<'a>, Span)> {
        self.nodes.iter().filter_map(move |(kind, parent)| {
            let found = named(kind).filter(|it| it.text == name)?;
            Some((*kind, self.nodes[*parent].0, found.span))
        })
    }

    /// Whether a statement of the file has this node.
    fn is_top(&self, parent: usize) -> bool {
        match self.nodes[parent].0 {
            AstKind::Program(_) => true,
            AstKind::ExportDeclaration(_) | AstKind::ExportDefaultDeclaration(_) => {
                matches!(self.nodes[self.nodes[parent].1].0, AstKind::Program(_))
            }
            _ => false,
        }
    }
}

impl<'a> Component<'a> {
    /// Takes note of a call around it.
    fn wrap(&mut self, name: &str, call: &'a CallExpression<'a>) -> Result<(), EditError> {
        if !matches!(name, "memo" | "forwardRef") {
            return Err(cannot(&format!("This component is made with {name}.")));
        }
        if call.arguments.len() > 1 {
            return Err(cannot(&format!(
                "The second argument of {name} decides which properties matter."
            )));
        }
        let is_memo = name == "memo";
        self.forwards |= !is_memo;
        let given = call.type_arguments.iter().flat_map(|t| &t.params);
        let given: Vec<&'a TSType<'a>> = given.collect();
        if !given.is_empty() {
            let own = given.get(usize::from(!is_memo)).copied();
            if self.given.is_some() || own.is_none() || (is_memo && given.len() > 1) {
                return Err(cannot(&format!(
                    "Studio does not know what the types of {name} say."
                )));
            }
            self.given = own;
        }
        self.call = self.call.or(Some(call));
        Ok(())
    }

    /// Where the parentheses around the parameters start and end.
    fn parentheses(&self, source: &str) -> Option<Range> {
        let params = self.params()?;
        let from = self.head();
        let to = (params.items.first()).map_or(self.body().0, |it| it.span.start as usize);
        let start = from + source.get(from..to)?.find('(')?;
        let last = params.items.last().map_or(start, |it| {
            let kind = it.type_annotation.as_ref().map(|t| t.span.end);
            kind.unwrap_or_default().max(it.span.end) as usize
        });
        let end = last + source.get(last..)?.find(')')? + 1;
        (!self.is_generic()).then_some(Range { start, end })
    }
}

/// What a type such as `FC<Props>` says about the properties.
fn props_of<'a>(kind: &'a TSType<'a>) -> Option<&'a TSType<'a>> {
    let TSType::TSTypeReference(it) = kind else {
        return None;
    };
    let name = match &it.type_name {
        TSTypeName::IdentifierReference(id) => id.name.as_str(),
        TSTypeName::QualifiedName(name) => name.right.name.as_str(),
        TSTypeName::ThisExpression(_) => return None,
    };
    let of = it.type_arguments.as_ref()?;
    (of.params.first()).filter(|_| matches!(name, "FC" | "FunctionComponent"))
}

/// Whether a name says nothing about how a component is called.
fn says_nothing(kind: AstKind, parent: AstKind) -> bool {
    match parent {
        AstKind::JSXOpeningElement(_)
        | AstKind::JSXClosingElement(_)
        | AstKind::JSXMemberExpression(_)
        | AstKind::JSXAttribute(_)
        | AstKind::ExportSpecifier(_)
        | AstKind::ExportDefaultDeclaration(_)
        | AstKind::StaticMemberExpression(_) => true,
        AstKind::ObjectProperty(it) => it.shorthand || matches!(kind, AstKind::IdentifierName(_)),
        AstKind::BindingProperty(it) if !it.shorthand => {
            matches!(kind, AstKind::BindingIdentifier(_))
        }
        AstKind::ImportSpecifier(it) => {
            matches!(kind, AstKind::BindingIdentifier(_)) || it.imported.span() == it.local.span
        }
        AstKind::CallExpression(it) => {
            called(&it.callee) == Some("memo")
                && (it.arguments.first()).is_some_and(|first| first.span() == kind.span())
        }
        AstKind::TSQualifiedName(_) => false,
        _ => matches!(
            kind,
            AstKind::BindingIdentifier(_) | AstKind::IdentifierName(_)
        ),
    }
}

impl<'a> Target<'a, '_> {
    /// Where the body of the component starts.
    pub fn body(&self) -> usize {
        self.component.body().0
    }

    /// How the file calls a type of React.
    pub fn react_type(&self, name: &str) -> Result<String, EditError> {
        let mut whole = None;
        for (kind, _) in &self.tree.nodes {
            let AstKind::ImportDeclaration(it) = kind else {
                continue;
            };
            if it.source.value != "react" {
                continue;
            }
            for specifier in it.specifiers.iter().flatten() {
                match specifier {
                    ImportDeclarationSpecifier::ImportSpecifier(it) => {
                        if it.imported.name() == name {
                            return Ok(it.local.name.to_string());
                        }
                    }
                    ImportDeclarationSpecifier::ImportDefaultSpecifier(it) => {
                        whole = whole.or(Some(it.local.name.as_str()));
                    }
                    ImportDeclarationSpecifier::ImportNamespaceSpecifier(it) => {
                        whole = whole.or(Some(it.local.name.as_str()));
                    }
                }
            }
        }
        // The types of React have a global name as well.
        let other = |(_, parent, span): (AstKind, AstKind, Span)| !matches!(parent, AstKind::TSQualifiedName(it) if it.span.start == span.start);
        if whole.is_none() && self.tree.all("React").any(other) {
            return Err(cannot("React is something else in this file."));
        }
        Ok(format!("{}.{name}", whole.unwrap_or("React")))
    }

    /// What the file calls by a name, if it is a type that is written here.
    fn declared(
        &self,
        name: Option<&str>,
        text: &str,
        takes: bool,
    ) -> Result<Declared<'a>, EditError> {
        let text = title(text);
        let mut own = self.tree.nodes.iter().filter_map(|(kind, parent)| {
            let (id, found) = match kind {
                AstKind::TSInterfaceDeclaration(it) => (&it.id, Declared::Interface(it)),
                AstKind::TSTypeAliasDeclaration(it) => (&it.id, Declared::Alias(it)),
                _ => return None,
            };
            (Some(id.name.as_str()) == name && self.tree.is_top(*parent)).then_some(found)
        });
        let Some(only) = own.next() else {
            let first = text.split('.').next().unwrap_or_default();
            let is_imported = self.tree.nodes.iter().any(|(kind, _)| {
                matches!(kind, AstKind::ImportDeclaration(it)
                    if self.tree.all(first).any(|(.., span)| it.span.contains_inclusive(span)))
            });
            return Err(cannot(&if is_imported && !takes {
                format!("{text} comes from another file, so Studio cannot see what it has.")
            } else {
                format!("Studio cannot tell what {text} has.")
            }));
        };
        if own.next().is_some() {
            return Err(cannot(&format!("The file declares {text} more than once.")));
        }
        let is_generic = match only {
            Declared::Alias(it) => it.type_parameters.is_some(),
            Declared::Interface(it) => it.type_parameters.is_some(),
        };
        if is_generic || takes {
            return Err(cannot(&format!("{text} takes types of its own.")));
        }
        Ok(only)
    }

    fn referred(&self, it: &TSTypeReference) -> Result<Declared<'a>, EditError> {
        let name = match &it.type_name {
            TSTypeName::IdentifierReference(id) => Some(id.name.as_str()),
            _ => None,
        };
        let text = Range::from(it.type_name.span()).of(self.source);
        self.declared(name, text, it.type_arguments.is_some())
    }

    /// The names that a type of props has, all the way down.
    fn names_in(
        &self,
        kind: &'a TSType<'a>,
        depth: usize,
        names: &mut Vec<String>,
    ) -> Result<(), EditError> {
        if depth > 8 {
            return Err(unknown_names());
        }
        match kind {
            TSType::TSParenthesizedType(it) => self.names_in(&it.type_annotation, depth, names),
            TSType::TSTypeLiteral(it) => own_names(&it.members, names),
            TSType::TSIntersectionType(it) => {
                (it.types.iter()).try_for_each(|t| self.names_in(t, depth + 1, names))
            }
            TSType::TSTypeReference(it) => self.names_of(self.referred(it)?, depth, names),
            _ => {
                let text = title(Range::from(kind.span()).of(self.source));
                Err(cannot(&format!("Studio cannot tell what {text} has.")))
            }
        }
    }

    fn names_of(
        &self,
        found: Declared<'a>,
        depth: usize,
        names: &mut Vec<String>,
    ) -> Result<(), EditError> {
        if depth > 8 {
            return Err(unknown_names());
        }
        let it = match found {
            Declared::Alias(it) => return self.names_in(&it.type_annotation, depth + 1, names),
            Declared::Interface(it) => it,
        };
        own_names(&it.body.body, names)?;
        for other in &it.extends {
            let name = match &other.type_name {
                TSTypeName::IdentifierReference(id) => Some(id.name.as_str()),
                _ => None,
            };
            let text = Range::from(other.type_name.span()).of(self.source);
            let found = self.declared(name, text, other.type_arguments.is_some())?;
            self.names_of(found, depth + 1, names)?;
        }
        Ok(())
    }

    /// Where a type of props has room for another member, or nothing if that goes behind it.
    fn members(&self, kind: &'a TSType<'a>) -> Result<Option<Members<'a>>, EditError> {
        let literal = |it: &'a TSTypeLiteral<'a>, kind| Members {
            range: it.span.into(),
            nodes: &it.members,
            kind,
        };
        let part = |kind: &'a TSType<'a>| match kind {
            TSType::TSIntersectionType(it) => it.types.iter().find_map(|t| match t {
                TSType::TSTypeLiteral(it) => Some(&**it),
                _ => None,
            }),
            _ => None,
        };
        if let TSType::TSTypeLiteral(it) = kind {
            return Ok(Some(literal(it, Form::Inline)));
        }
        if let Some(it) = part(kind) {
            return Ok(Some(literal(it, Form::Joined)));
        }
        let TSType::TSTypeReference(it) = kind else {
            return Ok(None);
        };
        let own = self.referred(it)?;
        let name = match own {
            Declared::Alias(it) => it.id.name.as_str(),
            Declared::Interface(it) => it.id.name.as_str(),
        };
        let uses = self.tree.all(name);
        let uses = uses.filter(|(_, parent, _)| !matches!(parent, AstKind::ExportSpecifier(_)));
        // The others that use it stay as they are.
        if uses.count() > 2 {
            return Ok(None);
        }
        Ok(match own {
            Declared::Alias(it) => match &it.type_annotation {
                TSType::TSTypeLiteral(it) => Some(literal(it, Form::Alias)),
                kind => part(kind).map(|it| literal(it, Form::Alias)),
            },
            Declared::Interface(it) => Some(Members {
                range: it.body.span.into(),
                nodes: &it.body.body,
                kind: Form::Interface,
            }),
        })
    }

    /// What is on the line of the body behind a place, up to where it can break.
    fn tail_from(&self, at: usize) -> String {
        let (body, is_block) = self.component.body();
        let open = if is_block { "{" } else { "(" };
        let tail = Range {
            start: at,
            end: body,
        };
        let tail = format!("{}{open}", tail.of(self.source));
        let tail = tail.split('\n').next().unwrap_or_default();
        tail.strip_suffix('\r').unwrap_or(tail).into()
    }

    fn end_of(&self, at: usize) -> &str {
        let rest = after_on_line(self.source, at);
        rest.strip_suffix('\r').unwrap_or(rest)
    }

    fn fits(&self, style: &Style, at: usize, head: &str, tail: &str) -> bool {
        let before = before_on_line(self.source, at);
        let line = format!("{before}{}{tail}", head.replacen(MARK, "", 1));
        style.columns(&line) <= style.width
    }

    /// Whether the properties have no names of their own in front of the body, or not only there.
    pub fn is_apart(&self) -> bool {
        let component = &self.component;
        component.call.is_some() || component.given.is_some() || component.whole().is_some()
    }

    /// Whether the component uses its properties as a whole.
    fn uses_whole(&self, whole: &str, param: Span) -> bool {
        let own = self.component.kind.span();
        self.tree.all(whole).any(|(kind, parent, span)| {
            let is_use = matches!(
                kind,
                AstKind::BindingIdentifier(_) | AstKind::IdentifierReference(_)
            );
            let is_part = match parent {
                AstKind::StaticMemberExpression(_) | AstKind::JSXMemberExpression(_) => true,
                AstKind::VariableDeclarator(it) => {
                    matches!(&it.id, BindingPattern::ObjectPattern(it) if it.rest.is_none())
                }
                _ => false,
            };
            own.contains_inclusive(span) && is_use && span.start != param.start && !is_part
        })
    }

    /// What has to change around the body of the component for it to have one more prop. `end` goes
    /// after the statements of the file.
    pub fn add_prop(&self, prop: &Prop, style: &Style, end: &str) -> Result<Added, EditError> {
        let unable = || cannot("Studio cannot add to the parameters of this component.");
        let (component, name) = (&self.component, prop.name);
        let params = component.params().ok_or_else(unable)?;
        let count = params.items.len() + usize::from(params.rest.is_some());
        if component.has_this() || count > 1 + usize::from(component.forwards) {
            return Err(cannot("This component takes more than its properties."));
        }
        let param = params.items.first();
        let whole = component.whole();
        let pattern = match param.map(|it| &it.pattern) {
            Some(BindingPattern::ObjectPattern(it)) => Some(&**it),
            Some(_) if whole.is_none() => return Err(unable()),
            None if params.rest.is_some() => return Err(unable()),
            _ => None,
        };
        if whole.is_none() && component.takes(name) {
            let mut own = pattern.iter().flat_map(|it| &it.properties);
            let why = if own.any(|it| name_in(&it.key).as_deref() == Some(name)) {
                format!("This component has {name} already.")
            } else {
                format!("{name} already means something else in this component.")
            };
            return Err(taken(&why, name, |name| component.takes(name)));
        }
        let is_signature = |kind: &AstKind| {
            matches!(kind, AstKind::Function(it)
                if matches!(
                    it.r#type,
                    FunctionType::FunctionDeclaration | FunctionType::TSDeclareFunction
                ) && it.span != component.kind.span()
                    && it.id.as_ref().map(|id| id.name.as_str()) == component.name)
        };
        if component.declared
            && component.name.is_some()
            && self.tree.nodes.iter().any(|(kind, _)| is_signature(kind))
        {
            return Err(cannot("This component has several signatures."));
        }
        let near = param.and_then(|it| it.type_annotation.as_ref());
        let near = near.map(|it| &it.type_annotation);
        if param.is_none() && component.call.is_none() && component.given.is_none() {
            return self.first_prop(prop, style, end).map(Added::from);
        }
        if param.is_some_and(|it| it.initializer.is_some()) {
            return Err(cannot(
                "The properties of this component have a default as a whole.",
            ));
        }
        if near.is_some() && component.given.is_some() {
            return Err(cannot("The type of the properties is there twice."));
        }
        let kind = near.or(component.given);
        if param.is_some() && kind.is_none() {
            return Err(cannot("The properties of this component have no type."));
        }
        let mut names = Vec::new();
        if let Some(kind) = kind {
            self.names_in(kind, 0, &mut names)?;
        }
        let has = |name: &str| names.iter().any(|own| own == name);
        if has(name) {
            let why = format!("This component has {name} already.");
            return Err(taken(&why, name, has));
        }
        let members = match kind {
            Some(kind) => self.members(kind)?,
            None => None,
        };
        if let (Some(whole), Some(param)) = (whole, param)
            && self.uses_whole(whole, param.span)
        {
            return Err(cannot(&format!(
                "Code uses {whole} as a whole, which would have the new property as well."
            )));
        }
        let next = Next {
            target: self,
            prop,
            style,
            end,
            pattern,
            near: near.is_some(),
            kind,
            types: members.as_ref().map(|it| self.list_of(it, end)),
            form: members.map(|it| it.kind),
        };
        next.add(whole)
    }

    fn list_of<'e>(&self, members: &Members, end: &'e str) -> List<'e> {
        let item = |it: &TSSignature| {
            let range = Range::from(it.span());
            let has_sign = range.of(self.source).ends_with([',', ';']);
            Range {
                start: range.start,
                end: range.end - usize::from(has_sign),
            }
        };
        List {
            range: members.range,
            items: members.nodes.iter().map(item).collect(),
            sign: ";",
            apart: end,
            last: end,
        }
    }

    /// The first parameter of a component.
    fn first_prop(&self, prop: &Prop, style: &Style, end: &str) -> Result<Vec<Change>, EditError> {
        let component = &self.component;
        if let Some(own) = component.name
            && (self.tree.all(own)).any(|(kind, parent, _)| !says_nothing(kind, parent))
        {
            return Err(cannot(&format!("Code uses {own} without properties.")));
        }
        let head = Range {
            start: component.head(),
            end: component.body().0,
        };
        let text = head.of(self.source);
        let range = text.find(['(', ')']).and_then(|open| {
            let inner = text[open..].strip_prefix('(')?;
            let blank = inner.len() - inner.trim_start_matches([' ', '\t', '\r', '\n']).len();
            let start = head.start + open + 1;
            inner[blank..].starts_with(')').then_some(Range {
                start,
                end: start + blank,
            })
        });
        let range = range
            .filter(|_| !component.is_generic())
            .ok_or_else(|| cannot("Studio cannot add to the parameters of this component."))?;
        let (pad, comma) = (style.pad, style.comma);
        let indent = indent_of(self.source, range.start);
        let (item, member) = (prop.item(indent), prop.member());
        let short = format!("{{{pad}{item}{pad}}}: {{{pad}{member}{pad}}}");
        if !prop.tall && self.fits(style, range.start, &short, &self.tail_from(range.end)) {
            return Ok(vec![Change { range, text: short }]);
        }
        let newline = newline(self.source);
        let inside = format!("{indent}{}", style.deeper(indent, self.source));
        let item = prop.item(&inside);
        let member = prop.member_at(self.source, style, end, &inside);
        let text = format!(
            "{{{newline}{inside}{item}{comma}{newline}{indent}}}: \
             {{{newline}{inside}{member}{end}{newline}{indent}}}"
        );
        Ok(vec![Change { range, text }])
    }
}

fn unknown_names() -> EditError {
    cannot("Studio cannot tell the names of all properties.")
}

fn own_names(members: &[TSSignature], names: &mut Vec<String>) -> Result<(), EditError> {
    for member in members {
        let name = match member {
            TSSignature::TSPropertySignature(it) => name_in(&it.key),
            TSSignature::TSMethodSignature(it) => name_in(&it.key),
            _ => None,
        };
        names.push(name.ok_or_else(unknown_names)?);
    }
    Ok(())
}

/// A type of props with one more member.
fn with(known: Type, next: Member) -> Type {
    match known {
        Type::Object(mut members) => {
            members.push(next);
            Type::Object(members)
        }
        Type::Text { parts, .. } if !parts.is_empty() => {
            let mut parts = parts;
            match parts.iter().position(|t| matches!(t, Type::Object(_))) {
                Some(at) => {
                    let own = std::mem::replace(&mut parts[at], Type::Union(Vec::new()));
                    parts[at] = with(own, next);
                }
                None => parts.push(Type::Object(vec![next])),
            }
            Type::Both(parts)
        }
        known => Type::Both(vec![known, Type::Object(vec![next])]),
    }
}

/// One more prop next to others.
struct Next<'n, 'a, 's> {
    target: &'n Target<'a, 's>,
    prop: &'n Prop<'n>,
    style: &'n Style,
    end: &'n str,
    pattern: Option<&'n ObjectPattern<'n>>,
    /// Whether the type is next to the properties.
    near: bool,
    kind: Option<&'a TSType<'a>>,
    /// The members of the type, if one more goes there.
    types: Option<List<'n>>,
    form: Option<Form>,
}

impl Next<'_, '_, '_> {
    fn member_at(&self, indent: &str) -> String {
        (self.prop).member_at(self.target.source, self.style, self.end, indent)
    }

    /// The type with the member on one line.
    fn typed_flat(&self, types: &List) -> String {
        let added = types.add_item(&self.prop.member(), types.items.len(), self.style.pad);
        types.flat(self.target.source, &added)
    }

    /// Adds the member between the braces of a type.
    fn extended(&self, types: &List, wide: bool, lines: bool) -> Vec<Change> {
        let text = |indent: &str| {
            if wide {
                self.member_at(indent)
            } else {
                self.prop.member()
            }
        };
        let source = self.target.source;
        types.add(source, self.style, &text, types.items.len(), lines)
    }

    /// The change of a type that does not decide about anything else.
    fn typed(&self, tail: &str) -> Vec<Change> {
        let Self { target, style, .. } = self;
        let source = target.source;
        let Some(types) = &self.types else {
            let at = self.kind.map_or(0, |it| it.span().end as usize);
            let pad = style.pad;
            let short = format!(" & {{{pad}{}{pad}}}", self.prop.member());
            if target.fits(style, at, &short, tail) {
                return vec![Change::insert(at, short)];
            }
            let indent = indent_of(source, at);
            let newline = newline(source);
            let inside = format!("{indent}{}", style.deeper(indent, source));
            let member = self.member_at(&inside);
            let text = format!(
                " & {{{newline}{inside}{member}{}{newline}{indent}}}",
                self.end
            );
            return vec![Change::insert(at, text)];
        };
        let lines = if self.form == Some(Form::Interface) {
            types.items.is_empty()
        } else {
            types.is_plain(source)
                && !target.fits(style, types.range.start, &self.typed_flat(types), tail)
        };
        self.extended(types, lines || types.is_broken(source), lines)
    }

    fn add(&self, whole: Option<&str>) -> Result<Added, EditError> {
        let Self { target, style, .. } = self;
        let source = target.source;
        let is_apart = matches!(self.form, Some(Form::Alias | Form::Interface));
        let taken = self.pattern.map(|pattern| {
            let rest = pattern.rest.as_ref().map(|it| Range::from(it.span));
            let items = pattern.properties.iter().map(|it| it.span.into());
            List {
                range: pattern.span.into(),
                items: items.chain(rest).collect(),
                sign: ",",
                apart: ",",
                // Nothing can follow the rest.
                last: if rest.is_none() { style.comma } else { "" },
            }
        });
        let is_old = |taken: &&List| {
            taken.is_broken(source)
                || (target.component.call.is_none()
                    && (is_apart || self.form == Some(Form::Inline)))
        };
        let place = self.pattern.map_or(0, |it| it.properties.len());
        let Some(taken) = taken.as_ref().filter(is_old) else {
            let value = whole.map(|whole| format!("{whole}.{}", self.prop.name));
            let changes = match &self.types {
                Some(types) if is_apart => self.typed(target.end_of(types.range.end)),
                _ => Vec::new(),
            };
            // Only the type changes, and that is somewhere else.
            if whole.is_some() && is_apart {
                return Ok(Added {
                    changes,
                    value,
                    deeper: None,
                });
            }
            let mut added = self.reprint(whole, is_apart)?;
            added.changes.extend(changes);
            added.value = value;
            return Ok(added);
        };

        let start = taken.range.start;
        let indent = indent_of(source, start);
        let types = self.types.as_ref();
        let inline = types.filter(|_| self.form == Some(Form::Inline) && self.near);
        let item = self.prop.item(indent);
        let mut short = taken.flat(source, &taken.add_item(&item, place, style.pad));
        if let Some(types) = inline {
            let between = Range {
                start: taken.range.end,
                end: types.range.start,
            };
            short = short + between.of(source) + &self.typed_flat(types);
        }
        let to = inline.unwrap_or(taken).range.end;
        let one_line = !self.prop.tall && target.fits(style, start, &short, &target.tail_from(to));
        let is_tall = taken.is_broken(source) || inline.is_some_and(|it| it.is_broken(source));
        let is_plain = taken.is_plain(source) && inline.is_none_or(|it| it.is_plain(source));
        let wide = is_tall || (!one_line && is_plain);
        let text = |inner: &str| self.prop.item(if wide { inner } else { indent });
        let mut changes = taken.add(source, style, &text, place, wide);
        if let Some(types) = inline {
            changes.extend(self.extended(types, wide, wide));
            return Ok(changes.into());
        }
        let stop = match (types, self.kind) {
            (Some(types), _) => types.range.end,
            (None, Some(kind)) => kind.span().end as usize,
            (None, None) => 0,
        };
        let tail = if self.near && !is_apart {
            target.tail_from(stop)
        } else {
            target.end_of(stop).into()
        };
        changes.extend(self.typed(&tail));
        Ok(changes.into())
    }

    /// The parameters as a whole, the way Prettier writes them.
    fn reprint(&self, whole: Option<&str>, is_apart: bool) -> Result<Added, EditError> {
        let unable = || cannot("Studio cannot add to the parameters of this component.");
        let Self {
            target,
            prop,
            style,
            end,
            ..
        } = self;
        let (source, component) = (target.source, &target.component);
        let params = component.params().ok_or_else(unable)?;
        let is_odd = |it: &FormalParameter| it.initializer.is_some() || it.optional;
        let range = component.parentheses(source).ok_or_else(unable)?;
        if params.rest.is_some() || params.items.iter().any(is_odd) {
            return Err(unable());
        }
        let own = range.of(source);
        if own.contains("//") || own.contains("/*") {
            return Err(cannot(
                "There are comments among the parameters of this component.",
            ));
        }
        let indent = indent_of(source, range.start);
        let unit = style.deeper(indent, source);
        let newline = newline(source);
        let next = Member {
            name: Some(prop.name.into()),
            key: prop.name.into(),
            optional: true,
            kind: Some(prop.kind.clone()),
            from: None,
        };
        let known = self.kind.map(|kind| read(kind, source));
        let kind = match known {
            None => Some(Type::Object(vec![next])),
            Some(_) if !self.near => None,
            Some(known) if is_apart => Some(known),
            Some(known) => Some(with(known, next)),
        };
        let text = |span: Span| Range::from(span).of(source).to_owned();
        let taken = |indent: &str| {
            let names = match (whole, self.pattern) {
                (Some(whole), _) => Err(whole.to_owned()),
                (None, pattern) => {
                    let deeper = format!("{indent}{unit}");
                    let item = prop.item(if prop.tall { &deeper } else { indent });
                    let own = pattern.iter().flat_map(|it| &it.properties);
                    let rest = pattern.iter().filter_map(|it| it.rest.as_ref());
                    let names = own.map(|it| text(it.span)).chain([item]);
                    Ok(names.chain(rest.map(|it| text(it.span))).collect())
                }
            };
            let others = params.items.iter().skip(1).map(|it| Taken {
                names: Err(text(it.pattern.span())),
                kind: (it.type_annotation.as_ref()).map(|t| read(&t.type_annotation, source)),
            });
            let own = Taken {
                names,
                kind: kind.clone(),
            };
            std::iter::once(own).chain(others).collect::<Vec<_>>()
        };
        let tail = target.tail_from(range.end);
        let before = before_on_line(source, range.start);
        let print = |before: &str, indent: &str| {
            let layout = Layout {
                base: indent,
                unit,
                newline,
                end,
            };
            parameters(before, &taken(indent), &tail, prop.tall, layout, style)
        };
        // The type between the angle brackets makes the line longer as well.
        let inner = match self.kind {
            Some(_) if !is_apart && !self.near => self.typed(""),
            _ => Vec::new(),
        };
        let longer: String = inner.iter().map(|c| c.text.as_str()).collect();
        let no_room = || cannot("There is no room for its type.");
        let line = range.start - before.len();
        let is_far = (self.kind).is_some_and(|kind| (kind.span().end as usize) < line);
        if !longer.is_empty() && (longer.contains('\n') || is_far) {
            return Err(no_room());
        }
        let wide = format!("{before}{}", "x".repeat(longer.chars().count()));
        let near = print(&wide, indent);
        let is_open = !near.contains('\n');
        if !longer.is_empty() && !is_open {
            return Err(no_room());
        }
        let mut changes = inner;
        let is_arrow = matches!(component.kind, AstKind::ArrowFunctionExpression(_));
        let call = component.call.filter(|_| is_arrow);
        // A function with a name goes around its parameters, and an arrow below the call.
        let Some(call) = call.filter(|_| !is_open && !is_blank(before)) else {
            changes.push(Change { range, text: near });
            return Ok(changes.into());
        };
        let deeper = format!("{indent}{unit}");
        let own = Range::from(component.kind.span());
        let head = Range {
            start: own.start,
            end: range.start,
        };
        let text = print(&format!("{deeper}{}", head.of(source)), &deeper);
        changes.push(Change::insert(own.start, format!("{newline}{deeper}")));
        changes.push(Change { range, text });
        changes.push(Change {
            range: Range {
                start: own.end,
                end: call.span.end as usize - 1,
            },
            text: format!("{}{newline}{indent}", style.last),
        });
        Ok(Added {
            changes,
            value: None,
            deeper: Some(Range {
                start: range.end,
                end: own.end,
            }),
        })
    }
}

/// The code between the tags without the white space around it.
pub fn trimmed(source: &str, range: Range) -> Range {
    let blank = [' ', '\t', '\r', '\n'];
    let text = range.of(source);
    if is_blank(text) {
        return range;
    }
    Range {
        start: range.start + text.len() - text.trim_start_matches(blank).len(),
        end: range.end - (text.len() - text.trim_end_matches(blank).len()),
    }
}
