"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import {
  downloadBlob,
  fillTemplate,
  getTemplateFields,
  safeFilename,
} from "../lib/template-output";
import {
  buildReviewReport,
  fingerprint,
  reviewReportJson,
  reviewReportTemplate,
} from "../lib/review-report";
import {
  getDocumentDraft,
  getDocumentDraftSnapshot,
  subscribeDocumentDrafts,
} from "../lib/document-drafts";
import {
  createDocumentHref,
  NO_TEMPLATE_ID,
  NO_TEMPLATE_LABEL,
  oneOffDraftKey,
  readOneOffDraft,
  withLiteralBraces,
} from "../lib/one-off-documents";
import { findTemplate, useTemplateLibrary } from "./use-template";
import { composeDocumentBlocks } from "../lib/document-blocks";
import type { SavedDocumentDraft, Template } from "../types/template";
import { richTextPlainText } from "../lib/rich-text";
import { saveDocument } from "../lib/saved-documents";
import { generatePdf, PDF_GENERATION_FAILED } from "../lib/pdf-engine/client";
import {
  BASE_MANUAL_REVIEWS,
  getChecks,
  getManualReviews,
} from "../lib/accessibility-checks";
import CheckReferences from "./check-references";
import CheckResultList from "./check-result-list";
import ReviewReportPanel, { type ReportDownload } from "./review-report-panel";

export default function AccessibilityChecker({
  templateId: givenTemplateId,
  documentId,
}: {
  /** Missing for a document made without a template. */
  templateId?: string;
  documentId?: string;
}) {
  const { templates, storageError } = useTemplateLibrary();
  const isOneOff = Boolean(documentId && !givenTemplateId);
  const oneOffDraft = useSyncExternalStore(
    subscribeDocumentDrafts,
    () =>
      isOneOff && documentId
        ? getDocumentDraft(oneOffDraftKey(documentId), documentId)
        : undefined,
    () => undefined,
  );
  // A document made without a template stands in for its own template. Its
  // draft was saved with this same snapshot, so nothing counts as changed.
  const oneOff = readOneOffDraft(oneOffDraft);
  const templateId = isOneOff && documentId ? oneOffDraftKey(documentId) : givenTemplateId;
  const template = isOneOff ? (oneOff ?? undefined) : findTemplate(templates, templateId);
  const templateSnapshot = isOneOff
    ? (oneOffDraft?.templateSnapshot ?? "")
    : template
      ? JSON.stringify(template)
      : "";
  const getDraftSnapshot = useCallback(
    () =>
      getDocumentDraftSnapshot(
        templateId ?? "",
        templateSnapshot,
        template?.blocks ?? [],
        "resume",
        documentId,
      ),
    [documentId, template?.blocks, templateId, templateSnapshot],
  );
  const draftSnapshot = useSyncExternalStore(
    subscribeDocumentDrafts,
    getDraftSnapshot,
    () =>
      JSON.stringify({
        documentId: documentId ?? "",
        draft: null,
        error: false,
        resumeUnavailable: false,
        templateWasUpdated: false,
      }),
  );
  const restoredDraft = useMemo(
    () =>
      JSON.parse(draftSnapshot) as {
        documentId: string;
        draft: SavedDocumentDraft | null;
        error: boolean;
        resumeUnavailable: boolean;
        templateWasUpdated: boolean;
      },
    [draftSnapshot],
  );
  const draft = restoredDraft.draft;
  const hasFinalDraft = Boolean(
    template && draft && !restoredDraft.resumeUnavailable,
  );
  const documentTemplate = useMemo<Template | null>(
    () =>
      hasFinalDraft && template && draft
        ? {
            ...template,
            blocks: composeDocumentBlocks(draft),
          }
        : null,
    [draft, hasFinalDraft, template],
  );
  const fields = useMemo(
    () => (documentTemplate && !isOneOff ? getTemplateFields(documentTemplate) : []),
    [documentTemplate, isOneOff],
  );
  const completedTemplate = useMemo(
    () =>
      documentTemplate && draft
        ? isOneOff
          ? withLiteralBraces(documentTemplate)
          : fillTemplate(documentTemplate, draft.values)
        : null,
    [documentTemplate, draft, isOneOff],
  );
  const results = useMemo(
    () => (completedTemplate ? getChecks(completedTemplate) : null),
    [completedTemplate],
  );
  const manualReviews = useMemo(
    () =>
      completedTemplate
        ? getManualReviews(completedTemplate)
        : BASE_MANUAL_REVIEWS,
    [completedTemplate],
  );
  const [reviewed, setReviewed] = useState<Record<string, boolean>>({});
  const [reviewedDocumentSnapshot, setReviewedDocumentSnapshot] = useState<
    string | null
  >(null);
  const [pdfError, setPdfError] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const finalDocumentSnapshot = completedTemplate
    ? JSON.stringify(completedTemplate)
    : "";
  const resetManualReview = useCallback(() => {
    setReviewed({});
    setReviewedDocumentSnapshot(null);
  }, []);

  useEffect(() => {
    window.addEventListener("pagehide", resetManualReview);
    window.addEventListener("pageshow", resetManualReview);
    return () => {
      window.removeEventListener("pagehide", resetManualReview);
      window.removeEventListener("pageshow", resetManualReview);
    };
  }, [resetManualReview]);

  const checks = results ?? [];
  const passed = checks.filter((check) => check.status === "pass").length;
  const issues = checks.filter((check) => check.status === "issue").length;
  const applicable = checks.filter(
    (check) => check.status !== "not-applicable",
  ).length;
  const manualReviewComplete =
    reviewedDocumentSnapshot === finalDocumentSnapshot &&
    manualReviews.every((item) => reviewed[item.label]);
  const incomplete = fields.some(
    (field) => !richTextPlainText(draft?.values[field.key] ?? ""),
  );
  const editorHref =
    isOneOff && documentId
      ? createDocumentHref(documentId)
      : template && draft
      ? `/template-library/${encodeURIComponent(template.id)}?mode=resume&documentId=${encodeURIComponent(draft.documentId)}`
      : "/template-library";

  async function downloadTaggedPdf() {
    if (
      !completedTemplate ||
      incomplete ||
      issues > 0 ||
      !manualReviewComplete ||
      isGenerating
    )
      return;
    setIsGenerating(true);
    setPdfError("");
    try {
      let pdf: Blob;
      try {
        // Generated in this browser; the document is never uploaded.
        ({ blob: pdf } = await generatePdf(completedTemplate, {
          preview: false,
        }));
      } catch (error) {
        // Document issues arrive as one sentence list, as before.
        setPdfError(
          error instanceof Error ? error.message : PDF_GENERATION_FAILED,
        );
        return;
      }

      downloadBlob(pdf, safeFilename(completedTemplate.title, "pdf"));
      if (template && draft) {
        // Without a template, the library keeps the text exactly as typed, so
        // the document can be edited again from that copy alone.
        const finished = isOneOff ? template : completedTemplate;
        const savedToLibrary = saveDocument({
          id: draft.documentId,
          templateId: isOneOff ? NO_TEMPLATE_ID : draft.templateId,
          templateTitle: isOneOff ? "" : template.title,
          title: finished.title,
          language: finished.language,
          values: draft.values,
          document: finished,
        });
        if (!savedToLibrary) {
          setPdfError(
            "The PDF was downloaded, but it couldn’t be added to your Document Library.",
          );
        }
      }
    } catch {
      setPdfError(PDF_GENERATION_FAILED);
    } finally {
      setIsGenerating(false);
    }
  }

  /** The review as it stands now, complete or not. */
  async function createReviewReport(reviewer: {
    name: string;
    notes: string;
  }): Promise<ReportDownload> {
    if (!completedTemplate || !template || !draft || !results)
      throw new Error("There is no document to report on.");
    const sameDocument = reviewedDocumentSnapshot === finalDocumentSnapshot;
    const [documentFingerprint, templateFingerprint] = await Promise.all([
      fingerprint(completedTemplate),
      fingerprint(template),
    ]);
    const report = buildReviewReport({
      generatedAt: new Date(),
      reviewerName: reviewer.name,
      reviewerNotes: reviewer.notes,
      document: {
        id: draft.documentId,
        template: completedTemplate,
        fingerprint: documentFingerprint,
      },
      template: {
        id: isOneOff ? NO_TEMPLATE_ID : template.id,
        title: isOneOff ? NO_TEMPLATE_LABEL : template.title,
        fingerprint: templateFingerprint,
      },
      checks: results,
      manualReviews,
      confirmed: new Set(
        manualReviews
          .filter((item) => sameDocument && reviewed[item.label])
          .map((item) => item.label),
      ),
    });
    return {
      name: `${report.document.title} accessibility review`,
      json: reviewReportJson(report),
      template: reviewReportTemplate(report),
    };
  }

  if (!documentId) {
    return (
      <main className="workspace-page checker-page" id="main-content" tabIndex={-1}>
        <div className="workspace-heading">
          <div>
            <p className="eyebrow">FINAL DOCUMENT REVIEW</p>
            <h1>Check &amp; Export Your Document</h1>
            <p className="workspace-intro">
              Create or resume a document before running checks and downloading
              its tagged PDF.
            </p>
          </div>
          <div className="workspace-actions">
            <Link className="button button-primary" href="/create-document">
              Create a document <span aria-hidden="true">→</span>
            </Link>
            <Link className="button button-secondary" href="/template-library">
              Choose a template
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="workspace-page checker-page" id="main-content" tabIndex={-1}>
      <div className="workspace-heading">
        <div>
          <p className="eyebrow">FINAL DOCUMENT REVIEW</p>
          <h1>Check &amp; Export Your Document</h1>
          <p className="workspace-intro">
            These checks use your completed document, including its values and
            document-only edits.
          </p>
        </div>
        <Link className="button button-secondary" href={editorHref}>
          ← Edit this document
        </Link>
      </div>
      {storageError && (
        <p className="storage-alert" role="status">
          Saved template data couldn’t be read from this browser.
        </p>
      )}
      {restoredDraft.error && (
        <p className="storage-alert" role="status">
          Saved document data couldn’t be read from this browser.
        </p>
      )}

      {!template && !isOneOff ? (
        <section className="checker-results" aria-labelledby="results-title">
          <h2 id="results-title">Template Not Found</h2>
          <p>
            This template is not in your current browser library. Import its
            JSON template file to continue.
          </p>
          <Link className="button button-primary" href="/template-library">
            Go to template list <span aria-hidden="true">→</span>
          </Link>
        </section>
      ) : !hasFinalDraft ? (
        <section className="checker-results" aria-labelledby="results-title">
          <h2 id="results-title">Document Draft Not Found</h2>
          <p>
            Start or resume this document in the editor before checking it.
            {!isOneOff && " The template itself is not checked."}
          </p>
          <Link className="button button-primary" href={editorHref}>
            Open document editor <span aria-hidden="true">→</span>
          </Link>
        </section>
      ) : results && completedTemplate ? (
        <>
          <div className="checker-layout">
            <section
              className="checker-results"
              aria-labelledby="results-title"
            >
              <div className="checker-panel-heading">
                <div>
                  <span className="panel-step">AUTOMATED REVIEW</span>
                  <h2 id="results-title">Your Results</h2>
                </div>
                <span
                  className={`score-pill ${issues === 0 ? "score-good" : "score-needs-work"}`}
                >
                  {issues === 0
                    ? "No automatic issues"
                    : `${issues} ${issues === 1 ? "item" : "items"} to address`}
                </span>
              </div>
              <p className="result-summary" aria-live="polite">
                {passed} of {applicable} applicable checks passed
                {issues > 0
                  ? ` · ${issues} need attention`
                  : " · review the manual checks below"}
                .
              </p>
              <p className="check-list-note">
                “Passed” means your document meets the rule as this tool tests
                it, which is often only part of the requirement. Open “About
                this check” to see what each check can’t confirm and the
                standard it comes from.
              </p>
              <CheckResultList checks={checks} />
            </section>

            <aside
              className="manual-review-card"
              aria-labelledby="manual-review-title"
            >
              <span className="manual-review-icon" aria-hidden="true">
                ◎
              </span>
              <p className="panel-step">ALWAYS REVIEW BY HAND</p>
              <h2 id="manual-review-title">Some things need a human eye.</h2>
              <p>
                Automated checks can find common issues, but they can’t confirm
                that your document works for every reader.
              </p>
              <fieldset className="manual-review-list" disabled={!results}>
                <legend className="sr-only">Manual accessibility review</legend>
                {manualReviews.map((item) => (
                  <div className="manual-review-entry" key={item.label}>
                    <label className="manual-review-item">
                      <input
                        checked={
                          reviewedDocumentSnapshot === finalDocumentSnapshot &&
                          (reviewed[item.label] ?? false)
                        }
                        onChange={(event) => {
                          if (
                            reviewedDocumentSnapshot !== finalDocumentSnapshot
                          ) {
                            setReviewed({ [item.label]: event.target.checked });
                            setReviewedDocumentSnapshot(finalDocumentSnapshot);
                            return;
                          }
                          setReviewed((current) => ({
                            ...current,
                            [item.label]: event.target.checked,
                          }));
                        }}
                        type="checkbox"
                      />
                      <span>{item.label}</span>
                    </label>
                    <details className="disclosure check-about manual-review-about">
                      <summary>
                        Why this can’t be automated
                        <span className="sr-only">: {item.label}</span>
                      </summary>
                      <p>{item.why}</p>
                      <CheckReferences references={item.references} />
                    </details>
                  </div>
                ))}
              </fieldset>
              <p className="manual-review-note">
                Checking these items is your review record, not proof of
                conformance. Review the exported PDF with accessibility tools as
                well.
              </p>
            </aside>
          </div>

          <section
            className="pdf-export-status"
            aria-labelledby="pdf-export-title"
          >
            <span className="panel-step">PDF EXPORT</span>
            <h2 id="pdf-export-title">Download a Tagged PDF</h2>
            <p>
              The PDF is generated from this final document. Tagged structure
              does not guarantee WCAG conformance; review the downloaded PDF
              before sharing it.
            </p>
            <div className="workspace-actions">
              <button
                className="button button-primary"
                disabled={
                  issues > 0 ||
                  incomplete ||
                  !manualReviewComplete ||
                  isGenerating
                }
                onClick={() => void downloadTaggedPdf()}
                type="button"
              >
                {isGenerating
                  ? "Generating tagged PDF…"
                  : "Download tagged PDF"}
                {!isGenerating && <span aria-hidden="true">↓</span>}
              </button>
              <Link className="button button-secondary" href={editorHref}>
                Edit this document
              </Link>
            </div>
            {incomplete && (
              <p className="field-hint">
                Complete every document field in the editor before exporting.
              </p>
            )}
            {issues > 0 && (
              <p className="field-hint">
                Address all automated issues in the document before exporting.
              </p>
            )}
            {issues === 0 && !manualReviewComplete && (
              <p className="field-hint">
                Complete the manual review checklist to continue.
              </p>
            )}
            {pdfError && (
              <p className="pdf-error" role="alert">
                {pdfError}
              </p>
            )}
          </section>

          <ReviewReportPanel
            createReport={createReviewReport}
            notesHint="For example, the tools and screen readers you tested the PDF with."
          >
            Keep a record of this review. The PDF is a short overview: which
            checks passed, which manual checks you did, who reviewed, and when.
            The JSON file adds the full details, including what each check
            can’t confirm and the template’s fingerprint. Both record the
            review as it stands, complete or not. They’re made in this browser
            and aren’t saved here.
          </ReviewReportPanel>
        </>
      ) : (
        <p className="workspace-intro" role="status">
          Preparing your document checks…
        </p>
      )}
    </main>
  );
}
