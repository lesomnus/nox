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
use crate::style::Style;

fn cannot(why: &str) -> EditError {
    EditError::NeedsScope(format!("{why} Add the property in the source."))
}

const RESERVED: &str = "arguments as async await break case catch class const continue debugger \
    default delete do else enum eval export extends false finally for function if implements \
    import in instanceof interface key let new null package private protected public ref return \
    static super switch this throw true try typeof undefined var void while with yield";

/// Refuses a name that no new property can have.
pub fn check_prop(name: &str) -> Result<(), EditError> {
    let is_fine = name.starts_with(|c: char| c.is_ascii_lowercase())
        && name.chars().all(|c| c.is_ascii_alphanumeric())
        && !RESERVED.split(' ').any(|word| word == name);
    if is_fine {
        Ok(())
    } else {
        Err(EditError::InvalidName)
    }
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
    pub kind: String,
    /// Its default for a line with this indentation.
    pub value: &'p dyn Fn(&str) -> String,
    /// Whether the default needs several lines.
    pub tall: bool,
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
}

impl<'a> Component<'a> {
    fn params(&self) -> Option<&'a FormalParameters<'a>> {
        match self.kind {
            AstKind::Function(it) => Some(&it.params),
            AstKind::ArrowFunctionExpression(it) => Some(&it.params),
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

fn members_name<'t>(key: &'t PropertyKey) -> Option<&'t str> {
    match key {
        PropertyKey::StaticIdentifier(it) => Some(it.name.as_str()),
        PropertyKey::StaticStringLiteral(it) => it.value.as_str(),
        _ => None,
    }
}

/// The type of the props.
struct Members<'t> {
    range: Range,
    nodes: &'t [TSSignature<'t>],
    kind: Form,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Form {
    Inline,
    Alias,
    Interface,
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

    fn add(
        &self,
        source: &str,
        style: &Style,
        (text, at): (&str, usize),
        lines: bool,
    ) -> Vec<Change> {
        if self.is_broken(source) && !self.items.is_empty() {
            return self.add_line(source, text, at);
        }
        if !lines {
            return self.add_item(text, at, style.pad);
        }
        let indent = indent_of(source, self.range.start);
        self.spread(source, text, at, indent, style.deeper(indent, source))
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
            let found = |name: Option<&'a str>| Component {
                kind: *kind,
                name: own.or(name),
                declared: false,
            };
            match self.around(index).1 {
                AstKind::ExportDefaultDeclaration(_) => return Ok(found(None)),
                AstKind::VariableDeclarator(it) => {
                    let BindingPattern::BindingIdentifier(id) = &it.id else {
                        continue;
                    };
                    if !is_capital(&id.name) {
                        continue;
                    }
                    if it.type_annotation.is_some() {
                        return Err(cannot("The type of this component is next to its name."));
                    }
                    return Ok(found(Some(id.name.as_str())));
                }
                AstKind::CallExpression(it) if is_wrapper(&it.callee) => {
                    let name = match &it.callee {
                        Expression::Identifier(it) => it.name.as_str(),
                        Expression::StaticMemberExpression(it) => it.property.name.as_str(),
                        _ => continue,
                    };
                    return Err(cannot(&format!("This component is made with {name}.")));
                }
                _ => {}
            }
        }
        Err(cannot("Studio does not find the component of this layer."))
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

    /// The members of the type of the props, between their braces.
    fn members(&self, kind: &'a TSType<'a>) -> Result<Members<'a>, EditError> {
        let unknown = || cannot("Studio cannot add to the type of the props.");
        let literal = |it: &'a TSTypeLiteral<'a>, kind| Members {
            range: it.span.into(),
            nodes: &it.members,
            kind,
        };
        let reference = match kind {
            TSType::TSTypeLiteral(it) => return Ok(literal(it, Form::Inline)),
            TSType::TSTypeReference(it) if it.type_arguments.is_none() => it,
            _ => return Err(unknown()),
        };
        let TSTypeName::IdentifierReference(name) = &reference.type_name else {
            return Err(unknown());
        };
        let name = name.name.as_str();
        let mut own = self.tree.nodes.iter().filter(|(kind, parent)| {
            let id = match kind {
                AstKind::TSInterfaceDeclaration(it) => &it.id,
                AstKind::TSTypeAliasDeclaration(it) => &it.id,
                _ => return false,
            };
            id.name == name && self.tree.is_top(*parent)
        });
        let (Some((only, _)), None) = (own.next(), own.next()) else {
            return Err(unknown());
        };
        let generic = match only {
            AstKind::TSInterfaceDeclaration(it) => &it.type_parameters,
            AstKind::TSTypeAliasDeclaration(it) => &it.type_parameters,
            _ => return Err(unknown()),
        };
        if generic.is_some() {
            return Err(unknown());
        }
        let uses = self.tree.all(name);
        let uses = uses.filter(|(_, parent, _)| !matches!(parent, AstKind::ExportSpecifier(_)));
        if uses.count() > 2 {
            return Err(cannot(&format!("Something else uses {name} as well.")));
        }
        match only {
            AstKind::TSTypeAliasDeclaration(it) => match &it.type_annotation {
                TSType::TSTypeLiteral(it) => Ok(literal(it, Form::Alias)),
                _ => Err(unknown()),
            },
            AstKind::TSInterfaceDeclaration(it) if it.extends.is_empty() => Ok(Members {
                range: it.body.span.into(),
                nodes: &it.body.body,
                kind: Form::Interface,
            }),
            _ => Err(unknown()),
        }
    }

    /// Whether the code fits in its line with what is on the line of the body, up to where that can
    /// break. `to` is where the code goes on.
    fn fits(&self, style: &Style, at: usize, head: &str, to: usize) -> bool {
        let (body, is_block) = self.component.body();
        let open = if is_block { "{" } else { "(" };
        let tail = Range {
            start: to,
            end: body,
        };
        let tail = format!("{}{open}", tail.of(self.source));
        let tail = tail.split('\n').next().unwrap_or_default();
        let tail = tail.strip_suffix('\r').unwrap_or(tail);
        self.is_short(style, at, head, tail)
    }

    fn is_short(&self, style: &Style, at: usize, head: &str, tail: &str) -> bool {
        let before = before_on_line(self.source, at);
        let line = format!("{before}{}{tail}", head.replacen(MARK, "", 1));
        style.columns(&line) <= style.width
    }

    /// What has to change around the body of the component for it to have one more prop. `end` goes
    /// after the statements of the file.
    pub fn add_prop(
        &self,
        prop: &Prop,
        style: &Style,
        end: &str,
    ) -> Result<Vec<Change>, EditError> {
        let unable = || cannot("Studio cannot add to the parameters of this component.");
        let (component, name) = (&self.component, prop.name);
        let params = component.params().ok_or_else(unable)?;
        let count = params.items.len()
            + usize::from(params.rest.is_some())
            + usize::from(component.has_this());
        if count > 1 {
            return Err(cannot("This component takes more than its properties."));
        }
        if component.takes(name) {
            return Err(EditError::NameTaken(name.into()));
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
        if count == 0 {
            return self.first_prop(prop, style, end);
        }
        let apart = || cannot("This component does not take its properties apart.");
        let Some(param) = params.items.first() else {
            let is_apart = (params.rest.as_ref())
                .is_some_and(|it| matches!(it.rest.argument, BindingPattern::ObjectPattern(_)));
            return Err(if is_apart { unable() } else { apart() });
        };
        let BindingPattern::ObjectPattern(pattern) = &param.pattern else {
            return Err(apart());
        };
        let kind = param.type_annotation.as_ref().ok_or_else(unable)?;
        if param.initializer.is_some() {
            return Err(unable());
        }
        let members = self.members(&kind.type_annotation)?;
        let names: Option<Vec<&str>> = (members.nodes.iter())
            .map(|member| match member {
                TSSignature::TSPropertySignature(it) => members_name(&it.key),
                TSSignature::TSMethodSignature(it) => members_name(&it.key),
                _ => None,
            })
            .collect();
        let is_renamed = pattern.properties.iter().any(|it| {
            !it.shorthand
                && matches!(&it.key, PropertyKey::StaticIdentifier(key) if key.name == name)
        });
        let names = names
            .filter(|_| !is_renamed)
            .ok_or_else(|| cannot("Studio cannot add to the type of the props."))?;
        if names.contains(&name) {
            return Err(EditError::NameTaken(name.into()));
        }
        Ok(self.next_prop(prop, style, end, pattern, &members))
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
        let (name, member) = (prop.name, format!("{}?: {}", prop.name, prop.kind));
        let indent = indent_of(self.source, range.start);
        let value = (prop.value)(indent);
        let short = format!("{{{pad}{name} = {value}{pad}}}: {{{pad}{member}{pad}}}");
        if !prop.tall && self.fits(style, range.start, &short, range.end) {
            return Ok(vec![Change { range, text: short }]);
        }
        let newline = newline(self.source);
        let inside = format!("{indent}{}", style.deeper(indent, self.source));
        let value = (prop.value)(&inside);
        let text = format!(
            "{{{newline}{inside}{name} = {value}{comma}{newline}{indent}}}: \
             {{{newline}{inside}{member}{end}{newline}{indent}}}"
        );
        Ok(vec![Change { range, text }])
    }

    /// One more prop next to others.
    fn next_prop(
        &self,
        prop: &Prop,
        style: &Style,
        end: &str,
        pattern: &ObjectPattern,
        members: &Members,
    ) -> Vec<Change> {
        let source = self.source;
        let member = format!("{}?: {}", prop.name, prop.kind);
        let item = |indent: &str| format!("{} = {}", prop.name, (prop.value)(indent));
        let rest = pattern.rest.as_ref().map(|it| Range::from(it.span));
        let place = pattern.properties.len();
        let taken = List {
            range: pattern.span.into(),
            items: (pattern.properties.iter())
                .map(|it| it.span.into())
                .chain(rest)
                .collect(),
            sign: ",",
            apart: ",",
            // Nothing can follow the rest.
            last: if rest.is_none() { style.comma } else { "" },
        };
        let types = List {
            range: members.range,
            items: (members.nodes.iter())
                .map(|it| {
                    let range = Range::from(it.span());
                    let has_sign = range.of(source).ends_with([',', ';']);
                    Range {
                        start: range.start,
                        end: range.end - usize::from(has_sign),
                    }
                })
                .collect(),
            sign: ";",
            apart: end,
            last: end,
        };
        let last = types.items.len();
        let start = taken.range.start;
        let indent = indent_of(source, start);
        let inner = format!("{indent}{}", style.deeper(indent, source));
        let inline = members.kind == Form::Inline;
        let typed = types.flat(source, &types.add_item(&member, last, style.pad));
        let mut short = taken.flat(source, &taken.add_item(&item(indent), place, style.pad));
        if inline {
            let between = Range {
                start: taken.range.end,
                end: members.range.start,
            };
            short = short + between.of(source) + &typed;
        }
        let to = if inline { &types } else { &taken }.range.end;
        let one_line = !prop.tall && self.fits(style, start, &short, to);
        let is_tall = taken.is_broken(source) || (inline && types.is_broken(source));
        let is_plain = taken.is_plain(source) && (!inline || types.is_plain(source));
        let wide = is_tall || (!one_line && is_plain);
        let deep = match taken.items.first() {
            Some(first) if taken.is_broken(source) => indent_of(source, first.start),
            _ => &inner,
        };
        let text = item(if wide { deep } else { indent });
        let mut changes = taken.add(source, style, (&text, place), wide);
        let lines = match members.kind {
            Form::Interface => types.items.is_empty(),
            Form::Inline => wide,
            Form::Alias => {
                let after = after_on_line(source, types.range.end);
                let after = after.strip_suffix('\r').unwrap_or(after);
                types.is_plain(source) && !self.is_short(style, types.range.start, &typed, after)
            }
        };
        changes.extend(types.add(source, style, (&member, last), lines));
        changes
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
