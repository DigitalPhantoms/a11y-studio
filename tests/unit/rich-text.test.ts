/**
 * How rich text is stored, cleaned and shown. The security cases are in
 * rich-text-sanitize.test.ts (control APP-07).
 */
import { describe, expect, it } from "vitest";
import {
  encodeRichText,
  escapeHtml,
  isRichText,
  richTextEditorContent,
  richTextHtml,
  richTextInlineHtml,
  richTextPlainText,
  sanitizeRichHtml,
} from "../../app/lib/rich-text";

describe("the tags rich text may use", () => {
  it.each([
    "a", "b", "blockquote", "code", "del", "em", "h1", "h2", "h3", "h4", "h5", "h6", "i", "li", "ol", "p", "pre", "s",
    "span", "strong", "sub", "sup", "u", "ul",
  ])("keeps <%s>, without its attributes", (tag) => {
    expect(sanitizeRichHtml(`<${tag} class="x">a</${tag}>`)).toBe(`<${tag}>a</${tag}>`);
    expect(sanitizeRichHtml(`<${tag.toUpperCase()}>a</${tag.toUpperCase()}>`)).toBe(`<${tag}>a</${tag}>`);
  });

  it.each(["br", "hr"])("keeps <%s>, which has no closing tag", (tag) => {
    expect(sanitizeRichHtml(`a<${tag}>b<${tag} />c</${tag}>`)).toBe(`a<${tag}>b<${tag}>c`);
  });

  it.each(["script", "style", "iframe", "object", "svg", "math", "template"])("drops <%s> and what is in it", (tag) => {
    expect(sanitizeRichHtml(`<p>a</p><${tag} x="1">secret<b>bold</b></${tag}><p>b</p>`)).toBe("<p>a</p><p>b</p>");
  });

  it("drops an element up to its own closing tag, counting nested ones but not self-closing ones", () => {
    expect(sanitizeRichHtml("<svg><style>x</style>still inside</svg>after")).toBe("after");
    expect(sanitizeRichHtml("<svg></p>still inside</svg>after")).toBe("after");
    expect(sanitizeRichHtml("<svg><svg/>x</svg>after")).toBe("after");
    expect(sanitizeRichHtml("<svg><svg /  >x</svg>after")).toBe("after");
    expect(sanitizeRichHtml('<svg><svg a="/b">x</svg>y</svg>after')).toBe("after");
    expect(sanitizeRichHtml('<svg a="/b">x</svg>after')).toBe("after");
    expect(sanitizeRichHtml("</svg>after")).toBe("after");
  });
});

describe("attributes that are read", () => {
  it("reads a link's address with double quotes, single quotes or none", () => {
    const link = '<a href="https://example.com/" rel="noopener noreferrer">x</a>';
    expect(sanitizeRichHtml('<a href="https://example.com/">x</a>')).toBe(link);
    expect(sanitizeRichHtml("<a href = 'https://example.com/'>x</a>")).toBe(link);
    expect(sanitizeRichHtml("<a href=https://example.com/>x</a>")).toBe(link);
    expect(sanitizeRichHtml("<a>x</a>")).toBe("<a>x</a>");
  });

  it("allows an address only if it starts with an allowed scheme, once decoded", () => {
    expect(sanitizeRichHtml('<a href="javascript:x//https://example.com">x</a>')).toBe("<a>x</a>");
    expect(sanitizeRichHtml('<a href="https://example.com/?a=1&amp;b=&quot;2&quot;&#39;&lt;&gt;">x</a>')).toBe(
      '<a href="https://example.com/?a=1&amp;b=&quot;2&quot;&#39;&lt;&gt;" rel="noopener noreferrer">x</a>',
    );
  });

  it("reads a phrase's language with double quotes, single quotes or none", () => {
    for (const attribute of ['lang="fr-CA"', "lang='fr-CA'", "lang=fr-CA", 'lang = " fr-CA "']) {
      expect(sanitizeRichHtml(`<span ${attribute}>a</span>`), attribute).toBe('<span lang="fr-CA">a</span>');
    }
  });
});

describe("stored values", () => {
  it("tells rich text from plain text by its prefix", () => {
    expect(encodeRichText("<p>a</p>")).toBe("a11y-rich-text:<p>a</p>");
    expect(isRichText(encodeRichText("a"))).toBe(true);
    expect(isRichText("a")).toBe(false);
    expect(isRichText("a a11y-rich-text:")).toBe(false);
  });

  it("escapes every character that means something in HTML", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  });

  it("shows rich text cleaned, and plain text escaped with its line breaks", () => {
    for (const show of [richTextHtml, richTextEditorContent]) {
      expect(show(encodeRichText("<p onclick='x'>a</p><script>x</script>"))).toBe("<p>a</p>");
      expect(show("1 < 2\nb\r\nc")).toBe("<p>1 &lt; 2<br>b<br>c</p>");
    }
  });

  it("drops paragraphs and headings, but not other tags, for text inside a line", () => {
    expect(richTextInlineHtml(encodeRichText("<h2>a</h2><p><b>b</b></p><h5>c</h5>"))).toBe("a<b>b</b><h5>c</h5>");
  });

  it("gives plain text with a new line after each block and line break", () => {
    expect(richTextPlainText(encodeRichText("<h2>T</h2><p>a<br>b <b>c</b></p><ul><li>d</li><li>e</li></ul>"))).toBe("T\na\nb c\nd\ne");
    expect(richTextPlainText(encodeRichText("<p>&lt;b&gt; &amp; &quot;q&quot; &#39;s&#39;</p>"))).toBe(`<b> & "q" 's'`);
    expect(richTextPlainText(encodeRichText("<p>a&nbsp;b</p>"))).toMatch(/^a\sb$/);
    expect(richTextPlainText(encodeRichText("<h5>a</h5>b"))).toBe("ab");
    expect(richTextPlainText(" <b>not rich</b> ")).toBe("<b>not rich</b>");
  });
});
