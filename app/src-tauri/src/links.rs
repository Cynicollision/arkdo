//! Where a document's links and images lead outside the document view: web and mail links open in the system's
//! default app (VIEW-3.3), images on disk are let through the asset protocol one file at a time (VIEW-3.6), and
//! nothing navigates the app's own window away from the app (APP-5.5).

use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::Url;

/// The schemes a link may open outside the app (VIEW-3.3). Anything else does nothing.
const OPENED_SCHEMES: [&str; 3] = ["http", "https", "mailto"];

/// The extensions of the files an image in a document may load (VIEW-3.6). A document can name any file as an
/// image, so only these are let through the asset protocol.
const IMAGE_EXTENSIONS: [&str; 12] = [
    "apng", "avif", "bmp", "gif", "ico", "jpeg", "jpg", "png", "svg", "tif", "tiff", "webp",
];

/// A web or mail link, read the way a browser would and written out again, or nothing if it's any other kind. What
/// comes back is always a URL with one of [`OPENED_SCHEMES`], so the system can't take it for a program to run.
pub fn web_link(address: &str) -> Option<Url> {
    let url = Url::parse(address).ok()?;
    OPENED_SCHEMES.contains(&url.scheme()).then_some(url)
}

/// What an image in a document turned out to be.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ImageAccess {
    /// An image file, which the asset protocol now serves.
    Allowed,
    /// Nothing is there, or it can't be reached.
    Missing,
    /// A file that isn't an image, or a folder, which the asset protocol doesn't serve.
    NotImage,
}

/// Where an image in a document really is, following links, if it's an image file. The extension that counts is
/// the real file's, so a link named `a.png` to a file that isn't an image isn't let through.
pub fn image_file(path: &Path) -> Result<PathBuf, ImageAccess> {
    let real = path.canonicalize().map_err(|_| ImageAccess::Missing)?;
    if !real.is_file() || !is_image(&real) {
        return Err(ImageAccess::NotImage);
    }
    Ok(real)
}

fn is_image(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| IMAGE_EXTENSIONS.contains(&extension.to_ascii_lowercase().as_str()))
}

/// The main window's pages. `tauri://localhost` isn't a scheme the URL standard knows, so without a slash its path is
/// empty rather than `/`.
pub const MAIN_PAGES: [&str; 3] = ["", "/", "/index.html"];

/// The diagrams window's page (`diagrams.rs`).
pub const DIAGRAM_PAGES: [&str; 1] = ["/diagram.html"];

/// The project's page on GitHub, which About and the Help menu open (APP-6.1).
pub const REPOSITORY: &str = env!("CARGO_PKG_REPOSITORY");

/// The project's credits there, which **Credits and Licenses** opens (APP-6.2).
pub const CREDITS: &str = concat!(env!("CARGO_PKG_REPOSITORY"), "/blob/main/CREDITS.md");

/// Whether a window may show this address: only its own `pages` of the app, from its build or, in development, from
/// the dev server (APP-5.5). Any other path on the app's origin would serve `index.html` too, reloading the app.
pub fn is_app_page(url: &Url, dev_server: Option<&Url>, pages: &[&str]) -> bool {
    is_app_page_on(cfg!(windows), url, dev_server, pages)
}

/// [`is_app_page`] as Windows' webview serves the app or as the Mac's does, so both are tested on either.
fn is_app_page_on(windows: bool, url: &Url, dev_server: Option<&Url>, pages: &[&str]) -> bool {
    // `http://tauri.localhost` on Windows, since `useHttpsScheme` is off, and `tauri://localhost` on the Mac.
    let (scheme, host) = if windows {
        ("http", "tauri.localhost")
    } else {
        ("tauri", "localhost")
    };
    let built = url.scheme() == scheme && url.host_str() == Some(host) && url.port().is_none();
    let origin = built || dev_server.is_some_and(|dev| dev.origin() == url.origin());
    origin && pages.contains(&url.path())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::small_window::{ABOUT, PREFERENCES};
    use std::fs;

    /// Where the webview of the system the tests run on has the app.
    const OWN: &str = if cfg!(windows) {
        "http://tauri.localhost"
    } else {
        "tauri://localhost"
    };

    #[test]
    fn view_3_3_opens_only_web_and_mail_links() {
        for address in [
            "https://example.com/a?b#c",
            "http://example.com",
            "mailto:someone@example.com",
        ] {
            assert!(web_link(address).is_some(), "{address}");
        }
        for address in [
            "file:///C:/Windows/notepad.exe",
            "C:\\Windows\\notepad.exe",
            "javascript:alert(1)",
            "ms-settings:privacy",
            "vscode://file/a",
            "notepad.exe",
            "",
        ] {
            assert!(web_link(address).is_none(), "{address}");
        }
    }

    #[test]
    fn view_3_3_writes_the_link_out_again_as_a_url() {
        let url = web_link(" https://example.com/a b").expect("a web link");
        assert_eq!(url.as_str(), "https://example.com/a%20b");
    }

    #[test]
    fn view_3_6_lets_through_only_image_files() {
        let dir = tempfile::tempdir().expect("dir");
        let image = dir.path().join("a.PNG");
        let other = dir.path().join("secret.txt");
        fs::write(&image, "").expect("write");
        fs::write(&other, "").expect("write");
        assert_eq!(image_file(&image), Ok(image.canonicalize().expect("real path")));
        assert_eq!(image_file(&other), Err(ImageAccess::NotImage));
        assert_eq!(image_file(dir.path()), Err(ImageAccess::NotImage));
        assert_eq!(image_file(&dir.path().join("gone.png")), Err(ImageAccess::Missing));
    }

    /// A link can't be made on Windows without the right to make one, which CI's runner and a user's account don't
    /// have, so this runs on the Mac.
    #[cfg(unix)]
    #[test]
    fn view_3_6_a_link_named_as_an_image_counts_as_the_file_it_leads_to() {
        let dir = tempfile::tempdir().expect("dir");
        let secret = dir.path().join("secret.txt");
        let image = dir.path().join("real.png");
        fs::write(&secret, "").expect("write");
        fs::write(&image, "").expect("write");
        std::os::unix::fs::symlink(&secret, dir.path().join("a.png")).expect("link");
        std::os::unix::fs::symlink(&image, dir.path().join("b.txt")).expect("link");
        assert_eq!(image_file(&dir.path().join("a.png")), Err(ImageAccess::NotImage));
        assert_eq!(
            image_file(&dir.path().join("b.txt")),
            Ok(image.canonicalize().expect("real path"))
        );
    }

    #[test]
    fn view_3_6_resolves_a_path_up_a_folder() {
        let dir = tempfile::tempdir().expect("dir");
        fs::create_dir(dir.path().join("docs")).expect("mkdir");
        let image = dir.path().join("a.svg");
        fs::write(&image, "").expect("write");
        let up = dir.path().join("docs").join("..").join("a.svg");
        assert_eq!(image_file(&up), Ok(image.canonicalize().expect("real path")));
    }

    #[test]
    fn app_5_5_allows_only_the_apps_own_pages() {
        let dev = Url::parse("http://localhost:5173").expect("url");
        let allowed = |address: &str, dev_server: Option<&Url>| {
            is_app_page(&Url::parse(address).expect("url"), dev_server, &MAIN_PAGES)
        };
        for (windows, own, other) in [
            (true, "http://tauri.localhost", "tauri://localhost"),
            (false, "tauri://localhost", "http://tauri.localhost"),
        ] {
            let on = |address: &str| is_app_page_on(windows, &Url::parse(address).expect("url"), None, &MAIN_PAGES);
            assert!(on(&format!("{own}/index.html")), "{own}");
            assert!(on(&format!("{own}/")), "{own}");
            assert!(!on(&format!("{own}:8080/")), "{own} at a port");
            assert!(!on(&format!("{other}/")), "{other} is the other system's");
            assert!(!on("https://tauri.localhost/"));
        }
        assert!(allowed("http://localhost:5173/index.html", Some(&dev)));
        assert!(!allowed("http://localhost:5173/", None));
        assert!(!allowed("http://localhost:8080/", Some(&dev)));
        assert!(!allowed("https://example.com/", Some(&dev)));
        assert!(!allowed("file:///C:/docs/a.md", None));
        assert!(!allowed("tauri://example.com/", None));
        assert!(!allowed("http://tauri.localhost.example.com/", None));
    }

    #[test]
    fn app_5_5_allows_only_the_apps_own_pages_on_its_origin() {
        let dev = Url::parse("http://localhost:5173").expect("url");
        let allowed = |address: &str, dev_server: Option<&Url>| {
            is_app_page(&Url::parse(address).expect("url"), dev_server, &MAIN_PAGES)
        };
        for page in ["/", "/index.html", "/index.html?a=1#top"] {
            assert!(allowed(&format!("{OWN}{page}"), None), "{page}");
            assert!(allowed(&format!("http://localhost:5173{page}"), Some(&dev)), "{page}");
        }
        assert!(allowed(OWN, None), "the root without a slash");
        for page in [
            "/other.md",
            "/docs/a.md",
            "/src/main.ts",
            "/index.html/x",
            "/diagram.html",
            "/DIAGRAM.HTML",
            "/preferences.html",
            "/about.html",
            "/assets/a.js",
        ] {
            assert!(!allowed(&format!("{OWN}{page}"), None), "{page}");
            assert!(!allowed(&format!("http://localhost:5173{page}"), Some(&dev)), "{page}");
        }
    }

    #[test]
    fn app_5_5_the_diagrams_window_shows_only_the_diagrams_page() {
        let dev = Url::parse("http://localhost:5173").expect("url");
        let allowed = |address: &str| is_app_page(&Url::parse(address).expect("url"), Some(&dev), &DIAGRAM_PAGES);
        assert!(allowed(&format!("{OWN}/diagram.html")));
        assert!(allowed("http://localhost:5173/diagram.html"));
        for address in [
            OWN,
            &format!("{OWN}/"),
            &format!("{OWN}/index.html"),
            "https://example.com/diagram.html",
            "file:///C:/docs/diagram.html",
        ] {
            assert!(!allowed(address), "{address}");
        }
    }

    #[test]
    fn app_5_5_each_small_window_shows_only_its_own_page() {
        let dev = Url::parse("http://localhost:5173").expect("url");
        for (small, other) in [(&PREFERENCES, &ABOUT), (&ABOUT, &PREFERENCES)] {
            let page = small.page;
            let allowed = |address: &str| is_app_page(&Url::parse(address).expect("url"), Some(&dev), &[page]);
            assert!(allowed(&format!("{OWN}{page}")));
            assert!(allowed(&format!("http://localhost:5173{page}")));
            for address in [
                OWN,
                &format!("{OWN}/index.html"),
                &format!("{OWN}/diagram.html"),
                &format!("{OWN}{}", other.page),
                &format!("https://example.com{page}"),
            ] {
                assert!(!allowed(address), "{page}: {address}");
            }
        }
    }

    #[test]
    fn app_6_1_the_repository_and_its_credits_are_web_pages() {
        for address in [REPOSITORY, CREDITS] {
            let url = web_link(address).expect("a web link");
            assert_eq!((url.scheme(), url.host_str()), ("https", Some("github.com")));
        }
        // The page is the file at the repository's root.
        assert!(CREDITS.ends_with("/blob/main/CREDITS.md"));
        assert!(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../CREDITS.md").is_file());
    }
}
