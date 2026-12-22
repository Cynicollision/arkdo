/**
 * Where the keyboard is in the window (APP-3.2). The window's parts are marked with `data-part`. When what had the
 * keyboard goes away, a tab or a bar closed say, the webview leaves it nowhere, where no arrow key scrolls the document,
 * so it goes back to the part it was in, or else to the ones it was in before. **F6** goes from part to part.
 */

import { mainPress } from './shortcuts.ts';

export type Part = 'tree' | 'search' | 'tabs' | 'document' | 'outline' | 'find' | 'bar' | 'status';

/** What F6 goes through, in the window's order. The tree or the search panel is there, not both. */
const STOPS: readonly Part[] = ['tree', 'search', 'tabs', 'document', 'outline'];

/** What takes the keyboard in a part, the first of these that's there. A part without any only gets back what had it. */
const ENTRIES: Partial<Record<Part, readonly string[]>> = {
    // The tree itself while it has no rows, as while its folder is walked again, where no key does anything.
    tree: ['[role="treeitem"][tabindex="0"]', '[role="tree"]', '.message button', 'button'],
    search: ['input[type="text"]'],
    tabs: ['[role="tab"][aria-selected="true"]'],
    outline: ['[role="treeitem"][tabindex="0"]', '.message'],
    find: ['input'],
};

/** What fills the window, or is over it, and keeps the keyboard: an expanded diagram, or Quick Open. */
const MODAL = '[aria-modal="true"]';

function visible(element: Element): boolean {
    return element.isConnected && element.getClientRects().length > 0;
}

function partElement(part: Part): HTMLElement | undefined {
    return [...document.querySelectorAll<HTMLElement>(`[data-part="${part}"]`)].find(visible);
}

/** The part an element is in, if it's in one. */
export function partOf(element: Element | null): Part | undefined {
    return element?.closest<HTMLElement>('[data-part]')?.dataset.part as Part | undefined;
}

/** Gives an element the keyboard, without scrolling to it. Returns whether it took it. */
function give(element: HTMLElement | null | undefined): boolean {
    if (!element || !visible(element)) return false;
    element.focus({ preventScroll: true });
    const took = document.activeElement === element;
    // Noted here too, since `focusin` isn't heard while another app is in front, as when a `git pull` has it walked again.
    if (took) awaitingRows = emptyTree(element);
    return took;
}

/** Gives the keyboard to a part of the window, if it shows. */
export function focusPart(part: Part): boolean {
    const element = partElement(part);
    if (!element) return false;
    if (part === 'document') return give(element);
    return (ENTRIES[part] ?? []).some((entry) => give(element.querySelector<HTMLElement>(entry)));
}

/** **F6** and **Shift+F6**: the next part of the window, or the one before, wrapping around. */
export function stepPart(by: 1 | -1): void {
    if (document.querySelector(MODAL)) return;
    const stops = STOPS.filter((part) => partElement(part));
    const part = partOf(document.activeElement);
    // The bars, the find bar and the status bar go with the document.
    const at = stops.indexOf(part && STOPS.includes(part) ? part : 'document');
    for (let step = 1; step <= stops.length; step++) {
        const next = stops[(Math.max(at, 0) + by * step + stops.length * step) % stops.length];
        if (next && focusPart(next)) return;
    }
}

/** Whether nothing has the keyboard, or what has it can't be seen or used any more. */
function lost(): boolean {
    const element = document.activeElement;
    return !element || element === document.body || element.matches(':disabled') || !visible(element);
}

/** Where the keyboard was, the latest first, once for each part, with what had it there. */
let been: { part: Part; element: HTMLElement }[] = [];

function note(element: Element | null): void {
    const part = partOf(element);
    if (!part || !(element instanceof HTMLElement || element instanceof SVGElement)) return;
    been = [{ part, element: element as HTMLElement }, ...been.filter((other) => other.part !== part)];
}

/** What has the keyboard only for want of a document, as the tree does while a session comes back, until it's used. */
let standIn: Element | undefined;

/** A document being opened that's to have the keyboard, which is kept for it, and the document shown before it. */
let opening: { before: HTMLElement | undefined } | undefined;

/**
 * Gives the document being opened the keyboard, wherever it was, as when it's opened from Quick Open. If `opened` says
 * it couldn't be, the keyboard goes back to where it was.
 */
export function preferDocument(opened: Promise<boolean>): void {
    const mine = (opening = { before: partElement('document') });
    const done = (shown: boolean) => {
        if (opening !== mine) return;
        opening = undefined;
        if (!shown || !lost() || !focusPart('document')) settle();
    };
    opened.then(done, () => done(false));
}

/** Gives the tree the keyboard until a document comes: its first stop, or itself while no row is drawn yet. */
function standBy(): void {
    if (!focusPart('tree')) return;
    standIn = document.activeElement ?? undefined;
    been = been.filter(({ part }) => part !== 'tree');
}

/**
 * The tree has the keyboard with no rows to have it, as when its folder is walked again, so it's for the row Tab stops
 * at once there is one. The rows come a batch at a time, so until the one it was on is back that can be another, and
 * it follows until a key is pressed on one.
 */
let awaitingRows = false;

/** Whether this is the folder's tree while it has no rows. */
function emptyTree(element: Element | null): boolean {
    return (
        partOf(element) === 'tree' &&
        element?.getAttribute('role') === 'tree' &&
        !element.querySelector('[role="treeitem"]')
    );
}

/** Moves the keyboard to the row Tab stops at, while it's awaited. */
function followRow(): void {
    if (!awaitingRows) return;
    const row = partElement('tree')?.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]');
    if (!row || row === document.activeElement || !give(row)) return;
    awaitingRows = true;
}

/** Puts the keyboard back if it's nowhere: where it was, or else in the document, or in the tree with none. */
function settle(): void {
    if (standIn && document.activeElement === standIn) {
        if (!focusPart('document')) standBy();
        return;
    }
    if (!lost()) return;
    const modal = document.querySelector<HTMLElement>(MODAL);
    if (modal) {
        if (!give(modal.querySelector('input'))) give(modal);
        return;
    }
    if (opening) {
        // It's nowhere until the document comes.
        const shown = partElement('document');
        if (shown && shown !== opening.before && give(shown)) opening = undefined;
        return;
    }
    for (const { part, element } of been) {
        // What had it in the document can be a link in another one by now, but then it isn't on the page.
        if (partElement(part) && (give(element) || focusPart(part))) return;
    }
    if (!focusPart('document')) standBy();
}

/**
 * Tab went past the window's last stop, or Shift+Tab past its first, which leaves the keyboard nowhere: it goes on at
 * the other end. Put back where it was, it could never get past.
 */
function wrap(by: 1 | -1): void {
    if (!lost()) return;
    if (!document.querySelector(MODAL)) {
        const stops = [...document.querySelectorAll<HTMLElement>('[tabindex="0"]:not(:disabled)')].filter(visible);
        const stop = by > 0 ? stops[0] : stops.at(-1);
        stop?.focus();
        if (stop && document.activeElement === stop) return;
    }
    settle();
}

/** Follows the keyboard through the window, and puts it back when it's lost. Returns a stop. */
export function keepFocus(): () => void {
    let pressed = false;
    /** Which way Tab is going, while it's what was pressed last. */
    let tabbing: 1 | -1 | undefined;
    /**
     * The keyboard is on its way from one control to another. It's nowhere in between, and what's told of its leaving
     * can change the page then, as the status bar does for a link, which mustn't bring it back.
     */
    let moving = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
        clearTimeout(timer);
        const by = tabbing;
        timer = setTimeout(() => {
            moving = false;
            if (pressed) return;
            if (by) wrap(by);
            else settle();
        });
    };
    const focusin = (event: FocusEvent) => {
        moving = false;
        standIn = tabbing = undefined;
        awaitingRows = emptyTree(event.target as Element | null);
        note(event.target as Element | null);
    };
    const keydown = (event: KeyboardEvent) => {
        pressed = false;
        standIn = undefined;
        awaitingRows &&= !document.activeElement?.matches('[role="treeitem"]');
        tabbing = event.key === 'Tab' && !event.ctrlKey && !event.metaKey ? (event.shiftKey ? -1 : 1) : undefined;
    };
    // A press beside every control leaves it nowhere. It's put back once the button is let go, so selecting text goes on.
    const focusout = (event: FocusEvent) => {
        // What had it going away moves it nowhere, so then it's put back at once.
        moving = event.relatedTarget !== null || tabbing !== undefined;
        later();
    };
    const down = (event: PointerEvent) => {
        // A right-click's menu takes the release.
        pressed = mainPress(event);
        standIn = tabbing = undefined;
        awaitingRows = false;
    };
    /** Let go of outside the window, say. */
    const away = () => (pressed = false);
    const narrowed = () => {
        tabbing = undefined;
        later();
    };
    const up = () => {
        pressed = false;
        later();
    };
    const observer = new MutationObserver((records) => {
        if (moving) return;
        const element = document.activeElement;
        // What stands in for a document finds its row in `settle`, and goes on standing in.
        if (element !== standIn) followRow();
        // Asking whether it can be seen lays the page out, so only what can hide it or turn it off does.
        if (
            !element ||
            element === document.body ||
            element === standIn ||
            records.some(({ type }) => type === 'attributes')
        )
            settle();
    });
    observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['hidden', 'disabled'],
    });
    // As they're captured, before anything told of them can change the page.
    window.addEventListener('focusin', focusin, true);
    window.addEventListener('focusout', focusout, true);
    window.addEventListener('keydown', keydown, true);
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    // A narrow window hides the outline (VIEW-8.5).
    window.addEventListener('blur', away);
    window.addEventListener('resize', narrowed);
    return () => {
        been = [];
        opening = standIn = undefined;
        awaitingRows = false;
        clearTimeout(timer);
        observer.disconnect();
        window.removeEventListener('focusin', focusin, true);
        window.removeEventListener('focusout', focusout, true);
        window.removeEventListener('keydown', keydown, true);
        window.removeEventListener('pointerdown', down, true);
        window.removeEventListener('pointerup', up, true);
        window.removeEventListener('pointercancel', up, true);
        window.removeEventListener('blur', away);
        window.removeEventListener('resize', narrowed);
    };
}

/**
 * Asks for the menu of what has the keyboard, as **Shift+F10** and the menu key do on Windows by themselves: on the
 * Mac, for ⌃Return.
 */
export function askForMenu(): void {
    const element = document.activeElement;
    if (!element || element === document.body) return;
    const { left, right, top, bottom } = element.getBoundingClientRect();
    const place = { clientX: Math.min(left + 12, right), clientY: Math.min(Math.max(top, 0) + 28, bottom) };
    element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, ...place }));
}
