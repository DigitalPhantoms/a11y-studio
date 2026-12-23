/**
 * Running header text wraps beside a header logo instead of running under it,
 * and the document metadata stays readable to PDF/UA validators.
 */
import { describe, expect, it } from "vitest";
import { getTemplateLayout } from "../../app/lib/template-output";
import { runningLeftMm, runningRightMm } from "../../app/lib/pdf-layout";
import type { Template } from "../../app/types/template";
import { kitchenSinkDocument, kitchenSinkValues, minimalDocument } from "../fixtures/documents";
import { generateInNode } from "../support/engine";
import { inspectPdf } from "../support/pdf-inspect";
import { getTextRuns } from "../support/pdf-text-positions";

type Alignment = "left" | "center" | "right";

const LONG_HEADER =
  "Department of Planning and Community Development, Office of Accessible Public Information Services and Records";
const mmToPt = (mm: number) => (mm * 72) / 25.4;
const PAGE_WIDTH_PT = mmToPt(210);
const LOGO_PT = mmToPt(12);

/** Horizontal span of the header logo, in points, as pages.ts and blocks.ts place it. */
function logoSpan(template: Template, everyPage: boolean): [number, number] {
  const layout = getTemplateLayout(template);
  const align = template.logoAlignment ?? "left";
  const [left, right] = everyPage
    ? [mmToPt(runningLeftMm(layout)), PAGE_WIDTH_PT - mmToPt(runningRightMm(layout))]
    : [mmToPt(layout.marginLeftMm + 4), PAGE_WIDTH_PT - mmToPt(layout.marginRightMm + 4)];
  const x = align === "left" ? left : align === "right" ? right - LOGO_PT : PAGE_WIDTH_PT / 2 - LOGO_PT / 2;
  return [x, x + LOGO_PT];
}

const cases: Array<{ logo: Alignment; header: Alignment; everyPage: boolean }> = [];
for (const everyPage of [true, false]) {
  for (const logo of ["left", "center", "right"] as const) {
    for (const header of ["left", "center", "right"] as const) {
      if (logo !== header) cases.push({ logo, header, everyPage });
    }
  }
}

describe("header text beside a header logo", () => {
  it.each(cases)("logo $logo, header $header, every page $everyPage: text clears the logo", async (c) => {
    const template: Template = {
      ...kitchenSinkDocument,
      header: LONG_HEADER,
      headerAlignment: c.header,
      logoAlignment: c.logo,
      logo: { ...kitchenSinkDocument.logo!, everyPage: c.everyPage },
    };
    const { bytes } = await generateInNode(template, { values: kitchenSinkValues });
    const [logoStart, logoEnd] = logoSpan(template, c.everyPage);
    const headerWords = new Set(LONG_HEADER.split(/\W+/).filter(Boolean));
    const runs = (await getTextRuns(bytes)).filter(
      (run) => run.page === 1 && run.y < mmToPt(25) && run.text.split(/\W+/).some((word) => headerWords.has(word)),
    );
    expect(runs.length).toBeGreaterThan(0);
    // The whole header is still there.
    expect(runs.map((run) => run.text).join(" ").replace(/\s+/g, " ")).toContain("Records");
    for (const run of runs) {
      const clear = run.x + run.width <= logoStart + 0.5 || run.x >= logoEnd - 0.5;
      expect(clear, `"${run.text}" at ${run.x}-${run.x + run.width} overlaps logo ${logoStart}-${logoEnd}`).toBe(true);
    }
  });
});

describe("a running header taller than the top margin", () => {
  it.each([true, false])("pushes the content below it (logo on every page: %s)", async (everyPage) => {
    const header = `${LONG_HEADER} ${LONG_HEADER}`;
    const template: Template = {
      ...kitchenSinkDocument,
      layout: { runningFontSizePx: 20 },
      header,
      headerAlignment: "left",
      logoAlignment: "center",
      logo: { ...kitchenSinkDocument.logo!, everyPage },
    };
    const { bytes } = await generateInNode(template, { values: kitchenSinkValues });
    const runs = await getTextRuns(bytes);
    const headerWords = new Set(header.split(/\W+/).filter(Boolean));
    for (const page of [1, 2]) {
      const onPage = runs.filter((run) => run.page === page);
      // The header is set at 20px (15pt); body text is smaller and the title larger.
      const isHeader = (run: (typeof runs)[number]) =>
        Math.abs(run.fontSize - 15) < 0.5 && run.text.split(/\W+/).every((word) => !word || headerWords.has(word));
      const headerRuns = onPage.filter(isHeader);
      expect(headerRuns.length, `page ${page} header lines`).toBeGreaterThan(3);
      const headerBottom = Math.max(...headerRuns.map((run) => run.y));
      // Content in the top half of the page (the footer is at the bottom).
      const content = onPage
        .filter((run) => !isHeader(run) && run.y < mmToPt(148))
        .sort((a, b) => a.y - a.fontSize - (b.y - b.fontSize))[0];
      expect(content.y - content.fontSize, `page ${page}: "${content.text}" starts below the header`).toBeGreaterThan(
        headerBottom,
      );
      expect(Math.min(...headerRuns.map((run) => run.y - run.fontSize)), `page ${page} header stays on the page`).toBeGreaterThan(0);
    }
  });
});

describe("document metadata", () => {
  it("writes the XMP packet as UTF-8, so the PDF/UA identifier and a non-ASCII title can be read", async () => {
    const { bytes } = await generateInNode({ ...minimalDocument, title: "Café résumé – 日本語" });
    const summary = await inspectPdf(bytes);
    expect(summary.pdfUaPart).toBe("1");
    expect(summary.displayDocTitle).toBe(true);
    const packet = Buffer.from(bytes).toString("latin1").match(/<\?xpacket begin=[\s\S]*?<\?xpacket end="w"\?>/)![0];
    const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(packet, "latin1"));
    expect(text).toContain("Café résumé – 日本語");
  });
});
