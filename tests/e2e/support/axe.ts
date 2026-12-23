import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

/**
 * An axe-core scan of the page, safe to run in every browser.
 *
 * Firefox's page process crashes when `ariaLabelledByElements` is read on one
 * element from two script worlds. Playwright's getByRole reads it in its own
 * world, and axe in the page's. (Two elements on a blank page are enough to
 * crash it, and the app never reads the property.) Without the property, axe
 * reads the same labels from the `aria-labelledby` attribute, so every rule
 * still runs.
 */
export async function axeScan(page: Page): Promise<AxeBuilder> {
  if (page.context().browser()?.browserType().name() === "firefox") {
    await page.evaluate(() => {
      Reflect.deleteProperty(Element.prototype, "ariaLabelledByElements");
    });
  }
  return new AxeBuilder({ page });
}
