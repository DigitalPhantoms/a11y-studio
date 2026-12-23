"use client";
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { createPortal, flushSync } from "react-dom";
import { DragDropContext, Draggable, Droppable, type BeforeCapture, type DropResult } from "@hello-pangea/dnd";
import { richTextPlainText } from "../../../lib/rich-text";
import {
  getCellFieldType,
  getFillableGrid,
  setCellField,
  withFillableGrid,
  type TableFieldType,
} from "../../../lib/table-fields";
import {
  appendGroupColumn,
  hasColumnHeadings,
  hasRowHeadings,
  mergeGroup,
  MAX_HEADER_GROUP_ROWS,
  normalizeHeaderGroups,
  removeGroupColumn,
  splitGroup,
  tableHeadings,
  withHeaderGroups,
} from "../../../lib/table-headers";
import { moveTableColumn, moveTableRow } from "../../../lib/table-edit";
import type { TableData, TableHeaderGroup, TableHeadings, TemplateBlock } from "../../../types/template";
import { RichTextEditor } from "./rich-text";
import BlockStyleToolbar from "../block-style-toolbar";
import BlockLanguage from "../block-language";
import { SpreadsheetImportDialog } from "./spreadsheet-import-dialog";
import { followColumns, lockedStyle, measureDrag, placeDragged, type DragFrame } from "./table-drag";

type Props = {
  blockId: string;
  /** The table block itself, so its PDF layout (size, spacing, alignment) can sit in the caption toolbar. */
  block?: TemplateBlock;
  onBlockChange?: (updates: Partial<TemplateBlock>) => void;
  idPrefix: string;
  table: TableData;
  onChange: (table: TableData) => void;
  onClose: () => void;
};

/**
 * Everything about editing a table, in one wide dialog: caption, spreadsheet
 * import, column headings, and the cell grid with each cell's form field options.
 *
 * Opened and closed the same way as the spreadsheet import dialog. Do not call
 * dialog.close() from the effect cleanup: React Strict Mode (on by default in
 * `next dev`) runs mount -> cleanup -> mount, and the resulting "close" event
 * would unmount the dialog right after it opened.
 */
export function TableEditorDialog({ blockId, block, onBlockChange, idPrefix, table, onChange, onClose }: Props) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const [importing, setImporting] = useState(false);
  const [moveAnnouncement, setMoveAnnouncement] = useState("");
  const bodyRef = useRef<HTMLDivElement>(null);
  const cellsRef = useRef<HTMLDivElement>(null);
  const dragFrame = useRef<DragFrame | null>(null);
  /** Stops the cells following a dragged column and puts them back. */
  const releaseColumns = useRef<(() => void) | null>(null);
  const headRowRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!openerRef.current && document.activeElement instanceof HTMLElement) {
      openerRef.current = document.activeElement;
    }
    if (!dialog.open) dialog.showModal();
  }, []);

  // Closes first, then hands focus back to the button that opened the dialog:
  // the browser can't restore focus once the parent has removed the element.
  const finish = () => {
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
    openerRef.current?.focus();
    onClose();
  };

  const p = `${idPrefix}table-`;
  const set = (patch: Partial<TableData>) => onChange({ ...table, ...patch });
  const hasContent =
    richTextPlainText(table.caption).trim() !== "" ||
    table.rows.some((row) => row.some((cell) => richTextPlainText(cell).trim() !== ""));
  const columnHeads = hasColumnHeadings(table);
  const rowHeads = hasRowHeadings(table);
  const headingText = (col: number) =>
    (columnHeads && richTextPlainText(table.headers[col] ?? "").trim()) || `column ${col + 1}`;
  // What each top-row cell is: a column heading, the top row's own heading, or an ordinary cell.
  const topCellName = (col: number) =>
    columnHeads ? `Column heading ${col + 1}` : rowHeads && col === 0 ? "Top row heading" : `Top row, column ${col + 1}`;
  const headingClass = (heading: boolean) => (heading ? "table-editor-heading-cell" : undefined);
  const gridStyle = { "--table-cols": table.headers.length } as CSSProperties;
  // Blank rows stay while editing, so a row just added doesn't vanish; the PDF skips them.
  const groups = normalizeHeaderGroups(table.headerGroups, table.headers.length, { keepBlankRows: true }) ?? [];
  const setGroups = (next: TableHeaderGroup[][]) => onChange(withHeaderGroups(table, next, { keepBlankRows: true }));
  const columnRange = (start: number, span: number) =>
    span === 1 ? `column ${start + 1}` : `columns ${start + 1} to ${start + span}`;

  const columns = table.headers.length;
  const moveColumn = (from: number, to: number) => {
    if (to < 0 || to >= columns || from === to) return;
    onChange(moveTableColumn(table, from, to));
    setMoveAnnouncement(`Moved column ${headingText(from)} to position ${to + 1} of ${columns}.`);
  };
  const moveRow = (from: number, to: number) => {
    if (to < 0 || to >= table.rows.length || from === to) return;
    onChange(moveTableRow(table, from, to));
    setMoveAnnouncement(`Moved row ${from + 1} to position ${to + 1} of ${table.rows.length}.`);
  };
  // Measured before the item is lifted out of the page flow.
  const onBeforeCapture = ({ draggableId }: BeforeCapture) => {
    const root = cellsRef.current;
    const scroller = bodyRef.current;
    const item = root?.querySelector<HTMLElement>(`[data-rfd-draggable-id="${CSS.escape(draggableId)}"]`);
    const headerPrefix = `${blockId}-header-`;
    const isColumn = draggableId.startsWith(headerPrefix);
    // A column's drop area reaches down over the cells, not just the heading
    // row, so a drag that drifts down still moves the column. The library
    // measures the area by its margin box, so the heading row grows with
    // padding and the rows below are pulled up by the same amount instead.
    const headRow = headRowRef.current;
    const below = headRow?.nextElementSibling as HTMLElement | null;
    if (isColumn && headRow && below && root) {
      const extra = Math.max(0, root.getBoundingClientRect().bottom - headRow.getBoundingClientRect().bottom);
      headRow.style.paddingBottom = `${extra}px`;
      below.style.marginTop = `${-extra}px`;
    }
    dragFrame.current =
      item && scroller
        ? measureDrag(
            draggableId,
            isColumn ? "column" : "row",
            isColumn ? Number(draggableId.slice(headerPrefix.length)) : -1,
            item,
            scroller,
            root,
          )
        : null;
    releaseColumns.current?.();
    releaseColumns.current =
      isColumn && dragFrame.current && headRow && root && scroller
        ? followColumns(dragFrame.current, headRow, root, scroller)
        : null;
  };
  const frameFor = (id: string, dragging: boolean) =>
    dragging && dragFrame.current?.id === id ? dragFrame.current : null;
  // The library scrolls the dialog when a drag nears its edge. Only along the
  // drag (a column scrolls sideways, a row up and down): scrolling across it
  // would carry the drop target away from the pointer. The item keeps up.
  const onBodyScroll = () => {
    const frame = dragFrame.current;
    const scroller = bodyRef.current;
    if (!frame || !scroller) return;
    if (frame.kind === "column" && scroller.scrollTop !== frame.scroll.top) scroller.scrollTop = frame.scroll.top;
    if (frame.kind === "row" && scroller.scrollLeft !== frame.scroll.left) scroller.scrollLeft = frame.scroll.left;
    const item = cellsRef.current?.querySelector<HTMLElement>(`[data-rfd-draggable-id="${CSS.escape(frame.id)}"]`);
    if (!item) return;
    const placed = placeDragged(frame, frame.raw, bodyRef.current);
    item.style.transform = placed.transform;
    item.style.clipPath = placed.clipPath;
  };
  const onDragEnd = ({ source, destination }: DropResult) => {
    dragFrame.current = null;
    const headRow = headRowRef.current;
    if (headRow) {
      headRow.style.paddingBottom = "";
      const below = headRow.nextElementSibling as HTMLElement | null;
      if (below) below.style.marginTop = "";
    }
    const releaseCells = releaseColumns.current ?? (() => {});
    releaseColumns.current = null;
    if (!destination || destination.droppableId !== source.droppableId || destination.index === source.index) {
      releaseCells();
      return;
    }
    if (source.droppableId === `${blockId}-columns`) {
      // The new order is rendered first and the cells put back in the same
      // task, so no frame shows the new headings over cells still offset.
      flushSync(() => moveColumn(source.index, destination.index));
      releaseCells();
    } else moveRow(source.index, destination.index);
  };

  // Rendered at the body: the editor sits inside the block list, and any
  // scrolling ancestor there would count as a second scroll container for the
  // drag library, which does not support nesting.
  // Rendered at the body: the editor sits inside the block list, and any
  // scrolling ancestor there would count as a second scroll container for the
  // drag library, which does not support nesting.
  return createPortal(
    <>
      <dialog
        ref={dialogRef}
        className="table-editor-dialog"
        aria-labelledby={`${titleId}-title`}
        onClose={() => {
          // Fires for Esc as well as finish(); keeps focus and the parent in sync.
          openerRef.current?.focus();
          onClose();
        }}
      >
        <div className="table-editor-dialog-header">
          <h2 id={`${titleId}-title`} className="table-editor-dialog-title">Edit Table</h2>
          <button type="button" className="button button-primary button-small" onClick={finish}>
            Done
          </button>
        </div>

        <div className="table-editor-dialog-body" ref={bodyRef} onScroll={onBodyScroll}>
          <div className="table-editor-fields">
            <button className="add-block-button" onClick={() => setImporting(true)} type="button">
              Import from spreadsheet
            </button>

            <label className="field-label" htmlFor={`${p}caption-${blockId}`}>Table caption</label>
            <RichTextEditor
              id={`${p}caption-${blockId}`}
              value={table.caption}
              onChange={(caption) => set({ caption })}
              placeholder="Describe what this table shows"
              {...(block && onBlockChange
                ? {
                    toolbarExtrasLabel: "Table layout (whole table)",
                    toolbarExtras: (
                      <BlockStyleToolbar block={block} idPrefix={idPrefix} onChange={onBlockChange} />
                    ),
                  }
                : {})}
            />

            {block && onBlockChange && (
              <div style={{ marginBottom: 16 }}>
                <BlockLanguage block={block} idPrefix={p} onChange={onBlockChange} />
              </div>
            )}

            <fieldset className="table-headings-options">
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
                    name={`${p}headings-${blockId}`}
                    value={value}
                    checked={tableHeadings(table) === value}
                    onChange={() => {
                      const { headings: _old, ...rest } = table;
                      onChange(value === "first-row" ? rest : { ...rest, headings: value });
                    }}
                  />
                  {label}
                </label>
              ))}
            </fieldset>

            {/* Closed by default, so the table starts near the top of the dialog. */}
            <details className="disclosure table-editor-help">
              <summary>How to edit this table</summary>
              <p className="table-fillable-help">
                {tableHeadings(table) === "first-row"
                  ? "Column headings are in the first row."
                  : tableHeadings(table) === "first-column"
                    ? "Each row’s heading is in the first column; the first row holds ordinary cells."
                    : "Column headings are in the first row, and each row’s heading is in the first column."}{" "}
                Shaded cells are headings. Tick “Fillable” in a cell’s toolbar to turn it into a
                form field, then choose a text field or a checkbox. Each cell picks its own type, so one
                table can have both. Text in the cell is shown beside a checkbox, or above a text field.
              </p>
              {columnHeads && (
                <p className="table-fillable-help">
                  To put a shared heading over several columns (“Q1” over “Jan”, “Feb”, “Mar”), add a heading
                  group row and use “Merge left” or “Merge right” to widen a group. Leave a group blank where
                  columns have no group; their own heading then fills that space.
                </p>
              )}
              <p className="table-fillable-help">
                To reorder, drag a column or row by its handle (
                <span aria-hidden="true">⠿</span>
                <span className="sr-only">the reorder button</span>). With a keyboard, focus the handle and
                press Space, use the arrow keys, then press Space to drop or Escape to cancel. The arrow
                buttons beside each handle move it one place at a time. A column moved inside a group joins
                that group.
              </p>
            </details>
            <div aria-live="polite" className="sr-only" role="status">
              {moveAnnouncement}
            </div>

            <div className="table-editor-rows" role="group" aria-label="Table cells" ref={cellsRef}>
              {(columnHeads ? groups : []).map((cells, r) => {
                let start = 0;
                return (
                  <div
                    className="table-editor-row table-editor-grid-row table-editor-group-row"
                    key={`${blockId}-group-${r}`}
                    style={gridStyle}
                  >
                    {cells.map((cell, i) => {
                      const from = start;
                      start += cell.span;
                      const where = `heading group row ${r + 1}, ${columnRange(from, cell.span)}`;
                      // The editor's name is its placeholder, so it says where the group sits.
                      const name = `Group ${groups.length > 1 ? `row ${r + 1} ` : ""}over ${columnRange(from, cell.span)}`;
                      const cellId = `${p}group-${blockId}-${r}-${i}`;
                      return (
                        <div key={`${blockId}-group-${r}-${from}`} style={{ gridColumn: `span ${cell.span}` }}>
                          <label className="sr-only" htmlFor={cellId}>
                            {name}
                          </label>
                          <RichTextEditor
                            id={cellId}
                            inline
                            value={cell.text}
                            onChange={(text) =>
                              setGroups(groups.map((row, ri) => (ri === r ? row.map((g, gi) => (gi === i ? { ...g, text } : g)) : row)))
                            }
                            placeholder={name}
                            toolbarExtrasLabel={`Group options, ${where}`}
                            toolbarExtras={
                              <>
                                <button
                                  type="button"
                                  className="rich-text-tool"
                                  aria-label={`Merge left: ${where}`}
                                  disabled={i === 0}
                                  onClick={() => setGroups(mergeGroup(groups, r, i, "left"))}
                                >
                                  Merge left
                                </button>
                                <button
                                  type="button"
                                  className="rich-text-tool"
                                  aria-label={`Merge right: ${where}`}
                                  disabled={i === cells.length - 1}
                                  onClick={() => setGroups(mergeGroup(groups, r, i, "right"))}
                                >
                                  Merge right
                                </button>
                                <button
                                  type="button"
                                  className="rich-text-tool"
                                  aria-label={`Split ${where} into single columns`}
                                  disabled={cell.span <= 1}
                                  onClick={() => setGroups(splitGroup(groups, r, i))}
                                >
                                  Split
                                </button>
                              </>
                            }
                          />
                        </div>
                      );
                    })}
                    <button
                      aria-label={`Remove group row ${r + 1}`}
                      className="remove-block"
                      onClick={() => setGroups(groups.filter((_, ri) => ri !== r))}
                      type="button"
                    >
                      Remove group row
                    </button>
                  </div>
                );
              })}

              <DragDropContext
                dragHandleUsageInstructions="Press Space to start moving. Use the arrow keys to move, Space to drop, or Escape to cancel."
                enableDefaultSensors
                onBeforeCapture={onBeforeCapture}
                onDragEnd={onDragEnd}
              >
                <Droppable droppableId={`${blockId}-columns`} type="column" direction="horizontal">
                  {(dropProvided) => (
                    <div
                      ref={(element) => {
                        dropProvided.innerRef(element);
                        headRowRef.current = element;
                      }}
                      {...dropProvided.droppableProps}
                      className="table-editor-row table-editor-grid-row table-editor-head-row"
                      style={gridStyle}
                    >
                      {table.headers.map((header, col) => (
                        <Draggable
                          key={`${blockId}-header-${col}`}
                          draggableId={`${blockId}-header-${col}`}
                          index={col}
                          disableInteractiveElementBlocking
                        >
                          {(dragProvided, snapshot) => {
                            const id = `${blockId}-header-${col}`;
                            const style = lockedStyle(
                              dragProvided.draggableProps.style,
                              "column",
                              frameFor(id, snapshot.isDragging),
                              bodyRef.current,
                            );
                            return (
                            <div
                              ref={dragProvided.innerRef}
                              {...dragProvided.draggableProps}
                              style={style}
                              className={
                                [snapshot.isDragging && "table-editor-dragging", headingClass(columnHeads || (rowHeads && col === 0))]
                                  .filter(Boolean)
                                  .join(" ") || undefined
                              }
                            >
                              <label className="sr-only" htmlFor={`${p}header-${blockId}-${col}`}>
                                {topCellName(col)}
                              </label>
                              <RichTextEditor
                                id={`${p}header-${blockId}-${col}`}
                                inline
                                value={header}
                                onChange={(v) => set({ headers: table.headers.map((h, i) => (i === col ? v : h)) })}
                                placeholder={topCellName(col)}
                              />
                              <div className="table-editor-move-controls">
                                <button
                                  {...dragProvided.dragHandleProps}
                                  aria-label={`Reorder column ${col + 1}`}
                                  title="Drag to reorder"
                                  className="reorder-handle"
                                  type="button"
                                >
                                  <span aria-hidden="true">⠿</span>
                                </button>
                                <button
                                  aria-label={`Move column ${col + 1} left`}
                                  title="Move left"
                                  className="reorder-button"
                                  disabled={col === 0}
                                  onClick={() => moveColumn(col, col - 1)}
                                  type="button"
                                >
                                  <span aria-hidden="true">←</span>
                                </button>
                                <button
                                  aria-label={`Move column ${col + 1} right`}
                                  title="Move right"
                                  className="reorder-button"
                                  disabled={col === columns - 1}
                                  onClick={() => moveColumn(col, col + 1)}
                                  type="button"
                                >
                                  <span aria-hidden="true">→</span>
                                </button>
                                <button
                                  aria-label={`Remove column ${col + 1}`}
                                  className="remove-block table-editor-remove-column"
                                  disabled={columns <= 1}
                                  onClick={() =>
                                    onChange(
                                      withFillableGrid(
                                        withHeaderGroups(
                                          {
                                            ...table,
                                            headers: table.headers.filter((_, i) => i !== col),
                                            rows: table.rows.map((row) => row.filter((_, i) => i !== col)),
                                          },
                                          removeGroupColumn(groups, col),
                                          { keepBlankRows: true },
                                        ),
                                        getFillableGrid(table).map((row) => row.filter((_, i) => i !== col)),
                                      ),
                                    )
                                  }
                                  type="button"
                                >
                                  Remove column
                                </button>
                              </div>
                            </div>
                            );
                          }}
                        </Draggable>
                      ))}
                      {dropProvided.placeholder}
                      <div aria-hidden="true" />
                    </div>
                  )}
                </Droppable>

                <Droppable droppableId={`${blockId}-rows`} type="row">
                  {(dropProvided) => (
                    <div ref={dropProvided.innerRef} {...dropProvided.droppableProps}>
                      {table.rows.map((row, r) => (
                        <Draggable
                          key={`${blockId}-row-${r}`}
                          draggableId={`${blockId}-row-${r}`}
                          index={r}
                          disableInteractiveElementBlocking
                        >
                          {(dragProvided, snapshot) => (
                            <div
                              ref={dragProvided.innerRef}
                              {...dragProvided.draggableProps}
                              className={`table-editor-row table-editor-grid-row${snapshot.isDragging ? " table-editor-dragging" : ""}`}
                              style={{
                                ...gridStyle,
                                ...lockedStyle(
                                  dragProvided.draggableProps.style,
                                  "row",
                                  frameFor(`${blockId}-row-${r}`, snapshot.isDragging),
                                  bodyRef.current,
                                ),
                              }}
                            >
                              {table.headers.map((_, col) => {
                                const cellType = getCellFieldType(table, r, col);
                                const rowHeading = rowHeads && col === 0;
                                const cellName = rowHeading ? `Row ${r + 1} heading` : `Row ${r + 1}, Column ${col + 1}`;
                                return (
                                  <div
                                    key={`${blockId}-cell-${r}-${col}`}
                                    data-table-col={col}
                                    className={headingClass(rowHeading)}
                                  >
                                    <label className="sr-only" htmlFor={`${p}cell-${blockId}-${r}-${col}`}>
                                      {cellName}
                                    </label>
                                    <RichTextEditor
                                      id={`${p}cell-${blockId}-${r}-${col}`}
                                      inline
                                      value={row[col] ?? ""}
                                      onChange={(v) =>
                                        set({
                                          rows: table.rows.map((cur, ri) =>
                                            ri === r ? cur.map((cell, ci) => (ci === col ? v : cell)) : cur,
                                          ),
                                        })
                                      }
                                      placeholder={cellName}
                                      toolbarExtrasLabel={
                                        rowHeading ? `Row ${r + 1} heading` : `Form field options, row ${r + 1}, ${headingText(col)}`
                                      }
                                      toolbarExtras={
                                        rowHeading ? (
                                          // A heading is never a form field. Same height as the field options beside it.
                                          <span className="table-row-heading-note">Row heading, not fillable</span>
                                        ) : (
                                        <>
                                          <label
                                            className="optional-document-toggle table-fillable-toggle"
                                            htmlFor={`${p}cell-fillable-${blockId}-${r}-${col}`}
                                          >
                                            <input
                                              id={`${p}cell-fillable-${blockId}-${r}-${col}`}
                                              type="checkbox"
                                              checked={cellType !== null}
                                              onChange={(event) =>
                                                onChange(setCellField(table, r, col, event.target.checked ? "text" : false))
                                              }
                                            />
                                            <span>Fillable</span>
                                          </label>
                                          {/* Always shown so every cell's toolbar is the same height; off until Fillable is ticked. */}
                                          <label className="sr-only" htmlFor={`${p}cell-type-${blockId}-${r}-${col}`}>
                                            Field type
                                          </label>
                                          <select
                                            id={`${p}cell-type-${blockId}-${r}-${col}`}
                                            className="level-select table-fillable-type"
                                            disabled={!cellType}
                                            value={cellType ?? "text"}
                                            onChange={(event) =>
                                              onChange(setCellField(table, r, col, event.target.value as TableFieldType))
                                            }
                                          >
                                            <option value="text">Text field</option>
                                            <option value="checkbox">Checkbox</option>
                                          </select>
                                        </>
                                        )
                                      }
                                    />
                                  </div>
                                );
                              })}
                              <div className="table-editor-row-controls">
                                <div className="table-editor-move-controls">
                                  <button
                                    {...dragProvided.dragHandleProps}
                                    aria-label={`Reorder row ${r + 1}`}
                                    title="Drag to reorder"
                                    className="reorder-handle"
                                    type="button"
                                  >
                                    <span aria-hidden="true">⠿</span>
                                  </button>
                                  <button
                                    aria-label={`Move row ${r + 1} up`}
                                    title="Move up"
                                    className="reorder-button"
                                    disabled={r === 0}
                                    onClick={() => moveRow(r, r - 1)}
                                    type="button"
                                  >
                                    <span aria-hidden="true">↑</span>
                                  </button>
                                  <button
                                    aria-label={`Move row ${r + 1} down`}
                                    title="Move down"
                                    className="reorder-button"
                                    disabled={r === table.rows.length - 1}
                                    onClick={() => moveRow(r, r + 1)}
                                    type="button"
                                  >
                                    <span aria-hidden="true">↓</span>
                                  </button>
                                </div>
                                <button
                                  aria-label={`Remove row ${r + 1}`}
                                  className="remove-block"
                                  onClick={() =>
                                    onChange(
                                      withFillableGrid(
                                        { ...table, rows: table.rows.filter((_, i) => i !== r) },
                                        getFillableGrid(table).filter((_, i) => i !== r),
                                      ),
                                    )
                                  }
                                  type="button"
                                >
                                  Remove row
                                </button>
                              </div>
                            </div>
                          )}
                        </Draggable>
                      ))}
                      {dropProvided.placeholder}
                    </div>
                  )}
                </Droppable>
              </DragDropContext>
            </div>

            <div className="table-editor-add-buttons">
              <button
                className="add-block-button"
                onClick={() =>
                  onChange(
                    withFillableGrid(
                      { ...table, rows: [...table.rows, table.headers.map(() => "")] },
                      [...getFillableGrid(table), table.headers.map(() => false as const)],
                    ),
                  )
                }
                type="button"
              >
                <span aria-hidden="true">+</span> Add row
              </button>
              <button
                className="add-block-button"
                onClick={() =>
                  onChange(
                    withFillableGrid(
                      withHeaderGroups(
                        {
                          ...table,
                          headers: [...table.headers, `Column ${table.headers.length + 1}`],
                          rows: table.rows.map((row) => [...row, ""]),
                        },
                        appendGroupColumn(groups),
                        { keepBlankRows: true },
                      ),
                      getFillableGrid(table).map((row) => [...row, false as const]),
                    ),
                  )
                }
                type="button"
              >
                <span aria-hidden="true">+</span> Add column
              </button>
              {columnHeads && (
                <button
                  className="add-block-button"
                  disabled={groups.length >= MAX_HEADER_GROUP_ROWS}
                  onClick={() => setGroups([table.headers.map(() => ({ text: "", span: 1 })), ...groups])}
                  type="button"
                >
                  <span aria-hidden="true">+</span> Add heading group row
                </button>
              )}
            </div>
          </div>
        </div>
      </dialog>

      {importing && (
        <SpreadsheetImportDialog
          replacesContent={hasContent}
          onClose={() => setImporting(false)}
          onImport={(tableData) => {
            onChange(tableData);
            setImporting(false);
          }}
        />
      )}
    </>,
    document.body,
  );
}