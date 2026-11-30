/**
 * Pure helpers for the tabs: comparing paths (FILE-1.4) and naming tabs whose files share a name (TAB-1.2).
 */

export function isWindows(): boolean {
    return /Win/.test(navigator.platform || navigator.userAgent);
}

/** A path as tabs compare it: on Windows case-insensitively, and with `/` the same as `\` (FILE-1.4). */
export function pathKey(path: string, windows = isWindows()): string {
    return windows ? path.replaceAll('/', '\\').toLowerCase() : path;
}

/** A tab's label: the file's name, and the nearest folder that tells it apart from another tab's of the same name. */
export interface TabLabel {
    name: string;
    folder?: string;
}

function parts(path: string): string[] {
    return path.split(/[\\/]/).filter((part) => part !== '');
}

/**
 * Labels for the tabs of these paths, in order (TAB-1.2). A tab whose file name no other tab has shows the name
 * alone. One that shares it shows the nearest folder above it whose name, at the same distance up, no other tab of
 * that name has.
 */
export function tabLabels(paths: readonly string[], windows = isWindows()): TabLabel[] {
    const split = paths.map((path) => parts(path));
    const nameOf = (folders: string[]) => folders.at(-1) ?? '';
    return split.map((folders, index) => {
        const name = nameOf(folders);
        const key = (value: string) => pathKey(value, windows);
        const others = split.filter(
            (other, at) =>
                at !== index && key(nameOf(other)) === key(name) && key(other.join('/')) !== key(folders.join('/')),
        );
        if (others.length === 0) return { name };
        // Folders upwards from the file's own: 1 is its folder, 2 the one above, and so on.
        for (let up = 1; up < folders.length; up++) {
            const folder = folders[folders.length - 1 - up] ?? '';
            if (others.every((other) => key(other[other.length - 1 - up] ?? '') !== key(folder))) {
                return { name, folder };
            }
        }
        // No single folder tells them apart, so the whole folder path does, written as the system writes it.
        const parent = folders.slice(0, -1).join(windows ? '\\' : '/');
        return { name, folder: windows ? parent : `/${parent}` };
    });
}
