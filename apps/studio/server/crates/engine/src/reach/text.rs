//! What a text can be, and what the types of a file say about a value.
//!
//! CSS that loads something can be put together from any pieces, so it is read as a whole: every
//! text that an expression can make, with a mark for each part that the file does not tell.

use std::cell::RefCell;

use super::*;

/// Stands for a part that nobody can tell.
pub(super) const HOLE: char = '\u{F0000}';
/// Stands for a number.
pub(super) const NUMBER: char = '\u{F0001}';
/// Stands for the address of a file that is imported, and told with the imports.
pub(super) const FILE: &str = "./file";
/// More texts than this are not told apart, and longer ones are not read.
const TEXTS: usize = 64;
const LENGTH: usize = 20_000;

/// Properties that browsers measure. Only what comes from a browser has them as numbers.
const MEASURES: [&str; 33] = [
    "clientX",
    "clientY",
    "pageX",
    "pageY",
    "screenX",
    "screenY",
    "offsetX",
    "offsetY",
    "movementX",
    "movementY",
    "deltaX",
    "deltaY",
    "x",
    "y",
    "width",
    "height",
    "top",
    "left",
    "right",
    "bottom",
    "scrollTop",
    "scrollLeft",
    "scrollWidth",
    "scrollHeight",
    "offsetTop",
    "offsetLeft",
    "offsetWidth",
    "offsetHeight",
    "clientWidth",
    "clientHeight",
    "innerWidth",
    "innerHeight",
    "devicePixelRatio",
];

/// What a type lets a value be, as far as it matters here.
pub(super) enum Typed {
    Function,
    Number,
    Texts(Vec<String>),
}
enum Member<'a> {
    Type(&'a TSType<'a>),
    Method,
}
/// Where a function gets a value.
enum Slot {
    Argument(usize),
    Property(String),
    /// All properties of a component.
    Everything,
}

/// What a value has to be for a type to hold.
#[derive(Clone, Copy)]
struct Test<'t, 'a> {
    keeps: &'t dyn Fn(&Expression<'a>) -> bool,
    /// The text of an attribute without braces will do.
    literal: bool,
    /// Takes down what is given, for a value that no type tells anything about.
    heard: Option<&'t Heard>,
}
/// What the elements of a component in this file give to a property.
#[derive(Default)]
struct Heard {
    elements: Cell<usize>,
    texts: RefCell<Vec<String>>,
}

fn hole() -> Vec<String> {
    vec![HOLE.to_string()]
}
pub(super) fn has_hole(texts: &[String]) -> bool {
    texts.iter().any(|text| text.contains(HOLE))
}
/// Every text of the one followed by every text of the other.
pub(super) fn joined(before: Vec<String>, after: &[String]) -> Vec<String> {
    let longest = |all: &[String]| all.iter().map(String::len).max().unwrap_or(0);
    if before.len() * after.len() > TEXTS || longest(&before) + longest(after) > LENGTH {
        // What is known of the start can still name something.
        let mut start = before.into_iter().next().unwrap_or_default();
        start.push(HOLE);
        return vec![start];
    }
    let mut all: Vec<String> = Vec::new();
    for start in &before {
        for end in after {
            let text = format!("{start}{end}");
            if !all.contains(&text) {
                all.push(text);
            }
        }
    }
    all
}
fn either(mut one: Vec<String>, other: Vec<String>) -> Vec<String> {
    for text in other {
        if !one.contains(&text) {
            one.push(text);
        }
    }
    if one.len() > TEXTS { hole() } else { one }
}

impl<'a> Reader<'_, 'a> {
    /// Every text that an expression can make.
    pub(super) fn texts(&self, it: &Expression<'a>, depth: usize) -> Vec<String> {
        if depth > DEPTH {
            return hole();
        }
        let next = |it: &Expression<'a>| self.texts(it, depth + 1);
        match it.get_inner_expression() {
            Expression::StringLiteral(it) => vec![it.value.display().to_string()],
            Expression::NumericLiteral(it) => vec![it.value.to_string()],
            Expression::NullLiteral(_) | Expression::BooleanLiteral(_) => vec![String::new()],
            _ if self.is_index(it, depth) => vec![NUMBER.to_string()],
            Expression::TemplateLiteral(it) => self.texts_of_template(it, depth),
            Expression::BinaryExpression(it) if it.operator == BinaryOperator::Addition => {
                self.texts_of_sum(it, depth)
            }
            Expression::ConditionalExpression(it) => {
                either(next(&it.consequent), next(&it.alternate))
            }
            Expression::LogicalExpression(it) if it.operator == LogicalOperator::And => {
                either(vec![String::new()], next(&it.right))
            }
            Expression::LogicalExpression(it) => either(next(&it.left), next(&it.right)),
            Expression::Identifier(it) if it.name == "undefined" => vec![String::new()],
            Expression::Identifier(name) => {
                if !self.step() {
                    return hole();
                }
                if let Some(value) = self.constant(name) {
                    return next(value);
                }
                if self.is_asset(name) {
                    return vec![FILE.into()];
                }
                let Some(symbol) = self.symbol(name) else {
                    return hole();
                };
                if let Some(values) = self.states(symbol) {
                    return values
                        .into_iter()
                        .fold(Vec::new(), |all, value| either(all, next(value)));
                }
                self.texts_of_prop(it, depth)
            }
            Expression::StaticMemberExpression(member) => {
                if member.property.name == "href" && self.is_file(&member.object, depth) {
                    return vec![FILE.into()];
                }
                let name = member.property.name.as_str();
                if let Some(all) = self.table(&member.object, depth) {
                    let one = all.iter().find(|(key, _)| key == name);
                    return one.map_or_else(|| vec![String::new()], |(_, value)| next(value));
                }
                if self.is_class_names(&member.object) {
                    return vec!["class".into()];
                }
                self.texts_of_prop(it, depth)
            }
            Expression::ComputedMemberExpression(it) => {
                if self.is_class_names(&it.object) {
                    return vec!["class".into()];
                }
                match self.table(&it.object, depth) {
                    // One of them, whichever it is.
                    Some(all) => all
                        .into_iter()
                        .fold(Vec::new(), |texts, (_, value)| either(texts, next(value))),
                    None => hole(),
                }
            }
            Expression::NewExpression(_) if self.is_file(it, depth) => vec![FILE.into()],
            Expression::CallExpression(it) => self.texts_of_call(it, depth),
            _ => hole(),
        }
    }

    /// A property or a parameter: what its type allows, or else what this file gives to it.
    fn texts_of_prop(&self, it: &Expression<'a>, depth: usize) -> Vec<String> {
        match self.typed(it, depth) {
            Some(Typed::Texts(texts)) => texts,
            Some(_) => hole(),
            None => self.given_to_prop(it, depth).unwrap_or_else(hole),
        }
    }

    /// Every text that a property of a component gets, if this file has elements of it and all of
    /// them write the text out. A component without any is there for other files, which can give
    /// it what they want.
    fn given_to_prop(&self, it: &Expression<'a>, depth: usize) -> Option<Vec<String>> {
        if depth > DEPTH || !self.step() {
            return None;
        }
        let (name, key) = match it.get_inner_expression() {
            Expression::Identifier(it) => (it, None),
            Expression::StaticMemberExpression(member) => {
                match member.object.get_inner_expression() {
                    Expression::Identifier(it) => (it, Some(member.property.name.to_string())),
                    _ => return None,
                }
            }
            _ => return None,
        };
        let symbol = self.symbol(name)?;
        let declared = self.semantic.symbol_declaration(symbol);
        let AstKind::FormalParameter(parameter) = declared.kind() else {
            return None;
        };
        if parameter.initializer.is_some()
            || self.semantic.scoping().symbol_is_mutated(symbol)
            || !self.put_into(symbol)?.is_empty()
        {
            return None;
        }
        let nodes = self.semantic.nodes();
        let list = nodes.parent_id(declared.id());
        let AstKind::FormalParameters(all) = nodes.kind(list) else {
            return None;
        };
        if all.items.first()?.span != parameter.span {
            return None;
        }
        let (key, default) = match (&parameter.pattern, key) {
            (BindingPattern::BindingIdentifier(_), Some(key)) => (key, None),
            (BindingPattern::ObjectPattern(pattern), None) => bound_to(pattern, symbol)?,
            _ => return None,
        };
        let heard = Heard::default();
        // Nobody has to give it.
        heard.texts.borrow_mut().push(String::new());
        let keeps = |it: &Expression<'a>| {
            let texts = self.texts(it, depth + 1);
            let known = !has_hole(&texts);
            heard.texts.borrow_mut().extend(texts);
            known
        };
        let test = Test {
            keeps: &keeps,
            literal: true,
            heard: Some(&heard),
        };
        let known = default.is_none_or(keeps)
            && self.is_passed(nodes.parent_id(list), &Slot::Property(key), test)
            && heard.elements.get() > 0;
        known.then(|| either(Vec::new(), heard.texts.take()))
    }

    pub(super) fn texts_of_template(&self, it: &TemplateLiteral<'a>, depth: usize) -> Vec<String> {
        let mut all = vec![String::new()];
        for (at, quasi) in it.quasis.iter().enumerate() {
            all = joined(all, &[cooked(quasi)]);
            if let Some(value) = it.expressions.get(at) {
                all = joined(all, &self.texts(value, depth + 1));
            }
        }
        all
    }

    pub(super) fn texts_of_sum(&self, it: &BinaryExpression<'a>, depth: usize) -> Vec<String> {
        // Long sums lean to the left, and are not deep.
        let mut parts = vec![&it.right];
        let mut left = &it.left;
        while let Expression::BinaryExpression(inner) = left.get_inner_expression()
            && inner.operator == BinaryOperator::Addition
        {
            parts.push(&inner.right);
            left = &inner.left;
        }
        parts.push(left);
        let mut all = vec![String::new()];
        for part in parts.into_iter().rev() {
            all = joined(all, &self.texts(part, depth + 1));
        }
        all
    }

    pub(super) fn texts_of_call(&self, it: &CallExpression<'a>, depth: usize) -> Vec<String> {
        let first = it.arguments.first().and_then(Argument::as_expression);
        let next = |it: &Expression<'a>| self.texts(it, depth + 1);
        let callee = match &it.callee {
            Expression::Identifier(callee) => {
                let own = self.symbol(callee);
                return match (callee.name.as_str(), own, first) {
                    ("String", None, Some(first)) => next(first),
                    // Has no slash, colon or space left.
                    ("encodeURIComponent", None, _) => vec!["%".into()],
                    ("useId", Some(symbol), _) if self.is_import(symbol) => vec!["id".into()],
                    _ => hole(),
                };
            }
            Expression::StaticMemberExpression(callee) => callee,
            _ => return hole(),
        };
        match (callee.property.name.as_str(), &callee.object) {
            ("createObjectURL", Expression::Identifier(it))
                if it.name == "URL" && self.symbol(it).is_none() =>
            {
                vec!["blob:".into()]
            }
            ("join", Expression::ArrayExpression(array)) => {
                let between = first.map_or_else(|| vec![",".into()], next);
                let mut all = vec![String::new()];
                for (at, item) in array.elements.iter().enumerate() {
                    if at > 0 {
                        all = joined(all, &between);
                    }
                    all = joined(all, &item.as_expression().map_or_else(hole, next));
                }
                all
            }
            ("concat", object) => {
                let mut all = next(object);
                for item in &it.arguments {
                    all = joined(all, &item.as_expression().map_or_else(hole, next));
                }
                all
            }
            ("toString" | "trim", object) if it.arguments.is_empty() => {
                if self.is_file(object, depth) {
                    return vec![FILE.into()];
                }
                next(object)
            }
            ("toFixed", object) if self.is_index(object, depth + 1) => vec![NUMBER.to_string()],
            _ => hole(),
        }
    }

    /// `new URL("./photo.png", import.meta.url)`
    fn is_file(&self, it: &Expression<'a>, depth: usize) -> bool {
        match it.get_inner_expression() {
            Expression::NewExpression(made) => {
                let argument = |at: usize| made.arguments.get(at).and_then(Argument::as_expression);
                let (Some(path), Some(base)) = (argument(0), argument(1)) else {
                    return false;
                };
                let url = matches!(&made.callee, Expression::Identifier(it)
                    if it.name == "URL" && self.symbol(it).is_none());
                let path = self.fold(path, depth);
                url && path.complete
                    && path.text.starts_with('.')
                    && self.slice(base.span()) == "import.meta.url"
            }
            Expression::Identifier(it) => {
                depth < DEPTH
                    && self
                        .constant(it)
                        .is_some_and(|value| self.is_file(value, depth + 1))
            }
            _ => false,
        }
    }

    /// `import styles from "./card.module.css"`, whose names have nothing in them.
    fn is_class_names(&self, it: &Expression<'a>) -> bool {
        let Expression::Identifier(it) = it.get_inner_expression() else {
            return false;
        };
        let nodes = self.semantic.nodes();
        self.symbol(it).is_some_and(|symbol| {
            let declared = self.semantic.symbol_declaration(symbol).id();
            matches!(nodes.parent_kind(declared), AstKind::ImportDeclaration(it)
                if it.source.value.as_str().is_some_and(|s| s.contains(".module.")))
        })
    }

    /// The names and values of an object that the file writes out and never changes.
    fn table(
        &self,
        it: &Expression<'a>,
        depth: usize,
    ) -> Option<Vec<(String, &'a Expression<'a>)>> {
        if depth > DEPTH {
            return None;
        }
        let object = match it.get_inner_expression() {
            Expression::Identifier(name) => {
                let value = self.constant(name)?.get_inner_expression();
                if !self.writes(self.symbol(name)?).is_empty() {
                    return None;
                }
                value
            }
            Expression::StaticMemberExpression(it) => {
                let outer = self.table(&it.object, depth + 1)?;
                let (_, value) = outer
                    .into_iter()
                    .find(|(name, _)| name == it.property.name.as_str())?;
                value.get_inner_expression()
            }
            _ => return None,
        };
        match object {
            Expression::ObjectExpression(object) => object
                .properties
                .iter()
                .map(|p| match p {
                    ObjectPropertyKind::ObjectProperty(p) => Some((self.key(&p.key)?, &p.value)),
                    _ => None,
                })
                .collect(),
            Expression::ArrayExpression(array) => array
                .elements
                .iter()
                .enumerate()
                .map(|(at, item)| Some((at.to_string(), item.as_expression()?)))
                .collect(),
            _ => None,
        }
    }

    /// Every value that a state gets: the first one, and those that its setter is called with.
    fn states(&self, symbol: SymbolId) -> Option<Vec<&'a Expression<'a>>> {
        let AstKind::VariableDeclarator(it) = self.semantic.symbol_declaration(symbol).kind()
        else {
            return None;
        };
        let (BindingPattern::ArrayPattern(pattern), Some(Expression::CallExpression(call))) =
            (&it.id, &it.init)
        else {
            return None;
        };
        let name = self.slice(call.callee.span());
        if !matches!(name, "useState" | "React.useState") {
            return None;
        }
        let bound = |at: usize| match pattern.elements.get(at) {
            Some(ArrayPatternElement::BindingIdentifier(it)) => it.symbol_id.get(),
            _ => None,
        };
        if bound(0) != Some(symbol) || self.semantic.scoping().symbol_is_mutated(symbol) {
            return None;
        }
        // `() => value` gives the value.
        let value = |it: &'a Argument<'a>| match it.as_expression()?.get_inner_expression() {
            Expression::ArrowFunctionExpression(it) => it.body.as_expression(),
            Expression::FunctionExpression(_) => None,
            it => Some(it),
        };
        let mut all = Vec::new();
        if let Some(first) = call.arguments.first() {
            all.push(value(first)?);
        }
        if let Some(setter) = bound(1) {
            for reference in self.semantic.symbol_references(setter) {
                let parent = self.semantic.nodes().parent_kind(reference.node_id());
                let AstKind::CallExpression(call) = parent else {
                    return None;
                };
                if !matches!(&call.callee, Expression::Identifier(it) if self.symbol(it) == Some(setter))
                {
                    return None;
                }
                if let Some(first) = call.arguments.first() {
                    all.push(value(first)?);
                }
            }
        }
        Some(all)
    }

    /// Whether a state only ever has numbers.
    pub(super) fn is_number_state(&self, symbol: SymbolId, depth: usize) -> bool {
        self.states(symbol).is_some_and(|all| {
            !all.is_empty() && all.into_iter().all(|it| self.is_index(it, depth + 1))
        })
    }

    /// Something that a browser measured: `event.clientX`, `node.getBoundingClientRect().width`.
    pub(super) fn is_measure(&self, it: &Expression<'a>, depth: usize) -> bool {
        match it.get_inner_expression() {
            Expression::StaticMemberExpression(it) => {
                MEASURES.contains(&it.property.name.as_str()) && self.is_real(&it.object, depth + 1)
            }
            Expression::ChainExpression(it) => {
                matches!(&it.expression, ChainElement::StaticMemberExpression(it)
                    if MEASURES.contains(&it.property.name.as_str())
                        && self.is_real(&it.object, depth + 1))
            }
            // `const { width } = node.getBoundingClientRect()`
            Expression::Identifier(it) => self.symbol(it).is_some_and(|symbol| {
                let AstKind::VariableDeclarator(it) =
                    self.semantic.symbol_declaration(symbol).kind()
                else {
                    return false;
                };
                let (BindingPattern::ObjectPattern(pattern), Some(init)) = (&it.id, &it.init)
                else {
                    return false;
                };
                let measured = pattern.properties.iter().any(|p| {
                    matches!(&p.value, BindingPattern::BindingIdentifier(id)
                        if id.symbol_id.get() == Some(symbol))
                        && name_of(&p.key).is_some_and(|key| MEASURES.contains(&key.as_str()))
                });
                measured
                    && !self.semantic.scoping().symbol_is_mutated(symbol)
                    && self.is_real(init, depth + 1)
            }),
            _ => false,
        }
    }

    /// An event or an element of the browser, and not something that this file made to look like one.
    fn is_real(&self, it: &Expression<'a>, depth: usize) -> bool {
        if depth > DEPTH || !self.step() {
            return false;
        }
        match it.get_inner_expression() {
            Expression::Identifier(name) => {
                let Some(symbol) = self.symbol(name) else {
                    return matches!(name.name.as_str(), "window" | "document");
                };
                if self.semantic.scoping().symbol_is_mutated(symbol) {
                    return false;
                }
                let declared = self.semantic.symbol_declaration(symbol);
                match declared.kind() {
                    AstKind::VariableDeclarator(_) => {
                        self.constant(name)
                            .is_some_and(|value| self.is_real(value, depth + 1))
                            && self.put_into(symbol).is_some_and(|all| {
                                all.into_iter().all(|it| {
                                    self.is_index(it, depth + 1) || self.is_real(it, depth + 1)
                                })
                            })
                    }
                    // `onClick={(event) => …}`
                    AstKind::FormalParameter(it) => {
                        let nodes = self.semantic.nodes();
                        let typed = it.type_annotation.as_ref().is_some_and(|it| {
                            let name = self.slice(it.type_annotation.span());
                            let name = name.split('<').next().unwrap_or_default();
                            name.ends_with("Event") || name.starts_with("HTML")
                        });
                        let function = nodes.parent_id(nodes.parent_id(declared.id()));
                        let handler = self.is_handled(function);
                        // Another function of the file can be called with anything.
                        handler
                            || typed
                                && self.is_passed(
                                    function,
                                    &Slot::Argument(0),
                                    Test {
                                        keeps: &|it| self.is_real(it, depth + 1),
                                        literal: false,
                                        heard: None,
                                    },
                                )
                    }
                    _ => false,
                }
            }
            Expression::StaticMemberExpression(it) => {
                matches!(
                    it.property.name.as_str(),
                    "current"
                        | "target"
                        | "currentTarget"
                        | "nativeEvent"
                        | "documentElement"
                        | "body"
                        | "parentElement"
                        | "firstElementChild"
                        | "lastElementChild"
                ) && self.is_real(&it.object, depth + 1)
            }
            Expression::ChainExpression(it) => match &it.expression {
                ChainElement::StaticMemberExpression(it) => {
                    it.property.name == "current" && self.is_real(&it.object, depth + 1)
                }
                ChainElement::CallExpression(it) => self.is_real_call(it, depth),
                _ => false,
            },
            Expression::CallExpression(it) => self.is_real_call(it, depth),
            _ => false,
        }
    }

    /// Whether a function stands in `onClick={…}` of something that calls it with a real event. A
    /// component of this file could call it with anything.
    fn is_handled(&self, id: NodeId) -> bool {
        let nodes = self.semantic.nodes();
        let container = nodes.parent_id(id);
        let attribute = nodes.parent_id(container);
        let (AstKind::JSXExpressionContainer(_), AstKind::JSXAttribute(it)) =
            (nodes.kind(container), nodes.kind(attribute))
        else {
            return false;
        };
        let AstKind::JSXOpeningElement(element) = nodes.parent_kind(attribute) else {
            return false;
        };
        self.slice(it.name.span()).starts_with("on")
            && match &element.name {
                JSXElementName::Identifier(_) => true,
                JSXElementName::IdentifierReference(it) => {
                    self.symbol(it).is_some_and(|symbol| self.is_import(symbol))
                }
                _ => false,
            }
    }

    fn is_real_call(&self, it: &CallExpression<'a>, depth: usize) -> bool {
        match &it.callee {
            Expression::StaticMemberExpression(callee) => {
                matches!(
                    callee.property.name.as_str(),
                    "getBoundingClientRect" | "querySelector" | "closest" | "getElementById"
                ) && self.is_real(&callee.object, depth + 1)
            }
            Expression::Identifier(callee) => {
                let empty = it
                    .arguments
                    .first()
                    .is_none_or(|a| matches!(a.as_expression(), Some(Expression::NullLiteral(_))));
                callee.name == "useRef"
                    && empty
                    && self.symbol(callee).is_some_and(|s| self.is_import(s))
            }
            _ => false,
        }
    }

    /// What the file's own types say about a parameter or a property of a component. A type is only
    /// a promise, so all that this file gives there has to keep it.
    pub(super) fn typed(&self, it: &Expression<'a>, depth: usize) -> Option<Typed> {
        if depth > DEPTH || !self.step() {
            return None;
        }
        let (name, key) = match it.get_inner_expression() {
            Expression::Identifier(it) => (it, None),
            Expression::StaticMemberExpression(member) => {
                match member.object.get_inner_expression() {
                    Expression::Identifier(it) => (it, Some(member.property.name.to_string())),
                    _ => return None,
                }
            }
            _ => return None,
        };
        let symbol = self.symbol(name)?;
        let declared = self.semantic.symbol_declaration(symbol);
        let AstKind::FormalParameter(parameter) = declared.kind() else {
            return None;
        };
        if self.semantic.scoping().symbol_is_mutated(symbol) || !self.put_into(symbol)?.is_empty() {
            return None;
        }
        let nodes = self.semantic.nodes();
        let list = nodes.parent_id(declared.id());
        let AstKind::FormalParameters(all) = nodes.kind(list) else {
            return None;
        };
        let at = all.items.iter().position(|p| p.span == parameter.span)?;
        let whole = &parameter.type_annotation.as_ref()?.type_annotation;
        let mut default = parameter.initializer.as_deref();
        let (member, slot) = match (&parameter.pattern, key) {
            (BindingPattern::BindingIdentifier(_), None) => {
                (Member::Type(whole), Slot::Argument(at))
            }
            (BindingPattern::BindingIdentifier(_), Some(key)) if at == 0 && default.is_none() => {
                (self.member_type(whole, &key, depth)?, Slot::Property(key))
            }
            (BindingPattern::ObjectPattern(pattern), None) if at == 0 && default.is_none() => {
                let (key, own) = bound_to(pattern, symbol)?;
                default = own;
                (self.member_type(whole, &key, depth)?, Slot::Property(key))
            }
            _ => return None,
        };
        let typed = match member {
            Member::Method => Typed::Function,
            Member::Type(it) => self.typed_as(it, depth)?,
        };
        let keeps = |it: &Expression<'a>| match &typed {
            Typed::Function => self.is_callable(it, depth + 1),
            Typed::Number => self.is_index(it, depth + 1),
            Typed::Texts(_) => !has_hole(&self.texts(it, depth + 1)),
        };
        let test = Test {
            keeps: &keeps,
            literal: matches!(typed, Typed::Texts(_)),
            heard: None,
        };
        let kept = default.is_none_or(keeps) && self.is_passed(nodes.parent_id(list), &slot, test);
        kept.then_some(typed)
    }

    fn typed_as(&self, it: &'a TSType<'a>, depth: usize) -> Option<Typed> {
        if depth > DEPTH {
            return None;
        }
        match it {
            TSType::TSFunctionType(_) => Some(Typed::Function),
            TSType::TSNumberKeyword(_) => Some(Typed::Number),
            TSType::TSBooleanKeyword(_) => Some(Typed::Texts(vec![String::new()])),
            TSType::TSParenthesizedType(it) => self.typed_as(&it.type_annotation, depth + 1),
            TSType::TSLiteralType(it) => match &it.literal {
                TSLiteral::StringLiteral(it) => {
                    Some(Typed::Texts(vec![it.value.display().to_string()]))
                }
                TSLiteral::NumericLiteral(_) => Some(Typed::Number),
                TSLiteral::BooleanLiteral(_) => Some(Typed::Texts(vec![String::new()])),
                _ => None,
            },
            TSType::TSUnionType(it) => {
                let mut all: Option<Typed> = None;
                for part in &it.types {
                    if matches!(
                        part,
                        TSType::TSUndefinedKeyword(_) | TSType::TSNullKeyword(_)
                    ) {
                        continue;
                    }
                    all = Some(match (all, self.typed_as(part, depth + 1)?) {
                        (None, one) => one,
                        (Some(Typed::Function), Typed::Function) => Typed::Function,
                        (Some(Typed::Number), Typed::Number) => Typed::Number,
                        (Some(Typed::Texts(one)), Typed::Texts(other)) => {
                            Typed::Texts(either(one, other))
                        }
                        _ => return None,
                    });
                }
                all
            }
            TSType::TSTypeReference(it) => {
                let TSTypeName::IdentifierReference(name) = &it.type_name else {
                    let name = self.slice(it.type_name.span());
                    return is_handler(name).then_some(Typed::Function);
                };
                match self.symbol(name) {
                    Some(symbol) => match self.semantic.symbol_declaration(symbol).kind() {
                        AstKind::TSTypeAliasDeclaration(it) if it.type_parameters.is_none() => {
                            self.typed_as(&it.type_annotation, depth + 1)
                        }
                        _ if self.is_import(symbol) && is_handler(&name.name) => {
                            Some(Typed::Function)
                        }
                        _ => None,
                    },
                    None => (name.name == "VoidFunction").then_some(Typed::Function),
                }
            }
            _ => None,
        }
    }

    fn member_type(&self, it: &'a TSType<'a>, key: &str, depth: usize) -> Option<Member<'a>> {
        if depth > DEPTH {
            return None;
        }
        let within = |all: &'a [TSSignature<'a>]| {
            all.iter().find_map(|it| match it {
                TSSignature::TSPropertySignature(it)
                    if name_of(&it.key).as_deref() == Some(key) =>
                {
                    Some(Member::Type(&it.type_annotation.as_ref()?.type_annotation))
                }
                TSSignature::TSMethodSignature(it) if name_of(&it.key).as_deref() == Some(key) => {
                    Some(Member::Method)
                }
                _ => None,
            })
        };
        match it {
            TSType::TSTypeLiteral(it) => within(&it.members),
            TSType::TSParenthesizedType(it) => {
                self.member_type(&it.type_annotation, key, depth + 1)
            }
            TSType::TSIntersectionType(it) => it
                .types
                .iter()
                .find_map(|it| self.member_type(it, key, depth + 1)),
            TSType::TSTypeReference(it) => {
                let TSTypeName::IdentifierReference(name) = &it.type_name else {
                    return None;
                };
                let inner = it.type_arguments.as_ref().and_then(|it| it.params.first());
                match self.symbol(name) {
                    Some(symbol) => match self.semantic.symbol_declaration(symbol).kind() {
                        AstKind::TSTypeAliasDeclaration(it) => {
                            self.member_type(&it.type_annotation, key, depth + 1)
                        }
                        AstKind::TSInterfaceDeclaration(it) => within(&it.body.body),
                        _ if name.name == "PropsWithChildren" => {
                            self.member_type(inner?, key, depth + 1)
                        }
                        _ => None,
                    },
                    None if matches!(name.name.as_str(), "Readonly" | "Partial" | "Required") => {
                        self.member_type(inner?, key, depth + 1)
                    }
                    None => None,
                }
            }
            _ => None,
        }
    }

    /// Whether this file only hands a value on: it comes from an import or from the props of a
    /// component, and no text of this file goes into it. Only what is listed here counts. With
    /// `strict`, a text that is written out does not count either, because something else could
    /// read an address out of it.
    pub(super) fn is_handed_on(&self, it: &Expression<'a>, strict: bool, depth: usize) -> bool {
        if depth > DEPTH || !self.step() {
            return false;
        }
        let again = |it: &Expression<'a>| self.is_handed_on(it, strict, depth + 1);
        match it.get_inner_expression() {
            Expression::StringLiteral(_) => !strict,
            Expression::NumericLiteral(_)
            | Expression::BooleanLiteral(_)
            | Expression::NullLiteral(_) => true,
            Expression::Identifier(name) if name.name == "undefined" => true,
            _ if self.is_index(it, depth) => true,
            Expression::Identifier(it) => self
                .symbol(it)
                .is_some_and(|symbol| self.is_name_handed_on(symbol, strict, depth)),
            Expression::StaticMemberExpression(it) => again(&it.object),
            Expression::ComputedMemberExpression(it) => again(&it.object),
            Expression::ChainExpression(it) => match &it.expression {
                ChainElement::StaticMemberExpression(it) => again(&it.object),
                ChainElement::ComputedMemberExpression(it) => again(&it.object),
                _ => false,
            },
            Expression::ConditionalExpression(it) => again(&it.consequent) && again(&it.alternate),
            Expression::LogicalExpression(it) => again(&it.left) && again(&it.right),
            Expression::BinaryExpression(it) => {
                it.operator != BinaryOperator::Addition || again(&it.left) && again(&it.right)
            }
            Expression::UnaryExpression(_) => true,
            Expression::TemplateLiteral(it) => !strict && it.expressions.iter().all(again),
            Expression::ObjectExpression(it) => it.properties.iter().all(|p| match p {
                ObjectPropertyKind::ObjectProperty(p) => again(&p.value),
                ObjectPropertyKind::SpreadProperty(p) => again(&p.argument),
                ObjectPropertyKind::MethodProperty(_) => false,
            }),
            Expression::CallExpression(call) => {
                let Expression::Identifier(callee) = &call.callee else {
                    return false;
                };
                let Some(symbol) = self.symbol(callee) else {
                    return false;
                };
                if self.is_import(symbol) {
                    return call.arguments.iter().all(|a| {
                        a.as_expression()
                            .is_some_and(|a| self.is_handed_on(a, true, depth + 1))
                    });
                }
                self.returns(symbol)
                    .is_some_and(|all| !all.is_empty() && all.into_iter().all(again))
            }
            _ => false,
        }
    }

    fn is_name_handed_on(&self, symbol: SymbolId, strict: bool, depth: usize) -> bool {
        let again = |it: &Expression<'a>| self.is_handed_on(it, strict, depth + 1);
        if self.is_import(symbol) {
            // This file could have put a text there itself.
            let written = self.put_into(symbol);
            return written.is_some_and(|all| all.into_iter().all(again))
                && self.given_to(symbol).into_iter().all(|it| {
                    it.as_expression()
                        .is_some_and(|it| self.is_handed_on(it, true, depth + 1))
                });
        }
        if let Some(all) = self.states(symbol) {
            return all.into_iter().all(again);
        }
        let written = self.put_into(symbol);
        if self.semantic.scoping().symbol_is_mutated(symbol)
            || !written.is_some_and(|all| all.into_iter().all(again))
        {
            return false;
        }
        let nodes = self.semantic.nodes();
        let declared = self.semantic.symbol_declaration(symbol);
        match declared.kind() {
            AstKind::VariableDeclarator(it) => {
                self.are_defaults_handed_on(&it.id, symbol, strict, depth)
                    && it.init.as_ref().is_some_and(again)
            }
            AstKind::FormalParameter(it) => {
                let list = nodes.parent_id(declared.id());
                let AstKind::FormalParameters(all) = nodes.kind(list) else {
                    return false;
                };
                let Some(at) = all.items.iter().position(|p| p.span == it.span) else {
                    return false;
                };
                let function = nodes.parent_id(list);
                let test = Test {
                    keeps: &again,
                    literal: !strict,
                    heard: None,
                };
                self.are_defaults_handed_on(&it.pattern, symbol, strict, depth)
                    && it.initializer.as_deref().is_none_or(again)
                    && (self.is_passed(function, &Slot::Argument(at), test)
                        || at == 0 && self.is_passed(function, &Slot::Everything, test))
            }
            _ => false,
        }
    }

    /// What this file calls an import, or a method of it, with. It may keep that.
    fn given_to(&self, symbol: SymbolId) -> Vec<&'a Argument<'a>> {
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
                    AstKind::CallExpression(it) if it.callee.span() == at => {
                        all.extend(it.arguments.iter());
                    }
                    _ => break,
                }
                inner = outer;
            }
        }
        all
    }

    /// The same for the defaults on the way to a name in a pattern.
    fn are_defaults_handed_on(
        &self,
        it: &BindingPattern<'a>,
        symbol: SymbolId,
        strict: bool,
        depth: usize,
    ) -> bool {
        let has = |it: &BindingPattern<'a>| {
            let names = it.get_binding_identifiers();
            names.iter().any(|id| id.symbol_id.get() == Some(symbol))
        };
        match it {
            BindingPattern::BindingIdentifier(_) => true,
            BindingPattern::AssignmentPattern(it) => {
                self.is_handed_on(&it.right, strict, depth + 1)
                    && self.are_defaults_handed_on(&it.left, symbol, strict, depth)
            }
            BindingPattern::ObjectPattern(it) => it
                .properties
                .iter()
                .filter(|p| has(&p.value))
                .all(|p| self.are_defaults_handed_on(&p.value, symbol, strict, depth)),
            BindingPattern::ArrayPattern(_) => false,
        }
    }

    /// Everything that a function of this file gives back.
    fn returns(&self, symbol: SymbolId) -> Option<Vec<&'a Expression<'a>>> {
        let nodes = self.semantic.nodes();
        if self.semantic.scoping().symbol_is_mutated(symbol) {
            return None;
        }
        let declared = self.semantic.symbol_declaration(symbol);
        let span = match declared.kind() {
            AstKind::Function(it) if !it.generator => it.span,
            AstKind::VariableDeclarator(it) => match it.init.as_ref()?.get_inner_expression() {
                Expression::ArrowFunctionExpression(it) => {
                    if let Some(value) = it.body.as_expression() {
                        return Some(vec![value]);
                    }
                    it.span
                }
                Expression::FunctionExpression(it) if !it.generator => it.span,
                _ => return None,
            },
            _ => return None,
        };
        let mut all = Vec::new();
        for node in nodes.iter() {
            let AstKind::ReturnStatement(it) = node.kind() else {
                continue;
            };
            let within = nodes.ancestors(node.id()).find(|n| {
                matches!(
                    n.kind(),
                    AstKind::Function(_) | AstKind::ArrowFunctionExpression(_)
                )
            });
            if within.is_some_and(|n| n.kind().span() == span) {
                all.extend(it.argument.as_ref());
            }
        }
        Some(all)
    }

    /// Whether everything that this file gives to a function there passes a test. Other files can
    /// give what they want, and do not belong to the change of this one.
    fn is_passed(&self, function: NodeId, slot: &Slot, test: Test<'_, 'a>) -> bool {
        // Both reach a component without its name.
        if !matches!(slot, Slot::Argument(_))
            && [".type", "cloneElement"]
                .iter()
                .any(|it| self.source.contains(it))
        {
            return false;
        }
        let nodes = self.semantic.nodes();
        if let AstKind::Function(it) = nodes.kind(function)
            && it.r#type == FunctionType::FunctionDeclaration
        {
            // Without a name, it is the default export.
            let symbol = it.id.as_ref().and_then(|id| id.symbol_id.get());
            return symbol.is_none_or(|symbol| self.is_given(symbol, slot, test, 0));
        }
        self.is_named_given(function, slot, test, 0)
    }

    /// The same for a function that gets its name from a declaration, also through `memo`.
    fn is_named_given(&self, id: NodeId, slot: &Slot, test: Test<'_, 'a>, depth: usize) -> bool {
        if depth > DEPTH {
            return false;
        }
        if let Some(symbol) = self.name_given(id) {
            return self.is_given(symbol, slot, test, depth + 1);
        }
        let nodes = self.semantic.nodes();
        let mut outer = nodes.parent_id(id);
        while is_wrapper(&nodes.kind(outer)) {
            outer = nodes.parent_id(outer);
        }
        match nodes.kind(outer) {
            AstKind::ExportDefaultDeclaration(_) => true,
            AstKind::CallExpression(it) if is_memo(self.slice(it.callee.span())) => {
                self.is_named_given(outer, slot, test, depth + 1)
            }
            _ => false,
        }
    }

    fn is_given(&self, symbol: SymbolId, slot: &Slot, test: Test<'_, 'a>, depth: usize) -> bool {
        let nodes = self.semantic.nodes();
        if depth > DEPTH || self.semantic.scoping().symbol_is_mutated(symbol) {
            return false;
        }
        self.semantic.symbol_references(symbol).all(|r| {
            let at = nodes.kind(r.node_id()).span();
            let outer = nodes.parent_id(r.node_id());
            let literal = test.literal;
            match nodes.kind(outer) {
                AstKind::JSXClosingElement(_)
                | AstKind::ExportSpecifier(_)
                | AstKind::ExportDefaultDeclaration(_)
                | AstKind::TSTypeQuery(_) => true,
                AstKind::JSXOpeningElement(it) => {
                    let key = match slot {
                        Slot::Property(key) => Some(key.as_str()),
                        Slot::Everything => None,
                        Slot::Argument(_) => return false,
                    };
                    if let Some(heard) = test.heard {
                        heard.elements.update(|n| n + 1);
                    }
                    it.attributes.iter().all(|item| match item {
                        JSXAttributeItem::SpreadAttribute(_) => false,
                        JSXAttributeItem::Attribute(it) => {
                            key.is_some_and(|key| self.slice(it.name.span()) != key)
                                || matches!(&it.value, Some(JSXAttributeValue::ExpressionContainer(value))
                                    if value.expression.as_expression().is_some_and(test.keeps))
                                // A text that is written out is read where it stands.
                                || literal && matches!(&it.value, Some(JSXAttributeValue::StringLiteral(it))
                                    if test.heard.is_none_or(|heard| {
                                        let text = decoded(&it.value.display().to_string());
                                        heard.texts.borrow_mut().push(text);
                                        true
                                    }))
                        }
                    })
                }
                AstKind::JSXExpressionContainer(_) => {
                    matches!(slot, Slot::Argument(0)) && self.is_handled(r.node_id())
                }
                AstKind::StaticMemberExpression(it) => it.property.name == "displayName",
                AstKind::CallExpression(it) if it.callee.span() == at => match slot {
                    Slot::Argument(index) => {
                        let spread = it.arguments.iter().any(Argument::is_spread);
                        !spread
                            && it
                                .arguments
                                .get(*index)
                                .is_none_or(|a| a.as_expression().is_some_and(test.keeps))
                    }
                    Slot::Property(_) | Slot::Everything => false,
                },
                AstKind::CallExpression(it) if is_memo(self.slice(it.callee.span())) => {
                    self.is_named_given(outer, slot, test, depth + 1)
                }
                _ => false,
            }
        })
    }
}

/// The property that a name in a pattern stands for, and its default.
fn bound_to<'p, 'a>(
    pattern: &'p ObjectPattern<'a>,
    symbol: SymbolId,
) -> Option<(String, Option<&'p Expression<'a>>)> {
    pattern.properties.iter().find_map(|p| {
        let (bound, default) = match &p.value {
            BindingPattern::BindingIdentifier(id) => (id, None),
            BindingPattern::AssignmentPattern(it) => match &it.left {
                BindingPattern::BindingIdentifier(id) => (id, Some(&it.right)),
                _ => return None,
            },
            _ => return None,
        };
        (bound.symbol_id.get() == Some(symbol)).then(|| Some((name_of(&p.key)?, default)))?
    })
}

fn is_memo(name: &str) -> bool {
    matches!(
        name.rsplit('.').next().unwrap_or_default(),
        "memo" | "forwardRef"
    )
}
/// Types of React for functions, such as `MouseEventHandler`.
fn is_handler(name: &str) -> bool {
    let name = name.rsplit('.').next().unwrap_or_default();
    name.ends_with("EventHandler") || name == "Dispatch"
}
