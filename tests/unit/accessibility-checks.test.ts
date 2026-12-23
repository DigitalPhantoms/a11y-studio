import { describe, expect, it } from "vitest";
import {
  BASE_MANUAL_REVIEWS,
  getChecks,
  getManualReviews,
  isVagueLinkText,
  isWeakAlternativeText,
} from "../../app/lib/accessibility-checks";
import { encodeRichText } from "../../app/lib/rich-text";
import { fillTemplate } from "../../app/lib/template-output";
import { kitchenSinkDocument, kitchenSinkValues, minimalDocument } from "../fixtures/documents";

const statusOf = (checks: ReturnType<typeof getChecks>, id: string) =>
  checks.find((check) => check.id === id)?.status;

describe("accessibility checks", () => {
  it("explains every check, with references only to W3C or PDF/UA sources", () => {
    const checks = getChecks(fillTemplate(kitchenSinkDocument, kitchenSinkValues));
    const reviews = getManualReviews(kitchenSinkDocument);
    expect(new Set(checks.map((check) => check.id)).size).toBe(checks.length);
    for (const check of checks) {
      expect(check.about.checks.trim(), check.id).not.toBe("");
      expect(check.about.limits.trim(), check.id).not.toBe("");
    }
    for (const reference of [
      ...checks.flatMap((check) => check.about.references),
      ...reviews.flatMap((review) => review.references),
    ]) {
      expect(reference.href).toMatch(/^https:\/\/(www\.w3\.org\/WAI\/WCAG22\/|pdfa\.org\/)/);
      expect(reference.label.trim()).not.toBe("");
    }
    for (const review of reviews) expect(review.why.trim(), review.label).not.toBe("");
  });

  it("marks checks with nothing to look at as not applicable, not as passed or for review", () => {
    const checks = getChecks(minimalDocument);
    for (const id of [
      "image-alternatives",
      "image-files",
      "table-structure",
      "table-form-fields",
      "callouts",
      "field-labels",
      "unique-field-labels",
      "dropdown-options",
      "logo-alternative",
      "logo-file",
      "link-text",
      "alternative-text-quality",
    ]) {
      expect(statusOf(checks, id), id).toBe("not-applicable");
    }
    expect(statusOf(checks, "document-title")).toBe("pass");
    expect(statusOf(checks, "heading-order")).toBe("pass");
  });

  it("asks for a review when no block is marked as another language", () => {
    expect(statusOf(getChecks(minimalDocument), "language-of-parts")).toBe("review");
    const marked = {
      ...minimalDocument,
      blocks: minimalDocument.blocks.map((block, index) => (index === 0 ? { ...block, lang: "fr" } : block)),
    };
    expect(statusOf(getChecks(marked), "language-of-parts")).toBe("pass");
  });

  it("counts phrases marked with their own language", () => {
    const withPhrase = {
      ...minimalDocument,
      blocks: [
        {
          id: "p",
          type: "paragraph" as const,
          textContent: encodeRichText('<p>The motto is <span lang="la">carpe diem</span>.</p>'),
        },
      ],
    };
    const check = getChecks(withPhrase).find((item) => item.id === "language-of-parts");
    expect(check?.status).toBe("pass");
    expect(check?.detail).toMatch(/^1 phrase marked/);
    // A span that lost its language (an invalid tag) doesn't count.
    const unmarked = {
      ...withPhrase,
      blocks: [{ ...withPhrase.blocks[0], textContent: encodeRichText('<p><span lang="x y">a</span></p>') }],
    };
    expect(statusOf(getChecks(unmarked), "language-of-parts")).toBe("review");
  });

  it("still reports issues", () => {
    const untitled = { ...minimalDocument, title: " " };
    expect(statusOf(getChecks(untitled), "document-title")).toBe("issue");
    const skipped = {
      ...minimalDocument,
      blocks: [{ id: "h4", type: "heading" as const, headingLevel: "h4" as const, textContent: "Deep" }],
    };
    expect(statusOf(getChecks(skipped), "heading-order")).toBe("issue");
  });

  it("flags empty headings as issues", () => {
    const empty = {
      ...minimalDocument,
      blocks: [{ id: "h2", type: "heading" as const, headingLevel: "h2" as const, textContent: "  " }],
    };
    expect(statusOf(getChecks(empty), "heading-text")).toBe("issue");
    expect(statusOf(getChecks(minimalDocument), "heading-text")).toBe("pass");
  });

  it("asks for a review of vague link text and fails links with no text", () => {
    const withLink = (html: string) => ({
      ...minimalDocument,
      blocks: [{ id: "p", type: "paragraph" as const, textContent: encodeRichText(`<p>${html}</p>`) }],
    });
    expect(statusOf(getChecks(minimalDocument), "link-text")).toBe("not-applicable");
    expect(statusOf(getChecks(withLink('See the <a href="https://example.com">fee schedule</a>.')), "link-text")).toBe("pass");
    expect(statusOf(getChecks(withLink('For fees <a href="https://example.com">click here</a>.')), "link-text")).toBe("review");
    expect(statusOf(getChecks(withLink('<a href="https://example.com">Read more…</a>')), "link-text")).toBe("review");
    expect(
      statusOf(getChecks(withLink('<a href="https://example.com">https://example.com</a>')), "link-text"),
    ).toBe("review");
    expect(statusOf(getChecks(withLink('<a href="https://example.com"></a>')), "link-text")).toBe("issue");
  });

  it("recognizes vague link text", () => {
    for (const text of ["here", "Click here!", "READ MORE", "www.example.com", "mailto:a@example.com"]) {
      expect(isVagueLinkText(text), text).toBe(true);
    }
    for (const text of ["2025 fee schedule", "Contact the help desk", "Here is the policy"]) {
      expect(isVagueLinkText(text), text).toBe(false);
    }
  });

  it("recognizes alternative text that is a file name or a placeholder", () => {
    for (const text of ["IMG_2041.jpg", "logo.png", "image", "Photo.", "DSC 0042", "Image of a bridge", "a picture of the team"]) {
      expect(isWeakAlternativeText(text), text).toBe(true);
    }
    for (const text of ["", "Bar chart: enrollment rose 12% in 2025", "City of Springfield", "Imagery from the 2024 survey"]) {
      expect(isWeakAlternativeText(text), text).toBe(false);
    }
    expect(statusOf(getChecks(minimalDocument), "alternative-text-quality")).toBe("not-applicable");
    const placeholderLogo = { ...minimalDocument, logo: { src: "data:image/png;base64,AA==", altText: "logo", everyPage: false } };
    expect(statusOf(getChecks(placeholderLogo), "alternative-text-quality")).toBe("review");
  });

  it("adds the form field review only to documents with fields", () => {
    expect(getManualReviews(minimalDocument)).toEqual(BASE_MANUAL_REVIEWS);
    expect(getManualReviews(kitchenSinkDocument).length).toBe(BASE_MANUAL_REVIEWS.length + 1);
  });
});
