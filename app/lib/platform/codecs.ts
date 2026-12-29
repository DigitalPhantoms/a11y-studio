/**
 * How each cached store maps to remote records, and back.
 *
 * | Cache key                       | Record kind | Record id   | Data                    |
 * | ------------------------------- | ----------- | ----------- | ----------------------- |
 * | a11y-studio-library-v1 .draft   | builder     | "draft"     | Template                |
 * | a11y-studio-library-v1 .templates[] | template | template.id | Template                |
 * | a11y-studio-document-drafts-v1  | drafts      | templateId  | TemplateDocumentDrafts  |
 * | a11y-studio-documents-v1        | document    | document.id | SavedDocument           |
 *
 * A document made without a template has a drafts record of its own, under
 * "one-off-" and its document id (see one-off-documents.ts).
 *
 * One record per template, per template's drafts and per saved document, so
 * two devices editing different items never overwrite each other. The stores
 * validate everything they read, so data that comes back from a server is
 * checked like data in localStorage or an imported file.
 */
import { CACHE_KEYS, type CacheKey } from "./local-cache";
import type { RecordKind } from "./types";

export type LocalRecord = { kind: RecordKind; id: string; data: unknown };

/** `kind:id`, the key the sync engine tracks records by. */
export function recordKey(kind: RecordKind, id: string) {
  return `${kind}:${id}`;
}

export interface CacheCodec {
  key: CacheKey;
  kinds: readonly RecordKind[];
  /** The records in the cached value, or null when it cannot be read (then nothing is synced). */
  split(raw: string | null): Map<string, LocalRecord> | null;
  /** The cached value with `upserts` written and `removals` taken out. */
  merge(raw: string | null, upserts: LocalRecord[], removals: LocalRecord[]): string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasId(value: unknown): value is { id: string } {
  return isRecord(value) && typeof value.id === "string";
}

function parse(raw: string | null): unknown {
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Applies upserts and removals to a list of items with ids, keeping the
 * current order. New items go first (the lists are newest first).
 */
function mergeList<T extends { id: string }>(items: T[], upserts: T[], removedIds: Set<string>) {
  const byId = new Map(upserts.map((item) => [item.id, item]));
  const kept = items
    .filter((item) => !removedIds.has(item.id))
    .map((item) => {
      const next = byId.get(item.id);
      byId.delete(item.id);
      return next ?? item;
    });
  return [...byId.values(), ...kept];
}

const libraryCodec: CacheCodec = {
  key: CACHE_KEYS.library,
  kinds: ["builder", "template"],
  split(raw) {
    const parsed = parse(raw);
    const records = new Map<string, LocalRecord>();
    if (parsed === undefined) return records;
    if (!isRecord(parsed) || !Array.isArray(parsed.templates)) return null;
    if (parsed.draft !== undefined) {
      records.set(recordKey("builder", "draft"), { kind: "builder", id: "draft", data: parsed.draft });
    }
    for (const template of parsed.templates) {
      if (hasId(template)) {
        records.set(recordKey("template", template.id), { kind: "template", id: template.id, data: template });
      }
    }
    return records;
  },
  merge(raw, upserts, removals) {
    const parsed = parse(raw);
    const current = isRecord(parsed) && Array.isArray(parsed.templates)
      ? parsed
      : { draft: undefined, templates: [] as unknown[] };
    // A removed builder draft (the account's data was deleted) is dropped; the
    // builder then starts from its starter template.
    const draftRemoved = removals.some((item) => item.kind === "builder");
    const draft = upserts.find((item) => item.kind === "builder")?.data ?? (draftRemoved ? undefined : current.draft);
    const templates = mergeList(
      (current.templates as unknown[]).filter(hasId),
      upserts.filter((item) => item.kind === "template").map((item) => item.data).filter(hasId),
      new Set(removals.filter((item) => item.kind === "template").map((item) => item.id)),
    );
    return JSON.stringify(draft === undefined ? { templates } : { draft, templates });
  },
};

const draftsCodec: CacheCodec = {
  key: CACHE_KEYS.drafts,
  kinds: ["drafts"],
  split(raw) {
    const parsed = parse(raw);
    const records = new Map<string, LocalRecord>();
    if (parsed === undefined) return records;
    if (!isRecord(parsed)) return null;
    for (const [templateId, drafts] of Object.entries(parsed)) {
      records.set(recordKey("drafts", templateId), { kind: "drafts", id: templateId, data: drafts });
    }
    return records;
  },
  merge(raw, upserts, removals) {
    const parsed = parse(raw);
    const next: Record<string, unknown> = isRecord(parsed) ? { ...parsed } : {};
    for (const item of removals) delete next[item.id];
    for (const item of upserts) next[item.id] = item.data;
    return JSON.stringify(next);
  },
};

const documentsCodec: CacheCodec = {
  key: CACHE_KEYS.documents,
  kinds: ["document"],
  split(raw) {
    const parsed = parse(raw);
    const records = new Map<string, LocalRecord>();
    if (parsed === undefined) return records;
    if (!isRecord(parsed) || !Array.isArray(parsed.documents)) return null;
    for (const document of parsed.documents) {
      if (hasId(document)) {
        records.set(recordKey("document", document.id), { kind: "document", id: document.id, data: document });
      }
    }
    return records;
  },
  merge(raw, upserts, removals) {
    const parsed = parse(raw);
    const documents = isRecord(parsed) && Array.isArray(parsed.documents)
      ? (parsed.documents as unknown[]).filter(hasId)
      : [];
    return JSON.stringify({
      documents: mergeList(
        documents,
        upserts.map((item) => item.data).filter(hasId),
        new Set(removals.map((item) => item.id)),
      ),
    });
  },
};

export const CODECS: readonly CacheCodec[] = [libraryCodec, draftsCodec, documentsCodec];

export function codecForKind(kind: RecordKind) {
  const codec = CODECS.find((item) => item.kinds.includes(kind));
  if (!codec) throw new Error(`No cache codec for record kind "${kind}".`);
  return codec;
}

export function isRecordKind(value: unknown): value is RecordKind {
  return value === "template" || value === "builder" || value === "drafts" || value === "document";
}
