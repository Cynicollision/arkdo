//! Arkdo's Rust core: everything that touches the file system or the operating system.
//!
//! The front end calls it only through the commands registered in [`run`]. None of them writes, moves or deletes
//! the user's files (APP-5.4).

use serde::Serialize;

/// The app's name and version, as this core was built with them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AppInfo {
    pub name: &'static str,
    pub version: &'static str,
}

/// The app's name and version.
pub fn app_info() -> AppInfo {
    AppInfo {
        name: "Arkdo",
        version: env!("CARGO_PKG_VERSION"),
    }
}

mod commands {
    use super::AppInfo;

    #[tauri::command]
    pub fn app_info() -> AppInfo {
        super::app_info()
    }
}

/// Starts the app.
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![commands::app_info])
        .run(tauri::generate_context!())
        .expect("failed to run Arkdo");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_info_names_the_app() {
        assert_eq!(app_info().name, "Arkdo");
    }

    #[test]
    fn version_matches_the_front_end() {
        let package: serde_json::Value =
            serde_json::from_str(include_str!("../../package.json")).expect("app/package.json isn't JSON");
        assert_eq!(Some(app_info().version), package["version"].as_str());
    }
}
