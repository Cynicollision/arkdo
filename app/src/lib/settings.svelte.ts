/**
 * The app's settings, as the core stores them (PREF). A change takes effect at once and is stored (PREF-1.2). If it
 * can't be stored, it still holds until the app quits.
 */
import { getSettings, updateSettings, type WebImages } from './core.ts';

export class Settings {
    /** Whether a document's images from the web load (VIEW-4.1). */
    webImages = $state<WebImages>('ask');

    /** Reads the stored settings. Resolves to a note if the file couldn't be read and the defaults are used (PREF-3.1). */
    async load(): Promise<string | undefined> {
        const { settings, note } = await getSettings();
        this.webImages = settings.webImages;
        return note ?? undefined;
    }

    /** Changes **Web images** (VIEW-4.4). Rejects if it couldn't be stored, though it holds anyway. */
    async setWebImages(value: WebImages): Promise<void> {
        this.webImages = value;
        await updateSettings({ webImages: value });
    }
}
