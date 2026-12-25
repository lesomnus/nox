use std::collections::HashSet;

use oxc::allocator::Allocator;
use oxc::ast::ast::*;
use oxc::ast_visit::{Visit, walk};
use oxc::parser::Parser;
use oxc::span::{GetSpan, SourceType, Span};
use oxc::syntax::operator::UnaryOperator;
use oxc::syntax::scope::ScopeFlags;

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

/// The parts of a file the engine needs, copied out of the arena.
#[derive(Debug, Default)]
pub struct Parsed {
    /// The parser recovers from errors, but positions in a broken file cannot be trusted.
    pub broken: bool,
    pub imports: Vec<Import>,
    pub declarations: Vec<Declaration>,
    pub references: Vec<Reference>,
    /// Every name that is bound or read, including types.
    pub names: HashSet<String>,
    /// Blocks and functions, which decide what local names mean.
    pub regions: Vec<Range>,
    /// Strings and templates, whose line breaks are part of the value.
    pub verbatim: Vec<Range>,
    /// Every JSX element in source order.
    pub elements: Vec<Element>,
}

/// A value import. Type-only names are kept because they take part in the formatting.
#[derive(Debug)]
pub struct Import {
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
}

impl Element {
    /// The JSX elements directly inside.
    pub fn elements(&self) -> impl Iterator<Item = Range> {
        self.children.iter().filter_map(|child| match child {
            Child::Element(range) => Some(*range),
            _ => None,
        })
    }
}

#[derive(Debug)]
pub enum Tag {
    Name(String),
    Member(String, String),
    Other,
}

#[derive(Debug)]
pub enum Attribute {
    Spread(Range),
    Named {
        name: String,
        range: Range,
        value: Option<(Range, Initializer)>,
    },
}

impl Attribute {
    pub fn range(&self) -> Range {
        match self {
            Self::Spread(range) | Self::Named { range, .. } => *range,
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
    Other,
}

#[derive(Debug)]
pub enum Child {
    Text(Range),
    Element(Range),
    Expression(Range, Literal),
    Other,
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
    let mut reader = Reader {
        parsed: Parsed {
            names: names.0,
            imports: result.program.body.iter().filter_map(import).collect(),
            ..Parsed::default()
        },
        scopes: Vec::new(),
        calls: 0,
        ignored: HashSet::new(),
        called: HashSet::new(),
    };
    reader.visit_program(&result.program);
    reader.parsed
}

fn import(statement: &Statement) -> Option<Import> {
    let Statement::ImportDeclaration(import) = statement else {
        return None;
    };
    if import.import_kind.is_type() {
        return None;
    }
    let mut result = Import {
        module: import.source.value.as_str()?.into(),
        namespace: None,
        names: Vec::new(),
    };
    for specifier in import.specifiers.iter().flatten() {
        match specifier {
            ImportDeclarationSpecifier::ImportSpecifier(s) => result.names.push(ImportedName {
                range: s.span.into(),
                imported: s.imported.to_string(),
                local: s.local.name.to_string(),
                is_type: s.import_kind.is_type(),
            }),
            ImportDeclarationSpecifier::ImportNamespaceSpecifier(s) => {
                result.namespace = Some(s.local.name.to_string());
            }
            ImportDeclarationSpecifier::ImportDefaultSpecifier(_) => {}
        }
    }
    Some(result)
}

/// Collects the names an import could collide with. Property names and exported names are not bindings.
#[derive(Default)]
struct Names(HashSet<String>);

impl<'a> Visit<'a> for Names {
    fn visit_identifier_reference(&mut self, it: &IdentifierReference<'a>) {
        self.0.insert(it.name.to_string());
    }

    fn visit_binding_identifier(&mut self, it: &BindingIdentifier<'a>) {
        self.0.insert(it.name.to_string());
    }

    fn visit_export_specifier(&mut self, _: &ExportSpecifier<'a>) {}
}

struct Reader {
    parsed: Parsed,
    scopes: Vec<Range>,
    /// The number of enclosing calls.
    calls: usize,
    /// Positions of identifiers that do not use the value, such as the object of a member access.
    ignored: HashSet<u32>,
    /// Positions of identifiers that the innermost call uses only once.
    called: HashSet<u32>,
}

fn literal(expression: &Expression) -> Literal {
    match expression {
        Expression::BooleanLiteral(it) => Literal::Boolean(it.value),
        Expression::NumericLiteral(it) => Literal::Number(it.value),
        Expression::UnaryExpression(it) if it.operator == UnaryOperator::UnaryNegation => {
            match &it.argument {
                Expression::NumericLiteral(number) => Literal::Number(-number.value),
                _ => Literal::Other,
            }
        }
        // A lone surrogate cannot be stored in a UTF-8 file.
        Expression::StringLiteral(it) => match it.value.as_str() {
            Some(text) => Literal::Text(text.into()),
            None => Literal::Other,
        },
        _ => Literal::Other,
    }
}

fn contained(container: &JSXExpressionContainer) -> (Range, Literal) {
    let literal = container
        .expression
        .as_expression()
        .map_or(Literal::Other, literal);
    (container.expression.span().into(), literal)
}

/// Wrappers that render the component they receive once.
fn is_wrapper(callee: &Expression) -> bool {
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

impl Reader {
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

    fn declare(&mut self, name: &BindingIdentifier, span: Span) {
        if let Some(scope) = self.scopes.last() {
            self.parsed.declarations.push(Declaration {
                name: name.name.to_string(),
                range: span.into(),
                scope: *scope,
            });
        }
    }

    fn ignore(&mut self, expression: &Expression) {
        if let Expression::Identifier(it) = expression {
            self.ignored.insert(it.span.start);
        }
    }
}

impl<'a> Visit<'a> for Reader {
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
            self.declare(id, it.span);
        }
        self.parsed.regions.push(it.span.into());
        walk::walk_function(self, it, flags);
    }

    fn visit_arrow_function_expression(&mut self, it: &ArrowFunctionExpression<'a>) {
        self.parsed.regions.push(it.span.into());
        walk::walk_arrow_function_expression(self, it);
    }

    fn visit_string_literal(&mut self, it: &StringLiteral<'a>) {
        self.parsed.verbatim.push(it.span.into());
    }

    fn visit_template_element(&mut self, it: &TemplateElement<'a>) {
        self.parsed.verbatim.push(it.span.into());
    }

    fn visit_class(&mut self, it: &Class<'a>) {
        if it.r#type == ClassType::ClassDeclaration
            && let Some(id) = &it.id
        {
            self.declare(id, it.span);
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
            self.declare(id, it.span);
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
            _ => Tag::Other,
        };
        let name = opening.name.span();
        let name_end = opening.type_arguments.as_ref().map_or(name, |t| t.span);
        self.parsed.elements.push(Element {
            range: it.span.into(),
            tag,
            name: name.into(),
            opening: opening.span.into(),
            name_end: name_end.end as usize,
            attributes: opening.attributes.iter().map(attribute).collect(),
            children: it.children.iter().map(child).collect(),
            places: it.children.iter().map(|c| c.span().into()).collect(),
            closing: it.closing_element.as_ref().map(|c| c.span.start as usize),
            closing_name: (it.closing_element.as_ref()).map(|c| c.name.span().into()),
            repeated: self.calls > 0,
        });
        walk::walk_jsx_element(self, it);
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
        JSXChild::ExpressionContainer(it) => {
            let (range, literal) = contained(it);
            Child::Expression(range, literal)
        }
        _ => Child::Other,
    }
}
