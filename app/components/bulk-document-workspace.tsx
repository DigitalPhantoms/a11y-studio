"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  blankCsv,
  BULK_MAX_ROWS,
  bulkArchiveName,
  describeRows,
  prepareBulkRows,
  readBulkSheet,
  suggestMapping,
  summarizeProblems,
  type BulkRow,
  type BulkSheet,
  type ColumnMapping,
} from "../lib/bulk-documents";
import { getManualReviews } from "../lib/accessibility-checks";
import {
  generatePdf,
  PDF_ENGINE_UNAVAILABLE,
  PDF_GENERATION_FAILED,
  PdfIssuesError,
} from "../lib/pdf-engine/client";
import { saveDocument } from "../lib/saved-documents";
import { readSpreadsheet, SPREADSHEET_ACCEPT, SpreadsheetImportError } from "../lib/spreadsheet";
import { downloadTextFile, getTemplateFields, safeFilename } from "../lib/template-output";
import { ZipWriter } from "../lib/zip-writer";
import CheckReferences from "./check-references";
import { findTemplate, useTemplate, useTemplateLibrary } from "./use-template";

type LoadedFile = {
  /** Changes with every upload, so the manual review starts again. */
  id: string;
  fileName: string;
  sheets: BulkSheet[];
};

type RunResult = {
  made: number;
  failed: { rowNumber: number; message: string }[];
  cancelled: boolean;
  /** Set when stopped by an error that would fail every other row too. */
  stoppedBy?: string;
  libraryFailedAt?: number;
  savedToLibrary: number;
  archive?: { url: string; filename: string };
};

type RunState =
  | { status: "idle" }
  | { status: "running"; done: number; total: number }
  | { status: "finished"; result: RunResult };

function startDownload(url: string, filename: string) {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  startDownload(url, filename);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function BulkDocumentWorkspace({ templateId }: { templateId: string }) {
  const { isHydrated } = useTemplate();
  const { templates, storageError } = useTemplateLibrary();
  const template = findTemplate(templates, templateId);
  const templateSnapshot = template ? JSON.stringify(template) : "";
  const fields = useMemo(() => (template ? getTemplateFields(template) : []), [template]);

  const [loaded, setLoaded] = useState<LoadedFile | null>(null);
  const [loadError, setLoadError] = useState("");
  const [isReading, setIsReading] = useState(false);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [mappingOverrides, setMappingOverrides] = useState<ColumnMapping>({});
  const [reviewed, setReviewed] = useState<Record<string, boolean>>({});
  const [reviewedFor, setReviewedFor] = useState<string | null>(null);
  const [sampleRow, setSampleRow] = useState<number | null>(null);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [sampleError, setSampleError] = useState("");
  const [saveToLibrary, setSaveToLibrary] = useState(true);
  const [run, setRun] = useState<RunState>({ status: "idle" });
  const [announcement, setAnnouncement] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const archiveUrlRef = useRef<string | null>(null);

  const sheet = loaded?.sheets[Math.min(sheetIndex, loaded.sheets.length - 1)] ?? null;
  const suggested = useMemo(
    () => (sheet ? suggestMapping(sheet.columns, fields) : {}),
    [fields, sheet],
  );
  const mapping = useMemo<ColumnMapping>(() => {
    const merged: ColumnMapping = {};
    for (const field of fields) {
      merged[field.key] =
        field.key in mappingOverrides ? mappingOverrides[field.key] : (suggested[field.key] ?? null);
    }
    return merged;
  }, [fields, mappingOverrides, suggested]);
  const rows = useMemo<BulkRow[]>(
    () => (template && sheet ? prepareBulkRows(template, sheet, mapping) : []),
    [mapping, sheet, template],
  );
  const readyRows = useMemo(() => rows.filter((row) => row.problems.length === 0), [rows]);
  const problemSummary = useMemo(() => summarizeProblems(rows), [rows]);
  const manualReviews = useMemo(() => (template ? getManualReviews(template) : []), [template]);

  // The review is for this template and this upload. Changing either starts it again.
  const reviewKey = `${templateSnapshot}\n${loaded?.id ?? ""}`;
  const reviewComplete =
    reviewedFor === reviewKey && manualReviews.length > 0 && manualReviews.every((item) => reviewed[item.label]);
  const isRunning = run.status === "running";
  const effectiveSample =
    readyRows.find((row) => row.rowNumber === sampleRow) ?? readyRows[0] ?? null;

  // Stop the batch and free the last archive when leaving the page.
  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (archiveUrlRef.current) URL.revokeObjectURL(archiveUrlRef.current);
    },
    [],
  );

  // Warn before the tab is closed mid-batch: the PDFs made so far would be lost.
  useEffect(() => {
    if (!isRunning) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isRunning]);

  function clearArchive() {
    if (archiveUrlRef.current) URL.revokeObjectURL(archiveUrlRef.current);
    archiveUrlRef.current = null;
  }

  async function loadFile(file: File | undefined) {
    setLoadError("");
    if (!file) return;
    setIsReading(true);
    try {
      const raw = await readSpreadsheet(file);
      const sheets = raw.map(readBulkSheet).filter((item): item is BulkSheet => item !== null);
      if (sheets.length === 0 || sheets.every((item) => item.rows.length === 0)) {
        throw new SpreadsheetImportError(
          "This file has no rows to use. Put column headings in the first row and one document per row below them.",
        );
      }
      clearArchive();
      setLoaded({ id: window.crypto.randomUUID(), fileName: file.name, sheets });
      setSheetIndex(Math.max(0, sheets.findIndex((item) => item.rows.length > 0)));
      setMappingOverrides({});
      setSampleRow(null);
      setRun({ status: "idle" });
    } catch (error) {
      setLoadError(
        error instanceof SpreadsheetImportError
          ? error.message
          : "This file couldn’t be read. Save it as .csv or .xlsx and try again.",
      );
    } finally {
      setIsReading(false);
    }
  }

  function setReview(label: string, checked: boolean) {
    if (reviewedFor !== reviewKey) {
      setReviewed({ [label]: checked });
      setReviewedFor(reviewKey);
      return;
    }
    setReviewed((current) => ({ ...current, [label]: checked }));
  }

  async function downloadSample() {
    if (!effectiveSample || sampleBusy) return;
    setSampleBusy(true);
    setSampleError("");
    try {
      const { blob } = await generatePdf(effectiveSample.document, { preview: false });
      downloadBlob(blob, effectiveSample.filename);
    } catch (error) {
      setSampleError(error instanceof Error ? error.message : PDF_GENERATION_FAILED);
    } finally {
      setSampleBusy(false);
    }
  }

  async function generateAll() {
    if (!template || !reviewComplete || readyRows.length === 0 || isRunning) return;
    clearArchive();
    const controller = new AbortController();
    abortRef.current = controller;
    const batch = readyRows;
    const zip = new ZipWriter();
    const result: RunResult = { made: 0, failed: [], cancelled: false, savedToLibrary: 0 };
    let libraryWorks = saveToLibrary;

    setRun({ status: "running", done: 0, total: batch.length });
    setAnnouncement(`Generating ${batch.length} ${batch.length === 1 ? "document" : "documents"}.`);

    for (const [index, row] of batch.entries()) {
      if (controller.signal.aborted) break;
      try {
        const { blob } = await generatePdf(row.document, { preview: false, signal: controller.signal });
        zip.add(row.filename, new Uint8Array(await blob.arrayBuffer()));
        result.made++;
        if (libraryWorks) {
          libraryWorks = saveDocument({
            id: window.crypto.randomUUID(),
            templateId: template.id,
            templateTitle: template.title,
            title: row.document.title,
            language: row.document.language,
            values: row.values,
            document: row.document,
          });
          if (libraryWorks) result.savedToLibrary++;
          else result.libraryFailedAt = row.rowNumber;
        }
      } catch (error) {
        if (controller.signal.aborted) break;
        if (error instanceof PdfIssuesError) {
          result.failed.push({ rowNumber: row.rowNumber, message: error.issues.join(" ") });
        } else if (error instanceof Error && error.message === PDF_ENGINE_UNAVAILABLE) {
          // Every later row would fail the same way.
          result.stoppedBy = error.message;
          break;
        } else {
          result.failed.push({ rowNumber: row.rowNumber, message: PDF_GENERATION_FAILED });
        }
      }
      setRun({ status: "running", done: index + 1, total: batch.length });
    }

    result.cancelled = controller.signal.aborted;
    abortRef.current = null;
    if (zip.size > 0) {
      const filename = bulkArchiveName(template);
      const blob = zip.toBlob();
      const url = URL.createObjectURL(blob);
      // Kept (not revoked) so "Download the .zip again" works.
      archiveUrlRef.current = url;
      result.archive = { url, filename };
      startDownload(url, filename);
    }
    setRun({ status: "finished", result });
    setAnnouncement(
      result.cancelled
        ? `Stopped. ${result.made} ${result.made === 1 ? "document was" : "documents were"} made.`
        : `Finished. ${result.made} of ${batch.length} documents were made.`,
    );
  }

  if (!isHydrated) {
    return (
      <main className="workspace-page" id="main-content" tabIndex={-1}>
        <p className="workspace-intro" role="status">
          Loading your template…
        </p>
      </main>
    );
  }

  if (!template) {
    return (
      <main className="workspace-page" id="main-content" tabIndex={-1}>
        <div className="workspace-heading">
          <div>
            <p className="eyebrow">MANY DOCUMENTS FROM ONE TEMPLATE</p>
            <h1>Template Not Found</h1>
            <p className="workspace-intro">
              This template is not in your current browser library. Import its JSON template file to continue.
            </p>
          </div>
          <Link className="button button-primary" href="/template-library">
            Go to Template Library <span aria-hidden="true">→</span>
          </Link>
        </div>
        {storageError && (
          <p className="storage-alert" role="status">
            Saved template data couldn’t be read from this browser.
          </p>
        )}
      </main>
    );
  }

  const templateTitle = template.title || "Untitled template";
  const runResult = run.status === "finished" ? run.result : null;

  return (
    <main className="workspace-page bulk-page" id="main-content" tabIndex={-1}>
      <div className="workspace-heading">
        <div>
          <p className="eyebrow">MANY DOCUMENTS FROM ONE TEMPLATE</p>
          <h1>Generate Documents from a Spreadsheet</h1>
          <p className="workspace-intro">
            Each row of your spreadsheet becomes one tagged PDF of “{templateTitle}”. Everything happens in this
            browser; your data is not uploaded.
          </p>
        </div>
        <Link className="button button-secondary" href="/template-library">
          ← Template Library
        </Link>
      </div>

      {storageError && (
        <p className="storage-alert" role="status">
          Saved template data couldn’t be read from this browser.
        </p>
      )}

      {fields.length === 0 ? (
        <section className="editor-panel bulk-step" aria-labelledby="bulk-no-fields">
          <h2 id="bulk-no-fields">This Template Has No Fields to Fill</h2>
          <p className="field-hint">
            Every row would make the same document. Add placeholders such as {"{{client_name}}"} to the template, then
            come back.
          </p>
        </section>
      ) : (
        <>
          <section className="editor-panel bulk-step" aria-labelledby="bulk-upload-title">
            <span className="panel-step">STEP 1</span>
            <h2 id="bulk-upload-title">Upload Your Data</h2>
            <p className="field-hint">
              Put column headings in the first row and one document per row below them. Name each column after a
              field. This template’s fields are:
            </p>
            <ul className="bulk-field-list">
              {fields.map((field) => (
                <li key={field.key}>
                  <code>{field.key}</code>
                </li>
              ))}
            </ul>
            <div className="workspace-actions bulk-upload-actions">
              <button
                className="button button-secondary button-small"
                onClick={() =>
                  downloadTextFile(safeFilename(`${templateTitle} data`, "csv"), blankCsv(fields), "text/csv")
                }
                type="button"
              >
                Download a blank CSV with these columns
              </button>
            </div>
            <label className="field-label" htmlFor="bulk-file">
              Spreadsheet (.csv or .xlsx)
            </label>
            <input
              accept={SPREADSHEET_ACCEPT}
              aria-describedby="bulk-file-hint"
              className="text-input bulk-file-input"
              disabled={isRunning}
              id="bulk-file"
              onChange={(event) => void loadFile(event.target.files?.[0])}
              type="file"
            />
            <p className="field-hint" id="bulk-file-hint">
              Up to {BULK_MAX_ROWS} rows at a time.
            </p>
            {isReading && (
              <p className="field-hint" role="status">
                Reading the file…
              </p>
            )}
            {loadError && (
              <p className="storage-alert bulk-alert" role="alert">
                {loadError}
              </p>
            )}
          </section>

          {loaded && sheet && (
            <>
              <section className="editor-panel bulk-step" aria-labelledby="bulk-mapping-title">
                <span className="panel-step">STEP 2</span>
                <h2 id="bulk-mapping-title">Match Columns to Fields</h2>
                <p className="field-hint">
                  From {loaded.fileName}. Columns with the same name as a field are matched for you.
                </p>
                {loaded.sheets.length > 1 && (
                  <>
                    <label className="field-label" htmlFor="bulk-sheet">
                      Sheet
                    </label>
                    <select
                      className="text-input bulk-select"
                      disabled={isRunning}
                      id="bulk-sheet"
                      onChange={(event) => {
                        setSheetIndex(Number(event.target.value));
                        setMappingOverrides({});
                        setSampleRow(null);
                      }}
                      value={sheetIndex}
                    >
                      {loaded.sheets.map((item, index) => (
                        <option key={`${item.name}-${index}`} value={index}>
                          {item.name} ({item.rows.length} {item.rows.length === 1 ? "row" : "rows"})
                        </option>
                      ))}
                    </select>
                  </>
                )}
                {sheet.rowsLeftOut > 0 && (
                  <p className="storage-alert bulk-alert" role="status">
                    This sheet has {sheet.rows.length + sheet.rowsLeftOut} rows. Only the first {BULK_MAX_ROWS} are
                    used; put the other {sheet.rowsLeftOut} in a second file.
                  </p>
                )}
                <div className="bulk-mapping">
                  {fields.map((field) => (
                    <div key={field.key}>
                      <label className="field-label" htmlFor={`bulk-map-${field.key}`}>
                        {field.label}
                      </label>
                      <select
                        className="text-input bulk-select"
                        disabled={isRunning}
                        id={`bulk-map-${field.key}`}
                        onChange={(event) =>
                          setMappingOverrides((current) => ({
                            ...current,
                            [field.key]: event.target.value === "" ? null : Number(event.target.value),
                          }))
                        }
                        value={mapping[field.key] ?? ""}
                      >
                        <option value="">Not in the spreadsheet</option>
                        {sheet.columns.map((column, index) => (
                          <option key={`${column}-${index}`} value={index}>
                            {column}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </section>

              <section className="editor-panel bulk-step" aria-labelledby="bulk-rows-title">
                <span className="panel-step">STEP 3</span>
                <h2 id="bulk-rows-title">Check the Rows</h2>
                <p className="result-summary" aria-live="polite">
                  {readyRows.length} of {rows.length} {rows.length === 1 ? "row is" : "rows are"} ready.
                  {rows.length > readyRows.length &&
                    ` ${rows.length - readyRows.length} need attention and will be skipped.`}
                </p>
                {problemSummary.length > 0 && (
                  <div className="storage-alert bulk-alert">
                    <p className="bulk-alert-heading">Fix these in your spreadsheet or template, then upload again:</p>
                    <ul>
                      {problemSummary.map(({ problem, rowNumbers }) => (
                        <li key={problem}>
                          {describeRows(rowNumbers)}: {problem}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="bulk-table-wrap" tabIndex={0} role="region" aria-labelledby="bulk-rows-caption">
                  <table className="bulk-table">
                    <caption id="bulk-rows-caption">Documents to generate, one per spreadsheet row</caption>
                    <thead>
                      <tr>
                        <th scope="col">Row</th>
                        <th scope="col">Document title</th>
                        <th scope="col">File name</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.rowNumber}>
                          <th scope="row">{row.rowNumber}</th>
                          <td>{row.title || "No title"}</td>
                          <td>{row.problems.length === 0 ? row.filename : "—"}</td>
                          <td>
                            {row.problems.length === 0 ? (
                              <span className="status-label status-pass">Ready</span>
                            ) : (
                              <>
                                <span className="status-label status-issue">Needs attention</span>
                                <ul className="bulk-row-problems">
                                  {row.problems.map((problem) => (
                                    <li key={problem}>{problem}</li>
                                  ))}
                                </ul>
                              </>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="editor-panel bulk-step" aria-labelledby="bulk-review-title">
                <span className="panel-step">STEP 4</span>
                <h2 id="bulk-review-title">Review the Template Once</h2>
                <p className="field-hint">
                  Each document is checked automatically. The checks below can’t be automated, and you do them once
                  for the whole batch, so look at a sample document first. Because every document comes from the same
                  template, one careful review covers the layout of them all; values that vary, such as long names,
                  are worth spot-checking in a second sample.
                </p>
                <div className="workspace-actions bulk-sample">
                  {readyRows.length > 1 && (
                    <div>
                      <label className="field-label" htmlFor="bulk-sample-row">
                        Sample row
                      </label>
                      <select
                        className="text-input bulk-select"
                        id="bulk-sample-row"
                        onChange={(event) => setSampleRow(Number(event.target.value))}
                        value={effectiveSample?.rowNumber ?? ""}
                      >
                        {readyRows.map((row) => (
                          <option key={row.rowNumber} value={row.rowNumber}>
                            Row {row.rowNumber}: {row.title || "No title"}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <button
                    className="button button-secondary"
                    disabled={!effectiveSample || sampleBusy}
                    onClick={() => void downloadSample()}
                    type="button"
                  >
                    {sampleBusy ? "Generating sample…" : "Download sample PDF"}
                  </button>
                </div>
                {!effectiveSample && (
                  <p className="field-hint">No row is ready yet, so there is no sample to download.</p>
                )}
                {sampleError && (
                  <p className="pdf-error" role="alert">
                    {sampleError}
                  </p>
                )}
                <fieldset className="manual-review-list bulk-review-list" disabled={isRunning}>
                  <legend className="sr-only">Manual accessibility review for every document</legend>
                  {manualReviews.map((item) => (
                    <div className="manual-review-entry" key={item.label}>
                      <label className="manual-review-item">
                        <input
                          checked={reviewedFor === reviewKey && (reviewed[item.label] ?? false)}
                          onChange={(event) => setReview(item.label, event.target.checked)}
                          type="checkbox"
                        />
                        <span>{item.label}</span>
                      </label>
                      <details className="disclosure check-about bulk-review-about">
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
                <p className="field-hint">
                  Checking these items is your review record, not proof of conformance. Uploading a new file starts
                  the review again.
                </p>
              </section>

              <section className="pdf-export-status bulk-step" aria-labelledby="bulk-generate-title">
                <span className="panel-step">STEP 5</span>
                <h2 id="bulk-generate-title">Generate the Documents</h2>
                <p>
                  Makes a tagged PDF for each ready row and downloads them together in one .zip file. This takes about
                  a second a document; keep this tab open until it finishes.
                </p>
                <label className="manual-review-item bulk-library-option">
                  <input
                    checked={saveToLibrary}
                    disabled={isRunning}
                    onChange={(event) => setSaveToLibrary(event.target.checked)}
                    type="checkbox"
                  />
                  <span>Also add each document to my Document Library</span>
                </label>
                <p className="field-hint bulk-library-hint">
                  The library is stored in this browser and has limited space, so large batches or documents with
                  images may not all fit.
                </p>
                <div className="workspace-actions">
                  <button
                    className="button button-primary"
                    disabled={!reviewComplete || readyRows.length === 0 || isRunning}
                    onClick={() => void generateAll()}
                    type="button"
                  >
                    {isRunning
                      ? "Generating…"
                      : `Generate ${readyRows.length} ${readyRows.length === 1 ? "PDF" : "PDFs"}`}
                    {!isRunning && <span aria-hidden="true">↓</span>}
                  </button>
                  {isRunning && (
                    <button className="button button-secondary" onClick={() => abortRef.current?.abort()} type="button">
                      Stop
                    </button>
                  )}
                </div>
                {readyRows.length === 0 ? (
                  <p className="field-hint">Fix the rows above so at least one is ready.</p>
                ) : (
                  !reviewComplete && <p className="field-hint">Complete the review in step 4 to continue.</p>
                )}

                {run.status === "running" && (
                  <div className="bulk-progress">
                    <label htmlFor="bulk-progress">
                      Generated {run.done} of {run.total}
                    </label>
                    <progress id="bulk-progress" max={run.total} value={run.done} />
                  </div>
                )}

                {runResult && (
                  <div className="bulk-result">
                    <p>
                      {runResult.cancelled ? "Stopped. " : ""}
                      {runResult.made} {runResult.made === 1 ? "document was" : "documents were"} made
                      {runResult.archive ? " and downloaded." : "."}
                    </p>
                    {runResult.archive && (
                      <a
                        className="button button-secondary button-small"
                        download={runResult.archive.filename}
                        href={runResult.archive.url}
                      >
                        Download the .zip again
                      </a>
                    )}
                    {saveToLibrary && runResult.made > 0 && (
                      <p>
                        {runResult.savedToLibrary} {runResult.savedToLibrary === 1 ? "was" : "were"} added to your{" "}
                        <Link href="/doc-library">Document Library</Link>.
                      </p>
                    )}
                    {runResult.libraryFailedAt !== undefined && (
                      <p className="pdf-error">
                        The Document Library ran out of space at row {runResult.libraryFailedAt}. Every PDF is still in
                        the .zip; later documents weren’t added to the library.
                      </p>
                    )}
                    {runResult.stoppedBy && <p className="pdf-error">{runResult.stoppedBy}</p>}
                    {runResult.failed.length > 0 && (
                      <div className="pdf-error">
                        <p>These rows couldn’t be made:</p>
                        <ul>
                          {runResult.failed.map((failure) => (
                            <li key={failure.rowNumber}>
                              Row {failure.rowNumber}: {failure.message}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
                <p className="sr-only" aria-live="polite" role="status">
                  {announcement}
                </p>
              </section>
            </>
          )}
        </>
      )}
    </main>
  );
}
