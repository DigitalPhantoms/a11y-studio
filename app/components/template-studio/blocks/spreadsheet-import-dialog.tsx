"use client";
import { useEffect, useId, useRef, useState } from "react";
import type { TableData, TableHeadings } from "../../../types/template";
import {
  parseSpreadsheet,
  SPREADSHEET_ACCEPT,
  SpreadsheetImportError,
  type ImportIssue,
  type ImportedTable,
} from "../../../lib/spreadsheet";
import { headerLayout } from "../../../lib/table-headers";

const PREVIEW_ROWS = 10;

type Props = {
  /** True when the current table already has content that an import would replace. */
  replacesContent: boolean;
  onImport: (table: TableData) => void;
  onClose: () => void;
};

type State =
  | { status: "idle" }
  | { status: "reading"; fileName: string }
  | { status: "error"; message: string }
  | { status: "ready"; fileName: string; sheets: ImportedTable[] };

export function SpreadsheetImportDialog({ replacesContent, onImport, onClose }: Props) {
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const requestRef = useRef(0);
  const openerRef = useRef<HTMLElement | null>(null);
  const [state, setState] = useState<State>({ status: "idle" });
  const [sheetIndex, setSheetIndex] = useState(0);
  const [caption, setCaption] = useState("");
  // null: follow the sheet's default (on for merged headings, off for a guess).
  const [grouped, setGrouped] = useState<boolean | null>(null);
  // null: follow the sheet's suggestion.
  const [headings, setHeadings] = useState<TableHeadings | null>(null);

  // Open as a modal so the browser traps focus and makes the page inert. Esc
  // closes it natively.
  //
  // Do not call dialog.close() from this effect's cleanup: React Strict Mode
  // (on by default in `next dev`) runs mount -> cleanup -> mount, and close()
  // fires a "close" event that would tell the parent to unmount the dialog
  // right after it opened. The dialog element is removed with the component,
  // which also takes it out of the top layer.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    // Remember who opened the dialog once; refs survive Strict Mode's remount.
    if (!openerRef.current && document.activeElement instanceof HTMLElement) {
      openerRef.current = document.activeElement;
    }
    if (!dialog.open) dialog.showModal();
  }, []);

  // Closes the dialog and hands focus back to the button that opened it. This
  // has to happen here, before the parent removes the dialog, because the
  // browser can't restore focus once the element is gone.
  const finish = (afterClose?: () => void) => {
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
    openerRef.current?.focus();
    afterClose?.();
  };

  const sheets = state.status === "ready" ? state.sheets : [];
  const chosen = sheets[sheetIndex];
  const chosenHeadings: TableHeadings = headings ?? chosen?.suggestedHeadings ?? "first-row";
  // Without first-row headings the top row is ordinary cells, read as they are, with no groups.
  const columnHeads = chosenHeadings !== "first-column";
  const choice = columnHeads ? chosen?.headingChoice : undefined;
  const useGroups = choice ? (grouped ?? choice.groupedByDefault) : false;
  const sheet = !columnHeads ? (chosen?.topRowAsData ?? chosen) : choice ? (useGroups ? choice.grouped : choice.plain) : chosen;
  // The table as it will be imported: "first-row" is the default, so it isn't written.
  const imported: TableData | undefined = sheet && {
    ...sheet.table,
    ...(chosenHeadings === "first-row" ? {} : { headings: chosenHeadings }),
  };

  const chooseSheet = (index: number) => {
    setSheetIndex(index);
    setGrouped(null);
    setHeadings(null);
    setCaption(sheets[index]?.table.caption ?? "");
  };

  async function onFile(file: File | undefined) {
    if (!file) return;
    const request = ++requestRef.current; // ignore results from an older pick
    setState({ status: "reading", fileName: file.name });
    try {
      const parsed = await parseSpreadsheet(file);
      if (request !== requestRef.current) return;
      setState({ status: "ready", fileName: file.name, sheets: parsed });
      setSheetIndex(0);
      setGrouped(null);
      setHeadings(null);
      setCaption(parsed[0].table.caption);
    } catch (error) {
      if (request !== requestRef.current) return;
      setState({
        status: "error",
        message:
          error instanceof SpreadsheetImportError
            ? error.message
            : "This file couldn't be read. Check that it is a valid CSV or .xlsx file.",
      });
    }
  }

  const fixed = sheet?.issues.filter((issue) => issue.severity === "fixed") ?? [];
  // Rows or columns left out of the import, shown on their own (they have codes, so not in `warnings`).
  const cuts = sheet?.issues.filter((issue) => issue.code === "rows-cut" || issue.code === "columns-cut") ?? [];
  // Caption notes follow the caption field as the user types.
  const typed = caption.trim();
  const captionNote: ImportIssue | undefined = !sheet
    ? undefined
    : typed === ""
      ? { severity: "warning", code: "caption-missing", message: "There is no caption yet. Add one that describes what the table shows." }
      : typed === sheet.table.caption
        ? sheet.issues.find((issue) => issue.code === "caption-draft")
        : undefined;
  const warnings = [
    ...(sheet?.issues.filter((issue) => issue.severity === "warning" && !issue.code) ?? []),
    ...(captionNote ? [captionNote] : []),
  ];
  // Without column headings the top row is shown as the first body row.
  const bodyRows = imported ? (columnHeads ? imported.rows : [imported.headers, ...imported.rows]) : [];
  const previewRows = bodyRows.slice(0, PREVIEW_ROWS);
  const rowHeads = chosenHeadings !== "first-row";

  return (
    <dialog
      ref={dialogRef}
      className="ss-import-dialog"
      aria-labelledby={`${id}-title`}
      onClose={() => {
        // Fires for Esc (and after finish()); keeps focus right and the parent in sync.
        openerRef.current?.focus();
        onClose();
      }}
    >
      <h2 id={`${id}-title`} className="ss-import-title">Import from Spreadsheet</h2>
      <p className="ss-import-intro">
        Choose a CSV or Excel (.xlsx) file. It is read in your browser and nothing is uploaded.
        {replacesContent ? " Importing replaces this table's caption, headings and rows." : ""}
      </p>

      <label className="field-label" htmlFor={`${id}-file`}>Spreadsheet file</label>
      <input
        id={`${id}-file`}
        type="file"
        className="ss-import-file"
        accept={SPREADSHEET_ACCEPT}
        aria-describedby={`${id}-status`}
        onChange={(event) => onFile(event.target.files?.[0])}
      />

      {/* Always mounted so screen readers announce changes. */}
      <div id={`${id}-status`} role="status" className="ss-import-status">
        {state.status === "reading" && `Reading ${state.fileName}…`}
        {state.status === "ready" &&
          `Read ${state.fileName}: ${sheets.length} ${sheets.length === 1 ? "sheet" : "sheets"} found.`}
      </div>
      {state.status === "error" && (
        <p role="alert" className="ss-import-error">{state.message}</p>
      )}

      {sheet && (
        <>
          {sheets.length > 1 && (
            <>
              <label className="field-label" htmlFor={`${id}-sheet`}>Sheet to import</label>
              <select
                className="text-input"
                id={`${id}-sheet`}
                value={sheetIndex}
                onChange={(event) => chooseSheet(Number(event.target.value))}
              >
                {sheets.map((s, i) => (
                  <option key={s.sheetName + i} value={i}>
                    {s.sheetName} ({s.table.headers.length} columns, {s.totalRows} rows)
                  </option>
                ))}
              </select>
            </>
          )}

          {cuts.length > 0 && (
            // Its own alert, so it can't be missed among the other notes.
            <div className="storage-alert ss-import-cut" role="alert">
              <h3 className="ss-import-heading">Not Everything Will Be Imported</h3>
              <ul>
                {cuts.map((issue) => (
                  <li key={issue.code}>{issue.message}</li>
                ))}
              </ul>
            </div>
          )}

          <label className="field-label" htmlFor={`${id}-caption`}>Table caption</label>
          <input
            className="text-input"
            id={`${id}-caption`}
            type="text"
            value={caption}
            onChange={(event) => setCaption(event.target.value)}
            aria-describedby={`${id}-caption-help`}
            placeholder="Describe what this table shows"
          />
          <p id={`${id}-caption-help`} className="ss-import-help">
            Screen reader users hear the caption first, so say what the table shows.
          </p>

          <fieldset className="table-headings-options" aria-describedby={`${id}-headings-help`}>
            <legend className="field-label">Headings</legend>
            {(
              [
                ["first-row", "First row"],
                ["first-column", "First column"],
                ["both", "First row and first column"],
              ] as Array<[TableHeadings, string]>
            ).map(([value, label]) => (
              <label key={value}>
                <input
                  type="radio"
                  name={`${id}-headings`}
                  value={value}
                  checked={chosenHeadings === value}
                  onChange={() => setHeadings(value)}
                />
                {label}
              </label>
            ))}
          </fieldset>
          <p id={`${id}-headings-help`} className="ss-import-help">
            {chosen?.suggestedHeadings === "both"
              ? "The first column labels each row of figures, so it is suggested as row headings as well as the first row."
              : "Choose which cells label the others. Row headings in the first column are read out with each cell in their row."}
          </p>

          {choice && (
            <div className="ss-import-choice">
              <input
                id={`${id}-grouped`}
                type="checkbox"
                checked={useGroups}
                onChange={(event) => setGrouped(event.target.checked)}
                aria-describedby={`${id}-grouped-help`}
              />
              <label htmlFor={`${id}-grouped`}>Use grouped column headings</label>
              <p id={`${id}-grouped-help`} className="ss-import-help">
                {choice.groupedByDefault
                  ? "The sheet has headings merged over several columns. Grouped, each column is read out with its group, such as “Q1 Jan”. Untick to make every column heading stand alone."
                  : "The first row looks like labels over several columns each, such as “Q1” over “Jan”, “Feb”, “Mar”. Tick to keep them as grouped headings instead of reading that row as column headings."}
              </p>
            </div>
          )}

          <h3 className="ss-import-heading">Issues Found</h3>
          {fixed.length === 0 && warnings.length === 0 && <p>No issues found.</p>}
          {warnings.length > 0 && (
            <>
              <h4 className="ss-import-subheading">Needs Your Review ({warnings.length})</h4>
              <IssueList issues={warnings} />
            </>
          )}
          {fixed.length > 0 && (
            <>
              <h4 className="ss-import-subheading">Fixed Automatically ({fixed.length})</h4>
              <IssueList issues={fixed} />
            </>
          )}

          <h3 className="ss-import-heading">Preview</h3>
          <div className="ss-import-preview" role="region" aria-label="Table preview" tabIndex={0}>
            <table>
              <caption>{caption || "(No caption)"}</caption>
              <PreviewHead table={imported!} />
              <tbody>
                {previewRows.map((row, r) => (
                  <tr key={r}>
                    {row.map((cell, c) =>
                      rowHeads && c === 0 ? (
                        <th key={c} scope="row">
                          {cell}
                        </th>
                      ) : (
                        <td key={c}>{cell}</td>
                      ),
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="ss-import-help">
            Showing {previewRows.length} of {bodyRows.length} rows to import.
          </p>
        </>
      )}

      <div className="ss-import-actions">
        <button type="button" className="button button-secondary button-small" onClick={() => finish(onClose)}>Cancel</button>
        <button
          type="button"
          className="button button-primary button-small"
          disabled={!imported}
          onClick={() => imported && finish(() => onImport({ ...imported, caption: caption.trim() }))}
        >
          Import table
        </button>
      </div>
    </dialog>
  );
}

function IssueList({ issues }: { issues: ImportedTable["issues"] }) {
  return (
    <ul className="ss-import-issues">
      {issues.map((issue, i) => (
        <li key={i}>
          {issue.message}
          {issue.location && <span className="ss-import-location"> ({issue.location})</span>}
        </li>
      ))}
    </ul>
  );
}
/** The preview's heading rows, grouped headings included, as real table markup. */
function PreviewHead({ table }: { table: TableData }) {
  const layout = headerLayout(table);
  const rows = Array.from({ length: layout.rowCount }, (_, r) => layout.cells.filter((cell) => cell.row === r));
  return (
    <thead>
      {rows.map((cells, r) => (
        <tr key={r}>
          {cells.map((cell) =>
            cell.blank ? (
              <td key={cell.col} colSpan={cell.colSpan} />
            ) : (
              <th
                key={cell.col}
                scope={cell.colSpan > 1 ? "colgroup" : "col"}
                colSpan={cell.colSpan > 1 ? cell.colSpan : undefined}
                rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
              >
                {cell.text}
              </th>
            ),
          )}
        </tr>
      ))}
    </thead>
  );
}
