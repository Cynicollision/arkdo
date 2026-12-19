/**
 * What a swipe on the Mac's trackpad scrolled, so that a swipe which scrolled something sideways, such as a wide code
 * block, isn't Back or Forward too (APP-3.3). The core says when a swipe has ended and how long it took
 * (`swipe.rs`); the page knows what it scrolled meanwhile.
 */

/** When something last scrolled sideways, by `performance.now()`. */
let last = -Infinity;

/** How much earlier than the swipe's own start counts, in milliseconds, since the core's word takes a moment to come. */
const SLACK = 100;

/** Something is scrolled or panned sideways now. */
export function noteSideways(): void {
    last = performance.now();
}

/** Notes a wheel event that scrolls something sideways: an element under it that can still go that way. */
export function watchSideways(event: WheelEvent): void {
    if (event.deltaX === 0 || !(event.target instanceof Element)) return;
    for (let element: Element | null = event.target; element; element = element.parentElement) {
        if (canScroll(element, event.deltaX)) {
            noteSideways();
            return;
        }
    }
}

/** Whether anything scrolled sideways during a swipe that took `duration` milliseconds and has just ended. */
export function scrolledDuring(duration: number): boolean {
    return performance.now() - last <= duration + SLACK;
}

function canScroll(element: Element, by: number): boolean {
    const room = element.scrollWidth - element.clientWidth;
    if (room <= 0) return false;
    const { overflowX, direction } = getComputedStyle(element);
    if (overflowX !== 'auto' && overflowX !== 'scroll') return false;
    // Right to left, the place goes from 0 down. A place can fall short of the end by part of a pixel.
    const [start, end] = direction === 'rtl' ? [-room, 0] : [0, room];
    return by > 0 ? element.scrollLeft < end - 1 : element.scrollLeft > start + 1;
}
