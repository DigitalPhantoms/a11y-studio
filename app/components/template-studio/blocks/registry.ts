import type { ComponentType } from "react";
import type { BlockType, TemplateBlock } from "../../../types/template";

export interface BlockEditorProps {
  block: TemplateBlock;
  idPrefix: string; // "" in builder, "document-" in fill mode (prevents duplicate DOM ids)
  onChange: (updates: Partial<TemplateBlock>) => void;
}

export interface BlockDefinition {
  type: BlockType;
  label: string;
  create: () => TemplateBlock;
  summary: (b: TemplateBlock) => string;
  Editor: ComponentType<BlockEditorProps>;
}
