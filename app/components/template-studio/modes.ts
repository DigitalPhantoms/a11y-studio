import type { BlockType, Template } from "../../types/template";
import { starterTemplate } from "../use-template";
import { BLOCKS } from "./blocks";

// Every block the editor can add, in palette order.
const PALETTE_GROUPS: Array<{ label: string; types: BlockType[] }> = [
  { label: "Text", types: ["heading", "paragraph", "list", "callout", "columns"] },
  { label: "Media and data", types: ["image", "table", "form-field"] },
  { label: "Page", types: ["page-break", "divider", "toc"] },
];

/** The palette's groups, with only the types that are registered in BLOCKS. */
export function getPaletteGroups() {
  return PALETTE_GROUPS.map(({ label, types }) => ({
    label,
    types: types.filter((type) => BLOCKS[type]),
  }));
}

export function createStarterTemplate(): Template {
  return {
    ...starterTemplate,
    id: window.crypto.randomUUID(),
    title: "New document template",
    logoEnabled: false,
    logo: undefined,
  };
}