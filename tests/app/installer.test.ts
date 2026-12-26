/** The Windows installer: installs what the build made, without a window, looks at what's there, and uninstalls it. */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { IDENTIFIER, onlyInCi, REPO } from './arkdo.ts';

/** What Tauri's template calls Arkdo's kind of file, from `tauri.windows.conf.json`. */
const FILE_CLASS = 'Arkdo.Markdown';
const CLASSES = 'Software\\Classes';
const UNINSTALL_KEY = 'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Arkdo';
/** The uninstaller goes on in a copy of itself after it answers, so what it removes is waited for. */
const REMOVED = { timeout: 60_000 };

const { version } = JSON.parse(readFileSync(path.join(REPO, 'app/package.json'), 'utf8')) as { version: string };
const installer = path.join(REPO, `target/release/bundle/nsis/Arkdo_${version}_x64-setup.exe`);

const folder = (variable: string) => {
    const value = process.env[variable];
    if (!value) throw new Error(`${variable} is not set.`);
    return value;
};
const installed = (name = '') => path.join(folder('LOCALAPPDATA'), 'Arkdo', name);
const startMenu = () => path.join(folder('APPDATA'), 'Microsoft/Windows/Start Menu/Programs/Arkdo.lnk');
const settings = () => path.join(folder('APPDATA'), IDENTIFIER, 'settings.json');
const webviewData = () => path.join(folder('LOCALAPPDATA'), IDENTIFIER, 'kept.txt');

/** A value in the user's own registry, or its key's default one. It's empty if there's none. */
function registry(key: string, name = ''): string {
    const script = `[Microsoft.Win32.Registry]::GetValue('HKEY_CURRENT_USER\\${key}', '${name}', $null)`;
    return execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], {
        encoding: 'utf8',
    }).trim();
}

function install(): void {
    execFileSync(installer, ['/S']);
}

async function uninstall(...options: string[]): Promise<void> {
    execFileSync(installed('uninstall.exe'), ['/S', ...options]);
    await expect.poll(() => existsSync(installed()), REMOVED).toBe(false);
    await expect.poll(() => registry(UNINSTALL_KEY, 'UninstallString'), REMOVED).toBe('');
}

beforeEach(async () => {
    onlyInCi();
    if (!existsSync(installer)) throw new Error(`Build the app first (npm run build): ${installer} isn't there.`);
    for (const file of [settings(), webviewData()]) {
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, '{}');
    }
});

afterEach(async () => {
    if (existsSync(installed('uninstall.exe'))) await uninstall();
    for (const file of [settings(), webviewData()]) await rm(path.dirname(file), { recursive: true, force: true });
});

test('APP-7.1, APP-7.2, APP-6.2 it installs for the user, offers Arkdo for Markdown, and uninstalls', async () => {
    const extensions = ['.md', '.markdown'];
    const before = extensions.map((extension) => registry(`${CLASSES}\\${extension}`));

    install();
    expect(existsSync(installed('arkdo.exe'))).toBe(true);
    expect(readFileSync(installed('THIRD-PARTY-LICENSES.txt'), 'utf8')).toContain('NSIS');
    expect(existsSync(startMenu())).toBe(true);
    expect(registry(UNINSTALL_KEY, 'DisplayVersion')).toBe(version);
    expect(registry(UNINSTALL_KEY, 'Publisher')).toBe('Sean Normoyle');
    for (const extension of extensions) expect(registry(`${CLASSES}\\${extension}`), extension).toBe(FILE_CLASS);
    expect(registry(`${CLASSES}\\${FILE_CLASS}`)).toBe('Markdown document');
    expect(registry(`${CLASSES}\\${FILE_CLASS}\\shell\\open\\command`)).toBe(`"${installed('arkdo.exe')}" "%1"`);

    await uninstall();
    expect(existsSync(startMenu())).toBe(false);
    expect(registry(`${CLASSES}\\${FILE_CLASS}\\shell\\open\\command`)).toBe('');
    expect(extensions.map((extension) => registry(`${CLASSES}\\${extension}`))).toEqual(before);
    // The settings stay unless the user asks.
    expect(existsSync(settings())).toBe(true);
    expect(existsSync(webviewData())).toBe(true);
});

test('APP-7.1 uninstalling removes the settings too when asked', async () => {
    install();
    // What the uninstaller's checkbox does, for one that shows no window.
    await uninstall('/DELETEAPPDATA');
    await expect.poll(() => existsSync(settings()), REMOVED).toBe(false);
    await expect.poll(() => existsSync(webviewData()), REMOVED).toBe(false);
});
