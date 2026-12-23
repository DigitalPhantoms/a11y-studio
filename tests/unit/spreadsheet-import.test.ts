/**
 * Importing spreadsheets with merged heading cells: merges over several
 * columns at the top become grouped headings; anything else is still split.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { hasRowLabels, importSheet, normalizeSheet, parseSpreadsheet, type RawSheet } from "../../app/lib/spreadsheet";

const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/spreadsheets/${name}`, import.meta.url));

function csvFile(text: string, name = "sales.csv") {
  return new File([text], name, { type: "text/csv" });
}

/** A sheet as the xlsx reader returns it: merged values already repeated into every cell. */
function mergedSheet(): RawSheet {
  return {
    name: "Quarterly",
    rows: [
      ["Region", "Q1", "Q1", "Q1", "Q2", "Q2"],
      ["Region", "Jan", "Feb", "Mar", "Jan", "Feb"],
      ["North", "1", "2", "3", "4", "5"],
      ["South", "6", "7", "8", "9", "10"],
    ],
    merges: [
      { ref: "A1:A2", row: 0, col: 0, rowSpan: 2, colSpan: 1 },
      { ref: "B1:D1", row: 0, col: 1, rowSpan: 1, colSpan: 3 },
      { ref: "E1:F1", row: 0, col: 4, rowSpan: 1, colSpan: 2 },
    ],
    copiedCells: ["1,0", "0,2", "0,3", "0,5"],
  };
}

describe("merged heading cells", () => {
  it("become grouped headings, with each column keeping its own heading", () => {
    const { table, issues } = normalizeSheet(mergedSheet());
    expect(table.headerGroups).toEqual([
      [
        { text: "", span: 1 },
        { text: "Q1", span: 3 },
        { text: "Q2", span: 2 },
      ],
    ]);
    // "Jan" and "Feb" repeat, but under different groups, so they aren't renamed.
    expect(table.headers).toEqual(["Region", "Jan", "Feb", "Mar", "Jan", "Feb"]);
    expect(table.rows).toEqual([
      ["North", "1", "2", "3", "4", "5"],
      ["South", "6", "7", "8", "9", "10"],
    ]);
    const kept = issues.find((issue) => issue.message.startsWith("Kept merged heading cells"));
    expect(kept?.location).toBe("Cells A1:A2; B1:D1; E1:F1");
    expect(issues.some((issue) => issue.message.startsWith("Split merged cells"))).toBe(false);
    expect(issues.some((issue) => issue.message.startsWith("Renamed repeated"))).toBe(false);
  });

  it("can still be read the old way, split into one heading row", () => {
    const { table, issues } = normalizeSheet(mergedSheet(), "none");
    expect(table.headerGroups).toBeUndefined();
    expect(table.headers).toEqual(["Region", "Q1", "Q1 (2)", "Q1 (3)", "Q2", "Q2 (2)"]);
    expect(issues.some((issue) => issue.message.startsWith("Split merged cells"))).toBe(true);
  });

  it("offers both readings, grouped by default", () => {
    const sheet = importSheet(mergedSheet());
    expect(sheet.headingChoice?.groupedByDefault).toBe(true);
    expect(sheet.table).toEqual(sheet.headingChoice?.grouped.table);
    expect(sheet.headingChoice?.plain.table.headerGroups).toBeUndefined();
  });

  it("splits merges in the body of the table as before", () => {
    const raw: RawSheet = {
      name: "Sheet1",
      rows: [
        ["Name", "Score"],
        ["Ann", "1"],
        ["Ann", "2"],
      ],
      merges: [{ ref: "A2:A3", row: 1, col: 0, rowSpan: 2, colSpan: 1 }],
      copiedCells: ["2,0"],
    };
    const sheet = importSheet(raw);
    expect(sheet.table.headerGroups).toBeUndefined();
    expect(sheet.headingChoice).toBeUndefined();
    expect(sheet.table.rows).toEqual([
      ["Ann", "1"],
      ["Ann", "2"],
    ]);
    expect(sheet.issues.find((issue) => issue.message.startsWith("Split merged cells"))?.location).toBe("Cells A2:A3");
  });

  it("keeps groups in step with the column cap", () => {
    const columns = 24;
    const raw: RawSheet = {
      name: "Wide",
      rows: [
        Array.from({ length: columns }, () => "Group"),
        Array.from({ length: columns }, (_, c) => `H${c + 1}`),
        Array.from({ length: columns }, (_, c) => String(c)),
      ],
      merges: [{ ref: "A1:X1", row: 0, col: 0, rowSpan: 1, colSpan: columns }],
    };
    const { table } = normalizeSheet(raw);
    expect(table.headers).toHaveLength(20);
    expect(table.headerGroups).toEqual([[{ text: "Group", span: 20 }]]);
  });
});

describe("a real .xlsx file", () => {
  it("reads merged headings as groups, uses the banner as the caption, and splits a body merge", async () => {
    const bytes = readFileSync(fixture("grouped-headings.xlsx"));
    const [sheet] = await parseSpreadsheet(new File([bytes], "grouped-headings.xlsx"));
    expect(sheet.table.caption).toBe("Sales 2025");
    expect(sheet.table.headerGroups).toEqual([
      [
        { text: "", span: 1 },
        { text: "Q1", span: 3 },
        { text: "Q2", span: 2 },
      ],
    ]);
    expect(sheet.table.headers).toEqual(["Region", "Jan", "Feb", "Mar", "Apr", "May"]);
    expect(sheet.table.rows).toEqual([
      ["North", "1", "2", "3", "4", "5"],
      ["South", "6", "7", "8", "9", "10"],
      ["South", "11", "12", "13", "14", "15"],
    ]);
    const messages = sheet.issues.map((issue) => `${issue.message} ${issue.location ?? ""}`);
    expect(messages).toContainEqual(expect.stringMatching(/^Kept merged heading cells.*Cells A2:A3; B2:D2; E2:F2$/));
    expect(messages).toContainEqual(expect.stringMatching(/^Split merged cells.*Cells A5:A6$/));
  });
});

describe("CSV files, which lose their merges", () => {
  it("suggests groups for a first row of labels over several columns, off by default", async () => {
    const [sheet] = await parseSpreadsheet(
      csvFile("Region,Q1,,,Q2,\n,Jan,Feb,Mar,Apr,May\nNorth,1,2,3,4,5\nSouth,6,7,8,9,10\n"),
    );
    expect(sheet.headingChoice?.groupedByDefault).toBe(false);
    expect(sheet.table.headerGroups).toBeUndefined();
    const grouped = sheet.headingChoice!.grouped.table;
    expect(grouped.headerGroups).toEqual([
      [
        { text: "", span: 1 },
        { text: "Q1", span: 3 },
        { text: "Q2", span: 2 },
      ],
    ]);
    // "Region" sat over a blank cell, so it is the first column's heading.
    expect(grouped.headers).toEqual(["Region", "Jan", "Feb", "Mar", "Apr", "May"]);
    expect(grouped.rows).toHaveLength(2);
  });

  it("does not suggest groups for an ordinary file", async () => {
    const [sheet] = await parseSpreadsheet(csvFile("Name,Score\nAnn,1\nBen,2\n"));
    expect(sheet.headingChoice).toBeUndefined();
  });

  it("does not suggest groups when the second row is numbers", async () => {
    const [sheet] = await parseSpreadsheet(csvFile("Name,Scores,\nAnn,1,2\nBen,3,4\nCat,5,6\n"));
    expect(sheet.headingChoice).toBeUndefined();
  });

  it("does not suggest groups when a sub-heading is missing", async () => {
    const [sheet] = await parseSpreadsheet(csvFile("Name,Scores,,Note\n,Q1,,Text\nAnn,1,2,x\nBen,3,4,y\n"));
    expect(sheet.headingChoice).toBeUndefined();
  });
});

describe("row headings", () => {
  it("suggests the first column as row headings when it labels rows of figures", async () => {
    const [sheet] = await parseSpreadsheet(csvFile(",Jan,Feb\nNorth,1,2\nSouth,3,4\n"));
    expect(sheet.suggestedHeadings).toBe("both");
  });

  it("suggests only first-row headings for lists that aren't figures, or whose first column repeats", async () => {
    const [people] = await parseSpreadsheet(csvFile("Name,Email\nAda,ada@example.com\nGrace,grace@example.com\n"));
    expect(people.suggestedHeadings).toBe("first-row");
    const [repeats] = await parseSpreadsheet(csvFile("Region,Jan\nNorth,1\nNorth,2\n"));
    expect(repeats.suggestedHeadings).toBe("first-row");
  });

  it("checks the first column's labels and the figures beside them", () => {
    const table = (rows: string[][]) => ({ caption: "", headers: ["", "Jan", "Feb"], rows });
    expect(hasRowLabels(table([["North", "1", "2"], ["South", "3", ""]]))).toBe(true);
    expect(hasRowLabels(table([["North", "1", "2"]]))).toBe(false);
    expect(hasRowLabels(table([["North", "1", "2"], ["", "3", "4"]]))).toBe(false);
    expect(hasRowLabels(table([["2024", "1", "2"], ["2025", "3", "4"]]))).toBe(false);
    expect(hasRowLabels(table([["North", "high", "low"], ["South", "low", "high"]]))).toBe(false);
  });

  it("can read the top row as ordinary cells, kept exactly as they are", async () => {
    const [sheet] = await parseSpreadsheet(csvFile(",Jan,Jan\nNorth,1,2\nSouth,3,4\n"));
    // Read as headings, the blank is named and the repeat renamed...
    expect(sheet.table.headers).toEqual(["Column 1", "Jan", "Jan (2)"]);
    // ...but as ordinary cells, nothing is changed.
    expect(sheet.topRowAsData?.table.headers).toEqual(["", "Jan", "Jan"]);
    expect(sheet.topRowAsData?.table.rows).toEqual([["North", "1", "2"], ["South", "3", "4"]]);
    expect(sheet.topRowAsData?.issues.map((issue) => issue.message).join(" ")).not.toMatch(/Named|Renamed/);
  });

  it("reads merged headings as plain cells when the top row is ordinary cells", () => {
    const sheet = importSheet(mergedSheet());
    expect(sheet.topRowAsData?.table.headerGroups).toBeUndefined();
  });

  it("judges the first column below every heading row, so grouped headings don't hide row labels", () => {
    expect(importSheet(mergedSheet()).suggestedHeadings).toBe("both");
  });
});

