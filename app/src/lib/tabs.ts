/**
 * Pure helpers for the tabs: comparing paths (FILE-1.4), and naming tabs whose files share a name (TAB-1.2) or are
 * outside the open folder (TAB-1.10).
 */

/** The system the app runs on, which decides how paths are split and compared. */
export type System = 'windows' | 'mac' | 'linux';

/** The system the fake core says its disk is on, whatever the browser runs on ({@link assumeSystem}). */
let assumed: System | undefined;

/** Has paths split and compared as on `system`: the fake core's disk is a Windows disk, wherever it runs. */
export function assumeSystem(system: System | undefined): void {
    assumed = system;
}

export function currentSystem(): System {
    if (assumed) return assumed;
    const platform = navigator.platform || navigator.userAgent;
    return /Win/.test(platform) ? 'windows' : /Mac|iPhone|iPad/.test(platform) ? 'mac' : 'linux';
}

/**
 * Names as the system's file system compares them (`watch::same_name`): without case on Windows and the Mac, and on
 * the Mac with an accented letter the same whether it's written as one character or as a letter and its accent.
 */
export function nameKey(names: string, system: System): string {
    if (system === 'linux') return names;
    return (system === 'mac' ? names.normalize('NFC') : names).toLowerCase();
}

/** What separates a path's names: `\` or `/` on Windows, and only `/` elsewhere, where `\` can be in a name. */
function separators(system: System): RegExp {
    return system === 'windows' ? /[\\/]/ : /\//;
}

/** A path's names, without empty ones. */
export function namesOf(path: string, system = currentSystem()): string[] {
    return path.split(separators(system)).filter((part) => part !== '');
}

/** A path with any separators at its end taken off. */
export function withoutTrailing(path: string, system = currentSystem()): string {
    return path.replace(system === 'windows' ? /[\\/]+$/ : /\/+$/, '');
}

/**
 * A path's last name and the folder it's in, as Home shows a recent (HOME-1.3). A root is its own name, in no folder,
 * and a folder that's a root keeps its separator (`C:\`, `/`).
 */
export function splitPath(path: string, system = currentSystem()): { name: string; folder: string } {
    const windows = system === 'windows';
    const trimmed = windows ? path.replace(/(?<=[^\\/:])[\\/]+$/, '') : path.replace(/(?<=[^/])\/+$/, '');
    const at = windows ? Math.max(trimmed.lastIndexOf('\\'), trimmed.lastIndexOf('/')) : trimmed.lastIndexOf('/');
    if (at < 0 || at === trimmed.length - 1) return { name: trimmed, folder: '' };
    const folder = trimmed.slice(0, at);
    // Only Windows has drives: elsewhere a name can end in `:`.
    const root = folder === '' || (windows && folder.endsWith(':'));
    return { name: trimmed.slice(at + 1), folder: root ? trimmed.slice(0, at + 1) : folder };
}

/**
 * A path as tabs compare it (FILE-1.4): as the system's file system compares names ({@link nameKey}), and on Windows
 * with `/` the same as `\`.
 */
export function pathKey(path: string, system = currentSystem()): string {
    return nameKey(system === 'windows' ? path.replaceAll('/', '\\') : path, system);
}

/**
 * A tab's label: the file's name, with a folder above it when another tab has the same name, or when the document is
 * outside the open folder.
 */
export interface TabLabel {
    name: string;
    folder?: string;
    /** The document is outside the open folder, which the tab marks (TAB-1.10). */
    outside?: true;
}

/** A label in one line, for a menu, which can't hold the tab's icon (TAB-1.8). */
export function labelText({ name, folder, outside }: TabLabel): string {
    return folder === undefined ? name : `${name} ${outside ? '↗' : '·'} ${folder}`;
}

/**
 * Labels for the tabs of these paths, in order (TAB-1.2). A tab whose file name no other tab has shows the name
 * alone. One that shares it shows the nearest folder above it whose name, at the same distance up, no other tab of
 * that name has. With a folder open, one outside it always shows a folder, its parent if no other is needed (TAB-1.10).
 */
export function tabLabels(
    paths: readonly string[],
    open?: { contains(path: string): boolean },
    system = currentSystem(),
): TabLabel[] {
    const windows = system === 'windows';
    // A root keeps its separator (`C:\`, `/`). Only Windows has drives: elsewhere a name can end in `:`.
    const shown = (folder: string) => (folder === '' ? '/' : windows && folder.endsWith(':') ? `${folder}\\` : folder);
    const split = paths.map((path) => namesOf(path, system));
    const nameOf = (folders: string[]) => folders.at(-1) ?? '';
    return paths.map((path, index) => {
        const folders = split[index] ?? [];
        const mark = open && !open.contains(path) ? { outside: true as const } : undefined;
        const name = nameOf(folders);
        const key = (value: string) => pathKey(value, system);
        const others = split.filter(
            (other, at) =>
                at !== index && key(nameOf(other)) === key(name) && key(other.join('/')) !== key(folders.join('/')),
        );
        if (others.length === 0) return mark ? { name, folder: shown(folders.at(-2) ?? ''), ...mark } : { name };
        // Folders upwards from the file's own: 1 is its folder, 2 the one above, and so on.
        for (let up = 1; up < folders.length; up++) {
            const folder = folders[folders.length - 1 - up] ?? '';
            if (others.every((other) => key(other[other.length - 1 - up] ?? '') !== key(folder))) {
                return { name, folder: shown(folder), ...mark };
            }
        }
        // No single folder tells them apart, so the whole folder path does, written as the system writes it.
        const parent = folders.slice(0, -1).join(windows ? '\\' : '/');
        return { name, folder: windows ? parent : `/${parent}`, ...mark };
    });
}
