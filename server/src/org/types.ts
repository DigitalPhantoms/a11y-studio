/**
 * Organizations: an optional layer on top of personal sync (A11Y_ORG=on).
 *
 * One installation holds one organization. Under it are departments, under
 * those divisions, and under those teams. People belong to any number of
 * units, each with a role:
 *
 * | Role   | In the unit (and every unit below it)                              |
 * | ------ | ------------------------------------------------------------------ |
 * | admin  | Manage members, invitations, sub-units, limits; read the activity log; remove any share |
 * | publisher | Share with the unit and the units below it; remove shares made to them |
 * | member | Use what is shared with the unit; share with the units they belong to |
 *
 * The identity provider still decides who can sign in. This layer decides
 * who is in the organization and what they can see of each other's work.
 * Only ids, names, emails, roles, sizes and times are stored here: never
 * template or document content, which stays in the records table.
 */

export const UNIT_LEVELS = ["organization", "department", "division", "team"] as const;
export type UnitLevel = (typeof UNIT_LEVELS)[number];

export const ROLES = ["admin", "publisher", "member"] as const;
export type Role = (typeof ROLES)[number];

export const SHAREABLE_KINDS = ["template", "document"] as const;
export type ShareableKind = (typeof SHAREABLE_KINDS)[number];

export type Unit = {
  id: string;
  parentId: string | null;
  level: UnitLevel;
  name: string;
  createdAt: string;
};

export type Membership = {
  unitId: string;
  userId: string;
  role: Role;
  createdAt: string;
};

export type UserProfile = {
  userId: string;
  name: string | null;
  email: string | null;
  emailVerified: boolean;
  firstSeenAt: string;
  lastSeenAt: string;
};

export type Invite = {
  id: string;
  unitId: string;
  role: Role;
  /** When set, only a user whose verified email is this address can use it, and it is used for them when they sign in. */
  email: string | null;
  /** SHA-256 of the link's secret. Null for an email-only invitation. */
  tokenHash: string | null;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  /** Null: unlimited until it expires. */
  maxUses: number | null;
  uses: number;
  revoked: boolean;
};

export type ShareTarget = { type: "user" | "unit"; id: string };

export type Share = {
  id: string;
  ownerId: string;
  kind: ShareableKind;
  recordId: string;
  target: ShareTarget;
  createdAt: string;
};

/** Null in a field means "no limit set here". */
export type Limit = { maxBytes: number | null; maxRecords: number | null };

export type LimitScope = { type: "unit" | "user"; id: string };

export type AuditEntry = {
  id: string;
  at: string;
  actorId: string;
  /** Such as unit.create, member.role, share.create. ./activity.ts lists them all. */
  action: string;
  unitId: string | null;
  targetUserId: string | null;
  /** Ids, roles and numbers only; never content or titles. */
  detail: Record<string, string | number | boolean | null>;
};

export interface OrgRepository {
  /** Creates the root unit if there is none, with this name. Returns the root. */
  ensureRoot(name: string): Promise<Unit>;

  touchUser(profile: { userId: string; name: string | null; email: string | null; emailVerified: boolean }, now: string): Promise<void>;
  getUsers(userIds: string[]): Promise<UserProfile[]>;
  /**
   * People whose name or email contains `query` (case ignored): only members
   * of the organization, or (for admins adding people) anyone who has signed in.
   */
  searchUsers(query: string, limit: number, membersOnly: boolean): Promise<UserProfile[]>;

  listUnits(): Promise<Unit[]>;
  createUnit(unit: Unit): Promise<void>;
  renameUnit(id: string, name: string): Promise<void>;
  /** Removes the unit and its memberships, invitations, limits and shares. */
  deleteUnit(id: string): Promise<void>;

  membershipsOfUser(userId: string): Promise<Membership[]>;
  membershipsOfUnits(unitIds: string[]): Promise<Membership[]>;
  setMembership(membership: Membership): Promise<void>;
  removeMembership(unitId: string, userId: string): Promise<void>;
  removeAllMemberships(userId: string): Promise<void>;

  createInvite(invite: Invite): Promise<void>;
  listInvites(unitId: string): Promise<Invite[]>;
  getInvite(id: string): Promise<Invite | null>;
  findInviteByTokenHash(tokenHash: string): Promise<Invite | null>;
  /** Open invitations for this email, newest first. */
  findInvitesByEmail(email: string): Promise<Invite[]>;
  /** Counts one use if the invitation is still usable at `now`. False if it isn't. */
  useInvite(id: string, now: string): Promise<boolean>;
  revokeInvite(id: string): Promise<void>;

  createShare(share: Share): Promise<void>;
  getShare(id: string): Promise<Share | null>;
  deleteShare(id: string): Promise<void>;
  sharesByOwner(ownerId: string): Promise<Share[]>;
  /** Shares whose target is this user or one of these units. */
  sharesForTargets(userId: string, unitIds: string[]): Promise<Share[]>;
  sharesToUnit(unitId: string): Promise<Share[]>;
  deleteSharesOfRecord(ownerId: string, kind: ShareableKind, recordId: string): Promise<void>;
  /** Everything this user shared, with anyone. */
  deleteSharesOfOwner(ownerId: string): Promise<void>;

  getLimits(scopes: LimitScope[]): Promise<Map<string, Limit>>;
  setLimit(scope: LimitScope, limit: Limit): Promise<void>;

  appendAudit(entry: AuditEntry): Promise<void>;
  /** Newest first. With unitIds, only entries about those units; with actions, only those actions. */
  listAudit(options: { unitIds: string[] | null; actions?: readonly string[]; before?: string; limit: number }): Promise<AuditEntry[]>;

  close(): Promise<void>;
}

/** `unit:<id>` or `user:<id>`, the key getLimits returns. */
export function limitKey(scope: LimitScope) {
  return `${scope.type}:${scope.id}`;
}
