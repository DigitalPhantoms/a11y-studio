/**
 * The automated checks for an existing PDF, in the checker's format.
 *
 * "issue" is used only where the file's own data shows the problem, such as
 * an image tag with no alternative text. Anything that needs judgment is
 * "review", or left to the manual review list.
 */
import {
  REF,
  pdfua,
  technique,
  wcag,
  type CheckAbout,
  type CheckResult,
  type CheckStatus,
  type ManualReview,
} from "../accessibility-checks";
import { isValidLanguageTag } from "../languages";
import type { AuditElement, AuditedPdf } from "./read";

const AUDIT_REF = {
  realContentTagged: pdfua("01", "Real content tagged"),
  roleMapping: pdfua("02", "Role mapping"),
  dictionary: pdfua("07", "Dictionary"),
  lists: pdfua("16", "Lists"),
  fonts: pdfua("31", "Fonts"),
  linkPurpose: wcag("2.4.4", "Link Purpose (In Context)", "link-purpose-in-context"),
  pdfLinks: technique(11, "Providing links and link text using the Link annotation and the /Link structure element"),
  pdfLists: technique(21, "Using List tags for lists"),
};

const ABOUT = {
  tagged: {
    checks: "The PDF has a structure tree (tags) and says it is tagged.",
    limits:
      "Whether the tags are right. A PDF can be tagged and still have every paragraph tagged as a heading; the screen reader preview shows what the tags say.",
    references: [REF.infoAndRelationships, AUDIT_REF.realContentTagged, REF.uaTags],
  },
  "untagged-content": {
    checks: "All text on the pages is either inside a tag or marked as an artifact, such as a running header.",
    limits:
      "Images and drawings outside the tags aren’t counted, and whether artifacts really are decoration is a judgment call.",
    references: [REF.infoAndRelationships, REF.meaningfulSequence, REF.pdfArtifacts, AUDIT_REF.realContentTagged],
  },
  "text-present": {
    checks: "The pages have text a screen reader can read.",
    limits:
      "A page with no text is often a scan. Text recognition (OCR) gives screen readers something to read, but its accuracy needs checking.",
    references: [REF.nonTextContent],
  },
  "document-title": {
    checks: "The PDF has a title, and tells PDF readers to show the title instead of the file name.",
    limits: "Whether the title describes the document.",
    references: [REF.pageTitled, REF.pdfTitle, REF.uaMetadata, AUDIT_REF.dictionary],
  },
  "document-language": {
    checks: "The PDF declares a well-formed document language, such as en or en-GB.",
    limits: "Whether the language is the one the document is written in.",
    references: [REF.languageOfPage, REF.pdfLang, REF.uaLanguage],
  },
  "language-of-parts": {
    checks: "Every tag marked as a different language has a well-formed language tag.",
    limits: "Passages in another language that aren’t marked at all.",
    references: [REF.languageOfParts, REF.pdfLangParts, REF.uaLanguage],
  },
  "role-mapping": {
    checks: "Every tag is a standard PDF tag, or is mapped to one in the file’s role map.",
    limits: "Whether the standard tag it maps to is the right one.",
    references: [REF.infoAndRelationships, AUDIT_REF.roleMapping],
  },
  headings: {
    checks: "Numbered headings start at H1, never skip a level, and have text.",
    limits: "Whether each heading describes its section, or whether text that looks like a heading is tagged as one.",
    references: [REF.infoAndRelationships, REF.headingsAndLabels, REF.pdfHeadings, REF.uaHeadings],
  },
  "image-alternatives": {
    checks: "Every Figure tag has alternative text (or replacement text).",
    limits:
      "Whether the text says what the image is for. Decorative images should be artifacts rather than Figures without alt text.",
    references: [REF.nonTextContent, REF.pdfAlt, REF.uaGraphics],
  },
  tables: {
    checks: "Every table has at least one header cell (TH).",
    limits: "Whether the right cells are headers, and whether complex tables say which headers each cell belongs to.",
    references: [REF.infoAndRelationships, REF.pdfTables, REF.uaTables],
  },
  lists: {
    checks: "List items (LI) are inside lists (L), and every list has items.",
    limits: "Whether text that looks like a list is tagged as one.",
    references: [REF.infoAndRelationships, AUDIT_REF.pdfLists, AUDIT_REF.lists],
  },
  links: {
    checks: "Every link is in the tags and has text a screen reader can announce.",
    limits: "Whether the text says where the link goes.",
    references: [AUDIT_REF.linkPurpose, AUDIT_REF.pdfLinks, REF.uaAnnotations],
  },
  "form-fields": {
    checks: "Every form field is in the tags and has a name (tooltip) for screen readers.",
    limits: "Whether the names say what to enter, and the tab order.",
    references: [REF.nameRoleValue, REF.labelsOrInstructions, REF.pdfFormLabels, REF.pdfFormFields, REF.uaAnnotations],
  },
  fonts: {
    checks: "Fonts that need a Unicode map to be read as text have one.",
    limits: "Whether every character maps to the right one; a wrong map reads the wrong words.",
    references: [AUDIT_REF.fonts],
  },
} satisfies Record<string, CheckAbout>;

type AuditCheckId = keyof typeof ABOUT;

/** Every element below these, depth first, in reading order. */
export function walkElements(elements: AuditElement[] | undefined): AuditElement[] {
  const result: AuditElement[] = [];
  const visit = (element: AuditElement) => {
    result.push(element);
    for (const item of element.content) if (item.kind === "element") visit(item.element);
  };
  for (const element of elements ?? []) visit(element);
  return result;
}

const HEADING_ROLE = /^H([1-6])$/;

/** The heading levels in order, with what is wrong with each. */
export function headingProblems(elements: AuditElement[]): Map<AuditElement, string> {
  const problems = new Map<AuditElement, string>();
  let previous = 0;
  for (const element of elements) {
    const match = HEADING_ROLE.exec(element.standardRole);
    if (!match && element.standardRole !== "H") continue;
    if (!element.text && !element.actualText) {
      problems.set(element, "Empty heading: a screen reader announces a heading with no words.");
    }
    if (!match) continue;
    const level = Number(match[1]);
    if (previous === 0 && level !== 1) {
      problems.set(element, `The first heading is level ${level}; numbered headings should start at level 1.`);
    } else if (previous > 0 && level > previous + 1) {
      problems.set(element, `Skips from heading level ${previous} to level ${level}.`);
    }
    previous = level;
  }
  return problems;
}

export const hasAltText = (element: AuditElement) =>
  Boolean(element.alt?.trim() || element.actualText?.trim());

/** Whether a table element has any header cell (TH) below it. */
export function tableHasHeaders(table: AuditElement) {
  return walkElements([table]).some((element) => element.standardRole === "TH");
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const pageList = (pages: number[]) => {
  const unique = [...new Set(pages)].sort((a, b) => a - b);
  const shown = unique.slice(0, 10).join(", ");
  return unique.length > 10 ? `${shown} and ${unique.length - 10} more` : shown;
};
/** " (page 3)" or " (pages 2, 5)", or nothing when the pages aren't known. */
const pagesNote = (pages: number[]) => {
  const unique = new Set(pages);
  return unique.size === 0 ? "" : ` (${unique.size === 1 ? "page" : "pages"} ${pageList(pages)})`;
};

export function getPdfAuditChecks(pdf: AuditedPdf): CheckResult[] {
  const tagged = pdf.structure !== undefined && pdf.structure.length > 0;
  const elements = walkElements(pdf.structure);
  const byRole = (role: string) => elements.filter((element) => element.standardRole === role);
  const hasText = pdf.pageText.some((text) => text.length > 0);

  const check = (id: AuditCheckId, title: string, status: CheckStatus, detail: string): CheckResult => ({
    id,
    title,
    status,
    detail,
    about: ABOUT[id],
  });
  const needsTags = (id: AuditCheckId, title: string) =>
    check(id, title, "not-applicable", "The PDF has no tags, so there is nothing to check here yet.");

  const results: CheckResult[] = [];

  results.push(
    check(
      "text-present",
      "Readable text",
      hasText ? "pass" : "issue",
      hasText
        ? "The pages have text."
        : "No page has any text. The PDF may be a scan: screen readers have nothing to read. Run text recognition (OCR) in the program that made it.",
    ),
  );

  results.push(
    check(
      "tagged",
      "Tagged PDF",
      tagged && pdf.marked ? "pass" : "issue",
      !tagged
        ? "The PDF has no tags. Screen readers have to guess the reading order, and can’t announce headings, lists, tables or image descriptions."
        : pdf.marked
          ? `The PDF is tagged${pdf.truncated ? " (its tags are too large to read in full, so only part was checked)" : ""}.`
          : "The PDF has tags but doesn’t say it is tagged (MarkInfo), so some readers ignore them.",
    ),
  );

  if (!tagged) {
    results.push(needsTags("untagged-content", "All text is tagged"));
  } else {
    const pages = pdf.untagged.map((entry) => entry.page);
    results.push(
      check(
        "untagged-content",
        "All text is tagged",
        pages.length === 0 ? "pass" : "issue",
        pages.length === 0
          ? `All text is tagged or marked as an artifact${pdf.artifactRuns ? `; ${plural(pdf.artifactRuns, "piece is", "pieces are")} marked as artifacts, which screen readers skip` : ""}.`
          : `Text on ${pages.length === 1 ? "page" : "pages"} ${pageList(pages)} is outside the tags. Screen readers may skip it or read it out of order. It’s listed at the end of the preview.`,
      ),
    );
  }

  const titleOk = Boolean(pdf.title);
  results.push(
    check(
      "document-title",
      "Document title",
      titleOk && pdf.displayDocTitle ? "pass" : "issue",
      !titleOk
        ? "The PDF has no title. PDF readers show the file name instead."
        : pdf.displayDocTitle
          ? `The title is “${pdf.title}”, and readers are told to show it.`
          : `The title is “${pdf.title}”, but readers aren’t told to show it (DisplayDocTitle), so many show the file name.`,
    ),
  );

  const language = pdf.language?.trim() ?? "";
  results.push(
    check(
      "document-language",
      "Document language",
      language && isValidLanguageTag(language) ? "pass" : "issue",
      !language
        ? "The PDF doesn’t declare a language. Screen readers fall back to the reader’s own setting and may mispronounce every word."
        : isValidLanguageTag(language)
          ? `The language is ${language}.`
          : `“${language}” isn’t a well-formed language tag.`,
    ),
  );

  if (!tagged) {
    results.push(needsTags("language-of-parts", "Languages of parts"));
    results.push(needsTags("role-mapping", "Standard tags"));
    results.push(needsTags("headings", "Headings"));
    results.push(needsTags("image-alternatives", "Image descriptions"));
    results.push(needsTags("tables", "Table headers"));
    results.push(needsTags("lists", "Lists"));
  } else {
    const marked = elements.filter((element) => element.lang !== undefined);
    const invalid = marked.filter((element) => !isValidLanguageTag(element.lang ?? ""));
    results.push(
      check(
        "language-of-parts",
        "Languages of parts",
        invalid.length > 0 ? "issue" : "review",
        invalid.length > 0
          ? `${plural(invalid.length, "tag has", "tags have")} a language that isn’t well formed: ${[...new Set(invalid.map((element) => `“${element.lang}”`))].join(", ")}.`
          : marked.length > 0
            ? `${plural(marked.length, "tag is", "tags are")} marked as another language. Confirm no other passages need marking.`
            : "No passages are marked as another language. Confirm the document has none.",
      ),
    );

    results.push(
      check(
        "role-mapping",
        "Standard tags",
        pdf.unmappedRoles.length === 0 ? "pass" : "issue",
        pdf.unmappedRoles.length === 0
          ? "Every tag is standard or mapped to a standard tag."
          : `These tags aren’t standard and aren’t mapped to a standard tag, so screen readers can’t tell what they are: ${pdf.unmappedRoles.join(", ")}.`,
      ),
    );

    const headings = elements.filter(
      (element) => HEADING_ROLE.test(element.standardRole) || element.standardRole === "H",
    );
    const headingIssues = headingProblems(elements);
    results.push(
      check(
        "headings",
        "Headings",
        headings.length === 0 ? "review" : headingIssues.size > 0 ? "issue" : "pass",
        headings.length === 0
          ? pdf.pageCount > 1
            ? "There are no heading tags. Screen reader users navigate long documents by heading; confirm the document has no sections."
            : "There are no heading tags. Confirm the page has no section titles."
          : headingIssues.size > 0
            ? [...new Set(headingIssues.values())].slice(0, 3).join(" ")
            : `${plural(headings.length, "heading is", "headings are")} in order.`,
      ),
    );

    const figures = byRole("Figure");
    const missingAlt = figures.filter((figure) => !hasAltText(figure));
    results.push(
      check(
        "image-alternatives",
        "Image descriptions",
        figures.length === 0 ? "not-applicable" : missingAlt.length > 0 ? "issue" : "pass",
        figures.length === 0
          ? "There are no Figure tags."
          : missingAlt.length > 0
            ? `${missingAlt.length} of ${figures.length} ${figures.length === 1 ? "figure" : "figures"} ${missingAlt.length === 1 ? "has" : "have"} no alternative text, so screen readers skip ${missingAlt.length === 1 ? "it" : "them"} or say only “graphic”${pagesNote(missingAlt.flatMap((figure) => figure.pages))}.`
            : `All ${plural(figures.length, "figure has", "figures have")} alternative text.`,
      ),
    );

    const tables = byRole("Table");
    const headerless = tables.filter((table) => !tableHasHeaders(table));
    results.push(
      check(
        "tables",
        "Table headers",
        tables.length === 0 ? "not-applicable" : headerless.length > 0 ? "issue" : "pass",
        tables.length === 0
          ? "There are no Table tags."
          : headerless.length > 0
            ? `${headerless.length} of ${tables.length} ${tables.length === 1 ? "table has" : "tables have"} no header cells, so a screen reader can’t say which column or row a value belongs to.`
            : `Every table has header cells.`,
      ),
    );

    const lists = byRole("L");
    const emptyLists = lists.filter(
      (list) => !list.content.some((item) => item.kind === "element" && item.element.standardRole === "LI"),
    );
    const listItems = new Set(lists.flatMap((list) =>
      list.content.flatMap((item) => (item.kind === "element" ? [item.element] : [])),
    ));
    const strayItems = byRole("LI").filter((item) => !listItems.has(item));
    results.push(
      check(
        "lists",
        "Lists",
        lists.length === 0 && strayItems.length === 0
          ? "not-applicable"
          : emptyLists.length > 0 || strayItems.length > 0
            ? "issue"
            : "pass",
        lists.length === 0 && strayItems.length === 0
          ? "There are no list tags."
          : strayItems.length > 0
            ? `${plural(strayItems.length, "list item is", "list items are")} outside a list, so screen readers won’t say how many items there are.`
            : emptyLists.length > 0
              ? `${plural(emptyLists.length, "list has", "lists have")} no items.`
              : `${plural(lists.length, "list is", "lists are")} tagged with items.`,
      ),
    );
  }

  const linkElements = byRole("Link");
  const linksOutside = pdf.links.filter((link) => !link.inTree);
  const silentLinks = linkElements.filter((link) => {
    const annotations = link.content.filter((item) => item.kind === "annotation");
    return !link.text && !link.alt && !link.actualText && annotations.every((item) => !item.label);
  });
  results.push(
    check(
      "links",
      "Links",
      pdf.links.length === 0 && linkElements.length === 0
        ? "not-applicable"
        : linksOutside.length > 0 || silentLinks.length > 0
          ? "issue"
          : "pass",
      pdf.links.length === 0 && linkElements.length === 0
        ? "There are no links."
        : linksOutside.length > 0
          ? `${linksOutside.length} of ${pdf.links.length} ${pdf.links.length === 1 ? "link isn’t" : "links aren’t"} in the tags, so screen readers can’t reach ${linksOutside.length === 1 ? "it" : "them"} in reading order${pagesNote(linksOutside.map((link) => link.page))}.`
          : silentLinks.length > 0
            ? `${plural(silentLinks.length, "link has", "links have")} no text to announce.`
            : `${plural(pdf.links.length, "link is", "links are")} in the tags with text.`,
    ),
  );

  const fieldsOutside = pdf.fields.filter((field) => !field.inTree);
  const unnamed = pdf.fields.filter((field) => !field.tooltip?.trim());
  results.push(
    check(
      "form-fields",
      "Form fields",
      pdf.fields.length === 0
        ? "not-applicable"
        : fieldsOutside.length > 0 || unnamed.length > 0
          ? "issue"
          : "pass",
      pdf.fields.length === 0
        ? "There are no form fields."
        : [
            fieldsOutside.length > 0
              ? `${fieldsOutside.length} of ${pdf.fields.length} fields aren’t in the tags.`
              : "",
            unnamed.length > 0
              ? `${unnamed.length} of ${pdf.fields.length} fields have no tooltip, so screen readers announce only the field type.`
              : "",
          ]
            .filter(Boolean)
            .join(" ") || `${plural(pdf.fields.length, "field is", "fields are")} tagged and named.`,
    ),
  );

  const unreadable = pdf.fonts.filter(
    (font) => (font.subtype === "Type0" || font.subtype === "Type3") && !font.toUnicode,
  );
  results.push(
    check(
      "fonts",
      "Text can be read as characters",
      pdf.fonts.length === 0 ? "not-applicable" : unreadable.length > 0 ? "issue" : "pass",
      pdf.fonts.length === 0
        ? "The PDF uses no fonts."
        : unreadable.length > 0
          ? `${plural(unreadable.length, "font has", "fonts have")} no Unicode map, so screen readers may read gibberish: ${[...new Set(unreadable.map((font) => font.name))].slice(0, 5).join(", ")}.`
          : "Every font that needs a Unicode map has one.",
    ),
  );

  return results;
}

export function getPdfAuditManualReviews(pdf: AuditedPdf): ManualReview[] {
  const reviews: ManualReview[] = [
    {
      label: "Review the reading order in the screen reader preview",
      why: "The preview follows the tags. Only a person can tell whether that order matches the page, especially around columns, sidebars and tables.",
      references: [REF.meaningfulSequence, REF.pdfReadingOrder, REF.uaTags],
    },
    {
      label: "Confirm alternative text is meaningful in context",
      why: "Software can tell that alternative text exists, not whether it says what the image is for.",
      references: [REF.nonTextContent, REF.pdfAlt],
    },
    {
      label: "Check color contrast",
      why: "Colors aren’t measured in an existing PDF. Check text and meaningful graphics against WCAG contrast ratios.",
      references: [REF.contrastMinimum, REF.nonTextContrast],
    },
    {
      label: "Test with a screen reader",
      why: "The preview shows what the tags say. Screen readers and PDF readers differ in what they announce, so test with the ones your audience uses.",
      references: [REF.nameRoleValue],
    },
  ];
  if (pdf.fields.length > 0) {
    reviews.push({
      label: "Test the form fields: tab order, labels, and required fields",
      why: "How fields are reached and announced depends on the PDF reader.",
      references: [REF.keyboard, REF.focusOrder, REF.pdfFormFields],
    });
  }
  return reviews;
}
