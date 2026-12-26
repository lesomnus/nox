//! The types that a new component gets for its props, and how Prettier writes them. `types.ts` has
//! the same rules.

use oxc::ast::ast::*;
use oxc::span::GetSpan;

use crate::parse::Range;
use crate::style::Style;

/// How much a type holds together: one that is not tight needs parentheses in some places.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Hold {
    Tight,
    Loose,
    Wide,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Type {
    /// As the source has it, or a keyword. The parts are those of an intersection.
    Text {
        text: String,
        hold: Hold,
        from: Option<Range>,
        parts: Vec<Type>,
    },
    /// The name of a type and where it is.
    Named(String, usize),
    /// With what is written in place of `[]`, such as `readonly` or `ReadonlyArray`.
    Array(Box<Type>, Option<String>),
    Object(Vec<Member>),
    Union(Vec<Type>),
    /// `A & B`
    Both(Vec<Type>),
    Function(Vec<Param>, Box<Type>),
    /// `Of["key"]`
    Index(Box<Type>, String),
    /// With where the name is, if the source has it.
    Generic(String, Option<usize>, Vec<Type>),
}

#[derive(Debug, Clone, PartialEq)]
pub struct Member {
    pub name: Option<String>,
    /// The name as it is written, with what is in front of it.
    pub key: String,
    pub optional: bool,
    /// None for a method or a signature, which are in the key as a whole.
    pub kind: Option<Type>,
    pub from: Option<Range>,
}

/// The name has the question mark of an optional one.
#[derive(Debug, Clone, PartialEq)]
pub struct Param {
    pub name: String,
    pub kind: Type,
}

pub fn word(text: &str) -> Type {
    Type::Text {
        text: text.into(),
        hold: Hold::Tight,
        from: None,
        parts: Vec::new(),
    }
}

/// The name of a member, if it is not calculated.
pub fn name_in(key: &PropertyKey) -> Option<String> {
    match key {
        PropertyKey::StaticIdentifier(it) => Some(it.name.to_string()),
        PropertyKey::StaticStringLiteral(it) => Some(it.value.as_str()?.into()),
        _ => None,
    }
}

/// What a type is in the source.
pub fn read(it: &TSType, source: &str) -> Type {
    let from = Range::from(it.span());
    let text = |hold| Type::Text {
        text: from.of(source).into(),
        hold,
        from: Some(from),
        parts: Vec::new(),
    };
    match it {
        TSType::TSParenthesizedType(it) => read(&it.type_annotation, source),
        TSType::TSArrayType(it) => Type::Array(Box::new(read(&it.element_type, source)), None),
        TSType::TSTypeOperatorType(it) => {
            let is_readonly = it.operator == TSTypeOperatorOperator::Readonly;
            match read(&it.type_annotation, source) {
                Type::Array(of, _) if is_readonly => Type::Array(of, Some("readonly".into())),
                _ => text(Hold::Loose),
            }
        }
        TSType::TSUnionType(it) => union(it.types.iter().map(|t| read(t, source))),
        TSType::TSTypeLiteral(it) => Type::Object(members(&it.members, source)),
        TSType::TSFunctionType(it) => {
            let is_plain = it.type_parameters.is_none()
                && it.this_param.is_none()
                && !matches!(it.return_type.type_annotation, TSType::TSTypePredicate(_));
            let param = |dots: &str, pattern: &BindingPattern, optional, kind: Option<&TSType>| {
                let BindingPattern::BindingIdentifier(id) = pattern else {
                    return None;
                };
                let mark = if optional { "?" } else { "" };
                Some(Param {
                    name: format!("{dots}{}{mark}", id.name),
                    kind: read(kind?, source),
                })
            };
            let items = it.params.items.iter().map(|p| {
                let kind = p.type_annotation.as_ref().map(|t| &t.type_annotation);
                param("", &p.pattern, p.optional, kind)
            });
            let rest = it.params.rest.iter().map(|p| {
                let kind = p.type_annotation.as_ref().map(|t| &t.type_annotation);
                param("...", &p.rest.argument, false, kind)
            });
            let params: Option<Vec<_>> = items.chain(rest).collect();
            match params.filter(|_| is_plain) {
                Some(params) => {
                    let result = read(&it.return_type.type_annotation, source);
                    Type::Function(params, Box::new(result))
                }
                None => text(Hold::Wide),
            }
        }
        TSType::TSTypeReference(it) => {
            let name = Range::from(it.type_name.span());
            let Some(arguments) = &it.type_arguments else {
                return match &it.type_name {
                    TSTypeName::IdentifierReference(id) => {
                        Type::Named(id.name.to_string(), from.start)
                    }
                    _ => text(Hold::Tight),
                };
            };
            let name = name.of(source);
            let mut of: Vec<_> = arguments.params.iter().map(|t| read(t, source)).collect();
            if of.len() == 1 && matches!(name, "Array" | "ReadonlyArray") {
                return Type::Array(Box::new(of.remove(0)), Some(name.into()));
            }
            Type::Generic(name.into(), Some(from.start), of)
        }
        TSType::TSIntersectionType(it) => Type::Text {
            text: from.of(source).into(),
            hold: Hold::Loose,
            from: Some(from),
            parts: it.types.iter().map(|t| read(t, source)).collect(),
        },
        TSType::TSConditionalType(_) | TSType::TSConstructorType(_) => text(Hold::Wide),
        TSType::TSInferType(_) | TSType::TSTypeQuery(_) => text(Hold::Loose),
        _ => text(Hold::Tight),
    }
}

pub fn members(all: &[TSSignature], source: &str) -> Vec<Member> {
    let member = |it: &TSSignature| {
        let from = Range::from(it.span());
        let whole = |name, optional| Member {
            name,
            key: {
                let text = from.of(source);
                text.strip_suffix([',', ';']).unwrap_or(text).into()
            },
            optional,
            kind: None,
            from: Some(from),
        };
        match it {
            TSSignature::TSPropertySignature(it) => {
                let name = name_in(&it.key);
                let Some(kind) = &it.type_annotation else {
                    return whole(name, it.optional);
                };
                let mut end = it.key.span().end as usize;
                let is_static = matches!(
                    it.key,
                    PropertyKey::StaticIdentifier(_)
                        | PropertyKey::StaticStringLiteral(_)
                        | PropertyKey::StaticNumericLiteral(_)
                );
                if !is_static {
                    end += source[end..].find(']').map_or(0, |at| at + 1);
                }
                let start = from.start;
                Member {
                    name,
                    key: Range { start, end }.of(source).into(),
                    optional: it.optional,
                    kind: Some(read(&kind.type_annotation, source)),
                    from: Some(from),
                }
            }
            TSSignature::TSMethodSignature(it) => whole(name_in(&it.key), it.optional),
            _ => whole(None, false),
        }
    };
    all.iter().map(member).collect()
}

/// A type that has room for all of these, without saying anything twice.
pub fn union(all: impl IntoIterator<Item = Type>) -> Type {
    let mut of: Vec<Type> = Vec::new();
    let mut seen: Vec<String> = Vec::new();
    let mut add = |it: Type| {
        let text = it.flat();
        if !seen.contains(&text) {
            seen.push(text);
            of.push(it);
        }
    };
    for it in all {
        match it {
            Type::Union(parts) => parts.into_iter().for_each(&mut add),
            it => add(it),
        }
    }
    let is_there = |wide: &str| seen.iter().any(|text| text == wide);
    of.retain(|it| match it {
        Type::Text {
            text, from: None, ..
        } => wide_of(text).is_none_or(|own| text == own || !is_there(own)),
        _ => true,
    });
    if of.len() == 1 {
        return of.remove(0);
    }
    Type::Union(of)
}

/// What a literal is one of.
pub fn wide_of(text: &str) -> Option<&'static str> {
    if text.starts_with(['"', '\'', '`']) {
        return Some("string");
    }
    let number = text.strip_prefix('-').unwrap_or(text);
    if number.starts_with(|c: char| c.is_ascii_digit() || c == '.') {
        return Some("number");
    }
    matches!(text, "true" | "false").then_some("boolean")
}

/// A name, or a name in another one.
fn is_path(text: &str) -> bool {
    let is_part = |c: char| c.is_ascii_alphanumeric() || matches!(c, '_' | '$' | '.');
    !text.is_empty() && text.chars().all(is_part)
}

impl Type {
    /// Whether it is one of these words.
    pub fn is(&self, words: &[&str]) -> bool {
        matches!(self, Self::Text { text, .. } if words.contains(&text.as_str()))
    }

    pub fn is_nullable(&self) -> bool {
        match self {
            Self::Union(of) => of.iter().any(Self::is_nullable),
            it => it.is(&["undefined", "null"]),
        }
    }

    /// The type without some words, or nothing if none of it is left.
    pub fn without(&self, words: &[&str]) -> Option<Self> {
        let Self::Union(of) = self else {
            return (!self.is(words)).then(|| self.clone());
        };
        let mut rest: Vec<_> = of.iter().filter(|t| !t.is(words)).cloned().collect();
        match rest.len() {
            0 => None,
            1 => rest.pop(),
            _ => Some(Self::Union(rest)),
        }
    }

    /// The type without `null` and `undefined`.
    pub fn sure(&self) -> Option<Self> {
        self.without(&["undefined", "null"])
    }

    /// Where a type has code of the source, which can have names in it.
    pub fn sources(&self) -> Vec<Range> {
        let all = |of: &[Self]| of.iter().flat_map(Self::sources).collect();
        match self {
            Self::Text { from, .. } => from.iter().copied().collect(),
            Self::Named(name, start) => vec![Range {
                start: *start,
                end: start + name.len(),
            }],
            Self::Array(of, _) | Self::Index(of, _) => of.sources(),
            Self::Union(of) | Self::Both(of) => all(of),
            Self::Generic(name, at, of) => {
                let own = at.map(|start| Range {
                    start,
                    end: start + name.len(),
                });
                own.into_iter()
                    .chain(of.iter().flat_map(Self::sources))
                    .collect()
            }
            Self::Object(members) => (members.iter())
                .flat_map(|m| match &m.kind {
                    Some(kind) => kind.sources(),
                    None => m.from.into_iter().collect(),
                })
                .collect(),
            Self::Function(params, result) => (params.iter())
                .flat_map(|p| p.kind.sources())
                .chain(result.sources())
                .collect(),
        }
    }

    /// Whether the type is code that only its own lines could show.
    pub fn is_tall(&self) -> bool {
        let has_break = |text: &str| text.contains(['\r', '\n']);
        match self {
            Self::Text { text, .. } => has_break(text),
            Self::Named(..) => false,
            Self::Array(of, _) | Self::Index(of, _) => of.is_tall(),
            Self::Union(of) | Self::Both(of) => of.iter().any(Self::is_tall),
            Self::Generic(name, _, of) => has_break(name) || of.iter().any(Self::is_tall),
            Self::Object(members) => (members.iter())
                .any(|m| has_break(&m.key) || m.kind.as_ref().is_some_and(Self::is_tall)),
            Self::Function(params, result) => {
                params.iter().any(|p| p.kind.is_tall()) || result.is_tall()
            }
        }
    }

    /// The type on one line.
    pub fn flat(&self) -> String {
        let look = Look {
            pad: true,
            last: "",
            end: ";",
        };
        let mut text = String::new();
        look.kind(self, false).flatten(&mut text);
        text
    }
}

/// The part of the printer of Prettier that types need.
#[derive(Debug, Clone)]
enum Doc {
    Text(String),
    All(Vec<Doc>),
    /// A line break, or this on one line.
    Line(&'static str),
    Indent(Box<Doc>),
    /// Two columns more, whatever a level is.
    Align(Box<Doc>),
    Group(Box<Doc>, bool),
    /// On several lines, and on one.
    Either(&'static str, &'static str),
    /// The same for a gap: a line break or nothing.
    Open,
}

const SPACE: Doc = Doc::Line(" ");
const SOFT: Doc = Doc::Line("");

fn text(text: impl Into<String>) -> Doc {
    Doc::Text(text.into())
}
fn indent(of: Vec<Doc>) -> Doc {
    Doc::Indent(Box::new(Doc::All(of)))
}
fn group(of: Vec<Doc>) -> Doc {
    Doc::Group(Box::new(Doc::All(of)), false)
}
fn join(sign: &[Doc], all: impl IntoIterator<Item = Doc>) -> Vec<Doc> {
    let mut parts = Vec::new();
    for doc in all {
        if !parts.is_empty() {
            parts.extend_from_slice(sign);
        }
        parts.push(doc);
    }
    parts
}

impl Doc {
    fn flatten(&self, to: &mut String) {
        match self {
            Self::Text(text) => to.push_str(text),
            Self::All(all) => all.iter().for_each(|doc| doc.flatten(to)),
            Self::Line(flat) | Self::Either(_, flat) => to.push_str(flat),
            Self::Indent(of) | Self::Align(of) | Self::Group(of, _) => of.flatten(to),
            Self::Open => {}
        }
    }
}

/// The indentation of a line, one more level, and what ends a line or a member.
#[derive(Clone, Copy)]
pub struct Layout<'l> {
    pub base: &'l str,
    pub unit: &'l str,
    pub newline: &'l str,
    pub end: &'l str,
}

#[derive(Clone)]
struct Step<'d> {
    levels: String,
    flat: bool,
    doc: &'d Doc,
}

fn fits(first: Step, rest: &[Step], mut room: isize, style: &Style) -> bool {
    let mut todo = vec![(first.flat, first.doc)];
    let mut rest = rest.iter().rev();
    let columns = |text: &str| isize::try_from(style.columns(text)).unwrap_or(isize::MAX);
    while room >= 0 {
        let Some((flat, doc)) = todo.pop().or_else(|| rest.next().map(|s| (s.flat, s.doc))) else {
            return true;
        };
        match doc {
            Doc::Text(text) => room -= columns(text),
            Doc::All(all) => todo.extend(all.iter().rev().map(|doc| (flat, doc))),
            Doc::Line(_) | Doc::Open if !flat => return true,
            Doc::Line(text) => room -= columns(text),
            Doc::Open => {}
            Doc::Either(broken, one) => room -= columns(if flat { one } else { broken }),
            Doc::Indent(of) | Doc::Align(of) | Doc::Group(of, _) => todo.push((flat, of)),
        }
    }
    false
}

fn render(doc: &Doc, layout: Layout, style: &Style) -> String {
    let Layout {
        base,
        unit,
        newline,
        ..
    } = layout;
    let is_tab = unit == "\t";
    let spaces = |levels: &str| {
        let deep = levels.trim_end_matches('a');
        let last = "  ".repeat(levels.len() - deep.len());
        let deep = deep.replace('i', unit);
        deep.replace('a', if is_tab { "\t" } else { "  " }) + &last
    };
    let depth = base.len().checked_div(unit.len()).unwrap_or_default();
    let mut steps = vec![Step {
        levels: "i".repeat(depth),
        flat: false,
        doc,
    }];
    let mut text = String::new();
    let mut used = 0;
    while let Some(Step { levels, flat, doc }) = steps.pop() {
        let mut write = |own: &str| {
            text += own;
            used += style.columns(own);
        };
        match doc {
            Doc::Text(own) => write(own),
            Doc::All(all) => steps.extend(all.iter().rev().map(|doc| Step {
                levels: levels.clone(),
                flat,
                doc,
            })),
            Doc::Indent(of) | Doc::Align(of) => {
                let level = if matches!(doc, Doc::Indent(_)) {
                    "i"
                } else {
                    "a"
                };
                steps.push(Step {
                    levels: levels + level,
                    flat,
                    doc: of,
                });
            }
            Doc::Either(broken, one) => write(if flat { one } else { broken }),
            Doc::Group(of, broken) => {
                let mut next = Step {
                    levels,
                    flat: true,
                    doc: of,
                };
                let room = isize::try_from(style.width).unwrap_or(isize::MAX)
                    - isize::try_from(used).unwrap_or_default();
                next.flat = flat || (!broken && fits(next.clone(), &steps, room, style));
                steps.push(next);
            }
            Doc::Line(own) if flat => write(own),
            Doc::Open if flat => {}
            Doc::Line(_) | Doc::Open => {
                let start = spaces(&levels);
                text.truncate(text.trim_end_matches([' ', '\t']).len());
                text += newline;
                text += &start;
                used = style.columns(&start);
            }
        }
    }
    text
}

/// How types look in a file.
#[derive(Clone, Copy)]
struct Look<'l> {
    /// Whether the braces of an object have spaces inside.
    pad: bool,
    /// After the last parameter on lines of their own.
    last: &'static str,
    end: &'l str,
}

fn is_object(it: &Type) -> bool {
    matches!(it, Type::Object(_))
}

/// An object next to `null` stays where it is.
fn hugs(of: &[Type]) -> bool {
    let is_nothing = |t: &&Type| t.is(&["null", "void"]);
    of.iter().any(is_object) && of.iter().filter(is_nothing).count() + 1 == of.len()
}

impl<'l> Look<'l> {
    fn of(style: &Style, end: &'l str) -> Self {
        Self {
            pad: !style.pad.is_empty(),
            last: style.last,
            end,
        }
    }

    fn gap(&self) -> Doc {
        if self.pad { SPACE } else { SOFT }
    }

    /// The braces and what is in them, without a group of their own.
    fn object(&self, members: &[Member]) -> Doc {
        if members.is_empty() {
            return text("{}");
        }
        let member = |m: &Member| match &m.kind {
            Some(kind) => {
                let mark = if m.optional { "?" } else { "" };
                Doc::All(vec![
                    text(format!("{}{mark}: ", m.key)),
                    self.kind(kind, false),
                ])
            }
            None => text(m.key.as_str()),
        };
        let mut inside = vec![self.gap()];
        let sign = [self.sign(";"), SPACE];
        inside.extend(join(&sign, members.iter().map(member)));
        Doc::All(vec![
            text("{"),
            indent(inside),
            self.sign(""),
            self.gap(),
            text("}"),
        ])
    }

    /// What ends a member on a line of its own, or this on one line.
    fn sign(&self, flat: &'static str) -> Doc {
        Doc::Either(if self.end.is_empty() { "" } else { ";" }, flat)
    }

    fn kind(&self, it: &Type, is_argument: bool) -> Doc {
        match it {
            Type::Text { text: own, .. } => text(own.as_str()),
            Type::Named(name, _) => text(name.as_str()),
            Type::Generic(name, _, of) => Doc::All(vec![text(name.as_str()), self.arguments(of)]),
            Type::Index(of, key) => Doc::All(vec![self.held(of), text(format!("[{key}]"))]),
            Type::Array(of, like) => match like.as_deref() {
                None => Doc::All(vec![self.held(of), text("[]")]),
                Some("readonly") => Doc::All(vec![text("readonly "), self.held(of), text("[]")]),
                Some(name) => Doc::All(vec![text(name), self.arguments(std::slice::from_ref(of))]),
            },
            Type::Object(members) => group(vec![self.object(members)]),
            Type::Function(params, result) => {
                let mut list = match params.as_slice() {
                    [] => vec![text("()")],
                    [
                        Param {
                            name,
                            kind: Type::Object(members),
                        },
                    ] => vec![text(format!("({name}: ")), self.object(members), text(")")],
                    [.., last] => {
                        let all = params.iter().map(|p| {
                            Doc::All(vec![
                                text(format!("{}: ", p.name)),
                                self.kind(&p.kind, false),
                            ])
                        });
                        let mut inside = vec![SOFT];
                        inside.extend(join(&[text(","), SPACE], all));
                        let is_rest = last.name.starts_with("...");
                        let end = if is_rest { "" } else { self.last };
                        vec![
                            text("("),
                            indent(inside),
                            Doc::Either(end, ""),
                            SOFT,
                            text(")"),
                        ]
                    }
                };
                list.push(text(" => "));
                list.push(self.kind(result, false));
                group(list)
            }
            Type::Both(of) => {
                let mut is_deep = false;
                let mut parts = Vec::new();
                for (index, it) in of.iter().enumerate() {
                    let doc = self.held(it);
                    let Some(before) = index.checked_sub(1).map(|i| is_object(&of[i])) else {
                        parts.push(doc);
                        continue;
                    };
                    let own = is_object(it);
                    if !before && !own {
                        parts.push(indent(vec![text(" &"), SPACE, doc]));
                        continue;
                    }
                    is_deep = is_deep || (before != own && index > 1);
                    parts.push(text(" & "));
                    parts.push(if is_deep { indent(vec![doc]) } else { doc });
                }
                group(parts)
            }
            Type::Union(of) => {
                let code = self.union(of);
                if hugs(of) {
                    code
                } else if is_argument {
                    group(vec![code])
                } else {
                    group(vec![indent(vec![Doc::Open, code])])
                }
            }
        }
    }

    /// What is between `<` and `>`.
    fn arguments(&self, all: &[Type]) -> Doc {
        let docs = all.iter().map(|it| self.kind(it, true));
        let is_simple = match all {
            [Type::Named(..) | Type::Object(_)] => true,
            [Type::Union(of)] => hugs(of),
            [Type::Text { text, .. }] => is_path(text) || wide_of(text).is_some(),
            _ => false,
        };
        if is_simple {
            let mut parts = vec![text("<")];
            parts.extend(docs);
            parts.push(text(">"));
            return Doc::All(parts);
        }
        let mut inside = vec![SOFT];
        inside.extend(join(&[text(","), SPACE], docs));
        group(vec![text("<"), indent(inside), SOFT, text(">")])
    }

    fn union(&self, of: &[Type]) -> Doc {
        let docs = of.iter().map(|it| {
            let is_wide = matches!(
                it,
                Type::Function(..)
                    | Type::Text {
                        hold: Hold::Wide,
                        ..
                    }
            );
            let doc = self.kind(it, false);
            if is_wide {
                Doc::All(vec![text("("), doc, text(")")])
            } else {
                doc
            }
        });
        if hugs(of) {
            return Doc::All(join(&[text(" | ")], docs));
        }
        let mut parts = vec![Doc::Either("| ", "")];
        let docs = docs.map(|doc| Doc::Align(Box::new(doc)));
        parts.extend(join(&[SPACE, text("| ")], docs));
        Doc::All(parts)
    }

    /// A type with something behind it that could belong to a part of it only.
    fn held(&self, it: &Type) -> Doc {
        let within = |doc| Doc::All(vec![text("("), doc, text(")")]);
        match it {
            Type::Union(of) if hugs(of) => within(self.union(of)),
            Type::Union(of) => within(group(vec![indent(vec![SOFT, self.union(of)]), SOFT])),
            Type::Function(..) | Type::Both(_) => within(self.kind(it, false)),
            Type::Array(_, Some(like)) if like == "readonly" => within(self.kind(it, false)),
            Type::Text { hold, .. } if *hold != Hold::Tight => within(self.kind(it, false)),
            _ => self.kind(it, false),
        }
    }
}

/// A prop of a new component.
#[derive(Debug, Clone, PartialEq)]
pub struct Prop {
    pub name: String,
    pub kind: Type,
    pub optional: bool,
}

/// The names of a pattern between its braces, without a group.
fn pattern<'p>(names: impl IntoIterator<Item = &'p str>, look: &Look, comma: &'static str) -> Doc {
    let mut inside = vec![look.gap()];
    inside.extend(join(&[text(","), SPACE], names.into_iter().map(text)));
    Doc::All(vec![
        text("{"),
        indent(inside),
        Doc::Either(comma, ""),
        look.gap(),
        text("}"),
    ])
}

/// The code of a function up to its body, the way Prettier writes it.
pub fn signature(head: &str, props: &[Prop], layout: Layout, style: &Style) -> String {
    if props.is_empty() {
        return format!("{head}()");
    }
    let look = Look::of(style, layout.end);
    let members: Vec<_> = (props.iter())
        .map(|prop| Member {
            name: None,
            key: prop.name.clone(),
            optional: prop.optional,
            kind: Some(prop.kind.clone()),
            from: None,
        })
        .collect();
    let names = props.iter().map(|prop| prop.name.as_str());
    let doc = Doc::All(vec![
        text(format!("{head}(")),
        group(vec![
            pattern(names, &look, style.comma),
            text(": "),
            look.object(&members),
        ]),
        text(") {"),
    ]);
    let mut code = render(&doc, layout, style);
    code.truncate(code.len() - 2);
    code
}

/// A type behind `head`, which starts at the indentation of the layout.
pub fn behind(head: &str, kind: &Type, layout: Layout, style: &Style) -> String {
    let look = Look::of(style, layout.end);
    let doc = Doc::All(vec![
        text(format!("{}{head}", layout.base)),
        look.kind(kind, false),
        text(layout.end),
    ]);
    let code = render(&doc, layout, style);
    code[layout.base.len()..code.len() - layout.end.len()].into()
}

/// A parameter: a pattern with the code of what is in it, or a name.
pub struct Taken {
    pub names: Result<Vec<String>, String>,
    pub kind: Option<Type>,
}

/// The parameters of a function between `head`, which starts at the indentation of the layout, and
/// `tail`, which goes up to the first place that can break. `broken` is for something in them that
/// has several lines.
pub fn parameters(
    head: &str,
    params: &[Taken],
    tail: &str,
    broken: bool,
    layout: Layout,
    style: &Style,
) -> String {
    let look = Look::of(style, layout.end);
    let is_alone = params.len() == 1;
    let docs = params.iter().map(|Taken { names, kind }| {
        let own = match names {
            Err(name) => text(name.as_str()),
            Ok(names) => {
                // Nothing can follow the rest.
                let is_rest = names.last().is_some_and(|name| name.starts_with("..."));
                let comma = if is_rest { "" } else { style.comma };
                let list = pattern(names.iter().map(String::as_str), &look, comma);
                // A pattern that is alone breaks together with the parentheses.
                if is_alone { list } else { group(vec![list]) }
            }
        };
        match kind {
            None => own,
            Some(Type::Object(members)) if is_alone => {
                Doc::All(vec![own, text(": "), look.object(members)])
            }
            Some(kind) => Doc::All(vec![own, text(": "), look.kind(kind, false)]),
        }
    });
    let is_hugged =
        is_alone && (params[0].names.is_ok() || params[0].kind.as_ref().is_some_and(is_object));
    let list = if is_hugged {
        let mut parts = vec![text("(")];
        parts.extend(docs);
        parts.push(text(")"));
        parts
    } else {
        let mut inside = vec![SOFT];
        inside.extend(join(&[text(","), SPACE], docs));
        vec![
            text("("),
            indent(inside),
            Doc::Either(style.last, ""),
            SOFT,
            text(")"),
        ]
    };
    let doc = Doc::All(vec![
        text(head),
        Doc::Group(Box::new(Doc::All(list)), broken),
        text(tail),
    ]);
    let code = render(&doc, layout, style);
    code[head.len()..code.len() - tail.len()].into()
}
