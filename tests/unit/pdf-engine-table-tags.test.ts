/**
 * Every table row is tagged with one cell per column, even when cells (or a
 * whole row) are empty. Empty cells draw nothing, so without this their TD
 * would be dropped and PAC reports an irregular table.
 */
import { describe, expect, it } from "vitest";
import type { TableData, Template } from "../../app/types/template";
import { minimalDocument } from "../fixtures/documents";
import { generateInNode } from "../support/engine";
import { findByRole, inspectPdf, type StructNode } from "../support/pdf-inspect";

const HEADERS = ["Date:", "Time:", "Hearing Type:", "Location:"];

function tableDocument(rows: string[][]): Template {
  return {
    ...minimalDocument,
    blocks: [{ id: "hearings", type: "table", tableData: { caption: "Hearings", headers: HEADERS, rows } }],
  };
}

const cellText = (cell: StructNode) => (cell.text ?? "").trim();

async function tableRows(template: Template) {
  const summary = await inspectPdf((await generateInNode(template)).bytes);
  const [table] = findByRole(summary.structTree, "Table");
  return (table.children ?? []).filter((node) => node.role === "TR");
}

describe("table tags", () => {
  it("keeps empty cells and empty rows, in column order", async () => {
    const rows = [
      ["tes", "", "", ""],
      ["", "10:00", "", ""],
      ["", "", "", "Room 2"],
      ["", "", "", ""],
      ["test", "11:00", "Motion", "Room 1"],
    ];
    const trs = await tableRows(tableDocument(rows));
    expect(trs).toHaveLength(rows.length + 1);
    expect(trs[0].children?.map((cell) => cell.role)).toEqual(["TH", "TH", "TH", "TH"]);
    trs.slice(1).forEach((tr, r) => {
      expect(tr.children?.map((cell) => cell.role), `row ${r + 1}`).toEqual(["TD", "TD", "TD", "TD"]);
      expect(tr.children?.map(cellText), `row ${r + 1}`).toEqual(rows[r]);
    });
  });

  it("keeps empty cells in a table that breaks across pages", async () => {
    const rows = Array.from({ length: 80 }, (_, r) => [r % 3 === 0 ? "" : `Day ${r + 1}`, "", r % 5 === 0 ? "Hearing" : "", ""]);
    const template = tableDocument(rows);
    const { bytes, pageCount } = await generateInNode(template);
    expect(pageCount).toBeGreaterThan(1);
    const [table] = findByRole((await inspectPdf(bytes)).structTree, "Table");
    const trs = (table.children ?? []).filter((node) => node.role === "TR");
    expect(trs).toHaveLength(rows.length + 1);
    for (const tr of trs.slice(1)) expect(tr.children).toHaveLength(HEADERS.length);
  });
});

describe("grouped column headings", () => {
  const grouped = (rows: string[][]): Template => ({
    ...minimalDocument,
    blocks: [
      {
        id: "sales",
        type: "table",
        tableData: {
          caption: "Sales",
          headerGroups: [
            [
              { text: "", span: 1 },
              { text: "Q1", span: 3 },
              { text: "Q2", span: 2 },
            ],
          ],
          headers: ["Region", "Jan", "Feb", "Mar", "Apr", "May"],
          rows,
        } satisfies TableData,
      },
    ],
  });

  it("tags a group row with spans, and points each cell at its group and column headings", async () => {
    const trs = await tableRows(grouped([["North", "1", "2", "3", "4", "5"]]));
    expect(trs).toHaveLength(3);

    const [groupRow, headingRow, body] = trs;
    expect(groupRow.children?.map((cell) => [cell.role, cellText(cell), cell.attributes?.ColSpan, cell.attributes?.RowSpan])).toEqual([
      ["TH", "Region", undefined, "2"],
      ["TH", "Q1", "3", undefined],
      ["TH", "Q2", "2", undefined],
    ]);
    for (const th of groupRow.children ?? []) expect(th.attributes?.Scope).toBe("Column");
    // Region spans both rows, so the second row has only the months.
    expect(headingRow.children?.map(cellText)).toEqual(["Jan", "Feb", "Mar", "Apr", "May"]);

    const ids = new Map(
      [...(groupRow.children ?? []), ...(headingRow.children ?? [])].map((th) => [th.id, cellText(th)]),
    );
    const headingsOf = (td: StructNode) => (td.headerIds ?? []).map((id) => ids.get(id));
    expect(body.children?.map(headingsOf)).toEqual([
      ["Region"],
      ["Q1", "Jan"],
      ["Q1", "Feb"],
      ["Q1", "Mar"],
      ["Q2", "Apr"],
      ["Q2", "May"],
    ]);
  });

  it("repeats every heading row on later pages", async () => {
    const rows = Array.from({ length: 90 }, (_, r) => [`Region ${r + 1}`, "1", "2", "3", "4", "5"]);
    const { bytes, pageCount } = await generateInNode(grouped(rows));
    expect(pageCount).toBeGreaterThan(1);
    const summary = await inspectPdf(bytes);
    for (const text of summary.pageText.slice(1)) {
      expect(text).toMatch(/Region Q1 Q2 Jan Feb Mar Apr May/);
    }
    const [table] = findByRole(summary.structTree, "Table");
    // The repeats are artifacts: the tags still have one set of heading rows.
    expect((table.children ?? []).filter((node) => node.role === "TR")).toHaveLength(rows.length + 2);
  });

  it("leaves a table without groups exactly as before", async () => {
    const trs = await tableRows(tableDocument([["a", "b", "c", "d"]]));
    for (const th of trs[0].children ?? []) {
      expect(th.attributes?.ColSpan).toBeUndefined();
      expect(th.attributes?.RowSpan).toBeUndefined();
    }
    expect(trs[1].children?.map((td) => td.headerIds?.length)).toEqual([1, 1, 1, 1]);
  });
});

describe("row headings", () => {
  const sales = (headings: TableData["headings"], fillable?: TableData["fillable"]): Template => ({
    ...minimalDocument,
    blocks: [
      {
        id: "sales",
        type: "table",
        tableData: {
          caption: "Sales",
          headings,
          headers: ["Region", "Jan", "Feb"],
          rows: [
            ["North", "1", "2"],
            ["South", "3", "4"],
          ],
          fillable,
        } satisfies TableData,
      },
    ],
  });

  const idsOf = (trs: StructNode[]) =>
    new Map(trs.flatMap((tr) => tr.children ?? []).filter((cell) => cell.id).map((cell) => [cell.id, cellText(cell)]));

  it("tags the first cell of each row as its heading, alongside the column headings", async () => {
    const trs = await tableRows(sales("both"));
    expect(trs).toHaveLength(3);
    expect(trs[0].children?.map((cell) => [cell.role, cell.attributes?.Scope])).toEqual([
      ["TH", "Column"],
      ["TH", "Column"],
      ["TH", "Column"],
    ]);
    const ids = idsOf(trs);
    for (const [r, tr] of trs.slice(1).entries()) {
      expect(tr.children?.map((cell) => [cell.role, cell.attributes?.Scope])).toEqual([
        ["TH", "Row"],
        ["TD", undefined],
        ["TD", undefined],
      ]);
      const rowHeading = r === 0 ? "North" : "South";
      expect(tr.children?.slice(1).map((td) => (td.headerIds ?? []).map((id) => ids.get(id)))).toEqual([
        [rowHeading, "Jan"],
        [rowHeading, "Feb"],
      ]);
    }
  });

  it("with first-column headings only, tags the top row as ordinary cells with its own row heading", async () => {
    const trs = await tableRows(sales("first-column"));
    expect(trs).toHaveLength(3);
    const ids = idsOf(trs);
    expect(trs.map((tr) => tr.children?.map((cell) => `${cell.role} ${cellText(cell)}`))).toEqual([
      ["TH Region", "TD Jan", "TD Feb"],
      ["TH North", "TD 1", "TD 2"],
      ["TH South", "TD 3", "TD 4"],
    ]);
    for (const tr of trs) {
      expect(tr.children?.[0].attributes?.Scope).toBe("Row");
      for (const td of tr.children?.slice(1) ?? []) {
        expect((td.headerIds ?? []).map((id) => ids.get(id))).toEqual([cellText(tr.children![0])]);
      }
    }
  });

  it("does not make a row heading a form field", async () => {
    const { bytes } = await generateInNode(sales("both", [["text", "text", false], [false, false, false]]));
    const summary = await inspectPdf(bytes);
    expect(summary.fields?.map((field) => field.name)).toEqual(["field_1_r1_c2"]);
  });
});
