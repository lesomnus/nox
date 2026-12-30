//! Reads one CSS value closely enough to refuse what a browser would ignore. The TypeScript engine
//! has the same grammar in `css.ts`.

use serde::Deserialize;

/// What a property takes as a string.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Syntax {
    Length,
    Color,
    Background,
    Border,
    Ratio,
    Tracks,
    /// Tracks in `fr` and nothing else.
    Fractions,
}

impl Syntax {
    /// What to type instead.
    pub fn hint(self) -> &'static str {
        match self {
            Self::Length => "Use a length such as 12px, 50% or calc(100% - 8px).",
            Self::Color => "Use a color such as #1a73e8, rgb(26 115 232) or var(--name).",
            Self::Background => "Use a color such as #1a73e8, or a gradient.",
            Self::Border => "Use a border such as 1px solid #1a73e8.",
            Self::Ratio => "Use a ratio such as 16 / 9.",
            Self::Tracks => "Use tracks such as 1fr 2fr, 240px or minmax(0, 1fr).",
            Self::Fractions => "Use shares of the width such as 2fr 3fr.",
        }
    }
}

#[derive(Debug)]
enum Token<'a> {
    Number(f64, &'a str),
    Word(&'a str),
    Hash(&'a str),
    /// The name is empty for parentheses.
    Function(&'a str, Vec<Node<'a>>),
    List(Vec<Node<'a>>),
    Operator(char),
    Text,
}
use Token::{Function, Number, Operator, Word};

#[derive(Debug)]
struct Node<'a> {
    token: Token<'a>,
    /// Whether white space comes before it.
    gap: bool,
}

/// The length of a decimal number at the start of the text.
fn number_length(text: &str) -> usize {
    let bytes = text.as_bytes();
    let digits = |from: usize| {
        let rest = bytes.get(from..).unwrap_or_default();
        rest.iter().take_while(|b| b.is_ascii_digit()).count()
    };
    let sign = usize::from(text.starts_with(['+', '-']));
    let whole = digits(sign);
    let mut end = sign + whole;
    if bytes.get(end) == Some(&b'.') {
        let fraction = digits(end + 1);
        if whole + fraction == 0 {
            return 0;
        }
        end += 1 + fraction;
    } else if whole == 0 {
        return 0;
    }
    if matches!(bytes.get(end), Some(b'e' | b'E')) {
        let sign = usize::from(matches!(bytes.get(end + 1), Some(b'+' | b'-')));
        let exponent = digits(end + 1 + sign);
        if exponent > 0 {
            end += 1 + sign + exponent;
        }
    }
    end
}

/// The length of an identifier at the start of the text, or 0.
fn word_length(text: &str) -> usize {
    let start = if text.starts_with("--") {
        2
    } else {
        let sign = usize::from(text.starts_with('-'));
        match text[sign..].chars().next() {
            Some(c) if c.is_ascii_alphabetic() || c == '_' || !c.is_ascii() => sign + c.len_utf8(),
            _ => return 0,
        }
    };
    let rest = &text[start..];
    let is_part = |c: char| c.is_ascii_alphanumeric() || matches!(c, '_' | '-') || !c.is_ascii();
    start + rest.len() - rest.trim_start_matches(is_part).len()
}

struct Reader<'a> {
    rest: &'a str,
}

impl<'a> Reader<'a> {
    fn take(&mut self, length: usize) -> &'a str {
        let (taken, rest) = self.rest.split_at(length);
        self.rest = rest;
        taken
    }

    /// The parts of a value, up to `end` or to the end of the text.
    fn nodes(&mut self, end: Option<char>) -> Option<Vec<Node<'a>>> {
        let mut found: Vec<Node> = Vec::new();
        loop {
            let trimmed = self.rest.trim_start_matches(' ');
            let gap = trimmed.len() < self.rest.len();
            self.rest = trimmed;
            let Some(next) = self.rest.chars().next() else {
                return end.is_none().then_some(found);
            };
            if Some(next) == end {
                self.take(next.len_utf8());
                return Some(found);
            }
            let token = self.token()?;
            // Two values need something between them.
            if !gap
                && !matches!(token, Operator(_))
                && found
                    .last()
                    .is_some_and(|l| !matches!(l.token, Operator(_)))
            {
                return None;
            }
            found.push(Node { token, gap });
        }
    }

    fn token(&mut self) -> Option<Token<'a>> {
        let digits = number_length(self.rest);
        if digits > 0 {
            let number = self.take(digits).parse().ok()?;
            let letters = self
                .rest
                .trim_start_matches(|c: char| c.is_ascii_alphabetic());
            let unit = match self.rest.len() - letters.len() {
                0 => usize::from(self.rest.starts_with('%')),
                length => length,
            };
            return Some(Number(number, self.take(unit)));
        }
        let length = word_length(self.rest);
        let called = self.rest[length..].starts_with('(');
        if called && &self.rest[..length] == "url" {
            let end = self.rest.find(')')?;
            if end <= 4 {
                return None;
            }
            self.take(end + 1);
            return Some(Function("url", Vec::new()));
        }
        if called {
            let name = self.take(length);
            self.take(1);
            return Some(Function(name, self.nodes(Some(')'))?));
        }
        if length > 0 {
            return Some(Word(self.take(length)));
        }
        let first = self.rest.chars().next()?;
        match first {
            '[' => {
                self.take(1);
                Some(Token::List(self.nodes(Some(']'))?))
            }
            '#' => {
                self.take(1);
                let after = self
                    .rest
                    .trim_start_matches(|c: char| c.is_ascii_alphanumeric());
                let length = self.rest.len() - after.len();
                Some(Token::Hash(self.take(length)))
            }
            '"' | '\'' => {
                let end = self.rest[1..].find(first)? + 1;
                self.take(end + 1);
                Some(Token::Text)
            }
            ',' | '/' | '*' | '+' | '-' => {
                self.take(1);
                Some(Operator(first))
            }
            _ => None,
        }
    }
}

const EVERYWHERE: &str = "inherit initial unset revert revert-layer";
const SIZES: &str = "auto none min-content max-content fit-content stretch";
const UNITS: &str = "px rem em ch ex cap ic lh rlh vw vh vi vb vmin vmax svw svh svi svb svmin svmax lvw lvh lvi lvb lvmin lvmax dvw dvh dvi dvb dvmin dvmax cqw cqh cqi cqb cqmin cqmax pt pc in cm mm Q";
const LINE_STYLES: &str = "none hidden solid dashed dotted double groove ridge inset outset";
const COLOR_FUNCTIONS: &str = "rgb rgba hsl hsla hwb lab lch oklab oklch color";
const IMAGES: &str = "url image-set cross-fade linear-gradient radial-gradient conic-gradient repeating-linear-gradient repeating-radial-gradient repeating-conic-gradient";
const LAYER_WORDS: &str = "none center left right top bottom no-repeat repeat repeat-x repeat-y space round cover contain auto fixed scroll local border-box padding-box content-box";
const TRACK_WORDS: &str = "auto min-content max-content";
const ANGLES: [&str; 6] = ["", "%", "deg", "rad", "grad", "turn"];

fn listed(words: &str, word: &str) -> bool {
    words.split(' ').any(|w| w == word)
}

fn split<'n, 'a>(nodes: &'n [Node<'a>], operator: char) -> Vec<&'n [Node<'a>]> {
    nodes
        .split(|n| matches!(n.token, Operator(o) if o == operator))
        .collect()
}

/// The only node of a group.
fn only<'n, 'a>(nodes: &'n [Node<'a>]) -> Option<&'n Node<'a>> {
    match nodes {
        [node] => Some(node),
        _ => None,
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Quantity {
    Number,
    Length,
    Any,
}

/// What a calculation results in, or nothing if it makes no sense.
fn sum(nodes: &[Node]) -> Option<Quantity> {
    let mut at = 0;
    let mut result = product(nodes, &mut at)?;
    while let Some(operator) = nodes.get(at) {
        at += 1;
        // `8px -4px` is two values. The operator needs space around it.
        let spaced = operator.gap && nodes.get(at).is_some_and(|n| n.gap);
        if !matches!(operator.token, Operator('+' | '-')) || !spaced {
            return None;
        }
        result = both(result, product(nodes, &mut at)?)?;
    }
    Some(result)
}

/// The quantity of two that have to be the same.
fn both(a: Quantity, b: Quantity) -> Option<Quantity> {
    match (a, b) {
        (Quantity::Any, other) | (other, Quantity::Any) => Some(other),
        _ => (a == b).then_some(a),
    }
}

fn product(nodes: &[Node], at: &mut usize) -> Option<Quantity> {
    let mut left = nodes.get(*at)?.quantity()?;
    *at += 1;
    while let Some(Operator(operator @ ('*' | '/'))) = nodes.get(*at).map(|n| &n.token) {
        let right = nodes.get(*at + 1)?.quantity()?;
        *at += 2;
        if *operator == '/' {
            if right == Quantity::Length || matches!(nodes[*at - 1].token, Number(0.0, _)) {
                return None;
            }
        } else if left == Quantity::Length && right == Quantity::Length {
            return None;
        } else if left == Quantity::Number || right == Quantity::Length {
            left = right;
        }
    }
    Some(left)
}

impl Node<'_> {
    fn is_word(&self, words: &str) -> bool {
        matches!(self.token, Word(word) if listed(words, word))
    }

    /// `var(--name)` or `env(name)`, with an optional fallback. It can stand for anything.
    fn is_variable(&self) -> bool {
        let Function(function @ ("var" | "env"), inner) = &self.token else {
            return false;
        };
        let named = matches!(
            inner.first().map(|n| &n.token),
            Some(Word(name)) if *function == "env" || (name.starts_with("--") && name.len() > 2)
        );
        named
            && inner
                .get(1)
                .is_none_or(|n| matches!(n.token, Operator(',')))
    }

    fn quantity(&self) -> Option<Quantity> {
        match &self.token {
            Number(_, "") => Some(Quantity::Number),
            Number(_, unit) => (*unit == "%" || listed(UNITS, unit)).then_some(Quantity::Length),
            Word("pi" | "e" | "infinity") => Some(Quantity::Number),
            Function(..) if self.is_variable() => Some(Quantity::Any),
            Function("" | "calc", inner) => sum(inner),
            Function(name @ ("min" | "max" | "clamp"), inner) => {
                let parts = split(inner, ',');
                if *name == "clamp" && parts.len() != 3 {
                    return None;
                }
                (parts.into_iter()).try_fold(Quantity::Any, |all, part| both(all, sum(part)?))
            }
            _ => None,
        }
    }

    fn is_length(&self, words: &str) -> bool {
        match &self.token {
            Word(word) => listed(words, word),
            Number(number, "") => *number == 0.0,
            Function("fit-content", inner) => {
                listed(words, "fit-content") && only(inner).is_some_and(|n| n.is_length(""))
            }
            _ => matches!(self.quantity(), Some(Quantity::Length | Quantity::Any)),
        }
    }

    fn is_color(&self, colors: &[String]) -> bool {
        let is_color = |n: &Node| n.is_color(colors);
        let (name, inner) = match &self.token {
            Token::Hash(digits) => {
                return matches!(digits.len(), 3 | 4 | 6 | 8)
                    && digits.bytes().all(|b| b.is_ascii_hexdigit());
            }
            Word(word) => return colors.contains(&word.to_ascii_lowercase()),
            Function(..) if self.is_variable() => return true,
            Function(name, inner) => (*name, inner),
            _ => return false,
        };
        let parts = split(inner, ',');
        if name == "light-dark" {
            return parts.len() == 2 && parts.iter().all(|p| only(p).is_some_and(is_color));
        }
        if name == "color-mix" {
            return parts.len() == 3
                && parts[0].first().is_some_and(|n| n.is_word("in"))
                && parts[1..]
                    .iter()
                    .all(|p| p.len() < 3 && p.iter().any(is_color));
        }
        if !listed(COLOR_FUNCTIONS, name) {
            return false;
        }
        let values: Vec<&Node> =
            (inner.iter().filter(|n| !matches!(n.token, Operator(_)))).collect();
        let is_channel = |n: &&Node| match n.token {
            Number(_, unit) => ANGLES.contains(&unit),
            _ => n.is_word("none") || n.quantity().is_some(),
        };
        // A variable can hold several channels.
        if values.iter().any(|n| n.is_variable()) {
            return true;
        }
        // `rgb(from red r g b)` and `color(display-p3 1 0 0)` have names in them.
        match values.first().map(|n| &n.token) {
            Some(Word("from")) => values.len() > 4 && is_color(values[1]),
            Some(Word(word)) if *word != "none" => {
                name == "color" && values.len() >= 4 && values[1..].iter().all(is_channel)
            }
            _ => name != "color" && matches!(values.len(), 3 | 4) && values.iter().all(is_channel),
        }
    }

    fn is_breadth(&self) -> bool {
        self.is_length(TRACK_WORDS) || matches!(self.token, Number(number, "fr") if number >= 0.0)
    }

    fn is_positive(&self) -> bool {
        match self.token {
            Number(number, unit) => unit.is_empty() && number > 0.0,
            _ => matches!(self.quantity(), Some(Quantity::Number | Quantity::Any)),
        }
    }
}

fn is_background(nodes: &[Node], colors: &[String]) -> bool {
    split(nodes, ',').iter().all(|layer| {
        let shows = |n: &Node| {
            n.is_color(colors)
                || n.is_word("none")
                || matches!(n.token, Function(name, _) if listed(IMAGES, name))
        };
        layer.iter().any(shows)
            && layer.iter().all(|n| {
                n.is_color(colors)
                    || matches!(&n.token, Function(name, inner)
                        if listed(IMAGES, name) && (*name == "url" || !inner.is_empty()))
                    || n.is_word(LAYER_WORDS)
                    || matches!(n.token, Operator('/'))
                    || n.is_length("")
            })
    })
}

fn is_border(nodes: &[Node], colors: &[String]) -> bool {
    let (mut widths, mut styles) = (0, 0);
    for node in nodes {
        if node.is_word(LINE_STYLES) {
            styles += 1;
        } else if !node.is_variable() && node.is_length("thin medium thick") {
            widths += 1;
        } else if !node.is_color(colors) {
            // A variable counts as a color but can stand for any of them.
            return false;
        }
    }
    nodes.len() <= 3 && widths <= 1 && styles <= 1
}

fn is_ratio(nodes: &[Node]) -> bool {
    let numbers = match nodes.split_first() {
        Some((first, rest)) if first.is_word("auto") => rest,
        _ => nodes,
    };
    match numbers {
        [] => true,
        [only] => only.is_positive(),
        [width, by, height] => {
            width.is_positive() && matches!(by.token, Operator('/')) && height.is_positive()
        }
        _ => false,
    }
}

fn is_tracks(nodes: &[Node]) -> bool {
    let is_list = |n: &Node| matches!(n.token, Token::List(_));
    nodes.iter().any(|n| !is_list(n))
        && nodes.iter().all(|node| match &node.token {
            Token::List(names) => names.iter().all(|n| matches!(n.token, Word(_))),
            Function("fit-content", inner) => only(inner).is_some_and(|n| n.is_length("")),
            Function("minmax", inner) => {
                let parts = split(inner, ',');
                parts.len() == 2 && parts.iter().all(|p| only(p).is_some_and(Node::is_breadth))
            }
            Function("repeat", inner) => {
                let parts = split(inner, ',');
                let [count, tracks] = parts.as_slice() else {
                    return false;
                };
                let counts = only(count).is_some_and(|n| {
                    n.is_word("auto-fill auto-fit")
                        || n.is_variable()
                        || matches!(n.token, Number(number, "")
                            if number >= 1.0 && number.fract() == 0.0)
                });
                counts && is_tracks(tracks)
            }
            _ => node.is_breadth(),
        })
}

/// `2fr` or `1.5fr`, without a sign or an exponent.
fn is_fraction(part: &str) -> bool {
    let Some(number) = part.strip_suffix("fr") else {
        return false;
    };
    let is_digits = |text: &str| !text.is_empty() && text.bytes().all(|b| b.is_ascii_digit());
    let is_plain = match number.split_once('.') {
        Some((whole, fraction)) => is_digits(whole) && is_digits(fraction),
        None => is_digits(number),
    };
    is_plain && number.parse::<f64>().is_ok_and(|n| n > 0.0)
}

/// The largest number an edit writes, far beyond any screen.
pub const LARGEST: f64 = 100_000.0;

/// Whether CSS has a number no layout can mean, such as `1e9px`.
pub fn is_extreme(text: &str) -> bool {
    fn has_extreme(nodes: &[Node]) -> bool {
        nodes.iter().any(|n| match &n.token {
            Number(number, _) => number.abs() > LARGEST,
            Function(_, inner) | Token::List(inner) => has_extreme(inner),
            _ => false,
        })
    }
    (Reader { rest: text }.nodes(None)).is_some_and(|nodes| has_extreme(&nodes))
}

/// Whether a browser would accept the text for a property with this syntax.
pub fn is_css(
    text: &str,
    syntax: Syntax,
    values: Option<usize>,
    signed: bool,
    colors: &[String],
) -> bool {
    // `SectionGroup` reads these itself, so not even `inherit` is one.
    if syntax == Syntax::Fractions {
        let mut parts = text.split(' ').filter(|part| !part.is_empty());
        return parts.all(is_fraction);
    }
    let Some(nodes) = Reader { rest: text }.nodes(None) else {
        return false;
    };
    if !signed
        && matches!(syntax, Syntax::Length | Syntax::Tracks)
        && (nodes.iter()).any(|n| matches!(n.token, Number(number, _) if number < 0.0))
    {
        return false;
    }
    let sole = only(&nodes);
    if nodes.is_empty() || sole.is_some_and(|n| n.is_word(EVERYWHERE)) {
        return !nodes.is_empty();
    }
    match syntax {
        Syntax::Length => {
            // What takes several lengths, or says that it takes one, is no size.
            let words = match values {
                None => SIZES,
                Some(_) if signed => "auto",
                Some(_) => "",
            };
            // A length without a unit is a number, not text.
            !sole.is_some_and(|n| matches!(n.token, Number(_, "")))
                && nodes.len() <= values.unwrap_or(1)
                && nodes.iter().all(|n| n.is_length(words))
        }
        Syntax::Color => sole.is_some_and(|n| n.is_color(colors)),
        Syntax::Background => is_background(&nodes, colors),
        Syntax::Border => is_border(&nodes, colors),
        Syntax::Ratio => is_ratio(&nodes),
        Syntax::Tracks => {
            sole.is_some_and(|n| n.is_word("none"))
                || if nodes[0].is_word("subgrid") {
                    nodes[1..].iter().all(|n| matches!(n.token, Token::List(_)))
                } else {
                    is_tracks(&nodes)
                }
        }
        Syntax::Fractions => false,
    }
}
