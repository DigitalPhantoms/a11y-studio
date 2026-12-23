import type { PreviewNode, PreviewSegment } from "../lib/pdf-audit/preview";

/**
 * The screen reader preview, drawn like a structure viewer: each tag is a
 * box with its tag name on a colored strip, holding its words and the tags
 * inside it. Problems are marked on the box they belong to.
 *
 * The strips are visual. Screen reader users of this page hear each box's
 * role ("Heading level 1", "Paragraph") instead, and tables are real tables.
 */

type Family = "heading" | "text" | "list" | "table" | "figure" | "link" | "group" | "meta" | "unknown";

const FAMILIES: Record<string, Family> = {
  H: "heading", H1: "heading", H2: "heading", H3: "heading", H4: "heading", H5: "heading", H6: "heading",
  P: "text", Span: "text", Quote: "text", Code: "text", Note: "text", BibEntry: "text", Reference: "text",
  Caption: "text", Lbl: "text", LBody: "text", Ruby: "text", Warichu: "text",
  L: "list", LI: "list", TOC: "list", TOCI: "list",
  Table: "table", TR: "table", TH: "table", TD: "table", THead: "table", TBody: "table", TFoot: "table",
  Figure: "figure", Formula: "figure",
  Link: "link", Annot: "link", Form: "link",
  Document: "group", Part: "group", Art: "group", Sect: "group", Div: "group", NonStruct: "group",
  Private: "group", BlockQuote: "group", Index: "group",
  Title: "meta", Lang: "meta",
};

/** What a screen reader user of this page hears for each box. */
const ROLE_NAMES: Record<string, string> = {
  P: "Paragraph", Span: "Span", Quote: "Quote", Code: "Code", Note: "Note", Caption: "Caption",
  BibEntry: "Bibliography entry", Reference: "Reference", Lbl: "Label", LBody: "List item body",
  LI: "List item", TOCI: "Contents item", Link: "Link", Annot: "Annotation", Form: "Form field",
  Document: "Document", Part: "Part", Art: "Article", Sect: "Section", Div: "Division",
  NonStruct: "Non-structural group", Private: "Private group", BlockQuote: "Block quote", Index: "Index",
};

function familyOf(node: PreviewNode): Family {
  return FAMILIES[node.role] ?? "unknown";
}

function roleName(node: PreviewNode) {
  return node.announce || ROLE_NAMES[node.role] || `Tag ${node.tag}`;
}

function Missing({ children }: { children: string }) {
  return <em className="srp-missing">{children}</em>;
}

function Segment({ segment }: { segment: PreviewSegment }) {
  switch (segment.kind) {
    case "link":
      return (
        <span className="srp-link">
          <span className="srp-pill">Link</span>
          <span className="srp-link-text">{segment.text || <Missing>no text</Missing>}</span>
        </span>
      );
    case "graphic":
      return (
        <span className="srp-inline-figure">
          <span className="srp-pill srp-pill-figure">Figure</span>
          {segment.text || <Missing>no description</Missing>}
        </span>
      );
    case "field":
      return (
        <span>
          <span className="srp-pill">Form field</span>
          {segment.text || <Missing>no name</Missing>}
        </span>
      );
    default:
      return <span>{segment.text}</span>;
  }
}

function Words({ node }: { node: PreviewNode }) {
  if (node.segments.length === 0) return null;
  const heading = /^H([1-6])$/.exec(node.role);
  return (
    <p className={heading ? `srp-words srp-h${heading[1]}` : node.role === "H" ? "srp-words srp-h3" : "srp-words"}>
      {node.segments.map((segment, index) => (
        <Segment key={index} segment={segment} />
      ))}
    </p>
  );
}

function Problems({ node }: { node: PreviewNode }) {
  return (
    <>
      {node.problems.map((problem) => (
        <p className="srp-problem" key={problem}>
          <span aria-hidden="true">! </span>
          <strong>Problem:</strong> {problem}
        </p>
      ))}
      {node.notes.map((note) => (
        <p className="srp-note" key={note}>
          {note}
        </p>
      ))}
    </>
  );
}

function Cell({ segment, headerRow }: { segment: PreviewSegment; headerRow: boolean }) {
  if (segment.kind === "header") {
    return (
      <th scope={headerRow ? "col" : "row"}>
        <span className="srp-cell-tag" aria-hidden="true">TH</span>
        {segment.text || <Missing>empty</Missing>}
      </th>
    );
  }
  return (
    <td>
      <span className="srp-cell-tag" aria-hidden="true">TD</span>
      {segment.kind === "field" ? <Segment segment={segment} /> : segment.text}
    </td>
  );
}

function TableBody({ node }: { node: PreviewNode }) {
  return (
    <div className="srp-table-wrap">
      <table className="srp-table">
        {node.segments.length > 0 && (
          <caption>
            <span className="srp-pill srp-pill-caption" aria-hidden="true">Caption</span>
            {node.segments.map((segment) => segment.text).join(" ")}
          </caption>
        )}
        <tbody>
          {node.children.map((row, index) => {
            const headerRow = row.segments.length > 0 && row.segments.every((cell) => cell.kind === "header");
            return (
              <tr key={index}>
                {row.segments.map((cell, cellIndex) => (
                  <Cell headerRow={headerRow} key={cellIndex} segment={cell} />
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Node({ node }: { node: PreviewNode }) {
  const family = familyOf(node);
  const problem = node.problems.length > 0;
  const isTable = node.role === "Table";
  const caption = isTable || node.role === "L" || node.role === "TOC" ? node.announce : "";
  // The page shows where a new page starts, and on every problem so it can be found.
  const page = node.page !== undefined && (node.pageBreak || problem) ? node.page : undefined;
  return (
    <li className={`srp-node srp-f-${family}${problem ? " srp-has-problem" : ""}`}>
      <span className="srp-tag" aria-hidden="true" title={roleName(node)}>
        {node.tag}
      </span>
      <div className="srp-body">
        <span className="sr-only">{roleName(node)}: </span>
        {(caption || page !== undefined) && (
          <p className="srp-meta">
            {caption && <span aria-hidden="true">{caption}</span>}
            {page !== undefined && <span className="srp-page">page {page}</span>}
          </p>
        )}
        {node.role === "Figure" || node.role === "Formula" ? (
          node.segments.length > 0 && (
            <p className="srp-words">
              <span className="srp-alt-label">Alternate text: </span>
              {node.segments[0].text}
            </p>
          )
        ) : isTable ? (
          <TableBody node={node} />
        ) : (
          <Words node={node} />
        )}
        <Problems node={node} />
        {!isTable && node.children.length > 0 && <PreviewTree nodes={node.children} />}
      </div>
    </li>
  );
}

export function PreviewTree({ nodes, label }: { nodes: PreviewNode[]; label?: string }) {
  return (
    <ul aria-label={label} className="srp-tree">
      {nodes.map((node, index) => (
        <Node key={index} node={node} />
      ))}
    </ul>
  );
}
