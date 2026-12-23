import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument, PDFDict, PDFName, StandardFonts } from "pdf-lib";
import { auditReportTemplate, type AuditReport } from "../../app/lib/pdf-audit/report";
import { expectAccessiblePdf } from "../support/pdf-assertions";
import { inspectPdf } from "../support/pdf-inspect";

/** A tagged PDF made by this app's engine (the parity baseline). */
const taggedPdf = () => readFile("tests/fixtures/baselines/kitchen-sink.pdf");

async function untaggedPdf() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  page.drawText("Quarterly figures", { x: 40, y: 200, size: 14, font: await doc.embedFont(StandardFonts.Helvetica) });
  return Buffer.from(await doc.save());
}

/** The app's own tagged PDF, with every image's alternative text removed. */
async function pdfWithoutAltText() {
  const doc = await PDFDocument.load(await taggedPdf());
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (object instanceof PDFDict && object.get(PDFName.of("S")) === PDFName.of("Figure")) {
      object.delete(PDFName.of("Alt"));
    }
  }
  return Buffer.from(await doc.save());
}

async function auditFile(page: Page, name: string, buffer: Buffer) {
  await page.getByLabel("PDF file").setInputFiles({ name, mimeType: "application/pdf", buffer });
  const heading = page.getByRole("heading", { name: `Results for ${name}` });
  await expect(heading).toBeFocused();
}

test.describe("PDF audit", () => {
  test("a tagged PDF from this app has no definite problems, and its preview reads the tags", async ({ page }) => {
    await page.goto("/audit-pdf");
    await auditFile(page, "report.pdf", await taggedPdf());

    await expect(page.getByText("No definite problems found")).toBeVisible();
    await expect(page.getByText("No definite problems in the preview.")).toBeVisible();
    const order = page.getByRole("list", { name: "Reading order" });
    // Boxes nest like the tags: the Document tag holds everything.
    await expect(order.locator(":scope > li > .srp-tag")).toHaveText(["Document"]);
    await expect(order.locator(".srp-h1")).toHaveCount(1);
    // Tables are drawn as tables, with their caption and column headers.
    const table = order.getByRole("table", { name: /Quarterly results by region/ });
    await expect(table.getByRole("columnheader", { name: /Region/ })).toBeVisible();
    await expect(order.getByText("Alternate text:").first()).toBeVisible();
  });

  test("missing alternative text is reported in the checks and marked in the preview", async ({ page }) => {
    await page.goto("/audit-pdf");
    await auditFile(page, "no-alt.pdf", await pdfWithoutAltText());

    const imageCheck = page.locator(".check-row").filter({ has: page.getByRole("heading", { name: "Image descriptions" }) });
    await expect(imageCheck).toContainText("Needs attention");
    const problem = page.getByText(/Graphic with no description/).first();
    await expect(problem).toBeVisible();

    // Showing only problem lines hides the rest.
    await page.getByLabel("Show only tags with problems").check();
    const order = page.getByRole("list", { name: "Reading order" });
    for (const line of await order.getByRole("listitem").all()) {
      await expect(line).toContainText("Problem:");
    }
  });

  test("an untagged PDF is reported, and its text is shown page by page", async ({ page }) => {
    await page.goto("/audit-pdf");
    await auditFile(page, "untagged.pdf", await untaggedPdf());

    const tagged = page.locator(".check-row").filter({ has: page.getByRole("heading", { name: "Tagged PDF" }) });
    await expect(tagged).toContainText("Needs attention");
    await expect(page.getByRole("heading", { name: "No tags: the page text, page by page" })).toBeVisible();
    await expect(page.getByRole("list", { name: "Page text" })).toContainText("Quarterly figures");
  });

  test("the audit downloads as a report, as JSON and as a tagged PDF", async ({ page }) => {
    const bytes = await pdfWithoutAltText();
    await page.goto("/audit-pdf");
    await auditFile(page, "No Alt.pdf", bytes);

    const download = async (name: string) => {
      const [file] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name }).click(),
      ]);
      return { filename: file.suggestedFilename(), bytes: await readFile(await file.path()) };
    };

    const boxes = page.getByRole("group", { name: "Manual accessibility review" }).getByRole("checkbox");
    await boxes.first().check();

    // No name: an error, and focus goes to the field.
    await page.getByRole("button", { name: "Download report (JSON)" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "reviewer" })).toBeVisible();
    const name = page.getByLabel("Reviewer name (required)");
    await expect(name).toBeFocused();
    await name.fill("Sample Reviewer");

    const json = await download("Download report (JSON)");
    expect(json.filename).toBe("no-alt-accessibility-audit.json");
    const report = JSON.parse(json.bytes.toString("utf8")) as AuditReport;
    expect(report.file.name).toBe("No Alt.pdf");
    // The fingerprint is the file's own hash, as any other tool gives it.
    expect(report.file.fingerprint).toBe(createHash("sha256").update(bytes).digest("hex"));
    expect(report.summary).toMatchObject({ manualConfirmed: 1, complete: false });
    expect(report.problems.some((item) => item.problem.includes("no description"))).toBe(true);

    const pdf = await download("Download report (PDF)");
    expect(pdf.filename).toBe("no-alt-accessibility-audit.pdf");
    expectAccessiblePdf(await inspectPdf(pdf.bytes), auditReportTemplate(report));

    // Another file starts a new review.
    await auditFile(page, "other.pdf", await taggedPdf());
    await expect(boxes.first()).not.toBeChecked();
    await expect(name).toHaveValue("");
  });

  test("a file that isn't a PDF gets a clear message", async ({ page }) => {
    await page.goto("/audit-pdf");
    await page.getByLabel("PDF file").setInputFiles({
      name: "notes.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("just some text"),
    });
    await expect(page.getByRole("alert").filter({ hasText: "PDF" })).toHaveText(
      "This file couldn’t be read as a PDF. Choose a PDF file and try again.",
    );
  });

  test("a file chosen before the page's scripts have loaded is still audited", async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/_next\/static\/.*\.js/, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/audit-pdf", { waitUntil: "commit" });
    await page.getByLabel("PDF file").setInputFiles({
      name: "early.pdf",
      mimeType: "application/pdf",
      buffer: await taggedPdf(),
    });
    release();
    await expect(page.getByRole("heading", { name: "Results for early.pdf" })).toBeFocused();
  });

  test("a file the browser can't open gets its own message, and can be chosen again", async ({ page }) => {
    // The first read fails, as when the file has been moved.
    await page.addInitScript(() => {
      const read = Blob.prototype.arrayBuffer;
      Blob.prototype.arrayBuffer = function () {
        Blob.prototype.arrayBuffer = read;
        return Promise.reject(new DOMException("Not found", "NotFoundError"));
      };
    });
    await page.goto("/audit-pdf");
    const input = page.getByLabel("PDF file");
    await input.setInputFiles({ name: "report.pdf", mimeType: "application/pdf", buffer: await taggedPdf() });
    await expect(page.getByRole("alert").filter({ hasText: "file" })).toHaveText(
      "This file couldn’t be opened. Choose it again.",
    );
    await expect(input).toHaveValue("");
    await auditFile(page, "report.pdf", await taggedPdf());
  });
});
