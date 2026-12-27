//! What a component gives its props if nobody passes them. `defaults.ts` has the same rules.

use std::collections::{HashMap, HashSet};

use oxc::ast::ast::*;
use oxc::syntax::operator::{BinaryOperator, UnaryOperator};

use crate::model::Value;
use crate::parse::key;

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

/// Reads the defaults of a component from its first parameter, and from where its body takes the
/// props apart.
pub fn defaults(
    params: &FormalParameters,
    body: Option<&FunctionBody>,
    constants: &Constants,
) -> Defaults {
    let mut found = Defaults::new();
    let Some(first) = params.items.first() else {
        return found;
    };
    // What has the props, or the rest of them.
    let mut holders = HashSet::new();
    let mut own = HashSet::new();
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
            let BindingPattern::AssignmentPattern(it) = &property.value else {
                continue;
            };
            let is_nothing = match plain(&it.right) {
                Expression::NullLiteral(_) => true,
                Expression::Identifier(it) => it.name == "undefined",
                _ => false,
            };
            if let Some(name) = key(&property.key).filter(|_| !is_nothing) {
                found.push((name, constant(&it.right, &known)));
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
    let statements = body
        .map(|body| body.statements.as_slice())
        .unwrap_or_default();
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
    found
}
