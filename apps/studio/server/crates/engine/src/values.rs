//! What the source says about values, before the names they depend on are known. `values.ts` has
//! the same rules.

use oxc::ast::ast::*;
use oxc::ast_visit::{Visit, walk};
use oxc::span::GetSpan;
use oxc::syntax::operator::{BinaryOperator, LogicalOperator, UnaryOperator};
use oxc::syntax::scope::ScopeFlags;

use crate::parse::Range;
use crate::types::{Param, Type, name_in, read, wide_of, word};

#[derive(Debug, Clone, PartialEq)]
pub enum Value {
    Type(Type),
    /// A constant with a type of its own, such as `"sm"`, or one of several.
    Literal(Vec<String>),
    Object(Vec<(String, Value)>),
    List(Vec<Value>),
    /// Elements.
    Node,
    Setter(Box<Value>),
    Function {
        /// Where it starts.
        at: usize,
        params: Vec<Param>,
        result: Box<Value>,
        is_async: bool,
    },
    Unknown,
    Name(String, usize),
    Member {
        of: Box<Value>,
        name: String,
        filled: bool,
    },
    /// What is left of an object without some of its members.
    Rest(Box<Value>, Vec<String>),
    Op(Op, Vec<Value>),
}

#[derive(Debug, Clone, PartialEq)]
pub enum Op {
    Item,
    /// What a variable has room for that starts with a value.
    Wide,
    /// What a function returns.
    Unit,
    Number,
    Plus,
    Either,
    Or,
    Else,
    And,
    Sure,
    Maybe,
    Call,
    New,
    /// A call on the first value.
    Method(String),
}

pub fn plain(text: &str) -> Value {
    Value::Type(word(text))
}

pub fn op<const N: usize>(op: Op, of: [Value; N]) -> Value {
    Value::Op(op, of.into())
}

/// The name of a function that a call is about.
pub fn called<'e>(callee: &'e Expression) -> Option<&'e str> {
    match callee {
        Expression::Identifier(it) => Some(it.name.as_str()),
        Expression::StaticMemberExpression(it) => Some(it.property.name.as_str()),
        _ => None,
    }
}

/// A function that is a value.
#[derive(Clone, Copy)]
pub enum Callback<'e, 'a> {
    Arrow(&'e ArrowFunctionExpression<'a>),
    Function(&'e Function<'a>),
}

impl<'e, 'a> Callback<'e, 'a> {
    pub fn read(it: &'e Expression<'a>) -> Option<Self> {
        match it {
            Expression::ArrowFunctionExpression(it) => Some(Self::Arrow(it)),
            Expression::FunctionExpression(it) => Some(Self::Function(it)),
            _ => None,
        }
    }

    pub fn given(it: &'e Argument<'a>) -> Option<Self> {
        it.as_expression().and_then(Self::read)
    }

    pub fn params(self) -> &'e FormalParameters<'a> {
        match self {
            Self::Arrow(it) => &it.params,
            Self::Function(it) => &it.params,
        }
    }

    /// Whether it is no more than its parameters and what it gives back.
    fn is_plain(self) -> bool {
        match self {
            Self::Arrow(it) => !it.r#async && it.type_parameters.is_none(),
            Self::Function(it) => !it.r#async && !it.generator && it.type_parameters.is_none(),
        }
    }
}

/// What the `return` statements of a function have, without those of functions in it.
struct Returned<'s> {
    source: &'s str,
    values: Vec<(usize, Value)>,
}

impl<'a> Visit<'a> for Returned<'_> {
    fn visit_function(&mut self, _: &Function<'a>, _: ScopeFlags) {}

    fn visit_arrow_function_expression(&mut self, _: &ArrowFunctionExpression<'a>) {}

    fn visit_class(&mut self, _: &Class<'a>) {}

    fn visit_return_statement(&mut self, it: &ReturnStatement<'a>) {
        if let Some(value) = &it.argument {
            let value = value_of(value, self.source);
            self.values.push((it.span.start as usize, value));
        }
        walk::walk_return_statement(self, it);
    }
}

fn returned_by(
    kind: Option<&TSTypeAnnotation>,
    body: Option<&FunctionBody>,
    source: &str,
) -> Value {
    if let Some(kind) = kind {
        return match &kind.type_annotation {
            TSType::TSTypePredicate(_) => Value::Unknown,
            kind => Value::Type(read(kind, source)),
        };
    }
    let Some(body) = body else {
        return Value::Unknown;
    };
    let mut returned = Returned {
        source,
        values: Vec::new(),
    };
    returned.visit_function_body(body);
    let last = body.statements.last().map(|s| s.span().start as usize);
    match returned.values.pop() {
        None => plain("void"),
        Some((at, value)) if returned.values.is_empty() && last == Some(at) => {
            op(Op::Unit, [value])
        }
        Some(_) => Value::Unknown,
    }
}

/// What a function gives back.
fn result_of(it: Callback, source: &str) -> Value {
    match it {
        Callback::Arrow(it) => {
            let kind = it.return_type.as_deref();
            match &it.body {
                ArrowFunctionBody::FunctionBody(body) => returned_by(kind, Some(body), source),
                body if kind.is_none() => {
                    let value = body.as_expression();
                    let value = value.map_or(Value::Unknown, |value| value_of(value, source));
                    op(Op::Unit, [value])
                }
                _ => returned_by(kind, None, source),
            }
        }
        Callback::Function(it) => {
            returned_by(it.return_type.as_deref(), it.body.as_deref(), source)
        }
    }
}

/// A function whose parameters all say what they are, or nothing the source tells.
pub fn function_of(it: Callback, source: &str) -> Value {
    let (at, is_known, is_async, has_type) = match it {
        Callback::Arrow(it) => (
            it.span.start as usize,
            it.type_parameters.is_none(),
            it.r#async,
            it.return_type.is_some(),
        ),
        Callback::Function(it) => (
            it.span.start as usize,
            it.type_parameters.is_none()
                && !it.generator
                && it.body.is_some()
                && it.this_param.is_none(),
            it.r#async,
            it.return_type.is_some(),
        ),
    };
    if !is_known {
        return Value::Unknown;
    }
    let all = it.params();
    let items = all.items.iter().map(|p| {
        let BindingPattern::BindingIdentifier(id) = &p.pattern else {
            return None;
        };
        let value = (p.initializer.as_ref()).and_then(|value| literal_of(value, source));
        let kind = match (&p.type_annotation, value) {
            (Some(kind), _) => read(&kind.type_annotation, source),
            (None, Some(text)) => word(wide_of(&text)?),
            _ => return None,
        };
        let mark = if p.optional || p.initializer.is_some() {
            "?"
        } else {
            ""
        };
        Some(Param {
            name: format!("{}{mark}", id.name),
            kind,
        })
    });
    let rest = all.rest.iter().map(|p| {
        let BindingPattern::BindingIdentifier(id) = &p.rest.argument else {
            return None;
        };
        Some(Param {
            name: format!("...{}", id.name),
            kind: read(&p.type_annotation.as_ref()?.type_annotation, source),
        })
    });
    let Some(params) = items.chain(rest).collect::<Option<Vec<_>>>() else {
        return Value::Unknown;
    };
    Value::Function {
        at,
        params,
        result: Box::new(result_of(it, source)),
        // The type that is written has the promise already.
        is_async: is_async && !has_type,
    }
}

/// The code of a literal, which can be a type.
pub fn literal_of(it: &Expression, source: &str) -> Option<String> {
    let is_literal = match it {
        Expression::NumericLiteral(_)
        | Expression::StringLiteral(_)
        | Expression::BooleanLiteral(_) => true,
        Expression::TemplateLiteral(it) => it.expressions.is_empty(),
        Expression::UnaryExpression(it) => {
            it.operator == UnaryOperator::UnaryNegation
                && matches!(it.argument, Expression::NumericLiteral(_))
        }
        _ => false,
    };
    is_literal.then(|| Range::from(it.span()).of(source).into())
}

fn member(of: Value, name: &str) -> Value {
    Value::Member {
        of: Box::new(of),
        name: name.into(),
        filled: false,
    }
}

fn member_of(it: &StaticMemberExpression, source: &str) -> Value {
    let of = value_of(&it.object, source);
    let name = it.property.name.as_str();
    if it.optional {
        let sure = member(op(Op::Sure, [of.clone()]), name);
        return op(Op::Maybe, [of, sure]);
    }
    member(of, name)
}

/// What the source says about the value of some code.
pub fn value_of(it: &Expression, source: &str) -> Value {
    if let Some(text) = literal_of(it, source) {
        return Value::Literal(vec![text]);
    }
    let read_all = |it: &Expression| value_of(it, source);
    match it {
        Expression::ParenthesizedExpression(it) => read_all(&it.expression),
        Expression::TemplateLiteral(_) => plain("string"),
        Expression::NullLiteral(_) => plain("null"),
        Expression::JSXElement(_) | Expression::JSXFragment(_) => Value::Node,
        Expression::Identifier(it) => Value::Name(it.name.to_string(), it.span.start as usize),
        Expression::ArrowFunctionExpression(it) => function_of(Callback::Arrow(it), source),
        Expression::FunctionExpression(it) => function_of(Callback::Function(it), source),
        Expression::TSNonNullExpression(it) => op(Op::Sure, [read_all(&it.expression)]),
        Expression::TSAsExpression(it) => {
            let kind = Range::from(it.type_annotation.span()).of(source);
            if kind != "const" {
                return Value::Type(read(&it.type_annotation, source));
            }
            literal_of(&it.expression, source).map_or(Value::Unknown, |text| plain(&text))
        }
        Expression::ArrayExpression(it) => Value::List(
            (it.elements.iter())
                .map(|e| match e.as_expression() {
                    Some(it) => op(Op::Wide, [read_all(it)]),
                    None => Value::Unknown,
                })
                .collect(),
        ),
        Expression::ObjectExpression(it) => {
            let member = |it: &ObjectPropertyKind| match it {
                ObjectPropertyKind::ObjectProperty(it) => {
                    let PropertyKey::StaticIdentifier(_) = &it.key else {
                        return None;
                    };
                    Some((name_in(&it.key)?, op(Op::Wide, [read_all(&it.value)])))
                }
                _ => None,
            };
            let members: Option<Vec<_>> = it.properties.iter().map(member).collect();
            (members.filter(|all| !all.is_empty())).map_or(Value::Unknown, Value::Object)
        }
        Expression::StaticMemberExpression(it) => member_of(it, source),
        Expression::UnaryExpression(it) => match it.operator {
            UnaryOperator::LogicalNot => plain("boolean"),
            UnaryOperator::UnaryPlus => plain("number"),
            UnaryOperator::UnaryNegation | UnaryOperator::BitwiseNot => {
                op(Op::Number, [read_all(&it.argument)])
            }
            _ => Value::Unknown,
        },
        Expression::PrivateInExpression(_) => plain("boolean"),
        Expression::BinaryExpression(it) => {
            let both = || [read_all(&it.left), read_all(&it.right)];
            match it.operator {
                BinaryOperator::Addition => op(Op::Plus, both()),
                BinaryOperator::Subtraction
                | BinaryOperator::Multiplication
                | BinaryOperator::Division
                | BinaryOperator::Remainder
                | BinaryOperator::Exponential
                | BinaryOperator::BitwiseAnd
                | BinaryOperator::BitwiseOR
                | BinaryOperator::BitwiseXOR
                | BinaryOperator::ShiftLeft
                | BinaryOperator::ShiftRight
                | BinaryOperator::ShiftRightZeroFill => op(Op::Number, both()),
                _ => plain("boolean"),
            }
        }
        Expression::LogicalExpression(it) => {
            let of = [read_all(&it.left), read_all(&it.right)];
            op(
                match it.operator {
                    LogicalOperator::Or => Op::Or,
                    LogicalOperator::Coalesce => Op::Else,
                    LogicalOperator::And => Op::And,
                },
                of,
            )
        }
        Expression::ConditionalExpression(it) => {
            let of = [read_all(&it.consequent), read_all(&it.alternate)];
            op(Op::Either, of)
        }
        Expression::NewExpression(it) if it.type_arguments.is_none() => {
            op(Op::New, [read_all(&it.callee)])
        }
        Expression::CallExpression(it) => call_of(it, source),
        Expression::ChainExpression(it) => match &it.expression {
            ChainElement::CallExpression(it) => call_of(it, source),
            ChainElement::TSNonNullExpression(it) => op(Op::Sure, [read_all(&it.expression)]),
            ChainElement::StaticMemberExpression(it) => member_of(it, source),
            _ => Value::Unknown,
        },
        _ => Value::Unknown,
    }
}

pub fn is_hook(name: &str) -> bool {
    name.strip_prefix("use")
        .is_some_and(|rest| rest.is_empty() || rest.starts_with(|c: char| c.is_ascii_uppercase()))
}

fn call_of(it: &CallExpression, source: &str) -> Value {
    let Some(name) = called(&it.callee).filter(|_| it.type_arguments.is_none() && !it.optional)
    else {
        return Value::Unknown;
    };
    let first = it.arguments.first().and_then(Callback::given);
    match (name, first) {
        ("useId", _) => return plain("string"),
        ("useCallback", Some(first)) => return function_of(first, source),
        ("useMemo", Some(first)) => return op(Op::Call, [function_of(first, source)]),
        _ if is_hook(name) => return Value::Unknown,
        _ => {}
    }
    let Expression::StaticMemberExpression(callee) = &it.callee else {
        return op(Op::Call, [value_of(&it.callee, source)]);
    };
    let of = value_of(&callee.object, source);
    // What a callback gives back, whose parameters need no types.
    let given =
        (first.filter(|it| it.is_plain())).map_or(Value::Unknown, |it| result_of(it, source));
    let method = |of| op(Op::Method(name.into()), [of, given]);
    if callee.optional {
        return op(Op::Maybe, [of.clone(), method(op(Op::Sure, [of]))]);
    }
    method(of)
}

/// What functions of the language give back, whatever they get.
pub fn global(name: &str) -> Option<&'static str> {
    Some(match name {
        "String" => "string",
        "Number" | "parseInt" | "parseFloat" => "number",
        "Boolean" | "isNaN" | "isFinite" => "boolean",
        _ => return None,
    })
}

/// The methods of a list that give back one like it.
pub fn is_list_again(name: &str) -> bool {
    matches!(
        name,
        "reverse" | "slice" | "sort" | "toReversed" | "toSorted"
    )
}

#[derive(Clone, Copy)]
pub enum Kind {
    Text,
    Number,
    List,
    Date,
}

/// What a method of a text, a number, a list or a date gives back.
pub fn method_of(kind: Kind, name: &str) -> Option<&'static str> {
    Some(match (kind, name) {
        (
            Kind::Text,
            "charAt" | "concat" | "normalize" | "padEnd" | "padStart" | "repeat" | "replace"
            | "replaceAll" | "slice" | "substring" | "toLocaleLowerCase" | "toLocaleUpperCase"
            | "toLowerCase" | "toString" | "toUpperCase" | "trim" | "trimEnd" | "trimStart",
        )
        | (
            Kind::Number,
            "toExponential" | "toFixed" | "toLocaleString" | "toPrecision" | "toString",
        )
        | (Kind::List, "join" | "toLocaleString" | "toString")
        | (
            Kind::Date,
            "toDateString" | "toISOString" | "toLocaleDateString" | "toLocaleString"
            | "toLocaleTimeString" | "toString" | "toTimeString" | "toUTCString",
        ) => "string",
        (Kind::Text, "charCodeAt" | "indexOf" | "lastIndexOf" | "localeCompare" | "search")
        | (Kind::List, "findIndex" | "findLastIndex" | "indexOf" | "lastIndexOf")
        | (
            Kind::Date,
            "getDate" | "getDay" | "getFullYear" | "getHours" | "getMilliseconds" | "getMinutes"
            | "getMonth" | "getSeconds" | "getTime" | "getTimezoneOffset" | "valueOf",
        ) => "number",
        (Kind::Text, "endsWith" | "includes" | "startsWith")
        | (Kind::List, "every" | "includes" | "some") => "boolean",
        _ => return None,
    })
}
