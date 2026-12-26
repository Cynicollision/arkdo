//! The app's menus and context menus, the system's own (APP-3.5, APP-1.5). An item appears once the task that builds
//! its feature does (APP-3.1). Choosing one sends its id to the front end as a [`crate::events::MENU`] event, except
//! **Exit**, which the core handles itself, once the front end has saved the session (`ask_to_close`),
//! **Preferences…** and **About Arkdo**, whose windows the core opens (`small_window.rs`), **Credits and Licenses** and **Arkdo on GitHub**, and **Open Recent**'s items: a recent is sent to be opened as a second Arkdo's paths are ([`crate::events::OPEN_PATHS`]), and
//! **Clear Recently Opened** is done here (HOME-2.3).
//!
//! On the Mac, **File**, **View** and **Go** are the system's menu bar, with the app menu, **Edit** for the clipboard's
//! keys and Find, **Window** and **Help**, and **Exit** is the app menu's **Quit Arkdo** (APP-3.4). Elsewhere the
//! window has no menu bar: their items, **Find…**, **Search Folder…** and **Quick Open…** are one menu, in groups split by lines, that the window's ☰ button opens
//! ([`ContextMenu::AppMenu`]), which saves the menu bar's row and keeps the system's title bar (APP-3.5).
//!
//! The menus show the settings they change: **Width** and **Theme** check the one chosen, **Show Sidebar** and
//! **Show Outline** are checked while theirs is shown, and the zoom's items are
//! greyed out where they can't go further. The core keeps them in step itself, in [`sync`], whenever the settings
//! change, and the front end says what the tabs' items depend on ([`set_state`]).

use crate::settings::{Settings, Theme, Width, ZOOM_DEFAULT, ZOOM_MAX, ZOOM_MIN};
use crate::small_window::{self, SmallWindow};
use serde::Deserialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::menu::{CheckMenuItem, IsMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, Runtime, Window};

/// The ids of the menu items the front end handles, the context menus' included.
pub const OPEN_FILE: &str = "open-file";
pub const OPEN_FOLDER: &str = "open-folder";
pub const CLOSE_FOLDER: &str = "close-folder";
pub const REVEAL: &str = "reveal";
pub const ZOOM_IN: &str = "zoom-in";
pub const ZOOM_OUT: &str = "zoom-out";
pub const ACTUAL_SIZE: &str = "actual-size";
pub const COPY: &str = "copy";
pub const SELECT_ALL: &str = "select-all";
/// The document menu's **Select All**, which selects the document whatever has the keyboard.
pub const SELECT_DOCUMENT: &str = "select-document";
pub const COPY_LINK: &str = "copy-link";
pub const COPY_PATH: &str = "copy-path";
pub const REVEAL_PATH: &str = "reveal-path";
pub const COPY_SOURCE: &str = "copy-source";
pub const CLOSE_TAB: &str = "close-tab";
pub const NEXT_TAB: &str = "next-tab";
pub const PREVIOUS_TAB: &str = "previous-tab";
pub const REOPEN_TAB: &str = "reopen-tab";
pub const FIND: &str = "find";
pub const FIND_NEXT: &str = "find-next";
pub const FIND_PREVIOUS: &str = "find-previous";
pub const SEARCH_FOLDER: &str = "search-folder";
pub const QUICK_OPEN: &str = "quick-open";
pub const BACK: &str = "back";
pub const FORWARD: &str = "forward";
pub const TAB_CLOSE: &str = "tab-close";
pub const TAB_CLOSE_OTHERS: &str = "tab-close-others";
pub const TAB_CLOSE_RIGHT: &str = "tab-close-right";
pub const TAB_CLOSE_ALL: &str = "tab-close-all";
pub const TAB_CLOSE_UNPINNED: &str = "tab-close-unpinned";
pub const TAB_PIN: &str = "tab-pin";
pub const TAB_UNPIN: &str = "tab-unpin";
pub const TAB_MOVE_LEFT: &str = "tab-move-left";
pub const TAB_MOVE_RIGHT: &str = "tab-move-right";
pub const TAB_COPY_PATH: &str = "tab-copy-path";
pub const TAB_REVEAL: &str = "tab-reveal";
pub const TAB_COPY_RELATIVE_PATH: &str = "tab-copy-relative-path";
pub const COPY_RELATIVE_PATH: &str = "copy-relative-path";
pub const SHOW_SIDEBAR: &str = "show-sidebar";
pub const SHOW_OUTLINE: &str = "show-outline";
pub const EXPAND_ALL: &str = "expand-all";
pub const COLLAPSE_ALL: &str = "collapse-all";
pub const RESCAN: &str = "rescan";
pub const FOLDER_REVEAL: &str = "folder-reveal";
pub const TREE_OPEN: &str = "tree-open";
pub const TREE_REVEAL: &str = "tree-reveal";
pub const TREE_COPY_PATH: &str = "tree-copy-path";
pub const TREE_COPY_RELATIVE_PATH: &str = "tree-copy-relative-path";
/// The ▾ list's items are `tab-list-0`, `tab-list-1` and so on, by the tab's place in the unpinned row.
pub const TAB_LIST: &str = "tab-list-";
/// A recent's menu on Home (HOME-1.3).
pub const RECENT_REMOVE: &str = "recent-remove";
pub const RECENT_COPY_PATH: &str = "recent-copy-path";
pub const RECENT_REVEAL: &str = "recent-reveal";
/// **Open Recent**'s items are `recent-folder-0`, `recent-file-0` and so on, by their place in their list.
const RECENT_FOLDER: &str = "recent-folder-";
const RECENT_FILE: &str = "recent-file-";
const CLEAR_RECENT: &str = "clear-recent";
/// **Close Window**, on the Mac alone (APP-3.4).
const CLOSE_WINDOW: &str = "close-window";
/// **Preferences…**, or the Mac's **Settings…**, which the core opens itself (PREF-1.1).
const PREFERENCES: &str = "preferences";
/// **About Arkdo**, **Credits and Licenses** and **Arkdo on GitHub**, which the core opens itself (APP-6).
const ABOUT: &str = "about";
const CREDITS: &str = "credits";
const REPOSITORY: &str = "repository";
/// **Check for Updates…**, which the front end does, so the window comes back first if it's closed (APP-7.4, APP-8.4).
const CHECK_FOR_UPDATES: &str = "check-for-updates";
const EXIT: &str = "exit";

/// FILE-7.1's name for the system's file manager.
#[cfg(target_os = "macos")]
const REVEAL_LABEL: &str = "Reveal in &Finder";
#[cfg(not(target_os = "macos"))]
const REVEAL_LABEL: &str = "Reveal in File &Explorer";

/// **Next Tab** and **Previous Tab**'s keys: ⌃Tab and ⌃⇧Tab on the Mac, whose ⌘Tab is the system's, and Ctrl+Tab
/// and Ctrl+Shift+Tab elsewhere (APP-3.4, TAB-4.2).
#[cfg(target_os = "macos")]
const TAB_KEYS: (&str, &str) = ("Ctrl+Tab", "Ctrl+Shift+Tab");
#[cfg(not(target_os = "macos"))]
const TAB_KEYS: (&str, &str) = ("CmdOrCtrl+Tab", "CmdOrCtrl+Shift+Tab");

/// **Exit**, which on the Mac is the app menu's **Quit Arkdo** (APP-3.4).
#[cfg(target_os = "macos")]
const EXIT_ITEM: (&str, Option<&str>) = ("Quit Arkdo", Some("Cmd+Q"));
#[cfg(not(target_os = "macos"))]
const EXIT_ITEM: (&str, Option<&str>) = ("E&xit", None);

/// **Preferences…**, which on the Mac is the app menu's **Settings…** (APP-3.4).
#[cfg(target_os = "macos")]
const PREFERENCES_LABEL: &str = "Settings…";
#[cfg(not(target_os = "macos"))]
const PREFERENCES_LABEL: &str = "&Preferences…";

/// **Back** and **Forward**'s keys: ⌘[ and ⌘] on the Mac, and Alt+← and Alt+→ elsewhere (APP-3.4, TAB-5.3).
#[cfg(target_os = "macos")]
const BACK_KEYS: (&str, &str) = ("Cmd+[", "Cmd+]");
#[cfg(not(target_os = "macos"))]
const BACK_KEYS: (&str, &str) = ("Alt+Left", "Alt+Right");

/// The id of **Width**'s item for a width: `width-full`, `width-80`.
pub fn width_id(width: Width) -> String {
    let value = serde_json::to_value(width).expect("a width is a string");
    format!("width-{}", value.as_str().unwrap_or_default())
}

/// The id of **Theme**'s item for a theme: `theme-system`.
pub fn theme_id(theme: Theme) -> String {
    let value = serde_json::to_value(theme).expect("a theme is a string");
    format!("theme-{}", value.as_str().unwrap_or_default())
}

fn width_label(width: Width) -> &'static str {
    match width {
        Width::Full => "&Full",
        Width::Share50 => "Document at &50%",
        Width::Share60 => "Document at &60%",
        Width::Share70 => "Document at &70%",
        Width::Share80 => "Document at &80%",
        Width::Share90 => "Document at &90%",
    }
}

fn theme_label(theme: Theme) -> &'static str {
    match theme {
        Theme::System => "&System",
        Theme::Light => "&Light",
        Theme::Dark => "&Dark",
    }
}

/// A label that shows `text` as it is: `&` marks an access key, so a file name's own is doubled.
pub fn literal_label(text: &str) -> String {
    text.replace('&', "&&")
}

/// The menu bar's items that change as the app does.
pub struct Menus<R: Runtime> {
    reveal: MenuItem<R>,
    close_tab: MenuItem<R>,
    close_folder: MenuItem<R>,
    close_window: MenuItem<R>,
    /// **Edit**'s, on the Mac alone.
    select_all: MenuItem<R>,
    find: MenuItem<R>,
    /// **Edit**'s, on the Mac alone: elsewhere they're on the find bar and F3 (APP-3.5).
    find_next: MenuItem<R>,
    find_previous: MenuItem<R>,
    search_folder: MenuItem<R>,
    quick_open: MenuItem<R>,
    back: MenuItem<R>,
    forward: MenuItem<R>,
    next_tab: MenuItem<R>,
    previous_tab: MenuItem<R>,
    reopen_tab: MenuItem<R>,
    zoom_in: MenuItem<R>,
    zoom_out: MenuItem<R>,
    actual_size: MenuItem<R>,
    show_sidebar: CheckMenuItem<R>,
    show_outline: CheckMenuItem<R>,
    expand_all: MenuItem<R>,
    collapse_all: MenuItem<R>,
    widths: Vec<(Width, CheckMenuItem<R>)>,
    themes: Vec<(Theme, CheckMenuItem<R>)>,
    /// **Open Recent**, whose items are made again whenever the recents change ([`set_recents`]).
    open_recent: Submenu<R>,
    /// The ☰ button's menu, where the window has no menu bar; on the Mac, the menu bar.
    app_menu: Menu<R>,
    window: Mutex<WindowMenus>,
}

/// What the greyed-out items depend on: what the front end last said, whether the window is open (APP-8.4), and
/// which small window, Preferences or About, is in front of it.
struct WindowMenus {
    state: MenuState,
    open: bool,
    small: Option<&'static str>,
}

/// Builds the menus, showing `settings`: on the Mac as the menu bar, and elsewhere as the ☰ button's menu. `&` marks
/// each item's access key on Windows.
pub fn install<R: Runtime>(app: &AppHandle<R>, settings: &Settings) -> tauri::Result<()> {
    let open_file = MenuItem::with_id(app, OPEN_FILE, "&Open File…", true, Some("CmdOrCtrl+O"))?;
    let open_folder = MenuItem::with_id(app, OPEN_FOLDER, "Open &Folder…", true, Some("CmdOrCtrl+Shift+O"))?;
    let open_recent = Submenu::new(app, "Open Recen&t", true)?;
    let close_tab = MenuItem::with_id(app, CLOSE_TAB, "&Close Tab", false, Some("CmdOrCtrl+W"))?;
    let close_folder = MenuItem::with_id(app, CLOSE_FOLDER, "Clo&se Folder", false, None::<&str>)?;
    let close_window = MenuItem::with_id(app, CLOSE_WINDOW, "Close Window", true, Some("CmdOrCtrl+Shift+W"))?;
    let select_all = MenuItem::with_id(app, SELECT_ALL, "Select All", false, Some("CmdOrCtrl+A"))?;
    let reveal = MenuItem::with_id(app, REVEAL, REVEAL_LABEL, false, None::<&str>)?;
    let preferences = MenuItem::with_id(app, PREFERENCES, PREFERENCES_LABEL, true, Some("CmdOrCtrl+,"))?;
    let exit = MenuItem::with_id(app, EXIT, EXIT_ITEM.0, true, EXIT_ITEM.1)?;

    let zoom_in = MenuItem::with_id(app, ZOOM_IN, "Zoom &In", true, Some("CmdOrCtrl+="))?;
    let zoom_out = MenuItem::with_id(app, ZOOM_OUT, "Zoom O&ut", true, Some("CmdOrCtrl+-"))?;
    let actual_size = MenuItem::with_id(app, ACTUAL_SIZE, "Actual Si&ze", true, Some("CmdOrCtrl+0"))?;
    let widths = Width::ALL
        .iter()
        .map(|&width| {
            CheckMenuItem::with_id(app, width_id(width), width_label(width), true, false, None::<&str>)
                .map(|item| (width, item))
        })
        .collect::<tauri::Result<Vec<_>>>()?;
    let themes = Theme::ALL
        .iter()
        .map(|&theme| {
            CheckMenuItem::with_id(app, theme_id(theme), theme_label(theme), true, false, None::<&str>)
                .map(|item| (theme, item))
        })
        .collect::<tauri::Result<Vec<_>>>()?;
    let show_sidebar = CheckMenuItem::with_id(app, SHOW_SIDEBAR, "Show Sidebar", false, true, Some("CmdOrCtrl+B"))?;
    let expand_all = MenuItem::with_id(app, EXPAND_ALL, "Expand A&ll", false, None::<&str>)?;
    let collapse_all = MenuItem::with_id(app, COLLAPSE_ALL, "Collapse All", false, None::<&str>)?;
    // No access key, as no letter in its name is free (APP-3.5).
    let show_outline = CheckMenuItem::with_id(
        app,
        SHOW_OUTLINE,
        "Show Outline",
        false,
        false,
        Some("CmdOrCtrl+Shift+B"),
    )?;
    let width = Submenu::with_items(app, "&Width", true, &items(&widths))?;
    let theme = Submenu::with_items(app, "The&me", true, &items(&themes))?;

    let find = MenuItem::with_id(app, FIND, "Fin&d…", false, Some("CmdOrCtrl+F"))?;
    let find_next = MenuItem::with_id(app, FIND_NEXT, "Find Next", false, Some("CmdOrCtrl+G"))?;
    let find_previous = MenuItem::with_id(app, FIND_PREVIOUS, "Find Previous", false, Some("CmdOrCtrl+Shift+G"))?;

    let search_folder = MenuItem::with_id(app, SEARCH_FOLDER, "Se&arch Folder…", false, Some("CmdOrCtrl+Shift+F"))?;

    let quick_open = MenuItem::with_id(app, QUICK_OPEN, "&Quick Open…", true, Some("CmdOrCtrl+P"))?;

    let back = MenuItem::with_id(app, BACK, "Bac&k", false, Some(BACK_KEYS.0))?;
    let forward = MenuItem::with_id(app, FORWARD, "Forwa&rd", false, Some(BACK_KEYS.1))?;
    let next_tab = MenuItem::with_id(app, NEXT_TAB, "&Next Tab", false, Some(TAB_KEYS.0))?;
    let previous_tab = MenuItem::with_id(app, PREVIOUS_TAB, "Pre&vious Tab", false, Some(TAB_KEYS.1))?;
    let reopen_tab = MenuItem::with_id(app, REOPEN_TAB, "Reopen Closed Ta&b", false, Some("CmdOrCtrl+Shift+T"))?;

    let about = MenuItem::with_id(app, ABOUT, "&About Arkdo", true, None::<&str>)?;
    let credits = MenuItem::with_id(app, CREDITS, "&Credits and Licenses", true, None::<&str>)?;
    let updates = MenuItem::with_id(app, CHECK_FOR_UPDATES, "Check for &Updates…", true, None::<&str>)?;
    let repository = MenuItem::with_id(app, REPOSITORY, "Arkdo on &GitHub", true, None::<&str>)?;

    // The groups of items, in order, each group a menu's share of them, with a line between groups.
    let file: [&[&dyn IsMenuItem<R>]; 3] = [
        &[&open_file, &open_folder, &open_recent],
        &[&close_tab, &close_folder],
        &[&reveal],
    ];
    let view: [&[&dyn IsMenuItem<R>]; 4] = [
        &[&zoom_in, &zoom_out, &actual_size],
        &[&width, &theme],
        &[&show_sidebar, &expand_all, &collapse_all],
        &[&show_outline],
    ];
    let app_menu = if cfg!(target_os = "macos") {
        // The Mac's menu bar: the app menu, File, Edit, View, Go, Window and Help (APP-3.4). The app menu has the system's
        // own items and the app's Quit, which saves the session first as Exit does; File has no Exit.
        // ⌘C reaches the webview only through Edit's Copy, the system's own item, since WKWebView copies when the menu
        // bar sends it `copy:`; Windows' webview takes Ctrl+C itself. Cut and Paste are there the same way, for the
        // find bar's box. Select All is the app's, which selects the document alone (VIEW-6.2), or the box's text.
        // Find is in Edit, where Mac apps keep it (APP-3.4).
        let services = PredefinedMenuItem::services(app, None)?;
        let hide = PredefinedMenuItem::hide(app, None)?;
        let hide_others = PredefinedMenuItem::hide_others(app, None)?;
        let show_all = PredefinedMenuItem::show_all(app, None)?;
        let arkdo: [&[&dyn IsMenuItem<R>]; 5] = [
            &[&about, &updates],
            &[&preferences],
            &[&services],
            &[&hide, &hide_others, &show_all],
            &[&exit],
        ];
        let arkdo = Submenu::with_items(app, "Arkdo", true, &with_lines(app, &arkdo)?.items())?;
        let file: [&[&dyn IsMenuItem<R>]; 3] = [file[0], &[&close_tab, &close_folder, &close_window], file[2]];
        let file = Submenu::with_items(app, "&File", true, &with_lines(app, &file)?.items())?;
        let copy = PredefinedMenuItem::copy(app, None)?;
        let cut = PredefinedMenuItem::cut(app, None)?;
        let paste = PredefinedMenuItem::paste(app, None)?;
        let edit: [&[&dyn IsMenuItem<R>]; 3] = [
            &[&cut, &copy, &paste, &select_all],
            &[&find, &find_next, &find_previous],
            &[&search_folder],
        ];
        let edit = Submenu::with_items(app, "Edit", true, &with_lines(app, &edit)?.items())?;
        let view = Submenu::with_items(app, "&View", true, &with_lines(app, &view)?.items())?;
        let go: [&[&dyn IsMenuItem<R>]; 4] = [
            &[&back, &forward],
            &[&quick_open],
            &[&next_tab, &previous_tab],
            &[&reopen_tab],
        ];
        let go = Submenu::with_items(app, "&Go", true, &with_lines(app, &go)?.items())?;
        // The system lists the windows in the Window menu, after its own items.
        let minimize = PredefinedMenuItem::minimize(app, None)?;
        let zoom = PredefinedMenuItem::zoom(app, None)?;
        let front = PredefinedMenuItem::bring_all_to_front(app, None)?;
        let window: [&[&dyn IsMenuItem<R>]; 2] = [&[&minimize, &zoom], &[&front]];
        let window = Submenu::with_items(app, "Window", true, &with_lines(app, &window)?.items())?;
        #[cfg(target_os = "macos")]
        window.set_as_windows_menu_for_nsapp()?;
        // The system puts its search of the menus in the Help menu.
        let help = Submenu::with_items(app, "Help", true, &[&credits, &repository])?;
        #[cfg(target_os = "macos")]
        help.set_as_help_menu_for_nsapp()?;
        let bar = Menu::with_items(app, &[&arkdo, &file, &edit, &view, &go, &window, &help])?;
        app.set_menu(bar.clone())?;
        bar
    } else {
        // The ☰ button's menu: File's items first, with Find and Quick Open after the ones that open something, then
        // View's and Go's, with Help, Preferences and Exit last. Show Sidebar, Collapse All and Show Outline have no
        // access key, since the letters run out: two have a shortcut, and the sidebar has a button for the other.
        let help = Submenu::with_items(app, "&Help", true, &[&about, &credits, &updates, &repository])?;
        let last: [&[&dyn IsMenuItem<R>]; 1] = [&[&help, &preferences, &exit]];
        let find: [&[&dyn IsMenuItem<R>]; 1] = [&[&find, &search_folder, &quick_open]];
        let go: [&[&dyn IsMenuItem<R>]; 3] = [&[&back, &forward], &[&next_tab, &previous_tab], &[&reopen_tab]];
        let groups = [&file[..1], &find[..], &file[1..], &view[..], &go[..], &last[..]].concat();
        Menu::with_items(app, &with_lines(app, &groups)?.items())?
    };
    app.manage(Menus {
        reveal,
        close_tab,
        close_folder,
        close_window,
        select_all,
        find,
        find_next,
        find_previous,
        search_folder,
        quick_open,
        back,
        forward,
        next_tab,
        previous_tab,
        reopen_tab,
        zoom_in,
        zoom_out,
        actual_size,
        show_sidebar,
        show_outline,
        expand_all,
        collapse_all,
        widths,
        themes,
        open_recent,
        app_menu,
        window: Mutex::new(WindowMenus {
            state: MenuState::default(),
            open: true,
            small: None,
        }),
    });
    sync(app, settings);
    Ok(())
}

/// Groups of items with a line between each group and the next.
struct Lined<'a, R: Runtime> {
    groups: &'a [&'a [&'a dyn IsMenuItem<R>]],
    lines: Vec<PredefinedMenuItem<R>>,
}

impl<'a, R: Runtime> Lined<'a, R> {
    fn items(&self) -> Vec<&dyn IsMenuItem<R>> {
        let mut items = Vec::new();
        for (index, group) in self.groups.iter().enumerate() {
            if let Some(line) = index.checked_sub(1).and_then(|line| self.lines.get(line)) {
                items.push(line as &dyn IsMenuItem<R>);
            }
            items.extend(group.iter().copied());
        }
        items
    }
}

fn with_lines<'a, R: Runtime>(
    app: &AppHandle<R>,
    groups: &'a [&'a [&'a dyn IsMenuItem<R>]],
) -> tauri::Result<Lined<'a, R>> {
    let lines = (1..groups.len())
        .map(|_| PredefinedMenuItem::separator(app))
        .collect::<tauri::Result<Vec<_>>>()?;
    Ok(Lined { groups, lines })
}

fn items<T, R: Runtime>(checks: &[(T, CheckMenuItem<R>)]) -> Vec<&dyn IsMenuItem<R>> {
    checks.iter().map(|(_, item)| item as &dyn IsMenuItem<R>).collect()
}

/// Shows `settings` in the menu bar: the width and theme checked, **Show Sidebar** and **Show Outline** checked while
/// theirs is shown, and the
/// zoom's items greyed out where they can't go further.
pub fn sync<R: Runtime>(app: &AppHandle<R>, settings: &Settings) {
    let Some(menus) = app.try_state::<Menus<R>>() else {
        return;
    };
    for (width, item) in &menus.widths {
        let _ = item.set_checked(*width == settings.width);
    }
    for (theme, item) in &menus.themes {
        let _ = item.set_checked(*theme == settings.theme);
    }
    let _ = menus.zoom_in.set_enabled(settings.zoom < ZOOM_MAX);
    let _ = menus.zoom_out.set_enabled(settings.zoom > ZOOM_MIN);
    let _ = menus.actual_size.set_enabled(settings.zoom != ZOOM_DEFAULT);
    let _ = menus.show_sidebar.set_checked(settings.sidebar);
    let _ = menus.show_outline.set_checked(settings.outline);
}

/// Lists the recent folders, then the recent files, in **Open Recent**, ending with **Clear Recently Opened**, which
/// is greyed out with nothing to clear (HOME-2.3).
pub fn set_recents<R: Runtime>(app: &AppHandle<R>, folders: &[PathBuf], files: &[PathBuf]) {
    let Some(menus) = app.try_state::<Menus<R>>() else {
        return;
    };
    let _ = fill_recents(app, &menus.open_recent, folders, files);
}

/// **Open Recent**'s items as their ids and labels, separators left out. Not on the Mac, whose menus a test can't make.
#[cfg(all(test, not(target_os = "macos")))]
pub fn recent_items<R: Runtime>(app: &AppHandle<R>) -> Vec<(String, String)> {
    let menus = app.state::<Menus<R>>();
    menus
        .open_recent
        .items()
        .expect("its items")
        .iter()
        .filter_map(|item| {
            item.as_menuitem()
                .map(|item| (item.id().0.clone(), item.text().expect("its label")))
        })
        .collect()
}

fn fill_recents<R: Runtime>(
    app: &AppHandle<R>,
    submenu: &Submenu<R>,
    folders: &[PathBuf],
    files: &[PathBuf],
) -> tauri::Result<()> {
    for item in submenu.items()? {
        submenu.remove(&item)?;
    }
    let item = |prefix: &str, index: usize, path: &Path| {
        let label = literal_label(&path.display().to_string());
        MenuItem::with_id(app, format!("{prefix}{index}"), label, true, None::<&str>)
    };
    for (index, path) in folders.iter().enumerate() {
        submenu.append(&item(RECENT_FOLDER, index, path)?)?;
    }
    if !folders.is_empty() && !files.is_empty() {
        submenu.append(&PredefinedMenuItem::separator(app)?)?;
    }
    for (index, path) in files.iter().enumerate() {
        submenu.append(&item(RECENT_FILE, index, path)?)?;
    }
    let any = !folders.is_empty() || !files.is_empty();
    if any {
        submenu.append(&PredefinedMenuItem::separator(app)?)?;
    }
    submenu.append(&MenuItem::with_id(
        app,
        CLEAR_RECENT,
        "&Clear Recently Opened",
        any,
        None::<&str>,
    )?)
}

/// What the menu bar's greyed-out items depend on, as the front end says.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuState {
    /// A document is open: **Close Tab**, **Find…** and its steps (SRCH-1), **Show Outline** (VIEW-8.4), the Mac's **Select All** and **Reveal in File Explorer** (FILE-7.1, TAB-4.1), and, as
    /// with a folder open, **Search Folder…** (SRCH-2).
    pub document_open: bool,
    /// A folder is open: **Close Folder** (FILE-2.3), **Show Sidebar**, **Expand All** and **Collapse All** (TREE-2.3,
    /// TREE-2.6).
    pub folder_open: bool,
    /// More than one tab is open: **Next Tab** and **Previous Tab** (TAB-4.2).
    pub several_tabs: bool,
    /// A closed tab can be reopened: **Reopen Closed Tab** (TAB-4.3).
    pub closed_tabs: bool,
    /// **Back** has somewhere to go (TAB-5.3).
    pub can_go_back: bool,
    /// **Forward** has somewhere to go (TAB-5.3).
    pub can_go_forward: bool,
    /// Quick Open or the search panel shows, whose box's text the Mac's **Select All** selects with no document open.
    pub text_box: bool,
}

impl WindowMenus {
    /// A small window came to the front, or no longer is. When one takes over from the other, the two can be heard of
    /// in either order, so only the one in front can say it no longer is.
    fn small_focused(&mut self, label: &'static str, focused: bool) {
        if focused {
            self.small = Some(label);
        } else if self.small == Some(label) {
            self.small = None;
        }
    }

    /// What the items show: with the window closed, or a small window in front, as if it had nothing open, so
    /// none acts on what can't be seen or isn't in use.
    fn shown(&self) -> MenuState {
        if self.open && self.small.is_none() {
            self.state
        } else {
            MenuState::default()
        }
    }
}

/// Greys out the menu bar's items that can't apply, as the front end says.
pub fn set_state<R: Runtime>(app: &AppHandle<R>, state: MenuState) {
    change_window_menus(app, |window| window.state = state);
}

/// The window closed with the app still running, or came back (APP-8.4). On the main thread, where the front end's
/// changes are made too, so two at once never leave the older one showing.
pub fn set_window_open<R: Runtime>(app: &AppHandle<R>, open: bool) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || change_window_menus(&handle, |window| window.open = open));
}

/// Preferences or About came to the front, or no longer is.
pub fn set_small_window_focused<R: Runtime>(app: &AppHandle<R>, small: &'static SmallWindow, focused: bool) {
    let handle = app.clone();
    let _ = app
        .run_on_main_thread(move || change_window_menus(&handle, |window| window.small_focused(small.label, focused)));
}

fn change_window_menus<R: Runtime>(app: &AppHandle<R>, change: impl FnOnce(&mut WindowMenus)) {
    let Some(menus) = app.try_state::<Menus<R>>() else {
        return;
    };
    // The lock isn't held while the items change, which waits on the main thread, whose handlers take it.
    let (state, open, small) = {
        let mut window = menus.window.lock().expect("the menus' lock isn't poisoned");
        change(&mut window);
        (window.shown(), window.open, window.small.is_some())
    };
    let _ = menus.close_window.set_enabled(open || small);
    // Home has it too, so only the window being closed or behind a small one greys it out.
    let _ = menus.quick_open.set_enabled(open && !small);
    let _ = menus.select_all.set_enabled(state.document_open || state.text_box);
    for item in [&menus.find, &menus.find_next, &menus.find_previous] {
        let _ = item.set_enabled(state.document_open);
    }
    let _ = menus
        .search_folder
        .set_enabled(state.document_open || state.folder_open);
    let _ = menus.reveal.set_enabled(state.document_open);
    let _ = menus.close_tab.set_enabled(state.document_open || small);
    let _ = menus.close_folder.set_enabled(state.folder_open);
    let _ = menus.show_sidebar.set_enabled(state.folder_open);
    let _ = menus.show_outline.set_enabled(state.document_open);
    let _ = menus.expand_all.set_enabled(state.folder_open);
    let _ = menus.collapse_all.set_enabled(state.folder_open);
    let _ = menus.next_tab.set_enabled(state.several_tabs);
    let _ = menus.previous_tab.set_enabled(state.several_tabs);
    let _ = menus.reopen_tab.set_enabled(state.closed_tabs);
    let _ = menus.back.set_enabled(state.can_go_back);
    let _ = menus.forward.set_enabled(state.can_go_forward);
}

/// The context menus the front end can ask for. Their items are the core's, so a document can't put its own in them.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ContextMenu {
    /// Right-clicking the document (VIEW-6.4): **Copy** when there's a selection, **Select All**, **Copy Link** on
    /// a link, and **Copy Source** on a diagram (DIAG-4.3).
    #[serde(rename_all = "camelCase")]
    Document { selection: bool, link: bool, diagram: bool },
    /// Right-clicking the status bar's path (APP-2.3), with **Copy Relative Path** when the document is in the open
    /// folder.
    #[serde(rename_all = "camelCase")]
    Path { relative: bool },
    /// Right-clicking a tab (TAB-3): **Close Others** and **Close to the Right** only on an unpinned tab, greyed out
    /// when there's nothing for them to close; **Close Unpinned Tabs** only on a pinned tab, greyed out when no
    /// unpinned tab is open; **Move Left** and **Move Right** greyed out at its row's ends; and **Copy Relative Path**
    /// when its document is in the open folder.
    #[serde(rename_all = "camelCase")]
    Tab {
        pinned: bool,
        others: bool,
        right: bool,
        unpinned: bool,
        move_left: bool,
        move_right: bool,
        relative: bool,
    },
    /// Right-clicking a row of the tree (TREE-2.5): **Open** only on a document.
    #[serde(rename_all = "camelCase")]
    TreeRow { document: bool },
    /// The sidebar header's ⋯ menu (TREE-2.7), under the button at `x` and `y`, in the screen's pixels from the window's
    /// top left.
    #[serde(rename_all = "camelCase")]
    FolderMenu { x: f64, y: f64 },
    /// Right-clicking a recent on Home (HOME-1.3): **Reveal in File Explorer** only while it exists.
    #[serde(rename_all = "camelCase")]
    Recent { exists: bool },
    /// The ☰ button's menu at `x` and `y`, in the screen's pixels from the window's top left (APP-3.5).
    #[serde(rename_all = "camelCase")]
    AppMenu { x: f64, y: f64 },
    /// The ▾ list of the unpinned row's tabs (TAB-1.8), by name, with the active one checked, under the button at
    /// `x` and `y`, in the screen's pixels from the window's top left.
    #[serde(rename_all = "camelCase")]
    TabList {
        names: Vec<String>,
        active: Option<usize>,
        x: f64,
        y: f64,
    },
}

impl ContextMenu {
    /// Where a button's menu opens, which has its own place.
    fn place(&self) -> Option<(f64, f64)> {
        match *self {
            Self::AppMenu { x, y } | Self::FolderMenu { x, y } | Self::TabList { x, y, .. } => Some((x, y)),
            _ => None,
        }
    }
}

/// Opens a context menu, at `at` in the window, in the screen's pixels, or else at the pointer. A button's menu has its
/// own place. The page works out the screen's pixels, since only it knows what Windows' text size makes of its own
/// (APP-9.3). The item chosen comes back as a menu event, as the menu bar's do.
pub fn popup<R: Runtime>(window: &Window<R>, menu: ContextMenu, at: Option<(f64, f64)>) -> tauri::Result<()> {
    let at = menu.place().or(at);
    let Some(menu) = context_menu(window.app_handle(), menu)? else {
        return Ok(());
    };
    match at {
        Some((x, y)) => window.popup_menu_at(&menu, PhysicalPosition::new(x, y + page_top(window))),
        None => window.popup_menu(&menu),
    }
}

/// How far down the window's content its page starts, in the screen's pixels. A menu's place is from the content's top,
/// which on the Mac is under the title bar, where the page is laid out below it.
#[cfg(target_os = "macos")]
fn page_top<R: Runtime>(window: &Window<R>) -> f64 {
    small_window::covered_by_title_bar(|| window.ns_window()) * window.scale_factor().unwrap_or(1.0)
}

#[cfg(not(target_os = "macos"))]
fn page_top<R: Runtime>(_: &Window<R>) -> f64 {
    0.0
}

/// Builds a context menu, unless there's nothing to show in it. `&` marks each item's access key on Windows, each its
/// own in its menu, or pressing it would only go between the two.
fn context_menu<R: Runtime>(app: &AppHandle<R>, menu: ContextMenu) -> tauri::Result<Option<Menu<R>>> {
    let menu = match menu {
        ContextMenu::Document {
            selection,
            link,
            diagram,
        } => {
            let copy = MenuItem::with_id(app, COPY, "&Copy", selection, None::<&str>)?;
            let select_all = MenuItem::with_id(app, SELECT_DOCUMENT, "Select &All", true, None::<&str>)?;
            let separator = PredefinedMenuItem::separator(app)?;
            let copy_link = MenuItem::with_id(app, COPY_LINK, "Copy &Link", true, None::<&str>)?;
            let copy_source = MenuItem::with_id(app, COPY_SOURCE, "Copy &Source", true, None::<&str>)?;
            let mut items: Vec<&dyn IsMenuItem<R>> = vec![&copy, &select_all];
            if link || diagram {
                items.push(&separator);
            }
            if link {
                items.push(&copy_link);
            }
            if diagram {
                items.push(&copy_source);
            }
            Menu::with_items(app, &items)?
        }
        ContextMenu::Path { relative } => {
            let copy_path = MenuItem::with_id(app, COPY_PATH, "&Copy Path", true, None::<&str>)?;
            let copy_relative = MenuItem::with_id(app, COPY_RELATIVE_PATH, "Copy Re&lative Path", true, None::<&str>)?;
            let reveal = MenuItem::with_id(app, REVEAL_PATH, REVEAL_LABEL, true, None::<&str>)?;
            let mut items: Vec<&dyn IsMenuItem<R>> = vec![&copy_path];
            if relative {
                items.push(&copy_relative);
            }
            items.push(&reveal);
            Menu::with_items(app, &items)?
        }
        ContextMenu::TreeRow { document } => {
            let open = MenuItem::with_id(app, TREE_OPEN, "&Open", true, None::<&str>)?;
            let separator = PredefinedMenuItem::separator(app)?;
            let reveal = MenuItem::with_id(app, TREE_REVEAL, REVEAL_LABEL, true, None::<&str>)?;
            let copy_path = MenuItem::with_id(app, TREE_COPY_PATH, "Copy &Path", true, None::<&str>)?;
            let copy_relative =
                MenuItem::with_id(app, TREE_COPY_RELATIVE_PATH, "Copy Re&lative Path", true, None::<&str>)?;
            let mut items: Vec<&dyn IsMenuItem<R>> = Vec::new();
            if document {
                items.extend([&open as &dyn IsMenuItem<R>, &separator]);
            }
            items.extend([&reveal as &dyn IsMenuItem<R>, &copy_path, &copy_relative]);
            Menu::with_items(app, &items)?
        }
        ContextMenu::Recent { exists } => {
            let remove = MenuItem::with_id(app, RECENT_REMOVE, "&Remove from List", true, None::<&str>)?;
            let separator = PredefinedMenuItem::separator(app)?;
            let copy_path = MenuItem::with_id(app, RECENT_COPY_PATH, "Copy &Path", true, None::<&str>)?;
            let reveal = MenuItem::with_id(app, RECENT_REVEAL, REVEAL_LABEL, true, None::<&str>)?;
            let mut items: Vec<&dyn IsMenuItem<R>> = vec![&remove, &separator, &copy_path];
            if exists {
                items.push(&reveal);
            }
            Menu::with_items(app, &items)?
        }
        ContextMenu::AppMenu { .. } => {
            return Ok(app.try_state::<Menus<R>>().map(|menus| menus.app_menu.clone()));
        }
        ContextMenu::FolderMenu { .. } => Menu::with_items(
            app,
            &[
                &MenuItem::with_id(app, RESCAN, "&Rescan", true, None::<&str>)?,
                &MenuItem::with_id(app, FOLDER_REVEAL, REVEAL_LABEL, true, None::<&str>)?,
            ],
        )?,
        ContextMenu::Tab {
            pinned,
            others,
            right,
            unpinned,
            move_left,
            move_right,
            relative,
        } => {
            let close = MenuItem::with_id(app, TAB_CLOSE, "&Close", true, None::<&str>)?;
            let close_others = MenuItem::with_id(app, TAB_CLOSE_OTHERS, "Close &Others", others, None::<&str>)?;
            let close_right = MenuItem::with_id(app, TAB_CLOSE_RIGHT, "Close to the &Right", right, None::<&str>)?;
            let close_all = MenuItem::with_id(app, TAB_CLOSE_ALL, "Close &All", true, None::<&str>)?;
            // **&Unpin** has U.
            let close_unpinned =
                MenuItem::with_id(app, TAB_CLOSE_UNPINNED, "Close U&npinned Tabs", unpinned, None::<&str>)?;
            let pin = if pinned {
                MenuItem::with_id(app, TAB_UNPIN, "&Unpin", true, None::<&str>)?
            } else {
                MenuItem::with_id(app, TAB_PIN, "P&in", true, None::<&str>)?
            };
            let move_left = MenuItem::with_id(app, TAB_MOVE_LEFT, "&Move Left", move_left, None::<&str>)?;
            let move_right = MenuItem::with_id(app, TAB_MOVE_RIGHT, "Mo&ve Right", move_right, None::<&str>)?;
            let copy_path = MenuItem::with_id(app, TAB_COPY_PATH, "Copy &Path", true, None::<&str>)?;
            let copy_relative =
                MenuItem::with_id(app, TAB_COPY_RELATIVE_PATH, "Copy Re&lative Path", true, None::<&str>)?;
            let reveal = MenuItem::with_id(app, TAB_REVEAL, REVEAL_LABEL, true, None::<&str>)?;
            let first = PredefinedMenuItem::separator(app)?;
            let second = PredefinedMenuItem::separator(app)?;
            let mut items: Vec<&dyn IsMenuItem<R>> = vec![&close];
            if !pinned {
                items.extend([&close_others as &dyn IsMenuItem<R>, &close_right, &close_all]);
            }
            items.extend([&first as &dyn IsMenuItem<R>, &pin]);
            if pinned {
                items.push(&close_unpinned);
            }
            items.extend([&move_left as &dyn IsMenuItem<R>, &move_right]);
            items.extend([&second as &dyn IsMenuItem<R>, &copy_path]);
            if relative {
                items.push(&copy_relative);
            }
            items.push(&reveal);
            Menu::with_items(app, &items)?
        }
        ContextMenu::TabList { names, active, .. } => {
            // With every tab pinned, there's nothing to list.
            if names.is_empty() {
                return Ok(None);
            }
            let checks = names
                .iter()
                .enumerate()
                .map(|(index, name)| {
                    let id = format!("{TAB_LIST}{index}");
                    CheckMenuItem::with_id(app, id, literal_label(name), true, active == Some(index), None::<&str>)
                })
                .collect::<tauri::Result<Vec<_>>>()?;
            let items: Vec<&dyn IsMenuItem<R>> = checks.iter().map(|item| item as &dyn IsMenuItem<R>).collect();
            Menu::with_items(app, &items)?
        }
    };
    Ok(Some(menu))
}

/// The labels of a context menu's items, and of each menu inside it, as one list for each. Not on the Mac, whose menus a
/// test can't make.
#[cfg(all(test, not(target_os = "macos")))]
pub fn context_menu_labels<R: Runtime>(app: &AppHandle<R>, menu: ContextMenu) -> Vec<Vec<String>> {
    use tauri::menu::MenuItemKind;
    let mut lists = Vec::new();
    let mut left = vec![context_menu(app, menu).expect("the menu").expect("its items").items()];
    while let Some(items) = left.pop() {
        let mut labels = Vec::new();
        for item in items.expect("its items") {
            let label = match &item {
                MenuItemKind::MenuItem(item) => item.text(),
                MenuItemKind::Check(item) => item.text(),
                MenuItemKind::Submenu(menu) => {
                    left.push(menu.items());
                    menu.text()
                }
                _ => continue,
            };
            labels.push(label.expect("its label"));
        }
        lists.push(labels);
    }
    lists
}

pub fn handle<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    match event.id().as_ref() {
        EXIT => {
            if !crate::ask_to_close(app, true) {
                app.exit(0);
            }
        }
        // Making a window here, on the main thread, deadlocks on Windows.
        id @ (PREFERENCES | ABOUT) => {
            let small = if id == ABOUT {
                &small_window::ABOUT
            } else {
                &small_window::PREFERENCES
            };
            let app = app.clone();
            tauri::async_runtime::spawn_blocking(move || crate::commands::show_small_window(&app, small));
        }
        CREDITS => {
            tauri::async_runtime::spawn(crate::commands::open_credits());
        }
        REPOSITORY => {
            tauri::async_runtime::spawn(crate::commands::open_repository());
        }
        // The window in front is the one they're for, as ⌘W is in any Mac app.
        CLOSE_TAB | CLOSE_WINDOW if let Some(small) = small_window::focused(app) => small_window::close(app, small),
        CLOSE_WINDOW => {
            if let Some(window) = app.get_webview_window(crate::MAIN_WINDOW) {
                let _ = window.close();
            }
        }
        // These take the session's lock, and clearing writes the session file, so they're done off the main thread.
        CLEAR_RECENT => {
            let app = app.clone();
            tauri::async_runtime::spawn_blocking(move || crate::commands::clear_recents(&app));
        }
        id if let Some((list, index)) = recent_item(id) => {
            let app = app.clone();
            tauri::async_runtime::spawn_blocking(move || {
                if let Some(path) = crate::commands::recent_path(&app, list, index) {
                    // After the window says it was closed, so the recent opens in what comes back (APP-8.4).
                    crate::show_main_window_with(&app, Vec::new(), |app| {
                        let open = crate::commands::OpenPaths {
                            paths: vec![path],
                            closed: false,
                        };
                        let _ = app.emit_to(crate::MAIN_WINDOW, crate::events::OPEN_PATHS, open);
                    });
                }
            });
        }
        // A check item checks itself when it's chosen. It's put back to the setting, which the front end changes in
        // turn. The settings' lock is held while they're written, so this waits off the main thread, and the front
        // end hears of it only once it's put back, so its change can't be undone by this.
        id if id.starts_with("width-") || id.starts_with("theme-") || id == SHOW_SIDEBAR || id == SHOW_OUTLINE => {
            let app = app.clone();
            let id = id.to_owned();
            tauri::async_runtime::spawn_blocking(move || {
                if let Some(store) = app.try_state::<crate::commands::SettingsStore>() {
                    let settings = store.0.lock().expect("the settings' lock isn't poisoned").settings();
                    sync(&app, &settings);
                }
                let _ = app.emit_to(crate::MAIN_WINDOW, crate::events::MENU, id);
            });
        }
        id => {
            // The dialogs and what the check finds belong to the window, so it comes back first if it's closed (APP-8.4).
            if id == OPEN_FILE || id == OPEN_FOLDER || id == CHECK_FOR_UPDATES {
                let id = id.to_owned();
                crate::show_main_window_with(app, Vec::new(), |app| {
                    let _ = app.emit_to(crate::MAIN_WINDOW, crate::events::MENU, id);
                });
                return;
            }
            let _ = app.emit_to(crate::MAIN_WINDOW, crate::events::MENU, id);
        }
    }
}

/// Which list and place an **Open Recent** item's id names.
fn recent_item(id: &str) -> Option<(crate::session::RecentList, usize)> {
    use crate::session::RecentList;
    let (list, index) = if let Some(index) = id.strip_prefix(RECENT_FOLDER) {
        (RecentList::Folders, index)
    } else {
        (RecentList::Files, id.strip_prefix(RECENT_FILE)?)
    };
    index.parse().ok().map(|index| (list, index))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn home_2_3_open_recents_items_name_their_list_and_place() {
        use crate::session::RecentList;
        assert_eq!(recent_item("recent-folder-0"), Some((RecentList::Folders, 0)));
        assert_eq!(recent_item("recent-file-9"), Some((RecentList::Files, 9)));
        assert_eq!(recent_item("recent-remove"), None);
        assert_eq!(recent_item("recent-file-x"), None);
    }

    #[test]
    fn app_3_1_width_and_theme_items_are_named_by_their_setting() {
        assert_eq!(width_id(Width::Full), "width-full");
        assert_eq!(width_id(Width::Share80), "width-80");
        assert_eq!(theme_id(Theme::System), "theme-system");
        assert_eq!(theme_id(Theme::Dark), "theme-dark");
    }

    #[test]
    fn app_8_4_with_the_window_closed_the_menus_are_as_if_nothing_is_open() {
        let state = MenuState {
            document_open: true,
            folder_open: true,
            several_tabs: true,
            closed_tabs: true,
            can_go_back: true,
            can_go_forward: true,
            text_box: true,
        };
        let shown = |open, small| WindowMenus { state, open, small }.shown();
        assert_eq!(shown(true, None), state);
        assert_eq!(shown(false, None), MenuState::default());
        assert_eq!(shown(true, Some("about")), MenuState::default(), "About is in front");
    }

    #[test]
    fn app_3_4_the_small_window_in_front_is_told_whichever_is_heard_of_first() {
        let mut window = WindowMenus {
            state: MenuState::default(),
            open: true,
            small: None,
        };
        window.small_focused("preferences", true);
        window.small_focused("about", true);
        window.small_focused("preferences", false);
        assert_eq!(window.small, Some("about"));
        window.small_focused("about", false);
        window.small_focused("preferences", true);
        assert_eq!(window.small, Some("preferences"));
        window.small_focused("preferences", false);
        assert_eq!(window.small, None);
    }

    #[test]
    fn tab_1_8_the_tab_list_shows_a_file_name_with_an_ampersand_as_it_is() {
        assert_eq!(literal_label("Q&A.md"), "Q&&A.md");
        assert_eq!(literal_label("notes.md"), "notes.md");
    }
}
