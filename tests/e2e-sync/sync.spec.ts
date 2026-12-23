/**
 * A build that syncs to the reference API (playwright.sync.config.ts): work
 * made on one device reaches another device of the same account, images
 * included; signing out removes it from the browser; other accounts can't see
 * it; and the only requests go to the app and the configured API.
 */
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { IMAGES, minimalDocument } from "../fixtures/documents";
import { axeScan } from "../e2e/support/axe";
import { readStoredValue, seedBuilderDraft } from "../e2e/support/storage";

const API_ORIGIN = `http://127.0.0.1:${process.env.E2E_SYNC_API_PORT ?? 8799}`;
const LIBRARY_KEY = "a11y-studio-library-v1";

const synced = { ...minimalDocument, id: "sync-fixture", title: "Synced across devices", logo: { src: IMAGES.logo, altText: "Logo", everyPage: false }, logoEnabled: true };

async function signIn(page: Page, name: string) {
  await page.goto("/settings");
  await page.getByLabel(/Name \(development sign-in/).fill(name);
  await page.getByRole("region", { name: "Account" }).getByRole("button", { name: "Sign in" }).click();
  // The Account menu shows who is signed in and whether their work reached the server.
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  await nav.getByRole("button", { name: /^Account/ }).click();
  await expect(nav.getByText(name, { exact: true })).toBeVisible();
  await expect(nav.getByText("Saved to your account")).toBeVisible();
  await nav.getByRole("button", { name: /^Account/ }).click();
}

function recordOrigins(context: BrowserContext) {
  const origins = new Set<string>();
  context.on("request", (request) => {
    const url = request.url();
    if (!url.startsWith("blob:") && !url.startsWith("data:")) origins.add(new URL(url).origin);
  });
  return origins;
}

test("work saved on one device appears on another, and leaves the browser on sign-out", async ({ browser, baseURL }) => {
  // Device A: work made before signing in is added to the account.
  const deviceA = await browser.newContext();
  const originsA = recordOrigins(deviceA);
  const pageA = await deviceA.newPage();
  await seedBuilderDraft(pageA, synced, [synced]);
  await signIn(pageA, "alice");

  // Device B, same account: the template and its image arrive.
  const deviceB = await browser.newContext();
  const pageB = await deviceB.newPage();
  await signIn(pageB, "alice");
  await pageB.goto("/template-library");
  await expect(pageB.getByText("Synced across devices").first()).toBeVisible();
  await expect.poll(async () => (await readStoredValue(pageB, LIBRARY_KEY)) ?? "").toContain(IMAGES.logo);

  // Another account sees none of it.
  const deviceC = await browser.newContext();
  const pageC = await deviceC.newPage();
  await signIn(pageC, "mallory");
  await pageC.goto("/template-library");
  await expect(pageC.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(pageC.getByText("Synced across devices")).toHaveCount(0);

  // Signing out on B removes the work from B's browser.
  await pageB.goto("/settings");
  await pageB.getByRole("button", { name: "Sign out" }).click();
  await expect(pageB.getByRole("button", { name: "Sign in" }).first()).toBeVisible();
  await expect.poll(() => readStoredValue(pageB, LIBRARY_KEY)).toBeNull();

  // Only the app's own origin and the configured API were contacted.
  expect([...originsA].sort()).toEqual([API_ORIGIN, new URL(baseURL!).origin].sort());

  await Promise.all([deviceA.close(), deviceB.close(), deviceC.close()]);
});

test("wiping data empties the account, keeps the user signed in, and leaves it ready to use", async ({ browser }) => {
  const mine = { ...synced, id: "wipe-fixture", title: "Soon to be wiped" };
  const device = await browser.newContext();
  const page = await device.newPage();
  await seedBuilderDraft(page, mine, [mine]);
  await signIn(page, "wiper");

  // Every step from here is in one tab without a reload, so nothing kept in memory can hide.
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  const openFromMenu = async (name: string) => {
    await nav.getByRole("button", { name: /^My Workspace/ }).click();
    await nav.getByRole("link", { name, exact: true }).click();
  };
  const openSettings = () => page.getByRole("contentinfo").getByRole("link", { name: "Settings" }).click();
  await openFromMenu("Template Builder");
  await page.getByRole("button", { name: "Save template" }).click();
  await expect(page.getByText("Saved to your Template Library.")).toBeVisible();
  await openSettings();

  const wipe = async () => {
    await page.getByRole("button", { name: "Wipe data" }).click();
    await page.getByRole("button", { name: "Wipe everything permanently" }).click();
  };
  // The server can't be reached: nothing is lost, and the user is still signed in.
  await page.route(`${API_ORIGIN}/v1/me/data`, (route) => route.abort());
  await wipe();
  await expect(page.getByRole("button", { name: "Wipe data" })).toBeFocused();
  expect(await readStoredValue(page, LIBRARY_KEY)).toContain("Soon to be wiped");
  await page.unroute(`${API_ORIGIN}/v1/me/data`);

  await wipe();
  await expect(page.getByText("Your data was wiped. You’re still signed in.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Wipe data" })).toBeFocused();
  await expect.poll(() => readStoredValue(page, LIBRARY_KEY)).toBeNull();
  await openFromMenu("Template Library");
  await expect(page.getByRole("heading", { name: "No Saved Templates Yet" })).toBeVisible();

  // New work syncs, and an image used before the wipe is uploaded again.
  const uploaded = page.waitForResponse((response) => response.url().includes("/v1/assets/") && response.request().method() === "PUT");
  await page.locator("#template-import").setInputFiles({
    name: "after.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ ...mine, title: "Made after the wipe" })),
  });
  expect((await uploaded).status()).toBe(204);

  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await signIn(otherPage, "wiper");
  await expect(async () => {
    await otherPage.goto("/template-library");
    await expect(otherPage.getByText("Made after the wipe").first()).toBeVisible({ timeout: 3000 });
  }).toPass();
  await expect(otherPage.getByText("Soon to be wiped")).toHaveCount(0);
  await expect.poll(async () => (await readStoredValue(otherPage, LIBRARY_KEY)) ?? "").toContain(IMAGES.logo);
  await Promise.all([device.close(), other.close()]);
});

test("the API origin is the only addition to the Content Security Policy", async ({ request }) => {
  const response = await request.get("/settings");
  const csp = response.headers()["content-security-policy"] ?? "";
  expect(csp).toContain(`connect-src 'self' blob: data: ${API_ORIGIN};`);
  expect(csp).toContain("frame-src 'none'");
  expect(csp).toContain("default-src 'self'");
});

test("the account header and settings meet WCAG 2.2 AA in axe, signed out and signed in", async ({ page }) => {
  const scan = async () => {
    await page.waitForLoadState("networkidle");
    const results = await (await axeScan(page)).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(" | ")}`)).toEqual([]);
  };
  await page.goto("/settings");
  await expect(page.getByLabel(/Name \(development sign-in/)).toBeVisible();
  await scan();
  await signIn(page, "axe-user");
  await expect(page.getByRole("button", { name: "Wipe data" })).toBeVisible();
  await scan();
  // The two-step wipe moves focus to the button that does it.
  await page.getByRole("button", { name: "Wipe data" }).click();
  await expect(page.getByRole("button", { name: "Wipe everything permanently" })).toBeFocused();
  await scan();

  // The Privacy Policy describes this build: accounts and what is sent.
  await page.goto("/privacy-policy");
  await expect(page.getByRole("heading", { name: "Saved to Your Account" })).toBeVisible();
  await scan();
});
