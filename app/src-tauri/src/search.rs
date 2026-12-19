//! Searching the folder's documents (SRCH-2): each one's text as it's read, not its source, so what's found here is
//! what the find bar finds in the document shown (`find-text.ts`), to which a result is handed (SRCH-2.5).
//!
//! The renderer is far too slow to run over a whole folder, so each document is parsed here with pulldown-cmark, only
//! for its text. A document is a list of passages: a paragraph, a heading, a table's row, a code block. A match never
//! runs from one into the next, nor from one cell of a table into the next. Links' addresses, images' alt text and
//! diagrams' source aren't in the text the reader sees, so they're passages marked as not shown.

use crate::document;
use pulldown_cmark::{BlockQuoteKind, CodeBlockKind, Event, LinkType, Options as MarkdownOptions, Parser, Tag, TagEnd};
use regex::{Regex, RegexBuilder};
use serde::{Deserialize, Serialize};
use std::ops::Range;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc;
use std::time::{Duration, Instant};

/// How many matches a search finds before it stops by itself, since nobody reads further and the window has to show
/// them all.
pub const MATCH_LIMIT: usize = 10_000;

/// How often a search hands over what it has found.
const BATCH_EVERY: Duration = Duration::from_millis(50);

/// The most threads a search reads and parses on.
const MOST_THREADS: usize = 8;

/// How much of its passage a match is shown with, in characters, before and after it, and how much of itself.
const BEFORE: usize = 32;
const AFTER: usize = 200;
const LONGEST_MATCH: usize = 200;

/// Stands between two cells of a table. It's neither a space nor part of a word, as `BOUNDARY` is in `find-text.ts`.
const BOUNDARY: char = '\0';

/// What's searched for, and how (SRCH-2.3).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Query {
    pub text: String,
    pub match_case: bool,
    pub whole_word: bool,
}

/// A match: the line of the file it starts on, from 1, and the text around it on its line (SRCH-2.4).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Match {
    pub line: usize,
    pub before: String,
    pub text: String,
    pub after: String,
    /// Whether it's in the text the reader sees, so the find bar finds it too.
    pub shown: bool,
}

/// A document's matches, in the order they're in the file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Found {
    pub path: String,
    pub matches: Vec<Match>,
}

/// How a search ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SearchEnd {
    /// It searched every document.
    Complete,
    /// It was stopped (SRCH-2.6).
    Stopped,
    /// It found [`MATCH_LIMIT`] matches.
    Limit,
}

/// Searches the documents at `paths`, calling `on_found` with the documents it found matches in, a batch at a time, and
/// how many it has searched so far, until it has searched them all, `stop` is set, or it has found `limit` matches.
///
/// They're searched on several threads at once, in no set order, and `on_found` is called on this one. A document that
/// can't be read is passed over. With `changed`, the documents have just changed on disk, so one caught mid-save is
/// read again for a while (VIEW-5.5).
pub fn search(
    paths: &[String],
    matcher: &Matcher,
    changed: bool,
    stop: &AtomicBool,
    limit: usize,
    mut on_found: impl FnMut(Vec<Found>, usize),
) -> SearchEnd {
    let threads = std::thread::available_parallelism()
        .map_or(1, std::num::NonZero::get)
        .min(MOST_THREADS)
        .min(paths.len());
    let (next, matches) = (AtomicUsize::new(0), AtomicUsize::new(0));
    let (stopped, limited) = (AtomicBool::new(false), AtomicBool::new(false));
    let (sender, receiver) = mpsc::channel::<Option<Found>>();
    std::thread::scope(|scope| {
        for _ in 0..threads {
            let sender = sender.clone();
            let (next, matches, stopped, limited) = (&next, &matches, &stopped, &limited);
            scope.spawn(move || {
                while !limited.load(Ordering::Relaxed)
                    && let Some(path) = paths.get(next.fetch_add(1, Ordering::Relaxed))
                {
                    if stop.load(Ordering::Relaxed) {
                        stopped.store(true, Ordering::Relaxed);
                        return;
                    }
                    let mut found = search_document(Path::new(path), matcher, changed);
                    let before = matches.fetch_add(found.len(), Ordering::Relaxed);
                    if before + found.len() > limit {
                        limited.store(true, Ordering::Relaxed);
                        found.truncate(limit.saturating_sub(before));
                    }
                    let found = (!found.is_empty()).then(|| Found {
                        path: path.clone(),
                        matches: found,
                    });
                    if sender.send(found).is_err() {
                        return;
                    }
                }
            });
        }
        // The searching threads have their own, so the receiving ends once they do.
        drop(sender);
        let mut batch = Vec::new();
        let mut searched = 0;
        let mut handed = Instant::now();
        for found in &receiver {
            searched += 1;
            batch.extend(found);
            if handed.elapsed() >= BATCH_EVERY {
                on_found(std::mem::take(&mut batch), searched);
                handed = Instant::now();
            }
        }
        if !batch.is_empty() {
            on_found(batch, searched);
        }
    });
    if limited.load(Ordering::Relaxed) {
        SearchEnd::Limit
    } else if stopped.load(Ordering::Relaxed) {
        SearchEnd::Stopped
    } else {
        SearchEnd::Complete
    }
}

fn search_document(path: &Path, matcher: &Matcher, changed: bool) -> Vec<Match> {
    let read = if changed {
        document::read_document(path, true)
    } else {
        document::read_now(path)
    };
    // A document the parser fails on is passed over, rather than ending the whole search.
    read.ok()
        .and_then(|document| catch_unwind(AssertUnwindSafe(|| matches_in(&document.text, matcher))).ok())
        .unwrap_or_default()
}

/// Finds what's searched for in a passage, by the rules of `pattern` in `find-text.ts`: a space matches any run of
/// spaces and line breaks, and a whole word has no letter or digit beside it, where what's searched for starts or ends
/// with one.
pub struct Matcher {
    regex: Regex,
    word_start: bool,
    word_end: bool,
}

impl Matcher {
    /// Fails for an empty query, or one too long to search for.
    pub fn new(query: &Query) -> Result<Matcher, String> {
        if query.text.is_empty() {
            return Err("There's nothing to search for".into());
        }
        let mut pattern = String::new();
        let mut spaces = false;
        for character in query.text.chars() {
            if !character.is_whitespace() {
                pattern.push_str(&regex::escape(character.encode_utf8(&mut [0; 4])));
            } else if !spaces {
                pattern.push_str(r"\s+");
            }
            spaces = character.is_whitespace();
        }
        let regex = RegexBuilder::new(&pattern)
            .case_insensitive(!query.match_case)
            .build()
            .map_err(|error| error.to_string())?;
        let ends_word = |character: Option<char>| query.whole_word && character.is_some_and(is_word);
        Ok(Matcher {
            regex,
            word_start: ends_word(query.text.chars().next()),
            word_end: ends_word(query.text.chars().next_back()),
        })
    }

    /// Every match in `text`, in order.
    fn find_all(&self, text: &str) -> Vec<Range<usize>> {
        let mut found = Vec::new();
        let mut from = 0;
        while let Some(at) = self.regex.find_at(text, from) {
            let beside_word = (self.word_start && text[..at.start()].chars().next_back().is_some_and(is_word))
                || (self.word_end && text[at.end()..].chars().next().is_some_and(is_word));
            if beside_word {
                // The next could start inside this one.
                from = at.start() + text[at.start()..].chars().next().map_or(1, char::len_utf8);
            } else {
                from = at.end();
                found.push(at.range());
            }
        }
        found
    }
}

/// Whether a character is part of a word: a letter, an accent, a digit or `_`, as `WORD` in `find-text.ts`.
fn is_word(character: char) -> bool {
    static WORD: std::sync::LazyLock<Regex> =
        std::sync::LazyLock::new(|| Regex::new(r"^[\p{L}\p{M}\p{N}_]$").expect("the pattern is valid"));
    character == '_'
        || character.is_ascii_alphanumeric()
        || (!character.is_ascii() && WORD.is_match(character.encode_utf8(&mut [0; 4])))
}

/// A document's matches, in the order they're in the file.
fn matches_in(source: &str, matcher: &Matcher) -> Vec<Match> {
    let line_starts: Vec<usize> = std::iter::once(0)
        .chain(source.match_indices('\n').map(|(at, _)| at + 1))
        .collect();
    let mut found: Vec<(usize, Match)> = Vec::new();
    for passage in passages(source) {
        for range in matcher.find_all(&passage.text) {
            let offset = passage.source_offset(range.start);
            let line = line_starts.partition_point(|start| *start <= offset);
            found.push((offset, passage.matched(range, line)));
        }
    }
    // An address comes after the passage it's in, though it may be before some of that passage's matches.
    found.sort_by_key(|(offset, _)| *offset);
    found.into_iter().map(|(_, found)| found).collect()
}

/// Some of a document's text that a match can be in.
#[derive(Debug, Default)]
struct Passage {
    text: String,
    /// Where each piece of the text came from: its place in the text, and in the file.
    pieces: Vec<(usize, usize)>,
    /// The parts of the text the reader doesn't see as they're written: math's source.
    unseen: Vec<Range<usize>>,
    /// The reader sees none of it: an address, an image's alt text or a diagram's source.
    hidden: bool,
    /// It isn't written where it's noted, as a tag's attribute or an address that's defined elsewhere, so all of it is
    /// at one place in the file: its link's, image's or tag's.
    pinned: bool,
    /// Its line breaks are its own, as in code, so a match is shown with its line alone.
    lines: bool,
}

impl Passage {
    fn push(&mut self, text: &str, offset: usize) {
        self.pieces.push((self.text.len(), offset));
        self.text.push_str(text);
    }

    /// Where in the file a place in the text is, near enough to tell its line: a piece's own line breaks are in both.
    fn source_offset(&self, at: usize) -> usize {
        let piece = self.pieces.partition_point(|(start, _)| *start <= at);
        let (start, offset) = self.pieces[piece.saturating_sub(1)];
        if self.pinned { offset } else { offset + (at - start) }
    }

    /// The match at `range`, with the text around it.
    fn matched(&self, range: Range<usize>, line: usize) -> Match {
        let text = &self.text;
        let (start, end) = if self.lines {
            (
                text[..range.start].rfind('\n').map_or(0, |at| at + 1),
                text[range.end..].find('\n').map_or(text.len(), |at| range.end + at),
            )
        } else {
            (0, range.end + text[range.end..].trim_end_matches(is_space).len())
        };
        Match {
            line,
            before: words_before(&text[start..range.start]),
            text: on_one_line(&text[range.clone()], LONGEST_MATCH),
            after: on_one_line(&text[range.end..end], AFTER),
            shown: !self.hidden
                && !self
                    .unseen
                    .iter()
                    .any(|unseen| unseen.start < range.end && range.start < unseen.end),
        }
    }
}

/// Whether a character is between words: a space, a line break or the end of a cell.
fn is_space(character: char) -> bool {
    character == BOUNDARY || character.is_whitespace()
}

/// The last few words of `text`, after an ellipsis if there's more before them.
fn words_before(text: &str) -> String {
    let mut kept = text.len();
    for (count, (at, character)) in text.char_indices().rev().enumerate() {
        if count >= BEFORE {
            // From the start of a word, or from here in one that's longer than all of this.
            let words = &text[kept..];
            let word = words.find(is_space).map_or(words.len(), |space| {
                words.len() - words[space..].trim_start_matches(is_space).len()
            });
            let from = if is_space(character) || word == words.len() {
                0
            } else {
                word
            };
            return format!("…{}", on_one_line(&words[from..], usize::MAX));
        }
        kept = at;
    }
    on_one_line(text.trim_start(), usize::MAX)
}

/// The first `most` characters of `text` with each run of spaces and line breaks as one space, and a dot between cells.
fn on_one_line(text: &str, most: usize) -> String {
    let mut line = String::new();
    let mut count = 0;
    for character in text.chars() {
        if count >= most {
            line.push('…');
            break;
        }
        if character == BOUNDARY {
            if !line.ends_with(' ') {
                line.push(' ');
            }
            line.push_str("· ");
            count += 3;
        } else if character.is_whitespace() {
            if !line.ends_with(' ') {
                line.push(' ');
                count += 1;
            }
        } else {
            line.push(character);
            count += 1;
        }
    }
    line
}

/// The document's passages, as the renderer reads its Markdown: GitHub's, with front matter and math.
fn passages(source: &str) -> Vec<Passage> {
    let mut reading = Reading::default();
    let body = front_matter(source).unwrap_or(0);
    if body > 0 {
        reading.passage.lines = true;
        reading.passage.push(&source[..body], 0);
        reading.end_passage();
    }
    let options = MarkdownOptions::ENABLE_TABLES
        | MarkdownOptions::ENABLE_FOOTNOTES
        | MarkdownOptions::ENABLE_STRIKETHROUGH
        | MarkdownOptions::ENABLE_TASKLISTS
        | MarkdownOptions::ENABLE_MATH
        | MarkdownOptions::ENABLE_GFM;
    for (event, range) in Parser::new_ext(&source[body..], options).into_offset_iter() {
        reading.take(event, body + range.start);
    }
    reading.end_passage();
    reading.passages
}

/// Where the document goes on after its front matter, if it starts with any.
fn front_matter(source: &str) -> Option<usize> {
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

/// The passages read so far, and the one being read.
#[derive(Default)]
struct Reading {
    passages: Vec<Passage>,
    passage: Passage,
    /// What isn't in the passage's text but goes with it, after it: addresses and alt text.
    beside: Vec<Passage>,
    /// The links being read: where each one's text starts in the passage, and its address.
    links: Vec<(usize, String, usize)>,
    /// The images being read, one in another's alt text included, and the outermost one's alt text.
    images: usize,
    alt: Passage,
    html: Html,
}

/// Where reading the document's own HTML is.
#[derive(Default)]
enum Html {
    #[default]
    Text,
    /// In a tag, with where it starts in the file and what's read of it so far.
    Tag(usize, String),
    Comment(String),
    /// In a script or a style, which the renderer removes, until the tag that ends it.
    Removed(String),
}

impl Reading {
    fn end_passage(&mut self) {
        self.html = Html::Text;
        let passage = std::mem::take(&mut self.passage);
        if !passage.text.is_empty() {
            self.passages.push(passage);
        }
        self.passages.append(&mut self.beside);
        self.links.clear();
    }

    /// Adds text to the passage, or to the alt text of the image being read.
    fn text(&mut self, text: &str, offset: usize) {
        if self.images > 0 {
            self.alt.push(text, offset);
        } else {
            self.passage.push(text, offset);
        }
    }

    /// Notes text that goes with the passage and isn't in it.
    fn beside(&mut self, text: &str, offset: usize) {
        if text.is_empty() {
            return;
        }
        let mut passage = Passage {
            hidden: true,
            pinned: true,
            ..Passage::default()
        };
        passage.push(text, offset);
        self.beside.push(passage);
    }

    fn take(&mut self, event: Event, offset: usize) {
        match event {
            Event::Text(text) | Event::Code(text) => self.text(&text, offset),
            Event::InlineMath(source) | Event::DisplayMath(source) => {
                let start = self.passage.text.len();
                self.text(&source, offset);
                self.passage.unseen.push(start..self.passage.text.len());
            }
            Event::SoftBreak | Event::HardBreak => self.text("\n", offset),
            Event::Html(html) | Event::InlineHtml(html) => self.html(&html, offset),
            Event::Start(Tag::Link {
                link_type, dest_url, ..
            }) => {
                // An address in angle brackets is its own text.
                let address = match link_type {
                    LinkType::Autolink | LinkType::Email => String::new(),
                    _ => dest_url.into_string(),
                };
                self.links.push((self.passage.text.len(), address, offset));
            }
            Event::End(TagEnd::Link) => {
                if let Some((start, address, offset)) = self.links.pop()
                    && self.passage.text.get(start..) != Some(address.as_str())
                {
                    self.beside(&address, offset);
                }
            }
            Event::Start(Tag::Image { dest_url, .. }) => {
                if self.images == 0 {
                    self.alt = Passage::default();
                }
                self.images += 1;
                self.beside(&dest_url, offset);
            }
            Event::End(TagEnd::Image) => {
                self.images -= 1;
                if self.images == 0 {
                    let mut alt = std::mem::take(&mut self.alt);
                    alt.hidden = true;
                    if !alt.text.is_empty() {
                        self.beside.push(alt);
                    }
                }
            }
            Event::End(TagEnd::TableCell) => self.text("\0", offset),
            Event::Start(
                Tag::TableCell | Tag::Emphasis | Tag::Strong | Tag::Strikethrough | Tag::Superscript | Tag::Subscript,
            )
            | Event::End(
                TagEnd::Emphasis | TagEnd::Strong | TagEnd::Strikethrough | TagEnd::Superscript | TagEnd::Subscript,
            )
            | Event::FootnoteReference(_)
            | Event::TaskListMarker(_) => {}
            Event::Start(Tag::CodeBlock(kind)) => {
                self.end_passage();
                self.passage.lines = true;
                // A diagram is drawn and math is laid out, so neither's source is what the reader sees (DIAG-1.1).
                self.passage.hidden = matches!(&kind, CodeBlockKind::Fenced(info)
                    if matches!(info.split_whitespace().next(), Some("mermaid" | "math")));
            }
            // An alert starts with its title, which the renderer puts in its marker's place (VIEW-1.2).
            Event::Start(Tag::BlockQuote(Some(kind))) => {
                self.end_passage();
                let title = match kind {
                    BlockQuoteKind::Note => "Note",
                    BlockQuoteKind::Tip => "Tip",
                    BlockQuoteKind::Important => "Important",
                    BlockQuoteKind::Warning => "Warning",
                    BlockQuoteKind::Caution => "Caution",
                };
                self.passage.push(title, offset);
                self.end_passage();
            }
            // Every other start, end and rule is a block's.
            Event::Start(_) | Event::End(_) | Event::Rule => self.end_passage(),
        }
    }

    /// Reads some of the document's own HTML: its text, the addresses and alt text in its tags, and where its blocks
    /// end. A tag or comment can go on in the next piece.
    fn html(&mut self, html: &str, offset: usize) {
        let mut text_from = 0;
        for (at, character) in html.char_indices() {
            match &mut self.html {
                Html::Text if character == '<' => {
                    self.html_text(&html[text_from..at], offset + text_from);
                    self.html = Html::Tag(offset + at, String::new());
                }
                Html::Text => {}
                Html::Tag(start, tag) if character == '>' => {
                    let (start, tag) = (*start, std::mem::take(tag));
                    self.html = Html::Text;
                    self.tag(&tag, start);
                    text_from = at + 1;
                }
                Html::Tag(_, tag) => {
                    tag.push(character);
                    if tag == "!--" {
                        self.html = Html::Comment(String::new());
                    }
                }
                Html::Comment(end) => {
                    if character == '-' {
                        end.push('-');
                    } else if character == '>' && end.len() >= 2 {
                        self.html = Html::Text;
                        text_from = at + 1;
                    } else {
                        end.clear();
                    }
                }
                Html::Removed(tag) => {
                    if character == '<' {
                        tag.clear();
                    } else if character == '>' && matches!(tag_name(tag).as_str(), "/script" | "/style") {
                        self.html = Html::Text;
                        text_from = at + 1;
                    } else {
                        tag.push(character);
                    }
                }
            }
        }
        if matches!(self.html, Html::Text) {
            self.html_text(&html[text_from..], offset + text_from);
        }
    }

    fn html_text(&mut self, text: &str, offset: usize) {
        if text.is_empty() {
            return;
        }
        // Entities are few, and each is on one line, so replacing them leaves the lines as they are.
        if text.contains('&') {
            let text = [
                ("&nbsp;", "\u{a0}"),
                ("&lt;", "<"),
                ("&gt;", ">"),
                ("&quot;", "\""),
                ("&#39;", "'"),
                ("&amp;", "&"),
            ]
            .iter()
            .fold(text.to_owned(), |text, (entity, character)| {
                text.replace(entity, character)
            });
            self.text(&text, offset);
        } else {
            self.text(text, offset);
        }
    }

    fn tag(&mut self, tag: &str, offset: usize) {
        match tag_name(tag).as_str() {
            "br" => self.text("\n", offset),
            "td" | "th" | "/td" | "/th" => self.text("\0", offset),
            "script" | "style" => self.html = Html::Removed(String::new()),
            "img" | "a" | "source" | "video" => {
                for name in ["alt", "src", "href"] {
                    if let Some(value) = attribute(tag, name) {
                        self.beside(value, offset);
                    }
                }
            }
            name if HTML_BLOCKS.contains(&name.trim_start_matches('/')) => self.end_passage(),
            _ => {}
        }
    }
}

/// The elements whose text is a block of its own, as `BLOCKS` in `find-text.ts`, a table's cells apart.
const HTML_BLOCKS: [&str; 33] = [
    "address",
    "article",
    "aside",
    "blockquote",
    "center",
    "dd",
    "details",
    "div",
    "dl",
    "dt",
    "figcaption",
    "figure",
    "footer",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "header",
    "hr",
    "li",
    "ol",
    "p",
    "pre",
    "section",
    "summary",
    "table",
    "tbody",
    "tfoot",
    "thead",
    "tr",
    "ul",
];

/// A tag's name in lower case, with the `/` of an end tag.
fn tag_name(tag: &str) -> String {
    let end = tag
        .char_indices()
        .find(|(at, character)| character.is_whitespace() || (*at > 0 && *character == '/'))
        .map_or(tag.len(), |(at, _)| at);
    tag[..end].to_ascii_lowercase()
}

/// The value of one of a tag's attributes, in quotes.
fn attribute<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let mut rest = tag;
    while let Some(at) = rest.find('=') {
        let found = rest[..at].trim_end();
        let value = rest[at + 1..].trim_start();
        let quote = value.chars().next().filter(|quote| matches!(quote, '"' | '\''))?;
        let end = value[1..].find(quote)? + 1;
        let is_it = found
            .rsplit(char::is_whitespace)
            .next()
            .is_some_and(|last| last.eq_ignore_ascii_case(name));
        if is_it {
            return Some(&value[1..end]);
        }
        rest = &value[end + 1..];
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn query(text: &str) -> Query {
        Query {
            text: text.into(),
            match_case: false,
            whole_word: false,
        }
    }

    fn matcher(text: &str) -> Matcher {
        Matcher::new(&query(text)).expect("a matcher")
    }

    fn find(source: &str, text: &str) -> Vec<Match> {
        matches_in(source, &matcher(text))
    }

    /// The lines of the matches, with those the reader doesn't see in the text as negative.
    fn lines(source: &str, text: &str) -> Vec<i64> {
        find(source, text)
            .iter()
            .map(|found| {
                let line = i64::try_from(found.line).expect("a small number");
                if found.shown { line } else { -line }
            })
            .collect()
    }

    #[test]
    fn srch_2_3_inline_syntax_is_ignored() {
        for source in [
            "**very** important",
            "v**er**y *important*",
            "very `important`",
            "see [very](a.md) important",
            "~~very~~ important",
            "<b>very</b> important",
            "very<br>important",
            "# very __important__ #",
            "- [x] very important",
            "> [!NOTE]\n> very important",
        ] {
            assert_eq!(find(source, "very important").len(), 1, "{source}");
        }
        assert!(find("**very** important", "**").is_empty());
        assert_eq!(
            lines("> [!WARNING]\n> a warning", "warning"),
            [1, 2],
            "an alert has its title"
        );
        assert_eq!(lines(r"2 \* 3 &amp; 4", "2 * 3 & 4"), [1]);
    }

    #[test]
    fn srch_2_3_a_phrase_is_found_across_a_wrapped_line_and_never_across_blocks() {
        assert_eq!(lines("First line\nand very\nimportant", "very important"), [2]);
        assert!(find("very\n\nimportant", "very important").is_empty());
        assert!(find("- very\n- important", "very important").is_empty());
        assert!(find("| very | important |\n|---|---|\n| a | b |", "very important").is_empty());
        assert!(find("<p>very</p><p>important</p>", "veryimportant").is_empty());
    }

    #[test]
    fn srch_2_3_match_case_and_whole_word_work_as_in_find() {
        let count = |text: &str, match_case, whole_word| {
            let query = Query {
                text: text.into(),
                match_case,
                whole_word,
            };
            matches_in(
                "Cat cat concat cat_s cats. Éclair éclair a.b axb ana banana",
                &Matcher::new(&query).expect("a matcher"),
            )
            .len()
        };
        assert_eq!(count("cat", false, false), 5);
        assert_eq!(count("cat", true, false), 4);
        assert_eq!(count("cat", false, true), 2);
        assert_eq!(count("éclair", false, false), 2);
        assert_eq!(count("clair", false, true), 0);
        assert_eq!(count("a.b", false, false), 1, "nothing in it is a pattern");
        assert_eq!(
            count("cats.", false, true),
            1,
            "only an end that's a letter needs to end a word"
        );
        assert_eq!(count("ana", false, true), 1);
        assert!(Matcher::new(&query("")).is_err());
    }

    #[test]
    fn srch_2_3_addresses_alt_text_and_diagrams_are_found_as_not_shown() {
        let source =
            "See the [guide](docs/manual.md) here.\n\n![A manual](pic.png)\n\n```mermaid\ngraph\nmanual-->b\n```\n";
        assert_eq!(lines(source, "manual"), [-1, -3, -7]);
        assert_eq!(lines(source, "pic.png"), [-3]);
        assert_eq!(lines("[a][b]\n\n[b]: x/manual.md", "manual"), [-1]);
        assert_eq!(lines(r#"<img src="manual.png" alt="The manual">"#, "manual"), [-1, -1]);
        // What isn't written where it's found has the line of its link or tag, however long it is.
        assert_eq!(
            lines(
                "x\n\n<img src=\"pic.png\"\nalt=\"A drawing of the manual\">\n\nAfter, the manual\n\nEnd",
                "manual"
            ),
            [-3, 6]
        );
        assert_eq!(
            lines(
                "[a][b]\n\nOne\n\nTwo\n\n[b]: https://example.com/a/long/way/to/manual.md",
                "manual"
            ),
            [-1]
        );
        // An address that's its own text is found once, as text.
        assert_eq!(
            lines("<https://example.com> https://example.org", "https://example"),
            [1, 1]
        );
        assert_eq!(lines("[https://example.com](https://example.com)", "example"), [1]);
        assert_eq!(lines("the area $r^2$ of", "r^2"), [-1]);
    }

    #[test]
    fn srch_2_3_comments_scripts_and_styles_are_not_searched() {
        let source = "<!-- secret -->\n\n<script>\nsecret\n</script>\n\n<style>\n.secret {}\n</style>\n\na <!-- secret --> b\n\nsecret";
        assert_eq!(lines(source, "secret"), [13]);
    }

    #[test]
    fn srch_2_5_a_match_has_its_line_in_the_file() {
        let source = "---\ntitle: word\n---\n\n# word\r\n\r\npara\r\nword\n\n```rust\nlet a;\nlet word;\n```\n\n| a | b |\n|---|---|\n| c | word |\n\n<details>\n<summary>word</summary>\n\nInside, word\n\n</details>\n";
        assert_eq!(lines(source, "word"), [2, 5, 8, 12, 17, 20, 22]);
    }

    #[test]
    fn srch_2_4_a_match_is_shown_with_its_lines_text_around_it() {
        let only = |source: &str, text: &str| {
            let found = find(source, text).remove(0);
            (found.before, found.text, found.after)
        };
        let parts = |before: &str, text: &str, after: &str| (before.to_string(), text.to_string(), after.to_string());
        assert_eq!(only("A **short** one", "SHORT"), parts("A ", "short", " one"));
        assert_eq!(
            only("a\nvery\nimportant\nb", "very important"),
            parts("a ", "very important", " b")
        );
        // A row is shown whole, its cells apart, and code with its own line alone.
        assert_eq!(
            only("| id | what |\n|---|---|\n| X-1 | Opens it |", "x-1"),
            parts("", "X-1", " · Opens it")
        );
        assert_eq!(
            only("```\none\n  two three\nfour\n```", "three"),
            parts("two ", "three", "")
        );
        assert_eq!(
            only(
                "| a | b | c | d | e | f |\n|---|---|---|---|---|---|\n| 2026-01-01 | 100 | 200 | 300 | 400 | needle |",
                "needle"
            )
            .0,
            "2026-01-01 · 100 · 200 · 300 · 400 · "
        );
        // A long one starts a few words before the match, at the start of a word.
        let long = only(
            &format!("{}needle {}", "word ".repeat(20), "more ".repeat(100)),
            "needle",
        );
        assert_eq!(long.0, format!("…{}", "word ".repeat(6)));
        assert!(long.2.chars().count() <= AFTER + 1 && long.2.ends_with('…'));
        assert_eq!(
            only(&format!("{}needle", "x".repeat(50)), "needle").0,
            format!("…{}", "x".repeat(32))
        );
    }

    /// Searches `paths`, and gives how it ended, the documents found in with how many matches each has, and how many
    /// were searched at the last word.
    fn run(paths: &[String], text: &str, limit: usize) -> (SearchEnd, Vec<(String, usize)>) {
        let mut all = Vec::new();
        let end = search(
            paths,
            &matcher(text),
            false,
            &AtomicBool::new(false),
            limit,
            |found, _| {
                all.extend(found.into_iter().map(|found| (found.path, found.matches.len())));
            },
        );
        all.sort();
        (end, all)
    }

    #[test]
    fn srch_2_6_searches_every_document_passing_over_what_cant_be_read() {
        let dir = tempfile::tempdir().expect("dir");
        let write = |name: &str, text: &str| {
            let path = dir.path().join(name);
            fs::write(&path, text).expect("write");
            path.to_str().expect("Unicode").to_string()
        };
        let a = write("a.md", "word word");
        let none = write("none.md", "nothing");
        let b = write("b.markdown", "word");
        let other = write("secrets.txt", "word");
        let gone = dir.path().join("gone.md").to_str().expect("Unicode").to_string();
        let paths = [a.clone(), none, b.clone(), other, gone];
        assert_eq!(run(&paths, "word", 100), (SearchEnd::Complete, vec![(a, 2), (b, 1)]));
        let (end, found) = run(&paths, "word", 1);
        assert_eq!(end, SearchEnd::Limit);
        assert_eq!(found.iter().map(|(_, count)| count).sum::<usize>(), 1);
        let stopped = search(&paths, &matcher("word"), false, &AtomicBool::new(true), 100, |_, _| {
            panic!("nothing is searched")
        });
        assert_eq!(stopped, SearchEnd::Stopped);
        assert_eq!(run(&[], "word", 100), (SearchEnd::Complete, Vec::new()));
    }

    /// Not run with the rest, since it measures this computer: `cargo test --release -- --ignored --nocapture srch_2_6`.
    #[test]
    #[ignore = "a measurement"]
    fn srch_2_6_measures_a_folder_of_2000_documents() {
        let dir = tempfile::tempdir().expect("dir");
        let text = include_str!("../../../docs/02-architecture.md");
        let paths: Vec<String> = (0..2000)
            .map(|index| {
                let path = dir.path().join(format!("{index}.md"));
                fs::write(
                    &path,
                    format!("# Document {index}\n\n{}", &text[..text.floor_char_boundary(15_000)]),
                )
                .expect("write");
                path.to_str().expect("Unicode").to_string()
            })
            .collect();
        for text in ["no such words", "folder", "document 77"] {
            let started = Instant::now();
            let (end, found) = run(&paths, text, MATCH_LIMIT);
            println!(
                "{text:?}: {end:?}, in {} documents, {:?}",
                found.len(),
                started.elapsed()
            );
        }
    }
}
