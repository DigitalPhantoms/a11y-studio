/**
 * A screen reader preview of a PDF: its tags in reading order, as a tree,
 * with the words of each tag and what a screen reader announces it as.
 *
 * It is a preview, not a screen reader: real screen readers and PDF readers
 * differ in what they say. It shows what the tags say, so tagging mistakes
 * are easy to see. Each node's `problems` are definite: the file's own data
 * shows them (an image with no description, a skipped heading level). Notes
 * are neutral, such as a change of language.
 */
import { headingProblems, walkElements, hasAltText, tableHasHeaders } from "./checks";
import { STANDARD_ROLES, type AuditContent, type AuditElement, type AuditedPdf } from "./read";

export type PreviewSegment = {
  kind: "text" | "link" | "graphic" | "field" | "header" | "cell";
  text: string;
  /** For a table cell: the heading of its column. */
  label?: string;
};

export type PreviewNode = {
  /** The tag as written in the file (H1, P, Figure, or a custom tag), or a label such as "Title". */
  tag: string;
  /** The standard role, which decides how the node is drawn. */
  role: string;
  /** What a screen reader says before the content, such as "Heading level 2". Empty when nothing is said. */
  announce: string;
  /** The words of the tag. For a table, its caption; for a row, its cells. */
  segments: PreviewSegment[];
  /** Definitely wrong, from the file's own data. */
  problems: string[];
  notes: string[];
  /** The page the tag's content starts on (1-based), when known. */
  page?: number;
  /** True for the first tag, in reading order, whose content starts on a new page. */
  pageBreak?: boolean;
  /** Tags inside this one that are read as blocks of their own. */
  children: PreviewNode[];
};

export type ScreenReaderPreview = {
  /** The document title and language, as read when the file opens. */
  opening: PreviewNode[];
  /** The tagged content, in reading order. */
  nodes: PreviewNode[];
  /** Content that isn't in the tags (or, for an untagged PDF, its pages). */
  outside: PreviewNode[];
  tagged: boolean;
  /** Tags were left out because there were too many to show. */
  truncated: boolean;
  problemCount: number;
};

export const MAX_PREVIEW_NODES = 3000;
const MAX_EXCERPT = 400;

/** Containers screen readers pass through without announcing. */
const GROUPING = new Set(["Document", "Part", "Art", "Sect", "Div", "NonStruct", "Private", "Index", "BlockQuote", "THead", "TBody", "TFoot"]);
/** Tags that start a new block wherever they appear. */
const BLOCK = new Set(["P", "H", "H1", "H2", "H3", "H4", "H5", "H6", "L", "LI", "Table", "TR", "TOC", "TOCI", "Caption", "Form", "BlockQuote", "Part", "Art", "Sect", "Div", "Document", "Index", "BibEntry", "Note"]);
/** Containers that get blocks of their own even inside a paragraph or list item. */
const DEFERRED = new Set(["L", "Table", "TOC"]);

/**
 * Whitespace collapsed, and no space before punctuation. Text arrives in
 * pieces (one per tagged run, such as a bold word), joined with spaces.
 */
const squash = (value: string) =>
  value
    .replace(/\s+/g, " ")
    .replace(/ ([,.;:!?)\]}])/g, "$1")
    .replace(/([(\[{]) /g, "$1")
    .trim();
const excerpt = (value: string) =>
  value.length > MAX_EXCERPT ? `${value.slice(0, MAX_EXCERPT).trimEnd()}…` : value;

function languageName(tag: string) {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}

const elementsIn = (element: AuditElement) =>
  element.content.flatMap((item) => (item.kind === "element" ? [item.element] : []));

/** Joins neighbouring text segments, so a block reads as one sentence. */
function mergeSegments(segments: PreviewSegment[]): PreviewSegment[] {
  const merged: PreviewSegment[] = [];
  for (const segment of segments) {
    const text = squash(segment.text);
    const previous = merged.at(-1);
    if (segment.kind === "text" && !text) continue;
    if (segment.kind === "text" && previous?.kind === "text") {
      previous.text = squash(`${previous.text} ${text}`);
    } else {
      merged.push({ ...segment, text });
    }
  }
  return merged;
}

type Annotation = Extract<AuditContent, { kind: "annotation" }>;

export function buildScreenReaderPreview(pdf: AuditedPdf): ScreenReaderPreview {
  const documentLanguage = (pdf.language ?? "").toLowerCase().split("-")[0];
  let count = 0;
  let truncated = false;
  const elements = walkElements(pdf.structure);
  const headingIssues = headingProblems(elements);
  const listItemsInLists = new Set(
    elements.filter((element) => element.standardRole === "L").flatMap(elementsIn),
  );

  const notesFor = (element: AuditElement) => {
    const notes: string[] = [];
    if (element.lang && element.lang.toLowerCase().split("-")[0] !== documentLanguage) {
      notes.push(`Read in ${languageName(element.lang)} (${element.lang})`);
    }
    return notes;
  };

  const make = (element: AuditElement, fields: Partial<PreviewNode> = {}): PreviewNode => ({
    tag: element.role,
    role: element.standardRole,
    announce: "",
    segments: [],
    problems: [],
    notes: notesFor(element),
    page: element.pages[0],
    children: [],
    ...fields,
  });

  /**
   * The words of a text block, such as a paragraph or a list item, with
   * links, images and fields inside it. Lists and tables inside it are
   * collected into `deferred` to become blocks of their own.
   */
  const segmentsOf = (element: AuditElement, deferred: AuditElement[], problems: string[]): PreviewSegment[] => {
    if (element.actualText?.trim()) return [{ kind: "text", text: element.actualText }];
    const segments: PreviewSegment[] = [];
    const visit = (item: AuditContent) => {
      if (item.kind === "text") {
        segments.push({ kind: "text", text: item.text });
        return;
      }
      if (item.kind === "annotation") {
        if (item.subtype === "Widget") {
          segments.push({ kind: "field", text: item.label ?? "" });
          if (!item.label?.trim()) problems.push("Form field with no name: screen readers announce only the field type.");
        }
        return;
      }
      const child = item.element;
      if (DEFERRED.has(child.standardRole)) {
        deferred.push(child);
      } else if (child.actualText?.trim()) {
        segments.push({ kind: "text", text: child.actualText });
      } else if (child.standardRole === "Figure" || child.standardRole === "Formula") {
        segments.push({ kind: "graphic", text: child.alt ?? "" });
        if (!hasAltText(child)) problems.push("Graphic with no description: screen readers skip it or say only “graphic”.");
      } else if (child.standardRole === "Link") {
        const label =
          child.text ||
          child.alt ||
          child.content.find((entry): entry is Annotation => entry.kind === "annotation")?.label ||
          "";
        segments.push({ kind: "link", text: label });
        if (!squash(label)) problems.push("Link with no text: screen readers say only “link”.");
      } else {
        for (const grandchild of child.content) visit(grandchild);
      }
    };
    for (const item of element.content) visit(item);
    return mergeSegments(segments);
  };

  /** A text block, with any lists or tables inside it as its children. */
  const textBlock = (element: AuditElement, announce: string, problems: string[] = []): PreviewNode => {
    const allProblems = [...problems];
    const deferred: AuditElement[] = [];
    const segments = segmentsOf(element, deferred, allProblems);
    return make(element, {
      announce,
      segments,
      problems: allProblems,
      children: deferred.flatMap((child) => nodesFor(child)),
    });
  };

  const tableNode = (table: AuditElement): PreviewNode => {
    const rows: AuditElement[] = [];
    let caption = "";
    const collect = (element: AuditElement) => {
      for (const child of elementsIn(element)) {
        if (child.standardRole === "TR") rows.push(child);
        else if (child.standardRole === "Caption") caption = child.text;
        else if (["THead", "TBody", "TFoot"].includes(child.standardRole)) collect(child);
      }
    };
    collect(table);
    const cellsOf = (row: AuditElement) =>
      elementsIn(row).filter((cell) => cell.standardRole === "TH" || cell.standardRole === "TD");
    const columns = Math.max(0, ...rows.map((row) => cellsOf(row).length));

    // Column headings: the header cells of the first row made only of headers.
    const headerRow = rows.find((row) => {
      const cells = cellsOf(row);
      return cells.length > 0 && cells.every((cell) => cell.standardRole === "TH");
    });
    const columnHeadings = headerRow ? cellsOf(headerRow).map((cell) => squash(cell.text)) : [];

    const rowNodes = rows.map((row, index): PreviewNode => {
      count += 1;
      const segments: PreviewSegment[] = cellsOf(row).map((cell, column) => {
        const text = squash(cell.actualText || cell.text || cell.alt || "");
        if (cell.standardRole === "TH") return { kind: "header", text };
        const label = (row === headerRow ? undefined : columnHeadings[column]) || undefined;
        const widget = walkElements([cell])
          .flatMap((element) => element.content)
          .find((item): item is Annotation => item.kind === "annotation" && item.subtype === "Widget");
        if (widget && !text) return { kind: "field", text: widget.label ?? "", label };
        return { kind: "cell", text, label };
      });
      return make(row, { announce: `Row ${index + 1}`, segments });
    });

    return make(table, {
      announce: `Table with ${rows.length} ${rows.length === 1 ? "row" : "rows"} and ${columns} ${columns === 1 ? "column" : "columns"}`,
      segments: caption ? [{ kind: "text", text: squash(caption) }] : [],
      problems: tableHasHeaders(table)
        ? []
        : ["No header cells: a screen reader can’t say which column or row a value belongs to."],
      children: rowNodes,
    });
  };

  /** The node for an element (none when the preview is full). */
  const nodesFor = (element: AuditElement): PreviewNode[] => {
    if (count >= MAX_PREVIEW_NODES) {
      truncated = true;
      return [];
    }
    count += 1;
    const role = element.standardRole;
    const heading = /^H([1-6])$/.exec(role);

    if (!STANDARD_ROLES.has(role)) {
      const problem = `Unknown tag “${element.role}”: screen readers can’t tell what it is.`;
      if (elementsIn(element).some((child) => BLOCK.has(child.standardRole))) {
        return [make(element, { problems: [problem], children: elementsIn(element).flatMap(nodesFor) })];
      }
      return [textBlock(element, "", [problem])];
    }

    if (heading || role === "H") {
      const problem = headingIssues.get(element);
      return [textBlock(element, heading ? `Heading level ${heading[1]}` : "Heading", problem ? [problem] : [])];
    }
    if (role === "Figure" || role === "Formula") {
      const description = element.actualText || element.alt || "";
      const name = role === "Figure" ? "Graphic" : "Formula";
      return [
        make(element, {
          announce: name,
          segments: description ? [{ kind: "text", text: description }] : [],
          problems: hasAltText(element)
            ? []
            : [`${name} with no description: screen readers skip it or say only “${name.toLowerCase()}”.`],
        }),
      ];
    }
    if (role === "L") {
      const items = elementsIn(element).filter((child) => child.standardRole === "LI");
      return [
        make(element, {
          announce: `List with ${items.length} ${items.length === 1 ? "item" : "items"}`,
          problems: items.length === 0 ? ["List with no items."] : [],
          children: elementsIn(element).flatMap(nodesFor),
        }),
      ];
    }
    if (role === "LI" || role === "TOCI") {
      const stray = role === "LI" && !listItemsInLists.has(element);
      return [
        textBlock(element, "", stray ? ["List item outside a list: screen readers won’t say how many items there are."] : []),
      ];
    }
    if (role === "TOC") {
      return [make(element, { announce: "Table of contents", children: elementsIn(element).flatMap(nodesFor) })];
    }
    if (role === "Table") return [tableNode(element)];
    if (role === "Link") {
      const problems: string[] = [];
      const segments = segmentsOf({ ...element, content: [{ kind: "element", element }] }, [], problems);
      return [make(element, { segments, problems })];
    }
    if (GROUPING.has(role) || elementsIn(element).some((child) => BLOCK.has(child.standardRole))) {
      // A container: its own loose words, then its children in turn.
      const loose = {
        ...element,
        actualText: undefined,
        content: element.content.filter((item) => item.kind !== "element"),
      };
      const problems: string[] = [];
      return [
        make(element, {
          segments: segmentsOf(loose, [], problems),
          problems,
          children: elementsIn(element).flatMap(nodesFor),
        }),
      ];
    }
    return [textBlock(element, role === "Caption" ? "Caption" : role === "Note" ? "Note" : "")];
  };

  const nodes = (pdf.structure ?? []).flatMap(nodesFor);

  // Mark where each new page begins, so the page needn't be shown on every tag.
  let currentPage: number | undefined;
  for (const node of flattenPreview(nodes)) {
    if (node.page === undefined || node.role === "TR") continue;
    if (node.page !== currentPage) {
      node.pageBreak = true;
      currentPage = node.page;
    }
  }

  const plain = (fields: Partial<PreviewNode> & Pick<PreviewNode, "tag" | "role">): PreviewNode => ({
    announce: "",
    segments: [],
    problems: [],
    notes: [],
    children: [],
    ...fields,
  });

  const opening: PreviewNode[] = [
    plain({
      tag: "Title",
      role: "Title",
      announce: "Document title",
      segments: pdf.title ? [{ kind: "text", text: pdf.title }] : [],
      problems: pdf.title ? [] : ["No title: PDF readers announce the file name instead."],
      notes:
        pdf.title && !pdf.displayDocTitle
          ? ["Many PDF readers show the file name, because the PDF doesn’t ask them to show its title."]
          : [],
    }),
    plain({
      tag: "Lang",
      role: "Lang",
      announce: "Language",
      segments: pdf.language ? [{ kind: "text", text: `${languageName(pdf.language)} (${pdf.language})` }] : [],
      problems: pdf.language ? [] : ["No language: screen readers use the reader’s own setting and may mispronounce every word."],
    }),
  ];

  const tagged = pdf.structure !== undefined && pdf.structure.length > 0;
  const outside: PreviewNode[] = [];
  if (!tagged) {
    pdf.pageText.forEach((text, index) => {
      outside.push(
        plain({
          tag: `Page ${index + 1}`,
          role: "Untagged",
          announce: `Page ${index + 1}`,
          segments: text ? [{ kind: "text", text: excerpt(text) }] : [],
          problems: text ? [] : ["No text on this page: it may be a scanned image."],
          page: index + 1,
        }),
      );
    });
  } else {
    for (const entry of pdf.untagged) {
      outside.push(
        plain({
          tag: "Untagged",
          role: "Untagged",
          announce: "Not tagged",
          segments: [{ kind: "text", text: excerpt(entry.text) }],
          problems: ["Outside the tags: screen readers may skip this or read it out of order."],
          page: entry.page,
        }),
      );
    }
    for (const link of pdf.links.filter((entry) => !entry.inTree)) {
      outside.push(
        plain({
          tag: "Link",
          role: "Link",
          segments: [{ kind: "link", text: link.contents || link.uri || "" }],
          problems: ["Link not in the tags: screen readers can’t reach it in reading order."],
          page: link.page,
        }),
      );
    }
    for (const field of pdf.fields.filter((entry) => !entry.inTree)) {
      outside.push(
        plain({
          tag: "Widget",
          role: "Form",
          segments: [{ kind: "field", text: field.tooltip || field.name }],
          problems: ["Form field not in the tags: screen readers can’t reach it in reading order."],
          page: field.page,
        }),
      );
    }
  }

  const problemCount = [...opening, ...outside, ...nodes].reduce(
    (sum, node) => sum + countProblems(node),
    0,
  );
  return { opening, nodes, outside, tagged, truncated, problemCount };
}

function countProblems(node: PreviewNode): number {
  return node.problems.length + node.children.reduce((sum, child) => sum + countProblems(child), 0);
}

/** Whether a node or anything inside it has a problem. */
export function hasProblems(node: PreviewNode): boolean {
  return countProblems(node) > 0;
}

/**
 * Only the nodes with problems, and the containers that hold them, so a
 * long document can be narrowed to what needs fixing. Tables stay whole.
 */
export function onlyProblems(nodes: PreviewNode[]): PreviewNode[] {
  return nodes.filter(hasProblems).map((node) =>
    node.role === "Table" || node.problems.length > 0
      ? node
      : { ...node, segments: [], children: onlyProblems(node.children) },
  );
}

/** A node's own content as text, the way a screen reader would read it. */
export function previewNodeText(node: PreviewNode) {
  const words = node.segments
    .map((segment) => {
      switch (segment.kind) {
        case "link":
          return `link, ${segment.text || "(no text)"}`;
        case "graphic":
          return `graphic, ${segment.text || "(no description)"}`;
        case "field":
          return `${segment.label ? `${segment.label}: ` : ""}form field, ${segment.text || "(no name)"}`;
        case "header":
          return `header, ${segment.text}`;
        case "cell":
          return segment.label ? `${segment.label}: ${segment.text}` : segment.text;
        default:
          return segment.text;
      }
    })
    .join(node.role === "TR" ? " | " : " ");
  return [node.announce, words].filter(Boolean).join(", ");
}

/**
 * The preview as indented text, one line per node. Containers that say
 * nothing show their tag in brackets, such as "[Sect]".
 */
export function previewOutline(nodes: PreviewNode[], depth = 0): string[] {
  return nodes.flatMap((node) => [
    `${"  ".repeat(depth)}${previewNodeText(node) || `[${node.tag}]`}`,
    ...previewOutline(node.children, depth + 1),
  ]);
}

/** Every node, depth first. */
export function flattenPreview(nodes: PreviewNode[]): PreviewNode[] {
  return nodes.flatMap((node) => [node, ...flattenPreview(node.children)]);
}
