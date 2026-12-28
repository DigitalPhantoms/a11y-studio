/**
 * The blocks of one document made from a template.
 *
 * A draft stores them in two parts: `blocks`, the ones that came from the
 * template, and `additions`, the ones added to this document, each with the
 * number of template blocks before it. The editor works on one list, so these
 * functions join the parts and split them again. A block belongs to the
 * template when the template has a block with its id.
 */
import type { SavedDocumentDraft, TemplateBlock } from "../types/template";

type DocumentParts = Pick<SavedDocumentDraft, "blocks" | "additions">;

/** The document's blocks in reading order. */
export function composeDocumentBlocks({ blocks, additions }: DocumentParts): TemplateBlock[] {
  return Array.from({ length: blocks.length + 1 }, (_, position) => [
    ...additions
      .filter((addition) => addition.position === position)
      .map((addition) => addition.block),
    ...(position < blocks.length ? [blocks[position]] : []),
  ]).flat();
}

/** Splits a document's list of blocks into the parts a draft stores. */
export function splitDocumentBlocks(
  documentBlocks: TemplateBlock[],
  templateBlocks: TemplateBlock[],
): DocumentParts {
  const templateIds = new Set(templateBlocks.map((block) => block.id));
  const parts: DocumentParts = { blocks: [], additions: [] };
  for (const block of documentBlocks) {
    if (templateIds.has(block.id)) parts.blocks.push(block);
    else parts.additions.push({ block, position: parts.blocks.length });
  }
  return parts;
}

/** Keeps every addition inside the document, so none is left out of it. */
function clampAdditions({ blocks, additions }: DocumentParts): DocumentParts {
  return {
    blocks,
    additions: additions.map((addition) => ({
      ...addition,
      position: Math.min(addition.position, blocks.length),
    })),
  };
}

/** The ids of the blocks in a stored template snapshot, or null if it can't be read. */
function snapshotBlockIds(templateSnapshot: string): string[] | null {
  try {
    const { blocks } = JSON.parse(templateSnapshot) as { blocks: TemplateBlock[] };
    return blocks.map((block) => block.id);
  } catch {
    return null;
  }
}

/**
 * A stored draft's blocks, brought up to date with its template.
 *
 * When the template has changed, its content replaces the document's copy. A
 * document whose template blocks were moved or removed keeps that arrangement:
 * removed blocks stay removed, and blocks new to the template go in after the
 * block they follow there.
 */
export function currentDocumentParts(
  draft: SavedDocumentDraft,
  templateSnapshot: string,
  templateBlocks: TemplateBlock[],
): DocumentParts {
  if (draft.templateSnapshot === templateSnapshot) return clampAdditions(draft);

  const oldIds = snapshotBlockIds(draft.templateSnapshot);
  const keptIds = draft.blocks.map((block) => block.id);
  const rearranged =
    oldIds !== null &&
    (oldIds.length !== keptIds.length || oldIds.some((id, index) => id !== keptIds[index]));
  if (!rearranged) {
    return clampAdditions({ blocks: templateBlocks, additions: draft.additions });
  }

  const fresh = new Map(templateBlocks.map((block) => [block.id, block]));
  const kept = new Set(keptIds);
  const removed = new Set(oldIds.filter((id) => !kept.has(id)));
  const list = composeDocumentBlocks(clampAdditions(draft)).flatMap((block) => {
    if (!kept.has(block.id)) return [block];
    const current = fresh.get(block.id);
    return current ? [current] : [];
  });

  let previousId: string | undefined;
  for (const block of templateBlocks) {
    if (removed.has(block.id)) continue;
    if (!kept.has(block.id)) {
      // Not found (nothing comes before it) is -1, which puts it first.
      list.splice(list.findIndex((item) => item.id === previousId) + 1, 0, block);
    }
    previousId = block.id;
  }
  return splitDocumentBlocks(list, templateBlocks);
}
