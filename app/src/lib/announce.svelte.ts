/**
 * What a screen reader is told of a change nothing else says: a reload, a bar, **Copied**, the zoom (APP-9.2). It's said
 * from a region that's always in the page (`Announcer.svelte`), since one that comes with its words often isn't heard.
 * While another app is in front, as when the document is saved in an editor, nothing said here is heard, so it waits until
 * the window is back.
 */

/** How long a message waits, so a later one about the same thing takes its place, as while a zoom key is held. */
const WAIT = 100;
/** How long what was held waits once the window is back, so it comes after what's said of the window itself. */
const BACK = 1000;
/** How long it stays in the page once said. */
const STAYS = 5000;

let next = 0;

class Announcer {
    /** What's being said, the oldest first. */
    said = $state.raw<{ id: number; text: string }[]>([]);
    #waiting = new Map<string, ReturnType<typeof setTimeout>>();
    /** What's held until the window is back, the latest about each thing. */
    #held = new Map<string, string>();
    #returned = () => {
        const held = [...this.#held];
        this.#held.clear();
        for (const [about, text] of held) this.#after(BACK, text, about);
    };

    say(text: string, about: string): void {
        this.#after(WAIT, text, about);
    }

    #after(wait: number, text: string, about: string): void {
        clearTimeout(this.#waiting.get(about));
        this.#waiting.set(
            about,
            setTimeout(() => {
                this.#waiting.delete(about);
                if (!document.hasFocus()) {
                    // Taken out first, so it's said in the order it last came.
                    this.#held.delete(about);
                    this.#held.set(about, text);
                    window.addEventListener('focus', this.#returned, { once: true });
                    return;
                }
                const id = next++;
                this.said = [...this.said, { id, text }];
                setTimeout(() => (this.said = this.said.filter((one) => one.id !== id)), STAYS);
            }, wait),
        );
    }

    /** Forgets everything, as the window goes. */
    clear(): void {
        for (const timer of this.#waiting.values()) clearTimeout(timer);
        this.#waiting.clear();
        this.#held.clear();
        window.removeEventListener('focus', this.#returned);
        this.said = [];
    }
}

export const announcer = new Announcer();

/** Tells a screen reader `text`, once it's done with what it's saying. A later one `about` the same replaces it. */
export function announce(text: string, about = text): void {
    announcer.say(text, about);
}
