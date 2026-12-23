/**
 * ATAG 2.0 B.2.4.1 and B.2.5.1: the templates that come with the app are
 * accessible. Every one, filled in, passes the automated checks, and none
 * models vague link text or placeholder alternative text.
 */
import { describe, expect, it } from "vitest";
import { getChecks } from "../../app/lib/accessibility-checks";
import { getPremadeTemplates } from "../../app/lib/premade-templates";
import { documentTemplates } from "../../app/lib/premade-templates/document-templates";
import { formTemplates } from "../../app/lib/premade-templates/form-templates";
import { tableTemplates } from "../../app/lib/premade-templates/table-templates";
import { hasFillableCells } from "../../app/lib/table-fields";
import { fillTemplate, getTemplateFields } from "../../app/lib/template-output";

const premade = (["document", "table", "form"] as const).flatMap((category) => getPremadeTemplates(category));

describe("premade templates", () => {
  it("exist", () => {
    expect(premade.length).toBeGreaterThan(0);
  });

  it("are all listed: none is skipped as invalid or a duplicate", () => {
    expect(premade.length).toBe(documentTemplates.length + tableTemplates.length + formTemplates.length);
  });

  for (const { category, template } of premade) {
    it(`“${template.title}” has unique block ids and suits its page`, () => {
      const ids = template.blocks.map((block) => block.id);
      expect(new Set(ids).size).toBe(ids.length);
      const types = template.blocks.map((block) => block.type);
      if (category === "table") {
        expect(types).toContain("table");
        // Table templates hold plain cells. Fillable tables belong to the forms.
        expect(template.blocks.some((block) => hasFillableCells(block.tableData))).toBe(false);
        // A row with no text has no height in the PDF, so it would not show.
        const rows = template.blocks.flatMap((block) => block.tableData?.rows ?? []);
        expect(rows.every((row) => row.some((cell) => cell.trim()))).toBe(true);
      }
      if (category === "form") expect(types).toContain("form-field");
    });

    it(`“${template.title}” passes the automated checks once filled in`, () => {
      const values = Object.fromEntries(getTemplateFields(template).map((field) => [field.key, field.label]));
      const checks = getChecks(fillTemplate(template, values));
      const problems = checks
        .filter(
          (check) =>
            check.status === "issue" ||
            (check.status === "review" && ["link-text", "alternative-text-quality"].includes(check.id)),
        )
        .map((check) => `${check.id}: ${check.detail}`);
      expect(problems).toEqual([]);
    });
  }
});
