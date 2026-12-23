import { describe, expect, it } from "vitest";
import { DEFAULT_PAGE_LAYOUT, resolveLayout } from "../../app/lib/pdf-layout";

describe("resolveLayout", () => {
  it("uses the defaults for a missing layout", () => {
    expect(resolveLayout(undefined)).toEqual(DEFAULT_PAGE_LAYOUT);
  });

  it("clamps values to their limits", () => {
    const layout = resolveLayout({ marginTopMm: 999, bodyFontSizePt: 1 });
    expect(layout.marginTopMm).toBe(60);
    expect(layout.bodyFontSizePt).toBe(9);
  });
});
