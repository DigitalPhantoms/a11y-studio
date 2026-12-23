import type { BlockDefinition } from "./registry";

export const pageBreakBlock: BlockDefinition = {
  type: "page-break",
  label: "Page break",
  create: () => ({ id: crypto.randomUUID(), type: "page-break" }),
  summary: () => "",
  Editor: () => (
    <p className="page-break-editor-hint">
      The following content starts on a new page in the preview and PDF.
    </p>
  ),
};