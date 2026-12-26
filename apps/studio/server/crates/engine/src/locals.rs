//! What a part of a file needs from the code around it. `locals.ts` has the same rules.

use std::collections::{HashMap, HashSet};

use oxc::allocator::Allocator;
use oxc::ast::ast::{self, *};
use oxc::ast_visit::{Visit, walk};
use oxc::parser::Parser;
use oxc::span::{GetSpan, SourceType, Span};
use oxc::syntax::operator::{BinaryOperator, UnaryOperator};
use oxc::syntax::scope::ScopeFlags;

use crate::error::EditError;
use crate::parse::Range;

/// A type as far as it says something about the values in it.
#[derive(Debug, Clone, PartialEq)]
struct Type {
    range: Range,
    shape: Shape,
}

#[derive(Debug, Clone, PartialEq)]
enum Shape {
    Array(Box<Type>),
    Members(Vec<Member>),
    Named(String, usize),
    Other,
}

#[derive(Debug, Clone, PartialEq)]
struct Member {
    name: String,
    optional: bool,
    /// None for a method.
    value: Option<Type>,
}

/// What the source says about the value of a name, before the names it depends on are known.
#[derive(Debug, Clone, PartialEq)]
enum Known {
    Type(Type),
    /// A constant with its own type, such as `"sm"`, and the one that has room for others.
    Literal(String, &'static str),
    Plain(&'static str),
    /// An object with plain members.
    Object(Vec<(String, &'static str)>),
    List(Box<Known>),
    Setter,
    Unknown,
    Same(String, usize),
    /// An item of the list with this name.
    Item(String, usize),
    Member {
        of: Box<Known>,
        name: String,
        filled: bool,
    },
}

#[derive(Debug)]
struct Binding {
    name: String,
    at: usize,
    scope: Range,
    known: Known,
    is_import: bool,
}

#[derive(Debug)]
struct Reference {
    name: String,
    at: usize,
    /// All that braces between tags have.
    alone: bool,
}

/// The type of a prop as it is written, or the members of an object with theirs.
#[derive(Debug, Clone)]
pub enum PropType {
    Text(String),
    Object(Vec<(String, &'static str)>),
}

/// What a range needs from outside.
#[derive(Debug, Default)]
pub struct Needs {
    pub props: Vec<(String, PropType)>,
    /// The local names of the imports.
    pub imports: HashSet<String>,
}

fn tied(name: &str) -> EditError {
    EditError::NeedsScope(format!(
        "{name} belongs to the component around it. Select less, or change it in the source."
    ))
}

fn untyped(name: &str) -> EditError {
    EditError::NeedsScope(format!(
        "Studio cannot tell the type of {name}. Write its type in the source, or select less."
    ))
}

fn declared(name: &str) -> EditError {
    EditError::NeedsScope(format!(
        "{name} is declared in this file, which the new file cannot use. Create the component in this file instead."
    ))
}

const FILE: Range = Range {
    start: 0,
    end: usize::MAX,
};

/// The names of a file with what the source says about their values.
pub struct Locals<'s> {
    source: &'s str,
    bindings: Vec<Binding>,
    references: Vec<Reference>,
    /// Code that belongs to the component around it, and the start of the function it is in.
    bound: Vec<(String, usize, Option<usize>)>,
    /// Where code can find out more about a value than its type says.
    tests: Vec<Range>,
    /// The same for a text or a number.
    equal: Vec<Range>,
    assigned: HashSet<String>,
    /// The object types that the file declares. One with several declarations has none.
    types: HashMap<String, Option<Vec<Member>>>,
    scope: Range,
    /// The function around the block that is the scope.
    outer: Range,
    /// The starts of names that are all that braces between tags have.
    alone: HashSet<usize>,
}

fn type_of(it: &TSType) -> Type {
    let shape = match it {
        TSType::TSArrayType(it) => {
            let mut element = &it.element_type;
            while let TSType::TSParenthesizedType(it) = element {
                element = &it.type_annotation;
            }
            Shape::Array(Box::new(type_of(element)))
        }
        TSType::TSTypeLiteral(it) => Shape::Members(members(&it.members)),
        TSType::TSTypeReference(it) if it.type_arguments.is_none() => match &it.type_name {
            TSTypeName::IdentifierReference(it) => {
                Shape::Named(it.name.to_string(), it.span.start as usize)
            }
            _ => Shape::Other,
        },
        _ => Shape::Other,
    };
    Type {
        range: it.span().into(),
        shape,
    }
}

fn name_in(key: &PropertyKey) -> Option<String> {
    match key {
        PropertyKey::StaticIdentifier(it) => Some(it.name.to_string()),
        PropertyKey::StaticStringLiteral(it) => Some(it.value.as_str()?.into()),
        _ => None,
    }
}

fn members(all: &[TSSignature]) -> Vec<Member> {
    let member = |it: &TSSignature| match it {
        TSSignature::TSPropertySignature(it) => Some(Member {
            name: name_in(&it.key)?,
            optional: it.optional,
            value: (it.type_annotation.as_ref()).map(|t| type_of(&t.type_annotation)),
        }),
        TSSignature::TSMethodSignature(it) => Some(Member {
            name: name_in(&it.key)?,
            optional: it.optional,
            value: None,
        }),
        _ => None,
    };
    all.iter().filter_map(member).collect()
}

/// The object type of a declaration, or none in it if it is something else.
fn object_type(statement: &Statement) -> Option<(String, Option<Vec<Member>>)> {
    fn alias(it: &TSTypeAliasDeclaration) -> (String, Option<Vec<Member>>) {
        let found = match &it.type_annotation {
            TSType::TSTypeLiteral(it) => Some(members(&it.members)),
            _ => None,
        };
        let found = found.filter(|_| it.type_parameters.is_none());
        (it.id.name.to_string(), found)
    }
    fn interface(it: &TSInterfaceDeclaration) -> (String, Option<Vec<Member>>) {
        let is_plain = it.type_parameters.is_none() && it.extends.is_empty();
        let found = is_plain.then(|| members(&it.body.body));
        (it.id.name.to_string(), found)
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

/// The name of a function that a call is about.
fn called<'e>(callee: &'e Expression) -> Option<&'e str> {
    match callee {
        Expression::Identifier(it) => Some(it.name.as_str()),
        Expression::StaticMemberExpression(it) => Some(it.property.name.as_str()),
        _ => None,
    }
}

fn is_hook(name: &str) -> bool {
    name.strip_prefix("use")
        .is_some_and(|rest| rest.is_empty() || rest.starts_with(|c: char| c.is_ascii_uppercase()))
}

fn is_function(argument: &Argument) -> bool {
    matches!(
        argument,
        Argument::ArrowFunctionExpression(_) | Argument::FunctionExpression(_)
    )
}

/// The calls in a condition.
#[derive(Default)]
struct Guards(Vec<Range>);

impl Guards {
    /// A function can say what the type of an argument is.
    fn guard(&mut self, call: &CallExpression) {
        let arguments = call.arguments.iter().filter(|a| !is_function(a));
        self.0.extend(arguments.map(|a| Range::from(a.span())));
    }
}

impl<'a> Visit<'a> for Guards {
    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        self.guard(it);
        walk::walk_call_expression(self, it);
    }
}

/// The names in a target of an assignment.
struct Targets<'t>(&'t mut HashSet<String>);

impl<'a> Visit<'a> for Targets<'_> {
    fn visit_identifier_reference(&mut self, it: &IdentifierReference<'a>) {
        self.0.insert(it.name.to_string());
    }
}

impl<'s> Locals<'s> {
    pub fn read(source: &'s str) -> Self {
        let allocator = Allocator::default();
        let result = Parser::new(&allocator, source, SourceType::tsx()).parse();
        let mut types = HashMap::new();
        for (name, members) in result.program.body.iter().filter_map(object_type) {
            let is_new = !types.contains_key(&name);
            types.insert(name, members.filter(|_| is_new));
        }
        let mut locals = Self {
            source,
            bindings: Vec::new(),
            references: Vec::new(),
            bound: Vec::new(),
            tests: Vec::new(),
            equal: Vec::new(),
            assigned: HashSet::new(),
            types,
            scope: FILE,
            outer: FILE,
            alone: HashSet::new(),
        };
        locals.visit_program(&result.program);
        locals
    }

    fn text(&self, span: Span) -> &'s str {
        Range::from(span).of(self.source)
    }

    /// The type of a literal and whether it can be one itself.
    fn literal(&self, it: &Expression) -> Option<Known> {
        let wide = match it {
            Expression::NumericLiteral(_) => "number",
            Expression::UnaryExpression(it)
                if it.operator == UnaryOperator::UnaryNegation
                    && matches!(it.argument, Expression::NumericLiteral(_)) =>
            {
                "number"
            }
            Expression::StringLiteral(_) => "string",
            Expression::BooleanLiteral(_) => "boolean",
            _ => return None,
        };
        Some(Known::Literal(self.text(it.span()).into(), wide))
    }

    fn wide(&self, it: &Expression) -> Option<&'static str> {
        match self.literal(it)? {
            Known::Literal(_, wide) => Some(wide),
            _ => None,
        }
    }

    /// What every item of a list has, if all of them are alike.
    fn item_of(&self, list: &ArrayExpression) -> Known {
        let object = |it: &ObjectExpression| {
            let member = |it: &ObjectPropertyKind| match it {
                ObjectPropertyKind::ObjectProperty(it) if !it.shorthand => {
                    let PropertyKey::StaticIdentifier(name) = &it.key else {
                        return None;
                    };
                    Some((name.name.to_string(), self.wide(&it.value)?))
                }
                _ => None,
            };
            let members: Option<Vec<_>> = it.properties.iter().map(member).collect();
            (members.filter(|all| !all.is_empty())).map_or(Known::Unknown, Known::Object)
        };
        let item = |it: &ArrayExpressionElement| match it.as_expression() {
            Some(Expression::ObjectExpression(it)) => object(it),
            Some(it) => self.wide(it).map_or(Known::Unknown, Known::Plain),
            None => Known::Unknown,
        };
        let mut items = list.elements.iter().map(item);
        match items.next() {
            Some(first) if items.all(|other| other == first) => first,
            _ => Known::Unknown,
        }
    }

    fn own(&mut self, name: &BindingIdentifier, scope: Range) {
        self.add(name, scope, Known::Unknown);
    }

    fn add(&mut self, name: &BindingIdentifier, scope: Range, known: Known) {
        self.bindings.push(Binding {
            name: name.name.to_string(),
            at: name.span.start as usize,
            scope,
            known,
            is_import: false,
        });
    }

    fn bind(&mut self, pattern: &BindingPattern, scope: Range, known: Known) {
        match pattern {
            BindingPattern::BindingIdentifier(it) => self.add(it, scope, known),
            BindingPattern::AssignmentPattern(it) => self.bind(&it.left, scope, Known::Unknown),
            BindingPattern::ArrayPattern(it) => {
                let elements = it.elements.iter().filter_map(|e| e.as_binding_pattern());
                let rest = it.rest.iter().map(|rest| &rest.argument);
                for element in elements.chain(rest) {
                    self.bind(element, scope, Known::Unknown);
                }
            }
            BindingPattern::ObjectPattern(it) => {
                for element in &it.properties {
                    let (value, default) = match &element.value {
                        BindingPattern::AssignmentPattern(it) => (&it.left, Some(&it.right)),
                        value => (value, None),
                    };
                    let is_plain = default.is_none_or(|value| self.literal(value).is_some());
                    let known = match name_in(&element.key).filter(|_| is_plain) {
                        Some(name) => Known::Member {
                            of: Box::new(known.clone()),
                            name,
                            filled: default.is_some(),
                        },
                        None => Known::Unknown,
                    };
                    self.bind(value, scope, known);
                }
                if let Some(rest) = &it.rest {
                    self.bind(&rest.argument, scope, Known::Unknown);
                }
            }
        }
    }

    fn state(&mut self, pattern: &ArrayPattern, call: &CallExpression) {
        let scope = self.scope;
        let given = (call.type_arguments.as_ref()).and_then(|t| t.params.first());
        let known = match (call.arguments.first(), given) {
            (None, _) => Known::Unknown,
            (Some(_), Some(given)) => Known::Type(type_of(given)),
            (Some(first), None) => (first.as_expression())
                .and_then(|first| self.wide(first))
                .map_or(Known::Unknown, Known::Plain),
        };
        for (index, element) in pattern.elements.iter().enumerate() {
            let Some(element) = element.as_binding_pattern() else {
                continue;
            };
            let known = match index {
                0 => known.clone(),
                1 => Known::Setter,
                _ => Known::Unknown,
            };
            match element {
                BindingPattern::AssignmentPattern(it) if index == 1 => {
                    self.bind(&it.left, scope, known);
                }
                _ => self.bind(element, scope, known),
            }
        }
        if let Some(rest) = &pattern.rest {
            self.bind(&rest.argument, scope, Known::Unknown);
        }
    }

    fn test(&mut self, it: &Expression) {
        self.tests.push(it.span().into());
        let mut guards = Guards::default();
        guards.visit_expression(it);
        self.guarded(guards);
    }

    fn guarded(&mut self, guards: Guards) {
        self.tests.extend(&guards.0);
        self.equal.extend(guards.0);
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
        given: Vec<Known>,
        visit: impl FnOnce(&mut Self),
    ) {
        let range = Range::from(span);
        for it in generics.iter().flat_map(|t| &t.params) {
            self.own(&it.name, range);
        }
        let mut given = given.into_iter();
        for it in &params.items {
            let given = given.next().unwrap_or(Known::Unknown);
            let known = match &it.type_annotation {
                _ if it.optional => Known::Unknown,
                Some(t) => Known::Type(type_of(&t.type_annotation)),
                None if it.initializer.is_some() => Known::Unknown,
                None => given,
            };
            self.bind(&it.pattern, range, known);
        }
        if let Some(rest) = &params.rest {
            self.bind(&rest.rest.argument, range, Known::Unknown);
        }
        let outer = std::mem::replace(&mut self.outer, range);
        self.within(span, visit);
        self.outer = outer;
    }

    fn arrow<'a>(&mut self, it: &ArrowFunctionExpression<'a>, given: Vec<Known>) {
        let generics = it.type_parameters.as_deref();
        self.function(it.span, generics, &it.params, given, |v| {
            walk::walk_arrow_function_expression(v, it);
        });
    }

    fn named<'a>(&mut self, it: &Function<'a>, flags: ScopeFlags, given: Vec<Known>) {
        if let Some(id) = &it.id {
            let is_own = it.r#type == FunctionType::FunctionExpression;
            let scope = if is_own { it.span.into() } else { self.scope };
            self.own(id, scope);
        }
        let generics = it.type_parameters.as_deref();
        self.function(it.span, generics, &it.params, given, |v| {
            walk::walk_function(v, it, flags);
        });
    }

    fn resolve(&self, name: &str, at: usize) -> Option<&Binding> {
        (self.bindings.iter())
            .filter(|b| b.name == name && b.scope.contains(at))
            .min_by_key(|b| b.scope.len())
    }

    /// The members of an object type.
    fn members_of<'t>(&'t self, it: &'t Type) -> Option<&'t [Member]> {
        match &it.shape {
            Shape::Members(all) => Some(all),
            Shape::Named(name, at) => {
                let found = self.resolve(name, *at)?;
                let known = (found.scope == FILE).then(|| self.types.get(name))??;
                known.as_deref()
            }
            _ => None,
        }
    }

    /// What is known about a value after following the names it comes from.
    fn settle(&self, known: &Known, depth: usize) -> Known {
        if depth > 8 {
            return Known::Unknown;
        }
        match known {
            Known::Same(name, at) | Known::Item(name, at) => {
                let found = self.resolve(name, *at);
                let Some(found) = found.filter(|_| !self.assigned.contains(name)) else {
                    return Known::Unknown;
                };
                let value = self.settle(&found.known, depth + 1);
                if matches!(known, Known::Same(..)) {
                    return value;
                }
                match value {
                    Known::List(item) => self.settle(&item, depth + 1),
                    Known::Type(Type {
                        shape: Shape::Array(item),
                        ..
                    }) => Known::Type(*item),
                    _ => Known::Unknown,
                }
            }
            Known::Member { of, name, filled } => match self.settle(of, depth + 1) {
                Known::Object(members) if !filled => (members.iter())
                    .find(|(own, _)| own == name)
                    .map_or(Known::Unknown, |(_, plain)| Known::Plain(plain)),
                Known::Type(of) => {
                    let all = self.members_of(&of).unwrap_or_default();
                    let mut found = all.iter().filter(|m| m.name == *name);
                    let (Some(member), None) = (found.next(), found.next()) else {
                        return Known::Unknown;
                    };
                    let Some(value) = &member.value else {
                        return Known::Unknown;
                    };
                    // It can be missing, and nothing takes its place.
                    if member.optional && !filled {
                        return Known::Unknown;
                    }
                    if *filled && has_word(value.range.of(self.source), "undefined") {
                        return Known::Unknown;
                    }
                    Known::Type(value.clone())
                }
                _ => Known::Unknown,
            },
            _ => known.clone(),
        }
    }

    /// The type of a name as it is written, or nothing if the source does not say it.
    fn type_text(&self, binding: &Binding, run: Range, alone: bool) -> Option<PropType> {
        let name = &binding.name;
        if self.assigned.contains(name) {
            return None;
        }
        let known = self.settle(&binding.known, 0);
        let text = match &known {
            Known::Literal(text, wide) => {
                let text = if alone { wide } else { text.as_str() };
                return Some(PropType::Text(text.into()));
            }
            Known::Object(members) => return Some(PropType::Object(members.clone())),
            Known::Plain(text) => text,
            Known::Type(it) => it.range.of(self.source),
            _ => return None,
        };
        if text.contains(['\r', '\n']) {
            return None;
        }
        let is_array = matches!(&known, Known::Type(it) if matches!(it.shape, Shape::Array(_)));
        let seen: &[Range] = match text {
            _ if is_array => &[],
            "boolean" | "ReactNode" | "React.ReactNode" => &[],
            "string" | "number" => &self.equal,
            _ => &self.tests,
        };
        let is_tested = self.references.iter().any(|r| {
            r.name == *name
                && !run.contains(r.at)
                && seen.iter().any(|t| t.contains(r.at))
                && (self.resolve(name, r.at)).is_some_and(|b| std::ptr::eq(b, binding))
        });
        (!is_tested).then(|| PropType::Text(text.into()))
    }

    fn take(
        &self,
        list: &[&Reference],
        run: Range,
        is_type: bool,
        alone: bool,
        needs: &mut Needs,
    ) -> Result<(), EditError> {
        for Reference { name, at, .. } in list {
            let Some(found) = self.resolve(name, *at) else {
                if name == "arguments" {
                    return Err(tied(name));
                }
                continue;
            };
            if run.contains(found.at) && !is_type {
                continue;
            }
            if found.is_import {
                needs.imports.insert(name.clone());
            } else if found.scope == FILE {
                if alone {
                    return Err(declared(name));
                }
            } else if is_type {
                return Err(untyped(name));
            } else if !needs.props.iter().any(|(own, _)| own == name) {
                let known = self.settle(&found.known, 0);
                if name == "key" || name == "ref" || known == Known::Setter {
                    return Err(tied(name));
                }
                let mut uses = list.iter().filter(|r| r.name == *name);
                let text = self.type_text(found, run, uses.all(|r| r.alone));
                let text = text.ok_or_else(|| untyped(name))?;
                needs.props.push((name.clone(), text));
                if let Known::Type(it) = known {
                    let inner = self.references.iter().filter(|r| it.range.contains(r.at));
                    let inner: Vec<_> = inner.collect();
                    self.take(&inner, run, true, alone, needs)?;
                }
            }
        }
        Ok(())
    }

    /// The props with their types, and the names of the imports. `without` stays where it is.
    /// `alone` is for a component in a file of its own.
    pub fn needs(
        &self,
        run: Range,
        without: Option<Range>,
        alone: bool,
    ) -> Result<Needs, EditError> {
        let own = |at: usize| run.contains(at) && !without.is_some_and(|w| w.contains(at));
        let first = (self.bound.iter())
            .filter(|(_, at, from)| own(*at) && from.is_none_or(|from| from < run.start))
            .min_by_key(|(_, at, _)| *at);
        if let Some((name, ..)) = first {
            return Err(tied(name));
        }
        let mut list: Vec<_> = self.references.iter().filter(|r| own(r.at)).collect();
        list.sort_by_key(|r| r.at);
        let mut needs = Needs::default();
        self.take(&list, run, false, alone, &mut needs)?;
        Ok(needs)
    }
}

fn has_word(text: &str, word: &str) -> bool {
    let is_part = |c: char| c.is_ascii_alphanumeric() || c == '_';
    text.match_indices(word).any(|(at, _)| {
        !text[..at].ends_with(is_part) && !text[at + word.len()..].starts_with(is_part)
    })
}

impl<'a> Visit<'a> for Locals<'_> {
    fn visit_import_declaration(&mut self, it: &ImportDeclaration<'a>) {
        for specifier in it.specifiers.iter().flatten() {
            let local = match specifier {
                ImportDeclarationSpecifier::ImportSpecifier(it) => &it.local,
                ImportDeclarationSpecifier::ImportDefaultSpecifier(it) => &it.local,
                ImportDeclarationSpecifier::ImportNamespaceSpecifier(it) => &it.local,
            };
            self.own(local, FILE);
            if let Some(added) = self.bindings.last_mut() {
                added.is_import = true;
            }
        }
    }

    fn visit_export_specifier(&mut self, _: &ExportSpecifier<'a>) {}

    fn visit_identifier_reference(&mut self, it: &IdentifierReference<'a>) {
        let at = it.span.start as usize;
        self.references.push(Reference {
            name: it.name.to_string(),
            at,
            alone: self.alone.contains(&at),
        });
    }

    fn visit_jsx_closing_element(&mut self, _: &JSXClosingElement<'a>) {}

    fn visit_jsx_child(&mut self, it: &JSXChild<'a>) {
        if let JSXChild::ExpressionContainer(braces) = it
            && let JSXExpression::Identifier(name) = &braces.expression
        {
            self.alone.insert(name.span.start as usize);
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
        self.own(&it.id, self.scope);
        for generic in it.type_parameters.iter().flat_map(|t| &t.params) {
            self.own(&generic.name, it.span.into());
        }
        self.within(it.span, |v| walk::walk_ts_type_alias_declaration(v, it));
    }

    fn visit_ts_interface_declaration(&mut self, it: &TSInterfaceDeclaration<'a>) {
        self.own(&it.id, self.scope);
        for generic in it.type_parameters.iter().flat_map(|t| &t.params) {
            self.own(&generic.name, it.span.into());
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

    fn visit_variable_declarator(&mut self, it: &VariableDeclarator<'a>) {
        // The declaration around it has bound the names.
        walk::walk_variable_declarator(self, it);
    }

    fn visit_variable_declaration(&mut self, it: &VariableDeclaration<'a>) {
        for declarator in &it.declarations {
            let scope = match it.kind {
                VariableDeclarationKind::Var => self.outer,
                _ => self.scope,
            };
            let pattern = &declarator.id;
            if it.kind != VariableDeclarationKind::Const {
                self.bind(pattern, scope, Known::Unknown);
            } else if let Some(t) = &declarator.type_annotation {
                self.bind(pattern, scope, Known::Type(type_of(&t.type_annotation)));
            } else if let BindingPattern::ArrayPattern(pattern) = pattern
                && let Some(Expression::CallExpression(call)) = &declarator.init
                && called(&call.callee) == Some("useState")
            {
                self.state(pattern, call);
            } else {
                let known = match &declarator.init {
                    None => Known::Unknown,
                    Some(Expression::ArrayExpression(it)) => {
                        Known::List(Box::new(self.item_of(it)))
                    }
                    Some(Expression::Identifier(it)) => {
                        Known::Same(it.name.to_string(), it.span.start as usize)
                    }
                    Some(value) => self.literal(value).unwrap_or(Known::Unknown),
                };
                self.bind(pattern, scope, known);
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
            self.bind(&param.pattern, it.span.into(), Known::Unknown);
        }
        self.within(it.span, |v| walk::walk_catch_clause(v, it));
    }

    fn visit_for_statement(&mut self, it: &ForStatement<'a>) {
        if let Some(test) = &it.test {
            self.test(test);
        }
        self.within(it.span, |v| walk::walk_for_statement(v, it));
    }

    fn visit_for_in_statement(&mut self, it: &ForInStatement<'a>) {
        if let Some(target) = it.left.as_assignment_target() {
            self.assign(target);
        }
        self.within(it.span, |v| walk::walk_for_in_statement(v, it));
    }

    fn visit_for_of_statement(&mut self, it: &ForOfStatement<'a>) {
        if let Some(target) = it.left.as_assignment_target() {
            self.assign(target);
        }
        self.within(it.span, |v| walk::walk_for_of_statement(v, it));
    }

    fn visit_switch_statement(&mut self, it: &SwitchStatement<'a>) {
        self.test(&it.discriminant);
        self.equal.push(it.discriminant.span().into());
        self.visit_expression(&it.discriminant);
        self.within(it.span, |v| v.visit_switch_cases(&it.cases));
    }

    fn visit_if_statement(&mut self, it: &IfStatement<'a>) {
        self.test(&it.test);
        walk::walk_if_statement(self, it);
    }

    fn visit_while_statement(&mut self, it: &WhileStatement<'a>) {
        self.test(&it.test);
        walk::walk_while_statement(self, it);
    }

    fn visit_do_while_statement(&mut self, it: &DoWhileStatement<'a>) {
        self.test(&it.test);
        walk::walk_do_while_statement(self, it);
    }

    fn visit_conditional_expression(&mut self, it: &ConditionalExpression<'a>) {
        self.test(&it.test);
        walk::walk_conditional_expression(self, it);
    }

    fn visit_logical_expression(&mut self, it: &LogicalExpression<'a>) {
        self.test(&it.left);
        walk::walk_logical_expression(self, it);
    }

    fn visit_binary_expression(&mut self, it: &BinaryExpression<'a>) {
        if matches!(
            it.operator,
            BinaryOperator::Equality
                | BinaryOperator::Inequality
                | BinaryOperator::StrictEquality
                | BinaryOperator::StrictInequality
                | BinaryOperator::In
                | BinaryOperator::Instanceof
        ) {
            self.tests.push(it.span.into());
            self.equal.push(it.span.into());
        }
        walk::walk_binary_expression(self, it);
    }

    fn visit_unary_expression(&mut self, it: &UnaryExpression<'a>) {
        if it.operator == UnaryOperator::LogicalNot {
            self.test(&it.argument);
        }
        walk::walk_unary_expression(self, it);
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
        let call = match &it.expression {
            Expression::CallExpression(call) => Some(call),
            Expression::ChainExpression(chain) => match &chain.expression {
                ChainElement::CallExpression(call) => Some(call),
                _ => None,
            },
            _ => None,
        };
        if let Some(call) = call {
            let mut guards = Guards::default();
            guards.guard(call);
            self.guarded(guards);
        }
        walk::walk_expression_statement(self, it);
    }

    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        let name = called(&it.callee);
        if let Some(name) = name.filter(|name| is_hook(name)) {
            (self.bound).push((name.into(), it.span.start as usize, None));
        }
        let Expression::StaticMemberExpression(callee) = &it.callee else {
            return walk::walk_call_expression(self, it);
        };
        let (Some("map"), Expression::Identifier(list), Some(callback)) =
            (name, &callee.object, it.arguments.first())
        else {
            return walk::walk_call_expression(self, it);
        };
        if !is_function(callback) {
            return walk::walk_call_expression(self, it);
        }
        let item = Known::Item(list.name.to_string(), list.span.start as usize);
        let given = vec![item, Known::Plain("number")];
        self.visit_expression(&it.callee);
        if let Some(types) = &it.type_arguments {
            self.visit_ts_type_parameter_instantiation(types);
        }
        match callback {
            Argument::ArrowFunctionExpression(it) => self.arrow(it, given),
            Argument::FunctionExpression(it) => self.named(it, ScopeFlags::Function, given),
            _ => {}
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
}
