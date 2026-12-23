import { describe, expect, it } from "vitest";
import {
  appendGroupColumn,
  columnHeadingText,
  hasColumnHeadings,
  hasRowHeadings,
  headerLayout,
  headingsHaveText,
  mergeGroup,
  moveGroupColumn,
  normalizeHeaderGroups,
  removeGroupColumn,
  splitGroup,
  tableHeadings,
  withHeaderGroups,
} from "../../app/lib/table-headers";
import { getCellFieldType, getFillableCells, getTableFieldLabels } from "../../app/lib/table-fields";
import { moveTableColumn, moveTableRow } from "../../app/lib/table-edit";
import type { TableData } from "../../app/types/template";

const quarters: TableData = {
  caption: "Sales",
  headerGroups: [[{ text: "", span: 1 }, { text: "Q1", span: 3 }, { text: "Q2", span: 2 }]],
  headers: ["Region", "Jan", "Feb", "Mar", "Apr", "May"],
  rows: [["North", "1", "2", "3", "4", "5"]],
};

const brief = (table: TableData) =>
  headerLayout(table).cells.map((c) => `${c.blank ? "_" : c.text}@${c.row},${c.col} ${c.rowSpan}x${c.colSpan}`);

describe("headerLayout", () => {
  it("is one heading row when there are no groups", () => {
    const layout = headerLayout({ caption: "", headers: ["A", "B"], rows: [] });
    expect(layout.rowCount).toBe(1);
    expect(brief({ caption: "", headers: ["A", "B"], rows: [] })).toEqual(["A@0,0 1x1", "B@0,1 1x1"]);
  });

  it("lets a column heading reach up under a blank group cell", () => {
    expect(headerLayout(quarters).rowCount).toBe(2);
    expect(brief(quarters)).toEqual([
      "Region@0,0 2x1",
      "Q1@0,1 1x3",
      "Q2@0,4 1x2",
      "Jan@1,1 1x1",
      "Feb@1,2 1x1",
      "Mar@1,3 1x1",
      "Apr@1,4 1x1",
      "May@1,5 1x1",
    ]);
  });

  it("stacks two group rows, and a group reaches up under a blank one", () => {
    const table: TableData = {
      caption: "",
      headerGroups: [
        [{ text: "", span: 1 }, { text: "2025", span: 4 }, { text: "", span: 2 }],
        [{ text: "", span: 1 }, { text: "H1", span: 2 }, { text: "H2", span: 2 }, { text: "Totals", span: 2 }],
      ],
      headers: ["Region", "Q1", "Q2", "Q3", "Q4", "Sum", "Mean"],
      rows: [],
    };
    expect(brief(table)).toEqual([
      "Region@0,0 3x1",
      "2025@0,1 1x4",
      "Totals@0,5 2x2",
      "H1@1,1 1x2",
      "H2@1,3 1x2",
      "Q1@2,1 1x1",
      "Q2@2,2 1x1",
      "Q3@2,3 1x1",
      "Q4@2,4 1x1",
      "Sum@2,5 1x1",
      "Mean@2,6 1x1",
    ]);
  });

  it("leaves blank space that only covers part of a wider cell below as an empty cell", () => {
    const table: TableData = {
      caption: "",
      headerGroups: [
        [{ text: "", span: 1 }, { text: "Top", span: 1 }],
        [{ text: "Wide", span: 2 }],
      ],
      headers: ["A", "B"],
      rows: [],
    };
    expect(brief(table)).toEqual(["_@0,0 1x1", "Top@0,1 1x1", "Wide@1,0 1x2", "A@2,0 1x1", "B@2,1 1x1"]);
  });

  it("ignores group rows that are blank all the way across", () => {
    const table = { ...quarters, headerGroups: [[{ text: "", span: 6 }], ...quarters.headerGroups!] };
    expect(headerLayout(table).rowCount).toBe(2);
  });
});

describe("normalizeHeaderGroups", () => {
  it("cuts and pads spans to the column count", () => {
    expect(normalizeHeaderGroups([[{ text: "A", span: 5 }]], 3)).toEqual([[{ text: "A", span: 3 }]]);
    expect(normalizeHeaderGroups([[{ text: "A", span: 2 }]], 4)).toEqual([[{ text: "A", span: 2 }, { text: "", span: 2 }]]);
    expect(normalizeHeaderGroups([[{ text: "A", span: 0 }]], 2)).toEqual([[{ text: "A", span: 1 }, { text: "", span: 1 }]]);
  });

  it("drops blank rows unless asked to keep them", () => {
    const blank = [[{ text: "", span: 2 }]];
    expect(normalizeHeaderGroups(blank, 2)).toBeUndefined();
    expect(normalizeHeaderGroups(blank, 2, { keepBlankRows: true })).toEqual(blank);
  });

  it("withHeaderGroups removes the field when nothing is left", () => {
    expect("headerGroups" in withHeaderGroups(quarters, [[{ text: "", span: 6 }]])).toBe(false);
  });
});

describe("editing group rows", () => {
  const groups = quarters.headerGroups!;

  it("merges a cell with the one to its right or left, keeping the clicked cell's text", () => {
    expect(mergeGroup(groups, 0, 0, "right")[0]).toEqual([{ text: "Q1", span: 4 }, { text: "Q2", span: 2 }]);
    expect(mergeGroup(groups, 0, 1, "right")[0]).toEqual([{ text: "", span: 1 }, { text: "Q1", span: 5 }]);
    expect(mergeGroup(groups, 0, 2, "left")[0]).toEqual([{ text: "", span: 1 }, { text: "Q2", span: 5 }]);
    expect(mergeGroup(groups, 0, 1, "left")[0]).toEqual([{ text: "Q1", span: 4 }, { text: "Q2", span: 2 }]);
  });

  it("does nothing when there is no neighbour on that side", () => {
    expect(mergeGroup(groups, 0, 0, "left")).toEqual(groups);
    expect(mergeGroup(groups, 0, 2, "right")).toEqual(groups);
  });

  it("splits a cell into single columns", () => {
    expect(splitGroup(groups, 0, 2)[0]).toEqual([
      { text: "", span: 1 },
      { text: "Q1", span: 3 },
      { text: "Q2", span: 1 },
      { text: "", span: 1 },
    ]);
  });

  it("follows columns being removed and added", () => {
    expect(removeGroupColumn(groups, 2)![0]).toEqual([{ text: "", span: 1 }, { text: "Q1", span: 2 }, { text: "Q2", span: 2 }]);
    expect(removeGroupColumn(groups, 0)![0]).toEqual([{ text: "Q1", span: 3 }, { text: "Q2", span: 2 }]);
    expect(appendGroupColumn(groups)![0].at(-1)).toEqual({ text: "", span: 1 });
  });
});

describe("headings read with their groups", () => {
  it("puts group labels before the column heading", () => {
    expect(columnHeadingText(quarters, 0)).toBe("Region");
    expect(columnHeadingText(quarters, 2)).toBe("Q1 Feb");
  });

  it("names fillable cells with the full heading", () => {
    const table: TableData = { ...quarters, rows: [["", "", "", "", "", ""]], fillable: [[false, false, "text", false, false, false]] };
    expect([...getTableFieldLabels(table).values()]).toEqual(["Q1 Feb, row 1"]);
  });
});

describe("moving columns and rows", () => {
  // Region | Q1: Jan Feb Mar | Q2: Apr May
  const groupRow = (table: TableData) => table.headerGroups?.[0].map((g) => `${g.text || "-"}:${g.span}`);

  it("moves a column's heading, cells and fillable fields together", () => {
    const table: TableData = { ...quarters, fillable: [[false, "text", false, false, false, false]] };
    const moved = moveTableColumn(table, 1, 3);
    expect(moved.headers).toEqual(["Region", "Feb", "Mar", "Jan", "Apr", "May"]);
    expect(moved.rows[0]).toEqual(["North", "2", "3", "1", "4", "5"]);
    expect(moved.fillable?.[0]).toEqual([false, false, false, "text", false, false]);
  });

  it("keeps a column in its group when it moves within the group, even to the group's edge", () => {
    expect(groupRow(moveTableColumn(quarters, 3, 1))).toEqual(["-:1", "Q1:3", "Q2:2"]);
    expect(groupRow(moveTableColumn(quarters, 1, 3))).toEqual(["-:1", "Q1:3", "Q2:2"]);
  });

  it("joins the group a column is dropped inside", () => {
    const moved = moveTableColumn(quarters, 0, 2);
    expect(moved.headers).toEqual(["Jan", "Feb", "Region", "Mar", "Apr", "May"]);
    expect(groupRow(moved)).toEqual(["Q1:4", "Q2:2"]);
  });

  it("leaves a column ungrouped when dropped between two other groups", () => {
    // Region (no group) to between Q1 and Q2: it touches neither its own group nor lands inside one.
    const moved = moveTableColumn(quarters, 0, 3);
    expect(moved.headers).toEqual(["Jan", "Feb", "Mar", "Region", "Apr", "May"]);
    expect(groupRow(moved)).toEqual(["Q1:3", "-:1", "Q2:2"]);
  });

  it("takes a one-column group label along", () => {
    const table: TableData = {
      caption: "",
      headerGroups: [[{ text: "ID", span: 1 }, { text: "Q1", span: 3 }]],
      headers: ["Code", "Jan", "Feb", "Mar"],
      rows: [],
    };
    expect(groupRow(moveTableColumn(table, 0, 3))).toEqual(["Q1:3", "ID:1"]);
    // Dropped inside Q1, it splits Q1 around itself.
    expect(groupRow(moveTableColumn(table, 0, 2))).toEqual(["Q1:2", "ID:1", "Q1:1"]);
  });

  it("follows the same rules in every group row", () => {
    expect(moveGroupColumn([[{ text: "All", span: 3 }], [{ text: "A", span: 2 }, { text: "B", span: 1 }]], 2, 0)).toEqual([
      [{ text: "All", span: 3 }],
      [{ text: "B", span: 1 }, { text: "A", span: 2 }],
    ]);
  });

  it("moves a row with its fillable fields", () => {
    const table: TableData = {
      caption: "",
      headers: ["A", "B"],
      rows: [["1", "2"], ["3", "4"], ["5", "6"]],
      fillable: [[false, false], [false, "checkbox"], [false, false]],
    };
    const moved = moveTableRow(table, 1, 0);
    expect(moved.rows).toEqual([["3", "4"], ["1", "2"], ["5", "6"]]);
    expect(moved.fillable).toEqual([[false, "checkbox"], [false, false], [false, false]]);
  });

  it("ignores moves out of range", () => {
    expect(moveTableColumn(quarters, 0, 9)).toBe(quarters);
    expect(moveTableRow(quarters, 0, -1)).toBe(quarters);
  });
});

describe("row headings", () => {
  const sales: TableData = {
    caption: "Sales",
    headers: ["Region", "Jan", "Feb"],
    rows: [
      ["North", "1", ""],
      ["South", "", "4"],
    ],
    fillable: [
      ["text", false, "text"],
      [false, "checkbox", false],
    ],
  };

  it("reads a table without the setting as first-row headings, as before", () => {
    expect(tableHeadings(sales)).toBe("first-row");
    expect(hasColumnHeadings(sales)).toBe(true);
    expect(hasRowHeadings(sales)).toBe(false);
  });

  it("knows which headings each choice has", () => {
    const of = (headings: TableData["headings"]) => [hasColumnHeadings({ ...sales, headings }), hasRowHeadings({ ...sales, headings })];
    expect(of("first-row")).toEqual([true, false]);
    expect(of("first-column")).toEqual([false, true]);
    expect(of("both")).toEqual([true, true]);
  });

  it("never makes a row heading a field, and keeps the mark for if the choice is undone", () => {
    const both: TableData = { ...sales, headings: "both" };
    expect(getCellFieldType(both, 0, 0)).toBeNull();
    expect(getFillableCells(both).map(({ row, col }) => `${row},${col}`)).toEqual(["0,2", "1,1"]);
    expect(getCellFieldType({ ...both, headings: "first-row" }, 0, 0)).toBe("text");
  });

  it("names fields from the row heading and the column heading", () => {
    const labels = getTableFieldLabels({ ...sales, headings: "both" });
    expect(labels.get("0,2")).toBe("North, Feb");
    expect(labels.get("1,1")).toBe("South, Jan");
  });

  it("has no heading rows without first-row headings, and names columns by number", () => {
    const firstColumn: TableData = { ...sales, headings: "first-column" };
    expect(headerLayout(firstColumn)).toEqual({ rowCount: 0, cells: [] });
    expect(columnHeadingText(firstColumn, 1)).toBe("column 2");
    expect(getTableFieldLabels(firstColumn).get("0,2")).toBe("North, column 3");
  });

  it("checks that every heading has text, for the headings the table has", () => {
    const blankRowHeading: TableData = { ...sales, rows: [["North", "1", ""], ["", "", "4"]] };
    expect(headingsHaveText(blankRowHeading)).toBe(true);
    expect(headingsHaveText({ ...blankRowHeading, headings: "both" })).toBe(false);

    const blankColumnHeading: TableData = { ...sales, headers: ["Region", "", "Feb"] };
    expect(headingsHaveText(blankColumnHeading)).toBe(false);
    // The top row is ordinary cells here, apart from its first cell (its own row heading).
    expect(headingsHaveText({ ...blankColumnHeading, headings: "first-column" })).toBe(true);
    expect(headingsHaveText({ ...sales, headers: ["", "Jan", "Feb"], headings: "first-column" })).toBe(false);
  });
});
