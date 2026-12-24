/**
 * Someone at every level of an organization, through the screens: an admin
 * adds them, they share a template with their unit, and the admin removes
 * them again. Uses the API where people join only by invitation
 * (playwright.sync.config.ts). server/test/org-api.test.ts checks the same
 * rules in full, for every role.
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import { minimalDocument } from "../fixtures/documents";
import { axeScan } from "../e2e/support/axe";
import { seedBuilderDraft } from "../e2e/support/storage";

const APP_API = `http://127.0.0.1:${process.env.E2E_SYNC_API_PORT ?? 8799}`;
const INVITE_API = `http://127.0.0.1:${process.env.E2E_SYNC_INVITE_API_PORT ?? 8800}`;

const LEVELS = [
  { unit: "Test Organization", option: "Test Organization", person: "olive", category: "Org Templates" },
  { unit: "Engineering", option: "Engineering", person: "derek", category: "Department Templates" },
  { unit: "Platform", option: "Platform (in Engineering)", person: "vera", category: "Division Templates" },
  { unit: "Web", option: "Web (in Engineering, Platform)", person: "tomas", category: "Team Templates" },
];
const titleFrom = (person: string) => `Letter from ${person}`;

/** A new device whose app talks to the invitation-only API instead of the one it was built for. */
async function newDevice(browser: Browser) {
  const context = await browser.newContext();
  await context.route(`${APP_API}/**`, (route) => route.continue({ url: route.request().url().replace(APP_API, INVITE_API) }));
  return context.newPage();
}

async function signIn(page: Page, name: string) {
  await page.goto("/settings");
  await page.getByLabel(/Name \(development sign-in/).fill(name);
  await page.getByRole("region", { name: "Account" }).getByRole("button", { name: "Sign in" }).click();
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  await nav.getByRole("button", { name: /^Account/ }).click();
  await expect(nav.getByText(name, { exact: true })).toBeVisible();
  await expect(nav.getByText("Saved to your account")).toBeVisible();
}

async function expectAccessible(page: Page) {
  await page.waitForLoadState("networkidle");
  const results = await (await axeScan(page)).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations.map((violation) => violation.id)).toEqual([]);
}

test("people are added, share and are removed at every level", async ({ browser, request }) => {
  test.setTimeout(240_000);
  // The units themselves are created in org.spec.ts; here they are only the setting.
  const headers = { Authorization: "Bearer dev:admin" };
  let parentId = (await (await request.get(`${INVITE_API}/v1/me`, { headers })).json()).org.rootId as string;
  for (const { unit } of LEVELS.slice(1)) {
    const created = await request.post(`${INVITE_API}/v1/org/units`, { headers, data: { parentId, name: unit } });
    expect(created.status()).toBe(201);
    parentId = (await created.json()).id;
  }

  const admin = await newDevice(browser);
  await signIn(admin, "admin");
  await admin.goto("/admin");
  const units = admin.getByRole("navigation", { name: "Units" });
  const status = admin.getByRole("status").filter({ hasText: /./ }).first();
  const openUnit = async (unit: string, tab: string) => {
    await units.getByRole("link", { name: new RegExp(unit) }).click();
    await expect(admin.getByRole("heading", { level: 2, name: unit })).toBeVisible();
    await admin.getByRole("tab", { name: tab }).click();
  };

  // The admin adds one person at each level; each is in as soon as they sign in.
  const people: Record<string, Page> = {};
  for (const { unit, person } of LEVELS) {
    await openUnit(unit, "Add people");
    await admin.getByLabel("Email address").fill(`${person}@example.com`);
    await admin.getByRole("button", { name: "Add by email" }).click();
    await expect(status).toContainText(`${person}@example.com joins ${unit} the first time they sign in`);
  }
  await Promise.all(
    LEVELS.map(async ({ person }) => {
      const page = (people[person] = await newDevice(browser));
      const template = { ...minimalDocument, id: `letter-${person}`, title: titleFrom(person) };
      await seedBuilderDraft(page, template, [template]);
      await signIn(page, person);
    }),
  );

  // Each shares a template with their own unit.
  for (const { person, unit, option } of LEVELS) {
    const page = people[person];
    await page.goto("/template-library");
    await page.getByRole("button", { name: `Share ${titleFrom(person)}` }).click();
    const dialog = page.getByRole("dialog", { name: `Share “${titleFrom(person)}”` });
    // Members can share only with the unit they are in.
    await expect(dialog.getByLabel("Unit", { exact: true }).getByRole("option")).toHaveText(["Choose who it’s for", option]);
    await dialog.getByLabel("Unit", { exact: true }).selectOption({ label: option });
    await dialog.getByRole("button", { name: "Share with unit" }).click();
    await expect(dialog.getByRole("status")).toContainText(`Shared with ${unit}`);
  }

  /** Everyone still here sees what was shared with their unit and the units above it, by those still here. */
  async function expectShared(from: number) {
    for (const [index, { person }] of LEVELS.entries()) {
      if (index < from) continue;
      const page = people[person];
      await page.goto("/shared");
      const templates = page.getByRole("region", { name: "Templates", exact: true });
      const above = LEVELS.slice(from, index);
      if (above.length === 0) await expect(templates.getByText("No templates shared with you yet.")).toBeVisible();
      await expect(templates.getByRole("heading", { level: 3 })).toHaveText(above.map((level) => level.category));
      for (const level of above) {
        await expect(templates.getByRole("region", { name: level.category }).getByRole("listitem")).toContainText([titleFrom(level.person)]);
      }
    }
  }
  await expectShared(0);

  // The admin removes them one by one, from the top. Each loses access, and their template stops reaching the others.
  for (const [index, { person, unit }] of LEVELS.entries()) {
    await openUnit(unit, "Members");
    const members = admin.getByRole("table", { name: `Members of ${unit}` });
    await expect(members.getByRole("rowheader")).toHaveText([new RegExp(person)]);
    await members.getByRole("button", { name: `Remove ${person}` }).click();
    await expect(status).toContainText(`${person} was removed from this unit.`);
    await expect(members).toBeHidden();
    await expect(admin.getByText("No members yet.")).toBeVisible();

    const page = people[person];
    await page.goto("/shared");
    await expect(page.getByText(/not yet a member of Test Organization/)).toBeVisible();
    await expect(page.getByText(/Letter from/)).toHaveCount(0);
    // Their own work is still in their browser.
    await page.goto("/template-library");
    await expect(page.getByText(titleFrom(person)).first()).toBeVisible();
    await expectShared(index + 1);
  }
  await expectAccessible(admin);
  await people.olive.goto("/shared");
  await expectAccessible(people.olive);

  // Added back, a person gets their place, and their sharing, back.
  await openUnit("Engineering", "Add people");
  await admin.getByLabel("Email address").fill("derek@example.com");
  await admin.getByRole("button", { name: "Add by email" }).click();
  await expect(status).toContainText("derek was added to Engineering");
  await openUnit("Web", "Add people");
  await admin.getByLabel("Email address").fill("tomas@example.com");
  await admin.getByRole("button", { name: "Add by email" }).click();
  await expect(status).toContainText("tomas was added to Web");
  await people.tomas.goto("/shared");
  await expect(people.tomas.getByRole("region", { name: "Department Templates" })).toContainText(titleFrom("derek"));
});
