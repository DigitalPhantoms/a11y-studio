import type { Template } from "../../types/template";
import { isTemplate, normalizeTemplate } from "../template-validation";
import { documentTemplates } from "./document-templates";
import { formTemplates } from "./form-templates";
import { tableTemplates } from "./table-templates";
import type {
  PremadeCategory,
  PremadeTemplate,
  PremadeTemplateSource,
} from "./types";

export type { PremadeCategory, PremadeTemplate } from "./types";

/**
 * Premade templates are bundled with the app. They are never written to the
 * visitor's Template Library, so there is nothing to remove or overwrite, and
 * the same templates are there for everyone. A document made from one is saved
 * to the visitor's Document Library like any other.
 */
export const PREMADE_ID_PREFIX = "premade-";

function build(
  category: PremadeCategory,
  sources: PremadeTemplateSource[],
): PremadeTemplate[] {
  const seen = new Set<string>();
  return sources.flatMap((source) => {
    const id = `${PREMADE_ID_PREFIX}${source.slug}`;
    const template: Template = { ...source.template, id };
    if (seen.has(id) || !isTemplate(template)) {
      console.error(
        `Premade template "${source.slug}" was skipped: it is a duplicate or is not a valid template.`,
      );
      return [];
    }
    seen.add(id);
    return [
      {
        category,
        description: source.description,
        template: normalizeTemplate(template),
      },
    ];
  });
}

const PREMADE_BY_CATEGORY: Record<PremadeCategory, PremadeTemplate[]> = {
  document: build("document", documentTemplates),
  table: build("table", tableTemplates),
  form: build("form", formTemplates),
};

const PREMADE_BY_ID = new Map(
  Object.values(PREMADE_BY_CATEGORY)
    .flat()
    .map((item) => [item.template.id, item] as const),
);

/** The page for each category, matching the "Pre-Made Templates" menu in the nav. */
export const PREMADE_PAGES: Record<
  PremadeCategory,
  { href: string; title: string }
> = {
  document: { href: "/doc-templates", title: "Document Templates" },
  table: { href: "/table-templates", title: "Table Templates" },
  form: { href: "/form-templates", title: "Form Templates" },
};

export function getPremadeTemplates(category: PremadeCategory): PremadeTemplate[] {
  return PREMADE_BY_CATEGORY[category];
}

export function getPremadeEntry(id: string): PremadeTemplate | undefined {
  return PREMADE_BY_ID.get(id);
}

export function isPremadeTemplateId(id: string | undefined): boolean {
  return id !== undefined && PREMADE_BY_ID.has(id);
}
