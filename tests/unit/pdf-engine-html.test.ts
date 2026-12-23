import { describe, expect, it } from "vitest";
import { decodeEntities, parseHtml } from "../../app/lib/pdf-engine/html";
import { sanitizeRichHtml } from "../../app/lib/rich-text";

describe("worker HTML parser", () => {
  it("decodes named and numeric character references", () => {
    expect(decodeEntities("a &amp; b &lt;c&gt; &#233; &#x1F600; &nbsp;")).toBe("a & b <c> é 😀  ");
    expect(decodeEntities("&unknown; &#0;")).toBe("&unknown; &#0;");
  });

  it("builds a tree from sanitised rich text", () => {
    const html = sanitizeRichHtml('<p>Hello <strong>bold <em>both</em></strong><br>next <a href="https://example.com/?a=1&amp;b=2">link</a></p><ul><li>one</li></ul>');
    expect(parseHtml(html)).toEqual([
      {
        type: "element",
        tag: "p",
        children: [
          { type: "text", text: "Hello " },
          {
            type: "element",
            tag: "strong",
            children: [
              { type: "text", text: "bold " },
              { type: "element", tag: "em", children: [{ type: "text", text: "both" }] },
            ],
          },
          { type: "element", tag: "br", children: [] },
          { type: "text", text: "next " },
          { type: "element", tag: "a", href: "https://example.com/?a=1&b=2", children: [{ type: "text", text: "link" }] },
        ],
      },
      { type: "element", tag: "ul", children: [{ type: "element", tag: "li", children: [{ type: "text", text: "one" }] }] },
    ]);
  });

  it("closes unclosed elements and ignores stray end tags", () => {
    expect(parseHtml("<b>x</i>y")).toEqual([
      { type: "element", tag: "b", children: [{ type: "text", text: "x" }, { type: "text", text: "y" }] },
    ]);
  });
});
