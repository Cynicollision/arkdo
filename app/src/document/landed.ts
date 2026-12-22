/**
 * The heading gone to has the keyboard, so Tab and a screen reader go on from it (VIEW-3.2), as after following a link in
 * a browser. A heading can't have it without a `tabindex`, which it's given only for as long as it has it.
 */
let landed: HTMLElement | undefined;

function left(event: FocusEvent): void {
    const element = event.currentTarget as HTMLElement;
    // The whole window can lose the keyboard, and then the heading still has it when the window does.
    if (document.activeElement !== element) lift(element);
}

function lift(element: HTMLElement): void {
    element.removeEventListener('blur', left);
    element.removeAttribute('tabindex');
    if (landed === element) landed = undefined;
}

/** Gives the keyboard to what was gone to, without scrolling. */
export function landOn(element: HTMLElement): void {
    if (landed && landed !== element) lift(landed);
    if (landed !== element && element.tabIndex < 0) {
        element.tabIndex = -1;
        element.addEventListener('blur', left);
        landed = element;
    }
    element.focus({ preventScroll: true });
}

/**
 * Takes the mark off, so a patch compares the document as it was rendered. Returns what puts it back, if the heading is
 * still there and had the keyboard.
 */
export function unmarkLanded(): () => void {
    const element = landed;
    if (!element) return () => undefined;
    const focused = document.activeElement === element;
    lift(element);
    return () => {
        if (focused && element.isConnected) landOn(element);
    };
}

/** Forgets a heading of a document that's going away, which says nothing of losing the keyboard. */
export function forgetLanded(article: HTMLElement): void {
    if (landed && article.contains(landed)) lift(landed);
}
