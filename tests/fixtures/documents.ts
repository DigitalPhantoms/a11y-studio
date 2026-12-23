/**
 * Fixture documents used by the unit tests, the end-to-end tests and the PDF
 * parity baselines. Between them they cover every block type, every running
 * matter placement, page layout and block style options, document and
 * per-block languages, images in every accepted format, fillable fields and
 * multi-page documents.
 *
 * Ids are fixed so baselines and tests can refer to them. Change a fixture
 * only on purpose: the parity baselines in tests/fixtures/baselines are built
 * from these documents.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Template, TemplateBlock } from "../../app/types/template";

const imageDir = path.join(__dirname, "images");
function dataUrl(file: string, mime: string) {
  return `data:${mime};base64,${readFileSync(path.join(imageDir, file)).toString("base64")}`;
}

export const IMAGES = {
  png: dataUrl("sample.png", "image/png"),
  jpeg: dataUrl("sample.jpg", "image/jpeg"),
  webp: dataUrl("sample.webp", "image/webp"),
  gif: dataUrl("sample.gif", "image/gif"),
  logo: dataUrl("logo.png", "image/png"),
};

const rich = (html: string) => `a11y-rich-text:${html}`;

const LOREM = [
  "Accessible documents start with a clear structure. Headings describe the sections that follow them, lists group related points, and tables keep their column headings so each value can be understood on its own.",
  "Readers who use screen readers move through a document by heading, by list and by table. When the tags in the PDF match what is on the page, those shortcuts work and the reading order is the order a sighted reader would follow.",
  "Plain language helps everyone. Short sentences, familiar words and one idea per paragraph make a document quicker to read and easier to translate, and they reduce the chance that an instruction is misunderstood.",
  "Images need a text alternative that says what the image is for in this document. A decorative line or a repeated logo is not content, so it is marked as an artifact and skipped by assistive technology.",
  "Forms should label every field, say which fields are required, and keep the tab order the same as the visual order. A helper text under the label explains what format an answer should use.",
];

const para = (id: string, text: string, extra: Partial<TemplateBlock> = {}): TemplateBlock => ({
  id,
  type: "paragraph",
  textContent: text,
  ...extra,
});
const heading = (id: string, level: "h2" | "h3" | "h4" | "h5" | "h6", text: string): TemplateBlock => ({
  id,
  type: "heading",
  headingLevel: level,
  textContent: text,
});

/** Starter-sized document: the quickest to render. */
export const minimalDocument: Template = {
  id: "fixture-minimal",
  title: "Minimal fixture",
  language: "en",
  blocks: [
    para("min-intro", "This short document has a title and one paragraph of text."),
    heading("min-h2", "h2", "Getting started"),
    para("min-details", "Search for the word giraffe to test the preview search."),
  ],
};

/** Every block type and inline format, with running matter on every page. */
export const kitchenSinkDocument: Template = {
  id: "fixture-kitchen-sink",
  title: "Kitchen sink fixture for {{client_name}}",
  language: "en",
  headerEnabled: true,
  header: "Fixture header text",
  headerAlignment: "center",
  logo: { src: IMAGES.logo, altText: "Fixture organisation logo", everyPage: true },
  logoEnabled: true,
  logoLocation: "header",
  logoAlignment: "left",
  footerEnabled: true,
  footer: "Fixture footer text",
  footerAlignment: "left",
  pageNumbersEnabled: true,
  pageNumberAlignment: "right",
  blocks: [
    para(
      "ks-intro",
      rich(
        '<p>Prepared for {{client_name}}. This paragraph has <strong>bold</strong>, <em>italic</em>, <u>underlined</u>, <s>struck</s>, <code>code</code>, H<sub>2</sub>O, x<sup>2</sup> and an <a href="https://example.com/accessibility">external link to example.com</a>.</p><p>A second paragraph in the same block.<br>After a line break.</p>',
      ),
    ),
    { id: "ks-toc", type: "toc", tocData: { title: "Contents", maxLevel: "h3" } },
    heading("ks-lists", "h2", "Lists"),
    {
      id: "ks-bullets",
      type: "list",
      listData: {
        style: "bulleted",
        items: ["First bullet", "Nested bullet", "Deeper bullet", "Deepest bullet", "Back to the top"],
        levels: [0, 1, 2, 3, 0],
      },
    },
    {
      id: "ks-numbers",
      type: "list",
      listData: {
        style: "numbered",
        items: ["Step one", "Step one point a", "Step one point b", "Step two"],
        levels: [0, 1, 1, 0],
      },
    },
    {
      id: "ks-letters",
      type: "list",
      listData: { style: "lettered", items: ["Option alpha", rich("Option <strong>bravo</strong>"), "Option charlie"] },
    },
    heading("ks-tables", "h2", "Tables"),
    {
      id: "ks-table",
      type: "table",
      tableData: {
        caption: "Quarterly results by region",
        headers: ["Region", "Revenue", "Approved"],
        rows: [
          ["North", "1,200", ""],
          ["South", "950", ""],
          ["East", "", ""],
          ["West", rich("<strong>2,400</strong>"), "Signed off"],
        ],
        fillable: [
          [false, false, "checkbox"],
          [false, false, "checkbox"],
          [false, "text", "checkbox"],
          [false, false, false],
        ],
      },
    },
    heading("ks-images", "h3", "Images"),
    {
      id: "ks-image-png",
      type: "image",
      imageData: { src: IMAGES.png, altText: "Blue rectangle with a yellow circle", caption: "Figure 1: PNG image, centred", widthPercent: 60, alignment: "center" },
    },
    {
      id: "ks-image-jpeg",
      type: "image",
      imageData: { src: IMAGES.jpeg, altText: "Purple rectangle with a mint circle", caption: "Figure 2: JPEG image, right", widthPercent: 40, alignment: "right" },
    },
    {
      id: "ks-image-webp",
      type: "image",
      imageData: { src: IMAGES.webp, altText: "Navy square with an orange circle", widthPercent: 30, alignment: "left" },
    },
    {
      id: "ks-image-gif",
      type: "image",
      imageData: { src: IMAGES.gif, altText: "Small red and blue GIF", caption: "Figure 4: GIF image", widthPercent: 10 },
    },
    { id: "ks-break", type: "page-break" },
    heading("ks-layout", "h2", "Layout blocks"),
    {
      id: "ks-columns",
      type: "columns",
      columns: [
        { id: "ks-col-1", widthRatio: 50, content: rich("<p>Left column with <strong>bold</strong> text.</p><ul><li>Column list item</li></ul>") },
        { id: "ks-col-2", widthRatio: 50, content: "Right column plain text that is long enough to wrap onto a second line in the column." },
      ],
    },
    { id: "ks-callout", type: "callout", calloutData: { title: "Important", content: rich("<p>Callouts are announced as notes. They can hold <em>rich text</em>.</p>") } },
    { id: "ks-divider", type: "divider" },
    para("ks-styled", "This paragraph is larger, centred, spaced and indented.", {
      style: { fontSizePt: 14, align: "center", spaceBeforeMm: 6, spaceAfterMm: 4, indentMm: 10 },
    }),
    heading("ks-form", "h2", "Form"),
    { id: "ks-field-text", type: "form-field", fieldData: { fieldType: "text", label: "Full name", helperText: "As it appears on your ID.", required: true } },
    { id: "ks-field-textarea", type: "form-field", fieldData: { fieldType: "textarea", label: "Comments", helperText: "", required: false } },
    { id: "ks-field-checkbox", type: "form-field", fieldData: { fieldType: "checkbox", label: "I agree to the terms", helperText: "", required: true } },
    { id: "ks-field-select", type: "form-field", fieldData: { fieldType: "select", label: "Preferred contact", helperText: "Choose one.", required: false, options: ["Email", "Phone", "Post"] } },
    { id: "ks-field-signature", type: "form-field", fieldData: { fieldType: "signature", label: "Signature", helperText: "", required: false } },
    heading("ks-languages", "h2", "Languages"),
    para("ks-french", "Ce paragraphe est écrit en français.", { lang: "fr" }),
    {
      id: "ks-spanish-list",
      type: "list",
      lang: "es-MX",
      listData: { style: "bulleted", items: ["Primer elemento", "Segundo elemento"] },
    },
    heading("ks-deep", "h3", "Last section"),
    heading("ks-h4", "h4", "Fourth level heading"),
    para("ks-end", "The end of the kitchen sink document."),
  ],
};

export const kitchenSinkValues: Record<string, string> = { client_name: "Ada Lovelace" };

/** Long document: many pages, a table that spans pages, centred page numbers. */
export const longDocument: Template = {
  id: "fixture-long",
  title: "Long document fixture",
  language: "en-GB",
  footerEnabled: true,
  footer: "Long document footer",
  footerAlignment: "left",
  pageNumbersEnabled: true,
  pageNumberAlignment: "center",
  blocks: [
    { id: "long-toc", type: "toc", tocData: { title: "Table of contents", maxLevel: "h6" } },
    ...Array.from({ length: 6 }, (_, section): TemplateBlock[] => [
      heading(`long-h2-${section}`, "h2", `Section ${section + 1}`),
      ...LOREM.map((text, index) => para(`long-p-${section}-${index}`, text)),
      heading(`long-h3-${section}`, "h3", `Subsection ${section + 1}.1`),
      ...(section === 2
        ? [
            heading("long-h4", "h4", "Level four"),
            heading("long-h5", "h5", "Level five"),
            heading("long-h6", "h6", "Level six"),
          ]
        : []),
      para(`long-sub-${section}`, LOREM[(section + 2) % LOREM.length]),
    ]).flat(),
    { id: "long-break", type: "page-break" },
    heading("long-table-h", "h2", "A table across pages"),
    {
      id: "long-table",
      type: "table",
      tableData: {
        caption: "Sixty rows of measurements",
        headers: ["Row", "Measurement", "Notes"],
        rows: Array.from({ length: 60 }, (_, row) => [
          `Row ${row + 1}`,
          `${(row * 3.7).toFixed(1)} cm`,
          row % 7 === 0 ? "This note is long enough to wrap onto a second line inside its table cell." : "OK",
        ]),
      },
    },
    para("long-end", "End of the long document."),
  ],
};

/** Landscape page, custom layout values, block styles and a first-page footer logo. */
export const landscapeDocument: Template = {
  id: "fixture-landscape",
  title: "Landscape layout fixture",
  titleAlignment: "center",
  language: "en-US",
  pageOrientation: "landscape",
  layout: {
    marginTopMm: 25,
    marginRightMm: 30,
    marginBottomMm: 28,
    marginLeftMm: 30,
    bodyFontSizePt: 12,
    h2FontSizePt: 20,
    lineHeight: 1.4,
    runningFontSizePx: 12,
  },
  logo: { src: IMAGES.logo, altText: "Landscape fixture logo", everyPage: false },
  logoEnabled: true,
  logoLocation: "footer",
  logoAlignment: "right",
  headerEnabled: true,
  header: "Landscape header",
  headerAlignment: "right",
  blocks: [
    para("land-left", "Left aligned paragraph with default spacing."),
    para("land-right", "Right aligned paragraph.", { style: { align: "right" } }),
    para("land-small", "Small text paragraph.", { style: { fontSizePt: 9, spaceAfterMm: 10 } }),
    heading("land-h2", "h2", "Styled heading"),
    {
      id: "land-columns",
      type: "columns",
      columns: [
        { id: "land-c1", widthRatio: 33, content: "Column one." },
        { id: "land-c2", widthRatio: 33, content: "Column two has more words in it than column one does." },
        { id: "land-c3", widthRatio: 34, content: rich("<p>Column three with a <a href=\"mailto:help@example.com\">mail link</a>.</p>") },
      ],
    },
    {
      id: "land-list",
      type: "list",
      style: { indentMm: 15 },
      listData: { style: "numbered", items: ["Indented one", "Indented two"] },
    },
    ...LOREM.slice(0, 3).map((text, index) => para(`land-p-${index}`, text)),
  ],
};

/** Running matter placements not covered by the other fixtures. */
export const runningMatterDocuments: Template[] = [
  {
    id: "fixture-running-header-centre",
    title: "Running matter: centred header logo",
    language: "en",
    logo: { src: IMAGES.logo, altText: "Centred logo", everyPage: true },
    logoEnabled: true,
    logoLocation: "header",
    logoAlignment: "center",
    headerEnabled: true,
    header: "Header next to a centred logo",
    headerAlignment: "center",
    blocks: [para("rm1-p", LOREM[0]), { id: "rm1-break", type: "page-break" }, para("rm1-p2", LOREM[1])],
  },
  {
    id: "fixture-running-header-first",
    title: "Running matter: first page header logo",
    language: "en",
    logo: { src: IMAGES.logo, altText: "First page logo", everyPage: false },
    logoEnabled: true,
    logoLocation: "header",
    logoAlignment: "right",
    pageNumbersEnabled: true,
    pageNumberAlignment: "left",
    blocks: [para("rm2-p", LOREM[2]), { id: "rm2-break", type: "page-break" }, para("rm2-p2", LOREM[3])],
  },
  {
    id: "fixture-running-footer-every",
    title: "Running matter: footer logo on every page",
    language: "en",
    logo: { src: IMAGES.logo, altText: "Footer logo", everyPage: true },
    logoEnabled: true,
    logoLocation: "footer",
    logoAlignment: "left",
    footerEnabled: true,
    footer: "Footer beside the logo",
    footerAlignment: "left",
    pageNumbersEnabled: true,
    pageNumberAlignment: "right",
    blocks: [para("rm3-p", LOREM[4]), { id: "rm3-break", type: "page-break" }, para("rm3-p2", LOREM[0])],
  },
  {
    id: "fixture-running-footer-first",
    title: "Running matter: first page footer logo",
    language: "en",
    logo: { src: IMAGES.logo, altText: "Centred footer logo", everyPage: false },
    logoEnabled: true,
    logoLocation: "footer",
    logoAlignment: "center",
    footerEnabled: true,
    footer: "Footer text",
    footerAlignment: "right",
    blocks: [para("rm4-p", LOREM[1]), { id: "rm4-break", type: "page-break" }, para("rm4-p2", LOREM[2])],
  },
];

/** Blocks in scripts that need shaping, right-to-left ordering or no-space line breaking. */
export const multilingualDocument: Template = {
  id: "fixture-multilingual",
  title: "Multilingual fixture",
  language: "en",
  blocks: [
    para("ml-en", "Each paragraph below is marked with its own language."),
    para("ml-ar", "مرحبا بالعالم. هذه فقرة مكتوبة باللغة العربية للاختبار.", { lang: "ar" }),
    para("ml-he", "שלום עולם. זוהי פסקה בעברית לבדיקה.", { lang: "he" }),
    para("ml-zh", "你好，世界。这是一段用于测试的中文文字。", { lang: "zh" }),
    para("ml-ja", "こんにちは世界。これはテスト用の日本語の段落です。", { lang: "ja" }),
    para("ml-ko", "안녕하세요 세계. 이것은 테스트를 위한 한국어 문단입니다.", { lang: "ko" }),
    para("ml-ru", "Привет, мир. Это абзац на русском языке для проверки.", { lang: "ru" }),
    para("ml-el", "Γειά σου κόσμε. Αυτή είναι μια παράγραφος στα ελληνικά.", { lang: "el" }),
    para("ml-hi", "नमस्ते दुनिया। यह परीक्षण के लिए हिंदी में एक अनुच्छेद है।", { lang: "hi" }),
    para("ml-th", "สวัสดีชาวโลก นี่คือย่อหน้าภาษาไทยสำหรับการทดสอบ", { lang: "th" }),
    para("ml-mixed", "English text with an Arabic phrase مرحبا بكم and a Hebrew phrase שלום inside it."),
  ],
};

export type Fixture = { name: string; template: Template; values?: Record<string, string> };

/** Every fixture that has a parity baseline. */
export const ALL_FIXTURES: Fixture[] = [
  { name: "minimal", template: minimalDocument },
  { name: "kitchen-sink", template: kitchenSinkDocument, values: kitchenSinkValues },
  { name: "long", template: longDocument },
  { name: "landscape", template: landscapeDocument },
  ...runningMatterDocuments.map((template) => ({ name: template.id.replace(/^fixture-/, ""), template })),
  { name: "multilingual", template: multilingualDocument },
];
