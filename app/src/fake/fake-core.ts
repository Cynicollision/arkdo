/**
 * A fake Rust core, for running the front end in a plain browser (`npm run dev:web`) and in tests.
 * It answers the commands in `src/lib/core.ts` through Tauri's own mocks, so the front end can't tell it apart.
 */
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import type { AppInfo } from '../lib/core.ts';

export const fakeAppInfo: AppInfo = { name: 'Arkdo', version: '0.0.0-fake' };

export function installFakeCore(): void {
    mockWindows('main');
    mockIPC((command) => {
        switch (command) {
            case 'app_info':
                return fakeAppInfo;
            default:
                throw new Error(`The fake core has no command ${command}`);
        }
    });
}
