"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import type { CheckResult, ManualReview } from "../lib/accessibility-checks";
import { getPdfAuditChecks, getPdfAuditManualReviews } from "../lib/pdf-audit/checks";
import {
  buildScreenReaderPreview,
  MAX_PREVIEW_NODES,
  onlyProblems,
  type PreviewNode,
  type ScreenReaderPreview,
} from "../lib/pdf-audit/preview";
import {
  MAX_AUDIT_FILE_BYTES,
  NOT_A_PDF,
  PdfAuditError,
  readPdfForAudit,
  TOO_LARGE,
  UNREADABLE,
  type AuditedPdf,
} from "../lib/pdf-audit/read";
import {
  auditReportJson,
  auditReportTemplate,
  buildAuditReport,
} from "../lib/pdf-audit/report";
import { fingerprintBytes } from "../lib/review-report";
import CheckReferences from "./check-references";
import CheckResultList from "./check-result-list";
import ReviewReportPanel, { type ReportDownload } from "./review-report-panel";
import { PreviewTree } from "./screen-reader-preview";

type AuditResult = {
  fileName: string;
  /** SHA-256 of the file, for the report. */
  fingerprint: string;
  pdf: AuditedPdf;
  checks: CheckResult[];
  manualReviews: ManualReview[];
  preview: ScreenReaderPreview;
};

/** The file's bytes. The browser can refuse, for example if the file has moved. */
async function readBytes(file: File) {
  try {
    return new Uint8Array(await file.arrayBuffer());
  } catch {
    throw new PdfAuditError(UNREADABLE);
  }
}

async function loadPdfjs() {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
  return pdfjs;
}

function PreviewPart({ nodes, label }: { nodes: PreviewNode[]; label: string }) {
  if (nodes.length === 0) return <p className="field-hint">Nothing to show.</p>;
  return <PreviewTree label={label} nodes={nodes} />;
}

export default function PdfAudit() {
  const [result, setResult] = useState<AuditResult | null>(null);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [problemsOnly, setProblemsOnly] = useState(false);
  // Labels of the manual items confirmed for this file. Never stored.
  const [confirmed, setConfirmed] = useState<ReadonlySet<string>>(new Set());
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // The last file handled. A choice made as the page starts can arrive twice.
  const handled = useRef<File | null>(null);
  // Only the latest file's audit is shown, if another is chosen mid-read.
  const run = useRef(0);

  // Take keyboard and screen reader users to the results once they're shown.
  useEffect(() => {
    if (result) resultsHeading.current?.focus();
  }, [result]);

  // The page is pre-rendered, so a file can be chosen before React listens for
  // it. Announce that choice again, or it would be shown but never read.
  useEffect(() => {
    const input = fileInput.current;
    if (input?.files?.length) input.dispatchEvent(new Event("change", { bubbles: true }));
  }, []);

  async function auditFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    if (!file || file === handled.current) return;
    handled.current = file;
    const id = (run.current += 1);
    setError("");
    setResult(null);
    setProblemsOnly(false);
    setConfirmed(new Set());
    if (file.size > MAX_AUDIT_FILE_BYTES) {
      setError(TOO_LARGE);
      return;
    }
    setBusy(true);
    setProgress("Opening the PDF…");
    try {
      // Read in this browser; the file is never uploaded.
      const bytes = await readBytes(file);
      // Before reading: pdf.js may take the bytes over.
      const fingerprint = await fingerprintBytes(bytes);
      const pdf = await readPdfForAudit(bytes, {
        pdfjs: await loadPdfjs(),
        onProgress: (message) => {
          if (run.current === id) setProgress(message);
        },
      });
      if (run.current !== id) return;
      setResult({
        fileName: file.name,
        fingerprint,
        pdf,
        checks: getPdfAuditChecks(pdf),
        manualReviews: getPdfAuditManualReviews(pdf),
        preview: buildScreenReaderPreview(pdf),
      });
      setProgress("");
    } catch (caught) {
      if (run.current !== id) return;
      setProgress("");
      const message = caught instanceof PdfAuditError ? caught.message : NOT_A_PDF;
      setError(message);
      // Browsers don't report the same file chosen twice, so let it be new.
      if (message === UNREADABLE) input.value = "";
    } finally {
      if (run.current === id) setBusy(false);
    }
  }

  function confirmItem(label: string, checked: boolean) {
    setConfirmed((current) => {
      const next = new Set(current);
      if (checked) next.add(label);
      else next.delete(label);
      return next;
    });
  }

  /** The audit as it stands now, complete or not. */
  async function createAuditReport(reviewer: {
    name: string;
    notes: string;
  }): Promise<ReportDownload> {
    if (!result) throw new Error("There is no audit to report on.");
    const report = buildAuditReport({
      ...result,
      generatedAt: new Date(),
      reviewerName: reviewer.name,
      reviewerNotes: reviewer.notes,
      confirmed,
    });
    return {
      name: `${result.fileName.replace(/\.pdf$/i, "")} accessibility audit`,
      json: auditReportJson(report),
      template: auditReportTemplate(report),
    };
  }

  const issues = result?.checks.filter((check) => check.status === "issue").length ?? 0;
  const applicable =
    result?.checks.filter((check) => check.status !== "not-applicable").length ?? 0;
  const passed = result?.checks.filter((check) => check.status === "pass").length ?? 0;
  const preview = result?.preview;
  const shown = (nodes: PreviewNode[]) => (problemsOnly ? onlyProblems(nodes) : nodes);

  return (
    <main className="workspace-page checker-page audit-page" id="main-content" tabIndex={-1}>
      <div className="workspace-heading">
        <div>
          <p className="eyebrow">PDF AUDIT</p>
          <h1>Audit an Existing PDF</h1>
          <p className="workspace-intro">
            Check a PDF made anywhere: its tags, image descriptions, language
            and title, with a text preview of what a screen reader would read.
          </p>
        </div>
      </div>

      <section className="audit-upload" aria-labelledby="audit-upload-title">
        <h2 id="audit-upload-title">Choose a PDF</h2>
        <label className="field-label" htmlFor="audit-file">
          PDF file
        </label>
        <input
          accept=".pdf,application/pdf"
          aria-describedby="audit-file-hint"
          className="text-input audit-file-input"
          disabled={busy}
          id="audit-file"
          onChange={(event) => void auditFile(event)}
          ref={fileInput}
          type="file"
        />
        <p className="field-hint" id="audit-file-hint">
          The file is read in this browser. It isn’t uploaded or saved. Up to 50
          MB; password-protected PDFs can’t be read.
        </p>
        <p className="audit-progress" role="status">
          {progress}
        </p>
        {error && (
          <p className="pdf-error" role="alert">
            {error}
          </p>
        )}
      </section>

      {result && preview && (
        <>
          <section className="audit-summary" aria-labelledby="audit-results-title">
            <h2 id="audit-results-title" ref={resultsHeading} tabIndex={-1}>
              Results for {result.fileName}
            </h2>
            <dl className="audit-facts">
              <div>
                <dt>Pages</dt>
                <dd>{result.pdf.pageCount}</dd>
              </div>
              <div>
                <dt>Title</dt>
                <dd>{result.pdf.title ?? "None"}</dd>
              </div>
              <div>
                <dt>Language</dt>
                <dd>{result.pdf.language ?? "None"}</dd>
              </div>
              <div>
                <dt>Tagged</dt>
                <dd>{preview.tagged ? "Yes" : "No"}</dd>
              </div>
              <div>
                <dt>Claims PDF/UA</dt>
                <dd>
                  {result.pdf.pdfUaPart ? `Yes, PDF/UA-${result.pdf.pdfUaPart}` : "No"}
                </dd>
              </div>
            </dl>
            {result.pdf.pdfUaPart && (
              <p className="field-hint">
                A PDF/UA claim is the file’s own statement, not proof. The
                checks below test it.
              </p>
            )}
          </section>

          <div className="checker-layout">
            <section className="checker-results" aria-labelledby="audit-checks-title">
              <div className="checker-panel-heading">
                <div>
                  <span className="panel-step">AUTOMATED REVIEW</span>
                  <h2 id="audit-checks-title">Automated Checks</h2>
                </div>
                <span className={`score-pill ${issues === 0 ? "score-good" : "score-needs-work"}`}>
                  {issues === 0
                    ? "No definite problems found"
                    : `${issues} ${issues === 1 ? "check" : "checks"} found problems`}
                </span>
              </div>
              <p className="result-summary">
                {passed} of {applicable} applicable checks passed
                {issues > 0 ? ` · ${issues} need attention` : ""}.
              </p>
              <p className="check-list-note">
                “Needs attention” means the file’s own data shows the problem.
                “Passed” means the file meets the rule as tested here, which is
                often only part of the requirement.
              </p>
              <CheckResultList checks={result.checks} />
            </section>

            <aside className="manual-review-card" aria-labelledby="audit-manual-title">
              <span className="manual-review-icon" aria-hidden="true">
                ◎
              </span>
              <p className="panel-step">ALWAYS REVIEW BY HAND</p>
              <h2 id="audit-manual-title">Still check these yourself.</h2>
              <fieldset className="manual-review-list">
                <legend className="sr-only">Manual accessibility review</legend>
                {result.manualReviews.map((item) => (
                  <div className="manual-review-entry" key={item.label}>
                    <label className="manual-review-item">
                      <input
                        checked={confirmed.has(item.label)}
                        onChange={(event) => confirmItem(item.label, event.target.checked)}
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
                conformance. They’re included in the review report.
              </p>
            </aside>
          </div>

          <section className="sr-preview" aria-labelledby="sr-preview-title">
            <span className="panel-step">SCREEN READER PREVIEW</span>
            <h2 id="sr-preview-title">What a Screen Reader Would Read</h2>
            <p>
              Each box is one tag, in the order a screen reader reads them. The
              colored strip shows the tag (H1 is a heading, P a paragraph, LI a
              list item, Figure an image), and the box shows the words read for
              it. Real screen readers and PDF readers differ, so this shows what
              the tags say, not exactly what every listener hears.
            </p>
            <p className="sr-preview-count">
              {preview.problemCount === 0
                ? "No definite problems in the preview."
                : `${preview.problemCount} definite ${preview.problemCount === 1 ? "problem" : "problems"}, marked “Problem”.`}
            </p>
            {preview.problemCount > 0 && (
              <label className="sr-preview-filter">
                <input
                  checked={problemsOnly}
                  onChange={(event) => setProblemsOnly(event.target.checked)}
                  type="checkbox"
                />{" "}
                Show only tags with problems
              </label>
            )}

            <h3>When the File Opens</h3>
            <PreviewPart label="When the file opens" nodes={shown(preview.opening)} />

            {preview.tagged ? (
              <>
                <h3>Reading Order</h3>
                <PreviewPart label="Reading order" nodes={shown(preview.nodes)} />
                {preview.truncated && (
                  <p className="field-hint">
                    Only the first {MAX_PREVIEW_NODES} tags are shown.
                  </p>
                )}
                {preview.outside.length > 0 && (
                  <>
                    <h3>Not in the Tags</h3>
                    <p className="field-hint">
                      Screen readers may skip this content or read it out of
                      order.
                    </p>
                    <PreviewPart label="Not in the tags" nodes={shown(preview.outside)} />
                  </>
                )}
              </>
            ) : (
              <>
                <h3>No Tags: The Page Text, Page by Page</h3>
                <p className="sr-problem">
                  <span aria-hidden="true">! </span>
                  <strong>Problem:</strong> This PDF has no tags. A screen reader
                  has to guess the reading order from the layout. Headings,
                  lists, tables and image descriptions aren’t announced, and
                  images are skipped.
                </p>
                <PreviewPart label="Page text" nodes={shown(preview.outside)} />
              </>
            )}
          </section>

          <ReviewReportPanel
            createReport={createAuditReport}
            notesHint="For example, the tools and screen readers you tested the PDF with."
          >
            Keep a record of this audit. The PDF is a short overview: which
            checks passed, which manual checks you did, who reviewed, and when.
            The JSON file adds the full details, including each problem with
            its page and what each check can’t confirm. Both record the audit
            as it stands, complete or not. They’re made in this browser and
            aren’t saved here.
          </ReviewReportPanel>
        </>
      )}
    </main>
  );
}
