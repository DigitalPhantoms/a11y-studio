/**
 * Security controls (see docs/compliance/soc2.md): every page is
 * served with the security headers, and the Content Security Policy does not
 * block the app's own workflows (PDF engine worker, HarfBuzz WebAssembly,
 * pdf.js rendering of blob URLs).
 */
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { kitchenSinkDocument, kitchenSinkValues } from "../fixtures/documents";
import { seedBuilderDraft, seedDocument } from "./support/storage";
import { waitForPreview } from "./support/preview";

const PAGES = ["/", "/template-library", "/template-builder", "/create-document", "/checker", "/audit-pdf", "/privacy-policy", "/settings", "/auth/callback", "/admin", "/shared", "/invite"];

/** Collects CSP violations reported by the page and its workers. */
function recordCspViolations(page: Page) {
  const violations: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy/i.test(message.text())) violations.push(message.text());
  });
  return violations;
}

test.describe("security", () => {
  for (const path of PAGES) {
    test(`${path} is served with the security headers`, async ({ request }) => {
      const response = await request.get(path);
      expect(response.ok()).toBe(true);
      const headers = response.headers();
      const csp = headers["content-security-policy"] ?? "";
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("object-src 'none'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("base-uri 'self'");
      // Local mode (no backend configured): the browser may connect only to
      // this origin and local blobs. See app/lib/platform/config.ts.
      expect(csp).toContain("connect-src 'self' blob: data:;");
      expect(headers["strict-transport-security"]).toContain("max-age=");
      expect(headers["x-content-type-options"]).toBe("nosniff");
      expect(headers["x-frame-options"]).toBe("DENY");
      expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
      expect(headers["permissions-policy"]).toContain("camera=()");
      expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
      expect(headers["cross-origin-resource-policy"]).toBe("same-origin");
      expect(headers["x-powered-by"]).toBeUndefined();
    });
  }

  test("the preview renders without Content Security Policy violations", async ({ page }) => {
    const violations = recordCspViolations(page);
    await seedBuilderDraft(page, kitchenSinkDocument);
    await page.goto("/preview");
    await waitForPreview(page);
    expect(violations).toEqual([]);
  });

  test("the tagged PDF downloads without Content Security Policy violations", async ({ page }) => {
    const violations = recordCspViolations(page);
    const { checkerUrl } = await seedDocument(page, kitchenSinkDocument, { values: kitchenSinkValues });
    await page.goto(checkerUrl);
    const checklist = page.getByRole("group", { name: "Manual accessibility review" });
    await expect(checklist.getByRole("checkbox").first()).toBeVisible();
    for (const box of await checklist.getByRole("checkbox").all()) await box.check();
    const button = page.getByRole("button", { name: /Download tagged PDF/ });
    const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
    const bytes = await readFile(await download.path());
    expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(violations).toEqual([]);
  });

  test("an existing PDF is audited without Content Security Policy violations", async ({ page }) => {
    const violations = recordCspViolations(page);
    await page.goto("/audit-pdf");
    await page.getByLabel("PDF file").setInputFiles({
      name: "report.pdf",
      mimeType: "application/pdf",
      buffer: await readFile("tests/fixtures/baselines/kitchen-sink.pdf"),
    });
    await expect(page.getByRole("heading", { name: "Results for report.pdf" })).toBeVisible();
    expect(violations).toEqual([]);
  });
});
