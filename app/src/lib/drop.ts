/**
 * What dropping something on the window will do, said by the overlay while it's dragged over (FILE-3.5). It says what
 * `WindowState.open` does with the same paths: one folder and its documents open, two folders open neither
 * (FILE-3.4), and anything else is refused.
 */
import type { IconName } from './icons.ts';
import type { PathKind } from './core.ts';

export interface DropMessage {
    message: string;
    icon: IconName;
}

export function dropMessage(kinds: readonly PathKind[]): DropMessage {
    const folders = kinds.filter((kind) => kind === 'folder').length;
    const documents = kinds.filter((kind) => kind === 'document').length;
    const files = documents === 1 ? 'file' : `${documents} files`;
    if (folders > 1) return { message: 'Only one folder can be open at a time', icon: 'stop' };
    if (folders === 1) {
        const message = documents === 0 ? 'Open folder' : `Open folder and ${files}`;
        return { message, icon: 'file-directory-open' };
    }
    if (documents > 0) return { message: `Open ${files}`, icon: 'file' };
    return { message: 'Arkdo opens Markdown files', icon: 'stop' };
}
