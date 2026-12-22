//! A document's front matter as text to search (SRCH-2.3), read as the renderer shows it (`front-matter.ts`): a table
//! of its keys and values, or its source when it isn't valid YAML or isn't a mapping.
//!
//! This reads the YAML that front matter is nearly always written in, a line at a time: keys with plain or quoted
//! values, lists, and text over several lines. Rarer YAML, such as anchors and escapes in quotes, is read as written.

use std::collections::HashSet;

/// A key with its value, or a list's item.
pub type Row<'a> = Vec<Part<'a>>;

/// Some of a row's text: a cell of the table, or one of the lines of one.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Part<'a> {
    pub text: &'a str,
    /// Where it is in the source.
    pub offset: usize,
    /// It goes on with the cell before it.
    pub goes_on: bool,
}

/// A value that can go on in the lines after it.
struct Open {
    /// The indent of its key, or of its item's dash, which those lines are further in than.
    indent: usize,
    kind: Kind,
    /// It has text already.
    begun: bool,
}

impl Open {
    fn has_to_end(&self) -> bool {
        matches!(self.kind, Kind::List | Kind::Quoted(_))
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    /// Without quotes or a mark of its own, so it can't hold a key.
    Plain,
    /// In this quote, which has to end.
    Quoted(char),
    /// A `|` or `>` block, all of it text.
    Block,
    /// A `[…]` list, which has to end.
    List,
}

/// Where the document goes on after its front matter, if it starts with any.
pub fn end_of(source: &str) -> Option<usize> {
    let mut at = 0;
    for (index, line) in source.split_inclusive('\n').enumerate() {
        let fence = line.trim_end() == "---";
        if index == 0 && !fence {
            return None;
        }
        at += line.len();
        if index > 0 && fence {
            return Some(at);
        }
    }
    None
}

/// The rows of front matter, fences and all, or nothing when it's shown as its source.
pub fn rows(source: &str) -> Option<Vec<Row<'_>>> {
    let mut rows: Vec<Row> = Vec::new();
    let mut keys = HashSet::new();
    let mut open: Option<Open> = None;
    let mut at = 0;
    for line in source.split_inclusive('\n') {
        let start = at;
        at += line.len();
        let mut text = line.trim();
        let outer = line.len() - line.trim_start().len();
        if text.is_empty() || line.trim_end() == "---" {
            continue;
        }
        // A list can end at its key's own indent.
        let ends_list = |value: &Open| value.kind == Kind::List && outer == value.indent && text.starts_with(']');
        if let Some(value) = open.as_mut().filter(|value| outer > value.indent || ends_list(value)) {
            let row = rows.last_mut()?;
            let comment = text.starts_with('#');
            let (shown, ends) = match value.kind {
                Kind::List => {
                    if !comment {
                        items(text, start + outer, row);
                        if closes(text) {
                            open = None;
                        }
                    }
                    continue;
                }
                Kind::Plain if comment => ("", true),
                Kind::Plain if key_length(text).is_some() => return None,
                // A comment ends it.
                Kind::Plain => (without_comment(text), without_comment(text) != text),
                Kind::Quoted(quote) => up_to_quote(text, quote)?,
                Kind::Block => (text, false),
            };
            if !shown.is_empty() {
                row.push(Part {
                    text: shown,
                    offset: start + outer,
                    goes_on: value.begun,
                });
                value.begun = true;
            }
            if ends {
                open = None;
            }
            continue;
        }
        // What has an end has to reach it before anything else starts.
        if open.take().is_some_and(|value| value.has_to_end()) {
            return None;
        }
        if text.starts_with('#') {
            continue;
        }
        // Where the text is in its line, past the dashes of the items it's in.
        let mut indent = outer;
        while let Some(rest) = text
            .strip_prefix('-')
            .filter(|rest| rest.is_empty() || rest.starts_with(' '))
        {
            indent += text.len() - rest.trim_start().len();
            text = rest.trim_start();
        }
        let item = indent > outer;
        let key = key_length(text);
        // A mapping has a key on each of its lines, but for the items of its lists.
        if (key.is_none() && !item) || (item && rows.is_empty()) {
            return None;
        }
        let mut row = Row::new();
        let mut offset = start + indent;
        if let Some(length) = key {
            let name = &text[..length];
            // Each key is there once.
            if outer == 0 && !item && !keys.insert(name) {
                return None;
            }
            row.push(cell(unquoted(name)?, offset + usize::from(is_quoted(name))));
            let value = text[length + 1..].trim_start();
            offset += text.len() - value.len();
            text = value;
        }
        let kind = if text.starts_with('[') {
            items(text, offset, &mut row);
            (!closes(text)).then_some(Kind::List)
        } else if text.starts_with(['|', '>']) {
            Some(Kind::Block)
        } else {
            let plain = without_comment(text);
            if let Some(quote) = quote_of(text) {
                let (shown, ends) = up_to_quote(&text[1..], quote)?;
                row.push(cell(shown, offset + 1));
                (!ends).then_some(Kind::Quoted(quote))
            } else if plain.starts_with(['`', '@', '%']) || key_length(plain).is_some() {
                return None;
            } else if matches!(plain, "" | "~" | "null" | "Null" | "NULL") || plain.starts_with('#') {
                None
            } else {
                row.push(cell(plain, offset));
                (plain == text).then_some(Kind::Plain)
            }
        };
        open = kind.map(|kind| Open {
            indent: if key.is_some() { indent } else { outer },
            kind,
            begun: !text.starts_with(['|', '>']),
        });
        rows.push(row);
    }
    open.is_none_or(|value| !value.has_to_end()).then_some(rows)
}

fn cell(text: &str, offset: usize) -> Part<'_> {
    Part {
        text,
        offset,
        goes_on: false,
    }
}

/// Whether a `[…]` list ends on this line.
fn closes(line: &str) -> bool {
    without_comment(line).ends_with(']')
}

/// How long the key a line starts with is, up to its colon, if it starts with one.
fn key_length(text: &str) -> Option<usize> {
    let from = match text.chars().next().filter(|_| is_quoted(text)) {
        Some(quote) => text[1..].find(quote)? + 2,
        None => 0,
    };
    let text = if from == 0 { without_comment(text) } else { text };
    text.match_indices(':')
        .map(|(at, _)| at)
        .find(|at| *at >= from && text[at + 1..].chars().next().is_none_or(char::is_whitespace))
}

fn quote_of(text: &str) -> Option<char> {
    text.chars().next().filter(|first| matches!(first, '"' | '\''))
}

fn is_quoted(text: &str) -> bool {
    quote_of(text).is_some()
}

/// What's in a value's quotes, or all of one that has none. Nothing for quotes that don't end it.
fn unquoted(text: &str) -> Option<&str> {
    let Some(quote) = quote_of(text) else {
        return Some(text);
    };
    up_to_quote(&text[1..], quote)
        .filter(|(_, ends)| *ends)
        .map(|(inside, _)| inside)
}

/// The text up to the quote that ends it, and whether that's on this line. Nothing if something other than a comment
/// comes after it, which isn't valid.
fn up_to_quote(text: &str, quote: char) -> Option<(&str, bool)> {
    // A quote is written in its own quotes as `\"` or `''`.
    let mut skip = false;
    let mut characters = text.char_indices().peekable();
    while let Some((at, character)) = characters.next() {
        if std::mem::take(&mut skip) {
            continue;
        }
        if quote == '"' && character == '\\' {
            skip = true;
        } else if character == quote {
            if quote == '\'' && characters.peek().is_some_and(|(_, next)| *next == quote) {
                skip = true;
                continue;
            }
            let after = text[at + 1..].trim_start();
            return (after.is_empty() || after.starts_with('#')).then_some((&text[..at], true));
        }
    }
    Some((text, false))
}

fn without_comment(text: &str) -> &str {
    text.find(" #").map_or(text, |at| text[..at].trim_end())
}

/// Adds the items on a line of a `[…]` list, each a cell.
fn items<'a>(line: &'a str, offset: usize, row: &mut Row<'a>) {
    let mut at = 0;
    for part in without_comment(line).split_inclusive(['[', ',', ']']) {
        let item = part.trim_end_matches(['[', ',', ']']).trim();
        let start = at + part.find(item).unwrap_or(0);
        at += part.len();
        let shown = unquoted(item).unwrap_or(item);
        if !shown.is_empty() {
            row.push(cell(shown, offset + start + usize::from(is_quoted(item))));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The front matter's rows, a dot between their cells.
    fn read(yaml: &str) -> Option<Vec<String>> {
        let source = format!("---\n{yaml}\n---\n");
        let written = |part: &Part| {
            let text = &source[part.offset..part.offset + part.text.len()];
            assert_eq!(text, part.text, "it's where it says");
            text.to_string()
        };
        let read = |row: Row| {
            row.iter()
                .skip(1)
                .fold(row.first().map(written).unwrap_or_default(), |cells, part| {
                    format!("{cells}{}{}", if part.goes_on { " " } else { " · " }, written(part))
                })
        };
        rows(&source).map(|rows| rows.into_iter().map(read).collect())
    }

    #[test]
    fn srch_2_3_front_matter_is_read_as_its_table() {
        let yaml = "title: \"A: title\" # comment\nurl: https://example.com/#a\n# comment\nempty: ~\nnone: # comment\ntags: [one, two]\nmore: [\n  three,\n  four ]\nlist:\n  - first\n  - name: second\ntext: >-\n  Over several\n  lines: of it\nplain: goes on\n  here\n'date': 2026-12-22\nflat:\n- an item\nclosed: [\n  # comment\n  five,\n]\nquoted: \"line one\n  line two\" # comment\nnoted: goes on\n  here # comment\nalso: noted\n  # comment\nlast: >\n  # text";
        let expected = [
            "title · A: title",
            "url · https://example.com/#a",
            "empty",
            "none",
            "tags · one · two",
            "more · three · four",
            "list",
            "first",
            "name · second",
            "text · Over several lines: of it",
            "plain · goes on here",
            "date · 2026-12-22",
            "flat",
            "an item",
            "closed · five",
            "quoted · line one line two",
            "noted · goes on here",
            "also · noted",
            "last · # text",
        ];
        assert_eq!(read(yaml).expect("a table"), expected);
        assert_eq!(rows("---\n---\n"), Some(Vec::new()));
    }

    #[test]
    fn srch_2_3_front_matter_that_isnt_a_valid_mapping_is_its_source() {
        for yaml in [
            "just text",
            "- one\n- two",
            "title: one: two",
            "a: 1\na: 2",
            "a: \"b\" c",
            "a: `b`",
            "a: b\n  c: d",
            "a: \"b\nc: d",
            "a: \"b\"\n  c",
            "a: b # c\n  d",
            "a: [b",
            "a: [b\nc: d",
        ] {
            assert_eq!(read(yaml), None, "{yaml}");
        }
    }
}
