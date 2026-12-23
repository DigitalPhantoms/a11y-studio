/**
 * Bulk documents: one template filled from each row of a spreadsheet, with
 * the manual review done once for the whole batch.
 */
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { openZip } from "../../app/lib/spreadsheet/zip";
import type { Template } from "../../app/types/template";
import { inspectPdf } from "../support/pdf-inspect";
import { seedBuilderDraft } from "./support/storage";

const letter: Template = {
  id: "fixture-bulk-letter",
  title: "Letter for {{client_name}}",
  language: "en",
  blocks: [
    { id: "bulk-p1", type: "paragraph", textContent: "Dear {{client_name}}, your balance is {{amount_due}}." },
  ],
};

/** Row 3 has no amount, so it is skipped. */
const CSV = ["Client name,Amount due", "Ada Lovelace,£5", "Grace Hopper,", "Alan Turing,£9"].join("\r\n");

async function openBulkPage(page: Page) {
  await seedBuilderDraft(page, letter, [letter]);
  await page.goto("/template-library");
  await page.getByText("Use template").click();
  await page.getByRole("link", { name: "Generate many from a spreadsheet" }).click();
  await expect(page.getByRole("heading", { name: "Generate documents from a spreadsheet" })).toBeVisible();
}

async function upload(page: Page, csv = CSV) {
  await page.getByLabel("Spreadsheet (.csv or .xlsx)").setInputFiles({
    name: "clients.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv, "utf8"),
  });
}

async function completeReview(page: Page) {
  const checklist = page.getByRole("group", { name: "Manual accessibility review for every document" });
  for (const box of await checklist.getByRole("checkbox").all()) await box.check();
}

test.describe("bulk documents", () => {
  test("generates one tagged PDF per ready row after a single review", async ({ page, baseURL }) => {
    await openBulkPage(page);
    const requests: { url: string; body: string }[] = [];
    page.context().on("request", (request) => requests.push({ url: request.url(), body: request.postData() ?? "" }));
    await upload(page);

    // Columns are matched to fields by name.
    await expect(page.getByLabel("Client Name")).toHaveValue("0");
    await expect(page.getByLabel("Amount Due")).toHaveValue("1");

    await expect(page.getByText("2 of 3 rows are ready.")).toBeVisible();
    await expect(page.getByText("Row 3: Missing Amount Due.")).toBeVisible();

    const generate = page.getByRole("button", { name: /Generate 2 PDFs/ });
    await expect(generate).toBeDisabled();
    await completeReview(page);
    await expect(generate).toBeEnabled();

    const [download] = await Promise.all([page.waitForEvent("download"), generate.click()]);
    expect(download.suggestedFilename()).toBe("letter-for-documents.zip");
    await expect(page.getByText("2 documents were made and downloaded.")).toBeVisible();

    const zip = await readFile(await download.path());
    const archive = openZip(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer);
    expect(archive.names()).toEqual(["letter-for-ada-lovelace.pdf", "letter-for-alan-turing.pdf"]);

    const ada = await inspectPdf((await archive.readBytes("letter-for-ada-lovelace.pdf"))!);
    expect(ada.title).toBe("Letter for Ada Lovelace");
    expect(ada.hasStructTree).toBe(true);
    expect(ada.pageText.join(" ")).toContain("your balance is £5");
    const alan = await inspectPdf((await archive.readBytes("letter-for-alan-turing.pdf"))!);
    expect(alan.pageText.join(" ")).toContain("Dear Alan Turing");

    // The spreadsheet and the documents stay in the browser.
    for (const request of requests) {
      if (request.url.startsWith("blob:") || request.url.startsWith("data:")) continue;
      expect(new URL(request.url).origin, request.url).toBe(new URL(baseURL!).origin);
      expect(decodeURIComponent(request.url + request.body)).not.toContain("Lovelace");
    }

    await page.getByRole("link", { name: "Document Library" }).click();
    const saved = page.getByRole("region", { name: "Saved documents" });
    await expect(saved.getByRole("heading", { name: "Letter for Ada Lovelace" })).toBeVisible();
    await expect(saved.getByRole("heading", { name: "Letter for Alan Turing" })).toBeVisible();
  });

  test("a column can be matched by hand, and a new upload restarts the review", async ({ page }) => {
    await openBulkPage(page);
    await upload(page, ["Name,Balance", "Ada Lovelace,£5"].join("\r\n"));
    await expect(page.getByText("0 of 1 row is ready.")).toBeVisible();

    await page.getByLabel("Client Name").selectOption({ label: "Name" });
    await page.getByLabel("Amount Due").selectOption({ label: "Balance" });
    await expect(page.getByText("1 of 1 row is ready.")).toBeVisible();

    await completeReview(page);
    await expect(page.getByRole("button", { name: /Generate 1 PDF/ })).toBeEnabled();

    await upload(page);
    await expect(page.getByRole("button", { name: /Generate 2 PDFs/ })).toBeDisabled();
    await expect(page.getByText("Complete the review in step 4 to continue.")).toBeVisible();
  });

  test("a sample PDF can be downloaded before the review", async ({ page }) => {
    await openBulkPage(page);
    await upload(page);
    await page.getByLabel("Sample row").selectOption({ label: "Row 4: Letter for Alan Turing" });
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download sample PDF" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("letter-for-alan-turing.pdf");
    const summary = await inspectPdf(await readFile(await download.path()));
    expect(summary.title).toBe("Letter for Alan Turing");
  });
});
