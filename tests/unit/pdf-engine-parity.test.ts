/**
 * Parity between the browser engine and the PDFs the Puppeteer pipeline made
 * (tests/fixtures/baselines, captured before the migration). Parity means the
 * same pages, structure, text, tags, links, fields and bookmarks; small
 * visual differences (fonts) are listed in KNOWN_DIFFERENCES.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ALL_FIXTURES } from "../fixtures/documents";
import { generateInNode } from "../support/engine";
import { expectAccessiblePdf } from "../support/pdf-assertions";
import { inspectPdf, structOutline, type PdfSummary } from "../support/pdf-inspect";
import { fillTemplate } from "../../app/lib/template-output";
import { getTextRuns, type TextRun } from "../support/pdf-text-positions";

const BASELINES = join(__dirname, "../fixtures/baselines");

type Baseline = Omit<PdfSummary, "structTree"> & { structOutline: string[] };

function baseline(name: string, preview: boolean): Baseline {
  return JSON.parse(readFileSync(join(BASELINES, `${name}${preview ? ".preview" : ""}.json`), "utf8"));
}

/**
 * Known, intended differences in the tag outline:
 * - Chromium copied the text of repeated table header rows into the TH tags
 *   ("Region Region"); the engine marks the repeats as artifacts.
 * - Chromium's text extraction added a space before trailing punctuation.
 * - Lettered lists now carry ListNumbering LowerAlpha (Chromium left it out).
 * - Complex-script text (Arabic, Hindi, Thai) is extracted from different
 *   fonts, so it is compared by language tag only.
 */
/** "Row Row Row" -> "Row": the shortest word sequence the text repeats. */
function withoutRepeats(text: string) {
  const words = text.split(" ");
  for (let size = 1; size < words.length; size += 1) {
    if (words.length % size !== 0) continue;
    const unit = words.slice(0, size).join(" ");
    if (Array(words.length / size).fill(unit).join(" ") === text) return unit;
  }
  return text;
}

function normaliseOutline(lines: string[]) {
  return lines.map((line) => {
    let value = line.replace(/ \[ListNumbering=LowerAlpha\]/, "").replace(/ ListNumbering=LowerAlpha/, "");
    value = value.replace(/ \./g, ".");
    const th = /^(\s*TH \[Scope=Column\]) "(.+)"$/.exec(value);
    if (th) return `${th[1]} "${withoutRepeats(th[2])}"`;
    const complex = /^(\s*P \[lang=(ar|hi|th)\]).*$/.exec(value);
    if (complex) return complex[1];
    // Chromium mapped some CJK ideographs to Kangxi radicals and extracted
    // Arabic as reversed presentation forms; compare the rest of the text.
    value = value.normalize("NFKC");
    if (/\p{Script=Arabic}/u.test(value)) {
      value = value.replace(/[\p{Script=Arabic}\p{Bidi_Control}]/gu, "").replace(/\s+/g, " ").slice(0, 50);
    }
    return value;
  });
}

function runsOnLines(runs: TextRun[]) {
  // The first run of every line: page, rounded baseline and left edge.
  // Subscript and superscript runs sit off the baseline and are skipped.
  const lines = new Map<string, TextRun>();
  for (const run of runs) {
    if (!run.text.trim()) continue;
    const raised = runs.some(
      (other) => other.page === run.page && Math.abs(other.y - run.y) < 6 && other.fontSize > run.fontSize + 0.5,
    );
    if (raised) continue;
    const key = `${run.page}:${run.y.toFixed(0)}`;
    const current = lines.get(key);
    if (!current || run.x < current.x) lines.set(key, run);
  }
  return [...lines.values()];
}

/**
 * One intended layout difference. In the kitchen sink, Chromium left a table's
 * column headings alone at the foot of page 1 and repeated them on page 2. The
 * engine keeps them with the first row, so the heading, caption and column
 * headings start page 2, the rest of page 2 moves down, and its last image
 * moves to page 3. This applies that move to the baseline, so that every
 * position is still compared.
 */
const KEPT_WITH_TABLE = "Tables Quarterly results by region Region Revenue Approved";
const REPEATED_HEADINGS = "Region Revenue Approved";

function movedRuns(name: string, runs: TextRun[]): TextRun[] {
  if (name !== "kitchen-sink") return runs;
  return runs.flatMap((run) => {
    const { page, y } = run;
    if (page === 1 && y > 690 && y < 760) return [{ ...run, page: 2, y: y - 620.25 }];
    if (page === 2 && y > 75 && y < 76) return []; // the repeated headings
    if (page === 2 && y > 100 && y < 700) return [{ ...run, y: y + 59.25 }];
    if (page === 3 && y > 100 && y < 200) return [{ ...run, y: y + 159 }]; // below the image that moved
    return [run];
  });
}

const movedImages = (name: string, counts: number[]) =>
  name === "kitchen-sink" ? counts.map((count, page) => count + ([0, -1, 1][page] ?? 0)) : counts;

function movedText(name: string, pages: string[]) {
  if (name !== "kitchen-sink") return pages;
  const [kept, repeated] = [KEPT_WITH_TABLE, REPEATED_HEADINGS].map((text) => text.replaceAll(" ", ""));
  expect(pages[0]).toContain(kept);
  expect(pages[1]).toContain(repeated);
  return pages.map((text, page) => (page === 0 ? text.replace(kept, "") : page === 1 ? text.replace(repeated, kept) : text));
}

const linkShape = ({ page, uri, dest, inStructTree }: PdfSummary["links"][number]) => ({ page, uri, dest, inStructTree });
const fieldShape = ({ name, type, tooltip, required, options, page, inStructTree }: PdfSummary["fields"][number]) => ({
  name,
  type,
  tooltip,
  required,
  options,
  page,
  inStructTree,
});

const LATIN_FIXTURES = ALL_FIXTURES.filter((fixture) => fixture.name !== "multilingual");

describe("browser engine parity with the Puppeteer baselines", () => {
  for (const fixture of ALL_FIXTURES) {
    it(`${fixture.name}: pages, tags, links, fields and bookmarks`, async () => {
      const expected = baseline(fixture.name, false);
      const { bytes, pageCount } = await generateInNode(fixture.template, { values: fixture.values });
      const summary = await inspectPdf(bytes);

      expect(pageCount).toBe(expected.pageCount);
      expect(summary.pageCount).toBe(expected.pageCount);
      expect(summary.pageSizes).toEqual(expected.pageSizes);
      expect(summary.title).toBe(expected.title);
      expect(summary.language).toBe(expected.language);
      expect(summary.displayDocTitle).toBe(expected.displayDocTitle);
      expect(summary.marked).toBe(true);
      expect(summary.pdfUaPart).toBe("1");
      expect(normaliseOutline(structOutline(summary.structTree, 80))).toEqual(normaliseOutline(expected.structOutline));
      expect(summary.outlines).toEqual(expected.outlines);
      expect(summary.links.map(linkShape)).toEqual(expected.links.map(linkShape));
      expect(summary.fields.map(fieldShape)).toEqual(expected.fields.map(fieldShape));
      expect(summary.imagesPerPage).toEqual(movedImages(fixture.name, expected.imagesPerPage));
      for (const [index, count] of summary.artifactsPerPage.entries()) {
        expect(count > 0, `artifacts on page ${index + 1}`).toBe(expected.artifactsPerPage[index] > 0);
      }
      for (const font of summary.fonts) {
        if (font.name === "Helvetica") continue; // form field default font, see pdf-assertions.ts
        expect(font.embedded, `font ${font.name} embedded`).toBe(true);
        expect(font.toUnicode, `font ${font.name} ToUnicode`).toBe(true);
      }
      const filled = fixture.values ? fillTemplate(fixture.template, fixture.values) : fixture.template;
      expectAccessiblePdf(summary, filled, { allowUnembeddedFonts: ["Helvetica"] });
    });

    // The old preview PDFs were Chromium's raw output (never re-tagged), so
    // previews are compared on what the preview pane shows and searches.
    it(`${fixture.name} (preview): pages, text and links`, async () => {
      const expected = baseline(fixture.name, true);
      const { bytes, pageCount } = await generateInNode(fixture.template, { values: fixture.values, preview: true });
      const summary = await inspectPdf(bytes);
      expect(pageCount).toBe(expected.pageCount);
      expect(summary.pageSizes).toEqual(expected.pageSizes);
      expect(summary.title).toBe(expected.title);
      expect(summary.fields).toEqual([]);
      // Chromium's previews used named destinations, the engine explicit ones;
      // the preview's link service follows both.
      const internal = (link: PdfSummary["links"][number]) => ({ ...linkShape(link), dest: link.dest ? "internal" : undefined });
      expect(summary.links.map(internal)).toEqual(expected.links.map(internal));
      expect(summary.imagesPerPage).toEqual(movedImages(fixture.name, expected.imagesPerPage));
      if (fixture.name !== "multilingual") {
        const words = (text: string) => text.replace(/\s+/g, "");
        expect(summary.pageText.map(words)).toEqual(movedText(fixture.name, expected.pageText.map(words)));
      }
    });
  }

  for (const fixture of LATIN_FIXTURES) {
    it(`${fixture.name}: every line starts where Chromium put it`, async () => {
      const { bytes } = await generateInNode(fixture.template, { values: fixture.values });
      const mine = runsOnLines(await getTextRuns(bytes));
      const theirs = movedRuns(fixture.name, runsOnLines(await getTextRuns(readFileSync(join(BASELINES, `${fixture.name}.pdf`)))));
      const misplaced = theirs
        .filter((run) => !mine.some((other) => other.page === run.page && Math.abs(other.y - run.y) < 1 && Math.abs(other.x - run.x) < 1))
        .map((run) => `page ${run.page} (${run.x}, ${run.y}) ${JSON.stringify(run.text.slice(0, 30))}`);
      expect(misplaced).toEqual([]);
      expect(mine.length).toBe(theirs.length);
    });
  }
});
