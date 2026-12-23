/**
 * Document content never leaves the browser: previews and downloads are made
 * by the in-browser PDF engine, and the only requests are for the app's own
 * static assets (scripts, fonts, the HarfBuzz module).
 */
import { readFile } from "node:fs/promises";
import { expect, test, type Page, type Request } from "@playwright/test";
import { kitchenSinkDocument, kitchenSinkValues } from "../fixtures/documents";
import { seedBuilderDraft, seedDocument } from "./support/storage";
import { waitForPreview } from "./support/preview";

/** Text that only exists in the fixture document, never in the app itself. */
const DOCUMENT_MARKERS = ["Ada Lovelace", "Quarterly results by region", "Primer elemento"];

function recordRequests(page: Page) {
  const requests: Request[] = [];
  page.on("request", (request) => requests.push(request));
  // Requests made from workers (the PDF engine's asset fetches) as well.
  page.context().on("request", (request) => {
    if (!requests.includes(request)) requests.push(request);
  });
  return requests;
}

function expectNoDocumentUpload(requests: Request[], baseURL: string) {
  const pdfApi = requests.filter((request) => new URL(request.url()).pathname.startsWith("/api/pdf"));
  expect(pdfApi.map((request) => request.url()), "requests to /api/pdf").toEqual([]);

  for (const request of requests) {
    const url = request.url();
    if (url.startsWith("blob:") || url.startsWith("data:")) continue;
    expect(new URL(url).origin, `third-party request ${url}`).toBe(new URL(baseURL).origin);
    const body = request.postData() ?? "";
    const query = decodeURIComponent(new URL(url).search);
    for (const marker of DOCUMENT_MARKERS) {
      expect(body.includes(marker) || query.includes(marker), `document text sent in ${request.method()} ${url}`).toBe(false);
    }
  }
}

test.describe("privacy", () => {
  test("the preview is generated without sending the document anywhere", async ({ page, baseURL }) => {
    const requests = recordRequests(page);
    await seedBuilderDraft(page, kitchenSinkDocument);
    await page.goto("/preview");
    await waitForPreview(page);
    expectNoDocumentUpload(requests, baseURL!);
  });

  test("the tagged PDF download is generated without sending the document anywhere", async ({ page, baseURL }) => {
    const requests = recordRequests(page);
    const { checkerUrl } = await seedDocument(page, kitchenSinkDocument, { values: kitchenSinkValues });
    await page.goto(checkerUrl);
    const checklist = page.getByRole("group", { name: "Manual accessibility review" });
    await expect(checklist.getByRole("checkbox").first()).toBeVisible();
    for (const box of await checklist.getByRole("checkbox").all()) await box.check();
    const button = page.getByRole("button", { name: /Download tagged PDF/ });
    const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
    const bytes = await readFile(await download.path());
    expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expectNoDocumentUpload(requests, baseURL!);
  });

  test("an audited PDF is read without sending it anywhere", async ({ page, baseURL }) => {
    const requests = recordRequests(page);
    await page.goto("/audit-pdf");
    await page.getByLabel("PDF file").setInputFiles({
      name: "report.pdf",
      mimeType: "application/pdf",
      buffer: await readFile("tests/fixtures/baselines/kitchen-sink.pdf"),
    });
    // The preview shows the file's text, so it was read; none of it was sent.
    await expect(page.getByRole("list", { name: "Reading order" })).toContainText("Ada Lovelace");

    // The report quotes the file, and is made here too.
    await page.getByLabel("Reviewer name (required)").fill("Sample Reviewer");
    await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download report (PDF)" }).click(),
    ]);
    expectNoDocumentUpload(requests, baseURL!);
  });
});
