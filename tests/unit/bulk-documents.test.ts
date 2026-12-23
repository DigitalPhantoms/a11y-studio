import { describe, expect, it } from "vitest";
import {
  blankCsv,
  BULK_MAX_ROWS,
  bulkArchiveName,
  describeRows,
  prepareBulkRows,
  readBulkSheet,
  suggestMapping,
  summarizeProblems,
} from "../../app/lib/bulk-documents";
import { openZip } from "../../app/lib/spreadsheet/zip";
import { getTemplateFields } from "../../app/lib/template-output";
import { crc32, ZipWriter } from "../../app/lib/zip-writer";
import type { Template } from "../../app/types/template";

const letter: Template = {
  id: "bulk-letter",
  title: "Letter for {{client_name}}",
  language: "en",
  blocks: [
    { id: "p1", type: "paragraph", textContent: "Dear {{client_name}}, you owe {{amount_due}}." },
  ],
};

const sheet = (rows: string[][], firstRow?: number) => readBulkSheet({ name: "Sheet1", rows, merges: [], firstRow })!;

describe("readBulkSheet", () => {
  it("uses the first non-empty row as headings and numbers rows as the spreadsheet does", () => {
    const result = sheet([
      ["", ""],
      ["Client name", "Amount due"],
      ["Ada", "£5"],
      ["", ""],
      ["Grace", "£7"],
    ]);
    expect(result.columns).toEqual(["Client name", "Amount due"]);
    expect(result.rows).toEqual([
      { rowNumber: 3, cells: ["Ada", "£5"] },
      { rowNumber: 5, cells: ["Grace", "£7"] },
    ]);
  });

  it("counts from where an .xlsx grid starts", () => {
    const result = sheet([["client_name"], ["Ada"]], 3);
    expect(result.rows[0].rowNumber).toBe(5);
  });

  it("names columns without a heading and drops empty trailing columns", () => {
    const result = sheet([
      ["client_name", "", ""],
      ["Ada", "note", ""],
    ]);
    expect(result.columns).toEqual(["client_name", "Column B"]);
  });

  it("returns null for an empty sheet and caps the number of rows", () => {
    expect(readBulkSheet({ name: "Empty", rows: [["", ""]], merges: [] })).toBeNull();
    const big = sheet([["client_name"], ...Array.from({ length: BULK_MAX_ROWS + 3 }, (_, i) => [`Row ${i}`])]);
    expect(big.rows).toHaveLength(BULK_MAX_ROWS);
    expect(big.rowsLeftOut).toBe(3);
  });
});

describe("suggestMapping", () => {
  it("matches headings by key or label, ignoring case, spaces and punctuation", () => {
    const fields = getTemplateFields(letter);
    expect(suggestMapping(["AMOUNT-DUE", "Client Name"], fields)).toEqual({ client_name: 1, amount_due: 0 });
    expect(suggestMapping(["Something else"], fields)).toEqual({ client_name: null, amount_due: null });
  });
});

describe("prepareBulkRows", () => {
  const data = sheet([
    ["client_name", "amount_due"],
    ["Ada", "£5"],
    ["Grace", ""],
    ["Ada", "£9"],
  ]);
  const mapping = suggestMapping(data.columns, getTemplateFields(letter));
  const rows = prepareBulkRows(letter, data, mapping);

  it("fills one document per row", () => {
    expect(rows[0].title).toBe("Letter for Ada");
    expect(rows[0].document.blocks[0].textContent).toContain("you owe £5");
    expect(rows[0].problems).toEqual([]);
  });

  it("flags rows with missing values", () => {
    expect(rows[1].problems).toEqual(["Missing Amount Due."]);
  });

  it("gives every PDF a unique file name", () => {
    expect(rows.map((row) => row.filename)).toEqual(["letter-for-ada.pdf", "letter-for-grace.pdf", "letter-for-ada-2.pdf"]);
  });

  it("flags rows that fail the automated checks", () => {
    const withImage: Template = {
      ...letter,
      blocks: [...letter.blocks, { id: "img", type: "image", imageData: { src: "", altText: "" } }],
    };
    const [row] = prepareBulkRows(withImage, data, mapping);
    expect(row.problems.some((problem) => problem.startsWith("Image alternatives:"))).toBe(true);
  });

  it("groups problems by the rows they affect", () => {
    expect(summarizeProblems(rows)).toEqual([{ problem: "Missing Amount Due.", rowNumbers: [3] }]);
    expect(describeRows([3])).toBe("Row 3");
    expect(describeRows([2, 5, 9])).toBe("Rows 2, 5 and 9");
    expect(describeRows([1, 2, 3, 4, 5, 6, 7, 8, 9])).toBe("9 rows, including rows 1, 2, 3, 4, 5");
  });
});

describe("helpers", () => {
  it("makes a blank CSV and an archive name", () => {
    expect(blankCsv(getTemplateFields(letter))).toBe("client_name,amount_due\r\n");
    expect(bulkArchiveName(letter)).toBe("letter-for-documents.zip");
  });
});

describe("ZipWriter", () => {
  it("computes the standard CRC-32", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("writes an archive the zip reader opens, with UTF-8 names and binary content intact", async () => {
    const writer = new ZipWriter();
    const binary = Uint8Array.from({ length: 256 }, (_, i) => i);
    writer.add("first.pdf", binary);
    writer.add("café.txt", new TextEncoder().encode("bonjour"));
    expect(() => writer.add("first.pdf", binary)).toThrow();

    const archive = openZip(await writer.toBlob().arrayBuffer());
    expect(archive.names()).toEqual(["first.pdf", "café.txt"]);
    expect(await archive.readBytes("first.pdf")).toEqual(binary);
    expect(await archive.readText("café.txt")).toBe("bonjour");
  });
});
