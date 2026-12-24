/**
 * The activity log's lists, and the recorder for events that repeat.
 *
 * Changes to the organization are written one entry each. Sign-ins, refused
 * attempts, views, edits and wipes can happen many times a minute (the app
 * saves as people type), so a repeat of the same event is counted, and the
 * count is written once per window. Entries hold ids, codes and numbers,
 * never content, titles or tokens.
 */
import { randomUUID } from "node:crypto";
import type { AuditEntry } from "./types.ts";

/** Each list the admin console shows, and the actions in it. */
export const ACTIVITY_LISTS = {
  changes: [
    "unit.create", "unit.rename", "unit.delete",
    "member.add", "member.role", "member.remove", "member.join",
    "invite.create", "invite.revoke", "invite.accept",
    "limit.set", "share.create", "share.remove",
  ],
  signins: ["session.start"],
  failed: ["access.denied", "token.refused"],
  views: ["share.view"],
  edits: ["record.create", "record.update", "record.remove"],
  wipes: ["data.wipe"],
} as const;

export type ActivityList = keyof typeof ACTIVITY_LISTS;

export function isActivityList(value: string): value is ActivityList {
  return Object.hasOwn(ACTIVITY_LISTS, value);
}

/** The first request after this long away counts as a sign-in: the API sees tokens, not the sign-in itself. */
export const SESSION_GAP_MS = 30 * 60_000;

const REPEAT_WINDOW_MS = 10 * 60_000;
const MAX_OPEN = 10_000;

export type ActivityEvent = Omit<AuditEntry, "id" | "at">;

let lastIdTime = 0;

/**
 * Sorts by time, so the log can page by id. Entries made in the same
 * millisecond get increasing times in their ids, so they stay in order.
 */
export function newEntry(event: ActivityEvent): AuditEntry {
  const now = Date.now();
  lastIdTime = Math.max(now, lastIdTime + 1);
  return { ...event, id: `${lastIdTime.toString(36).padStart(10, "0")}-${randomUUID()}`, at: new Date(now).toISOString() };
}

// Path words that are part of a route. Anything else is an id, or made up by the caller.
const ROUTE_WORDS = new Set([
  "v1", "me", "data", "records", "assets", "org", "units", "members", "invites", "accept", "limits", "users", "audit",
  "shares", "outgoing", "incoming", "template", "document", "drafts", "builder",
]);

/** The route someone was refused, with ids and anything unknown left out. */
export function routePattern(parts: string[]) {
  return `/${parts.slice(0, 8).map((part) => (ROUTE_WORDS.has(part) ? part : ":id")).join("/")}`;
}

export function createActivityRecorder(options: {
  append(entry: AuditEntry): Promise<void>;
  /** Told when an entry can't be written. The request it describes still succeeds. */
  onError(error: unknown): void;
  windowMs?: number;
}) {
  const open = new Map<string, { event: ActivityEvent; repeats: number; timer: ReturnType<typeof setTimeout> }>();

  async function write(event: ActivityEvent) {
    try {
      await options.append(newEntry(event));
    } catch (error) {
      options.onError(error);
    }
  }

  async function close(key: string) {
    const item = open.get(key);
    if (!item) return;
    clearTimeout(item.timer);
    open.delete(key);
    if (item.repeats > 0) await write({ ...item.event, detail: { ...item.event.detail, repeats: item.repeats } });
  }

  return {
    /** Writes one entry now. */
    write,
    /** Writes the first of a run now, and how many more there were when the window ends. */
    async count(event: ActivityEvent) {
      const key = JSON.stringify(event);
      const item = open.get(key);
      if (item) {
        item.repeats += 1;
        return;
      }
      if (open.size < MAX_OPEN) {
        const timer = setTimeout(() => void close(key), options.windowMs ?? REPEAT_WINDOW_MS);
        timer.unref();
        open.set(key, { event, repeats: 0, timer });
      }
      await write(event);
    },
    /** Writes the counts still waiting, before the server stops. */
    async flush() {
      await Promise.all([...open.keys()].map(close));
    },
  };
}
