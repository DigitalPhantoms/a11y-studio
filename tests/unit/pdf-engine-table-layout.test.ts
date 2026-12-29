/** Tables keep words and amounts whole, and their headings with their first row. */
import { describe, expect, it } from "vitest";
import type { TableData, Template, TemplateBlock } from "../../app/types/template";
import { generateInNode } from "../support/engine";
import { getTextRuns } from "../support/pdf-text-positions";

const LONG = "A long description that takes up most of the table and wraps over several lines, so that the other columns are squeezed. ".repeat(3);

const table = (tableData: TableData): TemplateBlock => ({ id: "t", type: "table", tableData });
const runsOf = async (...blocks: TemplateBlock[]) => {
  const template: Template = { id: "layout", title: "Table layout", language: "en", blocks };
  return getTextRuns((await generateInNode(template)).bytes);
};

describe("column widths", () => {
  it.each([
    ["amounts", ["Item", "2026", "2027"], [["Room hire", "£41,200", "£44,950"], [LONG, "£3,100", "£2,750"]], ["£41,200", "£44,950", "£3,100", "£2,750"]],
    ["words", ["Room", "Notes"], [["Kitchen", LONG], ["Conservatory", "Short"]], ["Kitchen", "Conservatory"]],
    ["codes", ["Id", "Notes"], [["R-100", LONG]], ["R-100"]],
  ])("keeps %s whole beside a long column", async (_name, headers, rows, whole) => {
    const texts = (await runsOf(table({ caption: "Table", headers, rows }))).map(({ text }) => text);
    for (const word of whole) expect(texts).toContain(word);
  });

  it("breaks only what can't fit, and stays inside the page", async () => {
    const address = "https://example.com/" + "a-very-long-path-without-spaces".replaceAll("-", "").repeat(8);
    const runs = await runsOf(table({ caption: "Table", headers: ["Amount", "Address"], rows: [["£41,200", address]] }));
    expect(runs.map(({ text }) => text)).toContain("£41,200");
    // A4 is 595 points wide, with an 18 mm margin.
    for (const { x, width } of runs) expect(x + width).toBeLessThanOrEqual(595 - 50);
  });
});

describe("a table near the bottom of a page", () => {
  // Every number of lines before the table, so some leave room for just the
  // caption, or just the caption and the headings.
  it.each([
    ["column headings", undefined],
    ["grouped headings", [[{ text: "Group", span: 2 }]]],
  ])("keeps the caption, %s and first row together", async (_name, headerGroups) => {
    const pages = new Set<number>();
    for (let lines = 10; lines <= 34; lines += 1) {
      const runs = await runsOf(
        ...Array.from({ length: lines }, (_, i): TemplateBlock => ({ id: `p${i}`, type: "paragraph", textContent: `Line ${i}` })),
        table({ caption: "The caption", headers: ["Heading", "Notes"], rows: [["First", LONG], ["Later", LONG]], ...(headerGroups ? { headerGroups } : {}) }),
      );
      const pageOf = (text: string) => runs.find((run) => run.text === text)!.page;
      const page = pageOf("The caption");
      expect(pageOf("Heading"), `${lines} lines`).toBe(page);
      expect(pageOf("First"), `${lines} lines`).toBe(page);
      pages.add(page);
    }
    // The table did move to the next page along the way.
    expect(pages.size).toBeGreaterThan(1);
  });

  it("still splits a first row that is taller than a page", async () => {
    const runs = await runsOf(
      { id: "p", type: "paragraph", textContent: "Before" },
      table({ caption: "The caption", headers: ["Heading"], rows: [[LONG.repeat(20)], ["Last cell"]] }),
    );
    expect(runs.some(({ text }) => text === "Last cell")).toBe(true);
    expect(Math.max(...runs.map(({ page }) => page))).toBeLessThanOrEqual(4);
  });
});
