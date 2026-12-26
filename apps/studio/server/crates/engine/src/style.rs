//! How new code is written: the settings of Prettier that the project has. What it does not say
//! follows the code around it. The TypeScript engine has the same rules in `style.ts`.

use std::collections::HashMap;

use serde::Deserialize;

use crate::edit::{BLANKS, Change, step, unit_of};
use crate::parse::{Arrow, MemberName, Parsed, Range};
use crate::print::quote_for;
use crate::text::is_wide;

/// The settings that decide about what an edit writes, under the names of Prettier.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Format {
    print_width: Option<usize>,
    tab_width: Option<usize>,
    use_tabs: Option<bool>,
    semi: Option<bool>,
    single_quote: Option<bool>,
    jsx_single_quote: Option<bool>,
    trailing_comma: Option<String>,
    bracket_spacing: Option<bool>,
    bracket_same_line: bool,
    single_attribute_per_line: bool,
    arrow_parens: Option<Parens>,
    object_wrap: Option<Wrap>,
    quote_props: Option<Names>,
}

/// Whether the only parameter of a function has parentheses.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Parens {
    Always,
    Avoid,
}

/// Whether an object stays on lines of its own after its brace is on one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Wrap {
    Preserve,
    Collapse,
}

/// Which members of an object have quotes around their names.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
enum Names {
    AsNeeded,
    Consistent,
    Preserve,
}

/// The settings of a project, which can have others for some of its files.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct Formats {
    #[serde(default)]
    default: Format,
    /// By the path of a file, relative to the root of the project.
    #[serde(default)]
    files: HashMap<String, Format>,
}

impl Formats {
    pub fn of(&self, file: &str) -> Style {
        Style::new(self.files.get(file).unwrap_or(&self.default))
    }
}

const SPACES: &str = "                ";

#[derive(Debug, Clone, Copy)]
pub struct Style {
    /// The columns of a line.
    pub width: usize,
    /// What a tab counts as.
    tab: usize,
    /// One more level of indentation.
    unit: Option<&'static str>,
    /// After the last item of a list with lines of its own.
    pub comma: &'static str,
    /// The same after the last argument of a call.
    pub last: &'static str,
    /// Inside the braces of an object.
    pub pad: &'static str,
    /// Whether statements end with a semicolon.
    pub semi: Option<bool>,
    pub same_line: bool,
    pub single: bool,
    /// Whether an object stays on lines of its own after its brace is on one.
    pub keeps_breaks: bool,
    parens: Option<Parens>,
    names: Option<Names>,
    quote: Option<char>,
    jsx_quote: Option<char>,
}

impl Style {
    fn new(format: &Format) -> Self {
        let tab = format.tab_width.unwrap_or(2).min(SPACES.len());
        let quote = |single: bool| if single { '\'' } else { '"' };
        let is_known = format.use_tabs.is_some() || format.tab_width.is_some();
        Self {
            width: format.print_width.unwrap_or(80),
            tab,
            unit: if format.use_tabs == Some(true) {
                Some("\t")
            } else {
                is_known.then(|| &SPACES[..tab])
            },
            comma: if format.trailing_comma.as_deref() == Some("none") {
                ""
            } else {
                ","
            },
            last: match format.trailing_comma.as_deref() {
                None | Some("all") => ",",
                _ => "",
            },
            pad: if format.bracket_spacing == Some(false) {
                ""
            } else {
                " "
            },
            semi: format.semi,
            same_line: format.bracket_same_line,
            single: format.single_attribute_per_line,
            keeps_breaks: format.object_wrap != Some(Wrap::Collapse),
            parens: format.arrow_parens,
            names: format.quote_props,
            quote: format.single_quote.map(quote),
            jsx_quote: format.jsx_single_quote.map(quote),
        }
    }

    /// Without a limit for a line.
    pub fn unlimited() -> Self {
        Self {
            width: usize::MAX,
            ..Self::new(&Format::default())
        }
    }

    /// A space as code in JSX.
    pub fn space(&self) -> String {
        let quote = self.quote.unwrap_or('"');
        format!("{{{quote} {quote}}}")
    }

    /// A string in code.
    pub fn quoted(&self, text: &str) -> String {
        let quote = self.quote.unwrap_or('"');
        format!("{quote}{text}{quote}")
    }

    pub fn step(&self, indent: &str) -> &'static str {
        self.unit.unwrap_or(step(indent))
    }

    /// The same, where the outermost line does not tell how the file indents.
    pub fn deeper<'s>(&self, indent: &str, source: &'s str) -> &'s str {
        match self.unit {
            Some(unit) => unit,
            None if indent.is_empty() => unit_of(source),
            None => step(indent),
        }
    }

    /// Columns, the way Prettier counts them.
    pub fn columns(&self, text: &str) -> usize {
        let width = |c| match c {
            '\t' => self.tab,
            c if is_wide(c) => 2,
            _ => 1,
        };
        text.chars().map(width).sum()
    }

    /// What has to change in what an edit wrote for it to have the quotes and braces of the
    /// project.
    pub fn restyle(&self, source: &str, parsed: &Parsed, written: &[Range]) -> Vec<Change> {
        let is_new = |range: Range| {
            (written.iter()).any(|new| new.start <= range.start && range.end <= new.end)
        };
        let mut changes = self.renamed(source, parsed, written);
        let names: Vec<usize> = changes.iter().map(|c: &Change| c.range.start).collect();
        for (range, is_jsx) in &parsed.strings {
            // The names of members get their quotes from the setting for them.
            if names.contains(&range.start) {
                continue;
            }
            let quote = if *is_jsx { self.jsx_quote } else { self.quote };
            let Some(quote) = quote.filter(|_| is_new(*range)) else {
                continue;
            };
            let old = range.of(source);
            let text = if *is_jsx {
                requote_attribute(old, quote)
            } else {
                requote(old, quote)
            };
            if text != old {
                changes.push(Change {
                    range: *range,
                    text,
                });
            }
        }
        if self.pad.is_empty() {
            for (range, inner) in &parsed.braces {
                if !is_new(*range) {
                    continue;
                }
                for (start, end) in [(range.start + 1, inner.start), (inner.end, range.end - 1)] {
                    let gap = Range { start, end };
                    if start < end && gap.of(source).trim_start_matches(BLANKS).is_empty() {
                        changes.push(Change {
                            range: gap,
                            text: String::new(),
                        });
                    }
                }
            }
        }
        if let Some(parens) = self.parens {
            let new = |arrow: &&Arrow| {
                is_new(Range {
                    start: arrow.start,
                    end: arrow.end,
                })
            };
            let arrows = parsed.arrows.iter().filter(new);
            changes.extend(arrows.filter_map(|arrow| parenthesized(source, arrow, parens)));
        }
        changes.sort_by_key(|change| change.range.start);
        changes
    }

    /// The names in the objects that an edit wrote in, as far as they get or lose quotes.
    fn renamed(&self, source: &str, parsed: &Parsed, written: &[Range]) -> Vec<Change> {
        let Some(setting) = self.names.filter(|names| *names != Names::Preserve) else {
            return Vec::new();
        };
        let is_new = |range: Range| {
            (written.iter()).any(|new| new.start <= range.start && range.end <= new.end)
        };
        let plain = |name: &MemberName| {
            let text = name.range.of(source);
            text.get(1..text.len() - 1).unwrap_or_default()
        };
        let needs = |name: &MemberName| name.quoted && !is_plain_name(plain(name));
        let bare = |name: &MemberName| {
            (name.quoted && !needs(name)).then(|| Change {
                range: name.range,
                text: plain(name).into(),
            })
        };
        let mut changes = Vec::new();
        for (object, names) in &parsed.objects {
            let is_touched =
                (written.iter()).any(|new| object.start < new.end && new.start < object.end);
            if !is_touched {
                continue;
            }
            if setting == Names::AsNeeded {
                let new = names.iter().filter(|name| is_new(name.range));
                changes.extend(new.filter_map(bare));
                continue;
            }
            let mut old = names.iter().filter(|name| !is_new(name.range));
            // Nobody formats this file.
            if let Some(first) = old.next()
                && old.any(|name| name.quoted != first.quoted)
            {
                continue;
            }
            if !names.iter().any(needs) {
                changes.extend(names.iter().filter_map(bare));
                continue;
            }
            let quote = self.quote.unwrap_or('"');
            changes.extend(names.iter().filter(|name| !name.quoted).map(|name| Change {
                range: name.range,
                text: format!("{quote}{}{quote}", name.range.of(source)),
            }));
        }
        changes
    }
}

fn is_plain_name(name: &str) -> bool {
    let is_word = |c: char| c.is_ascii_alphanumeric() || matches!(c, '_' | '$');
    !name.is_empty() && !name.starts_with(|c: char| c.is_ascii_digit()) && name.chars().all(is_word)
}

/// Puts parentheses around the only parameter of a function, or takes them away.
fn parenthesized(source: &str, arrow: &Arrow, wanted: Parens) -> Option<Change> {
    let Arrow {
        start,
        parameter,
        end,
    } = *arrow;
    let text = |start, end| Range { start, end }.of(source);
    let before = text(start, parameter.start);
    let head = match before.strip_prefix("async") {
        Some(rest) if rest.starts_with(BLANKS) => rest.trim_start_matches(BLANKS),
        _ => before,
    };
    let head = head.trim_end_matches(BLANKS);
    let sign = end - "=>".len();
    let tail = text(parameter.end, sign).trim_matches(BLANKS);
    let tail = tail
        .strip_prefix(',')
        .unwrap_or(tail)
        .trim_start_matches(BLANKS);
    // A comment keeps its place.
    let open = match (head, tail) {
        ("(", ")") => true,
        ("", "") => false,
        _ => return None,
    };
    if open == (wanted == Parens::Always) {
        return None;
    }
    let name = parameter.of(source);
    let start = if open {
        start + before.rfind('(')?
    } else {
        parameter.start
    };
    Some(Change {
        range: Range { start, end: sign },
        text: if open {
            format!("{name} ")
        } else {
            format!("({name}) ")
        },
    })
}

fn requote(literal: &str, usual: char) -> String {
    let raw = &literal[1..literal.len() - 1];
    let quote = quote_for(raw, usual);
    if literal.starts_with(quote) {
        return literal.into();
    }
    let mut text = String::from(quote);
    let mut chars = raw.chars();
    while let Some(char) = chars.next() {
        match char {
            '\\' => match chars.next() {
                Some(escaped @ ('"' | '\'')) if escaped != quote => text.push(escaped),
                next => {
                    text.push('\\');
                    text.extend(next);
                }
            },
            char if char == quote => text.extend(['\\', quote]),
            _ => text.push(char),
        }
    }
    text.push(quote);
    text
}

fn requote_attribute(literal: &str, usual: char) -> String {
    let text = literal[1..literal.len() - 1]
        .replace("&quot;", "\"")
        .replace("&apos;", "'");
    let quote = quote_for(&text, usual);
    let escaped = if quote == '"' { "&quot;" } else { "&apos;" };
    format!("{quote}{}{quote}", text.replace(quote, escaped))
}
