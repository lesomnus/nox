//! What a component gives its props if nobody passes them. `defaults.ts` has the same rules.

use std::collections::{HashMap, HashSet};

use oxc::ast::ast::*;
use oxc::ast_visit::{Visit, walk};
use oxc::syntax::operator::{BinaryOperator, LogicalOperator, UnaryOperator};

use crate::model::Value;
use crate::parse::key;

/// What a function does.
#[derive(Clone, Copy)]
pub enum Body<'b, 'a> {
    Block(&'b FunctionBody<'a>),
    /// That of `() => value`.
    Value(&'b Expression<'a>),
}
impl<'a> Body<'_, 'a> {
    fn visit(self, visitor: &mut impl Visit<'a>) {
        match self {
            Body::Block(it) => visitor.visit_function_body(it),
            Body::Value(it) => visitor.visit_expression(it),
        }
    }
}

/// The props with a default by name. None if only running the code tells what it is.
pub type Defaults = Vec<(String, Option<Value>)>;
/// What the constants at the top of a file are, as far as that is a plain value.
pub type Constants = HashMap<String, Value>;

/// An expression without what only TypeScript reads.
fn plain<'b, 'a>(mut it: &'b Expression<'a>) -> &'b Expression<'a> {
    loop {
        it = match it {
            Expression::ParenthesizedExpression(it) => &it.expression,
            Expression::TSAsExpression(it) => &it.expression,
            Expression::TSSatisfiesExpression(it) => &it.expression,
            Expression::TSNonNullExpression(it) => &it.expression,
            _ => return it,
        }
    }
}

/// The value of an expression that is the same every time. `known` has the constants it can name.
fn constant(it: &Expression, known: &impl Fn(&str) -> Option<Value>) -> Option<Value> {
    let number = |value: f64| value.is_finite().then_some(Value::Number(value + 0.0));
    match plain(it) {
        Expression::BooleanLiteral(it) => Some(Value::Boolean(it.value)),
        Expression::NumericLiteral(it) => number(it.value),
        // A lone surrogate cannot be stored in a UTF-8 file.
        Expression::StringLiteral(it) => Some(Value::Text(it.value.as_str()?.into())),
        Expression::Identifier(it) => known(it.name.as_str()),
        Expression::StaticMemberExpression(it) => match &it.object {
            Expression::Identifier(object) if !it.optional => {
                known(&format!("{}.{}", object.name, it.property.name))
            }
            _ => None,
        },
        Expression::TemplateLiteral(it) => {
            let mut text = String::new();
            for (index, part) in it.quasis.iter().enumerate() {
                text += part.value.cooked.as_ref()?.as_str()?;
                if let Some(value) = it.expressions.get(index) {
                    let Value::Text(value) = constant(value, known)? else {
                        return None;
                    };
                    text += &value;
                }
            }
            Some(Value::Text(text))
        }
        Expression::UnaryExpression(it) => match (it.operator, constant(&it.argument, known)?) {
            (UnaryOperator::UnaryNegation, Value::Number(value)) => number(-value),
            (UnaryOperator::LogicalNot, Value::Boolean(value)) => Some(Value::Boolean(!value)),
            _ => None,
        },
        Expression::BinaryExpression(it) => {
            match (constant(&it.left, known)?, constant(&it.right, known)?) {
                (Value::Number(a), Value::Number(b)) => match it.operator {
                    BinaryOperator::Addition => number(a + b),
                    BinaryOperator::Subtraction => number(a - b),
                    BinaryOperator::Multiplication => number(a * b),
                    BinaryOperator::Division => number(a / b),
                    BinaryOperator::Remainder => number(a % b),
                    _ => None,
                },
                (Value::Text(a), Value::Text(b)) if it.operator == BinaryOperator::Addition => {
                    Some(Value::Text(a + &b))
                }
                _ => None,
            }
        }
        _ => None,
    }
}

/// Whether nothing can change the members of an object: `{ … } as const`.
fn frozen<'b, 'a>(it: &'b Expression<'a>) -> Option<&'b ObjectExpression<'a>> {
    match it {
        Expression::TSSatisfiesExpression(it) => frozen(&it.expression),
        Expression::TSAsExpression(it) if it.type_annotation.is_const_type_reference() => {
            match plain(&it.expression) {
                Expression::ObjectExpression(it) => Some(it),
                _ => None,
            }
        }
        _ => None,
    }
}

/// The constants at the top of a file. Each one can only use those above it.
pub fn constants(program: &Program) -> Constants {
    let mut found = Constants::new();
    for statement in &program.body {
        let declaration = match statement {
            Statement::VariableDeclaration(it) => &**it,
            Statement::ExportDeclaration(it) => match &it.declaration {
                Declaration::VariableDeclaration(it) => &**it,
                _ => continue,
            },
            _ => continue,
        };
        if declaration.kind != VariableDeclarationKind::Const {
            continue;
        }
        for it in &declaration.declarations {
            let (BindingPattern::BindingIdentifier(id), Some(value)) = (&it.id, &it.init) else {
                continue;
            };
            if let Some(object) = frozen(value) {
                let members: Constants = (object.properties.iter())
                    .filter_map(|property| {
                        let ObjectPropertyKind::ObjectProperty(it) = property else {
                            return None;
                        };
                        let value = constant(&it.value, &|name| found.get(name).cloned())?;
                        Some((format!("{}.{}", id.name, key(&it.key)?), value))
                    })
                    .collect();
                // Anything spread into it can have the same names.
                let is_plain = (object.properties.iter()).all(|property| match property {
                    ObjectPropertyKind::ObjectProperty(it) => key(&it.key).is_some(),
                    _ => false,
                });
                if is_plain {
                    found.extend(members);
                }
            } else if let Some(value) = constant(value, &|name| found.get(name).cloned()) {
                found.insert(id.name.to_string(), value);
            }
        }
    }
    found
}

/// The names that a pattern declares.
fn declared(it: &BindingPattern, names: &mut HashSet<String>) {
    match it {
        BindingPattern::BindingIdentifier(it) => {
            names.insert(it.name.to_string());
        }
        BindingPattern::AssignmentPattern(it) => declared(&it.left, names),
        BindingPattern::ObjectPattern(it) => {
            for property in &it.properties {
                declared(&property.value, names);
            }
            if let Some(rest) = &it.rest {
                declared(&rest.argument, names);
            }
        }
        BindingPattern::ArrayPattern(it) => {
            for item in it.elements.iter().filter_map(|e| e.as_binding_pattern()) {
                declared(item, names);
            }
            if let Some(rest) = &it.rest {
                declared(&rest.argument, names);
            }
        }
    }
}

/// How often a function declares each name, in all of its scopes.
#[derive(Default)]
struct Names(HashMap<String, usize>);
impl<'a> Visit<'a> for Names {
    fn visit_binding_identifier(&mut self, it: &BindingIdentifier<'a>) {
        *self.0.entry(it.name.to_string()).or_default() += 1;
    }
}

fn is_nothing(it: &Expression) -> bool {
    match plain(it) {
        Expression::NullLiteral(_) => true,
        Expression::Identifier(it) => it.name == "undefined",
        _ => false,
    }
}

/// Finds `props.name ?? value`, and the same with `||`.
struct Instead<'c> {
    constants: &'c Constants,
    names: HashMap<String, usize>,
    holders: HashSet<String>,
    /// The names of the props that have no default where they are taken apart.
    locals: HashMap<String, String>,
    found: Defaults,
    instead: Defaults,
}
impl Instead<'_> {
    /// Another one inside of a callback can have the same name.
    fn is_once(&self, name: &str) -> bool {
        self.names.get(name) == Some(&1)
    }

    fn prop_of(&self, it: &Expression) -> Option<String> {
        let mut it = plain(it);
        if let Expression::ChainExpression(chain) = it {
            let ChainElement::StaticMemberExpression(member) = &chain.expression else {
                return None;
            };
            return self.member(member);
        }
        while let Expression::ParenthesizedExpression(inner) = it {
            it = &inner.expression;
        }
        match it {
            Expression::Identifier(it) if self.is_once(&it.name) => {
                self.locals.get(it.name.as_str()).cloned()
            }
            Expression::StaticMemberExpression(it) => self.member(it),
            _ => None,
        }
    }

    fn member(&self, it: &StaticMemberExpression) -> Option<String> {
        let Expression::Identifier(from) = plain(&it.object) else {
            return None;
        };
        let name = from.name.as_str();
        (self.holders.contains(name) && self.is_once(name)).then(|| it.property.name.to_string())
    }
}
impl<'a> Visit<'a> for Instead<'_> {
    fn visit_logical_expression(&mut self, it: &LogicalExpression<'a>) {
        walk::walk_logical_expression(self, it);
        let is_nullish = it.operator == LogicalOperator::Coalesce;
        if !is_nullish && it.operator != LogicalOperator::Or {
            return;
        }
        let Some(name) = self.prop_of(&it.left) else {
            return;
        };
        if self.found.iter().any(|(n, _)| *n == name) || is_nothing(&it.right) {
            return;
        }
        let value = constant(&it.right, &|name| {
            let object = name.split('.').next().unwrap_or(name);
            (!self.names.contains_key(object))
                .then(|| self.constants.get(name).cloned())
                .flatten()
        });
        // `disabled || busy` asks for either of them.
        if value.is_none() && !is_nullish {
            return;
        }
        match self.instead.iter_mut().find(|(n, _)| *n == name) {
            Some((_, known)) if *known != value => *known = None,
            Some(_) => {}
            None => self.instead.push((name, value)),
        }
    }
}

/// Reads the defaults of a component from its first parameter, from where its body takes the props
/// apart, and from `props.name ?? value`.
pub fn defaults<'a>(
    params: &FormalParameters<'a>,
    body: Option<Body<'_, 'a>>,
    constants: &Constants,
) -> Defaults {
    let mut found = Defaults::new();
    let Some(first) = params.items.first() else {
        return found;
    };
    // What has the props, or the rest of them.
    let mut holders = HashSet::new();
    let mut own = HashSet::new();
    let mut locals = HashMap::new();
    for param in &params.items {
        declared(&param.pattern, &mut own);
    }
    let mut read = |it: &ObjectPattern, own: &HashSet<String>, holders: &mut HashSet<String>| {
        let known = |name: &str| {
            let object = name.split('.').next().unwrap_or(name);
            (!own.contains(object))
                .then(|| constants.get(name).cloned())
                .flatten()
        };
        for property in &it.properties {
            let Some(name) = key(&property.key) else {
                continue;
            };
            let (pattern, value) = match &property.value {
                BindingPattern::AssignmentPattern(it) => (&it.left, Some(&it.right)),
                it => (it, None),
            };
            match value.filter(|value| !is_nothing(value)) {
                Some(value) => found.push((name, constant(value, &known))),
                None => {
                    if let BindingPattern::BindingIdentifier(it) = pattern {
                        locals.insert(it.name.to_string(), name);
                    }
                }
            }
        }
        if let Some(BindingPattern::BindingIdentifier(rest)) = it.rest.as_ref().map(|r| &r.argument)
        {
            holders.insert(rest.name.to_string());
        }
    };
    match &first.pattern {
        BindingPattern::ObjectPattern(it) => read(it, &own, &mut holders),
        BindingPattern::BindingIdentifier(it) => {
            holders.insert(it.name.to_string());
        }
        _ => {}
    }
    let statements = match body {
        Some(Body::Block(body)) => body.statements.as_slice(),
        _ => &[],
    };
    for statement in statements {
        match statement {
            Statement::VariableDeclaration(it) => {
                for it in &it.declarations {
                    declared(&it.id, &mut own);
                }
            }
            Statement::FunctionDeclaration(it) => {
                own.extend(it.id.as_ref().map(|id| id.name.to_string()));
            }
            _ => {}
        }
    }
    for statement in statements {
        let Statement::VariableDeclaration(it) = statement else {
            continue;
        };
        for it in &it.declarations {
            if let BindingPattern::ObjectPattern(pattern) = &it.id
                && let Some(Expression::Identifier(from)) = it.init.as_ref().map(plain)
                && holders.contains(from.name.as_str())
            {
                read(pattern, &own, &mut holders);
            }
        }
    }
    let Some(body) = body else {
        return found;
    };
    let mut names = Names::default();
    names.visit_formal_parameters(params);
    body.visit(&mut names);
    let mut instead = Instead {
        constants,
        names: names.0,
        holders,
        locals,
        found,
        instead: Defaults::new(),
    };
    body.visit(&mut instead);
    let Instead {
        mut found, instead, ..
    } = instead;
    found.extend(instead);
    found
}
