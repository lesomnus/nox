//! Finds what a screen shows, which can be nothing yet.

use oxc::ast::ast::*;
use oxc::span::GetSpan;

use crate::parse::{Element, Range, bare, is_wrapper};
use crate::print::is_blank;

/// What a command calls the element that the screen shows, which need not be a layer.
pub const ROOT: &str = "root";

/// What the default export returns at its end. Earlier returns are for special cases.
#[derive(Debug, Clone, Copy)]
pub enum Root {
    /// With its start.
    Element(usize),
    Nothing(Range),
}

enum Body<'e, 'a> {
    Block(&'e FunctionBody<'a>),
    Value(&'e Expression<'a>),
}

/// The function of a component, also inside `memo` and the like.
fn function<'e, 'a>(expression: &'e Expression<'a>) -> Option<Body<'e, 'a>> {
    match bare(expression) {
        Expression::ArrowFunctionExpression(it) => match &it.body {
            ArrowFunctionBody::FunctionBody(body) => Some(Body::Block(body)),
            body => body.as_expression().map(Body::Value),
        },
        Expression::FunctionExpression(it) => it.body.as_deref().map(Body::Block),
        Expression::CallExpression(it) if is_wrapper(&it.callee) => {
            function(it.arguments.first()?.as_expression()?)
        }
        _ => None,
    }
}

fn named<'e, 'a>(statement: &'e Statement<'a>, name: &str) -> Option<Option<Body<'e, 'a>>> {
    let variables = |it: &'e VariableDeclaration<'a>| {
        let found = it.declarations.iter().find(|d| {
            d.id.get_binding_identifier()
                .is_some_and(|id| id.name == name)
        })?;
        Some(found.init.as_ref().and_then(function))
    };
    let declared = |it: &'e Function<'a>| {
        let own = it.id.as_ref().is_some_and(|id| id.name == name);
        own.then(|| it.body.as_deref().map(Body::Block))
    };
    match statement {
        Statement::FunctionDeclaration(it) => declared(it),
        Statement::VariableDeclaration(it) => variables(it),
        Statement::ExportDeclaration(it) => match &it.declaration {
            Declaration::FunctionDeclaration(it) => declared(it),
            Declaration::VariableDeclaration(it) => variables(it),
            _ => None,
        },
        _ => None,
    }
}

fn screen<'e, 'a>(program: &'e Program<'a>) -> Option<Body<'e, 'a>> {
    let exported = program.body.iter().find_map(|statement| match statement {
        Statement::ExportDefaultDeclaration(it) => Some(&it.declaration),
        _ => None,
    })?;
    if let ExportDefaultDeclarationKind::FunctionDeclaration(it) = exported {
        return it.body.as_deref().map(Body::Block);
    }
    let expression = exported.as_expression()?;
    let Expression::Identifier(it) = expression else {
        return function(expression);
    };
    let mut statements = program.body.iter();
    statements.find_map(|s| named(s, &it.name)).flatten()
}

pub fn root(program: &Program) -> Option<Root> {
    let shown = match screen(program)? {
        Body::Value(value) => value,
        Body::Block(body) => {
            let mut returns = body.statements.iter().filter_map(|s| match s {
                Statement::ReturnStatement(it) => Some(it.argument.as_ref()),
                _ => None,
            });
            returns.next_back()??
        }
    };
    let node = bare(shown);
    let range: Range = node.span().into();
    match node {
        Expression::JSXElement(_) | Expression::JSXFragment(_) => Some(Root::Element(range.start)),
        Expression::NullLiteral(_) => Some(Root::Nothing(range)),
        Expression::BooleanLiteral(it) if !it.value => Some(Root::Nothing(range)),
        Expression::Identifier(it) if it.name == "undefined" => Some(Root::Nothing(range)),
        _ => None,
    }
}

/// Whether there is nothing between the tags of an element.
pub fn is_blank_element(source: &str, element: &Element) -> bool {
    let mut children = element.children.iter().zip(&element.places);
    children.all(|(child, range)| {
        matches!(child, crate::parse::Child::Text(_)) && is_blank(range.of(source))
    })
}
