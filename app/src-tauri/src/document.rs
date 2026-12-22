//! Reading a document: its bytes from disk, decoded as text (VIEW-7.1, VIEW-7.2), retried while it's caught mid-save
//! (VIEW-5.5), and never more than [`READ_LIMIT`] of them (VIEW-7.6). Nothing here writes (APP-5.4).

use serde::Serialize;
use std::fs;
use std::io::{self, Read};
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
    /// Nothing is at the path, or something that isn't a file, such as a folder. A path whose drive or share can't be reached is unreadable instead.
    NotFound,
    /// The file is there but couldn't be read, such as for want of permission or being locked (VIEW-7.5).
    Unreadable { message: String },
    /// The file is over [`READ_LIMIT`], so it isn't read (VIEW-7.6). `size` is its size in bytes, as far as it was
    /// read or as the system gives it.
    TooLarge { size: u64 },
}

/// Why a file whose drive or share can't be reached isn't read (HOME-3.2).
const UNREACHABLE: &str = "The drive or share it's on can't be reached.";

/// The largest file read, in bytes: anything larger could hold up the window or run out its memory (VIEW-7.6, owner,
/// 2026-12-05).
pub const READ_LIMIT: u64 = 10 * 1024 * 1024;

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
/// A read is retried every [`RETRY_EVERY`] for up to [`RETRY_FOR`] while the file looks caught mid-save (VIEW-5.5):
/// when it can't be read for any reason but its being gone, since an editor may hold it locked while saving; when it
/// changed while it was read, so what was read may be half of it; and, with `reload`, when it's empty, since many
/// editors empty a file before writing it. On first opening a file, empty means empty (VIEW-7.3). After that, the
/// last attempt is what's shown.
pub fn read_document(path: &Path, reload: bool) -> Result<Document, ReadError> {
    if !is_markdown(path) {
        return Err(ReadError::NotMarkdown);
    }
    let started = Instant::now();
    loop {
        let (attempt, changing) = match read_once(path) {
            Ok(Attempt::Settled(document)) => (Ok(document), false),
            Ok(Attempt::Changing(document)) => (Ok(document), true),
            Err(error) => (Err(error), false),
        };
        let worth_retrying = changing
            || match &attempt {
                Ok(document) => reload && document.size == 0,
                // A drive or share out of reach won't be back within the second, as a file being saved would.
                Err(ReadError::Unreadable { message }) => message != UNREACHABLE,
                Err(_) => false,
            };
        if !worth_retrying || started.elapsed() >= RETRY_FOR {
            return attempt;
        }
        thread::sleep(RETRY_EVERY);
    }
}

/// Reads and decodes a document once, as it is now, for a search of many: one that can't be read is passed over.
pub fn read_now(path: &Path) -> Result<Document, ReadError> {
    if !is_markdown(path) {
        return Err(ReadError::NotMarkdown);
    }
    read_once(path).map(|(Attempt::Settled(document) | Attempt::Changing(document))| document)
}

/// A file as read: unchanged while it was read, or changing, so what was read may be part of one version and part of
/// another.
enum Attempt {
    Settled(Document),
    Changing(Document),
}

fn read_once(path: &Path) -> Result<Attempt, ReadError> {
    // On Windows a folder can't be opened as a file, which would look like a file that can't be read, and opening a
    // named pipe waits until something writes to it, which may be for ever.
    if path.metadata().is_ok_and(|meta| !meta.is_file()) {
        return Err(ReadError::NotFound);
    }
    let unreadable = |error: io::Error| match error.kind() {
        _ if crate::paths::is_missing(path, &error) => ReadError::NotFound,
        _ if crate::paths::is_gone(&error) => ReadError::Unreadable {
            message: UNREACHABLE.to_owned(),
        },
        _ => ReadError::Unreadable {
            message: error.to_string(),
        },
    };
    let mut file = fs::File::open(path).map_err(unreadable)?;
    let before = file.metadata().map_err(unreadable)?;
    if before.len() > READ_LIMIT {
        return Err(ReadError::TooLarge { size: before.len() });
    }
    // A file that grows past the limit while it's read stops being read there.
    let mut bytes = Vec::with_capacity(usize::try_from(before.len()).unwrap_or(0));
    file.by_ref()
        .take(READ_LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(unreadable)?;
    let size = bytes.len() as u64;
    if size > READ_LIMIT {
        let size = file.metadata().map_or(size, |after| after.len().max(size));
        return Err(ReadError::TooLarge { size });
    }
    let settled = unchanged(&before, fs::metadata(path).ok().as_ref(), size);
    let (text, not_utf8) = decode(&bytes);
    let document = Document { text, size, not_utf8 };
    Ok(if settled {
        Attempt::Settled(document)
    } else {
        Attempt::Changing(document)
    })
}

/// Whether a file was unchanged while `read` bytes of it were read: `after`, the file at its path once they were, is
/// still there, with the size and time of change it had `before`, and all of it was read. A save that replaces the
/// file, writes to it or empties it while it's read changes one of them.
fn unchanged(before: &fs::Metadata, after: Option<&fs::Metadata>, read: u64) -> bool {
    after.is_some_and(|after| {
        read == before.len() && after.len() == before.len() && after.modified().ok() == before.modified().ok()
    })
}

/// Decodes a file's bytes: UTF-8 with or without a byte-order mark, or UTF-16 with one (VIEW-7.1). Bytes that aren't
/// valid in the encoding are replaced, and the result says so (VIEW-7.2).
///
/// Anything else says it isn't UTF-8 too, decoded as well as can be told: UTF-32 with a byte-order mark as UTF-32;
/// and a file with NULs in it, which text in UTF-8 never has, as UTF-16 without a byte-order mark when nearly all of
/// them fall on one side of each pair of bytes, as ASCII's do, and there are enough of them, and otherwise as UTF-8. A file without a byte-order
/// mark that isn't UTF-8 is read as UTF-8 that way.
pub fn decode(bytes: &[u8]) -> (String, bool) {
    if let Some(rest) = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        return decode_utf8(rest);
    }
    // UTF-32's little-endian mark starts like UTF-16's, so it's looked for first.
    if let Some(rest) = bytes.strip_prefix(&[0xFF, 0xFE, 0x00, 0x00]) {
        return (decode_utf32(rest, u32::from_le_bytes), true);
    }
    if let Some(rest) = bytes.strip_prefix(&[0x00, 0x00, 0xFE, 0xFF]) {
        return (decode_utf32(rest, u32::from_be_bytes), true);
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        return decode_utf16(rest, u16::from_le_bytes);
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFE, 0xFF]) {
        return decode_utf16(rest, u16::from_be_bytes);
    }
    let nuls = bytes.iter().filter(|byte| **byte == 0).count();
    if nuls > 0 {
        // In UTF-16 little-endian, ASCII's NULs are the second byte of each pair; in big-endian, the first.
        let second = bytes.iter().skip(1).step_by(2).filter(|byte| **byte == 0).count();
        let first = nuls - second;
        // Text in UTF-16 has an even number of bytes, and Markdown is mostly ASCII, so at least a quarter of its
        // pairs have a NUL on that side; a stray NUL in UTF-8 has neither.
        let utf16 = |side: usize| bytes.len().is_multiple_of(2) && side * 8 >= bytes.len() && side * 10 >= nuls * 9;
        let text = if utf16(second) {
            decode_utf16(bytes, u16::from_le_bytes).0
        } else if utf16(first) {
            decode_utf16(bytes, u16::from_be_bytes).0
        } else {
            decode_utf8(bytes).0
        };
        return (text, true);
    }
    decode_utf8(bytes)
}

fn decode_utf8(bytes: &[u8]) -> (String, bool) {
    match std::str::from_utf8(bytes) {
        Ok(text) => (text.to_owned(), false),
        Err(_) => (String::from_utf8_lossy(bytes).into_owned(), true),
    }
}

fn decode_utf32(bytes: &[u8], unit: fn([u8; 4]) -> u32) -> String {
    let (units, odd) = bytes.as_chunks::<4>();
    let mut text: String = units
        .iter()
        .map(|four| char::from_u32(unit(*four)).unwrap_or(char::REPLACEMENT_CHARACTER))
        .collect();
    if !odd.is_empty() {
        text.push(char::REPLACEMENT_CHARACTER);
    }
    text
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
    fn view_7_2_says_so_for_utf16_without_a_bom() {
        let text = "# Café\r\nnaïve";
        let le: Vec<u8> = text.encode_utf16().flat_map(u16::to_le_bytes).collect();
        let be: Vec<u8> = text.encode_utf16().flat_map(u16::to_be_bytes).collect();
        assert_eq!(decode(&le), (text.to_owned(), true));
        assert_eq!(decode(&be), (text.to_owned(), true));
    }

    #[test]
    fn view_7_2_says_so_for_utf32_with_a_bom() {
        let text = "# Café 😀";
        let le: Vec<u8> = [0xFF, 0xFE, 0, 0]
            .into_iter()
            .chain(text.chars().flat_map(|c| u32::from(c).to_le_bytes()))
            .collect();
        let be: Vec<u8> = [0, 0, 0xFE, 0xFF]
            .into_iter()
            .chain(text.chars().flat_map(|c| u32::from(c).to_be_bytes()))
            .collect();
        assert_eq!(decode(&le), (text.to_owned(), true));
        assert_eq!(decode(&be), (text.to_owned(), true));
        // A value past what a character can be, then a stray byte at the end.
        assert_eq!(
            decode(&[0xFF, 0xFE, 0, 0, 0, 0, 0x11, 0, 0x41]),
            ("\u{FFFD}\u{FFFD}".to_owned(), true)
        );
    }

    #[test]
    fn view_7_2_says_so_for_utf8_with_nuls_in_it() {
        assert_eq!(decode(b"a\0b\0\0c"), ("a\0b\0\0c".to_owned(), true));
        // One stray NUL, on either side of a pair of bytes, in a file of even length.
        assert_eq!(decode(b"# Hello\0 world"), ("# Hello\0 world".to_owned(), true));
        assert_eq!(decode(b"# Hi\0 world!"), ("# Hi\0 world!".to_owned(), true));
    }

    #[test]
    fn view_7_6_a_file_over_the_limit_isnt_read() {
        let dir = temp_dir();
        let path = dir.path().join("huge.md");
        let file = fs::File::create(&path).expect("create");
        file.set_len(READ_LIMIT + 1).expect("set the size");
        drop(file);
        let started = Instant::now();
        assert_eq!(
            read_document(&path, true),
            Err(ReadError::TooLarge { size: READ_LIMIT + 1 })
        );
        assert!(started.elapsed() < RETRY_FOR);
    }

    #[test]
    fn view_7_6_a_file_at_the_limit_is_read() {
        let dir = temp_dir();
        let path = dir.path().join("large.md");
        fs::write(&path, "a".repeat(usize::try_from(READ_LIMIT).expect("fits"))).expect("write");
        assert_eq!(read_document(&path, false).expect("read").size, READ_LIMIT);
    }

    #[test]
    fn view_5_5_a_file_that_changed_while_it_was_read_is_read_again() {
        let dir = temp_dir();
        let path = dir.path().join("saving.md");
        fs::write(&path, "# Half").expect("write");
        let before = fs::metadata(&path).expect("metadata");
        assert!(unchanged(&before, Some(&before), 6));
        // Part of it read; then written to; then the same size but changed since; then gone.
        assert!(!unchanged(&before, Some(&before), 3));
        fs::write(&path, "# Half saved").expect("write");
        assert!(!unchanged(&before, Some(&fs::metadata(&path).expect("metadata")), 6));
        fs::write(&path, "# Done").expect("write");
        let file = fs::File::options().write(true).open(&path).expect("open");
        file.set_modified(before.modified().expect("a time") + Duration::from_secs(5))
            .expect("set the time");
        assert!(!unchanged(&before, Some(&file.metadata().expect("metadata")), 6));
        assert!(!unchanged(&before, None, 6));
    }

    #[test]
    fn view_5_5_view_7_5_a_file_that_stays_unreadable_is_retried_then_reported() {
        let dir = temp_dir();
        let path = dir.path().join("locked.md");
        fs::write(&path, "# Locked").expect("write");
        let locked = lock(&path);
        let started = Instant::now();
        assert!(matches!(read_document(&path, true), Err(ReadError::Unreadable { .. })));
        assert!(started.elapsed() >= RETRY_FOR);
        drop(locked);
    }

    #[test]
    fn view_5_5_a_file_readable_again_within_a_second_is_read() {
        let dir = temp_dir();
        let path = dir.path().join("locked.md");
        fs::write(&path, "# Saved").expect("write");
        let locked = lock(&path);
        let unlocker = thread::spawn(move || {
            thread::sleep(Duration::from_millis(250));
            drop(locked);
        });
        let document = read_document(&path, true).expect("read");
        unlocker.join().expect("unlocker");
        assert_eq!(document.text, "# Saved");
    }

    /// Makes a file unreadable until what's returned is dropped: on Windows by holding it open with no sharing, as an
    /// editor saving it may; elsewhere by taking away permission to read it.
    fn lock(path: &Path) -> Locked {
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            Locked(
                fs::File::options()
                    .read(true)
                    .share_mode(0)
                    .open(path)
                    .expect("open with no sharing"),
            )
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(path, fs::Permissions::from_mode(0o000)).expect("take away permission");
            Locked(path.to_path_buf())
        }
    }

    #[cfg(windows)]
    struct Locked(#[allow(dead_code, reason = "held only to keep the file locked")] fs::File);

    #[cfg(unix)]
    struct Locked(std::path::PathBuf);

    #[cfg(unix)]
    impl Drop for Locked {
        fn drop(&mut self) {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&self.0, fs::Permissions::from_mode(0o644));
        }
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

    #[cfg(unix)]
    #[test]
    fn app_4_1_a_named_pipe_is_never_waited_on() {
        let dir = temp_dir();
        let pipe = crate::paths::tests::named_pipe(dir.path());
        let (sender, read) = std::sync::mpsc::channel();
        thread::spawn(move || sender.send(read_document(&pipe, true)));
        let read = read.recv_timeout(Duration::from_secs(5)).expect("an answer");
        assert_eq!(read, Err(ReadError::NotFound));
    }

    #[test]
    fn home_3_2_a_file_whose_drive_isnt_there_is_unreadable_not_gone() {
        let path = crate::paths::tests::unreachable_path();
        let started = Instant::now();
        assert_eq!(
            read_document(&path, true),
            Err(ReadError::Unreadable {
                message: UNREACHABLE.to_owned()
            })
        );
        // It isn't retried as a file being saved is.
        assert!(started.elapsed() < RETRY_FOR);
    }

    #[test]
    fn reports_the_size_on_disk() {
        let dir = temp_dir();
        let path = dir.path().join("a.md");
        fs::write(&path, "\u{FEFF}abc").expect("write");
        assert_eq!(read_document(&path, false).expect("read").size, 6);
    }
}
