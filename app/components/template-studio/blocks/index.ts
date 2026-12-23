import type { BlockType, TemplateBlock } from "../../../types/template";
import type { BlockDefinition } from "./registry";
import { richTextPlainText } from "../../../lib/rich-text";
import { pageBreakBlock } from "./page-break";
import { paragraphBlock } from "./paragraph";
import { headingBlock } from "./heading";
import { listBlock } from "./list";
import { columnsBlock } from "./columns";
import { tableBlock } from "./table";
import { imageBlock } from "./image";
import { calloutBlock } from "./callout";
import { formFieldBlock } from "./form-field";
import { tocBlock } from "./toc";
import { dividerBlock } from "./divider";

export const BLOCKS: Partial<Record<BlockType, BlockDefinition>> = {
  heading: headingBlock,
  paragraph: paragraphBlock,
  list: listBlock,
  columns: columnsBlock,
  table: tableBlock,
  image: imageBlock,
  "page-break": pageBreakBlock,
  callout: calloutBlock,
  "form-field": formFieldBlock,
  toc: tocBlock,
  divider: dividerBlock,
};

export function getBlockDefinition(type: BlockType): BlockDefinition {
  return BLOCKS[type] ?? paragraphBlock; // safe fallback for legacy types
}

export function describeBlock(block: TemplateBlock) {
  const def = getBlockDefinition(block.type);
  const summary = def.summary(block).trim();
  const label = `${def.label}${summary ? `: ${summary}` : ""}`;
  return label.length > 48 ? `${label.slice(0, 45)}…` : label;
}

/** What a closed block's row shows: the block's own words, or what is still missing. */
export function blockText(block: TemplateBlock) {
  const plain = (values: Array<string | undefined>) =>
    values
      .map((value) => richTextPlainText(value ?? "").trim())
      .filter(Boolean)
      .join(" · ");
  const text = (() => {
    switch (block.type) {
      case "list":
        return plain(block.listData?.items ?? []);
      case "columns":
        return plain(block.columns?.map((column) => column.content) ?? []);
      case "callout":
        return plain([block.calloutData?.title, block.calloutData?.content]);
      case "image":
        return plain([block.imageData?.caption, block.imageData?.altText]) || "No alternative text yet";
      case "table":
        return plain([block.tableData?.caption]) || "No caption yet";
      case "form-field":
        return block.fieldData?.label.trim() || "No label yet";
      case "page-break":
        return "The next block starts a new page";
      case "divider":
        return "Decorative line";
      default:
        return getBlockDefinition(block.type).summary(block).trim();
    }
  })();
  return text.length > 160 ? `${text.slice(0, 157)}…` : text || "Empty";
}

export const ADDABLE_BLOCK_TYPES: BlockType[] = [
  "heading", "paragraph", "list", "columns", "image", "table", "page-break", "divider", "toc",
];