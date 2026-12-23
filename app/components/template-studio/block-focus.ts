/** Moving focus into block cards, which hold their editor only while open. */

type BlockElements = { current: Map<string, HTMLElement> };

const EDITABLE =
  'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled]), [contenteditable="true"]';

/**
 * Focuses an open block's main field: the first editable one, skipping any
 * setting marked data-skip-initial-focus (a heading's level, say), so the
 * author can start typing. A block with no fields, such as a page break,
 * keeps focus on its own button.
 */
function focusBlockField(element: HTMLElement) {
  const field = [...element.querySelectorAll<HTMLElement>(EDITABLE)].find(
    (candidate) =>
      !candidate.closest("[data-skip-initial-focus]") && candidate.getClientRects().length > 0,
  );
  const target = field ?? element.querySelector<HTMLElement>(".block-toggle");
  target?.scrollIntoView({ block: "center" });
  target?.focus({ preventScroll: true });
}

let latestRequest = 0;

/**
 * Focuses a block that was just opened or added. Its editor appears a few
 * frames later (rich text loads lazily), so focus goes to the block's own
 * button first and then to the field. That way focus is never lost to the
 * page, and it stays put if the author moves on in the meantime.
 */
export function focusBlockWhenReady(elements: BlockElements, id: string) {
  const request = ++latestRequest;
  let framesLeft = 120; // About two seconds.
  let toggle: HTMLElement | null = null;

  const step = () => {
    if (request !== latestRequest) return;
    const element = elements.current.get(id);
    if (element && element.getClientRects().length > 0) {
      if (!toggle) {
        toggle = element.querySelector<HTMLElement>(".block-toggle");
        toggle?.focus({ preventScroll: true });
      } else if (document.activeElement !== toggle) {
        return;
      }
      const isOpen = toggle?.getAttribute("aria-expanded") === "true";
      const isLoading = element.querySelector('.rich-text-editor[aria-hidden="true"]');
      if (isOpen && !isLoading) {
        focusBlockField(element);
        return;
      }
    }
    if (framesLeft-- > 0) requestAnimationFrame(step);
  };
  step();
}

/** Focuses a block's button without opening it, for example after its neighbor was removed. */
export function focusBlockToggle(elements: BlockElements, id: string | undefined) {
  if (!id) return;
  requestAnimationFrame(() => {
    elements.current.get(id)?.querySelector<HTMLElement>(".block-toggle")?.focus();
  });
}
