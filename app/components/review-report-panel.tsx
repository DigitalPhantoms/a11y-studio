"use client";

import { useRef, useState, type ReactNode } from "react";
import { generatePdf } from "../lib/pdf-engine/client";
import { downloadBlob, downloadTextFile, safeFilename } from "../lib/template-output";
import type { Template } from "../types/template";

export type ReportDownload = {
  /** What the file is named after. */
  name: string;
  json: string;
  /** The report as a document, for the PDF engine. */
  template: Template;
};

/**
 * Downloads a review report as a tagged PDF or as JSON. Asks who reviewed;
 * the name and notes are kept on this page only, never stored.
 */
export default function ReviewReportPanel({
  children,
  notesHint,
  createReport,
}: {
  /** What the report records. */
  children: ReactNode;
  notesHint: string;
  /** The review as it stands now. */
  createReport(reviewer: { name: string; notes: string }): Promise<ReportDownload>;
}) {
  const [reviewerName, setReviewerName] = useState("");
  const [reviewerNotes, setReviewerNotes] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);

  async function downloadReport(format: "pdf" | "json") {
    if (busy) return;
    setError("");
    setStatus("");
    // A report has to say who reviewed.
    if (!reviewerName.trim()) {
      setError("Enter the reviewer’s name to create the report.");
      nameInput.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const report = await createReport({ name: reviewerName, notes: reviewerNotes });
      const filename = safeFilename(report.name, format);
      if (format === "json") {
        downloadTextFile(filename, report.json, "application/json;charset=utf-8");
      } else {
        // Made by the same in-browser engine as documents; never uploaded.
        const { blob } = await generatePdf(report.template, { preview: false });
        downloadBlob(blob, filename);
      }
      setStatus(`Review report downloaded as ${format === "pdf" ? "a PDF" : "JSON"}.`);
    } catch {
      setError("The review report could not be created. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="pdf-export-status review-report-panel"
      aria-labelledby="review-report-title"
    >
      <span className="panel-step">REVIEW RECORD</span>
      <h2 id="review-report-title">Download an Optional Review Report</h2>
      <p>{children}</p>
      <label className="field-label" htmlFor="reviewer-name">
        Reviewer name (required)
      </label>
      <input
        aria-describedby={error ? "review-report-error" : undefined}
        aria-invalid={Boolean(error && !reviewerName.trim())}
        autoComplete="name"
        className="text-input"
        id="reviewer-name"
        onChange={(event) => setReviewerName(event.target.value)}
        ref={nameInput}
        required
        value={reviewerName}
      />
      <label className="field-label" htmlFor="reviewer-notes">
        Notes (optional)
      </label>
      <textarea
        aria-describedby="reviewer-notes-hint"
        className="text-input"
        id="reviewer-notes"
        onChange={(event) => setReviewerNotes(event.target.value)}
        rows={3}
        value={reviewerNotes}
      />
      <p className="field-hint" id="reviewer-notes-hint">
        {notesHint}
      </p>
      <div className="workspace-actions">
        <button
          className="button button-secondary"
          disabled={busy}
          onClick={() => void downloadReport("pdf")}
          type="button"
        >
          Download report (PDF)
        </button>
        <button
          className="button button-secondary"
          disabled={busy}
          onClick={() => void downloadReport("json")}
          type="button"
        >
          Download report (JSON)
        </button>
      </div>
      <p className="sr-only" role="status">
        {busy ? "Creating the review report…" : status}
      </p>
      {error && (
        <p className="pdf-error" id="review-report-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
