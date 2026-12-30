//! Array and object literals that are edited part by part: breakpoints and grid tracks. The
//! TypeScript engine has the same rules in `literal.ts`.

use std::sync::LazyLock;

use crate::catalog::{Catalog, Kind, Refusal, Spec};
use crate::document::Lines;
use crate::edit::{BLANKS, Change, after_on_line, indent_of, newline, starts_line};
use crate::error::EditError;
use crate::model::{Members, Part, Step, Value};
use crate::parse::{Literal, Range};
use crate::print::{self, is_blank, is_space};

static WIDTH: LazyLock<Spec> = LazyLock::new(|| Spec::new(Kind::Number).required().pixels());
static TRACK: LazyLock<Spec> = LazyLock::new(|| Spec::new(Kind::Number).tracks().pixels());

/// The value of an expression that is one string, number or boolean.
pub fn scalar(literal: &Literal) -> Option<Value> {
    match literal {
        Literal::Boolean(value) => Some(Value::Boolean(*value)),
        Literal::Number(value) => Some(Value::Number(*value)),
        Literal::Text(value) => Some(Value::Text(value.clone())),
        Literal::List(_)
        | Literal::Object(_)
        | Literal::Template
        | Literal::Handler(_)
        | Literal::Short
        | Literal::Fallback(..)
        | Literal::Other => None,
    }
}

/// Whether an attribute with this literal is edited part by part.
pub fn is_structured(spec: &Spec, literal: &Literal) -> bool {
    match literal {
        Literal::List(_) => matches!(spec.kind, Kind::Breakpoints | Kind::List) || spec.tracks,
        Literal::Object(_) => spec.kind == Kind::Breakpoints || is_named(spec, false),
        _ => false,
    }
}

/// Whether the parts of a literal have names, unlike the items of a list.
fn is_named(spec: &Spec, rule: bool) -> bool {
    match spec.kind {
        Kind::Style | Kind::Object => true,
        Kind::Breakpoints => rule,
        _ => false,
    }
}

/// What a step leads to. A rule has the properties of its list.
fn within<'s>(spec: &'s Spec, step: &Step) -> Option<&'s Spec> {
    match (step, spec.kind) {
        (Step::Name(name), _) => member_of(spec, name),
        (Step::Index(_), Kind::List) => spec.item.as_deref(),
        (Step::Index(_), Kind::Breakpoints) => Some(spec),
        (Step::Index(_), _) => Some(&TRACK),
    }
}

/// A property that a `below` rule, a style or an object can have.
fn member_of<'s>(spec: &'s Spec, name: &str) -> Option<&'s Spec> {
    if !is_named(spec, true) {
        return None;
    }
    if name == "width" && spec.kind == Kind::Breakpoints {
        return Some(&WIDTH);
    }
    let known = spec.fields.iter().find(|(n, _)| n == name);
    known.map(|(_, spec)| spec).or_else(|| {
        let rest = spec.rest.as_deref();
        rest.filter(|_| is_rest_name(name))
    })
}

/// Whether a member that `rest` is about can have this name. Digits would be the place in a list,
/// and a slash ends a name in a path.
fn is_rest_name(name: &str) -> bool {
    (1..=32).contains(&name.encode_utf16().count())
        && !name.contains(|c: char| c <= ' ' || c == '/')
        && !name.bytes().all(|b| b.is_ascii_digit())
        && name != "__proto__"
}

/// One of several objects, once the member that tells them apart has one of its values.
fn resolved<'s>(spec: &'s Spec, now: Option<&Value>) -> &'s Spec {
    let Some(variants) = &spec.variants else {
        return spec;
    };
    let mut cases = variants.cases.iter();
    cases
        .find(|(value, _)| Some(value) == now)
        .map_or(spec, |(_, own)| own)
}

/// The same for a value of the property.
fn resolved_for<'s>(spec: &'s Spec, members: &[(String, Value)]) -> &'s Spec {
    let now = spec.variants.as_ref().and_then(|variants| {
        let mut members = members.iter();
        members.find(|(name, _)| *name == variants.by)
    });
    resolved(spec, now.map(|(_, value)| value))
}

/// The same for what a file has.
fn resolved_at<'s>(spec: &'s Spec, parts: &[Part]) -> &'s Spec {
    let now = spec.variants.as_ref().and_then(|variants| {
        let mut parts = parts.iter();
        parts.find(|part| part.name.as_ref() == Some(&variants.by))
    });
    resolved(spec, now.and_then(|part| part.value.as_ref()))
}

/// The place of a member in the catalog.
fn order_of(spec: &Spec, name: &str) -> Option<usize> {
    if name == "width" && spec.kind == Kind::Breakpoints {
        return Some(0);
    }
    let place = spec.fields.iter().position(|(n, _)| n == name);
    place.map(|i| i + 1)
}

fn refused(refusal: Refusal) -> EditError {
    match refusal {
        Refusal::Value => EditError::InvalidValue,
        Refusal::Css(syntax) => EditError::InvalidCss(syntax),
        Refusal::Range => EditError::OutOfRange,
    }
}

/// `10px` as the number 10.
fn in_pixels(text: &str) -> Option<f64> {
    let digits = text.strip_suffix("px")?;
    let is_decimal = digits.contains(|c: char| c.is_ascii_digit())
        && (digits.chars()).all(|c| c.is_ascii_digit() || matches!(c, '.' | '+' | '-' | 'e' | 'E'));
    // CSS has no `1.`, but JavaScript reads it the same way.
    let body = digits.trim_start_matches(['+', '-']);
    let starts = body.starts_with(|c: char| c.is_ascii_digit() || c == '.');
    (is_decimal && starts).then(|| digits.parse().ok())?
}

/// The value the way it is written: `10px` is a number where a property takes numbers.
pub fn normal(spec: &Spec, value: &Value) -> Value {
    match value {
        Value::Text(text) if !spec.tracks && spec.unit.as_deref() == Some("px") => {
            in_pixels(text).map_or_else(|| value.clone(), Value::Number)
        }
        Value::List(rules) if spec.kind == Kind::Breakpoints => {
            Value::List(rules.iter().map(|rule| normal(spec, rule)).collect())
        }
        Value::List(items) if spec.kind == Kind::List => {
            Value::List(items.iter().map(|item| normal_item(spec, item)).collect())
        }
        Value::Record(Members(members)) if is_named(spec, true) => {
            let spec = resolved_for(spec, members);
            let member = |(name, value): &(String, Value)| {
                let value = member_of(spec, name)
                    .map_or_else(|| value.clone(), |member| normal(member, value));
                (name.clone(), value)
            };
            // JSON does not promise an order, so a new rule has the one of the catalog.
            let mut members: Vec<_> = members.iter().map(member).collect();
            members.sort_by_key(|(name, _)| order_of(spec, name).unwrap_or(usize::MAX));
            Value::Record(Members(members))
        }
        _ => value.clone(),
    }
}

fn normal_item(spec: &Spec, value: &Value) -> Value {
    normal(spec.item.as_deref().unwrap_or(spec), value)
}

/// Whether the property can hold the value, which may be a structure.
pub fn check(spec: &Spec, value: &Value, catalog: &Catalog) -> Result<(), EditError> {
    match value {
        Value::List(items) if spec.tracks || spec.kind == Kind::Breakpoints => {
            if items.is_empty() {
                return Err(EditError::InvalidValue);
            }
            items
                .iter()
                .try_for_each(|item| check_item(spec, item, catalog))
        }
        Value::Record(_) if spec.kind == Kind::Breakpoints => check_item(spec, value, catalog),
        Value::Record(Members(members)) if spec.kind == Kind::Style && !members.is_empty() => {
            check_members(spec, members, catalog)
        }
        Value::Record(Members(members)) if spec.kind == Kind::Object => {
            let spec = resolved_for(spec, members);
            // Without a variant it is none of the objects that the property takes.
            if spec.variants.is_some() {
                return Err(EditError::InvalidValue);
            }
            let has = |name: &String| members.iter().any(|(n, _)| n == name);
            if spec.partial || (spec.fields.iter()).any(|(name, spec)| spec.required && !has(name))
            {
                return Err(EditError::InvalidValue);
            }
            check_members(spec, members, catalog)
        }
        Value::List(items) if spec.kind == Kind::List => {
            (items.iter()).try_for_each(|item| check_item(spec, item, catalog))
        }
        Value::List(_) | Value::Record(_) => Err(EditError::InvalidValue),
        _ => spec.check(value, catalog).map_err(refused),
    }
}

/// The same for one rule or one track.
fn check_item(spec: &Spec, value: &Value, catalog: &Catalog) -> Result<(), EditError> {
    if let Some(item) = &spec.item {
        return check(item, value, catalog);
    }
    match value {
        Value::Text(_) | Value::Number(_) if spec.kind != Kind::Breakpoints => {
            check(&TRACK, value, catalog)
        }
        Value::Record(Members(members)) if spec.kind == Kind::Breakpoints => {
            if !members.iter().any(|(name, _)| name == "width") {
                return Err(EditError::InvalidValue);
            }
            check_members(spec, members, catalog)
        }
        _ => Err(EditError::InvalidValue),
    }
}

fn check_members(
    spec: &Spec,
    members: &[(String, Value)],
    catalog: &Catalog,
) -> Result<(), EditError> {
    members.iter().try_for_each(|(name, value)| {
        let spec = member_of(spec, name).ok_or(EditError::InvalidValue)?;
        check(spec, value, catalog)
    })
}

/// What a new attribute gets when a list is created by its first item.
pub fn first_part(spec: &Spec, value: &Value, catalog: &Catalog) -> Result<Value, EditError> {
    let value = normal_item(spec, value);
    check_item(spec, &value, catalog)?;
    Ok(if spec.kind == Kind::Breakpoints {
        value
    } else {
        Value::List(vec![value])
    })
}

/// The comma and the comment that end the line of an item.
fn trailing(source: &str, end: usize) -> (&str, &str) {
    let rest = after_on_line(source, end);
    let (comma, comment) = match rest.strip_prefix(',') {
        Some(rest) => (",", rest),
        None => ("", rest),
    };
    let comment = comment.strip_suffix('\r').unwrap_or(comment);
    let is_line = comment.trim_start_matches(BLANKS).starts_with("//");
    let comment = if is_line {
        comment
    } else {
        comment.trim_end_matches(BLANKS)
    };
    let body = comment.trim_start_matches(BLANKS);
    let is_comment = !comment.contains('\r')
        && (is_line || (body.starts_with("/*") && body.ends_with("*/") && body.len() > 3));
    if is_comment {
        (comma, comment)
    } else {
        ("", "")
    }
}

/// A literal with the property it belongs to.
#[derive(Clone, Copy)]
pub struct Structure<'d> {
    pub source: &'d str,
    pub catalog: &'d Catalog,
    pub lines: &'d Lines,
    pub spec: &'d Spec,
    pub range: Range,
    pub literal: &'d Literal,
}

/// The literal the last step of a path is in.
struct Holder<'d> {
    /// Of several objects it has the spec of the one that is there.
    inner: Structure<'d>,
    /// The spec of all of them.
    whole: &'d Spec,
    parts: Vec<Part>,
    /// Whether the parts are the members of a rule, which have names.
    rule: bool,
}

/// What a path leads to. The index is none for a member that a rule does not have.
type Found<'d> = (Option<usize>, Option<(Range, &'d Literal)>);

impl<'d> Structure<'d> {
    fn at(self, spec: &'d Spec, (range, literal): (Range, &'d Literal)) -> Self {
        Self {
            spec,
            range,
            literal,
            ..self
        }
    }

    fn locked(&self, range: Range) -> Part {
        Part {
            locked: Some(range.of(self.source).into()),
            line: Some(self.lines.at(range.start)),
            ..Part::default()
        }
    }

    /// Describes a literal. Whatever code computes in it is locked by itself.
    pub fn parts(&self) -> Vec<Part> {
        if is_named(self.spec, false) {
            return self.members(self.literal);
        }
        let items: Vec<(Range, &'d Literal)> = match self.literal {
            Literal::List(items) => items.iter().map(|(range, item)| (*range, item)).collect(),
            _ => vec![(self.range, self.literal)],
        };
        let part = |(range, item): (Range, &'d Literal)| {
            if self.spec.kind == Kind::Breakpoints {
                return match item {
                    Literal::Object(_) => Part {
                        parts: Some(self.members(item)),
                        ..Part::default()
                    },
                    _ => self.locked(range),
                };
            }
            if let Some(spec) = self.spec.item.as_deref() {
                let value = scalar(item).filter(|value| spec.accepts(value, self.catalog));
                if value.is_some() {
                    return Part {
                        value,
                        ..Part::default()
                    };
                }
                if is_structured(spec, item) {
                    return Part {
                        parts: Some(self.at(spec, (range, item)).parts()),
                        ..Part::default()
                    };
                }
                return self.locked(range);
            }
            match scalar(item) {
                Some(value)
                    if !matches!(value, Value::Boolean(_))
                        && TRACK.accepts(&value, self.catalog) =>
                {
                    Part {
                        value: Some(value),
                        ..Part::default()
                    }
                }
                _ => self.locked(range),
            }
        };
        items.into_iter().map(part).collect()
    }

    /// The members of a rule, a style or an object.
    fn members(&self, rule: &'d Literal) -> Vec<Part> {
        let parts = self.members_as(self.spec, rule);
        let own = resolved_at(self.spec, &parts);
        if self.spec.variants.is_none() || own.variants.is_some() {
            return parts;
        }
        // A member of another variant is still a value that can go away.
        let pairs = self.members_as(own, rule).into_iter().zip(parts);
        let choose = |(part, other): (Part, Part)| {
            let name = part.name.as_ref();
            if name.is_some_and(|name| member_of(own, name).is_some()) {
                part
            } else {
                other
            }
        };
        pairs.map(choose).collect()
    }

    fn members_as(&self, spec: &'d Spec, rule: &'d Literal) -> Vec<Part> {
        let Literal::Object(members) = rule else {
            return Vec::new();
        };
        let part = |member: &'d crate::parse::Member| {
            let mut lock = self.locked(member.range);
            lock.name.clone_from(&member.name);
            let Some(name) = &member.name else {
                return lock;
            };
            if members
                .iter()
                .filter(|m| m.name.as_ref() == Some(name))
                .count()
                > 1
            {
                lock.locked = Some("Duplicate property".into());
                return lock;
            }
            let Some((range, literal)) = &member.value else {
                return lock;
            };
            let mut found = Part {
                name: Some(name.clone()),
                ..Part::default()
            };
            if let Some(spec) = member_of(spec, name) {
                let value = scalar(literal).filter(|value| spec.accepts(value, self.catalog));
                if value.is_some() {
                    found.value = value;
                    return found;
                }
                if is_structured(spec, literal) {
                    found.parts = Some(self.at(spec, (*range, literal)).parts());
                    return found;
                }
            }
            Part {
                name: found.name,
                ..self.locked(*range)
            }
        };
        members.iter().map(part).collect()
    }

    /// Whether the value equals what the literal has. Refused when anything in it comes from code.
    pub fn equals(&self, value: &Value) -> Result<bool, EditError> {
        let parts = self.parts();
        if parts.iter().any(Part::has_lock) {
            return Err(EditError::LockedProperty);
        }
        if is_named(self.spec, false) {
            let all = Part {
                parts: Some(parts),
                ..Part::default()
            };
            return Ok(all.whole().as_ref() == Some(value));
        }
        let mut all = parts.iter().filter_map(Part::whole);
        Ok(match self.literal {
            Literal::Object(_) => all.next().as_ref() == Some(value),
            _ => Value::List(all.collect()) == *value,
        })
    }

    /// Follows a path up to its last step. A single rule counts as the first of a list.
    fn follow(self, path: &[Step]) -> Result<Holder<'d>, EditError> {
        let parts = self.parts();
        let mut holder = Holder {
            inner: Self {
                spec: resolved_at(self.spec, &parts),
                ..self
            },
            whole: self.spec,
            parts,
            rule: is_named(self.spec, false),
        };
        let steps = path.len().saturating_sub(1);
        for step in &path[..steps] {
            let (index, node) = holder.child(step)?;
            let part = index.map(|i| &holder.parts[i]);
            if part.is_some_and(|p| p.locked.is_some()) {
                return Err(EditError::LockedProperty);
            }
            let parts = part.and_then(|p| p.parts.clone());
            let (Some(parts), Some(node)) = (parts, node) else {
                return Err(EditError::InvalidPath);
            };
            let spec = within(holder.inner.spec, step).ok_or(EditError::InvalidPath)?;
            holder = Holder {
                inner: self.at(resolved_at(spec, &parts), node),
                whole: spec,
                parts,
                rule: is_named(spec, matches!(step, Step::Index(_))),
            };
        }
        Ok(holder)
    }

    /// Changes one part, or adds a member to a rule.
    pub fn set(self, path: &[Step], value: &Value) -> Result<Option<Change>, EditError> {
        let holder = self.follow(path)?;
        let step = path.last().ok_or(EditError::InvalidPath)?;
        let (index, node) = holder.child(step)?;
        let by = holder.whole.variants.as_ref().map(|variants| &variants.by);
        let turns = matches!(step, Step::Name(name) if Some(name) == by);
        let spec = if turns {
            holder.whole
        } else {
            holder.inner.spec
        };
        let value = &match step {
            Step::Name(name) => {
                let member = member_of(spec, name).ok_or(EditError::InvalidPath)?;
                let value = normal(member, value);
                check(member, &value, self.catalog)?;
                value
            }
            Step::Index(_) => {
                let value = normal_item(spec, value);
                check_item(spec, &value, self.catalog)?;
                value
            }
        };
        if turns && index.and_then(|i| holder.parts[i].value.as_ref()) != Some(value) {
            holder.check_turn(value)?;
        }
        let Some(part) = index.map(|i| &holder.parts[i]) else {
            let Step::Name(name) = step else {
                return Err(EditError::InvalidPath);
            };
            let order = |name: &str| order_of(spec, name);
            // After the last member that comes before it in the catalog.
            let own = order(name);
            let before = holder.parts.iter().rposition(|p| {
                let place = p.name.as_deref().and_then(order);
                place.is_some() && place < own
            });
            // Where any name can be, the order is up to whoever writes them.
            let before = before.filter(|_| spec.rest.is_none());
            let at = before.map_or(holder.parts.len(), |i| i + 1);
            let text = format!("{}: {}", print::name(name), print::nested(value));
            return Ok(Some(holder.inner.insert_item(at, &text)));
        };
        if part.has_lock() {
            return Err(EditError::LockedProperty);
        }
        if part.whole().as_ref() == Some(value) {
            return Ok(None);
        }
        let (range, literal) = node.ok_or(EditError::InvalidPath)?;
        let old = match literal {
            Literal::Text(old) if range.of(self.source).starts_with('\'') => {
                Some(('\'', old.as_str()))
            }
            _ => None,
        };
        Ok(Some(Change {
            range,
            text: print::literal(value, old),
        }))
    }

    /// Removes a member of a rule.
    pub fn unset(self, path: &[Step]) -> Result<Option<Change>, EditError> {
        let holder = self.follow(path)?;
        let Some(Step::Name(name)) = path.last() else {
            return Err(EditError::InvalidPath);
        };
        let (index, _) = holder.child(&Step::Name(name.clone()))?;
        let Some(index) = index else {
            return Ok(None);
        };
        if holder.parts[index].has_lock() {
            return Err(EditError::LockedProperty);
        }
        // One of another variant is not needed.
        if member_of(holder.inner.spec, name).is_some_and(|s| s.required) {
            return Err(EditError::RequiredProperty);
        }
        Ok(Some(holder.inner.remove_item(index)))
    }

    /// The list a command is about, or the property of a rule that does not have it yet.
    fn list(self, path: &[Step]) -> Result<Result<Self, &'d Spec>, EditError> {
        let Some(step) = path.last() else {
            if is_named(self.spec, false) {
                return Err(EditError::InvalidPath);
            }
            return Ok(Ok(self));
        };
        let holder = self.follow(path)?;
        let (index, node) = holder.child(step)?;
        let outer = holder.inner.spec;
        let spec = match step {
            Step::Index(_) if outer.kind != Kind::List => None,
            _ => within(outer, step),
        };
        let spec = spec
            .filter(|s| s.tracks || s.kind == Kind::List)
            .ok_or(EditError::InvalidPath)?;
        let Some(index) = index else {
            return Ok(Err(spec));
        };
        let part = &holder.parts[index];
        match (part.locked.is_some(), &part.parts, node) {
            (true, ..) => Err(EditError::LockedProperty),
            (_, Some(_), Some(node)) => Ok(Ok(self.at(spec, node))),
            _ => Err(EditError::InvalidPath),
        }
    }

    /// Adds a rule or a track, at the end without an index.
    pub fn insert(
        self,
        path: &[Step],
        index: Option<usize>,
        value: &Value,
    ) -> Result<Option<Change>, EditError> {
        let list = match self.list(path)? {
            Ok(list) => list,
            Err(spec) => {
                let value = &normal_item(spec, value);
                check_item(spec, value, self.catalog)?;
                if index.is_some_and(|i| i > 0) {
                    return Err(EditError::InvalidIndex);
                }
                return self.set(path, &Value::List(vec![value.clone()]));
            }
        };
        let value = &normal_item(list.spec, value);
        check_item(list.spec, value, self.catalog)?;
        let count = list.items().len();
        let at = index.unwrap_or(count);
        if at > count {
            return Err(EditError::InvalidIndex);
        }
        let text = print::nested(value);
        if matches!(list.literal, Literal::List(_)) {
            return Ok(Some(list.insert_item(at, &text)));
        }
        // One rule without an array becomes two rules with one.
        let old = list.range.of(self.source);
        Ok(Some(Change {
            range: list.range,
            text: if at > 0 {
                format!("[{old}, {text}]")
            } else {
                format!("[{text}, {old}]")
            },
        }))
    }

    /// Removes a rule or a track. Without a change, the property has nothing left.
    pub fn remove(self, path: &[Step], index: usize) -> Result<Option<Change>, EditError> {
        let list = self.list(path)?.map_err(|_| EditError::InvalidPath)?;
        let parts = list.parts();
        let part = parts.get(index).ok_or(EditError::InvalidIndex)?;
        if part.has_lock() {
            return Err(EditError::LockedProperty);
        }
        if parts.len() > 1 || list.spec.kind == Kind::List {
            return Ok(Some(list.remove_item(index)));
        }
        if path.is_empty() {
            Ok(None)
        } else {
            self.unset(path)
        }
    }

    /// Puts an item at another index. What code computes in it comes along.
    pub fn shift(
        self,
        path: &[Step],
        index: usize,
        to: usize,
    ) -> Result<Option<Change>, EditError> {
        let list = self.list(path)?.map_err(|_| EditError::InvalidPath)?;
        if !matches!(list.literal, Literal::List(_)) {
            return Err(EditError::InvalidPath);
        }
        let items = list.items();
        if index >= items.len() || to >= items.len() {
            return Err(EditError::InvalidIndex);
        }
        if index == to {
            return Ok(None);
        }
        let source = self.source;
        let places = &items[index.min(to)..=index.max(to)];
        // The comment goes with the item, and the comma does not.
        let ends: Vec<(&str, &str)> = (places.iter())
            .map(|item| {
                let comma = if source[item.end..].starts_with(',') {
                    ","
                } else {
                    ""
                };
                let on_line = starts_line(source, item.start);
                let comment = if on_line {
                    trailing(source, item.end).1
                } else {
                    ""
                };
                (comma, comment)
            })
            .collect();
        let end_of = |i: usize| places[i].end + ends[i].0.len() + ends[i].1.len();
        let mut texts: Vec<(&str, &str)> = (places.iter().zip(&ends))
            .map(|(item, (_, comment))| (item.of(source), *comment))
            .collect();
        if index < to {
            texts.rotate_left(1);
        } else {
            texts.rotate_right(1);
        }
        // The commas and line breaks stay where they are.
        let mut text = String::new();
        for (i, (item, comment)) in texts.iter().enumerate() {
            let gap = (places.get(i + 1)).map_or("", |next| &source[end_of(i)..next.start]);
            text.extend([*item, ends[i].0, *comment, gap]);
        }
        Ok(Some(Change {
            range: Range {
                start: places[0].start,
                end: end_of(places.len() - 1),
            },
            text,
        }))
    }

    /// The ranges of the items of an array or the members of an object. An object where a list is
    /// expected is its only item.
    fn items(&self) -> Vec<Range> {
        match self.literal {
            Literal::List(items) => items.iter().map(|(range, _)| *range).collect(),
            _ => vec![self.range],
        }
    }

    fn slots(&self) -> Vec<Range> {
        match self.literal {
            Literal::Object(members) => members.iter().map(|m| m.range).collect(),
            _ => self.items(),
        }
    }

    /// Adds an item after `index - 1`, following how the items around it are laid out.
    fn insert_item(&self, index: usize, text: &str) -> Change {
        let source = self.source;
        let slots = self.slots();
        let Some(near) = slots.get(index.saturating_sub(1)) else {
            let pad = match self.literal {
                Literal::Object(_) => " ",
                _ => "",
            };
            return Change {
                range: Range {
                    start: self.range.start + 1,
                    end: self.range.end - 1,
                },
                text: format!("{pad}{text}{pad}"),
            };
        };
        let own_line = starts_line(source, near.start);
        let gap = if own_line {
            format!("{}{}", newline(source), indent_of(source, near.start))
        } else {
            " ".into()
        };
        if index == 0 {
            return Change::insert(near.start, format!("{text},{gap}"));
        }
        // A comment at the end of the line stays with the item it is about.
        let (comma, comment) = trailing(source, near.end);
        if !own_line || comment.is_empty() {
            return Change::insert(near.end, format!(",{gap}{text}"));
        }
        Change {
            range: Range {
                start: near.end,
                end: near.end + comma.len() + comment.len(),
            },
            text: format!(",{comment}{gap}{text}{comma}"),
        }
    }

    fn remove_item(&self, index: usize) -> Change {
        let source = self.source;
        let slots = self.slots();
        let Range { start, end } = slots[index];
        let between = |start, end| Range { start, end }.of(source);
        let commented = |text: &str| text.contains("//") || text.contains("/*");
        let cut = |start, end| Change {
            range: Range { start, end },
            text: String::new(),
        };
        // Nothing is left between the brackets.
        let (first, last) = (self.range.start + 1, self.range.end - 1);
        if slots.len() == 1 && !commented(between(first, start)) && !commented(between(end, last)) {
            return cut(first, last);
        }
        // A comment at the end of the line goes with the item it is about.
        if starts_line(source, start) && !trailing(source, end).1.is_empty() {
            return cut(
                start - indent_of(source, start).len(),
                source.len().min(end + after_on_line(source, end).len() + 1),
            );
        }
        // A comment between them belongs to the item in front.
        if let Some(previous) = index.checked_sub(1).map(|i| slots[i].end)
            && !commented(between(previous, start))
        {
            return cut(previous, end);
        }
        if let Some(next) = slots.get(index + 1)
            && !commented(between(end, next.start))
        {
            return cut(start, next.start);
        }
        let rest = &source[end..];
        let after = rest.trim_start_matches(is_space);
        let comma = if after.starts_with(',') {
            rest.len() - after.len() + 1
        } else {
            0
        };
        let line = after_on_line(source, end + comma);
        // Take the line as well when nothing is left on it.
        if starts_line(source, start) && is_blank(line) {
            return cut(
                start - indent_of(source, start).len(),
                source.len().min(end + comma + line.len() + 1),
            );
        }
        cut(start, end + comma)
    }
}

impl<'d> Holder<'d> {
    /// Refuses unless an object is still one of those that the property takes once the member that
    /// tells them apart has another value.
    fn check_turn(&self, value: &Value) -> Result<(), EditError> {
        let own = resolved(self.whole, Some(value));
        let Some(variants) = (self.whole.variants.as_ref()).filter(|_| own.variants.is_none())
        else {
            return Err(EditError::InvalidValue);
        };
        let is_other = |part: &&Part| part.name.as_ref() != Some(&variants.by);
        let others: Vec<&Part> = self.parts.iter().filter(is_other).collect();
        // Nobody knows whether code fits.
        if others.iter().any(|part| part.has_lock()) {
            return Err(EditError::LockedProperty);
        }
        for part in &others {
            let member = part.name.as_ref().and_then(|name| member_of(own, name));
            let value = part.whole().ok_or(EditError::InvalidValue)?;
            check(
                member.ok_or(EditError::InvalidValue)?,
                &value,
                self.inner.catalog,
            )?;
        }
        let is_missing = |(name, spec): &(String, Spec)| {
            spec.required
                && *name != variants.by
                && !others.iter().any(|part| part.name.as_ref() == Some(name))
        };
        if own.fields.iter().any(is_missing) {
            return Err(EditError::InvalidValue);
        }
        Ok(())
    }

    fn child(&self, step: &Step) -> Result<Found<'d>, EditError> {
        match (step, self.rule) {
            (Step::Name(name), true) => {
                (member_of(self.inner.spec, name).or_else(|| member_of(self.whole, name)))
                    .ok_or(EditError::InvalidPath)?;
                let index = (self.parts.iter()).position(|p| p.name.as_ref() == Some(name));
                let node = match (index, self.inner.literal) {
                    (Some(index), Literal::Object(members)) => members[index]
                        .value
                        .as_ref()
                        .map(|(range, value)| (*range, value)),
                    _ => None,
                };
                Ok((index, node))
            }
            (Step::Index(index), false) if *index < self.parts.len() => {
                let node = match self.inner.literal {
                    Literal::List(items) => (items[*index].0, &items[*index].1),
                    literal => (self.inner.range, literal),
                };
                Ok((Some(*index), Some(node)))
            }
            _ => Err(EditError::InvalidPath),
        }
    }
}
