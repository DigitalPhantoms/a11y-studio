import { isValidLanguageTag } from "./languages";

const richTextPrefix = "a11y-rich-text:";
const allowedTags = new Set([
  "a",
  "b",
  "blockquote",
  "br",
  "code",
  "del",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "li",
  "ol",
  "p",
  "pre",
  "s",
  "span",
  "strong",
  "sub",
  "sup",
  "u",
  "ul",
]);
const voidTags = new Set(["br", "hr"]);
const basicEntities: Record<string, string> = {
  amp: "&",
  gt: ">",
  lt: "<",
  nbsp: " ",
  quot: "\"",
  "#39": "'",
};

export function encodeRichText(html: string) {
  return `${richTextPrefix}${html}`;
}

export function isRichText(value: string) {
  return value.startsWith(richTextPrefix);
}

export function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Elements dropped together with everything inside them. */
const droppedWithContent = new Set(["script", "style", "iframe", "object", "svg", "math", "template"]);
const TAG_TOKEN = /^<\s*(\/?)\s*([a-z][a-z0-9]*)([\s\S]*?)>$/i;

/**
 * Splits HTML into tags ("<...>") and the text between them. A ">" inside a
 * quoted attribute value belongs to the tag, as it does for browsers.
 */
function htmlTokens(html: string) {
  return html.split(/(<(?:[^>"']|"[^"]*"|'[^']*')*>)/g);
}

/**
 * Keeps only the allowed tags, without attributes except a link's http,
 * https or mailto address and a phrase's valid lang. Works on tokens, never
 * by removing matches from the string, so no removal can join the pieces
 * around it into a new tag.
 */
export function sanitizeRichHtml(value: string) {
  const output: string[] = [];
  // Inside a dropped element: its name and how deeply it is nested.
  let dropping: { tag: string; depth: number } | null = null;

  for (const token of htmlTokens(value)) {
    const match = token.match(TAG_TOKEN);

    if (dropping) {
      // Everything inside a dropped element goes, including text. An element
      // that is never closed drops the rest of the input.
      if (match && match[2].toLowerCase() === dropping.tag) {
        if (match[1]) dropping.depth -= 1;
        else if (!/\/\s*$/.test(match[3])) dropping.depth += 1;
        if (dropping.depth === 0) dropping = null;
      }
      continue;
    }

    // Text between tags. Any "<" or ">" left here is not part of a tag (such
    // as an unclosed "<img"), so it is escaped and stays text.
    if (!match) {
      output.push(token.replace(/</g, "&lt;").replace(/>/g, "&gt;"));
      continue;
    }

    const tagName = match[2].toLowerCase();
    if (droppedWithContent.has(tagName)) {
      // A closing tag on its own, or a self-closing one, has no content to drop.
      if (!match[1] && !/\/\s*$/.test(match[3])) dropping = { tag: tagName, depth: 1 };
      continue;
    }
    output.push(sanitizeTag(match));
  }
  return output.join("");
}

function sanitizeTag(match: RegExpMatchArray) {
  const [, closing, rawTag, rawAttributes] = match;
  const tag = rawTag.toLowerCase();
  if (!allowedTags.has(tag)) return "";
  if (closing) return voidTags.has(tag) ? "" : `</${tag}>`;
  if (tag === "span") {
    // The one other attribute kept: the language of a phrase (WCAG 3.1.2).
    const langMatch = rawAttributes.match(/\blang\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const lang = (langMatch?.[1] ?? langMatch?.[2] ?? langMatch?.[3] ?? "").trim();
    return isValidLanguageTag(lang) ? `<span lang="${lang}">` : "<span>";
  }
  if (tag !== "a") return `<${tag}>`;

  const hrefMatch = rawAttributes.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  const rawHref = hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? "";
  const href = rawHref.replace(/&(amp|gt|lt|nbsp|quot|#39);/gi, (entity, name: string) =>
    basicEntities[name.toLowerCase()],
  );
  const safeHref = /^(https?:\/\/|mailto:)/i.test(href) ? href : "";
  return safeHref ? `<a href="${escapeHtml(href)}" rel="noopener noreferrer">` : "<a>";
}

export function richTextHtml(value: string) {
  if (isRichText(value)) return sanitizeRichHtml(value.slice(richTextPrefix.length));
  return `<p>${escapeHtml(value).replace(/\r?\n/g, "<br>")}</p>`;
}

export function richTextInlineHtml(value: string) {
  return richTextHtml(value)
    .replace(/<\/?p>/gi, "")
    .replace(/<\/?h[1-4]>/gi, "");
}

const LINE_ENDING_TAG = /^<(br\s*\/?|\/(p|h[1-4]|li|blockquote|pre))>$/i;

export function richTextPlainText(value: string) {
  const html = isRichText(value) ? sanitizeRichHtml(value.slice(richTextPrefix.length)) : escapeHtml(value);
  // Keep the text between tags; a line break or the end of a block becomes a
  // new line. The result is plain text: show it as text, never as HTML.
  const text = htmlTokens(html)
    .map((token) => (token.startsWith("<") && token.endsWith(">") ? (LINE_ENDING_TAG.test(token) ? "\n" : "") : token))
    .join("");
  return text
    .replace(/&(amp|gt|lt|nbsp|quot|#39);/gi, (entity, name: string) =>
      basicEntities[name.toLowerCase()],
    )
    .trim();
}

export function richTextEditorContent(value: string) {
  return isRichText(value)
    ? richTextHtml(value)
    : `<p>${escapeHtml(value).replace(/\r?\n/g, "<br>")}</p>`;
}
