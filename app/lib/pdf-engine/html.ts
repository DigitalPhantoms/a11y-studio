/**
 * Parses the small, already-sanitised HTML subset that rich-text values
 * produce (see sanitizeRichHtml in ../rich-text.ts). Web Workers have no
 * DOMParser, and the subset is regular: tags without attributes except
 * <a href> and <span lang>, character references, and text.
 */

export type HtmlText = { type: "text"; text: string };
export type HtmlElement = { type: "element"; tag: string; href?: string; lang?: string; children: HtmlNode[] };
export type HtmlNode = HtmlText | HtmlElement;

const VOID_TAGS = new Set(["br", "hr"]);
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };

export function decodeEntities(text: string) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body: string) => {
    if (body[0] === "#") {
      const codePoint = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : match;
    }
    return NAMED[body.toLowerCase()] ?? match;
  });
}

/** Parses HTML into a list of nodes. Unclosed elements close at the end. */
export function parseHtml(html: string): HtmlNode[] {
  const root: HtmlElement = { type: "element", tag: "#root", children: [] };
  const stack: HtmlElement[] = [root];
  const tokens = html.split(/(<[^>]*>)/g);
  for (const token of tokens) {
    if (!token) continue;
    const tag = /^<\s*(\/?)\s*([a-z][a-z0-9]*)([\s\S]*?)\/?\s*>$/i.exec(token);
    if (!tag) {
      if (token.startsWith("<")) continue; // comments or stray markup
      stack[stack.length - 1].children.push({ type: "text", text: decodeEntities(token) });
      continue;
    }
    const [, closing, rawName, attributes] = tag;
    const name = rawName.toLowerCase();
    if (closing) {
      const index = stack.map((element) => element.tag).lastIndexOf(name);
      if (index > 0) stack.length = index;
      continue;
    }
    const element: HtmlElement = { type: "element", tag: name, children: [] };
    if (name === "a") {
      const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attributes);
      const value = href ? decodeEntities(href[1] ?? href[2] ?? href[3] ?? "") : "";
      if (value) element.href = value;
    } else if (name === "span") {
      const lang = /\blang\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attributes);
      const value = lang ? (lang[1] ?? lang[2] ?? lang[3] ?? "").trim() : "";
      if (value) element.lang = value;
    }
    stack[stack.length - 1].children.push(element);
    if (!VOID_TAGS.has(name)) stack.push(element);
  }
  return root.children;
}
