//! Everything the Code API needs to know about a file, copied out of the arena.

use oxc::allocator::Allocator;
use oxc::ast::ast::*;
use oxc::ast::{AstKind, AstType};
use oxc::ast_visit::{Visit, walk};
use oxc::parser::Parser;
use oxc::span::{GetSpan, SourceType};
use oxc::syntax::scope::ScopeFlags;

use super::model::{ImportRef, SymbolKind};
use crate::parse::{ImportedName, Range};
use crate::print::is_blank;

pub fn encloses(outer: Range, inner: Range) -> bool {
    outer.start <= inner.start && inner.end <= outer.end
}

#[derive(Debug, Default)]
pub struct Syntax {
    pub items: Vec<Item>,
    pub comments: Vec<Range>,
    pub directives: Vec<Range>,
    /// After a byte order mark and a `#!` line.
    pub start: usize,
    /// Every node except JSX text, in visiting order.
    pub nodes: Vec<(AstType, Range)>,
    pub texts: Vec<Range>,
    pub elements: Vec<Element>,
    /// Elements without a name, which can only get children.
    pub fragments: Vec<Element>,
    /// JSX that is not inside other JSX.
    pub jsx: Vec<Range>,
    pub templates: Vec<Range>,
    pub references: Vec<(String, usize)>,
    pub bindings: Vec<(String, usize)>,
    /// Modules loaded by other means than an import declaration.
    pub loads: Vec<ImportRef>,
    /// Names that a block declares more often than JavaScript allows.
    pub duplicates: Vec<String>,
    pub depth: usize,
}

/// A statement of the file or of a function body.
#[derive(Debug)]
pub struct Item {
    pub range: Range,
    /// Without `export`.
    pub declaration: Range,
    pub export: Export,
    pub kind: SymbolKind,
    /// The first name, the name of a called hook, or a description.
    pub label: String,
    pub names: Vec<String>,
    /// How many variables it declares.
    pub declarators: usize,
    pub constant: bool,
    /// It calls a hook, which must happen on every render.
    pub hook: bool,
    pub function: Option<Function>,
    pub import: Option<Import>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Export {
    No,
    Named,
    Default,
}

#[derive(Debug)]
pub struct Function {
    pub body: Range,
    /// False for the expression of an arrow function.
    pub block: bool,
    pub is_async: bool,
    pub generator: bool,
    pub directives: Vec<Range>,
    pub items: Vec<Item>,
    /// Statements that return from this function.
    pub returns: Vec<Range>,
    /// The returned expressions with JSX, without parentheses.
    pub jsx: Vec<Range>,
}

#[derive(Debug)]
pub struct Import {
    pub module: String,
    pub type_only: bool,
    pub source: Range,
    pub default: Option<(Range, String)>,
    pub namespace: Option<(Range, String)>,
    pub names: Vec<ImportedName>,
    /// It has neither attributes nor a phase, so names can be added.
    pub plain: bool,
}

impl Import {
    pub fn refs(&self) -> Vec<ImportRef> {
        let make = |name: &str, local: Option<&str>, type_only| ImportRef {
            module: self.module.clone(),
            name: name.into(),
            local: local.map(Into::into),
            type_only,
        };
        let default = self.default.iter().map(|(_, l)| ("default", l, false));
        let namespace = self.namespace.iter().map(|(_, l)| ("*", l, false));
        let names = self.names.iter();
        let names = names.map(|n| (n.imported.as_str(), &n.local, n.is_type));
        let refs: Vec<_> = default
            .chain(namespace)
            .chain(names)
            .map(|(name, local, is_type)| make(name, Some(local), self.type_only || is_type))
            .collect();
        if refs.is_empty() {
            return vec![make("(side effect)", None, self.type_only)];
        }
        refs
    }
}

#[derive(Debug)]
pub struct Element {
    pub range: Range,
    pub opening: Range,
    /// The tag name without its type arguments.
    pub name: Range,
    /// The end of the tag name and its type arguments.
    pub name_end: usize,
    /// Spread attributes have no name.
    pub attributes: Vec<(Option<String>, Range, Option<Range>)>,
    /// Without blank text. Text is trimmed.
    pub children: Vec<Range>,
    pub closing: Option<usize>,
}

/// `None` if there is a syntax error.
pub fn read(source: &str) -> Option<Syntax> {
    with_program(source, |program| {
        let mut reader = Reader {
            source,
            depth: 0,
            syntax: Syntax::default(),
        };
        reader.visit_program(program);
        let mut syntax = reader.syntax;
        syntax.comments = program.comments.iter().map(|c| c.span.into()).collect();
        syntax.directives = program.directives.iter().map(|d| d.span.into()).collect();
        syntax.start = if source.starts_with('\u{feff}') { 3 } else { 0 };
        if let Some(hashbang) = &program.hashbang {
            syntax.start = hashbang.span.end as usize;
        }
        syntax.items = items(&program.body, false, &syntax.jsx);
        for item in &syntax.items {
            if item.kind == SymbolKind::Export {
                syntax.loads.extend(reexport(&program.body, item.range));
            }
        }
        syntax
    })
}

pub fn with_program<T>(source: &str, read: impl FnOnce(&Program) -> T) -> Option<T> {
    let allocator = Allocator::default();
    let result = Parser::new(&allocator, source, SourceType::tsx()).parse();
    if result.fatal_error || result.diagnostics.has_errors() {
        return None;
    }
    Some(read(&result.program))
}

fn reexport(body: &[Statement], range: Range) -> Option<ImportRef> {
    let statement = body.iter().find(|s| Range::from(s.span()) == range)?;
    let (source, kind) = match statement {
        Statement::ExportAllDeclaration(it) => (&it.source, it.export_kind),
        Statement::ExportFromDeclaration(it) => (&it.source, it.export_kind),
        _ => return None,
    };
    Some(load(source.value.as_str(), "(re-export)", kind.is_type()))
}

fn load(module: Option<&str>, name: &str, type_only: bool) -> ImportRef {
    ImportRef {
        module: module.unwrap_or_default().into(),
        name: name.into(),
        local: None,
        type_only,
    }
}

fn items(statements: &[Statement], inner: bool, jsx: &[Range]) -> Vec<Item> {
    statements.iter().map(|s| item(s, inner, jsx)).collect()
}

fn item(statement: &Statement, inner: bool, jsx: &[Range]) -> Item {
    let range: Range = statement.span().into();
    let mut item = Item {
        range,
        declaration: range,
        export: Export::No,
        kind: SymbolKind::Statement,
        label: "statement".into(),
        names: Vec::new(),
        declarators: 1,
        constant: false,
        hook: false,
        function: None,
        import: None,
    };
    match statement {
        Statement::ImportDeclaration(it) => {
            item.kind = SymbolKind::Import;
            let import = import(it);
            item.label = format!("import:{}", import.module);
            item.names = import.refs().into_iter().filter_map(|r| r.local).collect();
            item.import = Some(import);
        }
        Statement::ExportDeclaration(it) => {
            item.export = Export::Named;
            item.declaration = it.declaration.span().into();
            describe(&mut item, &it.declaration, inner, jsx);
        }
        Statement::ExportDefaultDeclaration(it) => {
            item.export = Export::Default;
            item.declaration = it.declaration.span().into();
            item.label = "default".into();
            item.kind = SymbolKind::Export;
            match &it.declaration {
                ExportDefaultDeclarationKind::FunctionDeclaration(it) => {
                    named_function(&mut item, it, inner, jsx);
                }
                ExportDefaultDeclarationKind::ClassDeclaration(it) => {
                    item.kind = SymbolKind::Class;
                    name(&mut item, it.id.as_ref());
                }
                ExportDefaultDeclarationKind::TSInterfaceDeclaration(it) => {
                    item.kind = SymbolKind::Type;
                    name(&mut item, Some(&it.id));
                }
                other => {
                    if let Some(function) = other.as_expression().and_then(|e| callable(e, jsx)) {
                        item.kind = SymbolKind::Component;
                        item.function = Some(function);
                    }
                }
            }
        }
        Statement::ExportNamedDeclaration(_)
        | Statement::ExportFromDeclaration(_)
        | Statement::ExportAllDeclaration(_)
        | Statement::TSExportAssignment(_)
        | Statement::TSNamespaceExportDeclaration(_) => {
            item.kind = SymbolKind::Export;
            item.label = "export".into();
        }
        Statement::ExpressionStatement(it) if inner => {
            let mut expression = it.expression.get_inner_expression();
            if let Expression::AwaitExpression(it) = expression {
                expression = it.argument.get_inner_expression();
            }
            if let Some(hook) = hook(expression) {
                item.kind = SymbolKind::Hook;
                item.label = hook.into();
                item.hook = true;
            }
        }
        other => {
            if let Some(declaration) = other.as_declaration() {
                describe(&mut item, declaration, inner, jsx);
            }
        }
    }
    item
}

fn name(item: &mut Item, id: Option<&BindingIdentifier>) {
    if let Some(id) = id {
        item.label = id.name.to_string();
        item.names = vec![item.label.clone()];
    }
}

fn function_kind(name: &str, inner: bool) -> SymbolKind {
    if inner {
        SymbolKind::Handler
    } else if name.starts_with(char::is_uppercase) || name == "default" {
        SymbolKind::Component
    } else {
        SymbolKind::Function
    }
}

fn named_function(item: &mut Item, it: &oxc::ast::ast::Function, inner: bool, jsx: &[Range]) {
    name(item, it.id.as_ref());
    item.kind = function_kind(&item.label, inner);
    item.function = it.body.as_ref().map(|body| Function {
        is_async: it.r#async,
        generator: it.generator,
        ..block(body, jsx)
    });
}

fn describe(item: &mut Item, declaration: &Declaration, inner: bool, jsx: &[Range]) {
    match declaration {
        Declaration::FunctionDeclaration(it) => named_function(item, it, inner, jsx),
        Declaration::ClassDeclaration(it) => {
            item.kind = SymbolKind::Class;
            name(item, it.id.as_ref());
        }
        Declaration::TSTypeAliasDeclaration(it) => {
            item.kind = SymbolKind::Type;
            name(item, Some(&it.id));
        }
        Declaration::TSInterfaceDeclaration(it) => {
            item.kind = SymbolKind::Type;
            name(item, Some(&it.id));
        }
        Declaration::TSEnumDeclaration(it) => {
            item.kind = SymbolKind::Type;
            name(item, Some(&it.id));
        }
        Declaration::VariableDeclaration(it) => {
            item.declarators = it.declarations.len();
            item.constant = it.kind.is_const();
            item.names = it
                .declarations
                .iter()
                .flat_map(|d| d.id.get_binding_identifiers())
                .map(|id| id.name.to_string())
                .collect();
            if let Some(first) = item.names.first() {
                item.label = first.clone();
            }
            item.kind = if it.kind.is_const() {
                SymbolKind::Constant
            } else {
                SymbolKind::Variable
            };
            let inits = it.declarations.iter().filter_map(|d| d.init.as_ref());
            item.hook = inits
                .map(Expression::get_inner_expression)
                .any(|init| hook(init).is_some());
            let [only] = it.declarations.as_slice() else {
                return;
            };
            let Some(init) = &only.init else { return };
            if matches!(only.id, BindingPattern::BindingIdentifier(_))
                && let Some(function) = callable(init, jsx)
            {
                item.kind = function_kind(&item.label, inner);
                item.function = Some(function);
            } else if inner && let Some(hook) = hook(init.get_inner_expression()) {
                item.kind = match hook {
                    "useState" | "useReducer" => SymbolKind::State,
                    _ => SymbolKind::Hook,
                };
            }
        }
        _ => {}
    }
}

fn callee<'e>(expression: &'e Expression) -> Option<(&'e str, &'e CallExpression<'e>)> {
    let Expression::CallExpression(call) = expression else {
        return None;
    };
    let name = match &call.callee {
        Expression::Identifier(it) => it.name.as_str(),
        Expression::StaticMemberExpression(it) => it.property.name.as_str(),
        _ => return None,
    };
    Some((name, call))
}

fn hook<'e>(expression: &'e Expression) -> Option<&'e str> {
    let (name, _) = callee(expression)?;
    let rest = name.strip_prefix("use")?;
    (rest.is_empty() || rest.starts_with(char::is_uppercase)).then_some(name)
}

/// The function that a declaration stands for, also through wrappers such as `memo`.
fn callable(expression: &Expression, jsx: &[Range]) -> Option<Function> {
    match expression.get_inner_expression() {
        Expression::FunctionExpression(it) => Some(Function {
            is_async: it.r#async,
            generator: it.generator,
            ..block(it.body.as_ref()?, jsx)
        }),
        Expression::ArrowFunctionExpression(it) => Some(match &it.body {
            ArrowFunctionBody::FunctionBody(body) => Function {
                is_async: it.r#async,
                ..block(body, jsx)
            },
            other => {
                let expression = other.as_expression()?;
                Function {
                    body: expression.span().into(),
                    block: false,
                    is_async: it.r#async,
                    generator: false,
                    directives: Vec::new(),
                    items: Vec::new(),
                    returns: Vec::new(),
                    jsx: rendered(expression, jsx).into_iter().collect(),
                }
            }
        }),
        other => {
            let (name, call) = callee(other)?;
            let wraps = matches!(
                name,
                "memo" | "forwardRef" | "observer" | "useCallback" | "useEffectEvent"
            ) || name
                .strip_prefix("with")
                .is_some_and(|rest| rest.starts_with(char::is_uppercase));
            if !wraps {
                return None;
            }
            callable(call.arguments.first()?.as_expression()?, jsx)
        }
    }
}

/// The expression without parentheses, if it has JSX.
fn rendered(expression: &Expression, jsx: &[Range]) -> Option<Range> {
    let range = expression.without_parentheses().span().into();
    jsx.iter().any(|j| encloses(range, *j)).then_some(range)
}

fn block(body: &FunctionBody, jsx: &[Range]) -> Function {
    struct Returns<'j> {
        jsx: &'j [Range],
        returns: Vec<Range>,
        rendered: Vec<Range>,
    }

    impl<'a> Visit<'a> for Returns<'_> {
        fn visit_function(&mut self, _: &oxc::ast::ast::Function<'a>, _: ScopeFlags) {}
        fn visit_arrow_function_expression(&mut self, _: &ArrowFunctionExpression<'a>) {}
        fn visit_class(&mut self, _: &Class<'a>) {}

        fn visit_return_statement(&mut self, it: &ReturnStatement<'a>) {
            self.returns.push(it.span.into());
            let argument = it.argument.as_ref();
            self.rendered
                .extend(argument.and_then(|e| rendered(e, self.jsx)));
        }
    }

    let mut returns = Returns {
        jsx,
        returns: Vec::new(),
        rendered: Vec::new(),
    };
    returns.visit_function_body(body);
    Function {
        body: body.span.into(),
        block: true,
        is_async: false,
        generator: false,
        directives: body.directives.iter().map(|d| d.span.into()).collect(),
        items: items(&body.statements, true, jsx),
        returns: returns.returns,
        jsx: returns.rendered,
    }
}

fn import(it: &ImportDeclaration) -> Import {
    let mut import = Import {
        module: it.source.value.as_str().unwrap_or_default().into(),
        type_only: it.import_kind.is_type(),
        source: it.source.span.into(),
        default: None,
        namespace: None,
        names: Vec::new(),
        plain: it.phase.is_none() && it.with_clause.is_none(),
    };
    for specifier in it.specifiers.iter().flatten() {
        match specifier {
            ImportDeclarationSpecifier::ImportSpecifier(s) => import.names.push(ImportedName {
                range: s.span.into(),
                imported: s.imported.to_string(),
                local: s.local.name.to_string(),
                is_type: s.import_kind.is_type(),
            }),
            ImportDeclarationSpecifier::ImportNamespaceSpecifier(s) => {
                import.namespace = Some((s.span.into(), s.local.name.to_string()));
            }
            ImportDeclarationSpecifier::ImportDefaultSpecifier(s) => {
                import.default = Some((s.span.into(), s.local.name.to_string()));
            }
        }
    }
    import
}

struct Reader<'s> {
    source: &'s str,
    depth: usize,
    syntax: Syntax,
}

/// Names declared directly in a block: how many in all, and whether one of them is lexical.
#[derive(Default)]
struct Names(Vec<(String, bool)>);

impl Names {
    fn statements(&mut self, statements: &[Statement], top: bool) {
        for statement in statements {
            let declaration = match statement {
                Statement::ExportDeclaration(it) => Some(&it.declaration),
                Statement::ImportDeclaration(it) => {
                    let specifiers = it.specifiers.iter().flatten();
                    self.0
                        .extend(specifiers.map(|s| (s.local().name.to_string(), true)));
                    None
                }
                Statement::ExportDefaultDeclaration(it) => {
                    let id = match &it.declaration {
                        ExportDefaultDeclarationKind::FunctionDeclaration(it) => it.id.as_ref(),
                        ExportDefaultDeclarationKind::ClassDeclaration(it) => it.id.as_ref(),
                        _ => None,
                    };
                    self.0.extend(id.map(|id| (id.name.to_string(), true)));
                    None
                }
                other => other.as_declaration(),
            };
            match declaration {
                Some(Declaration::VariableDeclaration(it)) => {
                    let names = it.declarations.iter();
                    let names = names.flat_map(|d| d.id.get_binding_identifiers());
                    self.0
                        .extend(names.map(|id| (id.name.to_string(), !it.kind.is_var())));
                }
                Some(Declaration::FunctionDeclaration(it)) if it.body.is_some() => {
                    let id = it.id.as_ref();
                    self.0.extend(id.map(|id| (id.name.to_string(), !top)));
                }
                Some(Declaration::ClassDeclaration(it)) => {
                    let id = it.id.as_ref();
                    self.0.extend(id.map(|id| (id.name.to_string(), true)));
                }
                _ => {}
            }
        }
    }

    fn parameters(&mut self, params: &FormalParameters) {
        let rest = params.rest.iter().map(|r| &r.rest.argument);
        let patterns = params.items.iter().map(|p| &p.pattern).chain(rest);
        let names = patterns.flat_map(|p| p.get_binding_identifiers());
        self.0.extend(names.map(|id| (id.name.to_string(), false)));
    }

    fn duplicates(mut self) -> Vec<String> {
        self.0.sort();
        self.0
            .chunk_by(|a, b| a.0 == b.0)
            .filter(|group| group.len() > 1 && group.iter().any(|(_, lexical)| *lexical))
            .filter_map(|group| group.first().map(|(name, _)| name.clone()))
            .collect()
    }
}

impl Reader<'_> {
    fn check_function(&mut self, params: &FormalParameters, body: &FunctionBody) {
        let mut names = Names::default();
        names.parameters(params);
        names.statements(&body.statements, true);
        self.syntax.duplicates.extend(names.duplicates());
    }

    fn check_block(&mut self, statements: &[Statement], top: bool) {
        let mut names = Names::default();
        names.statements(statements, top);
        self.syntax.duplicates.extend(names.duplicates());
    }

    fn trimmed(&self, range: Range) -> Option<Range> {
        let text = range.of(self.source);
        let start =
            range.start + text.len() - text.trim_start_matches(crate::print::is_space).len();
        let end = range.start + text.trim_end_matches(crate::print::is_space).len();
        (!is_blank(text)).then_some(Range { start, end })
    }

    fn element(&self, it: &JSXElement) -> Element {
        let opening = &it.opening_element;
        let name = opening.name.span();
        let name_end = opening.type_arguments.as_ref().map_or(name, |t| t.span);
        Element {
            range: it.span.into(),
            opening: opening.span.into(),
            name: name.into(),
            name_end: name_end.end as usize,
            attributes: opening
                .attributes
                .iter()
                .map(|attribute| match attribute {
                    JSXAttributeItem::Attribute(it) => (
                        Some(match &it.name {
                            JSXAttributeName::Identifier(name) => name.name.to_string(),
                            JSXAttributeName::NamespacedName(name) => {
                                format!("{}:{}", name.namespace.name, name.name.name)
                            }
                        }),
                        it.span.into(),
                        it.value.as_ref().map(|v| v.span().into()),
                    ),
                    JSXAttributeItem::SpreadAttribute(it) => (None, it.span.into(), None),
                })
                .collect(),
            children: self.children(&it.children),
            closing: it.closing_element.as_ref().map(|c| c.span.start as usize),
        }
    }

    fn fragment(&self, it: &JSXFragment) -> Element {
        let opening: Range = it.opening_fragment.span.into();
        let name = Range {
            start: opening.start + 1,
            end: opening.start + 1,
        };
        Element {
            range: it.span.into(),
            opening,
            name,
            name_end: name.end,
            attributes: Vec::new(),
            children: self.children(&it.children),
            closing: Some(it.closing_fragment.span.start as usize),
        }
    }

    fn children(&self, children: &[JSXChild]) -> Vec<Range> {
        let shown = children.iter().filter_map(|child| match child {
            JSXChild::Text(it) => self.trimmed(it.span.into()),
            other => Some(other.span().into()),
        });
        shown.collect()
    }
}

impl<'a> Visit<'a> for Reader<'_> {
    fn enter_node(&mut self, kind: AstKind<'a>) {
        self.depth += 1;
        self.syntax.depth = self.syntax.depth.max(self.depth);
        let range: Range = kind.span().into();
        match kind {
            AstKind::JSXText(_) => {
                self.syntax.texts.push(range);
                return;
            }
            AstKind::JSXElement(_) | AstKind::JSXFragment(_) => {
                let outer = self.syntax.jsx.last();
                if outer.is_none_or(|outer| outer.end <= range.start) {
                    self.syntax.jsx.push(range);
                }
                if let AstKind::JSXElement(it) = kind {
                    let element = self.element(it);
                    self.syntax.elements.push(element);
                }
                if let AstKind::JSXFragment(it) = kind {
                    let fragment = self.fragment(it);
                    self.syntax.fragments.push(fragment);
                }
            }
            AstKind::TemplateElement(_) => self.syntax.templates.push(range),
            AstKind::IdentifierReference(it) => {
                self.syntax
                    .references
                    .push((it.name.to_string(), range.start));
                // Its only allowed use, a call with a literal, is counted there.
                if it.name == "require" {
                    self.syntax.loads.push(load(None, "require()", false));
                }
            }
            AstKind::BindingIdentifier(it) => {
                self.syntax
                    .bindings
                    .push((it.name.to_string(), range.start));
            }
            AstKind::ImportExpression(it) => {
                let module = match &it.source {
                    Expression::StringLiteral(source) => source.value.as_str(),
                    _ => None,
                };
                self.syntax.loads.push(load(module, "import()", false));
            }
            AstKind::TSImportType(it) => {
                let module = it.source.value.as_str();
                self.syntax.loads.push(load(module, "import()", true));
            }
            AstKind::TSExternalModuleReference(it) => {
                let module = it.expression.value.as_str();
                self.syntax.loads.push(load(module, "require()", false));
            }
            // Vite loads modules through `import.meta.glob`.
            AstKind::StaticMemberExpression(it)
                if matches!(it.object, Expression::ImportMeta(_))
                    && it.property.name.starts_with("glob") =>
            {
                self.syntax
                    .loads
                    .push(load(None, "import.meta.glob()", false));
            }
            // Not a node of its own, so it has no boundary to protect.
            AstKind::Program(_) => return,
            _ => {}
        }
        // `<Stack />` can become `<Stack>` for its first child. The attributes are nodes themselves.
        let range = match kind {
            AstKind::JSXOpeningElement(_) => Range {
                start: range.start,
                end: range.start + 1,
            },
            _ => range,
        };
        self.syntax.nodes.push((kind.ty(), range));
    }

    fn leave_node(&mut self, _: AstKind<'a>) {
        self.depth -= 1;
    }

    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        walk::walk_call_expression(self, it);
        if let Some(module) = it.common_js_require() {
            // Replace the unknown module noted for the callee.
            let unknown = load(None, "require()", false);
            if let Some(at) = self.syntax.loads.iter().rposition(|l| *l == unknown) {
                self.syntax.loads[at] = load(module.value.as_str(), "require()", false);
            }
        }
    }

    fn visit_program(&mut self, it: &Program<'a>) {
        self.check_block(&it.body, true);
        walk::walk_program(self, it);
    }

    fn visit_block_statement(&mut self, it: &BlockStatement<'a>) {
        self.check_block(&it.body, false);
        walk::walk_block_statement(self, it);
    }

    fn visit_function(&mut self, it: &oxc::ast::ast::Function<'a>, flags: ScopeFlags) {
        if let Some(body) = &it.body {
            self.check_function(&it.params, body);
        }
        walk::walk_function(self, it, flags);
    }

    fn visit_arrow_function_expression(&mut self, it: &ArrowFunctionExpression<'a>) {
        if let ArrowFunctionBody::FunctionBody(body) = &it.body {
            self.check_function(&it.params, body);
        }
        walk::walk_arrow_function_expression(self, it);
    }
}
