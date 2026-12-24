/**
 * The organization and sharing API (docs/api/openapi.yaml, tags Organization
 * and Sharing), for the admin console, the share dialog and Shared with me.
 * Loaded only by synced builds. Replies are checked for shape before use;
 * shared templates and documents are validated again before they are saved.
 */
import type { AuthProvider } from "../types";
import { createApiClient } from "./data-http";

export type Role = "admin" | "publisher" | "member";
export type UnitLevel = "organization" | "department" | "division" | "team";
export type Limit = { maxBytes: number | null; maxRecords: number | null };
export type Usage = { records: number; bytes: number };
export type Person = { userId: string; name: string | null; email: string | null };

export type AccountInfo = {
  userId: string;
  name: string | null;
  email: string | null;
  usage: Usage;
  limit: Limit;
  org: null | {
    name: string;
    rootId: string;
    member: boolean;
    admin: boolean;
    organizationAdmin: boolean;
    configAdmin: boolean;
    units: { id: string; name: string; level: UnitLevel; role: Role }[];
  };
};

export type OrgUnit = {
  id: string;
  parentId: string | null;
  level: UnitLevel;
  name: string;
  createdAt: string;
  yourRole: Role | null;
  canAdmin: boolean;
  canShare: boolean;
};

export type OrgMember = Person & {
  unitId: string;
  role: Role;
  joinedAt: string;
  lastSeenAt: string | null;
  usage: Usage;
};

export type OrgInvite = {
  id: string;
  unitId: string;
  role: Role;
  email: string | null;
  link: boolean;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  maxUses: number | null;
  uses: number;
  revoked: boolean;
};

export type MemberDetail = Person & {
  lastSeenAt: string | null;
  units: { id: string; name: string; role: Role }[];
  usage: Usage;
  limit: Limit;
  personalLimit: Limit | null;
};

export type AuditEntry = {
  id: string;
  at: string;
  action: string;
  unitId: string | null;
  unitName: string | null;
  actor: Person;
  target: Person | null;
  detail: Record<string, string | number | boolean | null>;
};

/** The activity log's separate lists. */
export type ActivityList = "changes" | "signins" | "failed" | "views" | "edits" | "wipes";

export type ShareKind = "template" | "document";
export type ShareTarget = { type: "user" | "unit"; id: string };

export type OutgoingShare = {
  id: string;
  kind: ShareKind;
  recordId: string;
  createdAt: string;
  target: ShareTarget & { name: string | null };
};

export type IncomingShare = {
  id: string;
  kind: ShareKind;
  recordId: string;
  title: string;
  updatedAt: string;
  sharedAt: string;
  owner: Person;
  via: { type: "user" } | { type: "unit"; id: string; name: string | null };
};

export type UnitShare = { id: string; kind: ShareKind; recordId: string; title: string; owner: Person; sharedAt: string };

export type OpenedShare = { id: string; kind: ShareKind; recordId: string; owner: Person; data: unknown };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The reply is an object, and each named field is an array of objects. */
function shaped<T>(body: unknown, ...arrays: string[]): T {
  if (!isObject(body)) throw new Error("The server sent an unexpected reply.");
  for (const key of arrays) {
    const value = body[key];
    if (!Array.isArray(value) || !value.every(isObject)) throw new Error("The server sent an unexpected reply.");
  }
  return body as T;
}

const enc = encodeURIComponent;

export function createOrgClient(apiUrl: string, auth: AuthProvider) {
  const { request, json, fail } = createApiClient(apiUrl, auth);

  async function call<T>(path: string, init: RequestInit = {}, ...arrays: string[]): Promise<T> {
    const response = await request(path, {
      ...init,
      headers: init.body ? { "Content-Type": "application/json", ...init.headers } : init.headers,
    });
    if (!response.ok) return fail(response);
    if (response.status === 204) return undefined as T;
    return shaped<T>(await json(response), ...arrays);
  }
  const send = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });

  return {
    me: () => call<AccountInfo>("/v1/me"),
    org: () => call<{ name: string; rootId: string; units: OrgUnit[] }>("/v1/org", {}, "units"),

    createUnit: (parentId: string, name: string) => call<OrgUnit>("/v1/org/units", send("POST", { parentId, name })),
    renameUnit: (id: string, name: string) => call<OrgUnit>(`/v1/org/units/${enc(id)}`, send("PATCH", { name })),
    deleteUnit: (id: string) => call<void>(`/v1/org/units/${enc(id)}`, send("DELETE")),

    members: async (unitId: string, subtree = false) =>
      (await call<{ members: OrgMember[] }>(`/v1/org/units/${enc(unitId)}/members${subtree ? "?subtree=1" : ""}`, {}, "members")).members,
    setRole: (unitId: string, userId: string, role: Role) =>
      call<OrgMember>(`/v1/org/units/${enc(unitId)}/members/${enc(userId)}`, send("PUT", { role })),
    removeMember: (unitId: string, userId: string) => call<void>(`/v1/org/units/${enc(unitId)}/members/${enc(userId)}`, send("DELETE")),

    invites: async (unitId: string) => (await call<{ invites: OrgInvite[] }>(`/v1/org/units/${enc(unitId)}/invites`, {}, "invites")).invites,
    createInvite: (unitId: string, options: { email?: string; role: Role; expiresInDays?: number; maxUses?: number | null }) =>
      call<{ invite?: OrgInvite; token?: string; added?: OrgMember }>(`/v1/org/units/${enc(unitId)}/invites`, send("POST", options)),
    revokeInvite: (id: string) => call<void>(`/v1/org/invites/${enc(id)}`, send("DELETE")),
    acceptInvite: (token: string) =>
      call<{ unit: { id: string; name: string; level: UnitLevel }; role: Role }>("/v1/org/invites/accept", send("POST", { token })),

    unitLimits: (unitId: string) => call<{ limit: Limit; fromAbove: Limit; defaults: Limit }>(`/v1/org/units/${enc(unitId)}/limits`),
    setUnitLimits: (unitId: string, limit: Limit) => call<{ limit: Limit }>(`/v1/org/units/${enc(unitId)}/limits`, send("PUT", limit)),
    member: (userId: string) => call<MemberDetail>(`/v1/org/users/${enc(userId)}`, {}, "units"),
    setPersonalLimits: (userId: string, limit: Limit) => call<{ limit: Limit }>(`/v1/org/users/${enc(userId)}/limits`, send("PUT", limit)),
    searchPeople: async (query: string, scope: "members" | "all" = "members") =>
      (await call<{ users: Person[] }>(`/v1/org/users?q=${enc(query)}&scope=${scope}`, {}, "users")).users,

    audit: (unitId: string, list: ActivityList, before?: string) =>
      call<{ entries: AuditEntry[]; next: string | null }>(
        `/v1/org/audit?unitId=${enc(unitId)}&list=${list}&limit=50${before ? `&before=${enc(before)}` : ""}`,
        {},
        "entries",
      ),
    unitShares: async (unitId: string) => (await call<{ shares: UnitShare[] }>(`/v1/org/units/${enc(unitId)}/shares`, {}, "shares")).shares,

    share: (kind: ShareKind, recordId: string, target: ShareTarget) => call<OutgoingShare>("/v1/shares", send("POST", { kind, recordId, target })),
    outgoing: async () => (await call<{ shares: OutgoingShare[] }>("/v1/shares/outgoing", {}, "shares")).shares,
    incoming: async () => (await call<{ shares: IncomingShare[] }>("/v1/shares/incoming", {}, "shares")).shares,
    removeShare: (id: string) => call<void>(`/v1/shares/${enc(id)}`, send("DELETE")),
    openShare: async (id: string): Promise<OpenedShare> => {
      const body = await call<{ id: string; kind: ShareKind; recordId: string; owner: Person; record: { data: unknown } }>(`/v1/shares/${enc(id)}`);
      if (!isObject(body.record)) throw new Error("The server sent an unexpected reply.");
      return { id: body.id, kind: body.kind, recordId: body.recordId, owner: body.owner, data: body.record.data };
    },
    /** An image a shared item uses, by its hash. */
    shareAsset: async (id: string, hash: string) => {
      const response = await request(`/v1/shares/${enc(id)}/assets/${enc(hash)}`);
      if (!response.ok) return fail(response);
      return response.blob();
    },
  };
}

export type OrgClient = ReturnType<typeof createOrgClient>;
