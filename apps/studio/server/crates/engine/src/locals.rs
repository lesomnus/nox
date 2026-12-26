//! What a part of a file needs from the code around it. `locals.ts` has the same rules.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};

use oxc::allocator::Allocator;
use oxc::ast::ast::{self, *};
use oxc::ast_visit::{Visit, walk};
use oxc::parser::Parser;
use oxc::span::{GetSpan, SourceType, Span};
use oxc::syntax::operator::{BinaryOperator, LogicalOperator, UnaryOperator};
use oxc::syntax::scope::ScopeFlags;

use crate::edit::Change;
use crate::error::EditError;
use crate::parse::Range;
use crate::style::Style;
use crate::types::{self, Member, Param, Type, name_in, union, wide_of, word};
use crate::values::{
    Callback, Kind, Op, Value, called, function_of, global, is_hook, is_list_again, method_of, op,
    plain, value_of,
};

/// How a name gets its value, which decides about how to give it a type.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Origin {
    Constant,
    State,
    Type,
    Other,
}

#[derive(Debug)]
struct Binding {
    name: String,
    at: usize,
    scope: Range,
    value: Value,
    origin: Origin,
    /// Its module and the name it has there, if it is imported.
    import: Option<(String, String)>,
}

#[derive(Debug)]
struct Reference {
    name: String,
    at: usize,
    /// All that braces between tags have.
    alone: bool,
    /// Nothing looks at what a call of it gives back.
    quiet: bool,
    /// A call with one value that is no function.
    simple: bool,
    /// The name with the members that code looks at, such as `user.name`.
    path: Vec<String>,
    /// All of that is what braces between tags have.
    shown: bool,
    tag: bool,
}

/// Code that finds out more about a value than its type says.
#[derive(Debug)]
struct Test {
    range: Range,
    /// Where the result matters.
    reach: Range,
    /// Even for a text or a number.
    equal: bool,
}

/// What a value is not.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Not {
    /// Neither `null` nor `undefined`.
    Nothing,
    Null,
    Undefined,
}

/// What a test at a place found out for sure.
#[derive(Debug, Clone)]
struct Fact {
    /// The name that the path starts with.
    name: String,
    at: usize,
    /// How many parts of the path it is about.
    length: usize,
    not: Not,
}

/// Code that decides about something.
#[derive(Debug)]
struct Condition {
    range: Range,
    /// The parts that can find out something even about a text.
    equal: Vec<Range>,
    /// What is certain if it holds, and if it does not.
    holds: Vec<Fact>,
    fails: Vec<Fact>,
}

/// The value of a property such as `onClick`.
#[derive(Debug, Clone)]
struct Handler {
    range: Range,
    name: String,
    /// The element as it is written.
    tag: String,
    html: bool,
    /// Parameters without a type, which the element gives them.
    untyped: bool,
    is_function: bool,
    value: Value,
}

/// One that a new component gets, and its value where it is used.
#[derive(Debug)]
pub struct Prop {
    pub own: types::Prop,
    pub value: String,
}

#[derive(Debug, Default)]
pub struct Needs {
    pub props: Vec<Prop>,
    /// Code that stays with the use of the component, with the prop that has it.
    pub moved: Vec<Change>,
    /// The local names of the imports.
    pub imports: HashSet<String>,
    /// The types of the file that a component in another one needs, in the order of their use.
    pub types: Vec<String>,
}

/// What the file says about a type, if it declares it once.
#[derive(Debug)]
struct Declared {
    members: Option<Vec<Member>>,
    kind: Option<Type>,
    extended: bool,
}

/// The names of a file with what the source says about their values.
#[derive(Debug)]
pub struct Locals<'s> {
    source: &'s str,
    style: &'s Style,
    bindings: Vec<Binding>,
    references: Vec<Reference>,
    /// Both by their name.
    named: HashMap<String, Vec<usize>>,
    uses: HashMap<String, Vec<usize>>,
    /// Code that belongs to the component around it, and where the function starts that it is in.
    bound: Vec<(String, usize, Option<usize>)>,
    tests: Vec<Test>,
    facts: Vec<(Fact, Range)>,
    /// Conditions with a name, which tell the same where code looks at that.
    aliases: Vec<(String, usize, Condition)>,
    functions: Vec<Range>,
    handlers: Vec<Handler>,
    assigned: HashSet<String>,
    types: HashMap<String, Option<Declared>>,
    scope: Range,
    /// The function around it.
    outer: Range,
    /// The names of a loop, whose values nothing tells.
    in_loop: bool,
    marks: Marks,
    /// What is known about the values of the bindings.
    known: RefCell<HashMap<usize, Value>>,
    /// The functions whose result is about to be known.
    opened: RefCell<HashSet<usize>>,
}

/// Where the names are that code uses in some way.
#[derive(Debug, Default)]
struct Marks {
    alone: HashSet<usize>,
    quiet: HashSet<usize>,
    simple: HashSet<usize>,
    shown: HashSet<usize>,
    tags: HashSet<usize>,
    paths: HashMap<usize, Vec<String>>,
}

const FILE: Range = Range {
    start: 0,
    end: usize::MAX,
};
const NOX: &str = "@lesomnus/nox";

fn refused(reason: String) -> EditError {
    EditError::NeedsScope(reason)
}
fn tied(name: &str) -> EditError {
    refused(format!(
        "{name} belongs to the component around it. Select less, or change it in the source."
    ))
}
fn declared(name: &str) -> EditError {
    refused(format!(
        "{name} is declared in this file, which the new file cannot use. Create the component in this file instead."
    ))
}
fn changing(name: &str) -> EditError {
    refused(format!(
        "The code around the selection changes {name}, and a property could not follow. Select less, or make it a state in the source."
    ))
}
fn checked(name: &str) -> EditError {
    refused(format!(
        "The code around the selection checks what {name} is, and a property would not know the result. Select the check as well, or select less."
    ))
}
fn inner(name: &str, what: &str) -> EditError {
    refused(format!(
        "{name} is a {what} that only the code around the selection has. Move it to the top of the file first, or select less."
    ))
}
fn kept(name: &str) -> EditError {
    refused(format!(
        "React keeps the name {name} for itself, so no property can have it. Give it another name in the source, or select less."
    ))
}
fn tall(name: &str) -> EditError {
    refused(format!(
        "The type of {name} takes several lines. Give it a name at the top of the file, or select less."
    ))
}
fn untyped(Binding { name, origin, .. }: &Binding) -> EditError {
    refused(match origin {
        Origin::Constant => format!(
            "Studio cannot work out the type of {name}. Give it one in the source, e.g. const {name}: number = …, or select less."
        ),
        Origin::State => format!(
            "Studio cannot work out the type of {name}. Give its state one in the source, e.g. useState<number>(…), or select less."
        ),
        _ => format!(
            "Studio cannot work out the type of {name}. Write its type in the source, or select less."
        ),
    })
}

/// Whether the handlers of a component of Nox have a type that depends on its other properties.
fn is_generic(component: &str) -> bool {
    matches!(
        component,
        "ActivityHeatmap"
            | "CardStack"
            | "DatePicker"
            | "Form"
            | "SearchChoiceDialog"
            | "SearchChoiceList"
            | "Section"
            | "SplitLayout"
            | "TableColumnFilter"
            | "TableColumnFilterDialog"
            | "ValueMenu"
    )
}

/// The object type of a declaration, or none in it if it is something else.
fn object_type(statement: &Statement, source: &str) -> Option<(String, Option<Declared>)> {
    let alias = |it: &TSTypeAliasDeclaration| {
        let found = it.type_parameters.is_none().then(|| Declared {
            members: None,
            kind: Some(types::read(&it.type_annotation, source)),
            extended: false,
        });
        (it.id.name.to_string(), found)
    };
    let interface = |it: &TSInterfaceDeclaration| {
        let found = it.type_parameters.is_none().then(|| Declared {
            members: Some(types::members(&it.body.body, source)),
            kind: None,
            extended: !it.extends.is_empty(),
        });
        (it.id.name.to_string(), found)
    };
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

fn within<'e, 'a>(it: &'e Expression<'a>) -> &'e Expression<'a> {
    match it {
        Expression::ParenthesizedExpression(it) => within(&it.expression),
        it => it,
    }
}

/// The name that a chain such as `user?.name` starts with, and all of its parts.
fn chain_of(it: &Expression) -> Option<(String, usize, usize)> {
    fn member(it: &StaticMemberExpression) -> Option<(String, usize, usize)> {
        let (name, at, length) = chain_of(&it.object)?;
        Some((name, at, length + 1))
    }
    match within(it) {
        Expression::Identifier(it) => Some((it.name.to_string(), it.span.start as usize, 1)),
        Expression::StaticMemberExpression(it) => member(it),
        Expression::ChainExpression(it) => match &it.expression {
            ChainElement::StaticMemberExpression(it) => member(it),
            _ => None,
        },
        _ => None,
    }
}

/// What is certain if a condition holds, or if it does not.
fn facts_of(it: &Expression, holds: bool) -> Vec<Fact> {
    let it = within(it);
    if let Some((name, at, all)) = chain_of(it).filter(|_| holds) {
        // Something can only have a member if it is there.
        let fact = |length| Fact {
            name: name.clone(),
            at,
            length,
            not: Not::Nothing,
        };
        return (1..=all).map(fact).collect();
    }
    match it {
        Expression::UnaryExpression(it) if it.operator == UnaryOperator::LogicalNot => {
            facts_of(&it.argument, !holds)
        }
        Expression::LogicalExpression(it) => {
            let both = if holds {
                LogicalOperator::And
            } else {
                LogicalOperator::Or
            };
            if it.operator != both {
                return Vec::new();
            }
            let mut facts = facts_of(&it.left, holds);
            facts.extend(facts_of(&it.right, holds));
            facts
        }
        Expression::BinaryExpression(it) => {
            let nothing = match within(&it.right) {
                Expression::NullLiteral(_) => Not::Null,
                Expression::Identifier(it) if it.name == "undefined" => Not::Undefined,
                _ => return Vec::new(),
            };
            let not = match (it.operator, holds) {
                (BinaryOperator::Inequality, true) | (BinaryOperator::Equality, false) => {
                    Not::Nothing
                }
                (BinaryOperator::StrictInequality, true)
                | (BinaryOperator::StrictEquality, false) => nothing,
                _ => return Vec::new(),
            };
            let chain = chain_of(&it.left);
            let fact = chain.map(|(name, at, length)| Fact {
                name,
                at,
                length,
                not,
            });
            fact.into_iter().collect()
        }
        _ => Vec::new(),
    }
}

/// Whether nothing behind a statement runs after it.
fn leaves(it: &Statement) -> bool {
    match it {
        Statement::BlockStatement(it) => it.body.last().is_some_and(leaves),
        Statement::ReturnStatement(_) | Statement::ThrowStatement(_) => true,
        _ => false,
    }
}

/// The parts of a condition that can find out something even about a text.
#[derive(Default)]
struct Parts(Vec<Range>);

impl Parts {
    /// A function can say what the type of an argument is.
    fn guard(&mut self, call: &CallExpression) {
        let arguments = call.arguments.iter().filter_map(Argument::as_expression);
        let arguments = arguments.filter(|a| chain_of(a).is_some());
        self.0.extend(arguments.map(|a| Range::from(a.span())));
    }
}

impl<'a> Visit<'a> for Parts {
    fn visit_function(&mut self, _: &Function<'a>, _: ScopeFlags) {}

    fn visit_arrow_function_expression(&mut self, _: &ArrowFunctionExpression<'a>) {}

    fn visit_binary_expression(&mut self, it: &BinaryExpression<'a>) {
        if it.operator.is_equality()
            || matches!(it.operator, BinaryOperator::In | BinaryOperator::Instanceof)
        {
            self.0.push(it.span.into());
        }
        walk::walk_binary_expression(self, it);
    }

    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        self.guard(it);
        walk::walk_call_expression(self, it);
    }
}

fn condition(it: &Expression) -> Condition {
    let mut parts = Parts::default();
    parts.visit_expression(it);
    Condition {
        range: it.span().into(),
        equal: parts.0,
        holds: facts_of(it, true),
        fails: facts_of(it, false),
    }
}

/// The names in a target of an assignment.
struct Targets<'t>(&'t mut HashSet<String>);

impl<'a> Visit<'a> for Targets<'_> {
    fn visit_identifier_reference(&mut self, it: &IdentifierReference<'a>) {
        self.0.insert(it.name.to_string());
    }
}

/// Where the names are of everything with one.
fn by_name<'n>(all: impl Iterator<Item = &'n str>) -> HashMap<String, Vec<usize>> {
    let mut named: HashMap<String, Vec<usize>> = HashMap::new();
    for (index, name) in all.enumerate() {
        named.entry(name.into()).or_default().push(index);
    }
    named
}

fn is_node(it: &Type) -> bool {
    it.is(&["React.ReactNode"]) || matches!(it, Type::Named(name, _) if name == "ReactNode")
}

/// Whether a type has this name in it, and not as a part of something else.
fn has_word(text: &str, word: &str) -> bool {
    let is_part = |c: char| c.is_ascii_alphanumeric() || matches!(c, '_' | '$' | '"' | '\'' | '`');
    text.match_indices(word).any(|(at, _)| {
        !text[..at].ends_with(|c| is_part(c) || c == '.')
            && !text[at + word.len()..].starts_with(is_part)
    })
}

fn setter_of(kind: Type) -> Type {
    let value = Param {
        name: "value".into(),
        kind,
    };
    Type::Function(vec![value], Box::new(word("void")))
}

fn is_event(name: &str) -> bool {
    name.strip_prefix("on")
        .is_some_and(|rest| rest.starts_with(|c: char| c.is_ascii_uppercase()))
}

fn optional(kind: Type) -> Type {
    union([kind, word("undefined")])
}

/// Where a chain such as `user.name` starts, with its parts.
type Path = (usize, Vec<String>);

fn path_of(value: &Value) -> Option<Path> {
    match value {
        Value::Name(name, at) => Some((*at, vec![name.clone()])),
        Value::Op(Op::Sure, of) => path_of(of.first()?),
        Value::Member { of, name, .. } => {
            let (at, mut path) = path_of(of)?;
            path.push(name.clone());
            Some((at, path))
        }
        _ => None,
    }
}

impl<'s> Locals<'s> {
    pub fn read(source: &'s str, style: &'s Style) -> Self {
        let allocator = Allocator::default();
        let result = Parser::new(&allocator, source, SourceType::tsx()).parse();
        let mut types = HashMap::new();
        let declared = result.program.body.iter();
        for (name, found) in declared.filter_map(|s| object_type(s, source)) {
            let is_new = !types.contains_key(&name);
            types.insert(name, found.filter(|_| is_new));
        }
        let mut locals = Self {
            source,
            style,
            bindings: Vec::new(),
            references: Vec::new(),
            named: HashMap::new(),
            uses: HashMap::new(),
            bound: Vec::new(),
            tests: Vec::new(),
            facts: Vec::new(),
            aliases: Vec::new(),
            functions: Vec::new(),
            handlers: Vec::new(),
            assigned: HashSet::new(),
            types,
            scope: FILE,
            outer: FILE,
            in_loop: false,
            marks: Marks::default(),
            known: RefCell::default(),
            opened: RefCell::default(),
        };
        locals.visit_program(&result.program);
        locals.references.sort_by_key(|r| r.at);
        locals.named = by_name(locals.bindings.iter().map(|b| b.name.as_str()));
        locals.uses = by_name(locals.references.iter().map(|r| r.name.as_str()));
        locals.follow();
        locals
    }

    /// Looks for the code that uses the name of a condition.
    fn follow(&mut self) {
        // A condition can use others.
        for _ in 0..3 {
            for (name, at, own) in std::mem::take(&mut self.aliases) {
                let uses: Vec<usize> = (self.used(&name))
                    .filter(|r| self.resolve(&name, r.at).is_some_and(|b| b.at == at))
                    .map(|r| r.at)
                    .collect();
                let reaches: Vec<_> = (self.tests.iter())
                    .filter(|t| uses.iter().any(|at| t.range.contains(*at)))
                    .map(|t| {
                        let holds = self.facts.iter().any(|(fact, reach)| {
                            *reach == t.reach && t.range.contains(fact.at) && fact.name == name
                        });
                        (t.reach, holds)
                    })
                    .collect();
                if reaches.is_empty() {
                    self.aliases.push((name, at, own));
                    continue;
                }
                for (reach, holds) in reaches {
                    self.test(&own, reach, holds.then_some(true));
                }
            }
        }
    }

    fn used<'e>(&'e self, name: &str) -> impl Iterator<Item = &'e Reference> + use<'e, 's> {
        let all = self.uses.get(name).map_or(&[][..], Vec::as_slice);
        all.iter().map(|index| &self.references[*index])
    }

    /// The binding that a name has at a place.
    fn index_of(&self, name: &str, at: usize) -> Option<usize> {
        let all = self.named.get(name)?.iter().copied();
        all.filter(|index| self.bindings[*index].scope.contains(at))
            .min_by_key(|index| self.bindings[*index].scope.len())
    }

    fn resolve(&self, name: &str, at: usize) -> Option<&Binding> {
        self.index_of(name, at).map(|index| &self.bindings[index])
    }

    fn own(&mut self, name: &BindingIdentifier, scope: Range) {
        self.add(name, scope, Value::Unknown, Origin::Other);
    }

    fn add(&mut self, name: &BindingIdentifier, scope: Range, value: Value, origin: Origin) {
        self.bindings.push(Binding {
            name: name.name.to_string(),
            at: name.span.start as usize,
            scope,
            value,
            origin,
            import: None,
        });
    }

    fn bind(&mut self, pattern: &BindingPattern, scope: Range, value: Value, origin: Origin) {
        match pattern {
            BindingPattern::BindingIdentifier(it) => self.add(it, scope, value, origin),
            BindingPattern::AssignmentPattern(it) => self.bind(&it.left, scope, value, origin),
            BindingPattern::ArrayPattern(it) => {
                let elements = it.elements.iter().filter_map(|e| e.as_binding_pattern());
                let rest = it.rest.iter().map(|rest| &rest.argument);
                for element in elements.chain(rest) {
                    self.bind(element, scope, Value::Unknown, Origin::Other);
                }
            }
            BindingPattern::ObjectPattern(it) => {
                let mut taken = Some(Vec::new());
                for element in &it.properties {
                    let key = name_in(&element.key);
                    let filled = matches!(element.value, BindingPattern::AssignmentPattern(_));
                    let value = match &key {
                        Some(name) => Value::Member {
                            of: Box::new(value.clone()),
                            name: name.clone(),
                            filled,
                        },
                        None => Value::Unknown,
                    };
                    taken = taken.zip(key).map(|(mut all, key)| {
                        all.push(key);
                        all
                    });
                    self.bind(&element.value, scope, value, Origin::Other);
                }
                if let Some(rest) = &it.rest {
                    let value =
                        taken.map_or(Value::Unknown, |taken| Value::Rest(Box::new(value), taken));
                    self.bind(&rest.argument, scope, value, Origin::Other);
                }
            }
        }
    }

    fn state(&mut self, pattern: &ArrayPattern, call: &CallExpression, scope: Range) {
        let given = (call.type_arguments.as_ref()).and_then(|t| t.params.first());
        let known = match (call.arguments.first(), given) {
            (first, Some(given)) => {
                let own = types::read(given, self.source);
                Value::Type(if first.is_some() { own } else { optional(own) })
            }
            (None, None) => Value::Unknown,
            (Some(first), None) => {
                let value = match (Callback::given(first), first.as_expression()) {
                    (Some(first), _) => op(Op::Call, [function_of(first, self.source)]),
                    (None, Some(first)) => value_of(first, self.source),
                    (None, None) => Value::Unknown,
                };
                op(Op::Wide, [value])
            }
        };
        for (index, element) in pattern.elements.iter().enumerate() {
            let Some(element) = element.as_binding_pattern() else {
                continue;
            };
            let is_filled = matches!(element, BindingPattern::AssignmentPattern(_));
            let (value, origin) = match index {
                0 if is_filled => (Value::Unknown, Origin::State),
                0 => (known.clone(), Origin::State),
                1 => (Value::Setter(Box::new(known.clone())), Origin::State),
                _ => (Value::Unknown, Origin::Other),
            };
            self.bind(element, scope, value, origin);
        }
        if let Some(rest) = &pattern.rest {
            let origin = match pattern.elements.len() {
                0 | 1 => Origin::State,
                _ => Origin::Other,
            };
            self.bind(&rest.argument, scope, Value::Unknown, origin);
        }
    }

    fn look(&mut self, range: Range, reach: Range, equal: bool) {
        self.tests.push(Test {
            range,
            reach,
            equal,
        });
    }

    /// Remembers a condition, and whether it holds in `reach`.
    fn test(&mut self, it: &Condition, reach: Range, holds: Option<bool>) {
        self.look(it.range, reach, false);
        for range in &it.equal {
            self.look(*range, reach, true);
        }
        let facts = match holds {
            Some(true) => it.holds.as_slice(),
            Some(false) => it.fails.as_slice(),
            None => &[],
        };
        self.facts.extend(facts.iter().map(|f| (f.clone(), reach)));
    }

    /// All that follows in the same block.
    fn below(&self, span: Span) -> Range {
        Range {
            start: span.end as usize,
            end: self.scope.end,
        }
    }

    fn within(&mut self, span: Span, visit: impl FnOnce(&mut Self)) {
        let scope = std::mem::replace(&mut self.scope, span.into());
        visit(self);
        self.scope = scope;
    }

    fn function(
        &mut self,
        span: Span,
        generics: Option<&TSTypeParameterDeclaration>,
        params: &FormalParameters,
        given: Vec<Value>,
        visit: impl FnOnce(&mut Self),
    ) {
        let range = Range::from(span);
        for it in generics.iter().flat_map(|t| &t.params) {
            self.own(&it.name, range);
        }
        let mut given = given.into_iter();
        for it in &params.items {
            let given = given.next().unwrap_or(Value::Unknown);
            let value = match &it.type_annotation {
                Some(t) => {
                    let own = types::read(&t.type_annotation, self.source);
                    Value::Type(if it.optional { optional(own) } else { own })
                }
                None if it.optional || it.initializer.is_some() => Value::Unknown,
                None => given,
            };
            self.bind(&it.pattern, range, value, Origin::Other);
        }
        if let Some(rest) = &params.rest {
            self.bind(&rest.rest.argument, range, Value::Unknown, Origin::Other);
        }
        self.functions.push(range);
        let outer = std::mem::replace(&mut self.outer, range);
        let in_loop = std::mem::take(&mut self.in_loop);
        self.within(span, visit);
        self.in_loop = in_loop;
        self.outer = outer;
    }

    fn arrow<'a>(&mut self, it: &ArrowFunctionExpression<'a>, given: Vec<Value>) {
        let generics = it.type_parameters.as_deref();
        self.function(it.span, generics, &it.params, given, |v| {
            walk::walk_arrow_function_expression(v, it);
        });
    }

    fn named<'a>(&mut self, it: &Function<'a>, flags: ScopeFlags, given: Vec<Value>) {
        if let Some(id) = &it.id {
            if it.r#type == FunctionType::FunctionExpression {
                self.own(id, it.span.into());
            } else {
                let value = function_of(Callback::Function(it), self.source);
                self.add(id, self.scope, value, Origin::Other);
            }
        }
        let generics = it.type_parameters.as_deref();
        self.function(it.span, generics, &it.params, given, |v| {
            walk::walk_function(v, it, flags);
        });
    }

    /// What the file says about a type with a name of its own.
    fn declaration(&self, it: &Type) -> Option<&Declared> {
        let Type::Named(name, at) = it else {
            return None;
        };
        self.resolve(name, *at).filter(|b| b.scope == FILE)?;
        self.types.get(name)?.as_ref()
    }

    /// A type without the names that the file gives to others.
    fn open(&self, it: &Type) -> Type {
        let mut own = it;
        for _ in 0..8 {
            match self.declaration(own).and_then(|d| d.kind.as_ref()) {
                Some(kind) => own = kind,
                None => break,
            }
        }
        own.clone()
    }

    /// The member of an object type with this name. It is `Some(None)` if the type has none, and
    /// nothing if the file does not say it.
    fn member_of(&self, it: &Type, name: &str) -> Option<Option<Member>> {
        let own = self.open(it);
        let declared = self.declaration(&own);
        let members = match &own {
            Type::Object(members) => Some(members),
            _ => declared.and_then(|d| d.members.as_ref()),
        };
        if let Some(members) = members {
            let mut all = members.iter().filter(|m| m.name.as_deref() == Some(name));
            return match (all.next(), all.next()) {
                (Some(_), Some(_)) => None,
                (Some(only), None) => Some(Some(only.clone())),
                _ => {
                    let is_open = declared.is_some_and(|d| d.extended);
                    let is_open = is_open || members.iter().any(|m| m.name.is_none());
                    (!is_open).then_some(None)
                }
            };
        }
        let Type::Text { parts, .. } = &own else {
            return None;
        };
        if parts.is_empty() {
            return None;
        }
        let all: Option<Vec<_>> = parts.iter().map(|t| self.member_of(t, name)).collect();
        let mut found: Vec<_> = all?.into_iter().flatten().collect();
        (found.len() < 2).then(|| found.pop())
    }

    /// Whether nothing that is no comparison can say more about a value than this type.
    fn is_solid(&self, it: &Type) -> bool {
        let own = self.open(it);
        match &own {
            Type::Text { .. } => own.is(&["string", "number", "bigint", "symbol", "Date"]),
            Type::Named(..) => self.declaration(&own).is_some_and(|d| d.members.is_some()),
            Type::Generic(name, ..) => name == "Omit",
            Type::Object(_) | Type::Array(..) | Type::Function(..) => true,
            _ => false,
        }
    }

    /// Whether a type cannot be `null` in a way that Studio does not see.
    fn is_known(&self, it: &Type) -> bool {
        match it {
            Type::Union(of) => of.iter().all(|t| self.is_known(&self.open(t))),
            Type::Text { text, .. } => {
                self.is_solid(it)
                    || wide_of(text).is_some()
                    || it.is(&["boolean", "null", "undefined", "void"])
            }
            _ => self.is_solid(it),
        }
    }

    /// Whether React can show every value of a type.
    fn is_showable(&self, it: &Type) -> bool {
        let own = self.open(it);
        match &own {
            Type::Union(of) => of.iter().all(|t| self.is_showable(t)),
            _ if is_node(&own) => true,
            Type::Text { text, .. } => {
                wide_of(text).is_some()
                    || own.is(&["string", "number", "boolean", "null", "undefined"])
            }
            _ => false,
        }
    }

    /// Whether code that something in `range` decides about has a place.
    fn is_seen(&self, r: &Reference, at: usize, any: bool) -> bool {
        (self.tests.iter())
            .any(|t| (any || t.equal) && t.range.contains(r.at) && t.reach.contains(at))
    }

    /// What the code around a place found out about the start of a path with a type. It is nothing
    /// if Studio cannot tell, and otherwise the type at that place.
    fn type_at(&self, binding: &Binding, path: &[String], it: &Type, at: usize) -> Option<Type> {
        let same = || Some(it.clone());
        if it.is(&["boolean"]) || is_node(it) {
            return same();
        }
        let open = self.open(it);
        let is_solid = self.is_solid(it);
        if is_solid && matches!(open, Type::Array(..) | Type::Function(..)) {
            return same();
        }
        // Its members say nothing but that it is there.
        let is_whole = open.sure().is_some_and(|rest| self.is_solid(&rest));
        let mut gone: Vec<&str> = Vec::new();
        for r in self.used(&binding.name) {
            if r.at == at || !r.path.starts_with(path) {
                continue;
            }
            let is_member = r.path.len() > path.len();
            if is_member && is_solid
                || !self.is_seen(r, at, !is_solid)
                || (self.resolve(&binding.name, r.at)).is_none_or(|b| b.at != binding.at)
            {
                continue;
            }
            // A member can say which one of several objects it is.
            if is_member && !is_whole {
                return None;
            }
            // Nobody knows when a function runs, and what a member is then.
            let mut functions = self.functions.iter();
            if path.len() > 1 && functions.any(|f| f.contains(at) && !f.contains(r.at)) {
                return None;
            }
            let facts = self.facts.iter().filter(|(fact, reach)| {
                fact.at == r.at && fact.length == path.len() && reach.contains(at)
            });
            let mut is_certain = false;
            for (Fact { not, .. }, _) in facts {
                is_certain = true;
                if *not != Not::Undefined {
                    gone.push("null");
                }
                if *not != Not::Null {
                    gone.push("undefined");
                }
            }
            if !is_certain {
                return None;
            }
        }
        if gone.is_empty() {
            return same();
        }
        let Type::Union(of) = &open else {
            return self.is_known(&open).then(|| it.clone());
        };
        // What is something is no empty text either.
        if of.iter().any(|t| t.is(&["\"\"", "''", "0", "false"])) {
            return None;
        }
        let left: Vec<_> = of.iter().filter(|t| !t.is(&gone)).cloned().collect();
        if left.len() == of.len() {
            return same();
        }
        (!left.is_empty()).then(|| union(left))
    }

    /// The member of which a place could need what the code around it found out.
    fn narrow_of<'r>(
        &self,
        found: &Binding,
        kind: &Type,
        r: &'r Reference,
        at: usize,
    ) -> Option<&'r [String]> {
        let mut own = Some(kind.clone());
        for length in 2..=r.path.len() {
            let path = &r.path[..length];
            let member = own
                .and_then(|own| self.open(&own).sure())
                .and_then(|rest| self.member_of(&rest, &path[length - 1])?);
            own = member.and_then(|m| {
                let kind = m.kind?;
                Some(if m.optional { optional(kind) } else { kind })
            });
            let is_seen = self.used(&found.name).any(|other| {
                other.at != r.at
                    && other.path.starts_with(path)
                    && self.is_seen(other, at, true)
                    && (self.resolve(&other.name, other.at)).is_some_and(|b| b.at == found.at)
            });
            let is_shown = r.shown && length == r.path.len();
            if !is_seen || (is_shown && own.as_ref().is_some_and(|own| self.is_showable(own))) {
                continue;
            }
            let now = own
                .as_ref()
                .and_then(|own| self.type_at(found, path, own, at));
            let is_same = |(now, own): (&Type, &Type)| now.flat() == own.flat();
            if !now.as_ref().zip(own.as_ref()).is_some_and(is_same) {
                return Some(path);
            }
        }
        None
    }

    /// The type of what is known about a value, or nothing if the source does not say it.
    fn type_of(&self, value: &Value, is_wide: bool) -> Option<Type> {
        match value {
            Value::Type(it) => Some(it.clone()),
            Value::Literal(of) => Some(union(of.iter().map(|text| {
                let wide = wide_of(text).filter(|_| is_wide);
                word(wide.unwrap_or(text))
            }))),
            Value::Node => self.react("ReactNode").map(|name| word(&name)),
            Value::Object(members) => {
                let member = |(name, value): &(String, Value)| {
                    Some(Member {
                        name: Some(name.clone()),
                        key: name.clone(),
                        optional: false,
                        kind: Some(self.type_of(&self.settle(value), true)?),
                        from: None,
                    })
                };
                members
                    .iter()
                    .map(member)
                    .collect::<Option<_>>()
                    .map(Type::Object)
            }
            Value::List(items) => {
                let of = self.type_of(&self.settle(items.first()?), true)?;
                Some(Type::Array(Box::new(of), None))
            }
            Value::Function {
                at,
                params,
                result,
                is_async,
            } => {
                // One that calls itself.
                if !self.opened.borrow_mut().insert(*at) {
                    return None;
                }
                let kind = self.type_of(&self.settle(result), false);
                self.opened.borrow_mut().remove(at);
                let kind = kind.map(|kind| {
                    if *is_async {
                        Type::Generic("Promise".into(), None, vec![kind])
                    } else {
                        kind
                    }
                });
                Some(Type::Function(params.clone(), Box::new(kind?)))
            }
            _ => None,
        }
    }

    /// What is known about the value of a name, apart from what code finds out about it.
    fn settled(&self, index: usize) -> Value {
        if let Some(known) = self.known.borrow().get(&index) {
            return known.clone();
        }
        // It can have itself in it.
        self.known.borrow_mut().insert(index, Value::Unknown);
        let value = self.settle(&self.bindings[index].value);
        self.known.borrow_mut().insert(index, value.clone());
        value
    }

    /// What is known about a value after following the names it comes from.
    fn settle(&self, value: &Value) -> Value {
        match value {
            Value::Name(name, at) => {
                let Some(index) = self.index_of(name, *at) else {
                    return if name == "undefined" {
                        plain(name)
                    } else {
                        Value::Unknown
                    };
                };
                if self.assigned.contains(name) {
                    return Value::Unknown;
                }
                let own = self.settled(index);
                let is_plain = match &own {
                    Value::Type(_) => false,
                    Value::Literal(of) => of.len() < 2,
                    _ => true,
                };
                if is_plain {
                    return own;
                }
                let path = std::slice::from_ref(name);
                let kind = self.type_of(&own, false);
                let now = kind.and_then(|it| self.type_at(&self.bindings[index], path, &it, *at));
                match (now, &own) {
                    (None, _) => Value::Unknown,
                    (Some(now), Value::Type(_)) => Value::Type(now),
                    _ => own,
                }
            }
            Value::Member { of, name, filled } => {
                let of = self.settle(of);
                self.settle_member(value, name, *filled, &of)
            }
            Value::Rest(of, without) => self.settle_rest(&self.settle(of), without),
            Value::List(items) => {
                let items: Vec<_> = items.iter().map(|it| self.settle(it)).collect();
                let types = items.iter().map(|it| self.type_of(it, true));
                let types: Option<Vec<_>> = types.map(|t| t.map(|t| t.flat())).collect();
                let is_same = types.is_some_and(|all| {
                    all.first()
                        .is_some_and(|first| all.iter().all(|t| t == first))
                });
                if is_same {
                    Value::List(items.into_iter().take(1).collect())
                } else {
                    Value::Unknown
                }
            }
            Value::Op(own, of) => match of.as_slice() {
                [a] => self.operate(own, a, None),
                [a, b, ..] => self.operate(own, a, Some(b)),
                [] => Value::Unknown,
            },
            _ => value.clone(),
        }
    }

    fn settle_rest(&self, of: &Value, without: &[String]) -> Value {
        let Value::Type(kind) = of else {
            return Value::Unknown;
        };
        let own = self.open(kind);
        let is_declared = self.declaration(&own).is_some_and(|d| d.members.is_some());
        if !matches!(own, Type::Object(_)) && !is_declared {
            return Value::Unknown;
        }
        match kind {
            Type::Object(members) => {
                let is_left = |m: &&Member| m.name.as_ref().is_none_or(|n| !without.contains(n));
                let members = members.iter().filter(is_left).cloned().collect();
                Value::Type(Type::Object(members))
            }
            Type::Named(..) if without.is_empty() => of.clone(),
            Type::Named(..) => {
                let names = without.iter().map(|name| word(&self.style.quoted(name)));
                let of = vec![kind.clone(), union(names)];
                Value::Type(Type::Generic("Omit".into(), None, of))
            }
            _ => Value::Unknown,
        }
    }

    fn settle_member(&self, value: &Value, name: &str, filled: bool, of: &Value) -> Value {
        let kind = match of {
            Value::Object(members) => {
                let found = members.iter().find(|(own, _)| own == name);
                return found.map_or(Value::Unknown, |(_, value)| self.settle(value));
            }
            Value::List(_) if name == "length" => return plain("number"),
            Value::Literal(of)
                if name == "length" && of.iter().all(|t| wide_of(t) == Some("string")) =>
            {
                return plain("number");
            }
            Value::Type(kind) => kind,
            _ => return Value::Unknown,
        };
        let own = self.open(kind);
        if name == "length" && (matches!(own, Type::Array(..)) || own.is(&["string"])) {
            return plain("number");
        }
        let member = self.member_of(kind, name);
        if let Some(Some(Member {
            kind: Some(it),
            optional: is_optional,
            ..
        })) = member
        {
            if !filled {
                let it = if is_optional { optional(it) } else { it };
                return self.settle_path(value, &it);
            }
            let open = self.open(&it);
            let is_maybe = matches!(open, Type::Union(_)) && open.is_nullable();
            let rest = if is_maybe {
                open.without(&["undefined"])
            } else {
                Some(it)
            };
            return rest.map_or(Value::Unknown, Value::Type);
        }
        // The type itself says it, even if another file has it.
        let is_named = match &own {
            Type::Named(..) => true,
            Type::Generic(_, at, _) => at.is_some(),
            Type::Text { from, .. } => from.is_some(),
            _ => false,
        };
        let is_given = matches!(
            kind,
            Type::Named(..) | Type::Text { .. } | Type::Index(..) | Type::Generic(..)
        );
        if member == Some(None) || !is_named || !is_given {
            return Value::Unknown;
        }
        let index = Type::Index(Box::new(kind.clone()), self.style.quoted(name));
        if filled {
            let of = vec![index, word("undefined")];
            return Value::Type(Type::Generic("Exclude".into(), None, of));
        }
        self.settle_path(value, &index)
    }

    /// A member with this type, unless the code around it knows more.
    fn settle_path(&self, value: &Value, kind: &Type) -> Value {
        let own = path_of(value);
        let now = match own.as_ref().and_then(|(at, path)| {
            let found = self.resolve(&path[0], *at)?;
            Some((found, path, *at))
        }) {
            Some((found, path, at)) => self.type_at(found, path, kind, at),
            None => Some(kind.clone()),
        };
        now.map_or(Value::Unknown, Value::Type)
    }

    fn operate(&self, own: &Op, a: &Value, b: Option<&Value>) -> Value {
        let typed = |it: Option<Type>| it.map_or(Value::Unknown, Value::Type);
        /// Whether every part of a type is one of these.
        fn is(kind: Option<&Type>, text: &str) -> bool {
            let part = |t: &Type| matches!(t, Type::Text { text: own, .. } if own == text || wide_of(own) == Some(text));
            match kind {
                Some(Type::Union(of)) => of.iter().all(part),
                Some(it) => part(it),
                None => false,
            }
        }
        // What a type is that every literal in it has room in.
        let wide = |value: &Value| Some(self.open(&self.type_of(&self.settle(value), true)?));
        // One of two values.
        let both = |one: Option<Type>| {
            let other = b.and_then(|b| self.type_of(&self.settle(b), false));
            typed(one.zip(other).map(|(one, other)| union([one, other])))
        };
        match own {
            Op::Item => match self.settle(a) {
                Value::List(items) => items.first().map_or(Value::Unknown, |it| self.settle(it)),
                Value::Type(kind) => match self.open(&kind) {
                    Type::Array(of, _) => Value::Type(*of),
                    _ => Value::Unknown,
                },
                _ => Value::Unknown,
            },
            Op::Wide | Op::Unit => {
                let value = self.settle(a);
                match &value {
                    Value::Literal(of) if *own == Op::Wide || of.len() < 2 => {
                        typed(self.type_of(&value, true))
                    }
                    _ => value,
                }
            }
            Op::Number => {
                let mut all = std::iter::once(a).chain(b);
                if all.any(|it| is(wide(it).as_ref(), "number")) {
                    plain("number")
                } else {
                    Value::Unknown
                }
            }
            Op::Plus => {
                let types = [wide(a), b.and_then(wide)];
                if types.iter().any(|t| is(t.as_ref(), "string")) {
                    plain("string")
                } else if types.iter().all(|t| is(t.as_ref(), "number")) {
                    plain("number")
                } else {
                    Value::Unknown
                }
            }
            Op::And => {
                let types = [wide(a), b.and_then(wide)];
                if types.iter().all(|t| is(t.as_ref(), "boolean")) {
                    plain("boolean")
                } else {
                    Value::Unknown
                }
            }
            Op::Either => {
                let (one, two) = (self.settle(a), b.map_or(Value::Unknown, |b| self.settle(b)));
                if let (Value::Literal(one), Value::Literal(two)) = (&one, &two) {
                    let mut of: Vec<String> = Vec::new();
                    for text in one.iter().chain(two) {
                        if !of.contains(text) {
                            of.push(text.clone());
                        }
                    }
                    return Value::Literal(of);
                }
                let all = [&one, &two];
                let is_nothing = |v: &&Value| match v {
                    Value::Node => true,
                    Value::Type(it) => it.is(&["null", "undefined"]),
                    _ => false,
                };
                if all.contains(&&Value::Node) && all.iter().all(is_nothing) {
                    return Value::Node;
                }
                both(self.type_of(&one, false))
            }
            Op::Or => {
                let Some(one) = wide(a) else {
                    return Value::Unknown;
                };
                if is(Some(&one), "boolean") {
                    return if is(b.and_then(wide).as_ref(), "boolean") {
                        plain("boolean")
                    } else {
                        Value::Unknown
                    };
                }
                let has_boolean = match &one {
                    Type::Union(of) => of.iter().any(|t| t.is(&["boolean"])),
                    it => it.is(&["boolean"]),
                };
                if has_boolean {
                    return Value::Unknown;
                }
                both(one.sure())
            }
            Op::Else => {
                let one = self.type_of(&self.settle(a), false);
                match one.map(|it| self.open(&it)) {
                    Some(one) if one.is_nullable() => both(one.sure()),
                    one => typed(one),
                }
            }
            Op::Sure => {
                let value = self.settle(a);
                let Value::Type(kind) = &value else {
                    return value;
                };
                let own = self.open(kind);
                if own.is_nullable() {
                    typed(own.sure())
                } else if self.is_known(&own) {
                    value
                } else {
                    Value::Unknown
                }
            }
            Op::Maybe => {
                let value = self.settle(a);
                let result = b.map_or(Value::Unknown, |b| self.settle(b));
                let Value::Type(kind) = &value else {
                    return result;
                };
                let own = self.open(kind);
                if !self.is_known(&own) {
                    Value::Unknown
                } else if own.is_nullable() {
                    both(Some(word("undefined")))
                } else {
                    result
                }
            }
            Op::New => match a {
                Value::Name(name, at) if name == "Date" && self.resolve(name, *at).is_none() => {
                    plain("Date")
                }
                _ => Value::Unknown,
            },
            Op::Call => {
                if let Value::Name(name, at) = a
                    && self.resolve(name, *at).is_none()
                {
                    return global(name).map_or(Value::Unknown, plain);
                }
                let value = self.settle(a);
                let kind = match &value {
                    Value::Setter(_) => return plain("void"),
                    Value::Function { .. } => self.type_of(&value, false),
                    Value::Type(kind) => Some(self.open(kind)),
                    _ => None,
                };
                match kind {
                    Some(Type::Function(_, result)) => Value::Type(*result),
                    _ => Value::Unknown,
                }
            }
            Op::Method(name) => self.operate_method(name, a, b.unwrap_or(&Value::Unknown)),
        }
    }

    /// What a method gives back. `given` is the same of the function that it gets.
    fn operate_method(&self, name: &str, a: &Value, given: &Value) -> Value {
        if let Value::Name(own, at) = a
            && self.resolve(own, *at).is_none()
        {
            return match (own.as_str(), name) {
                ("Math", _) => plain("number"),
                ("Object", "keys") => Value::List(vec![plain("string")]),
                _ => Value::Unknown,
            };
        }
        let Some(kind) = self.type_of(&self.settle(a), true) else {
            return Value::Unknown;
        };
        let own = self.open(&kind);
        let simple = |kind| method_of(kind, name).map_or(Value::Unknown, plain);
        if let Type::Array(of, _) = &own {
            let same = || Value::Type(Type::Array(of.clone(), None));
            if name == "map" {
                return Value::List(vec![given.clone()]);
            }
            if is_list_again(name) {
                return same();
            }
            // A function that looks for some of a union can say so with its type.
            let is_object = !matches!(self.open(of), Type::Text { .. }) && self.is_solid(of);
            if is_object && self.settle(given) != Value::Unknown {
                match name {
                    "filter" => return same(),
                    "find" => return Value::Type(optional((**of).clone())),
                    _ => {}
                }
            }
            return simple(Kind::List);
        }
        if own.is(&["string"]) {
            return if name == "split" {
                Value::List(vec![plain("string")])
            } else {
                simple(Kind::Text)
            };
        }
        if own.is(&["number"]) {
            return simple(Kind::Number);
        }
        if own.is(&["Date"]) {
            return simple(Kind::Date);
        }
        Value::Unknown
    }

    /// How the file calls a type of React, or nothing if React is something else in it.
    fn react(&self, name: &str) -> Option<String> {
        let own = || {
            (self.bindings.iter()).filter_map(|b| {
                let (module, imported) = b.import.as_ref()?;
                (module == "react").then_some((b, imported.as_str()))
            })
        };
        if let Some((single, _)) = own().find(|(_, imported)| *imported == name) {
            return Some(single.name.clone());
        }
        let whole = own().find(|(_, imported)| matches!(*imported, "*" | "default"));
        if whole.is_none() && self.named.contains_key("React") {
            return None;
        }
        Some(format!(
            "{}.{name}",
            whole.map_or("React", |(b, _)| &b.name)
        ))
    }

    fn react_of(&self, name: &str, of: Type) -> Option<Type> {
        Some(Type::Generic(self.react(name)?, None, vec![of]))
    }

    /// The type of what a property such as `onClick` has, if it can be the one of a prop.
    fn handler_type(&self, handler: &Handler) -> Option<Type> {
        let mut parts = handler.tag.split('.');
        let (base, member) = (parts.next()?, parts.next());
        let found = self.resolve(base, handler.range.start);
        let is_nox = found
            .and_then(|b| b.import.as_ref())
            .is_some_and(|(module, own)| {
                let own = if own == "*" { "" } else { own };
                module == NOX && !is_generic(member.unwrap_or(own))
            });
        let html = handler.html;
        let is_there = html || found.is_some_and(|b| b.import.is_some() || b.scope == FILE);
        let given = || {
            let tag = &handler.tag;
            let own = if html {
                word(&self.style.quoted(tag))
            } else {
                word(&format!("typeof {tag}"))
            };
            let props = self.react_of("ComponentProps", own).filter(|_| is_there)?;
            Some(Type::Index(
                Box::new(props),
                self.style.quoted(&handler.name),
            ))
        };
        if handler.untyped {
            return given().filter(|_| html || is_nox);
        }
        let own = self.settle(&handler.value);
        if let Value::Setter(of) = &own {
            return self.type_of(&self.settle(of), true).map(setter_of);
        }
        let kind = self.type_of(&own, false);
        let Value::Function { params, .. } = &own else {
            let is_function = |kind: &Type| matches!(self.open(kind), Type::Function(..));
            if kind.as_ref().is_some_and(is_function) {
                return kind;
            }
            return given().filter(|_| (html || is_nox) && !handler.is_function);
        };
        let is_quiet = matches!(&kind, Some(Type::Function(_, result))
            if matches!(result.flat().as_str(), "void" | "Promise<void>"));
        if is_quiet {
            return kind;
        }
        if html || is_nox {
            return Some(Type::Function(params.clone(), Box::new(word("void"))));
        }
        if params.is_empty() { given() } else { kind }
    }

    /// Whether code uses anything that only exists in the function around it.
    pub fn is_free(&self, run: Range) -> bool {
        let is_bound = |(_, at, from): &(String, usize, Option<usize>)| {
            run.contains(*at) && from.is_none_or(|from| from < run.start)
        };
        !self.bound.iter().any(is_bound)
            && (self.references.iter())
                .filter(|r| run.contains(r.at))
                .all(|r| match self.resolve(&r.name, r.at) {
                    None => r.name != "arguments",
                    Some(found) => run.contains(found.at) || found.scope == FILE,
                })
    }

    /// A hook that code calls.
    pub fn hook_in(&self, run: Range) -> Option<&str> {
        let mut all = self.bound.iter();
        let found = all.find(|(name, at, _)| run.contains(*at) && name.starts_with("use"));
        found.map(|(name, ..)| name.as_str())
    }

    /// What a range needs from outside. `without` stays where it is. `alone` is for a component in a
    /// file of its own.
    pub fn needs(
        &self,
        run: Range,
        without: Option<Range>,
        alone: bool,
    ) -> Result<Needs, EditError> {
        let own = |at: usize| run.contains(at) && !without.is_some_and(|w| w.contains(at));
        let references: Vec<_> = self.references.iter().filter(|r| own(r.at)).collect();
        let mut search = Search {
            locals: self,
            run,
            alone,
            free: Vec::new(),
            staying: HashSet::new(),
            references,
            needs: Needs::default(),
        };
        search.free = (self.handlers.iter())
            .filter(|h| own(h.range.start))
            .filter_map(|h| Some((h, search.free_type(h)?)))
            .collect();
        let mut bound: Vec<_> = (self.bound.iter())
            .filter(|(_, at, from)| own(*at) && from.is_none_or(|from| from < run.start))
            .collect();
        bound.sort_by_key(|(_, at, _)| *at);
        for (name, at, _) in bound {
            if !search.leave(&[*at]) {
                return Err(tied(name));
            }
        }
        for (index, uses) in search.outside()? {
            let found = &self.bindings[index];
            let places: Vec<_> = uses.iter().map(|r| r.at).collect();
            let is_setter = found.scope != FILE && matches!(self.settled(index), Value::Setter(_));
            if is_setter && search.leave(&places) {
                continue;
            }
            if let Err(reason) = search.check(index, &uses)
                && !search.leave(&places)
            {
                return Err(reason);
            }
        }
        search.needs = Needs::default();
        search.collect()?;
        Ok(search.needs)
    }
}

/// What a range needs, and what of it can stay with the use of the component.
struct Search<'l, 's> {
    locals: &'l Locals<'s>,
    run: Range,
    alone: bool,
    /// The handlers that can, with their types.
    free: Vec<(&'l Handler, Type)>,
    /// Those of them that do.
    staying: HashSet<usize>,
    references: Vec<&'l Reference>,
    needs: Needs,
}

/// The names from around a range, with where they are used.
type Outside<'l> = Vec<(usize, Vec<&'l Reference>)>;

impl<'l> Search<'l, '_> {
    /// The type of a handler that means the same outside of the range.
    fn free_type(&self, handler: &Handler) -> Option<Type> {
        let Self { locals, run, .. } = self;
        let own = handler.range;
        for r in self.references.iter().filter(|r| own.contains(r.at)) {
            let found = locals.resolve(&r.name, r.at);
            if found.is_some_and(|b| run.contains(b.at) && !own.contains(b.at)) {
                return None;
            }
            // Outside of the run, nothing knows what a check in it found out.
            let is_told = locals.tests.iter().any(|t| {
                run.contains(t.range.start)
                    && !own.contains(t.range.start)
                    && t.reach.contains(r.at)
                    && (self.references.iter())
                        .any(|other| other.name == r.name && t.range.contains(other.at))
            });
            if is_told {
                return None;
            }
        }
        locals.handler_type(handler).filter(|kind| !kind.is_tall())
    }

    /// Leaves everything at these places where it is, if that is possible.
    fn leave(&mut self, places: &[usize]) -> bool {
        let of = |at: &usize| self.free.iter().position(|(h, _)| h.range.contains(*at));
        let all: Option<Vec<_>> = places.iter().map(of).collect();
        let Some(all) = all.filter(|all| !all.is_empty()) else {
            return false;
        };
        self.staying.extend(all);
        true
    }

    fn outside(&mut self) -> Result<Outside<'l>, EditError> {
        let mut all: Outside = Vec::new();
        for r in self.references.clone() {
            let mut staying = self.staying.iter();
            if staying.any(|index| self.free[*index].0.range.contains(r.at)) {
                continue;
            }
            let Some(index) = self.locals.index_of(&r.name, r.at) else {
                if r.name == "arguments" && !self.leave(&[r.at]) {
                    return Err(tied(&r.name));
                }
                continue;
            };
            if self.run.contains(self.locals.bindings[index].at) {
                continue;
            }
            match all.iter_mut().find(|(own, _)| *own == index) {
                Some((_, uses)) => uses.push(r),
                None => all.push((index, vec![r])),
            }
        }
        Ok(all)
    }

    fn need_type(&mut self, name: &str) {
        if !self.needs.types.iter().any(|own| own == name) {
            self.needs.types.push(name.into());
        }
    }

    /// Notes what the type of a prop needs of the file.
    fn take(&mut self, kind: &Type) -> Result<(), EditError> {
        let locals = self.locals;
        for range in kind.sources() {
            for r in locals.references.iter().filter(|r| range.contains(r.at)) {
                let name = &r.name;
                let Some(found) = locals.resolve(name, r.at) else {
                    continue;
                };
                if found.import.is_some() {
                    self.needs.imports.insert(name.clone());
                } else if found.scope != FILE {
                    return Err(inner(name, "type"));
                } else if self.alone {
                    if found.origin != Origin::Type {
                        return Err(declared(name));
                    }
                    self.need_type(name);
                }
            }
        }
        let text = kind.flat();
        for b in &locals.bindings {
            let is_react = b
                .import
                .as_ref()
                .is_some_and(|(module, _)| module == "react");
            if is_react && has_word(&text, &b.name) {
                self.needs.imports.insert(b.name.clone());
            }
        }
        Ok(())
    }

    /// The type of a value that these references use.
    fn type_for(&self, index: usize, uses: &[&Reference]) -> Result<Type, EditError> {
        let Self { locals, run, .. } = self;
        let found = &locals.bindings[index];
        let name = found.name.as_str();
        if matches!(name, "key" | "ref") {
            return Err(kept(name));
        }
        if uses.iter().any(|r| r.tag) {
            return Err(inner(name, "component"));
        }
        if found.origin == Origin::Type {
            return Err(inner(name, "type"));
        }
        if locals.assigned.contains(name) {
            return Err(changing(name));
        }
        let value = locals.settled(index);
        let is_alone = uses.iter().all(|r| r.alone);
        let kind = match &value {
            Value::Setter(of) => locals.type_of(&locals.settle(of), true).and_then(|of| {
                if uses.iter().all(|r| r.simple) {
                    return Some(setter_of(of));
                }
                let state = locals.react_of("SetStateAction", of)?;
                locals.react_of("Dispatch", state)
            }),
            Value::Function { params, .. } if uses.iter().all(|r| r.quiet) => {
                let own = locals.type_of(&value, false);
                own.or_else(|| Some(Type::Function(params.clone(), Box::new(word("void")))))
            }
            _ => locals.type_of(&value, is_alone),
        };
        let mut kind = kind.ok_or_else(|| untyped(found))?;
        if !matches!(value, Value::Setter(_) | Value::Function { .. }) {
            let path = std::slice::from_ref(&found.name);
            match locals.type_at(found, path, &kind, run.start) {
                Some(now) => kind = now,
                None if is_alone && locals.is_showable(&kind) => {}
                None => return Err(checked(name)),
            }
            for r in uses {
                let is_solid = locals.is_solid(&kind);
                // A condition with a name says nothing about a property.
                let is_told = locals.tests.iter().any(|t| {
                    (t.equal || !is_solid)
                        && !run.contains(t.range.start)
                        && t.reach.contains(r.at)
                        && !t.reach.contains(run.start)
                        && locals.used(name).any(|r| t.range.contains(r.at))
                });
                if is_told && !(r.shown && locals.is_showable(&kind)) {
                    return Err(checked(name));
                }
                if let Some(path) = locals.narrow_of(found, &kind, r, run.start) {
                    return Err(checked(&path.join(".")));
                }
            }
        }
        if kind.is_tall() {
            return Err(tall(name));
        }
        Ok(kind)
    }

    /// The type of the prop for a name from around the range, if it needs one.
    fn check(&mut self, index: usize, uses: &[&Reference]) -> Result<Option<Type>, EditError> {
        let found = &self.locals.bindings[index];
        if found.import.is_some() {
            return Ok(None);
        }
        if found.scope != FILE {
            let kind = self.type_for(index, uses)?;
            self.take(&kind)?;
            return Ok(Some(kind));
        }
        if self.alone {
            if found.origin != Origin::Type {
                return Err(declared(&found.name));
            }
            self.need_type(&found.name);
        }
        Ok(None)
    }

    fn collect(&mut self) -> Result<(), EditError> {
        let locals = self.locals;
        let prop = |name: &str, kind: Type, value: &str| {
            let is_maybe =
                matches!(&kind, Type::Union(of) if of.iter().any(|t| t.is(&["undefined"])));
            let rest = kind.without(&["undefined"]).filter(|_| is_maybe);
            Prop {
                own: types::Prop {
                    name: name.into(),
                    optional: rest.is_some(),
                    kind: rest.unwrap_or(kind),
                },
                value: value.into(),
            }
        };
        let mut props = Vec::new();
        for (index, uses) in self.outside()? {
            let found = &locals.bindings[index];
            if found.import.is_some() {
                self.needs.imports.insert(found.name.clone());
            }
            if let Some(kind) = self.check(index, &uses)? {
                props.push((uses[0].at, prop(&found.name, kind, &found.name)));
            }
        }
        let mut taken: HashSet<&str> = self.references.iter().map(|r| r.name.as_str()).collect();
        let bindings = locals.bindings.iter();
        taken.extend(
            bindings
                .filter(|b| self.run.contains(b.at))
                .map(|b| b.name.as_str()),
        );
        let mut taken: HashSet<String> = taken.into_iter().map(String::from).collect();
        let mut staying: Vec<_> = (self.staying.iter())
            .map(|index| self.free[*index].clone())
            .collect();
        staying.sort_by_key(|(handler, _)| handler.range.start);
        for (handler, kind) in staying {
            let more = (2..).map(|n| format!("{}{n}", handler.name));
            let mut names = std::iter::once(handler.name.clone()).chain(more);
            let name = names.find(|name| !taken.contains(name)).unwrap_or_default();
            taken.insert(name.clone());
            self.take(&kind)?;
            let range = handler.range;
            props.push((range.start, prop(&name, kind, range.of(locals.source))));
            self.needs.moved.push(Change { range, text: name });
        }
        props.sort_by_key(|(at, _)| *at);
        self.needs.props = props.into_iter().map(|(_, prop)| prop).collect();
        Ok(())
    }
}

/// The parts of a chain such as `user?.name`, from its name on.
fn parts_of(it: &StaticMemberExpression) -> Option<(usize, Vec<String>)> {
    let (at, mut path) = match &it.object {
        Expression::Identifier(it) => (it.span.start as usize, vec![it.name.to_string()]),
        Expression::StaticMemberExpression(it) => parts_of(it)?,
        _ => return None,
    };
    path.push(it.property.name.to_string());
    Some((at, path))
}

fn guard_of<'e, 'a>(it: &'e Expression<'a>) -> Option<&'e CallExpression<'a>> {
    match it {
        Expression::CallExpression(call) => Some(call),
        Expression::ChainExpression(chain) => match &chain.expression {
            ChainElement::CallExpression(call) => Some(call),
            _ => None,
        },
        _ => None,
    }
}

impl<'a> Visit<'a> for Locals<'_> {
    fn visit_import_declaration(&mut self, it: &ImportDeclaration<'a>) {
        for specifier in it.specifiers.iter().flatten() {
            let (local, imported) = match specifier {
                ImportDeclarationSpecifier::ImportSpecifier(it) => {
                    (&it.local, it.imported.name().to_string())
                }
                ImportDeclarationSpecifier::ImportDefaultSpecifier(it) => {
                    (&it.local, "default".into())
                }
                ImportDeclarationSpecifier::ImportNamespaceSpecifier(it) => (&it.local, "*".into()),
            };
            self.own(local, FILE);
            if let Some(added) = self.bindings.last_mut() {
                added.import = Some((
                    it.source.value.as_str().unwrap_or_default().into(),
                    imported,
                ));
            }
        }
    }

    fn visit_export_specifier(&mut self, _: &ExportSpecifier<'a>) {}

    fn visit_identifier_reference(&mut self, it: &IdentifierReference<'a>) {
        let at = it.span.start as usize;
        let name = it.name.to_string();
        let marks = &mut self.marks;
        self.references.push(Reference {
            at,
            alone: marks.alone.contains(&at),
            quiet: marks.quiet.contains(&at),
            simple: marks.simple.contains(&at),
            path: (marks.paths.remove(&at)).unwrap_or_else(|| vec![name.clone()]),
            shown: marks.shown.contains(&at),
            tag: marks.tags.contains(&at),
            name,
        });
    }

    fn visit_static_member_expression(&mut self, it: &StaticMemberExpression<'a>) {
        if let Some((at, path)) = parts_of(it) {
            self.marks.paths.entry(at).or_insert(path);
        }
        walk::walk_static_member_expression(self, it);
    }

    fn visit_jsx_member_expression(&mut self, it: &JSXMemberExpression<'a>) {
        fn parts(it: &JSXMemberExpression) -> Option<(usize, Vec<String>)> {
            let (at, mut path) = match &it.object {
                JSXMemberExpressionObject::IdentifierReference(it) => {
                    (it.span.start as usize, vec![it.name.to_string()])
                }
                JSXMemberExpressionObject::MemberExpression(it) => parts(it)?,
                JSXMemberExpressionObject::ThisExpression(_) => return None,
            };
            path.push(it.property.name.to_string());
            Some((at, path))
        }
        if let Some((at, path)) = parts(it) {
            self.marks.paths.entry(at).or_insert(path);
        }
        walk::walk_jsx_member_expression(self, it);
    }

    fn visit_jsx_opening_element(&mut self, it: &JSXOpeningElement<'a>) {
        if let JSXElementName::IdentifierReference(name) = &it.name {
            self.marks.tags.insert(name.span.start as usize);
        }
        // Outside of the properties, as in the other engine.
        let tag = Range::from(it.name.span()).of(self.source);
        for attribute in &it.attributes {
            if let JSXAttributeItem::Attribute(attribute) = attribute {
                self.handle(tag, attribute);
            }
            self.visit_jsx_attribute_item(attribute);
        }
        self.visit_jsx_element_name(&it.name);
        if let Some(types) = &it.type_arguments {
            self.visit_ts_type_parameter_instantiation(types);
        }
    }

    fn visit_jsx_closing_element(&mut self, _: &JSXClosingElement<'a>) {}

    fn visit_jsx_child(&mut self, it: &JSXChild<'a>) {
        if let JSXChild::ExpressionContainer(braces) = it {
            let member = |it: &StaticMemberExpression| parts_of(it).map(|(at, _)| at);
            let shown = match &braces.expression {
                JSXExpression::Identifier(name) => {
                    let at = name.span.start as usize;
                    self.marks.alone.insert(at);
                    Some(at)
                }
                JSXExpression::StaticMemberExpression(it) => member(it),
                JSXExpression::ChainExpression(it) => match &it.expression {
                    ChainElement::StaticMemberExpression(it) => member(it),
                    _ => None,
                },
                _ => None,
            };
            self.marks.shown.extend(shown);
        }
        walk::walk_jsx_child(self, it);
    }

    fn visit_this_expression(&mut self, it: &ThisExpression) {
        (self.bound).push(("this".into(), it.span.start as usize, None));
    }

    fn visit_super(&mut self, it: &Super) {
        (self.bound).push(("super".into(), it.span.start as usize, None));
    }

    fn visit_await_expression(&mut self, it: &AwaitExpression<'a>) {
        let from = Some(self.outer.start);
        (self.bound).push(("await".into(), it.span.start as usize, from));
        walk::walk_await_expression(self, it);
    }

    fn visit_yield_expression(&mut self, it: &YieldExpression<'a>) {
        let from = Some(self.outer.start);
        (self.bound).push(("yield".into(), it.span.start as usize, from));
        walk::walk_yield_expression(self, it);
    }

    fn visit_function(&mut self, it: &Function<'a>, flags: ScopeFlags) {
        self.named(it, flags, Vec::new());
    }

    fn visit_arrow_function_expression(&mut self, it: &ArrowFunctionExpression<'a>) {
        self.arrow(it, Vec::new());
    }

    fn visit_class(&mut self, it: &Class<'a>) {
        let range = it.span.into();
        if let Some(id) = &it.id {
            let is_own = it.r#type == ClassType::ClassExpression;
            self.own(id, if is_own { range } else { self.scope });
        }
        for generic in it.type_parameters.iter().flat_map(|t| &t.params) {
            self.own(&generic.name, range);
        }
        self.within(it.span, |v| walk::walk_class(v, it));
    }

    fn visit_ts_type_alias_declaration(&mut self, it: &TSTypeAliasDeclaration<'a>) {
        self.add(&it.id, self.scope, Value::Unknown, Origin::Type);
        for generic in it.type_parameters.iter().flat_map(|t| &t.params) {
            self.add(&generic.name, it.span.into(), Value::Unknown, Origin::Type);
        }
        self.within(it.span, |v| walk::walk_ts_type_alias_declaration(v, it));
    }

    fn visit_ts_interface_declaration(&mut self, it: &TSInterfaceDeclaration<'a>) {
        self.add(&it.id, self.scope, Value::Unknown, Origin::Type);
        for generic in it.type_parameters.iter().flat_map(|t| &t.params) {
            self.add(&generic.name, it.span.into(), Value::Unknown, Origin::Type);
        }
        self.within(it.span, |v| walk::walk_ts_interface_declaration(v, it));
    }

    fn visit_ts_enum_declaration(&mut self, it: &TSEnumDeclaration<'a>) {
        self.own(&it.id, self.scope);
        walk::walk_ts_enum_declaration(self, it);
    }

    fn visit_ts_namespace_declaration(&mut self, it: &TSNamespaceDeclaration<'a>) {
        self.own(&it.id, self.scope);
        walk::walk_ts_namespace_declaration(self, it);
    }

    fn visit_variable_declaration(&mut self, it: &VariableDeclaration<'a>) {
        let in_loop = std::mem::take(&mut self.in_loop);
        let is_const = it.kind == VariableDeclarationKind::Const;
        for declarator in &it.declarations {
            let scope = match it.kind {
                VariableDeclarationKind::Var => self.outer,
                _ => self.scope,
            };
            let pattern = &declarator.id;
            if in_loop {
                self.bind(pattern, scope, Value::Unknown, Origin::Other);
            } else if let Some(t) = &declarator.type_annotation {
                let own = Value::Type(types::read(&t.type_annotation, self.source));
                self.bind(pattern, scope, own, Origin::Constant);
            } else if let BindingPattern::ArrayPattern(pattern) = pattern
                && let Some(Expression::CallExpression(call)) = &declarator.init
                && called(&call.callee) == Some("useState")
            {
                self.state(pattern, call, scope);
            } else {
                let init = declarator.init.as_ref();
                if let (BindingPattern::BindingIdentifier(name), Some(init), true) =
                    (pattern, init, is_const)
                {
                    let at = name.span.start as usize;
                    let own = (name.name.to_string(), at, condition(init));
                    self.aliases.push(own);
                }
                let known = init.map_or(Value::Unknown, |init| value_of(init, self.source));
                let known = if is_const {
                    known
                } else {
                    op(Op::Wide, [known])
                };
                self.bind(pattern, scope, known, Origin::Constant);
            }
        }
        walk::walk_variable_declaration(self, it);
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

    fn visit_catch_clause(&mut self, it: &CatchClause<'a>) {
        if let Some(param) = &it.param {
            let range = it.span.into();
            self.bind(&param.pattern, range, Value::Unknown, Origin::Other);
        }
        self.within(it.span, |v| walk::walk_catch_clause(v, it));
    }

    fn visit_for_statement(&mut self, it: &ForStatement<'a>) {
        if let Some(test) = &it.test {
            let own = condition(test);
            self.test(&own, it.body.span().into(), Some(true));
            self.test(&own, self.below(it.span), None);
        }
        self.within(it.span, |v| walk::walk_for_statement(v, it));
    }

    fn visit_for_in_statement(&mut self, it: &ForInStatement<'a>) {
        if let Some(target) = it.left.as_assignment_target() {
            self.assign(target);
        }
        self.within(it.span, |v| {
            v.in_loop = matches!(it.left, ForStatementLeft::VariableDeclaration(_));
            v.visit_for_statement_left(&it.left);
            v.in_loop = false;
            v.visit_expression(&it.right);
            v.visit_statement(&it.body);
        });
    }

    fn visit_for_of_statement(&mut self, it: &ForOfStatement<'a>) {
        if let Some(target) = it.left.as_assignment_target() {
            self.assign(target);
        }
        self.within(it.span, |v| {
            v.in_loop = matches!(it.left, ForStatementLeft::VariableDeclaration(_));
            v.visit_for_statement_left(&it.left);
            v.in_loop = false;
            v.visit_expression(&it.right);
            v.visit_statement(&it.body);
        });
    }

    fn visit_switch_statement(&mut self, it: &SwitchStatement<'a>) {
        let own = condition(&it.discriminant);
        let start = it.discriminant.span().end as usize;
        let rest = self.source[start..].find('{').unwrap_or_default();
        let reach = Range {
            start: start + rest,
            end: self.scope.end,
        };
        self.look(own.range, reach, true);
        for test in it.cases.iter().filter_map(|case| case.test.as_ref()) {
            self.look(test.span().into(), reach, true);
        }
        self.visit_expression(&it.discriminant);
        self.within(it.span, |v| v.visit_switch_cases(&it.cases));
    }

    fn visit_if_statement(&mut self, it: &IfStatement<'a>) {
        let own = condition(&it.test);
        let below = self.below(it.span);
        self.test(&own, it.consequent.span().into(), Some(true));
        if let Some(other) = &it.alternate {
            self.test(&own, other.span().into(), Some(false));
        }
        if leaves(&it.consequent) {
            self.test(&own, below, Some(false));
        } else if it.alternate.as_ref().is_some_and(leaves) {
            self.test(&own, below, Some(true));
        }
        walk::walk_if_statement(self, it);
    }

    fn visit_while_statement(&mut self, it: &WhileStatement<'a>) {
        let own = condition(&it.test);
        self.test(&own, it.body.span().into(), Some(true));
        self.test(&own, self.below(it.span), None);
        walk::walk_while_statement(self, it);
    }

    fn visit_do_while_statement(&mut self, it: &DoWhileStatement<'a>) {
        self.test(&condition(&it.test), self.below(it.span), None);
        walk::walk_do_while_statement(self, it);
    }

    fn visit_conditional_expression(&mut self, it: &ConditionalExpression<'a>) {
        let own = condition(&it.test);
        self.test(&own, it.consequent.span().into(), Some(true));
        self.test(&own, it.alternate.span().into(), Some(false));
        walk::walk_conditional_expression(self, it);
    }

    fn visit_logical_expression(&mut self, it: &LogicalExpression<'a>) {
        let holds = match it.operator {
            LogicalOperator::And => Some(true),
            LogicalOperator::Or => Some(false),
            LogicalOperator::Coalesce => None,
        };
        self.test(&condition(&it.left), it.right.span().into(), holds);
        walk::walk_logical_expression(self, it);
    }

    fn visit_update_expression(&mut self, it: &UpdateExpression<'a>) {
        if let SimpleAssignmentTarget::AssignmentTargetIdentifier(name) = &it.argument {
            self.assigned.insert(name.name.to_string());
        }
        walk::walk_update_expression(self, it);
    }

    fn visit_assignment_expression(&mut self, it: &AssignmentExpression<'a>) {
        self.assign(&it.left);
        walk::walk_assignment_expression(self, it);
    }

    fn visit_expression_statement(&mut self, it: &ExpressionStatement<'a>) {
        if let Some(call) = guard_of(&it.expression) {
            let mut parts = Parts::default();
            parts.guard(call);
            let below = self.below(it.span);
            for range in parts.0 {
                self.look(range, below, true);
            }
        }
        if let Expression::CallExpression(call) = &it.expression {
            self.quiet(call);
        }
        walk::walk_expression_statement(self, it);
    }

    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        let name = called(&it.callee);
        if let Some(name) = name.filter(|name| is_hook(name)) {
            (self.bound).push((name.into(), it.span.start as usize, None));
        }
        if let Expression::Identifier(callee) = &it.callee
            && let ([first], false) = (it.arguments.as_slice(), it.optional)
            && let Some(first) = first.as_expression()
            && Callback::read(within(first)).is_none()
        {
            self.marks.simple.insert(callee.span.start as usize);
        }
        let Expression::StaticMemberExpression(callee) = &it.callee else {
            return walk::walk_call_expression(self, it);
        };
        let callback = it.arguments.first().and_then(Callback::given);
        let (Some("map"), Some(callback)) = (name, callback) else {
            return walk::walk_call_expression(self, it);
        };
        let list = value_of(&callee.object, self.source);
        let list = if callee.optional {
            op(Op::Sure, [list])
        } else {
            list
        };
        let given = vec![op(Op::Item, [list]), plain("number")];
        self.visit_expression(&it.callee);
        if let Some(types) = &it.type_arguments {
            self.visit_ts_type_parameter_instantiation(types);
        }
        match callback {
            Callback::Arrow(it) => self.arrow(it, given),
            Callback::Function(it) => self.named(it, ScopeFlags::Function, given),
        }
        for other in it.arguments.iter().skip(1) {
            self.visit_argument(other);
        }
    }
}

impl Locals<'_> {
    fn assign(&mut self, target: &AssignmentTarget) {
        match target {
            AssignmentTarget::AssignmentTargetIdentifier(it) => {
                self.assigned.insert(it.name.to_string());
            }
            AssignmentTarget::ArrayAssignmentTarget(_)
            | AssignmentTarget::ObjectAssignmentTarget(_) => {
                Targets(&mut self.assigned).visit_assignment_target(target);
            }
            _ => {}
        }
    }

    /// Notes a call whose result nothing looks at.
    fn quiet(&mut self, call: &CallExpression) {
        if let (Expression::Identifier(callee), false) = (&call.callee, call.optional) {
            self.marks.quiet.insert(callee.span.start as usize);
        }
    }

    /// Notes the value of a property that something happening calls.
    fn handle(&mut self, tag: &str, it: &JSXAttribute) {
        let JSXAttributeName::Identifier(name) = &it.name else {
            return;
        };
        let Some(JSXAttributeValue::ExpressionContainer(braces)) = &it.value else {
            return;
        };
        let Some(own) = braces
            .expression
            .as_expression()
            .filter(|_| is_event(&name.name))
        else {
            return;
        };
        match own {
            Expression::Identifier(it) => {
                self.marks.quiet.insert(it.span.start as usize);
            }
            Expression::ArrowFunctionExpression(it) => {
                if let Some(Expression::CallExpression(call)) = it.body.as_expression() {
                    self.quiet(call);
                }
            }
            _ => {}
        }
        let callback = Callback::read(within(own));
        let untyped = callback.is_some_and(|it| {
            let params = it.params();
            let is_open =
                |p: &FormalParameter| p.type_annotation.is_none() && p.initializer.is_none();
            params.items.iter().any(is_open)
                || (params.rest.as_ref()).is_some_and(|p| p.type_annotation.is_none())
        });
        let is_html = tag.starts_with(|c: char| c.is_ascii_lowercase())
            && (tag.chars()).all(|c| c.is_ascii_lowercase() || c.is_ascii_digit());
        self.handlers.push(Handler {
            range: own.span().into(),
            name: name.name.to_string(),
            tag: tag.into(),
            html: is_html,
            untyped,
            is_function: callback.is_some(),
            value: match callback {
                Some(callback) => function_of(callback, self.source),
                None => value_of(own, self.source),
            },
        });
    }
}
