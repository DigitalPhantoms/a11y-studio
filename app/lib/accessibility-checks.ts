/**
 * The automated checks and the manual review shown on the checker page.
 *
 * Each check says what it actually tests, what it can't confirm, and which
 * WCAG success criterion, W3C PDF technique or PDF/UA checkpoint it comes
 * from. Some checks are requirements of this app's PDF engine rather than of
 * any standard; those have no references and say so.
 *
 * Passing a check means the document meets the rule as tested here, which is
 * often only part of the requirement it comes from.
 */
import type { Template } from "../types/template";
import { isValidLanguageTag } from "./languages";
import { isRichText, richTextHtml, richTextPlainText } from "./rich-text";
import { hasFillableCells } from "./table-fields";
import { headingsHaveText } from "./table-headers";

/**
 * - pass: the document meets the rule as tested.
 * - issue: the document fails the rule and can't be exported.
 * - review: nothing failed, but only a person can confirm the result.
 * - not-applicable: the document has nothing this check looks at.
 */
export type CheckStatus = "pass" | "issue" | "review" | "not-applicable";

export type CheckReference = { label: string; href: string };

export type CheckAbout = {
  /** What the automated check tests. */
  checks: string;
  /** What it can't confirm, so a person has to. */
  limits: string;
  /** The standards it comes from. Empty for this app's own requirements. */
  references: CheckReference[];
};

export type CheckResult = {
  id: string;
  title: string;
  detail: string;
  status: CheckStatus;
  about: CheckAbout;
};

export type ManualReview = {
  label: string;
  /** Why a person has to check this. */
  why: string;
  references: CheckReference[];
};

/** Shown in place of references for this app's own requirements. */
export const APP_REQUIREMENT_NOTE =
  "A requirement of this app’s PDF engine, not of an accessibility standard.";

export const wcag = (criterion: string, name: string, slug: string): CheckReference => ({
  label: `WCAG 2.2 success criterion ${criterion} ${name}`,
  href: `https://www.w3.org/WAI/WCAG22/Understanding/${slug}.html`,
});

export const technique = (number: number, name: string): CheckReference => ({
  label: `W3C technique PDF${number}: ${name}`,
  href: `https://www.w3.org/WAI/WCAG22/Techniques/pdf/PDF${number}`,
});

const MATTERHORN_PROTOCOL = "https://pdfa.org/resource/the-matterhorn-protocol/";

export const pdfua = (checkpoint: string, name: string): CheckReference => ({
  label: `PDF/UA-1 (Matterhorn Protocol checkpoint ${checkpoint}: ${name})`,
  href: MATTERHORN_PROTOCOL,
});

export const REF = {
  pageTitled: wcag("2.4.2", "Page Titled", "page-titled"),
  languageOfPage: wcag("3.1.1", "Language of Page", "language-of-page"),
  languageOfParts: wcag("3.1.2", "Language of Parts", "language-of-parts"),
  infoAndRelationships: wcag("1.3.1", "Info and Relationships", "info-and-relationships"),
  headingsAndLabels: wcag("2.4.6", "Headings and Labels", "headings-and-labels"),
  nonTextContent: wcag("1.1.1", "Non-text Content", "non-text-content"),
  nameRoleValue: wcag("4.1.2", "Name, Role, Value", "name-role-value"),
  labelsOrInstructions: wcag("3.3.2", "Labels or Instructions", "labels-or-instructions"),
  contrastMinimum: wcag("1.4.3", "Contrast (Minimum)", "contrast-minimum"),
  nonTextContrast: wcag("1.4.11", "Non-text Contrast", "non-text-contrast"),
  meaningfulSequence: wcag("1.3.2", "Meaningful Sequence", "meaningful-sequence"),
  keyboard: wcag("2.1.1", "Keyboard", "keyboard"),
  focusOrder: wcag("2.4.3", "Focus Order", "focus-order"),
  linkPurpose: wcag("2.4.4", "Link Purpose (In Context)", "link-purpose-in-context"),
  pdfAlt: technique(1, "Applying text alternatives to images with the Alt entry"),
  pdfReadingOrder: technique(3, "Ensuring correct tab and reading order"),
  pdfArtifacts: technique(4, "Hiding decorative images with the Artifact tag"),
  pdfTables: technique(6, "Using table elements for table markup"),
  pdfHeadings: technique(9, "Providing headings by marking content with heading tags"),
  pdfFormLabels: technique(10, "Providing labels for interactive form controls"),
  pdfFormFields: technique(12, "Providing name, role, value information for form fields"),
  pdfLang: technique(16, "Setting the default language using the /Lang entry"),
  pdfTitle: technique(18, "Specifying the document title using the Title entry"),
  pdfLangParts: technique(19, "Specifying the language for a passage or phrase with the Lang entry"),
  uaMetadata: pdfua("06", "Metadata"),
  uaTags: pdfua("09", "Appropriate Tags"),
  uaLanguage: pdfua("11", "Declared Natural Language"),
  uaGraphics: pdfua("13", "Graphics"),
  uaHeadings: pdfua("14", "Headings"),
  uaTables: pdfua("15", "Tables"),
  uaAnnotations: pdfua("28", "Annotations"),
} satisfies Record<string, CheckReference>;

const CHECK_ABOUT = {
  "document-title": {
    checks: "A title is set. It is written into the PDF and shown in the reader’s title bar.",
    limits: "Whether the title describes the document. Only you can judge that.",
    references: [REF.pageTitled, REF.pdfTitle, REF.uaMetadata],
  },
  "document-language": {
    checks: "The document language is a well-formed language tag, such as en or en-GB.",
    limits:
      "Whether the tag matches the language the document is written in. Screen readers use it to choose a voice, so a wrong tag mispronounces every word.",
    references: [REF.languageOfPage, REF.pdfLang, REF.uaLanguage],
  },
  "language-of-parts": {
    checks:
      "Every block you marked as a different language has a valid language tag, and counts the phrases marked with their own language.",
    limits:
      "Passages or phrases in another language that aren’t marked. When nothing is marked, confirm the document has no such passages. Names and words in common use in the document’s language don’t need marking.",
    references: [REF.languageOfParts, REF.pdfLangParts, REF.uaLanguage],
  },
  "heading-order": {
    checks: "Headings start at H1 and never skip a level, such as going from H2 to H4.",
    limits:
      "Whether each heading describes its section, or whether text that only looks like a heading should be one. WCAG doesn’t forbid skipped levels on its own; PDF/UA does.",
    references: [REF.infoAndRelationships, REF.headingsAndLabels, REF.pdfHeadings, REF.uaHeadings],
  },
  "heading-text": {
    checks: "Every heading block has text.",
    limits:
      "Whether each heading describes the section that follows it. An empty heading is announced as a heading with nothing to say.",
    references: [REF.headingsAndLabels, REF.infoAndRelationships, REF.pdfHeadings, REF.uaHeadings],
  },
  "image-alternatives": {
    checks: "Every image has alternative text.",
    limits:
      "Whether the text says what the image is for in this document. This app asks for alternative text on every image, including ones that might count as decorative.",
    references: [REF.nonTextContent, REF.pdfAlt, REF.uaGraphics],
  },
  "alternative-text-quality": {
    checks:
      "Alternative text for images and the logo doesn’t look like a file name, a placeholder such as “image”, or start with “image of” or “picture of”.",
    limits:
      "Whether the text says what the image is for in this document. Text that passes can still be unhelpful, and a flagged text can be right in context.",
    references: [REF.nonTextContent, REF.pdfAlt],
  },
  "image-files": {
    checks: "Every image is uploaded into the document.",
    limits:
      "Nothing about accessibility. The PDF is made in your browser, and images from web addresses are not fetched.",
    references: [],
  },
  "table-structure": {
    checks: "Every table has a caption, and every column heading has text.",
    limits:
      "Whether the caption and headings describe the data, or whether the content should be a table at all. WCAG doesn’t require captions; this app asks for one so every table has a name.",
    references: [REF.infoAndRelationships, REF.pdfTables, REF.uaTables],
  },
  "table-form-fields": {
    checks: "Each fillable cell gets a name, from its own text or from its row and column headings.",
    limits: "Whether those names make sense when a screen reader reads them on their own.",
    references: [REF.nameRoleValue, REF.labelsOrInstructions, REF.pdfFormLabels, REF.pdfFormFields, REF.uaAnnotations],
  },
  callouts: {
    checks: "Every callout has text.",
    limits:
      "Whether the callout’s purpose, such as a warning, is said in its text and not only shown by its color or icon. An empty callout would leave an empty element in the PDF’s structure.",
    references: [],
  },
  "field-labels": {
    checks: "Every form field has a label.",
    limits: "Whether the label says what to enter, and gives the format when one is needed, such as for a date.",
    references: [REF.labelsOrInstructions, REF.nameRoleValue, REF.pdfFormLabels, REF.pdfFormFields, REF.uaAnnotations],
  },
  "unique-field-labels": {
    checks: "No two form fields share a label.",
    limits:
      "Whether labels that differ are still easy to tell apart. Shared labels aren’t a WCAG failure on their own; this app flags them because they can’t be told apart in a screen reader’s list of fields.",
    references: [REF.headingsAndLabels],
  },
  "dropdown-options": {
    checks: "Every dropdown field has at least one option.",
    limits: "Whether the options cover every answer a reader might need. A dropdown with no options can’t be filled in.",
    references: [],
  },
  "link-text": {
    checks:
      "Every link has text, and no link’s text is only a vague phrase such as “click here” or “read more”, or a bare web address.",
    limits:
      "Whether each link’s text, with the sentence around it, says where the link goes. Screen reader users often list a document’s links out of context.",
    references: [REF.linkPurpose, REF.nameRoleValue, REF.uaAnnotations],
  },
  "content-present": {
    checks: "The document has some text.",
    limits: "Whether the text is complete, accurate or easy to understand.",
    references: [],
  },
  "logo-alternative": {
    checks: "The logo has alternative text.",
    limits:
      "Whether the text names the organization. A logo shown on the first page only is read with this text; a logo repeated on every page is marked as an artifact, so screen readers skip it.",
    references: [REF.nonTextContent, REF.pdfAlt, REF.pdfArtifacts, REF.uaGraphics],
  },
  "logo-file": {
    checks: "The logo is uploaded into the document.",
    limits:
      "Nothing about accessibility. The PDF is made in your browser, and images from web addresses are not fetched.",
    references: [],
  },
} satisfies Record<string, CheckAbout>;

type CheckId = keyof typeof CHECK_ABOUT;

const embeddedImagePattern = /^data:image\/(png|jpeg|webp|gif);base64,[a-z\d+/]+=*$/i;
const languageTagPattern = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

/** Link text that says nothing about where a link goes, compared lowercased with punctuation removed. */
const VAGUE_LINK_TEXT = new Set([
  "click",
  "click here",
  "here",
  "link",
  "this link",
  "this",
  "more",
  "read more",
  "learn more",
  "more info",
  "more information",
  "info",
  "details",
  "go",
  "website",
]);

/** Alternative text that is a placeholder rather than a description. */
const PLACEHOLDER_ALT_TEXT = new Set([
  "image",
  "picture",
  "photo",
  "photograph",
  "graphic",
  "img",
  "icon",
  "logo",
  "chart",
  "figure",
  "untitled",
  "alt",
  "alt text",
]);

/** True when alternative text looks like a file name, a placeholder or a redundant "image of". */
export function isWeakAlternativeText(altText: string) {
  const text = altText.trim().toLowerCase();
  if (!text) return false; // Missing text is the image-alternatives check's job.
  if (PLACEHOLDER_ALT_TEXT.has(text.replace(/[.!?:;,]+$/, ""))) return true;
  if (/\.(png|jpe?g|gif|webp|svg|bmp|tiff?|heic)$/.test(text)) return true;
  if (/^(img|image|dsc|dcim|pxl|screenshot|screen shot|photo)[\s_-]*\d/.test(text)) return true;
  return /^(an? )?(image|picture|photo|graphic) of\b/.test(text);
}

/** Every rich-text value a document can hold a link in. */
function richTextValues(template: Template): string[] {
  const values = [template.header ?? "", template.footer ?? ""];
  for (const block of template.blocks) {
    values.push(block.textContent ?? "");
    values.push(...(block.listData?.items ?? []));
    values.push(...(block.columns ?? []).map((column) => column.content));
    if (block.calloutData) values.push(block.calloutData.content);
    if (block.fieldData) values.push(block.fieldData.helperText);
    if (block.tableData) {
      values.push(block.tableData.caption, ...block.tableData.headers, ...block.tableData.rows.flat());
    }
  }
  return values.filter(Boolean);
}

/** The language of every phrase marked inside rich text. The sanitizer keeps only valid tags. */
export function phraseLanguages(template: Template): string[] {
  const langs: string[] = [];
  for (const value of richTextValues(template)) {
    if (!isRichText(value)) continue;
    for (const match of richTextHtml(value).matchAll(/<span lang="([^"]+)">/g)) langs.push(match[1]);
  }
  return langs;
}

/** The visible text of every link in the document. */
export function linkTexts(template: Template): string[] {
  const texts: string[] = [];
  for (const value of richTextValues(template)) {
    if (!isRichText(value)) continue;
    for (const match of richTextHtml(value).matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
      texts.push(richTextPlainText(match[1]));
    }
  }
  return texts;
}

export function isVagueLinkText(text: string) {
  const normalized = text.trim().toLowerCase();
  if (/^(https?:\/\/|www\.|mailto:)\S+$/.test(normalized)) return true;
  return VAGUE_LINK_TEXT.has(normalized.replace(/[^\p{L}\p{N}\s]/gu, "").replace(/\s+/g, " ").trim());
}

export function getChecks(template: Template): CheckResult[] {
  const hasContent = (value: string | undefined) => Boolean(richTextPlainText(value ?? ""));
  const blockHeadings = template.blocks
    .filter((block) => block.type === "heading")
    .map((block) => block.headingLevel ?? "h2");
  const headings = ["h1", ...blockHeadings];
  const headingOrderIsValid = headings.every((level, index) => {
    if (index === 0) return level === "h1";
    return Number(level.slice(1)) <= Number(headings[index - 1].slice(1)) + 1;
  });
  const images = template.blocks.filter((block) => block.type === "image");
  const imagesHaveAlt = images.every((block) => Boolean(block.imageData?.altText.trim()));
  const imagesAreEmbedded = images.every((block) => embeddedImagePattern.test(block.imageData?.src ?? ""));
  const tables = template.blocks.filter((block) => block.type === "table");
  const fillableTables = tables.filter((block) => hasFillableCells(block.tableData));
  // Each fillable cell is announced with its row and column headings, so a
  // blank heading would leave the field with a vague name.
  const fillableTablesHaveHeadings = fillableTables.every(
    (block) => block.tableData && headingsHaveText(block.tableData),
  );
  const tablesAreDescribed = tables.every((block) => {
    const table = block.tableData;
    return Boolean(table && hasContent(table.caption) && headingsHaveText(table));
  });
  const callouts = template.blocks.filter((block) => block.type === "callout");
  const calloutsHaveText = callouts.every((block) => hasContent(block.calloutData?.content));
  const formFields = template.blocks.filter((block) => block.type === "form-field");
  const fieldsAreLabeled = formFields.every((block) => Boolean(block.fieldData?.label.trim()));
  const hasDropdowns = formFields.some((block) => block.fieldData?.fieldType === "select");
  const dropdownsHaveOptions = formFields.every(
    (block) =>
      block.fieldData?.fieldType !== "select" ||
      (block.fieldData.options ?? []).some((option) => option.trim()),
  );
  const fieldLabels = formFields.map((block) => (block.fieldData?.label ?? "").trim().toLowerCase());
  const fieldLabelsAreUnique = new Set(fieldLabels).size === fieldLabels.length;
  const logo = template.logo;
  const hasLogo = Boolean(logo?.src);
  const logoHasAlt = Boolean(logo?.altText.trim());
  const logoIsEmbedded = embeddedImagePattern.test(logo?.src ?? "");
  const languageIsValid = languageTagPattern.test(template.language);

  const hasText = template.blocks.some((block) => {
    if (
      block.type === "paragraph" ||
      block.type === "heading" ||
      block.type === "header" ||
      block.type === "footer"
    ) {
      return hasContent(block.textContent);
    }
    if (block.type === "list") return Boolean(block.listData?.items.some(hasContent));
    if (block.type === "columns") {
      return Boolean(block.columns?.some((column) => hasContent(column.content)));
    }
    if (block.type === "table") {
      return Boolean(
        (block.tableData && hasContent(block.tableData.caption)) ||
        block.tableData?.headers.some(hasContent) ||
        block.tableData?.rows.some((row) => row.some(hasContent)) ||
        hasFillableCells(block.tableData),
      );
    }
    if (block.type === "callout") return hasContent(block.calloutData?.content);
    if (block.type === "form-field") return true;
    return false;
  });

  const headingBlocks = template.blocks.filter((block) => block.type === "heading");
  const headingBlocksHaveText = headingBlocks.every((block) => hasContent(block.textContent));
  const altTexts = [
    ...images.map((block) => block.imageData?.altText ?? ""),
    ...(hasLogo ? [logo?.altText ?? ""] : []),
  ].filter((text) => text.trim());
  const weakAltCount = altTexts.filter(isWeakAlternativeText).length;
  const links = linkTexts(template);
  const emptyLinkCount = links.filter((text) => !text.trim()).length;
  const vagueLinkCount = links.filter((text) => text.trim() && isVagueLinkText(text)).length;
  const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

  const languageBlocks = template.blocks.filter((block) => block.lang !== undefined);
  const blockLanguagesAreValid = languageBlocks.every((block) => isValidLanguageTag(block.lang ?? ""));
  const phraseCount = phraseLanguages(template).length;
  const markedParts = [
    languageBlocks.length > 0 && plural(languageBlocks.length, "block", "blocks"),
    phraseCount > 0 && plural(phraseCount, "phrase", "phrases"),
  ].filter(Boolean);

  const check = (
    id: CheckId,
    title: string,
    status: CheckStatus,
    detail: string,
  ): CheckResult => ({ id, title, status, detail, about: CHECK_ABOUT[id] });

  /**
   * A check that only applies when the document has something for it to
   * look at, such as images.
   */
  const whenPresent = (
    id: CheckId,
    title: string,
    present: boolean,
    passes: boolean,
    detail: { none: string; pass: string; issue: string },
  ) =>
    check(
      id,
      title,
      !present ? "not-applicable" : passes ? "pass" : "issue",
      !present ? detail.none : passes ? detail.pass : detail.issue,
    );

  return [
    check(
      "document-title",
      "Document title",
      template.title.trim() ? "pass" : "issue",
      template.title.trim() ? "A title is set." : "Add a title that describes the document.",
    ),
    check(
      "document-language",
      "Document language",
      languageIsValid ? "pass" : "issue",
      languageIsValid
        ? `Language tag “${template.language}” is set.`
        : "Set a valid language tag, such as en or en-GB.",
    ),
    markedParts.length === 0
      ? check(
          "language-of-parts",
          "Language of parts",
          "review",
          "No blocks or phrases are marked as a different language. Confirm the document has no passages or phrases in another language.",
        )
      : check(
          "language-of-parts",
          "Language of parts",
          blockLanguagesAreValid ? "pass" : "issue",
          blockLanguagesAreValid
            ? `${markedParts.join(" and ")} marked with their own language. Confirm nothing else is in another language.`
            : "Choose a valid language for every block marked as a different language, or turn that option off.",
        ),
    check(
      "heading-order",
      "Heading order",
      headingOrderIsValid ? "pass" : "issue",
      headingOrderIsValid
        ? "Heading levels don’t skip a level."
        : "Review the heading sequence; start with H1 and avoid skipped levels.",
    ),
    whenPresent("heading-text", "Heading text", headingBlocks.length > 0, headingBlocksHaveText, {
      none: "The document has no heading blocks. The title is its only heading.",
      pass: "Every heading has text.",
      issue: "Add text to every heading, or remove the empty heading.",
    }),
    whenPresent("image-alternatives", "Image alternatives", images.length > 0, imagesHaveAlt, {
      none: "The document has no images.",
      pass: "All images have alternative text.",
      issue: "Add alternative text to each meaningful image.",
    }),
    check(
      "alternative-text-quality",
      "Alternative text wording",
      altTexts.length === 0 ? "not-applicable" : weakAltCount > 0 ? "review" : "pass",
      altTexts.length === 0
        ? "The document has no alternative text to look at."
        : weakAltCount > 0
          ? `${plural(weakAltCount, "alternative text looks", "alternative texts look")} like a file name or a placeholder, or starts with “image of”. Describe what the image shows and why it is there.`
          : "No alternative text looks like a file name or a placeholder.",
    ),
    whenPresent("image-files", "PDF image files", images.length > 0, imagesAreEmbedded, {
      none: "The document has no images.",
      pass: "All images are embedded in the document.",
      issue: "Upload each image file. External image URLs are not used by the PDF service.",
    }),
    whenPresent("table-structure", "Table structure", tables.length > 0, tablesAreDescribed, {
      none: "The document has no tables.",
      pass: "Tables include captions and headings.",
      issue: "Add a caption and descriptive headings to each table.",
    }),
    whenPresent(
      "table-form-fields",
      "Table form fields",
      fillableTables.length > 0,
      fillableTablesHaveHeadings,
      {
        none: "The document has no fillable table cells.",
        pass: "Each fillable cell is named from its text, or from its row and column heading.",
        issue: "Give every heading text so each fillable cell has a clear name.",
      },
    ),
    whenPresent("callouts", "Callouts", callouts.length > 0, calloutsHaveText, {
      none: "The document has no callouts.",
      pass: "Every callout has text.",
      issue: "Add text to every callout or remove it.",
    }),
    whenPresent("field-labels", "Form field labels", formFields.length > 0, fieldsAreLabeled, {
      none: "The document has no form fields.",
      pass: "Every form field has a label.",
      issue: "Give every form field a label so assistive technology can announce it.",
    }),
    whenPresent(
      "unique-field-labels",
      "Unique field labels",
      formFields.length > 0,
      fieldLabelsAreUnique,
      {
        none: "The document has no form fields.",
        pass: "Each form field label is unique.",
        issue: "Two or more fields share a label. Make each label distinct so users can tell them apart.",
      },
    ),
    whenPresent("dropdown-options", "Dropdown options", hasDropdowns, dropdownsHaveOptions, {
      none: "The document has no dropdown fields.",
      pass: "Every dropdown has at least one option.",
      issue: "Add at least one option to every dropdown field.",
    }),
    check(
      "link-text",
      "Link text",
      links.length === 0 ? "not-applicable" : emptyLinkCount > 0 ? "issue" : vagueLinkCount > 0 ? "review" : "pass",
      links.length === 0
        ? "The document has no links."
        : emptyLinkCount > 0
          ? `${plural(emptyLinkCount, "link has", "links have")} no text. Give every link text that says where it goes.`
          : vagueLinkCount > 0
            ? `${plural(vagueLinkCount, "link’s text is", "links’ texts are")} vague, such as “click here”, or a bare web address. Confirm the sentence around each one says where it goes, or reword the link.`
            : "Every link has text that isn’t a vague phrase or a bare web address.",
    ),
    check(
      "content-present",
      "Content present",
      hasText ? "pass" : "issue",
      hasText ? "Text content is present." : "Add meaningful text content to the document.",
    ),
    whenPresent("logo-alternative", "Logo alternative text", hasLogo, logoHasAlt, {
      none: "The document has no logo.",
      pass: "The logo has alternative text.",
      issue: "Add alternative text to the logo.",
    }),
    whenPresent("logo-file", "Logo image file", hasLogo, logoIsEmbedded, {
      none: "The document has no logo.",
      pass: "The logo is embedded in the document.",
      issue: "Upload the logo as an image file. External image URLs are not used by the PDF service.",
    }),
  ];
}

export const BASE_MANUAL_REVIEWS: ManualReview[] = [
  {
    label: "Check color contrast in the final document",
    why: "The theme’s text and graphic colors are tested against WCAG contrast ratios when the app is built. Colors inside your images and logo are not measured.",
    references: [REF.contrastMinimum, REF.nonTextContrast],
  },
  {
    label: "Confirm alternative text is meaningful in context",
    why: "Software can tell that alternative text exists, not whether it says what the image is for in this document.",
    references: [REF.nonTextContent, REF.pdfAlt],
  },
  {
    label: "Review the document’s reading order",
    why: "The PDF is tagged in the order of your blocks. Only a person can confirm that order makes sense, especially around columns and tables.",
    references: [REF.meaningfulSequence, REF.pdfReadingOrder, REF.uaTags],
  },
];

const FORM_FIELD_REVIEW: ManualReview = {
  label: "Open the PDF and test the form fields: tab order, labels, and required fields",
  why: "How fields are reached and announced depends on the PDF reader. Test in the readers your audience uses.",
  references: [REF.keyboard, REF.focusOrder, REF.pdfReadingOrder, REF.pdfFormFields],
};

export function getManualReviews(template: Template): ManualReview[] {
  return template.blocks.some(
    (block) =>
      block.type === "form-field" || (block.type === "table" && hasFillableCells(block.tableData)),
  )
    ? [...BASE_MANUAL_REVIEWS, FORM_FIELD_REVIEW]
    : BASE_MANUAL_REVIEWS;
}
