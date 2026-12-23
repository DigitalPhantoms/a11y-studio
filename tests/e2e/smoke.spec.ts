import { expect, test } from "@playwright/test";

test("home page loads with its main heading", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: /accessible PDFs/i }),
  ).toBeVisible();
});

for (const [path, title] of [
  ["/doc-templates", "Document Templates"],
  ["/table-templates", "Table Templates"],
  ["/form-templates", "Form Templates"],
]) {
  test(`${title} lists its templates with no search, and one can be used`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    const cards = page.getByRole("article");
    expect(await cards.count()).toBeGreaterThanOrEqual(5);
    await expect(page.getByRole("search")).toHaveCount(0);
    await expect(page.getByRole("searchbox")).toHaveCount(0);

    await cards.last().getByRole("button", { name: /Use template/ }).click();
    await expect(page).toHaveURL(/\/template-library\/premade-/);
    await expect(page.getByRole("tab", { name: "Fill in" })).toBeVisible();
  });
}
