fn main() {
    // Listing the app's commands makes Tauri generate an `allow-…` permission for each one, and a command is only
    // callable from a window whose capability (in `capabilities/`) grants it.
    let manifest = tauri_build::AppManifest::new().commands(&["app_info"]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest)).expect("failed to run tauri-build");
}
