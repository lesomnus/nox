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
        Literal::List(_) | Literal::Object(_) | Literal::Template | Literal::Other => None,
    }
}

/// Whether an attribute with this literal is edited part by part.
pub fn is_structured(spec: &Spec, literal: &Literal) -> bool {
    match literal {
        Literal::List(_) => spec.kind == Kind::Breakpoints || spec.tracks,
        Literal::Object(_) => matches!(spec.kind, Kind::Breakpoints | Kind::Style),
        _ => false,
    }
}

/// A property that a `below` rule or a style can have.
fn member_of<'s>(spec: &'s Spec, name: &str) -> Option<&'s Spec> {
    if !matches!(spec.kind, Kind::Breakpoints | Kind::Style) {
        return None;
    }
    if name == "width" && spec.kind == Kind::Breakpoints {
        return Some(&WIDTH);
    }
    spec.fields
        .iter()
        .find(|(n, _)| n == name)
        .map(|(_, spec)| spec)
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
        Value::Record(Members(members)) if matches!(spec.kind, Kind::Breakpoints | Kind::Style) => {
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
        Value::List(_) | Value::Record(_) => Err(EditError::InvalidValue),
        _ => spec.check(value, catalog).map_err(refused),
    }
}

/// The same for one rule or one track.
fn check_item(spec: &Spec, value: &Value, catalog: &Catalog) -> Result<(), EditError> {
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
    let value = normal(spec, value);
    check_item(spec, &value, catalog)?;
    Ok(if spec.kind == Kind::Breakpoints {
        value
    } else {
        Value::List(vec![value])
    })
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
    inner: Structure<'d>,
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
        if self.spec.kind == Kind::Style {
            return self.members(self.literal);
        }
        let items: Vec<(Range, &Literal)> = match self.literal {
            Literal::List(items) => items.iter().map(|(range, item)| (*range, item)).collect(),
            _ => vec![(self.range, self.literal)],
        };
        let part = |(range, item): (Range, &Literal)| {
            if self.spec.kind == Kind::Breakpoints {
                return match item {
                    Literal::Object(_) => Part {
                        parts: Some(self.members(item)),
                        ..Part::default()
                    },
                    _ => self.locked(range),
                };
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

    /// The members of a rule or a style.
    fn members(&self, rule: &Literal) -> Vec<Part> {
        let Literal::Object(members) = rule else {
            return Vec::new();
        };
        let part = |member: &crate::parse::Member| {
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
            if let Some(spec) = member_of(self.spec, name) {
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
        if self.spec.kind == Kind::Style {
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
        let mut holder = Holder {
            parts: self.parts(),
            inner: self,
            rule: self.spec.kind == Kind::Style,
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
            let spec = match step {
                Step::Name(name) => {
                    member_of(holder.inner.spec, name).ok_or(EditError::InvalidPath)?
                }
                Step::Index(_) => holder.inner.spec,
            };
            holder = Holder {
                inner: self.at(spec, node),
                parts,
                rule: matches!(step, Step::Index(_)),
            };
        }
        Ok(holder)
    }

    /// Changes one part, or adds a member to a rule.
    pub fn set(self, path: &[Step], value: &Value) -> Result<Option<Change>, EditError> {
        let holder = self.follow(path)?;
        let step = path.last().ok_or(EditError::InvalidPath)?;
        let (index, node) = holder.child(step)?;
        let spec = holder.inner.spec;
        let value = &match step {
            Step::Name(name) => {
                let member = member_of(spec, name).ok_or(EditError::InvalidPath)?;
                let value = normal(member, value);
                check(member, &value, self.catalog)?;
                value
            }
            Step::Index(_) => {
                let value = normal(spec, value);
                check_item(spec, &value, self.catalog)?;
                value
            }
        };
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
            let at = before.map_or(holder.parts.len(), |i| i + 1);
            let text = format!("{name}: {}", print::nested(value));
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
        if member_of(holder.inner.spec, name).is_some_and(|s| s.required) {
            return Err(EditError::RequiredProperty);
        }
        Ok(Some(holder.inner.remove_item(index)))
    }

    /// The list a command is about, or the property of a rule that does not have it yet.
    fn list(self, path: &[Step]) -> Result<Result<Self, &'d Spec>, EditError> {
        let Some(step) = path.last() else {
            if self.spec.kind == Kind::Style {
                return Err(EditError::InvalidPath);
            }
            return Ok(Ok(self));
        };
        let holder = self.follow(path)?;
        let (index, node) = holder.child(step)?;
        let spec = match step {
            Step::Name(name) => member_of(holder.inner.spec, name),
            Step::Index(_) => None,
        };
        let spec = spec.filter(|s| s.tracks).ok_or(EditError::InvalidPath)?;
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
                let value = &normal(spec, value);
                check_item(spec, value, self.catalog)?;
                if index.is_some_and(|i| i > 0) {
                    return Err(EditError::InvalidIndex);
                }
                return self.set(path, &Value::List(vec![value.clone()]));
            }
        };
        let value = &normal(list.spec, value);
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
        if parts.len() > 1 {
            return Ok(Some(list.remove_item(index)));
        }
        if path.is_empty() {
            Ok(None)
        } else {
            self.unset(path)
        }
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
        let rest = after_on_line(source, near.end);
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
        if !own_line || !is_comment {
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
    fn child(&self, step: &Step) -> Result<Found<'d>, EditError> {
        match (step, self.rule) {
            (Step::Name(name), true) => {
                member_of(self.inner.spec, name).ok_or(EditError::InvalidPath)?;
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
