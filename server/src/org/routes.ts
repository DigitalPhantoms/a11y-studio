/**
 * The organization and sharing API (docs/api/openapi.yaml, tags Organization
 * and Sharing). Every permission check goes through ./policy.ts. Responses
 * carry ids, names, emails, roles, sizes and times; shared records are
 * returned only to people they were shared with.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { HttpError, readJson } from "../http.ts";
import type { BlobRepository, Identity, RecordKind, RecordRepository } from "../types.ts";
import { ACTIVITY_LISTS, SESSION_GAP_MS, createActivityRecorder, isActivityList, newEntry, routePattern } from "./activity.ts";
import { Access, UnitTree, childLevel, effectiveLimit, linkCanGrant } from "./policy.ts";
import {
  ROLES,
  SHAREABLE_KINDS,
  limitKey,
  type AuditEntry,
  type Invite,
  type Limit,
  type LimitScope,
  type OrgRepository,
  type Role,
  type Share,
  type ShareableKind,
  type Unit,
  type UserProfile,
} from "./types.ts";

export type OrgSettings = {
  enabled: boolean;
  /** The root unit's name when it is first created. */
  name: string;
  /** User ids, or verified email addresses (lowercase), of organization admins. */
  admins: string[];
  /** Token groups whose members are organization admins. */
  adminGroups: string[];
  /** invite: people join by invitation. open: anyone who signs in joins the organization as a member. */
  join: "invite" | "open";
  /** People with a verified email at these domains join as members when they first sign in. */
  joinDomains: string[];
};

export type RequestContext = {
  request: IncomingMessage;
  response: ServerResponse;
  method: string;
  /** Path segments after /v1. */
  parts: string[];
  url: URL;
  user: Identity;
  send(status: number, body?: unknown): void;
};

const MAX_JSON = 64 * 1024;
const ASSET_HASH = /^sha256-[0-9a-f]{64}$/;
const RECORD_ID = /^[^\u0000-\u001f\u007f]{1,200}$/;
const NAME = /^[^\u0000-\u001f\u007f]{1,100}$/;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{1,63}$/;
const TOUCH_EVERY_MS = 60_000;

function text(value: unknown, field: string, pattern = NAME) {
  if (typeof value !== "string" || !pattern.test(value.trim())) throw new HttpError(400, `${field} is missing or invalid`);
  return value.trim();
}

function role(value: unknown): Role {
  if (typeof value !== "string" || !(ROLES as readonly string[]).includes(value)) {
    throw new HttpError(400, "role must be admin, publisher or member");
  }
  return value as Role;
}

function limitValue(value: unknown, field: string, max: number) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > max) {
    throw new HttpError(400, `${field} must be a whole number from 0 to ${max}, or null`);
  }
  return value;
}

function boundedInt(value: unknown, field: string, fallback: number | null, min: number, max: number) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new HttpError(400, `${field} must be a whole number from ${min} to ${max}`);
  }
  return value;
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

function titleOf(data: string | undefined) {
  if (!data) return "Untitled";
  try {
    const parsed = JSON.parse(data) as { title?: unknown };
    return typeof parsed.title === "string" && parsed.title.trim() ? parsed.title.slice(0, 200) : "Untitled";
  } catch {
    return "Untitled";
  }
}

const publicUser = (profile: UserProfile | undefined, userId: string) => ({
  userId,
  name: profile?.name ?? null,
  email: profile?.email ?? null,
});

const unitJson = (unit: Unit) => ({ id: unit.id, parentId: unit.parentId, level: unit.level, name: unit.name, createdAt: unit.createdAt });

/** Admin links made before links stopped granting that role. They no longer work. */
const isAdminLink = (invite: Invite) => invite.tokenHash !== null && !linkCanGrant(invite.role);

const inviteJson = (invite: Invite) => ({
  id: invite.id,
  unitId: invite.unitId,
  role: invite.role,
  email: invite.email,
  link: invite.tokenHash !== null,
  createdBy: invite.createdBy,
  createdAt: invite.createdAt,
  expiresAt: invite.expiresAt,
  maxUses: invite.maxUses,
  uses: invite.uses,
  revoked: invite.revoked || isAdminLink(invite),
});

export function createOrgFeatures(options: {
  org: OrgRepository | null;
  records: RecordRepository;
  blobs: BlobRepository;
  settings: OrgSettings;
  defaults: Limit;
  /** Told when an activity log entry can't be written. */
  onLogError(error: unknown): void;
  /** How long repeats of one event are counted together. */
  activityWindowMs?: number;
}) {
  const { org, records, blobs, settings, defaults } = options;
  const enabled = settings.enabled && org !== null;
  const activity = createActivityRecorder({
    append: (entry) => org!.appendAudit(entry),
    onError: options.onLogError,
    windowMs: options.activityWindowMs,
  });
  const lastTouched = new Map<string, number>();
  let rootReady: Promise<Unit> | null = null;

  const ensureRoot = () => {
    rootReady ??= org!.ensureRoot(settings.name);
    rootReady.catch(() => {
      rootReady = null;
    });
    return rootReady;
  };

  /** Named in A11Y_ORG_ADMINS, by id or verified email. Also works for a stored profile, when they aren't signed in. */
  function isNamedAdmin(user: { userId: string; email?: string | null; emailVerified?: boolean }) {
    if (settings.admins.includes(user.userId)) return true;
    return Boolean(user.email && user.emailVerified && settings.admins.includes(user.email.toLowerCase()));
  }

  function isConfigAdmin(user: Identity) {
    return isNamedAdmin(user) || (user.groups ?? []).some((group) => settings.adminGroups.includes(group));
  }

  async function tree() {
    await ensureRoot();
    return new UnitTree(await org!.listUnits());
  }

  async function accessFor(user: Identity): Promise<Access | null> {
    if (!enabled) return null;
    const [units, memberships] = await Promise.all([tree(), org!.membershipsOfUser(user.userId)]);
    return new Access(units, memberships, isConfigAdmin(user));
  }

  async function audit(actor: Identity, action: string, unitId: string | null, targetUserId: string | null, detail: AuditEntry["detail"] = {}) {
    await org!.appendAudit(newEntry({ actorId: actor.userId, action, unitId, targetUserId, detail }));
  }

  async function limitFor(user: Identity, access?: Access | null): Promise<Limit> {
    if (!enabled) return { ...defaults };
    const standing = access ?? (await accessFor(user));
    if (!standing) return { ...defaults };
    const scopes: LimitScope[] = [{ type: "user", id: user.userId }];
    for (const membership of standing.memberships) {
      for (const unit of standing.tree.path(membership.unitId)) scopes.push({ type: "unit", id: unit.id });
    }
    const limits = await org!.getLimits(scopes);
    return effectiveLimit({ tree: standing.tree, memberships: standing.memberships, limits, userId: user.userId, defaults });
  }

  async function usageOf(userId: string) {
    const [recordUsage, blobUsage] = await Promise.all([records.usage(userId), blobs.usage(userId)]);
    return { records: recordUsage.records, bytes: recordUsage.bytes + blobUsage.bytes };
  }

  /** Adds `role` in `unitId`, or keeps a higher role already held there. */
  async function grant(userId: string, unitId: string, newRole: Role) {
    const current = (await org!.membershipsOfUser(userId)).find((membership) => membership.unitId === unitId);
    if (current && ["admin", "publisher", "member"].indexOf(current.role) <= ["admin", "publisher", "member"].indexOf(newRole)) {
      return current.role;
    }
    await org!.setMembership({ unitId, userId, role: newRole, createdAt: current?.createdAt ?? new Date().toISOString() });
    return newRole;
  }

  /** Runs on GET /v1/me: invitations for the user's verified email, and joining by domain or open sign-up. */
  async function joinOnSignIn(user: Identity) {
    if (!enabled) return;
    const root = await ensureRoot();
    const now = new Date().toISOString();
    const email = user.email && user.emailVerified ? user.email.toLowerCase() : null;
    if (email) {
      for (const invite of await org!.findInvitesByEmail(email)) {
        if (invite.expiresAt <= now) continue;
        if (!(await org!.useInvite(invite.id, now))) continue;
        await grant(user.userId, invite.unitId, invite.role);
        await audit(user, "invite.accept", invite.unitId, user.userId, { inviteId: invite.id, role: invite.role, via: "email" });
      }
    }
    if ((await org!.membershipsOfUser(user.userId)).length > 0 || isConfigAdmin(user)) return;
    const domain = email?.split("@")[1];
    const via = settings.join === "open" ? "open" : domain && settings.joinDomains.includes(domain) ? "domain" : null;
    if (!via) return;
    await grant(user.userId, root.id, "member");
    await audit(user, "member.join", root.id, user.userId, { via });
  }

  async function touch(user: Identity) {
    if (!enabled) return;
    const last = lastTouched.get(user.userId) ?? 0;
    if (Date.now() - last < TOUCH_EVERY_MS) return;
    lastTouched.set(user.userId, Date.now());
    if (lastTouched.size > 50_000) lastTouched.clear();
    const [before] = await org!.getUsers([user.userId]);
    if (!before || Date.now() - Date.parse(before.lastSeenAt) > SESSION_GAP_MS) {
      await activity.write({ actorId: user.userId, action: "session.start", unitId: null, targetUserId: null, detail: { first: !before } });
    }
    await org!.touchUser(
      { userId: user.userId, name: user.name ?? null, email: user.email ?? null, emailVerified: Boolean(user.emailVerified) },
      new Date().toISOString(),
    );
  }

  /** The organization part of GET /v1/me. */
  async function describe(user: Identity) {
    const access = await accessFor(user);
    const [usage, limit] = await Promise.all([usageOf(user.userId), limitFor(user, access)]);
    if (!access) return { org: null, usage, limit };
    return {
      usage,
      limit,
      org: {
        name: access.tree.root.name,
        rootId: access.tree.root.id,
        member: access.isMember,
        admin: access.adminUnits().length > 0,
        organizationAdmin: access.canAdmin(access.tree.root.id),
        configAdmin: access.configAdmin,
        units: access.memberships.map((membership) => {
          const unit = access.tree.byId.get(membership.unitId)!;
          return { id: unit.id, name: unit.name, level: unit.level, role: membership.role };
        }),
      },
    };
  }

  /** Throws unless the user is in the organization (when organizations are on). */
  async function requireMember(user: Identity) {
    if (!enabled) return null;
    let access = await accessFor(user);
    if (!access!.isMember) {
      // Whatever request comes first after sign-in: invitations for their email, domain or open sign-up.
      await joinOnSignIn(user);
      access = await accessFor(user);
    }
    if (!access!.isMember) {
      throw new HttpError(403, "You're not a member of this organization yet. Ask an admin for an invitation.", "not_member");
    }
    return access!;
  }

  async function unitOr404(access: Access, unitId: string) {
    const unit = access.tree.byId.get(unitId);
    if (!unit) throw new HttpError(404, "No such unit");
    return unit;
  }

  function requireAdmin(access: Access, unitId: string) {
    if (!access.canAdmin(unitId)) throw new HttpError(403, "Only an admin of this unit can do that", "forbidden");
  }

  /** Would the user still be an admin of `unitId` without their own membership there? */
  function keepsAdminWithout(access: Access, unitId: string) {
    if (access.configAdmin) return true;
    return access.tree.path(unitId).slice(1).some((unit) => access.directRole(unit.id) === "admin");
  }

  async function canSeeShare(access: Access, user: Identity, share: Share) {
    if (share.ownerId === user.userId) return true;
    if (share.target.type === "user") return share.target.id === user.userId;
    return access.reach().has(share.target.id) || access.canModerateUnit(share.target.id);
  }

  /** Is the owner still in the organization? Admins named in the settings are in it without a unit. */
  async function ownerIsIn(ownerId: string, profile: UserProfile | undefined) {
    return isNamedAdmin(profile ?? { userId: ownerId }) || (await org!.membershipsOfUser(ownerId)).length > 0;
  }

  async function sharedRecord(share: Share) {
    const record = await records.get(share.ownerId, share.kind, share.recordId);
    return record && !record.deleted ? record : null;
  }

  async function route(ctx: RequestContext): Promise<string | null> {
    const { method, parts, user } = ctx;
    if (parts[0] !== "org" && parts[0] !== "shares") return null;
    if (!enabled) throw new HttpError(404, "Organizations are not enabled on this server", "org_disabled");

    // POST /v1/org/invites/accept: the one route open to people outside the organization.
    if (method === "POST" && parts.length === 3 && parts[0] === "org" && parts[1] === "invites" && parts[2] === "accept") {
      const body = await readJson(ctx.request, MAX_JSON);
      const token = text(body.token, "token", /^[A-Za-z0-9_-]{20,200}$/);
      const invite = await org!.findInviteByTokenHash(hashToken(token));
      const now = new Date().toISOString();
      if (!invite || invite.revoked || isAdminLink(invite) || invite.expiresAt <= now) throw new HttpError(410, "This invitation has expired or was withdrawn", "invite_invalid");
      if (invite.email && !(user.emailVerified && user.email?.toLowerCase() === invite.email)) {
        throw new HttpError(403, "This invitation is for a different email address", "invite_email");
      }
      const access = (await accessFor(user))!;
      const unit = await unitOr404(access, invite.unitId);
      if (!(await org!.useInvite(invite.id, now))) throw new HttpError(410, "This invitation has been used up", "invite_invalid");
      const granted = await grant(user.userId, unit.id, invite.role);
      await audit(user, "invite.accept", unit.id, user.userId, { inviteId: invite.id, role: invite.role, via: "link" });
      ctx.send(200, { unit: unitJson(unit), role: granted });
      return "/v1/org/invites/accept";
    }

    const access = (await requireMember(user))!;

    if (parts[0] === "org") {
      // GET /v1/org
      if (parts.length === 1 && method === "GET") {
        ctx.send(200, {
          name: access.tree.root.name,
          rootId: access.tree.root.id,
          units: [...access.tree.byId.values()].map((unit) => ({
            ...unitJson(unit),
            yourRole: access.roleIn(unit.id) ?? null,
            canAdmin: access.canAdmin(unit.id),
            canShare: access.canShareToUnit(unit.id),
          })),
        });
        return "/v1/org";
      }

      // POST /v1/org/units
      if (parts.length === 2 && parts[1] === "units" && method === "POST") {
        const body = await readJson(ctx.request, MAX_JSON);
        const parentId = text(body.parentId, "parentId", RECORD_ID);
        const parent = await unitOr404(access, parentId);
        requireAdmin(access, parent.id);
        const level = childLevel(parent.level);
        if (!level) throw new HttpError(409, "Teams can't have sub-units", "too_deep");
        const unit: Unit = { id: randomUUID(), parentId: parent.id, level, name: text(body.name, "name"), createdAt: new Date().toISOString() };
        await org!.createUnit(unit);
        await audit(user, "unit.create", unit.id, null, { parentId: parent.id, level });
        ctx.send(201, unitJson(unit));
        return "/v1/org/units";
      }

      if (parts[1] === "units" && parts.length >= 3) {
        const unit = await unitOr404(access, parts[2]);

        // PATCH | DELETE /v1/org/units/:id
        if (parts.length === 3 && method === "PATCH") {
          requireAdmin(access, unit.id);
          const body = await readJson(ctx.request, MAX_JSON);
          const name = text(body.name, "name");
          await org!.renameUnit(unit.id, name);
          await audit(user, "unit.rename", unit.id, null);
          ctx.send(200, { ...unitJson(unit), name });
          return "/v1/org/units/:id";
        }
        if (parts.length === 3 && method === "DELETE") {
          if (unit.parentId === null) throw new HttpError(409, "The organization itself can't be removed", "root");
          if (!access.canAdminParentOf(unit.id)) throw new HttpError(403, "Only an admin of the unit above can remove it", "forbidden");
          if ((access.tree.children.get(unit.id) ?? []).length > 0) {
            throw new HttpError(409, "Remove or move its sub-units first", "has_children");
          }
          await org!.deleteUnit(unit.id);
          await audit(user, "unit.delete", unit.parentId, null, { unitId: unit.id });
          ctx.send(204);
          return "/v1/org/units/:id";
        }

        // GET /v1/org/units/:id/members[?subtree=1]
        if (parts.length === 4 && parts[3] === "members" && method === "GET") {
          requireAdmin(access, unit.id);
          const unitIds = ctx.url.searchParams.get("subtree") === "1" ? access.tree.subtree(unit.id).map((item) => item.id) : [unit.id];
          const memberships = await org!.membershipsOfUnits(unitIds);
          const profiles = new Map((await org!.getUsers([...new Set(memberships.map((item) => item.userId))])).map((p) => [p.userId, p]));
          const usage = new Map(
            await Promise.all([...profiles.keys()].map(async (id) => [id, await usageOf(id)] as const)),
          );
          ctx.send(200, {
            members: memberships.map((membership) => {
              const profile = profiles.get(membership.userId);
              return {
                ...publicUser(profile, membership.userId),
                unitId: membership.unitId,
                role: membership.role,
                joinedAt: membership.createdAt,
                lastSeenAt: profile?.lastSeenAt ?? null,
                usage: usage.get(membership.userId) ?? { records: 0, bytes: 0 },
              };
            }),
          });
          return "/v1/org/units/:id/members";
        }

        // PUT | DELETE /v1/org/units/:id/members/:userId
        if (parts.length === 5 && parts[3] === "members") {
          requireAdmin(access, unit.id);
          const targetId = text(parts[4], "userId", RECORD_ID);
          if (method === "PUT") {
            const body = await readJson(ctx.request, MAX_JSON);
            const nextRole = role(body.role);
            const [profile] = await org!.getUsers([targetId]);
            if (!profile) throw new HttpError(404, "Nobody with that account has signed in yet. Invite them by email instead.", "unknown_user");
            if (targetId === user.userId && nextRole !== "admin" && access.directRole(unit.id) === "admin" && !keepsAdminWithout(access, unit.id)) {
              throw new HttpError(409, "You can't remove your own admin role here. Ask another admin.", "self_lockout");
            }
            const existing = (await org!.membershipsOfUnits([unit.id])).find((item) => item.userId === targetId);
            await org!.setMembership({ unitId: unit.id, userId: targetId, role: nextRole, createdAt: existing?.createdAt ?? new Date().toISOString() });
            await audit(user, existing ? "member.role" : "member.add", unit.id, targetId, { role: nextRole });
            ctx.send(200, { ...publicUser(profile, targetId), unitId: unit.id, role: nextRole });
            return "/v1/org/units/:id/members/:userId";
          }
          if (method === "DELETE") {
            if (targetId === user.userId && access.directRole(unit.id) === "admin" && !keepsAdminWithout(access, unit.id)) {
              throw new HttpError(409, "You can't remove yourself as this unit's admin. Ask another admin.", "self_lockout");
            }
            await org!.removeMembership(unit.id, targetId);
            await audit(user, "member.remove", unit.id, targetId);
            ctx.send(204);
            return "/v1/org/units/:id/members/:userId";
          }
        }

        // GET | POST /v1/org/units/:id/invites
        if (parts.length === 4 && parts[3] === "invites") {
          requireAdmin(access, unit.id);
          if (method === "GET") {
            ctx.send(200, { invites: (await org!.listInvites(unit.id)).map(inviteJson) });
            return "/v1/org/units/:id/invites";
          }
          if (method === "POST") {
            const body = await readJson(ctx.request, MAX_JSON);
            const inviteRole = role(body.role ?? "member");
            const email = body.email === undefined || body.email === null || body.email === "" ? null : text(body.email, "email", EMAIL).toLowerCase();
            const now = new Date();
            if (!email && !linkCanGrant(inviteRole)) {
              throw new HttpError(400, "An invitation link can't make someone an admin. Change their role after they join.", "admin_link");
            }

            if (email) {
              // Someone with this verified email has signed in already: add them now.
              const [known] = (await org!.searchUsers(email, 5, false)).filter((p) => p.emailVerified && p.email?.toLowerCase() === email);
              if (known) {
                const granted = await grant(known.userId, unit.id, inviteRole);
                await audit(user, "member.add", unit.id, known.userId, { role: granted, via: "email" });
                ctx.send(200, { added: { ...publicUser(known, known.userId), unitId: unit.id, role: granted } });
                return "/v1/org/units/:id/invites";
              }
            }

            const days = boundedInt(body.expiresInDays, "expiresInDays", email ? 30 : 7, 1, 90)!;
            const token = email ? null : randomBytes(32).toString("base64url");
            const invite: Invite = {
              id: randomUUID(),
              unitId: unit.id,
              role: inviteRole,
              email,
              tokenHash: token ? hashToken(token) : null,
              createdBy: user.userId,
              createdAt: now.toISOString(),
              expiresAt: new Date(now.getTime() + days * 86_400_000).toISOString(),
              maxUses: email ? 1 : boundedInt(body.maxUses, "maxUses", null, 1, 10_000),
              uses: 0,
              revoked: false,
            };
            await org!.createInvite(invite);
            await audit(user, "invite.create", unit.id, null, { inviteId: invite.id, role: inviteRole, kind: email ? "email" : "link" });
            // The token is shown once; only its hash is stored.
            ctx.send(201, { invite: inviteJson(invite), ...(token ? { token } : {}) });
            return "/v1/org/units/:id/invites";
          }
        }

        // GET | PUT /v1/org/units/:id/limits
        if (parts.length === 4 && parts[3] === "limits") {
          requireAdmin(access, unit.id);
          const scopes = access.tree.path(unit.id).map((item): LimitScope => ({ type: "unit", id: item.id }));
          if (method === "GET") {
            const limits = await org!.getLimits(scopes);
            const own = limits.get(limitKey({ type: "unit", id: unit.id })) ?? { maxBytes: null, maxRecords: null };
            const above = access.tree.path(unit.id).slice(1);
            const cap = (field: keyof Limit) => {
              const values = above.map((item) => limits.get(limitKey({ type: "unit", id: item.id }))?.[field]).filter((v): v is number => typeof v === "number");
              return values.length ? Math.min(...values) : null;
            };
            ctx.send(200, { limit: own, fromAbove: { maxBytes: cap("maxBytes"), maxRecords: cap("maxRecords") }, defaults });
            return "/v1/org/units/:id/limits";
          }
          if (method === "PUT") {
            const body = await readJson(ctx.request, MAX_JSON);
            const limit: Limit = {
              maxBytes: limitValue(body.maxBytes, "maxBytes", 10 * 1024 ** 4),
              maxRecords: limitValue(body.maxRecords, "maxRecords", 10_000_000),
            };
            await org!.setLimit({ type: "unit", id: unit.id }, limit);
            await audit(user, "limit.set", unit.id, null, { maxBytes: limit.maxBytes, maxRecords: limit.maxRecords });
            ctx.send(200, { limit });
            return "/v1/org/units/:id/limits";
          }
        }

        // GET /v1/org/units/:id/shares
        if (parts.length === 4 && parts[3] === "shares" && method === "GET") {
          if (!access.canModerateUnit(unit.id)) throw new HttpError(403, "Only Publishers and admins can list this", "forbidden");
          const shares = await org!.sharesToUnit(unit.id);
          const owners = new Map((await org!.getUsers([...new Set(shares.map((s) => s.ownerId))])).map((p) => [p.userId, p]));
          const items = await Promise.all(
            shares.map(async (share) => {
              const record = await sharedRecord(share);
              return record
                ? { id: share.id, kind: share.kind, recordId: share.recordId, title: titleOf(record.data), owner: publicUser(owners.get(share.ownerId), share.ownerId), sharedAt: share.createdAt }
                : null;
            }),
          );
          ctx.send(200, { shares: items.filter(Boolean) });
          return "/v1/org/units/:id/shares";
        }
      }

      // DELETE /v1/org/invites/:id
      if (parts.length === 3 && parts[1] === "invites" && method === "DELETE") {
        const invite = await org!.getInvite(text(parts[2], "id", RECORD_ID));
        if (!invite) throw new HttpError(404, "No such invitation");
        requireAdmin(access, invite.unitId);
        await org!.revokeInvite(invite.id);
        await audit(user, "invite.revoke", invite.unitId, null, { inviteId: invite.id });
        ctx.send(204);
        return "/v1/org/invites/:id";
      }

      // GET /v1/org/users?q=&scope=members|all
      if (parts.length === 2 && parts[1] === "users" && method === "GET") {
        const query = (ctx.url.searchParams.get("q") ?? "").trim();
        if (query.length < 2 || query.length > 100) throw new HttpError(400, "Type at least 2 characters");
        const everyone = ctx.url.searchParams.get("scope") === "all";
        if (everyone && access.adminUnits().length === 0) throw new HttpError(403, "Only admins can search everyone who has signed in", "forbidden");
        const found = await org!.searchUsers(query, 20, !everyone);
        ctx.send(200, { users: found.map((profile) => publicUser(profile, profile.userId)) });
        return "/v1/org/users";
      }

      // GET /v1/org/users/:userId
      if (parts.length === 3 && parts[1] === "users" && method === "GET") {
        const targetId = text(parts[2], "userId", RECORD_ID);
        const memberships = await org!.membershipsOfUser(targetId);
        const allowed = access.canAdmin(access.tree.root.id) || memberships.some((m) => access.canAdmin(m.unitId));
        if (!allowed) throw new HttpError(403, "Only an admin of one of their units can see this", "forbidden");
        const [profile] = await org!.getUsers([targetId]);
        const target: Identity = { userId: targetId };
        const targetAccess = new Access(access.tree, memberships, false);
        const own = (await org!.getLimits([{ type: "user", id: targetId }])).get(limitKey({ type: "user", id: targetId })) ?? null;
        ctx.send(200, {
          ...publicUser(profile, targetId),
          lastSeenAt: profile?.lastSeenAt ?? null,
          units: memberships.map((m) => ({ id: m.unitId, name: access.tree.byId.get(m.unitId)?.name ?? m.unitId, role: m.role })),
          usage: await usageOf(targetId),
          limit: await limitFor(target, targetAccess),
          personalLimit: own,
        });
        return "/v1/org/users/:userId";
      }

      // PUT /v1/org/users/:userId/limits
      if (parts.length === 4 && parts[1] === "users" && parts[3] === "limits" && method === "PUT") {
        if (!access.canAdmin(access.tree.root.id)) throw new HttpError(403, "Only Org Admins can set a person's own limit", "forbidden");
        const targetId = text(parts[2], "userId", RECORD_ID);
        const body = await readJson(ctx.request, MAX_JSON);
        const limit: Limit = {
          maxBytes: limitValue(body.maxBytes, "maxBytes", 10 * 1024 ** 4),
          maxRecords: limitValue(body.maxRecords, "maxRecords", 10_000_000),
        };
        await org!.setLimit({ type: "user", id: targetId }, limit);
        await audit(user, "limit.set", null, targetId, { maxBytes: limit.maxBytes, maxRecords: limit.maxRecords });
        ctx.send(200, { limit });
        return "/v1/org/users/:userId/limits";
      }

      // GET /v1/org/audit?unitId=&list=&before=&limit=
      if (parts.length === 2 && parts[1] === "audit" && method === "GET") {
        const unitId = ctx.url.searchParams.get("unitId") ?? access.tree.root.id;
        await unitOr404(access, unitId);
        requireAdmin(access, unitId);
        const before = ctx.url.searchParams.get("before") ?? undefined;
        if (before !== undefined && !/^[0-9a-z]{10}-[0-9a-f-]{36}$/.test(before)) throw new HttpError(400, "Invalid cursor");
        const limit = Math.min(Math.max(Number(ctx.url.searchParams.get("limit") ?? 50) || 50, 1), 200);
        const list = ctx.url.searchParams.get("list");
        if (list !== null && !isActivityList(list)) throw new HttpError(400, "Unknown list");
        // Organization admins see everything, including limits set on people and personal shares.
        const unitIds = unitId === access.tree.root.id && access.canAdmin(unitId) ? null : access.tree.subtree(unitId).map((u) => u.id);
        const entries = await org!.listAudit({ unitIds, actions: list === null ? undefined : ACTIVITY_LISTS[list], before, limit });
        const people = new Map(
          (await org!.getUsers([...new Set(entries.flatMap((e) => [e.actorId, ...(e.targetUserId ? [e.targetUserId] : [])]))])).map((p) => [p.userId, p]),
        );
        ctx.send(200, {
          entries: entries.map((entry) => ({
            ...entry,
            actor: publicUser(people.get(entry.actorId), entry.actorId),
            target: entry.targetUserId ? publicUser(people.get(entry.targetUserId), entry.targetUserId) : null,
            unitName: entry.unitId ? access.tree.byId.get(entry.unitId)?.name ?? null : null,
          })),
          next: entries.length === limit ? entries.at(-1)!.id : null,
        });
        return "/v1/org/audit";
      }
    }

    if (parts[0] === "shares") {
      // POST /v1/shares
      if (parts.length === 1 && method === "POST") {
        const body = await readJson(ctx.request, MAX_JSON);
        const kind = body.kind as ShareableKind;
        if (!(SHAREABLE_KINDS as readonly string[]).includes(kind)) throw new HttpError(400, "kind must be template or document");
        const recordId = text(body.recordId, "recordId", RECORD_ID);
        const target = body.target as { type?: unknown; id?: unknown } | undefined;
        if (!target || (target.type !== "user" && target.type !== "unit")) throw new HttpError(400, "target.type must be user or unit");
        const targetId = text(target.id, "target.id", RECORD_ID);
        // An admin by group only: whether they still are can't be checked later, so nobody would see the share.
        if (access.memberships.length === 0 && !isNamedAdmin(user)) {
          throw new HttpError(409, "Add yourself to a unit on the Admin page before you share, so people can see it comes from someone in the organization.", "no_unit");
        }
        const record = await records.get(user.userId, kind, recordId);
        if (!record || record.deleted) throw new HttpError(404, "Sync this item before sharing it", "not_synced");
        if (target.type === "user") {
          if (targetId === user.userId) throw new HttpError(400, "That's you");
          if ((await org!.membershipsOfUser(targetId)).length === 0) throw new HttpError(404, "They aren't in this organization", "unknown_user");
        } else if (!access.canShareToUnit(targetId)) {
          throw new HttpError(403, "You can share with units you belong to. Publishers and admins can share with the units they manage.", "forbidden");
        }
        const share: Share = { id: randomUUID(), ownerId: user.userId, kind, recordId, target: { type: target.type, id: targetId }, createdAt: new Date().toISOString() };
        await org!.createShare(share);
        const saved = (await org!.sharesByOwner(user.userId)).find(
          (s) => s.kind === kind && s.recordId === recordId && s.target.type === share.target.type && s.target.id === targetId,
        )!;
        await audit(user, "share.create", target.type === "unit" ? targetId : null, target.type === "user" ? targetId : null, { shareId: saved.id, kind });
        ctx.send(201, { id: saved.id, kind, recordId, target: saved.target, createdAt: saved.createdAt });
        return "/v1/shares";
      }

      // GET /v1/shares/outgoing
      if (parts.length === 2 && parts[1] === "outgoing" && method === "GET") {
        const shares = await org!.sharesByOwner(user.userId);
        const people = new Map((await org!.getUsers(shares.filter((s) => s.target.type === "user").map((s) => s.target.id))).map((p) => [p.userId, p]));
        ctx.send(200, {
          shares: shares.map((share) => ({
            id: share.id,
            kind: share.kind,
            recordId: share.recordId,
            createdAt: share.createdAt,
            target: {
              ...share.target,
              name:
                share.target.type === "unit"
                  ? access.tree.byId.get(share.target.id)?.name ?? null
                  : people.get(share.target.id)?.name ?? people.get(share.target.id)?.email ?? null,
            },
          })),
        });
        return "/v1/shares/outgoing";
      }

      // GET /v1/shares/incoming
      if (parts.length === 2 && parts[1] === "incoming" && method === "GET") {
        const shares = (await org!.sharesForTargets(user.userId, [...access.reach()])).filter((s) => s.ownerId !== user.userId);
        // One entry per item: the broadest share wins, so something shared org-wide is never listed as a team's.
        const depth = (share: Share) => (share.target.type === "unit" ? access.tree.path(share.target.id).length : Infinity);
        const broadest = new Map<string, Share>();
        for (const share of shares) {
          const key = `${share.ownerId}\u0000${share.kind}\u0000${share.recordId}`;
          const current = broadest.get(key);
          if (!current || depth(share) < depth(current)) broadest.set(key, share);
        }
        const unique = [...broadest.values()];
        const ownerIds = [...new Set(unique.map((s) => s.ownerId))];
        const owners = new Map((await org!.getUsers(ownerIds)).map((p) => [p.userId, p]));
        // People who left the organization no longer share with it.
        const stillMembers = new Set(
          (await Promise.all(ownerIds.map(async (id) => ((await ownerIsIn(id, owners.get(id))) ? id : null)))).filter(Boolean),
        );
        const items = await Promise.all(
          unique
            .filter((share) => stillMembers.has(share.ownerId))
            .map(async (share) => {
              const record = await sharedRecord(share);
              if (!record) return null;
              return {
                id: share.id,
                kind: share.kind,
                recordId: share.recordId,
                title: titleOf(record.data),
                updatedAt: record.updatedAt,
                sharedAt: share.createdAt,
                owner: publicUser(owners.get(share.ownerId), share.ownerId),
                via: share.target.type === "unit" ? { type: "unit", id: share.target.id, name: access.tree.byId.get(share.target.id)?.name ?? null } : { type: "user" },
              };
            }),
        );
        ctx.send(200, { shares: items.filter(Boolean) });
        return "/v1/shares/incoming";
      }

      if (parts.length >= 2) {
        const share = await org!.getShare(text(parts[1], "id", RECORD_ID));
        if (!share) throw new HttpError(404, "Not found");
        // The same reply as for a share that doesn't exist; only the activity log tells them apart.
        if (!(await canSeeShare(access, user, share))) throw new HttpError(404, "Not found", undefined, "not_shared");

        // DELETE /v1/shares/:id
        if (parts.length === 2 && method === "DELETE") {
          const allowed = share.ownerId === user.userId || (share.target.type === "unit" && access.canModerateUnit(share.target.id));
          if (!allowed) throw new HttpError(403, "Only the person who shared it, or a Publisher or admin of the unit, can remove it", "forbidden");
          await org!.deleteShare(share.id);
          await audit(user, "share.remove", share.target.type === "unit" ? share.target.id : null, share.target.type === "user" ? share.target.id : null, { shareId: share.id, kind: share.kind });
          ctx.send(204);
          return "/v1/shares/:id";
        }

        // Below: reading the item or its images. Someone who left the organization no longer shares with it.
        const [owner] = await org!.getUsers([share.ownerId]);
        const record = share.ownerId === user.userId || (await ownerIsIn(share.ownerId, owner)) ? await sharedRecord(share) : null;
        if (!record) throw new HttpError(404, "This item is no longer shared", "gone");

        // GET /v1/shares/:id
        if (parts.length === 2 && method === "GET") {
          if (share.ownerId !== user.userId) {
            await activity.count({
              actorId: user.userId,
              action: "share.view",
              unitId: share.target.type === "unit" ? share.target.id : null,
              targetUserId: share.ownerId,
              detail: { shareId: share.id, kind: share.kind, recordId: share.recordId },
            });
          }
          ctx.send(200, {
            id: share.id,
            kind: share.kind,
            recordId: share.recordId,
            owner: publicUser(owner, share.ownerId),
            record: { version: record.version, updatedAt: record.updatedAt, data: JSON.parse(record.data ?? "null") as unknown },
          });
          return "/v1/shares/:id";
        }

        // GET /v1/shares/:id/assets/:hash: only images the shared item uses.
        if (parts.length === 4 && parts[2] === "assets" && method === "GET") {
          const hash = parts[3];
          if (!ASSET_HASH.test(hash) || !record.data?.includes(`a11y-asset:${hash}`)) throw new HttpError(404, "Not found");
          const blob = await blobs.get(share.ownerId, hash);
          if (!blob) throw new HttpError(404, "Not found");
          ctx.response.writeHead(200, {
            "Content-Type": blob.contentType,
            "Content-Length": String(blob.bytes.length),
            "Cache-Control": "private, max-age=3600",
          });
          ctx.response.end(Buffer.from(blob.bytes));
          return "/v1/shares/:id/assets/:hash";
        }
      }
    }

    throw new HttpError(404, "Not found");
  }

  return {
    enabled,
    touch,
    joinOnSignIn,
    describe,
    requireMember,
    limitFor,
    usageOf,
    route,
    /** A request without a usable token. There is no knowing who sent it. */
    async onTokenRefused(reason: "missing" | "invalid") {
      if (enabled) await activity.count({ actorId: "", action: "token.refused", unitId: null, targetUserId: null, detail: { reason } });
    },
    /** A signed-in person was refused something: a role they lack, an item not shared with them, a dead invitation. */
    async onRefused(user: Identity, method: string, parts: string[], error: HttpError) {
      const reason = error.denied ?? (error.status === 403 || error.code === "invite_invalid" ? (error.code ?? "forbidden") : null);
      if (!enabled || !reason) return;
      await activity.count({
        actorId: user.userId,
        action: "access.denied",
        unitId: null,
        targetUserId: null,
        detail: { reason, route: `${method} ${routePattern(parts)}` },
      });
    },
    async onRecordSaved(userId: string, kind: RecordKind, recordId: string, created: boolean) {
      if (!enabled) return;
      await activity.count({ actorId: userId, action: created ? "record.create" : "record.update", unitId: null, targetUserId: null, detail: { kind, recordId } });
    },
    /** Writes the counts still waiting, before the server stops. */
    flushActivity: () => activity.flush(),
    /** A record was removed: what was shared of it goes too. */
    async onRecordRemoved(userId: string, kind: string, id: string) {
      if (enabled) await activity.count({ actorId: userId, action: "record.remove", unitId: null, targetUserId: null, detail: { kind, recordId: id } });
      if (enabled && (SHAREABLE_KINDS as readonly string[]).includes(kind)) await org!.deleteSharesOfRecord(userId, kind as ShareableKind, id);
    },
    /** DELETE /v1/me/data: what the user shared goes with their data. Memberships stay. */
    async onAllDataRemoved(userId: string, removed: { records: number; bytes: number }) {
      if (!enabled) return;
      await activity.write({ actorId: userId, action: "data.wipe", unitId: null, targetUserId: null, detail: { ...removed } });
      await org!.deleteSharesOfOwner(userId);
    },
  };
}

export type OrgFeatures = ReturnType<typeof createOrgFeatures>;
