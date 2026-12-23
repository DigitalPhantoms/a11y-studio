import type { BlockDefinition } from "./registry";

// A purely decorative horizontal line. It has no content or settings. In the
// exported PDF it is drawn as an artifact, so it is not part of the tag tree
// and assistive technology never encounters it.
function DividerEditor() {
  return (
    <p className="field-hint">
      Adds a decorative horizontal line. It is skipped by screen readers and
      marked as an artifact in the PDF, so use a heading to mark a new section.
    </p>
  );
}

export const dividerBlock: BlockDefinition = {
  type: "divider",
  label: "Divider",
  create: () => ({ id: globalThis.crypto.randomUUID(), type: "divider" }),
  summary: () => "",
  Editor: DividerEditor,
};
