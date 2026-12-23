/**
 * Grouped column headings in the table editor and the spreadsheet import.
 */
import { expect, test, type Page } from "@playwright/test";
import { join } from "node:path";
import type { Template } from "../../app/types/template";
import { minimalDocument } from "../fixtures/documents";
import { axeScan } from "./support/axe";
import { waitForPreview } from "./support/preview";
import { readStoredValue, seedBuilderDraft, seedDocument } from "./support/storage";

// Playwright loads specs as CommonJS here, so no import.meta.
const xlsx = join(__dirname, "../fixtures/spreadsheets/grouped-headings.xlsx");

const template: Template = {
  ...minimalDocument,
  blocks: [
    {
      id: "sales",
      type: "table",
      tableData: { caption: "Sales", headers: ["Region", "Jan", "Feb", "Mar"], rows: [["North", "1", "2", "3"]] },
    },
  ],
};

async function savedTable(page: Page) {
  const library = JSON.parse((await readStoredValue(page, "a11y-studio-library-v1")) ?? "{}");
  return library.draft?.blocks?.find((block: { id: string }) => block.id === "sales")?.tableData;
}

async function openTableEditor(page: Page) {
  await seedBuilderDraft(page, template);
  await page.goto("/template-builder");
  await page.getByRole("button", { name: "Edit table" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Edit table" });
  await expect(dialog).toBeVisible();
  // The cell editors load lazily and push the buttons down as they appear;
  // wait until the layout stops moving so clicks land on what they aim at.
  const addRow = dialog.getByRole("button", { name: "Add row" });
  let last = -1;
  await expect
    .poll(async () => {
      const y = (await addRow.boundingBox())?.y ?? -1;
      const settled = y === last;
      last = y;
      return settled;
    }, { intervals: [250] })
    .toBe(true);
  return dialog;
}

/**
 * Waits until the page has handled the last mouse move of a drag. The drag
 * library applies moves in the next animation frame and discards one still
 * waiting when the mouse is released, which happens when frames are slow.
 */
async function dragCaughtUp(page: Page) {
  await page.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
}

test("groups columns under a shared heading in the table editor", async ({ page }) => {
  const dialog = await openTableEditor(page);
  await dialog.getByRole("button", { name: "Add heading group row" }).click();

  await dialog.getByRole("textbox", { name: "Group over column 2", exact: true }).click();
  await page.keyboard.type("Q1");
  await dialog.getByRole("button", { name: "Merge right: heading group row 1, column 2" }).click();
  // Merging left from column 4 pulls it into the group too, keeping "Q1".
  await dialog.getByRole("button", { name: "Merge left: heading group row 1, column 4" }).click();
  await expect(dialog.getByRole("textbox", { name: "Group over columns 2 to 4" })).toHaveText("Q1");

  // The grid and its buttons; the caption editor's toolbar is checked elsewhere.
  const results = await (await axeScan(page))
    .include(".table-editor-rows")
    .include(".table-editor-add-buttons")
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`)).toEqual([]);

  await expect
    .poll(() => savedTable(page))
    .toMatchObject({
      headerGroups: [
        [
          { text: "", span: 1 },
          { text: expect.stringContaining("Q1"), span: 3 },
        ],
      ],
    });

  // Removing a grouped column shrinks the group.
  await dialog.getByRole("button", { name: "Remove column 3" }).click();
  await expect
    .poll(async () => (await savedTable(page))?.headerGroups?.[0]?.map((g: { span: number }) => g.span))
    .toEqual([1, 2]);

  // Splitting the group, then removing the row, leaves an ordinary table.
  await dialog.getByRole("button", { name: "Split heading group row 1, columns 2 to 3 into single columns" }).click();
  await dialog.getByRole("button", { name: "Remove group row 1" }).click();
  await expect.poll(async () => (await savedTable(page))?.headerGroups).toBeUndefined();
});

test("imports merged headings from an .xlsx file as groups, with a choice to split them", async ({ page }) => {
  const dialog = await openTableEditor(page);
  await dialog.getByRole("button", { name: "Import from spreadsheet" }).click();
  const importer = page.getByRole("dialog", { name: "Import from spreadsheet" });
  await importer.getByLabel("Spreadsheet file").setInputFiles(xlsx);

  const grouped = importer.getByRole("checkbox", { name: "Use grouped column headings" });
  await expect(grouped).toBeChecked();
  const preview = importer.getByRole("region", { name: "Table preview" });
  await expect(preview.getByRole("columnheader", { name: "Q1" })).toHaveAttribute("colspan", "3");
  await expect(preview.getByRole("columnheader", { name: "Region" })).toHaveAttribute("rowspan", "2");

  const results = await (await axeScan(page)).include(".ss-import-dialog").analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`)).toEqual([]);

  await grouped.uncheck();
  await expect(preview.getByRole("columnheader", { name: "Q1", exact: true })).toHaveCount(1);
  await expect(preview.getByRole("columnheader", { name: "Jan" })).toHaveCount(0);
  await grouped.check();

  await importer.getByRole("button", { name: "Import table" }).click();
  await expect
    .poll(() => savedTable(page))
    .toMatchObject({
      caption: "Sales 2025",
      headerGroups: [
        [
          { text: "", span: 1 },
          { text: "Q1", span: 3 },
          { text: "Q2", span: 2 },
        ],
      ],
      headers: ["Region", "Jan", "Feb", "Mar", "Apr", "May"],
    });
  await expect(dialog.getByRole("textbox", { name: "Group over columns 2 to 4" })).toHaveText("Q1");
});

test("reorders columns and rows by dragging, by keyboard and with the move buttons", async ({ page }) => {
  const dialog = await openTableEditor(page);
  const headers = async () => (await savedTable(page))?.headers;
  const firstColumn = async () => (await savedTable(page))?.rows.map((row: string[]) => row[0]);

  // Add two rows so there is something to reorder.
  await dialog.getByRole("button", { name: "Add row" }).click();
  await dialog.getByRole("button", { name: "Add row" }).click();
  await dialog.getByRole("textbox", { name: "Row 2, Column 1" }).click();
  await page.keyboard.type("South");
  await dialog.getByRole("textbox", { name: "Row 3, Column 1" }).click();
  await page.keyboard.type("East");
  await expect.poll(firstColumn).toEqual(["North", expect.stringContaining("South"), expect.stringContaining("East")]);

  // Mouse: drag the "Region" column's handle onto the "Feb" column.
  const handle = dialog.getByRole("button", { name: "Reorder column 1" });
  const target = dialog.getByRole("button", { name: "Reorder column 3" });
  const from = (await handle.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  for (let step = 1; step <= 12; step++) {
    await page.mouse.move(
      from.x + from.width / 2 + ((to.x - from.x) * step) / 12,
      from.y + from.height / 2,
    );
    await page.waitForTimeout(30);
  }
  await dragCaughtUp(page);
  await page.mouse.up();
  await expect.poll(headers).toEqual(["Jan", "Feb", "Region", "Mar"]);
  // The cells went with the heading.
  await expect.poll(async () => (await savedTable(page))?.rows[0]).toEqual(["1", "2", "North", "3"]);

  // Keyboard: lift row 3 ("East"), move it up twice, drop.
  await dialog.getByRole("button", { name: "Reorder row 3" }).focus();
  await page.keyboard.press("Space");
  await page.waitForTimeout(150);
  await page.keyboard.press("ArrowUp");
  await page.waitForTimeout(150);
  await page.keyboard.press("ArrowUp");
  await page.waitForTimeout(150);
  await page.keyboard.press("Space");
  await expect.poll(async () => (await savedTable(page))?.rows.map((row: string[]) => row[2])).toEqual([
    expect.stringContaining("East"),
    "North",
    expect.stringContaining("South"),
  ]);

  // Buttons: one place at a time, with an announcement.
  await dialog.getByRole("button", { name: "Move column 3 right" }).click();
  await expect.poll(headers).toEqual(["Jan", "Feb", "Mar", "Region"]);
  await expect(dialog.getByRole("status").filter({ hasText: "Moved column" })).toHaveText(
    "Moved column Region to position 4 of 4.",
  );
  await dialog.getByRole("button", { name: "Move row 1 down" }).click();
  await expect.poll(async () => (await savedTable(page))?.rows.map((row: string[]) => row[3])).toEqual([
    "North",
    expect.stringContaining("East"),
    expect.stringContaining("South"),
  ]);
  await expect(dialog.getByRole("button", { name: "Move column 1 left" })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Move row 3 down" })).toBeDisabled();

  const results = await (await axeScan(page))
    .include(".table-editor-rows")
    .include(".table-editor-add-buttons")
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`)).toEqual([]);
});

test("a dragged column moves as a whole, and a dragged row stays inside the dialog", async ({ page }) => {
  // The drag library warns, as the drop areas mount, when one sits inside two scroll containers.
  const warnings: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("nested scroll container")) warnings.push(message.text());
  });
  const dialog = await openTableEditor(page);
  const box = async (selector: string) =>
    page.evaluate((sel) => {
      const r = document.querySelector(sel)!.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    }, selector);

  // Records, for every frame of the drag, how far any column's cells are from
  // its heading as drawn: measured after each frame's last animation callback.
  await page.evaluate(() => {
    const state = window as unknown as { worstGap: number };
    state.worstGap = 0;
    let frame = -1;
    let gap = 0;
    const measure = () => {
      gap = 0;
      for (const heading of document.querySelectorAll<HTMLElement>('[data-rfd-draggable-id^="sales-header-"]')) {
        const col = heading.dataset.rfdDraggableId!.split("-").pop();
        const cell = document.querySelector(`[data-table-col="${col}"]`);
        if (cell) gap = Math.max(gap, Math.abs(cell.getBoundingClientRect().left - heading.getBoundingClientRect().left));
      }
    };
    const original = window.requestAnimationFrame.bind(window);
    const wrap = (callback: FrameRequestCallback) => (time: number) => {
      if (time !== frame) {
        state.worstGap = Math.max(state.worstGap, gap);
        frame = time;
      }
      callback(time);
      measure();
    };
    window.requestAnimationFrame = (callback) => original(wrap(callback));
    const tick = () => original(wrap(tick));
    tick();
  });

  // The settings above the table push it to the bottom of a short dialog;
  // scroll it into view so the drag has room to drift down over the cells.
  await page.evaluate(() => {
    const body = document.querySelector(".table-editor-dialog-body")!;
    body.scrollTop = body.scrollHeight;
  });

  // Column 2 ("Jan"), dragged past the middle of column 3 while drifting down
  // over the cells: its body cell follows the heading mid-drag.
  const handle = (await dialog.getByRole("button", { name: "Reorder column 2" }).boundingBox())!;
  const next = (await dialog.getByRole("button", { name: "Reorder column 3" }).boundingBox())!;
  const distance = (next.x - handle.x) * 1.3;
  await page.mouse.move(handle.x + 10, handle.y + 10);
  await page.mouse.down();
  for (let step = 1; step <= 10; step++) {
    await page.mouse.move(handle.x + 10 + (distance * step) / 10, handle.y + 10 + step * 8);
    await page.waitForTimeout(30);
  }
  await dragCaughtUp(page);
  // Both are measured in one call, so they can't move in between.
  const columnGap = await page.evaluate(() => {
    const left = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().left;
    return Math.abs(left('[data-table-col="1"]') - left('[data-rfd-draggable-id="sales-header-1"]'));
  });
  expect(columnGap).toBeLessThan(2);
  await page.mouse.up();
  await expect.poll(async () => (await savedTable(page))?.headers).toEqual(["Region", "Feb", "Jan", "Mar"]);
  // No frame of the drag or the drop drew a column's cells away from its heading.
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as unknown as { worstGap: number }).worstGap)).toBeLessThan(2);
  // After the drop every column's cells are back under their headings,
  // including the neighbour that made way for the dragged column.
  await expect
    .poll(() =>
      page.evaluate(() =>
        [0, 1, 2, 3].filter((col) => {
          const heading = document.querySelector(`[data-rfd-draggable-id="sales-header-${col}"]`)!.getBoundingClientRect();
          return [...document.querySelectorAll(`[data-table-col="${col}"]`)].some(
            (cell) => Math.abs(cell.getBoundingClientRect().left - heading.left) > 2,
          );
        }),
      ),
    )
    .toEqual([]);

  // Row 1, dragged far below the dialog, is held inside its scroll area.
  await dialog.getByRole("button", { name: "Add row" }).click();
  const rowHandle = (await dialog.getByRole("button", { name: "Reorder row 1" }).boundingBox())!;
  await page.mouse.move(rowHandle.x + 10, rowHandle.y + 10);
  await page.mouse.down();
  for (let step = 1; step <= 12; step++) {
    await page.mouse.move(rowHandle.x + 10 + step * 25, rowHandle.y + 10 + step * 80);
    await page.waitForTimeout(30);
  }
  await dragCaughtUp(page);
  const area = await box(".table-editor-dialog-body");
  const row = await box('[data-rfd-draggable-id="sales-row-0"]');
  expect(row.bottom).toBeLessThanOrEqual(area.bottom + 1);
  expect(row.top).toBeGreaterThanOrEqual(area.top - 1);
  // It only moves up and down: its first cell stays under the first column.
  const firstColumn = await box('[data-rfd-draggable-id="sales-header-0"]');
  expect(Math.abs(row.left - firstColumn.left)).toBeLessThan(2);
  await page.mouse.up();
  expect(warnings).toEqual([]);
});

test("clicking a table in the preview opens the table editor, with the block's language in it", async ({ page }) => {
  const { workspaceUrl } = await seedDocument(page, template);
  await page.goto(workspaceUrl);
  await waitForPreview(page);

  // Block areas over the PDF are hidden from assistive technology, so found by class.
  const tableArea = page.locator(".pdfjs-block-bounds-box").first();
  await tableArea.click();
  const dialog = page.getByRole("dialog", { name: "Edit table" });
  await expect(dialog).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);

  await dialog.getByRole("checkbox", { name: /This block is in a different language/ }).check();
  await dialog.getByRole("combobox", { name: "Block language" }).selectOption("fr");
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toBeHidden();

  await tableArea.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("combobox", { name: "Block language" })).toHaveValue("fr");
});

test("long text in a cell wraps instead of widening its column", async ({ page }) => {
  const long = "This cell holds a long piece of text that keeps going so that it has to wrap onto several lines";
  await seedBuilderDraft(page, {
    ...template,
    blocks: [{ id: "sales", type: "table", tableData: { caption: "Sales", headers: ["Region", "Jan"], rows: [["North", long], ["South", "4"]] } }],
  });
  await page.goto("/template-builder");
  await page.getByRole("button", { name: "Edit table" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Edit table" });
  await expect(dialog.getByText(long)).toBeVisible();

  const sizes = await page.evaluate(() => {
    const width = (el: Element) => Math.round(el.getBoundingClientRect().width);
    const body = document.querySelector(".table-editor-dialog-body")!;
    return {
      heading: width(document.querySelector('[data-rfd-draggable-id="sales-header-1"]')!),
      cells: [...document.querySelectorAll('[data-table-col="1"]')].map(width),
      scrolls: body.scrollWidth > body.clientWidth,
    };
  });
  // Every row's cell is as wide as the heading, and the table fits the dialog.
  expect(sizes.cells).toEqual([sizes.heading, sizes.heading]);
  expect(sizes.scrolls).toBe(false);
});

test("chooses which cells are headings: the first row, the first column or both", async ({ page }) => {
  const dialog = await openTableEditor(page);
  const headings = dialog.getByRole("group", { name: "Headings" });
  await expect(headings.getByRole("radio", { name: "First row", exact: true })).toBeChecked();

  // Both: each row's first cell is its heading, and is never a form field.
  await headings.getByRole("radio", { name: "First row and first column" }).check();
  await expect.poll(async () => (await savedTable(page))?.headings).toBe("both");
  await expect(dialog.getByRole("textbox", { name: "Row 1 heading" })).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: "Fillable" })).toHaveCount(3);
  await expect(dialog.getByText("Row heading, not fillable")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Add heading group row" })).toBeVisible();
  const results = await (await axeScan(page)).include(".table-headings-options").include(".table-editor-rows").analyze();
  expect(results.violations.map((violation) => violation.id)).toEqual([]);

  // First column only: the top row is ordinary cells, so group rows don't apply.
  await headings.getByRole("radio", { name: "First column", exact: true }).check();
  await expect.poll(async () => (await savedTable(page))?.headings).toBe("first-column");
  await expect(dialog.getByRole("textbox", { name: "Top row heading" })).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "Top row, column 2" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Add heading group row" })).toHaveCount(0);

  // Back to the first row: the setting is dropped, as older saves have it.
  await headings.getByRole("radio", { name: "First row", exact: true }).check();
  await expect.poll(async () => Object.keys((await savedTable(page)) ?? {})).not.toContain("headings");
  await expect(dialog.getByRole("textbox", { name: "Column heading 1" })).toBeVisible();
});

test("imports a spreadsheet with row headings, suggested when the first column labels figures", async ({ page }) => {
  const dialog = await openTableEditor(page);
  await dialog.getByRole("button", { name: "Import from spreadsheet" }).click();
  const importer = page.getByRole("dialog", { name: "Import from spreadsheet" });
  await importer.getByLabel("Spreadsheet file").setInputFiles({
    name: "regions.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(",Jan,Jan\nNorth,1,2\nSouth,3,4\n"),
  });

  const headings = importer.getByRole("group", { name: "Headings" });
  await expect(headings.getByRole("radio", { name: "First row and first column" })).toBeChecked();
  const preview = importer.getByRole("region", { name: "Table preview" });
  await expect(preview.getByRole("rowheader", { name: "North" })).toBeVisible();
  const results = await (await axeScan(page)).include(".ss-import-dialog").analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`)).toEqual([]);

  // First column only: the top row is ordinary cells, imported exactly as it is.
  await headings.getByRole("radio", { name: "First column", exact: true }).check();
  await expect(preview.getByRole("columnheader")).toHaveCount(0);
  await expect(preview.getByRole("rowheader")).toHaveCount(3);
  await importer.getByRole("button", { name: "Import table" }).click();
  await expect
    .poll(() => savedTable(page))
    .toMatchObject({ headings: "first-column", headers: ["", "Jan", "Jan"], rows: [["North", "1", "2"], ["South", "3", "4"]] });
  await expect(dialog.getByRole("textbox", { name: "Top row heading" })).toBeVisible();
});

test("says clearly, in its own alert, when an import leaves rows out", async ({ page }) => {
  const dialog = await openTableEditor(page);
  await dialog.getByRole("button", { name: "Import from spreadsheet" }).click();
  const importer = page.getByRole("dialog", { name: "Import from spreadsheet" });
  // 8 columns x 80 rows: more than the 600 cells a table can hold, so 75 rows fit.
  const lines = [["Region", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul"].join(",")];
  for (let r = 1; r <= 80; r++) lines.push([`Area ${r}`, 1, 2, 3, 4, 5, 6, 7].join(","));
  await importer.getByLabel("Spreadsheet file").setInputFiles({
    name: "areas.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(lines.join("\n")),
  });

  const alert = importer.getByRole("alert");
  await expect(alert.getByRole("heading", { name: "Not everything will be imported" })).toBeVisible();
  await expect(alert).toContainText("The sheet has 80 data rows, but only the first 75 will be imported; the other 5 will be left out.");
  // Not repeated in the list of other notes.
  await expect(importer.getByRole("listitem").filter({ hasText: "will be left out" })).toHaveCount(1);
  const results = await (await axeScan(page)).include(".ss-import-dialog").analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`)).toEqual([]);
});

test("keeps the editing instructions in a section that opens on request", async ({ page }) => {
  const dialog = await openTableEditor(page);
  const help = dialog.locator("details.table-editor-help");
  await expect(help).not.toHaveAttribute("open");
  await expect(dialog.getByText(/To reorder, drag a column or row/)).toBeHidden();
  await dialog.getByText("How to edit this table").click();
  await expect(dialog.getByText(/To reorder, drag a column or row/)).toBeVisible();
});

