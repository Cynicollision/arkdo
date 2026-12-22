/** The closed `<details>` that hide a node, outermost first. One whose own summary holds it doesn't. */
export function closedAround(node: Node): HTMLDetailsElement[] {
    const closed: HTMLDetailsElement[] = [];
    for (let element = node.parentElement; element; element = element.parentElement) {
        if (!(element instanceof HTMLDetailsElement) || element.open) continue;
        if (!element.querySelector(':scope > summary')?.contains(node)) closed.unshift(element);
    }
    return closed;
}

/** Whether a node is out of sight in a closed `<details>`. It still has a box there, so its place can't tell. */
export function isClosedIn(node: Node): boolean {
    return closedAround(node).length > 0;
}

/** Opens every `<details>` that hides a node, so it can be gone to. */
export function openAround(node: Node): void {
    for (const details of closedAround(node)) details.open = true;
}
