fn main() {
    // Listing the app's commands makes Tauri generate an `allow-…` permission for each one, and a command is only
    // callable from a window whose capability (in `capabilities/`) grants it.
    let manifest = tauri_build::AppManifest::new().commands(&[
        "app_info",
        "startup",
        "inspect_paths",
        "read_document",
        "watch_document",
        "unwatch_document",
        "pick_documents",
        "get_settings",
        "update_settings",
        "restore_defaults",
        "open_preferences",
        "get_session",
        "save_session",
        "folder_session",
        "close_window",
        "finish_closing",
        "get_recents",
        "note_recent_files",
        "remove_recent",
        "open_link",
        "open_repository",
        "open_credits",
        "reveal_path",
        "allow_images",
        "set_menu_state",
        "show_context_menu",
        "open_folder",
        "stop_folder_scan",
        "close_folder",
        "pick_folder",
        "confirm_open_folder",
        "search_documents",
        "stop_search",
        "open_diagrams",
        "draw_diagram",
        "close_diagrams",
        "diagrams_ready",
        "diagram_drawn",
    ]);
    // tauri-build embeds `icons/icon.ico` in the exe but doesn't ask to run again when it changes, so a new icon
    // would otherwise stay out of the build until a clean one.
    println!("cargo:rerun-if-changed=icons");
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest)).expect("failed to run tauri-build");
}
