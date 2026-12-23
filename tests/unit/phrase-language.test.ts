/**
 * The language of a phrase inside a block (WCAG 3.1.2, ATAG 2.0 B.2.1.1):
 * kept by the sanitizer only as a valid tag, parsed by the engine, and
 * written to the PDF as a Span with its own /Lang (PDF technique PDF19).
 */
import { describe, expect, it } from "vitest";
import { parseHtml } from "../../app/lib/pdf-engine/html";
import { encodeRichText, richTextPlainText, sanitizeRichHtml } from "../../app/lib/rich-text";
import type { Template } from "../../app/types/template";
import { generateInNode } from "../support/engine";
import { findByRole, inspectPdf } from "../support/pdf-inspect";

describe("phrase language in rich text", () => {
  it("keeps a span's lang only when it is a valid language tag", () => {
    expect(sanitizeRichHtml('<p>Say <span lang="fr">bonjour</span>.</p>')).toBe(
      '<p>Say <span lang="fr">bonjour</span>.</p>',
    );
    expect(sanitizeRichHtml("<span lang='es-MX'>hola</span>")).toBe('<span lang="es-MX">hola</span>');
    for (const lang of ["fr onclick=x", "javascript:x", "fr&quot;", "", "f", "x".repeat(4) + " y"]) {
      expect(sanitizeRichHtml(`<span lang="${lang}">a</span>`), lang).toBe("<span>a</span>");
    }
  });

  it("drops every other span attribute", () => {
    expect(sanitizeRichHtml('<span lang="de" style="color:red" onmouseover="x" class="y">a</span>')).toBe(
      '<span lang="de">a</span>',
    );
    expect(sanitizeRichHtml('<span lang="fr" onclick="x">a</span>')).toBe('<span lang="fr">a</span>');
  });

  it("doesn't change the plain text", () => {
    expect(richTextPlainText(encodeRichText('<p>Say <span lang="fr">bonjour</span>.</p>'))).toBe("Say bonjour.");
  });

  it("parses the language of a span", () => {
    const [paragraph] = parseHtml('<p>Say <span lang="fr">bonjour</span>.</p>');
    expect(paragraph).toMatchObject({
      tag: "p",
      children: [{ text: "Say " }, { tag: "span", lang: "fr", children: [{ text: "bonjour" }] }, { text: "." }],
    });
  });

  it("writes a marked phrase as a Span with its own Lang inside the paragraph", async () => {
    const template: Template = {
      id: "phrase-language",
      title: "Phrase language",
      language: "en",
      blocks: [
        {
          id: "p",
          type: "paragraph",
          textContent: encodeRichText(
            '<p>The French greeting <span lang="fr">bonjour tout le monde</span> means hello everyone.</p>',
          ),
        },
        {
          id: "li",
          type: "list",
          listData: { style: "bulleted", items: [encodeRichText('In Spanish: <span lang="es">hola</span>')] },
        },
      ],
    };
    const summary = await inspectPdf((await generateInNode(template)).bytes);
    const spans = findByRole(summary.structTree, "Span");
    expect(spans.map((span) => [span.lang, span.text])).toEqual([
      ["fr", "bonjour tout le monde"],
      ["es", "hola"],
    ]);
    // The paragraph keeps the document language; only the phrase changes.
    const paragraph = findByRole(summary.structTree, "P").find((p) => p.text.includes("French greeting"));
    expect(paragraph?.lang).toBeUndefined();
    expect(paragraph?.children.map((child) => child.role)).toContain("Span");
    expect(summary.language).toBe("en");
  });
});
