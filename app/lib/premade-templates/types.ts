import type { Template } from "../../types/template";

export type PremadeCategory = "document" | "table" | "form";

/** One entry as written in the data files. */
export type PremadeTemplateSource = {
  /** Permanent, URL-safe name. The template's id becomes `premade-<slug>`. */
  slug: string;
  /** One line shown on the template's card. */
  description: string;
  /** A template exported from the Template Builder. Its `id` is replaced. */
  template: Template;
};

/** A premade template ready to use, with its final id and category. */
export type PremadeTemplate = {
  category: PremadeCategory;
  description: string;
  template: Template;
};
