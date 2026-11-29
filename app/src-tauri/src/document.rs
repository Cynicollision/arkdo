//! Reading a document: its bytes from disk, decoded as text (VIEW-7.1, VIEW-7.2), retried while it's caught mid-save
//! (VIEW-5.5). Nothing here writes (APP-5.4).

use serde::Serialize;
use std::fs;
use std::io;
use std::path::Path;
use std::thread;
use std::time::{Duration, Instant};

/// A document's text, as the core read it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Document {
    /// The text, with any byte-order mark removed.
    pub text: String,
    /// The size of the file on disk, in bytes.
    pub size: u64,
    /// The file isn't UTF-8 or UTF-16 with a byte-order mark, so bytes that weren't valid were replaced (VIEW-7.2).
    pub not_utf8: bool,
}

/// Why a document couldn't be read.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ReadError {
    /// The path doesn't end in `.md` or `.markdown` (FILE-1.5).
    NotMarkdown,
    /// Nothing is at the path, or it's a folder.
    NotFound,
    /// The file is there but couldn't be read, such as for want of permission or being locked (VIEW-7.5).
    Unreadable { message: String },
}

/// Whether a path names a document: a file ending in `.md` or `.markdown`, in any case (FILE-1.5).
pub fn is_markdown(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case("md") || extension.eq_ignore_ascii_case("markdown"))
}

/// How long a read is retried for while the file looks caught mid-save (VIEW-5.5).
const RETRY_FOR: Duration = Duration::from_secs(1);
const RETRY_EVERY: Duration = Duration::from_millis(100);

/// Reads and decodes a document.
///
/// A read that fails for any reason but the file being gone is retried for up to a second, since an editor may hold
/// it locked while saving. With `reload`, an empty file is retried too, since many editors empty a file before
/// writing it (VIEW-5.5). On first opening a file, empty means empty (VIEW-7.3).
pub fn read_document(path: &Path, reload: bool) -> Result<Document, ReadError> {
    if !is_markdown(path) {
        return Err(ReadError::NotMarkdown);
    }
    let started = Instant::now();
    loop {
        let attempt = read_once(path);
        let worth_retrying = match &attempt {
            Ok(document) => reload && document.size == 0,
            Err(ReadError::Unreadable { .. }) => true,
            Err(_) => false,
        };
        if !worth_retrying || started.elapsed() >= RETRY_FOR {
            return attempt;
        }
        thread::sleep(RETRY_EVERY);
    }
}

fn read_once(path: &Path) -> Result<Document, ReadError> {
    if path.is_dir() {
        return Err(ReadError::NotFound);
    }
    let bytes = fs::read(path).map_err(|error| match error.kind() {
        io::ErrorKind::NotFound => ReadError::NotFound,
        _ => ReadError::Unreadable {
            message: error.to_string(),
        },
    })?;
    let size = bytes.len() as u64;
    let (text, not_utf8) = decode(&bytes);
    Ok(Document { text, size, not_utf8 })
}

/// Decodes a file's bytes: UTF-8 with or without a byte-order mark, or UTF-16 with one (VIEW-7.1). Bytes that aren't
/// valid in the encoding are replaced, and the result says so (VIEW-7.2). A file without a byte-order mark that isn't
/// UTF-8 is read as UTF-8 that way.
pub fn decode(bytes: &[u8]) -> (String, bool) {
    if let Some(rest) = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        return decode_utf8(rest);
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        return decode_utf16(rest, u16::from_le_bytes);
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFE, 0xFF]) {
        return decode_utf16(rest, u16::from_be_bytes);
    }
    decode_utf8(bytes)
}

fn decode_utf8(bytes: &[u8]) -> (String, bool) {
    match std::str::from_utf8(bytes) {
        Ok(text) => (text.to_owned(), false),
        Err(_) => (String::from_utf8_lossy(bytes).into_owned(), true),
    }
}

fn decode_utf16(bytes: &[u8], unit: fn([u8; 2]) -> u16) -> (String, bool) {
    let (pairs, odd) = bytes.as_chunks::<2>();
    let mut replaced = !odd.is_empty();
    let mut text: String = char::decode_utf16(pairs.iter().map(|pair| unit(*pair)))
        .map(|decoded| {
            decoded.unwrap_or_else(|_| {
                replaced = true;
                char::REPLACEMENT_CHARACTER
            })
        })
        .collect();
    if !odd.is_empty() {
        text.push(char::REPLACEMENT_CHARACTER);
    }
    (text, replaced)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir() -> tempfile::TempDir {
        tempfile::tempdir().expect("a temporary folder")
    }

    #[test]
    fn file_1_5_opens_only_md_and_markdown_in_any_case() {
        for name in ["a.md", "a.MD", "a.markdown", "a.Markdown", "dir.x/a.md"] {
            assert!(is_markdown(Path::new(name)), "{name}");
        }
        for name in ["a.txt", "a", "a.md.txt", ".md", "a.mdx"] {
            assert!(!is_markdown(Path::new(name)), "{name}");
        }
    }

    #[test]
    fn file_1_5_refuses_to_read_anything_else() {
        let dir = temp_dir();
        let path = dir.path().join("notes.txt");
        fs::write(&path, "text").expect("write");
        assert_eq!(read_document(&path, false), Err(ReadError::NotMarkdown));
    }

    #[test]
    fn view_7_1_reads_utf8_with_and_without_a_bom() {
        assert_eq!(decode("# Café".as_bytes()), ("# Café".to_owned(), false));
        assert_eq!(decode(b"\xEF\xBB\xBF# Caf\xC3\xA9"), ("# Café".to_owned(), false));
    }

    #[test]
    fn view_7_1_reads_utf16_with_a_bom_either_way_round() {
        let text = "# Café\r\nnaïve";
        let le: Vec<u8> = [0xFF, 0xFE]
            .into_iter()
            .chain(text.encode_utf16().flat_map(u16::to_le_bytes))
            .collect();
        let be: Vec<u8> = [0xFE, 0xFF]
            .into_iter()
            .chain(text.encode_utf16().flat_map(u16::to_be_bytes))
            .collect();
        assert_eq!(decode(&le), (text.to_owned(), false));
        assert_eq!(decode(&be), (text.to_owned(), false));
    }

    #[test]
    fn view_7_2_replaces_bytes_that_arent_valid_and_says_so() {
        // "Café" in Windows-1252, with and without a UTF-8 byte-order mark before it.
        assert_eq!(decode(b"Caf\xE9"), ("Caf\u{FFFD}".to_owned(), true));
        assert_eq!(decode(b"\xEF\xBB\xBFCaf\xE9"), ("Caf\u{FFFD}".to_owned(), true));
    }

    #[test]
    fn view_7_2_says_so_for_utf16_that_isnt_valid() {
        // A lone high surrogate, then a stray byte at the end.
        assert_eq!(
            decode(&[0xFF, 0xFE, 0x00, 0xD8, 0x41, 0x00]),
            ("\u{FFFD}A".to_owned(), true)
        );
        assert_eq!(decode(&[0xFF, 0xFE, 0x41, 0x00, 0x42]), ("A\u{FFFD}".to_owned(), true));
    }

    #[test]
    fn view_7_3_an_empty_file_reads_as_empty_at_once() {
        let dir = temp_dir();
        let path = dir.path().join("empty.md");
        fs::write(&path, "").expect("write");
        let started = Instant::now();
        let document = read_document(&path, false).expect("read");
        assert_eq!(document.text, "");
        assert!(started.elapsed() < RETRY_FOR);
    }

    #[test]
    fn view_5_5_an_emptied_file_is_read_again_until_its_content_is_back() {
        let dir = temp_dir();
        let path = dir.path().join("saving.md");
        fs::write(&path, "").expect("write");
        let writer = {
            let path = path.clone();
            thread::spawn(move || {
                thread::sleep(Duration::from_millis(250));
                fs::write(&path, "# Saved").expect("write");
            })
        };
        let document = read_document(&path, true).expect("read");
        writer.join().expect("writer");
        assert_eq!(document.text, "# Saved");
    }

    #[test]
    fn view_5_5_a_file_still_empty_after_a_second_is_shown_empty() {
        let dir = temp_dir();
        let path = dir.path().join("empty.md");
        fs::write(&path, "").expect("write");
        let started = Instant::now();
        assert_eq!(read_document(&path, true).expect("read").text, "");
        assert!(started.elapsed() >= RETRY_FOR);
    }

    #[test]
    fn a_missing_file_or_a_folder_is_not_found_at_once() {
        let dir = temp_dir();
        assert_eq!(
            read_document(&dir.path().join("gone.md"), true),
            Err(ReadError::NotFound)
        );
        let folder = dir.path().join("folder.md");
        fs::create_dir(&folder).expect("mkdir");
        assert_eq!(read_document(&folder, true), Err(ReadError::NotFound));
    }

    #[test]
    fn reports_the_size_on_disk() {
        let dir = temp_dir();
        let path = dir.path().join("a.md");
        fs::write(&path, "\u{FEFF}abc").expect("write");
        assert_eq!(read_document(&path, false).expect("read").size, 6);
    }
}
