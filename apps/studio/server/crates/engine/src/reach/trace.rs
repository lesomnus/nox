//! Where a value comes from and what is done with it.
//!
//! A window can be had from every event and every element, and an element loads what its attributes
//! name. Nobody can list all the ways, so this goes the other way around: a value is harmless if the
//! file shows where it comes from. Of any other one, code asks if it does something that matters.

use super::*;

/// What is done with a value.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Use {
    Called,
    /// Something in it is used.
    Opened,
    Written,
    /// Another name, a function or a list has it now.
    Passed,
    Read,
}

/// Globals that have neither a window nor an element in them.
const PLAIN: [&str; 52] = [
    "Object",
    "Array",
    "Math",
    "JSON",
    "Number",
    "String",
    "Boolean",
    "BigInt",
    "Date",
    "Intl",
    "Promise",
    "Map",
    "Set",
    "WeakMap",
    "WeakSet",
    "Symbol",
    "RegExp",
    "Error",
    "TypeError",
    "URL",
    "URLSearchParams",
    "FormData",
    "Headers",
    "Response",
    "Blob",
    "File",
    "AbortController",
    "TextEncoder",
    "TextDecoder",
    "Uint8Array",
    "React",
    "process",
    "console",
    "crypto",
    "performance",
    "localStorage",
    "sessionStorage",
    "undefined",
    "NaN",
    "Infinity",
    "parseInt",
    "parseFloat",
    "isNaN",
    "isFinite",
    "encodeURIComponent",
    "decodeURIComponent",
    "encodeURI",
    "atob",
    "btoa",
    "structuredClone",
    "fetch",
    "confirm",
];
/// Give each item of what they are called on to a function.
const EACH: [&str; 22] = [
    "map",
    "filter",
    "forEach",
    "find",
    "findIndex",
    "findLast",
    "findLastIndex",
    "some",
    "every",
    "flatMap",
    "sort",
    "toSorted",
    "reduce",
    "reduceRight",
    "from",
    "fromEntries",
    "groupBy",
    "then",
    "catch",
    "replace",
    "replaceAll",
    "update",
];

/// How a function is known where it is written.
enum Role {
    /// Only React calls it, with properties.
    Component,
    /// The setter of a state, or a hook, gives it something.
    State,
    /// It gets what is in this, and in the other arguments.
    Items(Option<NodeId>),
    Unknown,
}

impl<'a> Reader<'_, 'a> {
    pub(super) fn symbol(&self, it: &IdentifierReference<'a>) -> Option<SymbolId> {
        let scoping = self.semantic.scoping();
        scoping.get_reference(it.reference_id.get()?).symbol_id()
    }

    pub(super) fn is_import(&self, symbol: SymbolId) -> bool {
        matches!(
            self.semantic.symbol_declaration(symbol).kind(),
            AstKind::ImportSpecifier(_)
                | AstKind::ImportDefaultSpecifier(_)
                | AstKind::ImportNamespaceSpecifier(_)
        )
    }

    /// Whether an event, an element or a window can be in a value. With `carried`, that includes
    /// values that only have one if other code of this file put it there: properties and states.
    pub(super) fn may_be_live(&self, it: &Expression<'a>, carried: bool) -> bool {
        self.live(it, carried, &mut BTreeSet::new())
    }

    fn live(&self, it: &Expression<'a>, carried: bool, seen: &mut BTreeSet<SymbolId>) -> bool {
        let mut again = |it: &Expression<'a>| self.live(it, carried, seen);
        match it.get_inner_expression() {
            Expression::StringLiteral(_)
            | Expression::NumericLiteral(_)
            | Expression::BooleanLiteral(_)
            | Expression::NullLiteral(_)
            | Expression::BigIntLiteral(_)
            | Expression::RegExpLiteral(_)
            | Expression::TemplateLiteral(_)
            | Expression::TaggedTemplateExpression(_)
            | Expression::BinaryExpression(_)
            | Expression::UnaryExpression(_)
            | Expression::UpdateExpression(_)
            | Expression::ArrowFunctionExpression(_)
            | Expression::FunctionExpression(_)
            | Expression::ClassExpression(_)
            | Expression::JSXElement(_)
            | Expression::JSXFragment(_)
            | Expression::ImportMeta(_)
            | Expression::ImportExpression(_) => false,
            Expression::Identifier(it) => self.live_name(it, carried, seen),
            Expression::StaticMemberExpression(it) => {
                it.property.name != "length" && again(&it.object)
            }
            Expression::ComputedMemberExpression(it) => again(&it.object),
            Expression::ChainExpression(it) => match &it.expression {
                ChainElement::CallExpression(it) => self.live_call(it, carried, seen),
                ChainElement::StaticMemberExpression(it) => again(&it.object),
                ChainElement::ComputedMemberExpression(it) => again(&it.object),
                _ => true,
            },
            Expression::CallExpression(it) => self.live_call(it, carried, seen),
            Expression::NewExpression(it) => {
                let mut given = it.arguments.iter();
                given.any(|a| a.as_expression().is_none_or(&mut again))
            }
            Expression::ObjectExpression(it) => it.properties.iter().any(|p| match p {
                ObjectPropertyKind::ObjectProperty(p) => again(&p.value),
                ObjectPropertyKind::SpreadProperty(p) => again(&p.argument),
                ObjectPropertyKind::MethodProperty(_) => false,
            }),
            Expression::ArrayExpression(it) => it.elements.iter().any(|e| match e {
                ArrayExpressionElement::SpreadElement(e) => again(&e.argument),
                ArrayExpressionElement::Elision(_) => false,
                e => e.as_expression().is_some_and(&mut again),
            }),
            Expression::ConditionalExpression(it) => again(&it.consequent) || again(&it.alternate),
            Expression::LogicalExpression(it) => again(&it.left) || again(&it.right),
            Expression::AssignmentExpression(it) => again(&it.right),
            Expression::SequenceExpression(it) => it.expressions.last().is_some_and(again),
            Expression::AwaitExpression(it) => again(&it.argument),
            _ => true,
        }
    }

    fn live_call(
        &self,
        it: &CallExpression<'a>,
        carried: bool,
        seen: &mut BTreeSet<SymbolId>,
    ) -> bool {
        let mut given = it.arguments.iter();
        let first = it.arguments.first().and_then(Argument::as_expression);
        let mut args = || {
            given.any(|a| {
                a.as_expression()
                    .is_none_or(|a| self.live(a, carried, seen))
            })
        };
        let name = match it.callee.get_inner_expression() {
            Expression::Identifier(callee) => {
                match self.symbol(callee) {
                    None if PLAIN.contains(&callee.name.as_str()) => return args(),
                    Some(symbol) if self.is_import(symbol) => {}
                    _ => return true,
                }
                callee.name.as_str()
            }
            Expression::StaticMemberExpression(callee) => {
                let hook = callee.property.name.starts_with("use");
                if args() || self.live(&callee.object, carried, seen) {
                    return true;
                }
                if !hook {
                    return false;
                }
                callee.property.name.as_str()
            }
            _ => return true,
        };
        match name {
            // A record that is kept, or a place for an element.
            "useRef" | "createRef" => match first.map(Expression::get_inner_expression) {
                None | Some(Expression::NullLiteral(_)) => true,
                Some(first) => carried || self.live(first, carried, seen),
            },
            "useState" | "useReducer" => {
                carried
                    || it.arguments.iter().any(|a| {
                        a.as_expression()
                            .is_none_or(|a| self.live(a, carried, seen))
                    })
            }
            _ => it.arguments.iter().any(|a| {
                a.as_expression()
                    .is_none_or(|a| self.live(a, carried, seen))
            }),
        }
    }

    fn live_name(
        &self,
        it: &IdentifierReference<'a>,
        carried: bool,
        seen: &mut BTreeSet<SymbolId>,
    ) -> bool {
        let Some(symbol) = self.symbol(it) else {
            return !PLAIN.contains(&it.name.as_str());
        };
        // What it is made of is being looked at already.
        if !seen.insert(symbol) {
            return false;
        }
        let nodes = self.semantic.nodes();
        let declared = self.semantic.symbol_declaration(symbol);
        let from = match declared.kind() {
            AstKind::ImportSpecifier(_)
            | AstKind::ImportDefaultSpecifier(_)
            | AstKind::ImportNamespaceSpecifier(_)
            | AstKind::Function(_)
            | AstKind::Class(_)
            | AstKind::TSEnumDeclaration(_) => false,
            AstKind::VariableDeclarator(it) => match &it.init {
                Some(init) => self.live(init, carried, seen),
                None => match nodes.parent_kind(nodes.parent_id(declared.id())) {
                    AstKind::ForOfStatement(it) => self.live(&it.right, carried, seen),
                    _ => false,
                },
            },
            AstKind::FormalParameter(_) | AstKind::FormalParameterRest(_) => {
                self.live_parameter(declared.id(), carried, seen)
            }
            AstKind::CatchParameter(_) => carried,
            _ => true,
        };
        from || self
            .put_into(symbol)
            .is_none_or(|all| all.into_iter().any(|it| self.live(it, carried, seen)))
    }

    /// What a name gets after its declaration, or something in it. Nothing if that cannot be told.
    pub(super) fn put_into(&self, symbol: SymbolId) -> Option<Vec<&'a Expression<'a>>> {
        let nodes = self.semantic.nodes();
        let mut all = Vec::new();
        for reference in self.semantic.symbol_references(symbol) {
            let mut inner = reference.node_id();
            loop {
                let at = nodes.kind(inner).span();
                let outer = nodes.parent_id(inner);
                match nodes.kind(outer) {
                    kind if is_wrapper(&kind) => {}
                    AstKind::StaticMemberExpression(_) => {}
                    AstKind::ComputedMemberExpression(it) if it.object.span() == at => {}
                    AstKind::AssignmentExpression(it) if it.left.span() == at => {
                        all.push(&it.right);
                        break;
                    }
                    AstKind::CallExpression(it) => {
                        let Expression::StaticMemberExpression(callee) = &it.callee else {
                            break;
                        };
                        let puts = matches!(
                            callee.property.name.as_str(),
                            "push" | "unshift" | "splice" | "set" | "add" | "fill"
                        ) && it.callee.span() == at;
                        let assigns = callee.property.name == "assign"
                            && it.arguments.first().is_some_and(|a| a.span() == at);
                        if puts || assigns {
                            for argument in &it.arguments {
                                if argument.span() != at {
                                    all.push(argument.as_expression()?);
                                }
                            }
                        }
                        break;
                    }
                    // `[a, b] = …` and `for (a of …)`
                    AstKind::ArrayAssignmentTarget(_)
                    | AstKind::AssignmentTargetPropertyIdentifier(_)
                    | AstKind::AssignmentTargetPropertyProperty(_)
                    | AstKind::AssignmentTargetWithDefault(_)
                    | AstKind::AssignmentTargetRest(_) => return None,
                    AstKind::ForOfStatement(it) if it.left.span() == at => return None,
                    _ => break,
                }
                inner = outer;
            }
        }
        Some(all)
    }

    pub(super) fn may_be_live_parameter(&self, id: NodeId, carried: bool) -> bool {
        self.live_parameter(id, carried, &mut BTreeSet::new())
    }

    fn live_parameter(&self, id: NodeId, carried: bool, seen: &mut BTreeSet<SymbolId>) -> bool {
        let nodes = self.semantic.nodes();
        let list = nodes.parent_id(id);
        let at = match nodes.kind(list) {
            AstKind::FormalParameters(all) => {
                let span = nodes.kind(id).span();
                all.items
                    .iter()
                    .position(|p| p.span == span)
                    .unwrap_or(usize::MAX)
            }
            _ => return true,
        };
        match self.role(nodes.parent_id(list)) {
            // The second one is a reference to an element.
            Role::Component => at > 0 || carried,
            Role::State => carried,
            Role::Items(Some(call)) => {
                let AstKind::CallExpression(call) = nodes.kind(call) else {
                    return true;
                };
                let Expression::StaticMemberExpression(callee) = &call.callee else {
                    return true;
                };
                self.live(&callee.object, carried, seen)
                    || call.arguments.iter().any(|a| {
                        a.as_expression()
                            .is_none_or(|a| self.live(a, carried, seen))
                    })
            }
            Role::Items(None) => false,
            Role::Unknown => true,
        }
    }

    fn role(&self, function: NodeId) -> Role {
        let nodes = self.semantic.nodes();
        if let AstKind::Function(it) = nodes.kind(function)
            && let Some(id) = &it.id
            && let Some(symbol) = id.symbol_id.get()
            && it.r#type == FunctionType::FunctionDeclaration
        {
            return self.role_of_name(symbol, id.name.as_str());
        }
        let mut inner = function;
        loop {
            let at = nodes.kind(inner).span();
            let outer = nodes.parent_id(inner);
            match nodes.kind(outer) {
                kind if is_wrapper(&kind) => {}
                AstKind::VariableDeclarator(it) => {
                    let BindingPattern::BindingIdentifier(id) = &it.id else {
                        return Role::Unknown;
                    };
                    return match id.symbol_id.get() {
                        Some(symbol) => self.role_of_name(symbol, id.name.as_str()),
                        None => Role::Unknown,
                    };
                }
                AstKind::ExportDefaultDeclaration(_) => return Role::Component,
                AstKind::CallExpression(it) => {
                    if it.callee.span() == at {
                        return Role::Unknown;
                    }
                    let name = match &it.callee {
                        Expression::Identifier(callee) => {
                            let name = callee.name.as_str();
                            let symbol = self.symbol(callee);
                            if matches!(name, "memo" | "forwardRef") {
                                name
                            } else if symbol.is_some_and(|s| self.is_import(s) || self.is_setter(s))
                            {
                                return Role::State;
                            } else {
                                return Role::Unknown;
                            }
                        }
                        Expression::StaticMemberExpression(callee) => callee.property.name.as_str(),
                        _ => return Role::Unknown,
                    };
                    match name {
                        "memo" | "forwardRef" => {}
                        name if EACH.contains(&name) => return Role::Items(Some(outer)),
                        name if name.starts_with("use") => return Role::State,
                        _ => return Role::Unknown,
                    }
                }
                AstKind::NewExpression(it) => {
                    return if self.slice(it.callee.span()) == "Promise" {
                        Role::Items(None)
                    } else {
                        Role::Unknown
                    };
                }
                // Such as `cell` of a column.
                AstKind::ObjectProperty(it) => {
                    let name = name_of(&it.key).unwrap_or_default();
                    return if name.is_empty() || name.starts_with("on") || name == "ref" {
                        Role::Unknown
                    } else {
                        Role::State
                    };
                }
                AstKind::JSXExpressionContainer(_) => {
                    return match nodes.parent_kind(outer) {
                        AstKind::JSXAttribute(it) => {
                            let name = self.slice(it.name.span());
                            if name.starts_with("on") || name == "ref" {
                                Role::Unknown
                            } else {
                                Role::State
                            }
                        }
                        _ => Role::State,
                    };
                }
                _ => return Role::Unknown,
            }
            inner = outer;
        }
    }

    /// A function with the name of a component is one if nothing else than an element uses it.
    fn role_of_name(&self, symbol: SymbolId, name: &str) -> Role {
        let nodes = self.semantic.nodes();
        let rendered = self.semantic.symbol_references(symbol).all(|r| {
            let at = nodes.kind(r.node_id()).span();
            match nodes.parent_kind(r.node_id()) {
                AstKind::JSXOpeningElement(_)
                | AstKind::JSXClosingElement(_)
                | AstKind::JSXMemberExpression(_)
                | AstKind::ExportSpecifier(_)
                | AstKind::ExportDefaultDeclaration(_)
                | AstKind::TSTypeQuery(_) => true,
                // `{ Row: CardRow }`
                AstKind::ObjectProperty(it) => name_of(&it.key)
                    .is_some_and(|name| name.starts_with(|c: char| c.is_ascii_uppercase())),
                // `Card.displayName = "Card"`
                AstKind::StaticMemberExpression(it) => {
                    !matches!(it.property.name.as_str(), "call" | "apply" | "bind")
                }
                AstKind::CallExpression(it) => {
                    let name = self.slice(it.callee.span());
                    let name = name.rsplit('.').next().unwrap_or_default();
                    it.callee.span() != at && matches!(name, "memo" | "forwardRef" | "lazy")
                }
                _ => false,
            }
        });
        if name.starts_with(|c: char| c.is_ascii_uppercase()) && rendered {
            Role::Component
        } else {
            Role::Unknown
        }
    }

    /// `const [, set] = useState()`
    fn is_setter(&self, symbol: SymbolId) -> bool {
        let AstKind::VariableDeclarator(it) = self.semantic.symbol_declaration(symbol).kind()
        else {
            return false;
        };
        matches!(&it.id, BindingPattern::ArrayPattern(_))
            && matches!(&it.init, Some(Expression::CallExpression(call))
                if self.slice(call.callee.span()).contains("use"))
    }

    /// The name that a declaration gives to a value.
    pub(super) fn name_given(&self, id: NodeId) -> Option<SymbolId> {
        let nodes = self.semantic.nodes();
        let mut outer = nodes.parent_id(id);
        while is_wrapper(&nodes.kind(outer)) {
            outer = nodes.parent_id(outer);
        }
        let AstKind::VariableDeclarator(it) = nodes.kind(outer) else {
            return None;
        };
        let BindingPattern::BindingIdentifier(name) = &it.id else {
            return None;
        };
        name.symbol_id.get()
    }

    pub(super) fn use_of(&self, id: NodeId, depth: usize) -> Use {
        if depth > DEPTH || !self.step() {
            return Use::Passed;
        }
        let nodes = self.semantic.nodes();
        let mut inner = id;
        loop {
            let at = nodes.kind(inner).span();
            let outer = nodes.parent_id(inner);
            match nodes.kind(outer) {
                kind if is_wrapper(&kind) => {}
                AstKind::AwaitExpression(_) => {}
                AstKind::LogicalExpression(it) => {
                    if it.operator == LogicalOperator::And && it.left.span() == at {
                        return Use::Read;
                    }
                }
                AstKind::ConditionalExpression(it) => {
                    if it.test.span() == at {
                        return Use::Read;
                    }
                }
                AstKind::SequenceExpression(it) => {
                    if it.expressions.last().is_none_or(|last| last.span() != at) {
                        return Use::Read;
                    }
                }
                AstKind::CallExpression(it) => {
                    let text = matches!(&it.callee, Expression::Identifier(callee)
                        if self.symbol(callee).is_none()
                            && matches!(callee.name.as_str(), "String" | "Number" | "Boolean" | "parseInt" | "parseFloat"));
                    return match it.callee.span() == at {
                        true => Use::Called,
                        false if text => Use::Read,
                        false => Use::Passed,
                    };
                }
                AstKind::NewExpression(it) => {
                    return if it.callee.span() == at {
                        Use::Called
                    } else {
                        Use::Passed
                    };
                }
                AstKind::TaggedTemplateExpression(it) if it.tag.span() == at => {
                    return Use::Called;
                }
                AstKind::StaticMemberExpression(_) => return Use::Opened,
                AstKind::ComputedMemberExpression(it) => {
                    return if it.object.span() == at {
                        Use::Opened
                    } else {
                        Use::Read
                    };
                }
                AstKind::AssignmentExpression(it) => {
                    return if it.left.span() == at {
                        Use::Written
                    } else {
                        Use::Passed
                    };
                }
                AstKind::VariableDeclarator(it) => {
                    let BindingPattern::BindingIdentifier(name) = &it.id else {
                        // The names in the pattern are looked at by themselves.
                        return Use::Opened;
                    };
                    let Some(symbol) = name.symbol_id.get() else {
                        return Use::Passed;
                    };
                    let mut uses = self
                        .semantic
                        .symbol_references(symbol)
                        .map(|r| self.use_of(r.node_id(), depth + 1));
                    return if uses.any(|u| matches!(u, Use::Called | Use::Passed)) {
                        Use::Passed
                    } else {
                        Use::Read
                    };
                }
                AstKind::ExpressionStatement(_)
                | AstKind::BinaryExpression(_)
                | AstKind::UnaryExpression(_)
                | AstKind::UpdateExpression(_)
                | AstKind::TemplateLiteral(_)
                | AstKind::JSXExpressionContainer(_)
                | AstKind::IfStatement(_)
                | AstKind::WhileStatement(_)
                | AstKind::DoWhileStatement(_)
                | AstKind::ForStatement(_)
                | AstKind::SwitchStatement(_)
                | AstKind::SwitchCase(_) => return Use::Read,
                _ => return Use::Passed,
            }
            inner = outer;
        }
    }

    /// A key that can only be a number.
    pub(super) fn is_index(&self, it: &Expression<'a>, depth: usize) -> bool {
        if depth > DEPTH {
            return false;
        }
        match it.get_inner_expression() {
            Expression::NumericLiteral(_) | Expression::UpdateExpression(_) => true,
            Expression::UnaryExpression(it) => matches!(
                it.operator,
                UnaryOperator::UnaryNegation | UnaryOperator::UnaryPlus | UnaryOperator::BitwiseNot
            ),
            Expression::BinaryExpression(it) => {
                use BinaryOperator as Op;
                match it.operator {
                    Op::Addition => {
                        self.is_index(&it.left, depth + 1) && self.is_index(&it.right, depth + 1)
                    }
                    op => op.is_arithmetic() || op.is_bitwise(),
                }
            }
            Expression::ConditionalExpression(it) => {
                self.is_index(&it.consequent, depth + 1) && self.is_index(&it.alternate, depth + 1)
            }
            Expression::StaticMemberExpression(member) => {
                member.property.name == "length"
                    || self.is_measure(it, depth)
                    || matches!(self.typed(it, depth), Some(Typed::Number))
            }
            Expression::ChainExpression(_) => self.is_measure(it, depth),
            Expression::CallExpression(it) => match &it.callee {
                Expression::Identifier(callee) => {
                    self.symbol(callee).is_none()
                        && matches!(callee.name.as_str(), "Number" | "parseInt" | "parseFloat")
                }
                Expression::StaticMemberExpression(callee) => {
                    matches!(&callee.object, Expression::Identifier(object)
                        if object.name == "Math" && self.symbol(object).is_none())
                }
                _ => false,
            },
            Expression::Identifier(name) => {
                let Some(symbol) = self.symbol(name) else {
                    return false;
                };
                if self.is_number_state(symbol, depth)
                    || self.is_measure(it, depth)
                    || matches!(self.typed(it, depth), Some(Typed::Number))
                {
                    return true;
                }
                let declared = self.semantic.symbol_declaration(symbol);
                match declared.kind() {
                    AstKind::VariableDeclarator(it) => {
                        matches!(it.id, BindingPattern::BindingIdentifier(_))
                            && it
                                .init
                                .as_ref()
                                .is_some_and(|i| self.is_index(i, depth + 1))
                            && self.put_into(symbol).is_some_and(|all| {
                                all.into_iter().all(|it| self.is_index(it, depth + 1))
                            })
                    }
                    // `items.map((item, index) => …)`
                    AstKind::FormalParameter(it) => {
                        let nodes = self.semantic.nodes();
                        let list = nodes.parent_id(declared.id());
                        let AstKind::FormalParameters(all) = nodes.kind(list) else {
                            return false;
                        };
                        let second = all.items.get(1).is_some_and(|p| p.span == it.span);
                        let Role::Items(Some(call)) = self.role(nodes.parent_id(list)) else {
                            return false;
                        };
                        let AstKind::CallExpression(call) = nodes.kind(call) else {
                            return false;
                        };
                        let sorted = matches!(&call.callee, Expression::StaticMemberExpression(c)
                            if matches!(c.property.name.as_str(), "map" | "forEach" | "filter" | "find" | "findIndex" | "some" | "every" | "flatMap"));
                        second && sorted
                    }
                    _ => false,
                }
            }
            _ => false,
        }
    }

    /// A record that this file writes out, or a module. Calling something in it by a name that is
    /// worked out calls what is written there.
    pub(super) fn is_table(&self, it: &Expression<'a>, depth: usize) -> bool {
        if depth > DEPTH {
            return false;
        }
        match it.get_inner_expression() {
            Expression::ObjectExpression(_) => true,
            Expression::StaticMemberExpression(it) => self.is_table(&it.object, depth + 1),
            Expression::Identifier(it) if it.name == "Math" && self.symbol(it).is_none() => true,
            Expression::Identifier(it) => self.symbol(it).is_some_and(|symbol| {
                self.is_import(symbol)
                    || self
                        .constant(it)
                        .is_some_and(|value| self.is_table(value, depth + 1))
            }),
            _ => false,
        }
    }

    /// A function, as far as the file tells. Anything else can be a text, which a timer runs.
    pub(super) fn is_callable(&self, it: &Expression<'a>, depth: usize) -> bool {
        if depth > DEPTH {
            return false;
        }
        match it.get_inner_expression() {
            Expression::ArrowFunctionExpression(_)
            | Expression::FunctionExpression(_)
            | Expression::NullLiteral(_) => true,
            Expression::ConditionalExpression(it) => {
                self.is_callable(&it.consequent, depth + 1)
                    && self.is_callable(&it.alternate, depth + 1)
            }
            Expression::CallExpression(it) => match &it.callee {
                Expression::StaticMemberExpression(callee) => {
                    let name = callee.property.name.as_str();
                    matches!(name, "useCallback" | "useEffectEvent")
                        || name == "bind" && self.is_callable(&callee.object, depth + 1)
                }
                Expression::Identifier(callee) => {
                    matches!(callee.name.as_str(), "useCallback" | "useEffectEvent")
                        && self.symbol(callee).is_some_and(|s| self.is_import(s))
                }
                _ => false,
            },
            // `document.title` is a text that others can set.
            Expression::StaticMemberExpression(member) => {
                const METHODS: [&str; 8] = [
                    "reload", "back", "forward", "log", "print", "close", "focus", "blur",
                ];
                matches!(&member.object, Expression::Identifier(object)
                if match self.symbol(object) {
                    Some(symbol) => self.is_import(symbol),
                    None => METHODS.contains(&member.property.name.as_str()),
                }) || matches!(self.typed(it, depth), Some(Typed::Function))
            }
            Expression::Identifier(name) => {
                // Such as `name`, which is a text that another page can set.
                let Some(symbol) = self.symbol(name) else {
                    return false;
                };
                let nodes = self.semantic.nodes();
                let declared = self.semantic.symbol_declaration(symbol);
                match declared.kind() {
                    AstKind::Function(_) => true,
                    AstKind::VariableDeclarator(_) => {
                        self.constant(name)
                            .is_some_and(|value| self.is_callable(value, depth + 1))
                            || self.is_setter(symbol)
                    }
                    // `new Promise((resolve) => setTimeout(resolve, 100))`
                    AstKind::FormalParameter(_) => {
                        let list = nodes.parent_id(declared.id());
                        matches!(self.role(nodes.parent_id(list)), Role::Items(None))
                            || matches!(self.typed(it, depth), Some(Typed::Function))
                    }
                    _ => self.is_import(symbol),
                }
            }
            _ => false,
        }
    }

    /// Whether a file that is made here goes nowhere but to a download or a picture. `made` is what
    /// it is made of.
    pub(super) fn is_only_shown(&self, id: NodeId, made: Option<&Expression<'a>>) -> bool {
        let blob = |it: &Expression<'a>| {
            matches!(it.get_inner_expression(), Expression::NewExpression(it)
                if matches!(&it.callee, Expression::Identifier(of)
                    if of.name == "Blob" && self.symbol(of).is_none()))
        };
        let is_blob = made.is_some_and(|it| match it.get_inner_expression() {
            Expression::Identifier(name) => self.constant(name).is_some_and(blob),
            _ => blob(it),
        });
        is_blob && self.is_shown(id, 0)
    }

    fn is_shown(&self, id: NodeId, depth: usize) -> bool {
        if depth > DEPTH || !self.step() {
            return false;
        }
        let nodes = self.semantic.nodes();
        let all_shown = |symbol: SymbolId| {
            self.semantic
                .symbol_references(symbol)
                .all(|r| self.is_shown(r.node_id(), depth + 1))
        };
        let mut inner = id;
        loop {
            let at = nodes.kind(inner).span();
            let outer = nodes.parent_id(inner);
            match nodes.kind(outer) {
                kind if is_wrapper(&kind) => {}
                AstKind::LogicalExpression(it) => {
                    if it.operator == LogicalOperator::And && it.left.span() == at {
                        return true;
                    }
                }
                AstKind::ConditionalExpression(it) => {
                    if it.test.span() == at {
                        return true;
                    }
                }
                AstKind::IfStatement(it) => return it.test.span() == at,
                AstKind::VariableDeclarator(_) => {
                    return self.name_given(id).is_some_and(|symbol| {
                        !self.semantic.scoping().symbol_is_mutated(symbol) && all_shown(symbol)
                    });
                }
                AstKind::CallExpression(it) => {
                    if self.slice(it.callee.span()) == "URL.revokeObjectURL" {
                        return true;
                    }
                    // `setUrl(URL.createObjectURL(blob))`
                    let Expression::Identifier(setter) = &it.callee else {
                        return false;
                    };
                    return self
                        .symbol(setter)
                        .and_then(|setter| self.state_of(setter))
                        .is_some_and(all_shown);
                }
                AstKind::AssignmentExpression(it) if it.right.span() == at => {
                    let AssignmentTarget::StaticMemberExpression(target) = &it.left else {
                        return false;
                    };
                    let Expression::Identifier(element) = &target.object else {
                        return false;
                    };
                    let tag = self.tag_of(element);
                    return match (tag.as_deref(), target.property.name.as_str()) {
                        (Some("img" | "video" | "audio"), "src") => true,
                        (Some("a"), "href") => self.symbol(element).is_some_and(|symbol| {
                            self.semantic.symbol_references(symbol).any(|r| {
                                let member = nodes.parent_id(r.node_id());
                                matches!(nodes.kind(member), AstKind::StaticMemberExpression(it)
                                    if it.property.name == "download")
                                    && matches!(nodes.parent_kind(member), AstKind::AssignmentExpression(it)
                                        if it.left.span() == nodes.kind(member).span())
                            })
                        }),
                        _ => false,
                    };
                }
                AstKind::JSXExpressionContainer(_) => {
                    let AstKind::JSXAttribute(it) = nodes.parent_kind(outer) else {
                        return false;
                    };
                    let element = nodes.parent_id(nodes.parent_id(outer));
                    let AstKind::JSXOpeningElement(element) = nodes.kind(element) else {
                        return false;
                    };
                    let name = self.slice(it.name.span());
                    return match (self.slice(element.name.span()), name) {
                        ("img" | "video" | "audio", "src") => true,
                        ("a", "href") => element.attributes.iter().any(|item| {
                            matches!(item, JSXAttributeItem::Attribute(it)
                                if self.slice(it.name.span()) == "download")
                        }),
                        _ => false,
                    };
                }
                _ => return false,
            }
            inner = outer;
        }
    }

    /// What `document.createElement` or `new Image` made for a name.
    fn tag_of(&self, it: &IdentifierReference<'a>) -> Option<String> {
        match self.constant(it)?.get_inner_expression() {
            Expression::NewExpression(it) if self.slice(it.callee.span()) == "Image" => {
                Some("img".into())
            }
            Expression::CallExpression(it)
                if self.slice(it.callee.span()) == "document.createElement" =>
            {
                let tag = self.fold(it.arguments.first()?.as_expression()?, 0);
                tag.complete.then_some(tag.text)
            }
            _ => None,
        }
    }

    /// The state that a setter changes.
    fn state_of(&self, setter: SymbolId) -> Option<SymbolId> {
        let AstKind::VariableDeclarator(it) = self.semantic.symbol_declaration(setter).kind()
        else {
            return None;
        };
        let BindingPattern::ArrayPattern(pattern) = &it.id else {
            return None;
        };
        let bound = |at: usize| match pattern.elements.get(at) {
            Some(ArrayPatternElement::BindingIdentifier(it)) => it.symbol_id.get(),
            _ => None,
        };
        let known = matches!(&it.init, Some(Expression::CallExpression(call))
            if matches!(self.slice(call.callee.span()), "useState" | "React.useState"));
        (known && bound(1) == Some(setter)).then(|| bound(0))?
    }
}
