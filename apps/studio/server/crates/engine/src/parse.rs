use std::collections::{HashMap, HashSet};

use oxc::allocator::Allocator;
use oxc::ast::AstKind;
use oxc::ast::ast::{self, *};
use oxc::ast_visit::{Visit, walk};
use oxc::parser::Parser;
use oxc::span::{GetSpan, SourceType, Span};
use oxc::syntax::operator::UnaryOperator;
use oxc::syntax::scope::ScopeFlags;

use crate::catalog::{Kind, Spec};
use crate::defaults::{Body, Constants, Defaults, constants, defaults};
use crate::imports::{Head, Used};
use crate::root::{Root, exports, is_function, root};
use crate::scope::{Declaration, Reference};

/// Byte offsets into the source.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Range {
    pub start: usize,
    pub end: usize,
}

impl Range {
    pub fn contains(self, at: usize) -> bool {
        self.start <= at && at < self.end
    }

    pub fn len(self) -> usize {
        self.end - self.start
    }

    pub fn of(self, source: &str) -> &str {
        source.get(self.start..self.end).unwrap_or_default()
    }
}

impl From<Span> for Range {
    fn from(span: Span) -> Self {
        Self {
            start: span.start as usize,
            end: span.end as usize,
        }
    }
}

/// Properties with what they take.
pub type Fields = Vec<PropType>;

/// What the source of a component says about one of its props.
#[derive(Debug)]
pub struct PropType {
    pub name: String,
    pub spec: Spec,
    /// The property of an element whose type it has. The document knows which one that is, and
    /// takes its `spec` over.
    pub of: Option<Like>,
    /// The name of that property in the model.
    pub like: Option<String>,
}

/// `React.ComponentProps<typeof Text>["weight"]`, or `<"button">["type"]`.
#[derive(Debug)]
pub struct Like {
    pub tag: Tag,
    pub name: String,
}

/// The parts of a file the engine needs, copied out of the arena.
#[derive(Debug, Default)]
pub struct Parsed {
    /// The parser recovers from errors, but positions in a broken file cannot be trusted.
    pub broken: bool,
    pub imports: Vec<Import>,
    /// The local names of default imports and their modules.
    pub defaults: Vec<(String, String)>,
    /// Where a new import goes, and how the one in front of it is written.
    /// The local name, the module and the exported name of every value import.
    pub bindings: Vec<(String, String, String)>,
    /// The modules of all imports.
    pub modules: Vec<String>,
    pub declarations: Vec<Declaration>,
    /// The local name of every value that the file exports, and the name others import it by.
    pub exports: Vec<(String, String)>,
    /// Names that the file passes on: the name in the module, the one it gets, and the module. All
    /// names of the module without one that it gets.
    pub passed: Vec<(String, Option<String>, String)>,
    /// Where every `if` and `switch` starts.
    pub branches: Vec<usize>,
    pub references: Vec<Reference>,
    /// Every name that is bound or read, including types.
    pub names: HashSet<String>,
    /// Every name that the code outside of the imports uses.
    pub used: HashSet<String>,
    pub head: Head,
    /// What the screen shows.
    pub root: Option<Root>,
    /// Blocks and functions, which decide what local names mean.
    pub regions: Vec<Range>,
    /// Strings and templates, whose line breaks are part of the value.
    pub verbatim: Vec<Range>,
    /// Every string between quotes, and whether it is the value of an attribute.
    pub strings: Vec<(Range, bool)>,
    /// The braces of every object and every list of imports, and what is between them.
    pub braces: Vec<(Range, Range)>,
    /// The names in every object that can have quotes or not.
    pub objects: Vec<(Range, Vec<MemberName>)>,
    /// Every function with an arrow and a single plain name as its parameter.
    pub arrows: Vec<Arrow>,
    /// Every JSX element and fragment in source order.
    pub elements: Vec<Element>,
    /// The members of the object types that the file declares, by name.
    pub types: HashMap<String, Option<Fields>>,
    /// The names of all members of those types that are complete where they are declared.
    pub complete: HashMap<String, Every>,
    /// Every `test ? yes : no`.
    pub conditionals: Vec<Conditional>,
}

impl Parsed {
    /// The element that starts at a position.
    pub fn element_at(&self, start: usize) -> Option<usize> {
        self.elements
            .binary_search_by_key(&start, |e| e.range.start)
            .ok()
    }

    /// Whether an element starts inside a range.
    pub fn has_element(&self, range: Range) -> bool {
        let next = self
            .elements
            .partition_point(|e| e.range.start < range.start);
        self.elements
            .get(next)
            .is_some_and(|e| e.range.start < range.end)
    }
}

/// The name of a member of an object as it is written.
#[derive(Debug, Clone, Copy)]
pub struct MemberName {
    pub range: Range,
    pub quoted: bool,
}

/// `value => …` or `(value) => …`.
#[derive(Debug, Clone, Copy)]
pub struct Arrow {
    pub start: usize,
    pub parameter: Range,
    /// Right after the arrow.
    pub end: usize,
}

/// A child of an element that shows one element, or nothing, or one for every item of a list.
#[derive(Debug, Clone)]
pub struct Slot {
    /// The element or the braces around the code.
    pub range: Range,
    /// Where the element starts.
    pub element: usize,
    /// Code shows the element once for every item.
    pub list: bool,
    /// Code that has no elements in a real slot.
    others: Vec<Range>,
}

/// A property whose value shows one element, or nothing, or one for every item of a list.
#[derive(Debug, Clone)]
pub struct Held {
    /// The index of the attribute.
    pub attribute: usize,
    /// What is between the braces.
    pub value: Range,
    /// Nothing but the element is between the braces.
    pub alone: bool,
    /// Nothing but a condition is between the braces.
    pub condition: bool,
    pub shown: Slot,
}

#[derive(Debug)]
pub struct Conditional {
    pub range: Range,
    pub test: Range,
    /// The two branches without parentheses.
    pub yes: (Range, Branch),
    pub no: (Range, Branch),
    /// Directly in braces or returned.
    pub free: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Branch {
    Element,
    /// `null` or `undefined`
    Nothing,
    Text,
    Other,
}

/// The code directly around an element and its parentheses.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Context {
    /// Another element.
    Element,
    /// An array or the arguments of a call.
    List,
    /// Code after which an element of several lines goes in parentheses.
    Prefix,
    /// The same, even for an element of one line, with the call that has it if that can break.
    Callback(Option<Passed>),
    /// A condition, with its index.
    Condition(usize),
    Other,
}

/// A call in braces whose only argument is a function that returns an element.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Passed {
    pub braces: usize,
    pub call: Range,
    /// Where the name of the function that is called ends.
    pub open: usize,
    /// Where the argument starts.
    pub start: usize,
}

/// The names of all props of a component, also of those that no editor can offer.
#[derive(Debug, Clone, Default)]
pub struct Every {
    pub names: Vec<String>,
    /// The type of the file that has the others.
    pub rest: Option<String>,
}

/// The type of the props of a component.
#[derive(Debug)]
pub enum Props {
    Members(Fields),
    /// With a name, and whether it is in `PropsWithChildren`.
    Named(String, bool),
}

/// A value import. Type-only names are kept because they take part in the formatting.
#[derive(Debug)]
pub struct Import {
    pub range: Range,
    /// The end of the default import.
    pub default: Option<usize>,
    pub module: String,
    pub namespace: Option<String>,
    pub names: Vec<ImportedName>,
}

#[derive(Debug)]
pub struct ImportedName {
    pub range: Range,
    pub imported: String,
    pub local: String,
    pub is_type: bool,
}

#[derive(Debug)]
pub struct Element {
    pub range: Range,
    pub tag: Tag,
    /// `<>…</>`, which has no tag.
    pub fragment: bool,
    /// Inside an `<svg>`, whose parts mean nothing on their own.
    pub drawing: bool,
    /// The tag name in the opening tag, without type arguments.
    pub name: Range,
    pub opening: Range,
    /// The end of the tag name and its type arguments.
    pub name_end: usize,
    pub attributes: Vec<Attribute>,
    pub children: Vec<Child>,
    /// Where each child is, with the braces of an expression.
    pub places: Vec<Range>,
    /// The start of the closing tag.
    pub closing: Option<usize>,
    /// The tag name in the closing tag.
    pub closing_name: Option<Range>,
    /// Inside a function call.
    pub repeated: bool,
    /// Not every render has it.
    pub conditional: bool,
    /// The closest call around it.
    pub call: Option<Place>,
    /// What decides where it appears. None if it is a child of another element.
    pub place: Option<Place>,
    /// The element with the parentheses around it.
    pub outer: Range,
    pub context: Context,
    pub slots: Vec<Slot>,
    /// The properties that have an element as their value.
    pub held: Vec<Held>,
}

/// Code around an element.
#[derive(Debug, Clone)]
pub struct Place {
    pub by: Around,
    pub at: usize,
}

#[derive(Debug, Clone)]
pub enum Around {
    Condition,
    Loop,
    /// With the name of the function.
    Call(String),
    Prop,
    Expression,
    Root,
    Variable(String),
}

impl Element {
    /// The JSX elements directly inside.
    pub fn elements(&self) -> impl Iterator<Item = Range> {
        self.children.iter().filter_map(|child| match child {
            Child::Element(range) => Some(*range),
            _ => None,
        })
    }

    pub fn has_spread(&self) -> bool {
        self.attributes
            .iter()
            .any(|a| matches!(a, Attribute::Spread(_)))
    }
}

#[derive(Debug)]
pub enum Tag {
    Name(String),
    Member(String, String),
    /// An element of HTML.
    Html(String),
    Other,
}

#[derive(Debug)]
pub enum Attribute {
    Spread(Range),
    Named {
        name: String,
        range: Range,
        name_end: usize,
        value: Option<(Range, Initializer)>,
    },
}

impl Attribute {
    pub fn range(&self) -> Range {
        match self {
            Self::Spread(range) | Self::Named { range, .. } => *range,
        }
    }

    pub fn name(&self) -> Option<&str> {
        match self {
            Self::Spread(_) => None,
            Self::Named { name, .. } => Some(name),
        }
    }
}

#[derive(Debug)]
pub enum Initializer {
    /// `"value"`, with character references left as they are.
    Quoted,
    Expression(Range, Literal),
    Other,
}

#[derive(Debug)]
pub enum Literal {
    Boolean(bool),
    Number(f64),
    Text(String),
    List(Vec<(Range, Literal)>),
    Object(Vec<Member>),
    Template,
    Handler(Handler),
    /// A name that can be missing, and what is there instead.
    Fallback(Range, Range),
    /// Something else that never breaks, such as a name.
    Short,
    Other,
}

/// A function that is one call of a name with arguments that never break, or something that never
/// breaks itself.
#[derive(Debug)]
pub struct Handler {
    pub body: Range,
    pub call: Option<Call>,
}

#[derive(Debug)]
pub struct Call {
    pub callee: Range,
    /// With where the body starts, for those that are functions.
    pub args: Vec<(Range, Option<usize>)>,
}

/// A member of an object literal.
#[derive(Debug)]
pub struct Member {
    pub range: Range,
    /// None if it is computed or a number.
    pub name: Option<String>,
    /// None for methods, shorthands and spreads.
    pub value: Option<(Range, Literal)>,
}

#[derive(Debug)]
pub enum Child {
    Text(Range),
    Element(Range),
    /// Braces around a comment or nothing.
    Empty,
    /// Braces around an expression.
    Expression(Range, Range, Literal),
}

pub fn parse(source: &str) -> Parsed {
    let allocator = Allocator::default();
    let result = Parser::new(&allocator, source, SourceType::tsx()).parse();
    if result.fatal_error || result.diagnostics.has_errors() {
        return Parsed {
            broken: true,
            ..Parsed::default()
        };
    }
    let mut names = Names::default();
    names.visit_program(&result.program);
    let mut used = Used::default();
    used.visit_program(&result.program);
    let mut reader = Reader {
        source,
        constants: constants(&result.program),
        parsed: Parsed {
            names: names.0,
            used: used.0,
            head: Head::read(&result.program),
            root: root(&result.program),
            exports: exports(&result.program),
            imports: result.program.body.iter().filter_map(import).collect(),
            defaults: (result.program.body.iter())
                .filter_map(default_import)
                .collect(),
            bindings: result.program.body.iter().flat_map(bindings).collect(),
            passed: result.program.body.iter().flat_map(passed).collect(),
            modules: (result.program.body.iter())
                .filter_map(|statement| match statement {
                    Statement::ImportDeclaration(it) => it.source.value.as_str().map(Into::into),
                    _ => None,
                })
                .collect(),
            complete: result.program.body.iter().filter_map(complete).collect(),
            types: result
                .program
                .body
                .iter()
                .rev()
                .filter_map(object_type)
                .collect(),
            ..Parsed::default()
        },
        frames: Vec::new(),
        conditions: 0,
        scopes: Vec::new(),
        calls: 0,
        drawings: 0,
        ignored: HashSet::new(),
        called: HashSet::new(),
    };
    reader.visit_program(&result.program);
    let mut parsed = reader.parsed;
    let mut slots: Vec<Vec<Slot>> = (parsed.elements.iter_mut())
        .map(|e| std::mem::take(&mut e.slots))
        .collect();
    for (index, slots) in slots.iter_mut().enumerate() {
        slots.retain(|slot| !slot.others.iter().any(|range| parsed.has_element(*range)));
        parsed.elements[index].slots = std::mem::take(slots);
        let mut held = std::mem::take(&mut parsed.elements[index].held);
        held.retain(|h| !(h.shown.others.iter()).any(|range| parsed.has_element(*range)));
        parsed.elements[index].held = held;
    }
    parsed
}

pub fn bare<'e, 'a>(expression: &'e Expression<'a>) -> &'e Expression<'a> {
    match expression {
        Expression::ParenthesizedExpression(it) => bare(&it.expression),
        _ => expression,
    }
}

/// The only element an expression can show, if code does nothing else with it.
fn shown(expression: &Expression, slot: &mut Slot) -> bool {
    fn is_nothing(expression: &Expression) -> bool {
        match bare(expression) {
            Expression::NullLiteral(_) => true,
            Expression::BooleanLiteral(it) => !it.value,
            Expression::Identifier(it) => it.name == "undefined",
            _ => false,
        }
    }
    match bare(expression) {
        Expression::JSXElement(_) | Expression::JSXFragment(_) => {
            slot.element = bare(expression).span().start as usize;
            true
        }
        Expression::LogicalExpression(it) => {
            slot.others.push(it.left.span().into());
            shown(&it.right, slot)
        }
        Expression::ConditionalExpression(it) => {
            slot.others.push(it.test.span().into());
            if is_nothing(&it.alternate) {
                shown(&it.consequent, slot)
            } else {
                is_nothing(&it.consequent) && shown(&it.alternate, slot)
            }
        }
        Expression::CallExpression(it) => mapped(it, slot),
        Expression::ChainExpression(it) => match &it.expression {
            ChainElement::CallExpression(it) => mapped(it, slot),
            _ => false,
        },
        _ => false,
    }
}

/// `items.map((item) => <Row />)`
fn mapped(call: &CallExpression, slot: &mut Slot) -> bool {
    let Expression::StaticMemberExpression(callee) = &call.callee else {
        return false;
    };
    slot.others.push(callee.object.span().into());
    slot.list = true;
    let [callback] = call.arguments.as_slice() else {
        return false;
    };
    if callee.property.name != "map" {
        return false;
    }
    let body = match callback {
        Argument::ArrowFunctionExpression(it) => match &it.body {
            ArrowFunctionBody::FunctionBody(body) => Some(body),
            body => return body.as_expression().is_some_and(|it| shown(it, slot)),
        },
        Argument::FunctionExpression(it) => it.body.as_ref(),
        _ => None,
    };
    let Some(body) = body.filter(|body| body.directives.is_empty()) else {
        return false;
    };
    match body.statements.as_slice() {
        [Statement::ReturnStatement(it)] => {
            it.argument.as_ref().is_some_and(|value| shown(value, slot))
        }
        _ => false,
    }
}

/// The children that can change places, in order.
fn slots(children: &[JSXChild]) -> Vec<Slot> {
    let slot = |child: &JSXChild| {
        let range: Range = child.span().into();
        let mut slot = Slot {
            range,
            element: range.start,
            list: false,
            others: Vec::new(),
        };
        let shows = match child {
            JSXChild::Element(_) | JSXChild::Fragment(_) => true,
            JSXChild::ExpressionContainer(it) => (it.expression.as_expression())
                .is_some_and(|expression| shown(expression, &mut slot)),
            _ => false,
        };
        shows.then_some(slot)
    };
    children.iter().filter_map(slot).collect()
}

/// The attributes that have an element as their value.
fn held(items: &[JSXAttributeItem], source: &str) -> Vec<Held> {
    let held = |(attribute, item): (usize, &JSXAttributeItem)| {
        let JSXAttributeItem::Attribute(it) = item else {
            return None;
        };
        let Some(JSXAttributeValue::ExpressionContainer(braces)) = &it.value else {
            return None;
        };
        let expression = braces.expression.as_expression()?;
        let (value, outer): (Range, Range) = (expression.span().into(), braces.span.into());
        let mut slot = Slot {
            range: it.span.into(),
            element: value.start,
            list: false,
            others: Vec::new(),
        };
        let is_element = matches!(
            expression,
            Expression::JSXElement(_) | Expression::JSXFragment(_)
        );
        let blank = |start, end| crate::print::is_blank(Range { start, end }.of(source));
        let is_only = blank(outer.start + 1, value.start) && blank(value.end, outer.end - 1);
        let is_condition = matches!(
            expression,
            Expression::LogicalExpression(_) | Expression::ConditionalExpression(_)
        );
        shown(expression, &mut slot).then_some(Held {
            attribute,
            value,
            alone: is_only && is_element,
            condition: is_only && is_condition,
            shown: slot,
        })
    };
    items.iter().enumerate().filter_map(held).collect()
}

/// A branch of a condition without its parentheses.
fn branch(expression: &Expression) -> (Range, Branch) {
    let expression = bare(expression);
    let kind = match expression {
        Expression::JSXElement(_) | Expression::JSXFragment(_) => Branch::Element,
        Expression::NullLiteral(_) => Branch::Nothing,
        Expression::Identifier(it) if it.name == "undefined" => Branch::Nothing,
        Expression::StringLiteral(_) => Branch::Text,
        _ => Branch::Other,
    };
    (expression.span().into(), kind)
}

/// The local name of a default import and its module.
fn bindings(statement: &Statement) -> Vec<(String, String, String)> {
    let Some(import) = import(statement) else {
        return Vec::new();
    };
    let module = &import.module;
    let default = default_import(statement).map(|(local, _)| (local, "default".into()));
    let namespace = import.namespace.map(|local| (local, "*".into()));
    let names = import.names.into_iter().filter(|n| !n.is_type);
    (default.into_iter().chain(namespace))
        .chain(names.map(|n| (n.local, n.imported)))
        .map(|(local, name)| (local, module.clone(), name))
        .collect()
}

/// What `export … from` passes on.
fn passed(statement: &Statement) -> Vec<(String, Option<String>, String)> {
    match statement {
        Statement::ExportFromDeclaration(it) if !it.export_kind.is_type() => {
            let module = it.source.value.as_str();
            let names = it.specifiers.iter().filter(|s| !s.export_kind.is_type());
            let names = names.map(|s| (s.local.name(), s.exported.name()));
            names
                .filter_map(|(name, own)| Some((name.into(), Some(own.into()), module?.into())))
                .collect()
        }
        Statement::ExportAllDeclaration(it) if !it.export_kind.is_type() => {
            let module = it.source.value.as_str().filter(|_| it.exported.is_none());
            module
                .map(|module| ("*".into(), None, module.into()))
                .into_iter()
                .collect()
        }
        _ => Vec::new(),
    }
}

fn default_import(statement: &Statement) -> Option<(String, String)> {
    let Statement::ImportDeclaration(import) = statement else {
        return None;
    };
    let mut specifiers = import.specifiers.iter().flatten();
    let local = specifiers.find_map(|specifier| match specifier {
        ImportDeclarationSpecifier::ImportDefaultSpecifier(s) => Some(s.local.name.to_string()),
        _ => None,
    });
    let module = import.source.value.as_str()?;
    local
        .filter(|_| !import.import_kind.is_type())
        .map(|local| (local, module.into()))
}

fn import(statement: &Statement) -> Option<Import> {
    let Statement::ImportDeclaration(import) = statement else {
        return None;
    };
    if import.import_kind.is_type() {
        return None;
    }
    read_import(import)
}

pub fn read_import(import: &ImportDeclaration) -> Option<Import> {
    let mut result = Import {
        range: import.span.into(),
        default: None,
        module: import.source.value.as_str()?.into(),
        namespace: None,
        names: Vec::new(),
    };
    for specifier in import.specifiers.iter().flatten() {
        match specifier {
            ImportDeclarationSpecifier::ImportSpecifier(s) => result.names.push(ImportedName {
                range: s.span.into(),
                imported: s.imported.name().to_string(),
                local: s.local.name.to_string(),
                is_type: s.import_kind.is_type(),
            }),
            ImportDeclarationSpecifier::ImportNamespaceSpecifier(s) => {
                result.namespace = Some(s.local.name.to_string());
            }
            ImportDeclarationSpecifier::ImportDefaultSpecifier(s) => {
                result.default = Some(s.span.end as usize);
            }
        }
    }
    Some(result)
}

/// Collects the names an import could collide with. Property names and exported names are not bindings.
#[derive(Default)]
pub struct Names(pub HashSet<String>);

impl<'a> Visit<'a> for Names {
    fn visit_identifier_reference(&mut self, it: &IdentifierReference<'a>) {
        self.0.insert(it.name.to_string());
    }

    fn visit_binding_identifier(&mut self, it: &BindingIdentifier<'a>) {
        self.0.insert(it.name.to_string());
    }

    fn visit_export_specifier(&mut self, _: &ExportSpecifier<'a>) {}
}

/// A type or an interface with a name, and its members if it is an object.
fn object_type(statement: &Statement) -> Option<(String, Option<Fields>)> {
    fn alias(it: &TSTypeAliasDeclaration) -> (String, Option<Fields>) {
        let members = match props_type(&it.type_annotation) {
            Some(Props::Members(members)) => Some(members),
            // What it has is somewhere else if it only names another one.
            _ => None,
        };
        (it.id.name.to_string(), members)
    }
    fn interface(it: &TSInterfaceDeclaration) -> (String, Option<Fields>) {
        (it.id.name.to_string(), Some(props(&it.body.body)))
    }
    match statement {
        Statement::TSTypeAliasDeclaration(it) => Some(alias(it)),
        Statement::TSInterfaceDeclaration(it) => Some(interface(it)),
        Statement::ExportDeclaration(it) => match &it.declaration {
            ast::Declaration::TSTypeAliasDeclaration(it) => Some(alias(it)),
            ast::Declaration::TSInterfaceDeclaration(it) => Some(interface(it)),
            _ => None,
        },
        Statement::ExportDefaultDeclaration(it) => match &it.declaration {
            ExportDefaultDeclarationKind::TSInterfaceDeclaration(it) => Some(interface(it)),
            _ => None,
        },
        _ => None,
    }
}

/// The names of all members of the types that the file declares, if they are all there.
fn complete(statement: &Statement) -> Option<(String, Every)> {
    let alias = |it: &TSTypeAliasDeclaration| {
        let every = every(&it.type_annotation).filter(|_| it.type_parameters.is_none())?;
        Some((it.id.name.to_string(), every))
    };
    let interface = |it: &TSInterfaceDeclaration| {
        let names = names_of(&it.body.body).filter(|_| it.extends.is_empty())?;
        Some((it.id.name.to_string(), Every { names, rest: None }))
    };
    match statement {
        Statement::TSTypeAliasDeclaration(it) => alias(it),
        Statement::TSInterfaceDeclaration(it) => interface(it),
        Statement::ExportDeclaration(it) => match &it.declaration {
            ast::Declaration::TSTypeAliasDeclaration(it) => alias(it),
            ast::Declaration::TSInterfaceDeclaration(it) => interface(it),
            _ => None,
        },
        _ => None,
    }
}

fn names_of(members: &[TSSignature]) -> Option<Vec<String>> {
    let name = |member: &TSSignature| match member {
        TSSignature::TSPropertySignature(it) => key(&it.key),
        TSSignature::TSMethodSignature(it) => key(&it.key),
        _ => None,
    };
    members.iter().map(name).collect()
}

fn every(it: &TSType) -> Option<Every> {
    match it {
        TSType::TSTypeLiteral(it) => Some(Every {
            names: names_of(&it.members)?,
            rest: None,
        }),
        TSType::TSTypeReference(it) => {
            let given = it.type_arguments.as_ref().and_then(|it| it.params.first());
            let name = match &it.type_name {
                TSTypeName::IdentifierReference(it) => it.name.as_str(),
                TSTypeName::QualifiedName(it) if it.right.name == "PropsWithChildren" => {
                    it.right.name.as_str()
                }
                _ => return None,
            };
            if name == "PropsWithChildren" {
                let mut all = given.map_or(Some(Every::default()), every)?;
                all.names.push(CHILDREN.into());
                return Some(all);
            }
            given.is_none().then(|| Every {
                names: Vec::new(),
                rest: Some(name.into()),
            })
        }
        _ => None,
    }
}

fn every_parameter(it: &FormalParameters) -> Option<Every> {
    match it.items.first() {
        Some(first) => every(&first.type_annotation.as_ref()?.type_annotation),
        None => it.rest.is_none().then(Every::default),
    }
}

/// Only of a function that nothing wraps, except what leaves its props as they are.
fn every_in_variable(it: &VariableDeclarator) -> Option<Every> {
    let mut value = it.init.as_ref().filter(|_| it.type_annotation.is_none())?;
    while let Expression::CallExpression(call) = value {
        let name = match &call.callee {
            Expression::Identifier(it) => it.name.as_str(),
            Expression::StaticMemberExpression(it) => it.property.name.as_str(),
            _ => return None,
        };
        if name != "memo" {
            return None;
        }
        value = call.arguments.first()?.as_expression()?;
    }
    every_parameter(variable_function(it)?.0)
}

/// Names that are no properties a designer sets.
pub fn is_reserved(name: &str) -> bool {
    matches!(name, "key" | "ref" | CHILDREN)
}

pub const CHILDREN: &str = "children";

/// What a component takes between its tags.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Inside {
    Any,
    Text,
}

impl Inside {
    /// What the type of `children` in the source says, if it is one of the simple ones.
    pub fn of(fields: &[PropType]) -> Option<Self> {
        let it = fields.iter().find(|it| it.name == CHILDREN)?;
        match it.spec.kind {
            _ if it.of.is_some() => None,
            Kind::Slot => Some(Self::Any),
            Kind::Text if it.spec.slot => Some(Self::Any),
            Kind::Text => Some(Self::Text),
            _ => None,
        }
    }
}

/// The props with a type that an editor can offer.
fn props(members: &[TSSignature]) -> Fields {
    let mut found: Fields = Vec::new();
    for member in members {
        let TSSignature::TSPropertySignature(it) = member else {
            continue;
        };
        let Some(name) = key(&it.key) else { continue };
        let Some(it_is) = it.type_annotation.as_ref().map(|t| &t.type_annotation) else {
            continue;
        };
        let of = like(it_is);
        let spec = spec(it_is).or_else(|| of.as_ref().map(|_| Spec::new(Kind::Text)));
        let Some(mut spec) = spec.filter(|_| name == CHILDREN || !is_reserved(&name)) else {
            continue;
        };
        spec.required = !it.optional;
        found.retain(|known| known.name != name);
        found.push(PropType {
            name,
            spec,
            of,
            like: None,
        });
    }
    found
}

/// A name that is written as it is or in quotes.
pub(crate) fn key(key: &PropertyKey) -> Option<String> {
    match key {
        PropertyKey::StaticIdentifier(it) => Some(it.name.to_string()),
        PropertyKey::StaticStringLiteral(it) => Some(it.value.as_str()?.into()),
        _ => None,
    }
}

/// The kind of editor a type needs, if it is one of the simple ones.
fn spec(it: &TSType) -> Option<Spec> {
    fn option(it: &TSType) -> Option<String> {
        match it {
            TSType::TSLiteralType(it) => match &it.literal {
                TSLiteral::StringLiteral(it) => Some(it.value.as_str()?.into()),
                _ => None,
            },
            _ => None,
        }
    }
    let choice = |options| Spec {
        options: Some(options),
        ..Spec::new(Kind::Choice)
    };
    match it {
        TSType::TSUnionType(it) => {
            let is_empty =
                |t: &&TSType| matches!(t, TSType::TSUndefinedKeyword(_) | TSType::TSNullKeyword(_));
            let types: Vec<&TSType> = it.types.iter().filter(|t| !is_empty(t)).collect();
            match types.as_slice() {
                [] => None,
                [only] => spec(only),
                types => types
                    .iter()
                    .map(|t| option(t))
                    .collect::<Option<_>>()
                    .map(choice),
            }
        }
        TSType::TSStringKeyword(_) => Some(Spec::new(Kind::Text)),
        TSType::TSBooleanKeyword(_) => Some(Spec::new(Kind::Boolean)),
        TSType::TSNumberKeyword(_) => Some(Spec {
            signed: true,
            ..Spec::new(Kind::Number)
        }),
        TSType::TSTypeReference(it) => {
            let (name, is_member) = match &it.type_name {
                TSTypeName::IdentifierReference(it) => (it.name.as_str(), false),
                TSTypeName::QualifiedName(it) => (it.right.name.as_str(), true),
                TSTypeName::ThisExpression(_) => return None,
            };
            match name {
                "ReactNode" => Some(Spec {
                    slot: true,
                    ..Spec::new(Kind::Text)
                }),
                "ReactElement" => Some(Spec::new(Kind::Slot)),
                "Element" if is_member => Some(Spec::new(Kind::Slot)),
                _ => None,
            }
        }
        _ => option(it).map(|only| choice(vec![only])),
    }
}

/// The property of an element that a type is about, with or without `undefined`.
fn like(it: &TSType) -> Option<Like> {
    let text = |it: &TSType| match it {
        TSType::TSLiteralType(it) => match &it.literal {
            TSLiteral::StringLiteral(it) => Some(it.value.as_str()?.to_owned()),
            _ => None,
        },
        _ => None,
    };
    let it = match it {
        TSType::TSUnionType(it) => {
            let is_empty =
                |t: &&TSType| matches!(t, TSType::TSUndefinedKeyword(_) | TSType::TSNullKeyword(_));
            let mut types = it.types.iter().filter(|t| !is_empty(t));
            return types
                .next()
                .filter(|_| types.next().is_none())
                .and_then(like);
        }
        TSType::TSParenthesizedType(it) => return like(&it.type_annotation),
        TSType::TSIndexedAccessType(it) => it,
        _ => return None,
    };
    let TSType::TSTypeReference(props) = &it.object_type else {
        return None;
    };
    let props_name = match &props.type_name {
        TSTypeName::IdentifierReference(it) => it.name.as_str(),
        TSTypeName::QualifiedName(it) => it.right.name.as_str(),
        TSTypeName::ThisExpression(_) => return None,
    };
    let is_props = matches!(
        props_name,
        "ComponentProps" | "ComponentPropsWithRef" | "ComponentPropsWithoutRef"
    );
    let [of] = props.type_arguments.as_ref()?.params.as_slice() else {
        return None;
    };
    let tag = match of {
        TSType::TSTypeQuery(it) => match &it.expr_name {
            TSTypeQueryExprName::IdentifierReference(it) => Tag::Name(it.name.to_string()),
            TSTypeQueryExprName::QualifiedName(it) => match &it.left {
                TSTypeName::IdentifierReference(left) => {
                    Tag::Member(left.name.to_string(), it.right.name.to_string())
                }
                _ => return None,
            },
            _ => return None,
        },
        of => Tag::Html(text(of)?),
    };
    let name = text(&it.index_type)?;
    is_props.then_some(Like { tag, name })
}

fn props_type(it: &TSType) -> Option<Props> {
    match it {
        TSType::TSTypeLiteral(it) => Some(Props::Members(props(&it.members))),
        TSType::TSTypeReference(it) => {
            let (name, is_member) = match &it.type_name {
                TSTypeName::IdentifierReference(it) => (it.name.as_str(), false),
                TSTypeName::QualifiedName(it) => (it.right.name.as_str(), true),
                TSTypeName::ThisExpression(_) => return None,
            };
            if name != "PropsWithChildren" {
                return (!is_member).then(|| Props::Named(name.into(), false));
            }
            let rest = it.type_arguments.as_ref().and_then(|it| it.params.first());
            match rest.map(props_type) {
                Some(Some(Props::Named(name, _))) => Some(Props::Named(name, true)),
                rest => {
                    let mut fields = match rest {
                        Some(Some(Props::Members(fields))) => fields,
                        _ => Vec::new(),
                    };
                    fields.retain(|it| it.name != CHILDREN);
                    fields.push(PropType {
                        name: CHILDREN.into(),
                        spec: Spec {
                            slot: true,
                            ..Spec::new(Kind::Text)
                        },
                        of: None,
                        like: None,
                    });
                    Some(Props::Members(fields))
                }
            }
        }
        _ => None,
    }
}

fn parameter(it: &FormalParameters) -> Option<Props> {
    props_type(&it.items.first()?.type_annotation.as_ref()?.type_annotation)
}

/// The type of the props of a component in a variable.
fn variable_props(it: &VariableDeclarator) -> Option<Props> {
    // const Card: FC<Props> = …
    if let Some(annotation) = &it.type_annotation {
        let TSType::TSTypeReference(it) = &annotation.type_annotation else {
            return None;
        };
        return props_type(it.type_arguments.as_ref()?.params.first()?);
    }
    parameter(variable_function(it)?.0)
}

/// The parameters and the body of a component in a variable.
fn variable_function<'b, 'a>(
    it: &'b VariableDeclarator<'a>,
) -> Option<(&'b FormalParameters<'a>, Option<Body<'b, 'a>>)> {
    let mut value = it.init.as_ref()?;
    // memo(function Card(props: Props) {})
    while let Expression::CallExpression(call) = value
        && let Some(first) = call.arguments.first()
    {
        value = first.as_expression()?;
    }
    match value {
        Expression::ArrowFunctionExpression(it) => {
            let body = match &it.body {
                ArrowFunctionBody::FunctionBody(it) => Some(Body::Block(it)),
                it => it.as_expression().map(Body::Value),
            };
            Some((&it.params, body))
        }
        Expression::FunctionExpression(it) => {
            Some((&it.params, it.body.as_deref().map(Body::Block)))
        }
        _ => None,
    }
}

/// A node around the current one.
struct Frame {
    node: Node,
    at: usize,
    range: Range,
    code: Code,
}

/// The syntax of a frame, as far as it matters for the layout of an element in it.
#[derive(Clone, Copy, PartialEq)]
enum Code {
    Element,
    /// Braces in JSX.
    Braces,
    Parentheses,
    /// An array or a call.
    List,
    /// With where the name ends, if that is all in front of the only argument.
    Call(Option<usize>),
    Chain,
    /// A return or a declaration.
    Prefix,
    Return,
    /// An arrow function without a block, with the start of what it returns.
    Arrow(usize),
    /// `a && b`, with the start of `b`.
    Logical(usize),
    Condition(usize),
    Other,
}

enum Node {
    Around(Around),
    Element,
    Function,
    /// Braces around the value of an attribute.
    Braces,
    Parentheses,
    Other,
}

struct Reader<'s> {
    source: &'s str,
    constants: Constants,
    parsed: Parsed,
    frames: Vec<Frame>,
    /// The number of enclosing conditions.
    conditions: usize,
    scopes: Vec<Range>,
    /// The number of enclosing calls.
    calls: usize,
    /// The number of enclosing `<svg>`.
    drawings: usize,
    /// Positions of identifiers that do not use the value, such as the object of a member access.
    ignored: HashSet<u32>,
    /// Positions of identifiers that the innermost call uses only once.
    called: HashSet<u32>,
}

fn member(it: &ObjectPropertyKind) -> Member {
    let (name, value) = match it {
        ObjectPropertyKind::ObjectProperty(it) => (
            key(&it.key),
            (!it.shorthand).then(|| (it.value.span().into(), literal(&it.value))),
        ),
        ObjectPropertyKind::MethodProperty(it) => (key(&it.key), None),
        ObjectPropertyKind::SpreadProperty(_) => (None, None),
    };
    Member {
        range: it.span().into(),
        name,
        value,
    }
}

/// A name that quotes make no difference to.
fn member_name(it: &ObjectPropertyKind) -> Option<MemberName> {
    let key = match it {
        ObjectPropertyKind::ObjectProperty(it) if !it.shorthand => &it.key,
        ObjectPropertyKind::MethodProperty(it) => &it.key,
        _ => return None,
    };
    match key {
        PropertyKey::StaticIdentifier(it) => Some(MemberName {
            range: it.span.into(),
            quoted: false,
        }),
        PropertyKey::StaticStringLiteral(it) => Some(MemberName {
            range: it.span.into(),
            quoted: true,
        }),
        _ => None,
    }
}

fn arrow(source: &str, it: &ArrowFunctionExpression) -> Option<Arrow> {
    let [only] = it.params.items.as_slice() else {
        return None;
    };
    let is_plain = it.params.rest.is_none()
        && it.type_parameters.is_none()
        && it.return_type.is_none()
        && matches!(only.pattern, BindingPattern::BindingIdentifier(_))
        && only.type_annotation.is_none()
        && only.initializer.is_none()
        && !only.optional;
    let (parameter, body) = (Range::from(only.span), Range::from(it.body.span()));
    let sign = source.get(parameter.end..body.start)?.rfind("=>")?;
    is_plain.then(|| Arrow {
        start: Range::from(it.span).start,
        parameter,
        end: parameter.end + sign + "=>".len(),
    })
}

fn literal(expression: &Expression) -> Literal {
    match expression {
        Expression::ArrayExpression(it) => Literal::List(
            (it.elements.iter())
                .map(|item| {
                    let value = item.as_expression().map_or(Literal::Other, literal);
                    (item.span().into(), value)
                })
                .collect(),
        ),
        Expression::ObjectExpression(it) => {
            Literal::Object(it.properties.iter().map(member).collect())
        }
        Expression::BooleanLiteral(it) => Literal::Boolean(it.value),
        Expression::NumericLiteral(it) => Literal::Number(it.value),
        Expression::UnaryExpression(it) if it.operator == UnaryOperator::UnaryNegation => {
            match &it.argument {
                Expression::NumericLiteral(number) => Literal::Number(-number.value),
                _ => Literal::Other,
            }
        }
        Expression::TemplateLiteral(_) => Literal::Template,
        Expression::ArrowFunctionExpression(it) => {
            handler(it).map_or(Literal::Other, Literal::Handler)
        }
        // A lone surrogate cannot be stored in a UTF-8 file.
        Expression::StringLiteral(it) => match it.value.as_str() {
            Some(text) => Literal::Text(text.into()),
            None => Literal::Other,
        },
        Expression::LogicalExpression(it)
            if it.operator == LogicalOperator::Coalesce
                && (is_path(&it.left) || is_item(&it.left))
                && is_short(&it.right) =>
        {
            Literal::Fallback(it.left.span().into(), it.right.span().into())
        }
        _ if is_short(expression) => Literal::Short,
        _ => Literal::Other,
    }
}

fn handler(function: &ArrowFunctionExpression) -> Option<Handler> {
    let body = function.body.as_expression()?;
    let Expression::CallExpression(call) = body else {
        let is_kept = is_short(body) && !matches!(body, Expression::ArrowFunctionExpression(_));
        return is_kept.then(|| Handler {
            body: body.span().into(),
            call: None,
        });
    };
    let is_plain = !call.optional && call.type_arguments.is_none() && is_path(&call.callee);
    let args: Option<Vec<_>> = (call.arguments.iter())
        .map(|arg| {
            let arg = (arg.as_expression()).filter(|arg| is_short(arg) || is_sum(arg))?;
            let body = match arg {
                Expression::ArrowFunctionExpression(it) => Some(Range::from(it.body.span()).start),
                _ => None,
            };
            Some((arg.span().into(), body))
        })
        .collect();
    Some(Handler {
        body: call.span.into(),
        call: Some(Call {
            callee: call.callee.span().into(),
            args: args.filter(|_| is_plain)?,
        }),
    })
}

/// Where the name of a call ends, if its only argument is a function without a type of its own.
fn opening(call: &CallExpression) -> Option<usize> {
    fn is_name(expression: &Expression) -> bool {
        match expression {
            Expression::Identifier(_) => true,
            Expression::StaticMemberExpression(it) => is_name(&it.object),
            _ => false,
        }
    }
    let [argument] = call.arguments.as_slice() else {
        return None;
    };
    let is_plain = !call.optional
        && call.type_arguments.is_none()
        && is_name(&call.callee)
        && matches!(
            argument.as_expression(),
            Some(Expression::ArrowFunctionExpression(it)) if it.return_type.is_none()
        );
    is_plain.then(|| call.callee.span().end as usize)
}

/// A name, or a property of one.
fn is_path(expression: &Expression) -> bool {
    match expression {
        Expression::Identifier(_) => true,
        Expression::StaticMemberExpression(it) => !it.optional && is_path(&it.object),
        _ => false,
    }
}

/// One item of a list that has a name, by its number.
fn is_item(expression: &Expression) -> bool {
    let Expression::ComputedMemberExpression(it) = expression else {
        return false;
    };
    !it.optional && matches!(it.expression, Expression::NumericLiteral(_)) && is_path(&it.object)
}

/// Something that Prettier would never break.
fn is_short(expression: &Expression) -> bool {
    match expression {
        Expression::BooleanLiteral(_)
        | Expression::NullLiteral(_)
        | Expression::NumericLiteral(_)
        | Expression::StringLiteral(_) => true,
        Expression::UnaryExpression(it) => match it.operator {
            UnaryOperator::UnaryNegation => {
                matches!(it.argument, Expression::NumericLiteral(_))
            }
            UnaryOperator::LogicalNot => is_path(&it.argument),
            _ => false,
        },
        Expression::ArrowFunctionExpression(it) => it.body.as_expression().is_some_and(|body| {
            !matches!(body, Expression::ArrowFunctionExpression(_)) && is_short(body)
        }),
        _ => is_path(expression),
    }
}

/// A function that calculates something with one sign, which has to stay on a line.
fn is_sum(expression: &Expression) -> bool {
    let Expression::ArrowFunctionExpression(it) = expression else {
        return false;
    };
    let (left, right) = match it.body.as_expression() {
        Some(Expression::BinaryExpression(it)) => (&it.left, &it.right),
        Some(Expression::LogicalExpression(it)) => (&it.left, &it.right),
        _ => return false,
    };
    is_short(left) && is_short(right)
}

fn contained(container: &JSXExpressionContainer) -> (Range, Literal) {
    let literal = container
        .expression
        .as_expression()
        .map_or(Literal::Other, literal);
    (container.expression.span().into(), literal)
}

/// Wrappers that render the component they receive once.
pub fn is_wrapper(callee: &Expression) -> bool {
    let name = match callee {
        Expression::Identifier(it) => it.name.as_str(),
        Expression::StaticMemberExpression(it) => it.property.name.as_str(),
        _ => return false,
    };
    matches!(name, "memo" | "forwardRef" | "observer")
        || name.strip_prefix("with").is_some_and(|rest| {
            rest.starts_with(|c: char| c.is_ascii_uppercase())
                && rest
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '$')
        })
}

impl Reader<'_> {
    fn within(&mut self, span: Span, visit: impl FnOnce(&mut Self)) {
        self.scopes.push(span.into());
        self.parsed.regions.push(span.into());
        visit(self);
        self.scopes.pop();
    }

    fn in_call(&mut self, visit: impl FnOnce(&mut Self)) {
        self.calls += 1;
        visit(self);
        self.calls -= 1;
    }

    /// The closest call around the current node.
    fn call(&self) -> Option<Place> {
        self.frames
            .iter()
            .rev()
            .find_map(|frame| match &frame.node {
                Node::Around(by @ Around::Call(_)) => Some(Place {
                    by: by.clone(),
                    at: frame.at,
                }),
                _ => None,
            })
    }

    /// What decides that a node at `at` appears where it does.
    fn place(&self, at: usize) -> Place {
        for (index, frame) in self.frames.iter().enumerate().rev() {
            match &frame.node {
                Node::Around(by) => {
                    return Place {
                        by: by.clone(),
                        at: frame.at,
                    };
                }
                Node::Function => {
                    let outer = self.frames[..index]
                        .iter()
                        .rfind(|f| !matches!(f.node, Node::Parentheses));
                    // A callback or a render prop.
                    let is_passed = outer.is_some_and(|f| {
                        matches!(
                            f.node,
                            Node::Braces | Node::Around(Around::Call(_) | Around::Expression)
                        )
                    });
                    if !is_passed {
                        return Place {
                            by: Around::Root,
                            at,
                        };
                    }
                }
                Node::Element | Node::Braces | Node::Parentheses | Node::Other => {}
            }
        }
        Place {
            by: Around::Expression,
            at,
        }
    }

    /// The same for an element, unless it is a child of another one.
    fn outside(&self, span: Span) -> Option<Place> {
        let is_child = matches!(self.frames.last().map(|f| &f.node), Some(Node::Element));
        (!is_child).then(|| self.place(span.start as usize))
    }

    /// An element with its parentheses, and the code around those.
    fn context(&self, span: Span) -> (Range, Context) {
        let mut outer: Range = span.into();
        let mut frames = self.frames.iter().rev().peekable();
        while let Some(frame) = frames.next_if(|f| f.code == Code::Parentheses) {
            outer = frame.range;
        }
        let mut frame = || {
            frames
                .next()
                .map_or((Code::Other, outer), |f| (f.code, f.range))
        };
        let (code, function) = frame();
        let context = match code {
            Code::Element => Context::Element,
            Code::List | Code::Call(_) => Context::List,
            Code::Prefix | Code::Return => Context::Prefix,
            Code::Logical(right) if right == outer.start && frame().0 == Code::Braces => {
                Context::Prefix
            }
            Code::Condition(index) => Context::Condition(index),
            Code::Arrow(body) if body == outer.start => {
                let (called, call) = frame();
                let (mut around, mut braces) = frame();
                if around == Code::Chain {
                    (around, braces) = frame();
                }
                match called {
                    Code::Call(open) if around == Code::Braces => {
                        Context::Callback(open.map(|open| Passed {
                            braces: braces.start,
                            call,
                            open,
                            start: function.start,
                        }))
                    }
                    _ => Context::Prefix,
                }
            }
            _ => Context::Other,
        };
        (outer, context)
    }

    fn declare(
        &mut self,
        name: &BindingIdentifier,
        span: Span,
        (props, every): (Option<Props>, Option<Every>),
        defaults: Defaults,
        is_code: bool,
    ) {
        if let Some(scope) = self.scopes.last() {
            self.parsed.declarations.push(Declaration {
                name: name.name.to_string(),
                at: name.span.start as usize,
                range: span.into(),
                scope: *scope,
                props,
                every,
                defaults,
                is_component: is_code && name.name.starts_with(|c: char| c.is_ascii_uppercase()),
                is_top: self.scopes.len() == 1,
            });
        }
    }

    fn ignore(&mut self, expression: &Expression) {
        if let Expression::Identifier(it) = expression {
            self.ignored.insert(it.span.start);
        }
    }
}

impl<'a> Visit<'a> for Reader<'_> {
    fn enter_node(&mut self, kind: AstKind<'a>) {
        let mut at = kind.span().start;
        if matches!(kind, AstKind::IfStatement(_) | AstKind::SwitchStatement(_)) {
            self.parsed.branches.push(at as usize);
        }
        let node = match kind {
            AstKind::ConditionalExpression(_)
            | AstKind::IfStatement(_)
            | AstKind::SwitchStatement(_)
            | AstKind::LogicalExpression(_) => {
                self.conditions += 1;
                Node::Around(Around::Condition)
            }
            AstKind::ForStatement(_)
            | AstKind::ForInStatement(_)
            | AstKind::ForOfStatement(_)
            | AstKind::WhileStatement(_)
            | AstKind::DoWhileStatement(_) => Node::Around(Around::Loop),
            AstKind::CallExpression(it) => {
                let (name, span) = match &it.callee {
                    Expression::Identifier(it) => (it.name.to_string(), it.span),
                    Expression::StaticMemberExpression(it) => {
                        (it.property.name.to_string(), it.property.span)
                    }
                    Expression::PrivateFieldExpression(it) => {
                        (format!("#{}", it.field.name), it.field.span)
                    }
                    callee => (String::new(), callee.span()),
                };
                at = span.start;
                Node::Around(Around::Call(name))
            }
            AstKind::ImportExpression(_) => Node::Around(Around::Call(String::new())),
            AstKind::JSXAttribute(_) => Node::Around(Around::Prop),
            AstKind::JSXExpressionContainer(_) | AstKind::JSXSpreadChild(_) => {
                let around = self.frames.last().map(|f| &f.node);
                // The attribute around braces says more than they do.
                match around {
                    Some(Node::Around(Around::Prop)) => Node::Braces,
                    _ => Node::Around(Around::Expression),
                }
            }
            AstKind::VariableDeclarator(it) => match &it.id {
                BindingPattern::BindingIdentifier(id) => {
                    Node::Around(Around::Variable(id.name.to_string()))
                }
                _ => Node::Other,
            },
            AstKind::Function(_)
            | AstKind::ArrowFunctionExpression(_)
            | AstKind::StaticBlock(_) => Node::Function,
            AstKind::ParenthesizedExpression(_) => Node::Parentheses,
            AstKind::JSXElement(_) | AstKind::JSXFragment(_) => Node::Element,
            _ => Node::Other,
        };
        let code = match kind {
            AstKind::JSXElement(_) | AstKind::JSXFragment(_) => Code::Element,
            AstKind::JSXExpressionContainer(_) | AstKind::JSXSpreadChild(_) => Code::Braces,
            AstKind::ParenthesizedExpression(_) => Code::Parentheses,
            AstKind::ArrayExpression(_) => Code::List,
            AstKind::CallExpression(it) => Code::Call(opening(it)),
            AstKind::ChainExpression(_) => Code::Chain,
            AstKind::ReturnStatement(_) => Code::Return,
            AstKind::VariableDeclarator(_)
            | AstKind::ObjectProperty(_)
            | AstKind::ExportDefaultDeclaration(_)
            | AstKind::TSExportAssignment(_) => Code::Prefix,
            AstKind::ArrowFunctionExpression(it) => match it.body.as_expression() {
                Some(body) => Code::Arrow(body.span().start as usize),
                None => Code::Other,
            },
            AstKind::LogicalExpression(it) => Code::Logical(it.right.span().start as usize),
            AstKind::ConditionalExpression(it) => {
                let around = self.frames.last().map(|f| f.code);
                self.parsed.conditionals.push(Conditional {
                    range: it.span.into(),
                    test: it.test.span().into(),
                    yes: branch(&it.consequent),
                    no: branch(&it.alternate),
                    free: matches!(around, Some(Code::Braces | Code::Return)),
                });
                Code::Condition(self.parsed.conditionals.len() - 1)
            }
            _ => Code::Other,
        };
        self.frames.push(Frame {
            node,
            at: at as usize,
            range: kind.span().into(),
            code,
        });
    }

    fn leave_node(&mut self, _: AstKind<'a>) {
        if let Some(frame) = self.frames.pop()
            && matches!(frame.node, Node::Around(Around::Condition))
        {
            self.conditions -= 1;
        }
    }

    fn visit_program(&mut self, it: &Program<'a>) {
        self.within(it.span, |v| walk::walk_program(v, it));
    }

    fn visit_block_statement(&mut self, it: &BlockStatement<'a>) {
        self.within(it.span, |v| walk::walk_block_statement(v, it));
    }

    fn visit_function_body(&mut self, it: &FunctionBody<'a>) {
        self.within(it.span, |v| walk::walk_function_body(v, it));
    }

    fn visit_static_block(&mut self, it: &StaticBlock<'a>) {
        self.within(it.span, |v| walk::walk_static_block(v, it));
    }

    fn visit_ts_module_block(&mut self, it: &TSModuleBlock<'a>) {
        self.within(it.span, |v| walk::walk_ts_module_block(v, it));
    }

    fn visit_switch_statement(&mut self, it: &SwitchStatement<'a>) {
        self.within(it.span, |v| walk::walk_switch_statement(v, it));
    }

    fn visit_for_statement(&mut self, it: &ForStatement<'a>) {
        self.within(it.span, |v| walk::walk_for_statement(v, it));
    }

    fn visit_for_in_statement(&mut self, it: &ForInStatement<'a>) {
        self.within(it.span, |v| walk::walk_for_in_statement(v, it));
    }

    fn visit_for_of_statement(&mut self, it: &ForOfStatement<'a>) {
        self.within(it.span, |v| walk::walk_for_of_statement(v, it));
    }

    fn visit_function(&mut self, it: &Function<'a>, flags: ScopeFlags) {
        if it.r#type == FunctionType::FunctionDeclaration
            && it.body.is_some()
            && let Some(id) = &it.id
        {
            let given = defaults(
                &it.params,
                it.body.as_deref().map(Body::Block),
                &self.constants,
            );
            let props = (parameter(&it.params), every_parameter(&it.params));
            self.declare(id, it.span, props, given, true);
        }
        self.parsed.regions.push(it.span.into());
        walk::walk_function(self, it, flags);
    }

    fn visit_arrow_function_expression(&mut self, it: &ArrowFunctionExpression<'a>) {
        self.parsed.regions.push(it.span.into());
        self.parsed.arrows.extend(arrow(self.source, it));
        walk::walk_arrow_function_expression(self, it);
    }

    fn visit_string_literal(&mut self, it: &StringLiteral<'a>) {
        self.parsed.verbatim.push(it.span.into());
        self.parsed.strings.push((it.span.into(), false));
    }

    fn visit_jsx_attribute_value(&mut self, it: &JSXAttributeValue<'a>) {
        if let JSXAttributeValue::StringLiteral(text) = it {
            self.parsed.verbatim.push(text.span.into());
            self.parsed.strings.push((text.span.into(), true));
            return;
        }
        walk::walk_jsx_attribute_value(self, it);
    }

    fn visit_import_declaration(&mut self, it: &ImportDeclaration<'a>) {
        let named = (it.specifiers.iter().flatten())
            .filter(|s| matches!(s, ImportDeclarationSpecifier::ImportSpecifier(_)));
        let spans: Vec<Range> = named.map(|s| s.span().into()).collect();
        if let (Some(first), Some(last)) = (spans.first(), spans.last()) {
            let before = &self.source[..first.start];
            let after = &self.source[last.end..];
            if let (Some(start), Some(end)) = (before.rfind('{'), after.find('}')) {
                let outer = Range {
                    start,
                    end: last.end + end + 1,
                };
                let inner = Range {
                    start: first.start,
                    end: last.end,
                };
                self.parsed.braces.push((outer, inner));
            }
        }
        walk::walk_import_declaration(self, it);
    }

    fn visit_object_expression(&mut self, it: &ObjectExpression<'a>) {
        if let (Some(first), Some(last)) = (it.properties.first(), it.properties.last()) {
            let inner = Range {
                start: Range::from(first.span()).start,
                end: Range::from(last.span()).end,
            };
            self.parsed.braces.push((it.span.into(), inner));
            let names = it.properties.iter().filter_map(member_name).collect();
            self.parsed.objects.push((it.span.into(), names));
        }
        walk::walk_object_expression(self, it);
    }

    fn visit_template_element(&mut self, it: &TemplateElement<'a>) {
        self.parsed.verbatim.push(it.span.into());
    }

    fn visit_class(&mut self, it: &Class<'a>) {
        if it.r#type == ClassType::ClassDeclaration
            && let Some(id) = &it.id
        {
            self.declare(id, it.span, (None, None), Vec::new(), true);
        }
        if let Some(heritage) = &it.heritage {
            self.ignore(&heritage.expression);
        }
        walk::walk_class(self, it);
    }

    fn visit_variable_declarator(&mut self, it: &VariableDeclarator<'a>) {
        if it.init.is_some()
            && let BindingPattern::BindingIdentifier(id) = &it.id
        {
            let is_code = it.init.as_ref().is_some_and(is_function);
            let given = variable_function(it)
                .map(|(params, body)| defaults(params, body, &self.constants))
                .unwrap_or_default();
            let props = (variable_props(it), every_in_variable(it));
            self.declare(id, it.span, props, given, is_code);
        }
        walk::walk_variable_declarator(self, it);
    }

    // Types, exports and closing tags do not render anything.
    fn visit_ts_type(&mut self, _: &TSType<'a>) {}
    fn visit_ts_interface_heritage(&mut self, _: &TSInterfaceHeritage<'a>) {}
    fn visit_ts_class_implements(&mut self, _: &TSClassImplements<'a>) {}
    fn visit_export_specifier(&mut self, _: &ExportSpecifier<'a>) {}
    fn visit_jsx_closing_element(&mut self, _: &JSXClosingElement<'a>) {}
    fn visit_jsx_member_expression(&mut self, _: &JSXMemberExpression<'a>) {}

    fn visit_export_default_declaration(&mut self, it: &ExportDefaultDeclaration<'a>) {
        if let Some(expression) = it.declaration.as_expression() {
            self.ignore(expression);
        }
        walk::walk_export_default_declaration(self, it);
    }

    fn visit_ts_export_assignment(&mut self, it: &TSExportAssignment<'a>) {
        self.ignore(&it.expression);
        walk::walk_ts_export_assignment(self, it);
    }

    fn visit_static_member_expression(&mut self, it: &StaticMemberExpression<'a>) {
        self.ignore(&it.object);
        walk::walk_static_member_expression(self, it);
    }

    fn visit_computed_member_expression(&mut self, it: &ComputedMemberExpression<'a>) {
        self.ignore(&it.object);
        walk::walk_computed_member_expression(self, it);
    }

    fn visit_private_field_expression(&mut self, it: &PrivateFieldExpression<'a>) {
        self.ignore(&it.object);
        walk::walk_private_field_expression(self, it);
    }

    // Calling a helper or wrapping a component once does not repeat it. Being handed to any other call may.
    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        if let Expression::Identifier(callee) = &it.callee {
            self.called.insert(callee.span.start);
        }
        if is_wrapper(&it.callee) {
            for argument in &it.arguments {
                if let Argument::Identifier(argument) = argument {
                    self.called.insert(argument.span.start);
                }
            }
        }
        self.in_call(|v| walk::walk_call_expression(v, it));
    }

    fn visit_import_expression(&mut self, it: &ImportExpression<'a>) {
        self.in_call(|v| walk::walk_import_expression(v, it));
    }

    fn visit_identifier_reference(&mut self, it: &IdentifierReference<'a>) {
        let at = it.span.start;
        if !self.ignored.contains(&at) {
            self.parsed.references.push(Reference {
                name: it.name.to_string(),
                at: at as usize,
                repeated: self.calls > usize::from(self.called.contains(&at)),
            });
        }
    }

    fn visit_jsx_element(&mut self, it: &JSXElement<'a>) {
        let opening = &it.opening_element;
        let tag = match &opening.name {
            JSXElementName::IdentifierReference(id) => Tag::Name(id.name.to_string()),
            JSXElementName::MemberExpression(member) => match &member.object {
                JSXMemberExpressionObject::IdentifierReference(object) => {
                    Tag::Member(object.name.to_string(), member.property.name.to_string())
                }
                _ => Tag::Other,
            },
            JSXElementName::Identifier(id) => Tag::Html(id.name.to_string()),
            _ => Tag::Other,
        };
        let is_drawing = matches!(&tag, Tag::Html(name) if name == "svg");
        let name = opening.name.span();
        let name_end = opening.type_arguments.as_ref().map_or(name, |t| t.span);
        let (outer, context) = self.context(it.span);
        self.parsed.elements.push(Element {
            range: it.span.into(),
            tag,
            fragment: false,
            drawing: self.drawings > 0,
            name: name.into(),
            opening: opening.span.into(),
            name_end: name_end.end as usize,
            attributes: opening.attributes.iter().map(attribute).collect(),
            children: it.children.iter().map(child).collect(),
            places: it.children.iter().map(|c| c.span().into()).collect(),
            closing: it.closing_element.as_ref().map(|c| c.span.start as usize),
            closing_name: (it.closing_element.as_ref()).map(|c| c.name.span().into()),
            repeated: self.calls > 0,
            conditional: self.conditions > 0,
            call: self.call(),
            place: self.outside(it.span),
            outer,
            context,
            slots: slots(&it.children),
            held: held(&opening.attributes, self.source),
        });
        self.drawings += usize::from(is_drawing);
        walk::walk_jsx_element(self, it);
        self.drawings -= usize::from(is_drawing);
    }

    fn visit_jsx_fragment(&mut self, it: &JSXFragment<'a>) {
        let opening: Range = it.opening_fragment.span.into();
        let (outer, context) = self.context(it.span);
        self.parsed.elements.push(Element {
            range: it.span.into(),
            tag: Tag::Other,
            fragment: true,
            drawing: false,
            name: opening,
            opening,
            name_end: opening.end,
            attributes: Vec::new(),
            children: it.children.iter().map(child).collect(),
            places: it.children.iter().map(|c| c.span().into()).collect(),
            closing_name: None,
            closing: Some(it.closing_fragment.span.start as usize),
            repeated: self.calls > 0,
            conditional: self.conditions > 0,
            call: self.call(),
            place: self.outside(it.span),
            outer,
            context,
            slots: slots(&it.children),
            held: Vec::new(),
        });
        walk::walk_jsx_fragment(self, it);
    }
}

fn attribute(item: &JSXAttributeItem) -> Attribute {
    let it = match item {
        JSXAttributeItem::SpreadAttribute(it) => return Attribute::Spread(it.span.into()),
        JSXAttributeItem::Attribute(it) => it,
    };
    Attribute::Named {
        name: match &it.name {
            JSXAttributeName::Identifier(name) => name.name.to_string(),
            JSXAttributeName::NamespacedName(name) => {
                format!("{}:{}", name.namespace.name, name.name.name)
            }
        },
        range: it.span.into(),
        name_end: it.name.span().end as usize,
        value: it.value.as_ref().map(|value| {
            let initializer = match value {
                JSXAttributeValue::StringLiteral(_) => Initializer::Quoted,
                JSXAttributeValue::ExpressionContainer(container) => {
                    let (range, literal) = contained(container);
                    Initializer::Expression(range, literal)
                }
                _ => Initializer::Other,
            };
            (value.span().into(), initializer)
        }),
    }
}

fn child(child: &JSXChild) -> Child {
    match child {
        JSXChild::Text(it) => Child::Text(it.span.into()),
        JSXChild::Element(it) => Child::Element(it.span.into()),
        JSXChild::Fragment(it) => Child::Element(it.span.into()),
        JSXChild::ExpressionContainer(it) => match &it.expression {
            JSXExpression::EmptyExpression(_) => Child::Empty,
            _ => {
                let (range, literal) = contained(it);
                Child::Expression(it.span.into(), range, literal)
            }
        },
        JSXChild::Spread(it) => {
            Child::Expression(it.span.into(), it.expression.span().into(), Literal::Other)
        }
    }
}
