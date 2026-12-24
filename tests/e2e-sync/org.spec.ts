/**
 * Organizations in a synced build (playwright.sync.config.ts): an admin
 * builds the unit tree and adds someone by email; another member shares a
 * template with them; they copy it into their own library. The admin console,
 * the share dialog and Shared with me pass axe.
 */
import { expect, test, type Page } from "@playwright/test";
import { minimalDocument } from "../fixtures/documents";
import { axeScan } from "../e2e/support/axe";
import { seedBuilderDraft } from "../e2e/support/storage";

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

async function expectAccessible(page: Page) {
  await page.waitForLoadState("networkidle");
  const results = await (await axeScan(page)).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(" | ")}`)).toEqual([]);
}

test("an admin organizes people, a member shares a template, and the recipient copies it", async ({ browser }) => {
  const handbook = { ...minimalDocument, id: "org-handbook", title: "Team handbook" };

  // bob signs in once, so he can be added by email straight away.
  const bobContext = await browser.newContext();
  const bob = await bobContext.newPage();
  await signIn(bob, "bob");

  // The admin builds Engineering > Platform > Web and adds bob to Web as a publisher.
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await signIn(admin, "admin");
  // Admin is in the Account menu; members' Shared with Me is in My Workspace.
  const adminNav = admin.getByRole("navigation", { name: "Main navigation" });
  await adminNav.getByRole("button", { name: /^My Workspace/ }).click();
  await expect(adminNav.getByRole("link", { name: "Shared with Me" })).toBeVisible();
  await adminNav.getByRole("button", { name: /^Account/ }).click();
  await adminNav.getByRole("link", { name: "Admin", exact: true }).click();
  await expect(admin).toHaveURL(/\/admin$/);
  // The unit tree, the breadcrumb and the heading all say where the admin is.
  const units = admin.getByRole("navigation", { name: "Units" });
  const breadcrumb = admin.getByRole("navigation", { name: "Where you are" });
  const tab = (name: string | RegExp) => admin.getByRole("tablist", { name: /^Manage / }).getByRole("tab", { name });
  await expect(units.getByRole("link", { name: /Test Organization/ })).toHaveAttribute("aria-current", "page");
  await expect(admin.getByRole("heading", { level: 2, name: "Test Organization" })).toBeVisible();

  const status = admin.getByRole("status").filter({ hasText: /./ }).first();
  await tab("Departments").click();
  await admin.getByLabel("New department name").fill("Engineering");
  await admin.getByRole("button", { name: "Add department" }).click();
  await expect(status).toContainText("Added the department Engineering");
  // Manage opens the new unit on the same kind of tab, and moves focus to its name.
  await admin.getByRole("link", { name: "Manage Engineering" }).click();
  await expect(admin.getByRole("heading", { level: 2, name: "Engineering" })).toBeFocused();
  await expect(breadcrumb.getByRole("listitem")).toHaveText(["Test Organization", "Engineering"]);
  await expect(tab("Divisions")).toHaveAttribute("aria-selected", "true");
  await admin.getByLabel("New division name").fill("Platform");
  await admin.getByRole("button", { name: "Add division" }).click();
  await expect(status).toContainText("Added the division Platform");
  await units.getByRole("link", { name: /Platform/ }).click();
  await admin.getByLabel("New team name").fill("Web");
  await admin.getByRole("button", { name: "Add team" }).click();
  await units.getByRole("link", { name: /Web/ }).click();
  await expect(admin.getByRole("heading", { level: 2, name: "Web" })).toBeVisible();
  await expect(units.getByRole("link", { name: /Web/ })).toHaveAttribute("aria-current", "page");
  // A team has no units inside it, so the console falls back to Members.
  await expect(tab("Members")).toHaveAttribute("aria-selected", "true");

  await admin.getByRole("button", { name: "Add people" }).click();
  await expect(tab("Add people")).toHaveAttribute("aria-selected", "true");
  await admin.getByLabel("Email address").fill("bob@example.com");
  await admin.getByRole("region", { name: "Add someone by email" }).getByLabel("Role").selectOption("publisher");
  await admin.getByRole("button", { name: "Add by email" }).click();
  await expect(status).toContainText("bob was added to Web");
  // The address keeps the unit and tab: a reload comes back to the same place.
  await admin.reload();
  await expect(admin.getByRole("heading", { level: 2, name: "Web" })).toBeVisible();
  await expect(tab("Add people")).toHaveAttribute("aria-selected", "true");
  await tab("Members").click();
  await expect(admin.getByRole("table", { name: "Members of Web" }).getByRole("rowheader", { name: /bob/ })).toBeVisible();

  // Search narrows the list by name or email, and stays put when someone's details are opened.
  const memberSearch = admin.getByRole("searchbox", { name: "Search members" });
  const memberTable = admin.getByRole("table", { name: "Members of Web" });
  await memberSearch.fill("nobody-here");
  await expect(admin.getByText("No members match your search.")).toBeVisible();
  await expect(memberTable).toBeHidden();
  await expectAccessible(admin);
  await memberSearch.fill("BOB@example");
  await expect(memberTable.getByRole("rowheader")).toHaveText([/bob/]);
  await expect(admin.getByRole("search", { name: "Search members" }).getByRole("status")).toHaveText("Showing 1 of 1.");
  await admin.getByRole("button", { name: "Details for bob" }).click();
  await expect(admin.getByRole("heading", { level: 3, name: "bob" })).toBeFocused();
  await admin.getByRole("button", { name: "Back to members" }).click();
  await expect(admin.getByRole("button", { name: "Details for bob" })).toBeFocused();
  await expectAccessible(admin);

  // Admins are named after their unit's level.
  const bobRole = admin.getByLabel("Role for bob");
  await expect(bobRole.getByRole("option")).toHaveText(["Member", "Publisher", "Team Admin"]);
  await bobRole.selectOption("admin");
  await expect(status).toContainText("bob is now Team Admin");
  await bob.goto("/admin");
  await expect(bob.getByRole("heading", { level: 2, name: "Web" })).toBeVisible();
  await expect(bob.getByText("You’re a Team Admin here.")).toBeVisible();
  // He manages his team only: the units above are listed, not linked.
  await expect(bob.getByRole("navigation", { name: "Units" }).getByRole("link")).toHaveCount(1);
  await bobRole.selectOption("publisher");
  await expect(status).toContainText("bob is now Publisher");

  // An invitation link for the team. It can't make anyone an admin.
  await tab("Add people").click();
  await expect(
    admin.getByRole("region", { name: "Share an invitation link" }).getByLabel("Role").getByRole("option"),
  ).toHaveText(["Member", "Publisher"]);
  await admin.getByRole("button", { name: "Create link" }).click();
  await expect(admin.getByLabel("New invitation link")).toHaveValue(/\/invite#[A-Za-z0-9_-]{30,}$/);
  await expectAccessible(admin);

  // Back returns to the unit before.
  await admin.goBack();
  await expect(admin.getByRole("heading", { level: 2, name: "Platform" })).toBeVisible();

  // alice shares a template with bob.
  const aliceContext = await browser.newContext();
  const alice = await aliceContext.newPage();
  await seedBuilderDraft(alice, handbook, [handbook]);
  await signIn(alice, "alice");
  await alice.goto("/template-library");
  await alice.getByRole("button", { name: "Share Team handbook" }).click();
  const dialog = alice.getByRole("dialog", { name: "Share “Team handbook”" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Name or email").fill("bob");
  await dialog.getByRole("button", { name: "Find people" }).click();
  await dialog.getByRole("button", { name: "Share with bob" }).click();
  await expect(dialog.getByRole("status")).toContainText("Shared with bob");
  await expect(dialog.getByRole("list").filter({ hasText: "Stop sharing" })).toContainText("bob");
  await expectAccessible(alice);
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toBeHidden();

  // bob finds it under Shared with me and copies it into his library.
  await bob.goto("/shared");
  const item = bob.getByRole("listitem").filter({ hasText: "Team handbook" });
  await expect(item).toContainText("From alice");
  const templates = bob.getByRole("region", { name: "Templates", exact: true });
  const category = (name: string) => templates.getByRole("region", { name });
  await expect(category("Shared Directly with You")).toContainText("Team handbook");

  // The admin shares a template with bob's team; the dialog says where it will show up.
  await admin.goto("/template-library");
  await admin.locator("#template-import").setInputFiles({
    name: "web.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ ...minimalDocument, title: "Web release notes" })),
  });
  await admin.getByRole("button", { name: "Share Web release notes" }).click();
  const adminDialog = admin.getByRole("dialog", { name: "Share “Web release notes”" });
  await expect(adminDialog.getByRole("button", { name: "Share with unit" })).toBeDisabled();
  await adminDialog.getByLabel("Unit", { exact: true }).selectOption({ label: "Web (in Engineering, Platform)" });
  await expect(adminDialog.getByText(/under Team Templates in Shared with Me/)).toBeVisible();
  await expectAccessible(admin);
  await adminDialog.getByRole("button", { name: "Share with unit" }).click();
  await expect(adminDialog.getByRole("status")).toContainText("Shared with Web");

  // alice shares hers with the whole organization too: it moves to Org Templates, listed once.
  await alice.getByRole("button", { name: "Share Team handbook" }).click();
  await dialog.getByLabel("Unit", { exact: true }).selectOption({ label: "Test Organization" });
  await dialog.getByRole("button", { name: "Share with unit" }).click();
  await expect(dialog.getByRole("status")).toContainText("Shared with Test Organization");
  await bob.reload();
  await expect(category("Org Templates")).toContainText("Team handbook");
  await expect(item).toHaveCount(1);
  await expect(category("Team Templates").getByRole("listitem")).toContainText("Web, in Platform, in Engineering");
  await expect(templates.getByRole("heading", { level: 3 })).toHaveText(["Org Templates", "Team Templates"]);
  await expectAccessible(bob);
  await item.getByRole("button", { name: /Copy to my templates/ }).click();
  await expect(bob.getByRole("status").filter({ hasText: "was added" })).toContainText("A copy of “Team handbook”");
  await bob.goto("/template-library");
  await expect(bob.getByText("Team handbook").first()).toBeVisible();

  // The admin's activity log records it, without the template's title.
  await admin.goto("/admin");
  await admin.getByRole("tab", { name: "Activity" }).click();
  const activity = admin.getByRole("region", { name: "Activity" });
  await expect(activity).toContainText("alice shared an item");
  await expect(activity).not.toContainText("Team handbook");

  // Each kind of activity has its own list.
  const show = activity.getByLabel("Show");
  await show.selectOption({ label: "Document views" });
  await expect(activity.getByRole("list", { name: "Document views" })).toContainText(/bob opened a template \(.+\) shared by alice/);
  await expect(activity).not.toContainText("shared an item");
  await show.selectOption({ label: "Document edits" });
  await expect(activity.getByRole("list", { name: "Document edits" })).toContainText(/alice created a template/);
  await show.selectOption({ label: "Sign-ins" });
  await expect(activity.getByRole("list", { name: "Sign-ins" })).toContainText("bob signed in or came back");
  await show.selectOption({ label: "Data wipes" });
  await expect(activity).toContainText("Nothing here yet.");
  await expect(activity).not.toContainText("Team handbook");
  await expectAccessible(admin);

  // The members list says that admins can also come from the server's settings.
  await admin.getByRole("tab", { name: "Members" }).click();
  await expect(admin.getByText(/may not show every Org Admin/)).toBeVisible();

  // From the top, search finds one person among everyone, in the units inside too.
  await admin.getByLabel(/Include members of the units inside it/).check();
  await expect(admin.getByRole("button", { name: /^Details for alice/ }).first()).toBeVisible();
  await admin.getByRole("searchbox", { name: "Search members" }).fill("bob");
  await expect(admin.getByRole("button", { name: /^Details for bob/ }).first()).toBeVisible();
  await expect(admin.getByRole("button", { name: /^Details for alice/ })).toHaveCount(0);
  await expectAccessible(admin);

  // The label sits right beside its checkbox.
  const include = admin.getByLabel(/Include members of the units inside it/);
  const gap = await include.evaluate((box) => {
    const text = document.createRange();
    text.selectNodeContents(box.parentElement!.lastChild!);
    return text.getBoundingClientRect().left - box.getBoundingClientRect().right;
  });
  expect(gap).toBeGreaterThan(0);
  expect(gap).toBeLessThan(16);

  // Search isn't only for org admins: bob, made a Division Admin, finds someone in a team inside his division.
  await admin.getByRole("navigation", { name: "Units" }).getByRole("link", { name: /Platform/ }).click();
  await admin.getByRole("tab", { name: "Add people" }).click();
  await admin.getByLabel("Email address").fill("bob@example.com");
  await admin.getByRole("region", { name: "Add someone by email" }).getByLabel("Role").selectOption("admin");
  await admin.getByRole("button", { name: "Add by email" }).click();
  await expect(admin.getByRole("status").filter({ hasText: "bob was added to Platform" })).toBeVisible();
  await admin.getByRole("navigation", { name: "Units" }).getByRole("link", { name: /Web/ }).click();
  await admin.getByRole("tab", { name: "Add people" }).click();
  await admin.getByLabel("Email address").fill("alice@example.com");
  await admin.getByRole("button", { name: "Add by email" }).click();
  await expect(admin.getByRole("status").filter({ hasText: "alice was added to Web" })).toBeVisible();

  await bob.goto("/admin");
  await bob.getByRole("navigation", { name: "Units" }).getByRole("link", { name: /Platform/ }).click();
  await bob.getByRole("tab", { name: "Members" }).click();
  const platform = bob.getByRole("table", { name: "Members of Platform" });
  await expect(platform.getByRole("rowheader")).toHaveText([/bob/]);
  await bob.getByRole("searchbox", { name: "Search members" }).fill("alice");
  await expect(platform.getByRole("rowheader")).toHaveText([/alice/]);
  await expect(platform.getByRole("row", { name: /alice/ })).toContainText("Web");
  await expectAccessible(bob);

  // A unit with nobody in it directly still has the search.
  await admin.getByRole("navigation", { name: "Units" }).getByRole("link", { name: /Engineering/ }).click();
  await admin.getByRole("tab", { name: "Members" }).click();
  await expect(admin.getByText("No members yet.")).toBeVisible();
  await admin.getByRole("searchbox", { name: "Search members" }).fill("alice");
  await expect(admin.getByRole("table", { name: "Members of Engineering" }).getByRole("rowheader")).toHaveText([/alice/]);

  await Promise.all([adminContext.close(), aliceContext.close(), bobContext.close()]);
});
