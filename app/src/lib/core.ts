/**
 * The front end's calls into the Rust core. Every Tauri command the front end uses has a typed wrapper here,
 * and the fake core in `src/fake/` answers the same commands when the front end runs in a browser.
 */
import { invoke } from '@tauri-apps/api/core';

/** The app's name and version, as the core was built with them. */
export interface AppInfo {
    name: string;
    version: string;
}

export function appInfo(): Promise<AppInfo> {
    return invoke<AppInfo>('app_info');
}
