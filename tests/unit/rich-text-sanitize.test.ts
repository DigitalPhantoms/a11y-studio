/**
 * Control APP-07 (docs/compliance/soc2.md): stored rich text keeps only the
 * allowed tags, and links only with http, https or mailto addresses.
 */
import { describe, expect, it } from "vitest";
import { sanitizeRichHtml } from "../../app/lib/rich-text";

describe("sanitizeRichHtml", () => {
  it.each([
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    " javascript:alert(1)",
    "//evil.example",
  ])("drops the address of a link to %s", (href) => {
    expect(sanitizeRichHtml(`<a href="${href}">x</a>`)).toBe("<a>x</a>");
  });

  it("keeps http, https and mailto links and adds rel", () => {
    for (const href of ["http://example.com", "https://example.com/a?b=1", "mailto:a@example.com"]) {
      expect(sanitizeRichHtml(`<a href="${href}">x</a>`)).toBe(
        `<a href="${href}" rel="noopener noreferrer">x</a>`,
      );
    }
  });

  it("removes script, style, iframe, svg and object elements with their content", () => {
    const html = sanitizeRichHtml(
      '<p>a</p><script>alert(1)</script><style>p{}</style><iframe src="x"></iframe><svg onload="x"></svg><object data="x"></object><p>b</p>',
    );
    expect(html).toBe("<p>a</p><p>b</p>");
  });

  it("removes event handlers and other attributes", () => {
    expect(sanitizeRichHtml('<p onclick="alert(1)" style="x">a</p>')).toBe("<p>a</p>");
    expect(sanitizeRichHtml('<a href="https://example.com" onmouseover="alert(1)">a</a>')).toBe(
      '<a href="https://example.com" rel="noopener noreferrer">a</a>',
    );
  });

  it("keeps only a valid lang on span, and nothing else", () => {
    expect(sanitizeRichHtml('<span lang="fr" onclick="alert(1)" style="x">a</span>')).toBe('<span lang="fr">a</span>');
    expect(sanitizeRichHtml('<span lang="javascript:alert(1)">a</span>')).toBe("<span>a</span>");
    expect(sanitizeRichHtml('<span lang="fr&quot; onclick=&quot;x">a</span>')).toBe("<span>a</span>");
  });

  it("removes tags that are not allowed", () => {
    expect(sanitizeRichHtml('<img src="x" onerror="alert(1)"><p>a</p>')).toBe("<p>a</p>");
  });

  it("can't be made to reassemble a removed element from its pieces", () => {
    const html = sanitizeRichHtml("<p>a</p><scr<script></script>ipt>alert(1)</script><p>b</p>");
    expect(html).not.toMatch(/<script/i);
    expect(sanitizeRichHtml("<scr<scr<script></script>ipt>ipt>alert(1)</script>")).not.toMatch(/<script/i);
  });

  it("drops everything after a script, style or similar element that is never closed", () => {
    expect(sanitizeRichHtml("<p>a</p><script>alert(1)<p>b</p>")).toBe("<p>a</p>");
    expect(sanitizeRichHtml("<p>a</p><svg/><p>b</p>")).toBe("<p>a</p><p>b</p>");
    expect(sanitizeRichHtml("<p>a</p><svg><svg></svg>x</svg><p>b</p>")).toBe("<p>a</p><p>b</p>");
  });

  it("reads a > inside a quoted attribute as part of the tag", () => {
    expect(sanitizeRichHtml('<p title="a>b" onclick="x">c</p>')).toBe("<p>c</p>");
    expect(sanitizeRichHtml("<a href='https://example.com/?q=a>b'>x</a>")).toBe(
      '<a href="https://example.com/?q=a&gt;b" rel="noopener noreferrer">x</a>',
    );
  });

  it("escapes a stray < or > that is not part of an allowed tag", () => {
    // An unclosed tag at the end, which an HTML parser could join to later markup.
    expect(sanitizeRichHtml('<p>a</p><img src=x onerror="alert(1)"')).toBe('<p>a</p>&lt;img src=x onerror="alert(1)"');
    expect(sanitizeRichHtml("<p>1 < 2 > 0</p>")).toBe("<p>1 &lt; 2 &gt; 0</p>");
  });
});
