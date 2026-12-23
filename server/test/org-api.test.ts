/**
 * Organizations and sharing over HTTP (A11Y_ORG=on): joining, units, roles,
 * invitations, limits, sharing, and the activity log. Development sign-in
 * (`dev:<name>`, verified email <name>@example.com) stands in for a provider.
 */
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp, type AppOptions } from "../src/app.ts";
import { createDevVerifier } from "../src/auth.ts";
import { readServerConfig } from "../src/config.ts";
import { createSqlOrgRepository, createSqliteOrgDriver } from "../src/org/sql.ts";
import { createMemoryBlobs, createMemoryRecords } from "../src/repos/memory.ts";

const APP_ORIGIN = "https://studio.example.test";
const servers: Server[] = [];

async function start(extra: Partial<AppOptions> = {}) {
  const handle = createApp({
    records: createMemoryRecords(),
    blobs: createMemoryBlobs(),
    verifier: createDevVerifier(),
    allowedOrigins: [APP_ORIGIN],
    log: () => undefined,
    ...extra,
  });
  const server = createServer((request, response) => void handle(request, response));
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function call(user: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        Authorization: `Bearer dev:${user}`,
        Origin: APP_ORIGIN,
        ...(body !== undefined && !(body instanceof Uint8Array) ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : body instanceof Uint8Array ? body : JSON.stringify(body),
    });
    const type = response.headers.get("content-type") ?? "";
    // Replies are read loosely here; the assertions say what they must contain.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test-only reading of JSON replies
    const json = type.includes("application/json") ? ((await response.json()) as Record<string, any>) : {};
    return { status: response.status, json, response };
  }
  return { base, call };
}

afterAll(async () => {
  await Promise.all(servers.map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
});

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==", "base64");
const PNG_HASH = `sha256-${createHash("sha256").update(PNG).digest("hex")}`;

describe("organizations", () => {
  let api: Awaited<ReturnType<typeof start>>;
  let rootId: string;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    const org = await createSqlOrgRepository(await createSqliteOrgDriver(":memory:"));
    api = await start({
      org,
      orgSettings: { enabled: true, name: "Example Org", admins: ["dev:root"], adminGroups: [], join: "invite", joinDomains: [] },
    });
  });

  it("keeps people outside the organization out of its data until they join", async () => {
    const me = await api.call("alice", "GET", "/v1/me");
    expect(me.json.org).toMatchObject({ name: "Example Org", member: false, admin: false });
    expect((await api.call("alice", "GET", "/v1/records")).json).toMatchObject({ code: "not_member" });
    expect((await api.call("alice", "GET", "/v1/org")).status).toBe(403);

    const root = await api.call("root", "GET", "/v1/me");
    expect(root.json.org).toMatchObject({ member: true, admin: true, organizationAdmin: true, configAdmin: true });
    rootId = root.json.org.rootId;
  });

  it("builds departments, divisions and teams, and no deeper", async () => {
    const create = async (parentId: string, name: string) => {
      const result = await api.call("root", "POST", "/v1/org/units", { parentId, name });
      expect(result.status).toBe(201);
      return result.json;
    };
    const eng = await create(rootId, "Engineering");
    expect(eng.level).toBe("department");
    ids.eng = eng.id;
    const platform = await create(eng.id, "Platform");
    expect(platform.level).toBe("division");
    ids.platform = platform.id;
    ids.web = (await create(platform.id, "Web")).id;
    ids.apiTeam = (await create(platform.id, "API")).id;
    const tooDeep = await api.call("root", "POST", "/v1/org/units", { parentId: ids.web, name: "Nope" });
    expect(tooDeep).toMatchObject({ status: 409, json: { code: "too_deep" } });
    const listed = await api.call("root", "GET", "/v1/org");
    expect(listed.json.units.map((u: { name: string }) => u.name).sort()).toEqual(["API", "Engineering", "Example Org", "Platform", "Web"]);
  });

  it("adds people by email: at once if they have signed in, otherwise when they first do", async () => {
    // alice signed in above, so she is added straight away.
    const added = await api.call("root", "POST", `/v1/org/units/${rootId}/invites`, { email: "Alice@Example.com", role: "member" });
    expect(added.json.added).toMatchObject({ userId: "dev:alice", role: "member" });
    expect((await api.call("alice", "GET", "/v1/records")).status).toBe(200);

    // carol hasn't: she joins Web when she signs in with that verified email.
    const invited = await api.call("root", "POST", `/v1/org/units/${ids.web}/invites`, { email: "carol@example.com" });
    expect(invited.status).toBe(201);
    expect(invited.json.token).toBeUndefined();
    const carol = await api.call("carol", "GET", "/v1/me");
    expect(carol.json.org.units).toEqual([{ id: ids.web, name: "Web", level: "team", role: "member" }]);
  });

  it("adds people with an invite link that is used up and can be withdrawn", async () => {
    const created = await api.call("root", "POST", `/v1/org/units/${ids.platform}/invites`, { role: "publisher", maxUses: 1 });
    expect(created.status).toBe(201);
    const token = created.json.token as string;
    expect(token.length).toBeGreaterThan(30);
    // Only the hash is kept: listing never shows the token.
    const listed = await api.call("root", "GET", `/v1/org/units/${ids.platform}/invites`);
    expect(JSON.stringify(listed.json)).not.toContain(token);

    const accepted = await api.call("dave", "POST", "/v1/org/invites/accept", { token });
    expect(accepted.json).toMatchObject({ role: "publisher", unit: { id: ids.platform } });
    expect((await api.call("erin", "POST", "/v1/org/invites/accept", { token })).status).toBe(410);
    expect((await api.call("erin", "POST", "/v1/org/invites/accept", { token: "x".repeat(40) })).status).toBe(410);

    const second = await api.call("root", "POST", `/v1/org/units/${ids.platform}/invites`, {});
    expect((await api.call("root", "DELETE", `/v1/org/invites/${second.json.invite.id}`)).status).toBe(204);
    expect((await api.call("erin", "POST", "/v1/org/invites/accept", { token: second.json.token })).status).toBe(410);
  });

  it("lets a department admin manage their department and nothing above it", async () => {
    await api.call("bob", "GET", "/v1/me");
    expect((await api.call("root", "PUT", `/v1/org/units/${ids.eng}/members/dev:bob`, { role: "admin" })).status).toBe(200);
    expect((await api.call("root", "PUT", `/v1/org/units/${ids.eng}/members/dev:nobody`, { role: "member" })).json.code).toBe("unknown_user");

    expect((await api.call("bob", "POST", "/v1/org/units", { parentId: ids.eng, name: "Data" })).status).toBe(201);
    expect((await api.call("bob", "POST", "/v1/org/units", { parentId: rootId, name: "Mine" })).status).toBe(403);
    expect((await api.call("bob", "PATCH", `/v1/org/units/${rootId}`, { name: "Renamed" })).status).toBe(403);
    const members = await api.call("bob", "GET", `/v1/org/units/${ids.eng}/members?subtree=1`);
    expect(members.json.members.map((m: { userId: string }) => m.userId).sort()).toEqual(["dev:bob", "dev:carol", "dev:dave"]);
    expect(members.json.members[0]).toHaveProperty("usage");
    // Can't lock himself out of the only admin role he has there.
    expect((await api.call("bob", "PUT", `/v1/org/units/${ids.eng}/members/dev:bob`, { role: "member" })).json.code).toBe("self_lockout");
    expect((await api.call("bob", "DELETE", `/v1/org/units/${ids.eng}/members/dev:bob`)).json.code).toBe("self_lockout");
    // carol, a member, can't administer anything.
    expect((await api.call("carol", "GET", `/v1/org/units/${ids.web}/members`)).status).toBe(403);
  });

  it("enforces limits: a unit's can only tighten, and a personal one wins", async () => {
    expect((await api.call("bob", "PUT", `/v1/org/units/${ids.eng}/limits`, { maxRecords: 1, maxBytes: null })).status).toBe(200);
    // Web asks for more, but Engineering's limit applies.
    await api.call("root", "PUT", `/v1/org/units/${ids.web}/limits`, { maxRecords: 100 });
    const first = await api.call("carol", "PUT", "/v1/records/template/t1", { data: { title: "Carol's template", logo: "a11y-asset:" + PNG_HASH }, baseVersion: null });
    expect(first.status).toBe(200);
    ids.t1Version = first.json.version;
    const second = await api.call("carol", "PUT", "/v1/records/template/t2", { data: { title: "Two" }, baseVersion: null });
    expect(second).toMatchObject({ status: 413, json: { code: "quota" } });
    // Updating what she has is still fine.
    const update = await api.call("carol", "PUT", "/v1/records/template/t1", { data: { title: "Carol's template", logo: "a11y-asset:" + PNG_HASH }, baseVersion: ids.t1Version });
    expect(update.status).toBe(200);
    ids.t1Version = update.json.version;

    expect((await api.call("bob", "PUT", "/v1/org/users/dev:carol/limits", { maxRecords: 5 })).status).toBe(403);
    expect((await api.call("root", "PUT", "/v1/org/users/dev:carol/limits", { maxRecords: 5 })).status).toBe(200);
    expect((await api.call("carol", "PUT", "/v1/records/template/t2", { data: { title: "Two" }, baseVersion: null })).status).toBe(200);
    const me = await api.call("carol", "GET", "/v1/me");
    expect(me.json).toMatchObject({ usage: { records: 2 }, limit: { maxRecords: 5 } });
    const detail = await api.call("bob", "GET", "/v1/org/users/dev:carol");
    expect(detail.json).toMatchObject({ personalLimit: { maxRecords: 5 }, usage: { records: 2 } });
  });

  it("shares with a person: they can read it and its images; others can't", async () => {
    expect((await api.call("carol", "PUT", `/v1/assets/${PNG_HASH}`, new Uint8Array(PNG), { "Content-Type": "image/png" })).status).toBe(204);
    const found = await api.call("carol", "GET", "/v1/org/users?q=ali");
    expect(found.json.users).toEqual([{ userId: "dev:alice", name: "alice", email: "alice@example.com" }]);
    expect((await api.call("carol", "GET", "/v1/org/users?q=ali&scope=all")).status).toBe(403);

    const share = await api.call("carol", "POST", "/v1/shares", { kind: "template", recordId: "t1", target: { type: "user", id: "dev:alice" } });
    expect(share.status).toBe(201);
    ids.share = share.json.id;
    expect((await api.call("carol", "POST", "/v1/shares", { kind: "template", recordId: "missing", target: { type: "user", id: "dev:alice" } })).json.code).toBe("not_synced");
    expect((await api.call("carol", "POST", "/v1/shares", { kind: "template", recordId: "t1", target: { type: "user", id: "dev:mallory" } })).json.code).toBe("unknown_user");

    const incoming = await api.call("alice", "GET", "/v1/shares/incoming");
    expect(incoming.json.shares).toEqual([
      expect.objectContaining({ id: ids.share, kind: "template", title: "Carol's template", owner: { userId: "dev:carol", name: "carol", email: "carol@example.com" }, via: { type: "user" } }),
    ]);
    const opened = await api.call("alice", "GET", `/v1/shares/${ids.share}`);
    expect(opened.json.record.data).toMatchObject({ title: "Carol's template" });
    const image = await api.call("alice", "GET", `/v1/shares/${ids.share}/assets/${PNG_HASH}`);
    expect(image.status).toBe(200);
    expect(Buffer.from(await image.response.arrayBuffer()).equals(PNG)).toBe(true);
    // Only images the shared item uses.
    expect((await api.call("alice", "GET", `/v1/shares/${ids.share}/assets/sha256-${"0".repeat(64)}`)).status).toBe(404);
    // dave is in the organization, but it wasn't shared with him.
    expect((await api.call("dave", "GET", `/v1/shares/${ids.share}`)).status).toBe(404);
    expect((await api.call("mallory", "GET", `/v1/shares/${ids.share}`)).status).toBe(403);
    // Only carol can withdraw it.
    expect((await api.call("alice", "DELETE", `/v1/shares/${ids.share}`)).status).toBe(403);
  });

  it("shares with units: members with their own, publishers with the units they manage, reaching everyone below", async () => {
    expect((await api.call("carol", "POST", "/v1/shares", { kind: "template", recordId: "t1", target: { type: "unit", id: ids.web } })).status).toBe(201);
    expect((await api.call("carol", "POST", "/v1/shares", { kind: "template", recordId: "t1", target: { type: "unit", id: ids.platform } })).status).toBe(403);

    await api.call("dave", "PUT", "/v1/records/document/d1", { data: { title: "Platform handbook" }, baseVersion: null });
    const toPlatform = await api.call("dave", "POST", "/v1/shares", { kind: "document", recordId: "d1", target: { type: "unit", id: ids.platform } });
    expect(toPlatform.status).toBe(201);
    // carol is in Web, under Platform, so she sees it; alice (in the organization only) doesn't.
    expect((await api.call("carol", "GET", "/v1/shares/incoming")).json.shares.map((s: { title: string }) => s.title)).toContain("Platform handbook");
    expect((await api.call("alice", "GET", "/v1/shares/incoming")).json.shares.map((s: { title: string }) => s.title)).not.toContain("Platform handbook");
    // An admin above can see and take down what was shared with the unit.
    const listed = await api.call("bob", "GET", `/v1/org/units/${ids.platform}/shares`);
    expect(listed.json.shares).toEqual([expect.objectContaining({ title: "Platform handbook", owner: expect.objectContaining({ userId: "dev:dave" }) })]);
    expect((await api.call("bob", "DELETE", `/v1/shares/${toPlatform.json.id}`)).status).toBe(204);
    expect((await api.call("carol", "GET", "/v1/shares/incoming")).json.shares.map((s: { title: string }) => s.title)).not.toContain("Platform handbook");

    const outgoing = await api.call("carol", "GET", "/v1/shares/outgoing");
    expect(outgoing.json.shares.map((s: { target: { name: string } }) => s.target.name).sort()).toEqual(["Web", "alice"]);
  });

  it("lists an item shared several ways once, by its broadest share", async () => {
    const incoming = async () => (await api.call("carol", "GET", "/v1/shares/incoming")).json.shares.filter((s: { recordId: string }) => s.recordId === "wide");
    await api.call("root", "PUT", "/v1/records/template/wide", { data: { title: "Letterhead" }, baseVersion: null });
    // root is an admin through the settings and belongs to no unit; people still see what they share.
    expect((await api.call("root", "GET", "/v1/me")).json.org.units).toEqual([]);
    const share = (type: string, id: string) => api.call("root", "POST", "/v1/shares", { kind: "template", recordId: "wide", target: { type, id } });
    await share("user", "dev:carol");
    expect(await incoming()).toEqual([expect.objectContaining({ via: { type: "user" } })]);
    const orgWide = await share("unit", rootId);
    await share("unit", ids.web);
    expect(await incoming()).toEqual([expect.objectContaining({ via: { type: "unit", id: rootId, name: "Example Org" } })]);
    await api.call("root", "DELETE", `/v1/shares/${orgWide.json.id}`);
    expect(await incoming()).toEqual([expect.objectContaining({ via: { type: "unit", id: ids.web, name: "Web" } })]);
  });

  it("stops sharing a record when it is removed", async () => {
    const removed = await api.call("carol", "DELETE", `/v1/records/template/t1?baseVersion=${ids.t1Version}`);
    expect(removed.status).toBe(200);
    expect((await api.call("alice", "GET", "/v1/shares/incoming")).json.shares).toEqual([]);
    expect((await api.call("alice", "GET", `/v1/shares/${ids.share}`)).status).toBe(404);
  });

  it("keeps an activity log: everything for organization admins, their own units for others", async () => {
    const all = await api.call("root", "GET", "/v1/org/audit?limit=200");
    const actions = new Set(all.json.entries.map((e: { action: string }) => e.action));
    for (const action of ["unit.create", "member.add", "invite.create", "invite.accept", "invite.revoke", "limit.set", "share.create", "share.remove"]) {
      expect(actions).toContain(action);
    }
    // No content or titles in the log.
    expect(JSON.stringify(all.json)).not.toContain("Carol's template");
    expect(JSON.stringify(all.json)).not.toContain("Platform handbook");

    const bobs = await api.call("bob", "GET", `/v1/org/audit?unitId=${ids.eng}`);
    expect(bobs.json.entries.length).toBeGreaterThan(0);
    // Only entries about Engineering and the units below it.
    expect(bobs.json.entries.every((e: { unitId: string | null }) => e.unitId !== null && e.unitId !== rootId)).toBe(true);
    expect((await api.call("bob", "GET", `/v1/org/audit?unitId=${rootId}`)).status).toBe(403);
    expect((await api.call("carol", "GET", `/v1/org/audit?unitId=${ids.web}`)).status).toBe(403);

    const page = await api.call("root", "GET", "/v1/org/audit?limit=2");
    expect(page.json.entries).toHaveLength(2);
    const next = await api.call("root", "GET", `/v1/org/audit?limit=2&before=${page.json.next}`);
    expect(next.json.entries[0].id < page.json.entries[1].id).toBe(true);
  });

  it("removes people and units", async () => {
    expect((await api.call("root", "DELETE", `/v1/org/units/${ids.platform}/members/dev:dave`)).status).toBe(204);
    expect((await api.call("dave", "GET", "/v1/records")).json.code).toBe("not_member");
    expect((await api.call("root", "DELETE", `/v1/org/units/${ids.platform}`)).json.code).toBe("has_children");
    expect((await api.call("carol", "DELETE", `/v1/org/units/${ids.apiTeam}`)).status).toBe(403);
    expect((await api.call("bob", "DELETE", `/v1/org/units/${ids.apiTeam}`)).status).toBe(204);
    expect((await api.call("root", "DELETE", `/v1/org/units/${rootId}`)).json.code).toBe("root");
  });
});

describe("who can make someone an admin", () => {
  const admins = { organization: "orgadmin", department: "deptadmin", division: "divadmin", team: "teamadmin" };
  const levels = ["organization", "department", "division", "team"] as const;
  const unitIds: Record<string, string> = {};
  let org: Awaited<ReturnType<typeof createSqlOrgRepository>>;
  let api: Awaited<ReturnType<typeof start>>;

  beforeAll(async () => {
    org = await createSqlOrgRepository(await createSqliteOrgDriver(":memory:"));
    api = await start({
      org,
      orgSettings: { enabled: true, name: "Org", admins: ["dev:root"], adminGroups: [], join: "open", joinDomains: [] },
    });
    unitIds.organization = (await api.call("root", "GET", "/v1/me")).json.org.rootId;
    for (const [index, level] of levels.entries()) {
      if (index > 0) unitIds[level] = (await api.call("root", "POST", "/v1/org/units", { parentId: unitIds[levels[index - 1]], name: level })).json.id;
      await api.call(admins[level], "GET", "/v1/me");
      expect((await api.call("root", "PUT", `/v1/org/units/${unitIds[level]}/members/dev:${admins[level]}`, { role: "admin" })).status).toBe(200);
    }
    for (const user of ["newbie", "publisher"]) await api.call(user, "GET", "/v1/me");
    await api.call("root", "PUT", `/v1/org/units/${unitIds.organization}/members/dev:publisher`, { role: "publisher" });
  });

  it("lets each admin promote people at their own level and below, never above", async () => {
    for (const [own, actor] of levels.entries()) {
      for (const [index, level] of levels.entries()) {
        const expected = index >= own;
        const base = `/v1/org/units/${unitIds[level]}`;
        const label = `${actor} admin at ${level} level`;
        const promoted = await api.call(admins[actor], "PUT", `${base}/members/dev:newbie`, { role: "admin" });
        expect(promoted.status, label).toBe(expected ? 200 : 403);
        const byEmail = await api.call(admins[actor], "POST", `${base}/invites`, { email: "newbie@example.com", role: "admin" });
        expect(byEmail.status, label).toBe(expected ? 200 : 403);
        // Nor can they demote or remove the admins above them.
        if (!expected) {
          expect((await api.call(admins[actor], "PUT", `${base}/members/dev:${admins[level]}`, { role: "member" })).status, label).toBe(403);
          expect((await api.call(admins[actor], "DELETE", `${base}/members/dev:${admins[level]}`)).status, label).toBe(403);
        }
        await api.call("root", "PUT", `${base}/members/dev:newbie`, { role: "member" });
      }
    }
  });

  it("doesn't let publishers or members change roles, their own included", async () => {
    for (const user of ["publisher", "newbie"]) {
      for (const level of levels) {
        expect((await api.call(user, "PUT", `/v1/org/units/${unitIds[level]}/members/dev:${user}`, { role: "admin" })).status).toBe(403);
        expect((await api.call(user, "POST", `/v1/org/units/${unitIds[level]}/invites`, { role: "member" })).status).toBe(403);
      }
    }
  });

  it("refuses admin invitation links, even from an org admin, and ones made earlier", async () => {
    const path = `/v1/org/units/${unitIds.team}/invites`;
    for (const user of ["root", admins.organization, admins.team]) {
      expect(await api.call(user, "POST", path, { role: "admin" })).toMatchObject({ status: 400, json: { code: "admin_link" } });
    }
    const token = "old-admin-link-".padEnd(43, "x");
    await org.createInvite({
      id: "old-admin-link", unitId: unitIds.team, role: "admin", email: null,
      tokenHash: createHash("sha256").update(token).digest("hex"), createdBy: "dev:root",
      createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      maxUses: null, uses: 0, revoked: false,
    });
    expect(await api.call("stranger", "POST", "/v1/org/invites/accept", { token })).toMatchObject({ status: 410, json: { code: "invite_invalid" } });
    // The console lists it as withdrawn.
    expect((await api.call("root", "GET", path)).json.invites).toContainEqual(expect.objectContaining({ id: "old-admin-link", revoked: true }));
  });
});

describe("sharing by an admin who comes from a sign-in group", () => {
  it("needs a unit first, and says so, instead of sharing something nobody sees", async () => {
    const dev = createDevVerifier();
    const api = await start({
      org: await createSqlOrgRepository(await createSqliteOrgDriver(":memory:")),
      orgSettings: { enabled: true, name: "Org", admins: [], adminGroups: ["studio-admins"], join: "open", joinDomains: [] },
      verifier: {
        ...dev,
        verify: async (token) => {
          const identity = await dev.verify(token);
          return identity && { ...identity, groups: token.includes("gina") ? ["studio-admins"] : [] };
        },
      },
    });
    await api.call("reader", "GET", "/v1/me");
    const rootId = (await api.call("gina", "GET", "/v1/me")).json.org.rootId;
    await api.call("gina", "PUT", "/v1/records/template/t", { data: { title: "Notice" }, baseVersion: null });
    const share = () => api.call("gina", "POST", "/v1/shares", { kind: "template", recordId: "t", target: { type: "unit", id: rootId } });
    expect(await share()).toMatchObject({ status: 409, json: { code: "no_unit" } });
    await api.call("gina", "PUT", `/v1/org/units/${rootId}/members/dev:gina`, { role: "admin" });
    expect((await share()).status).toBe(201);
    expect((await api.call("reader", "GET", "/v1/shares/incoming")).json.shares).toEqual([expect.objectContaining({ title: "Notice" })]);
  });
});

describe("joining without an invitation", () => {
  it("adds people at listed email domains, or anyone when sign-up is open", async () => {
    const domain = await start({
      org: await createSqlOrgRepository(await createSqliteOrgDriver(":memory:")),
      orgSettings: { enabled: true, name: "Org", admins: ["dev:root"], adminGroups: [], join: "invite", joinDomains: ["example.com"] },
    });
    expect((await domain.call("zoe", "GET", "/v1/me")).json.org.member).toBe(true);

    const open = await start({
      org: await createSqlOrgRepository(await createSqliteOrgDriver(":memory:")),
      orgSettings: { enabled: true, name: "Org", admins: [], adminGroups: [], join: "open", joinDomains: [] },
    });
    const me = await open.call("yuri", "GET", "/v1/me");
    expect(me.json.org).toMatchObject({ member: true, admin: false });
  });
});

describe("limits without organizations", () => {
  it("applies the server's default per-user limits", async () => {
    const api = await start({ limitDefaults: { maxBytes: 40, maxRecords: null } });
    expect((await api.call("ann", "PUT", "/v1/records/template/a", { data: { title: "short" }, baseVersion: null })).status).toBe(200);
    const big = await api.call("ann", "PUT", "/v1/records/template/b", { data: { title: "x".repeat(50) }, baseVersion: null });
    expect(big).toMatchObject({ status: 413, json: { code: "quota" } });
    expect((await api.call("ann", "GET", "/v1/org")).json.code).toBe("org_disabled");
    expect((await api.call("ann", "GET", "/v1/me")).json).toMatchObject({ org: null, limit: { maxBytes: 40 } });
  });
});

describe("organization settings", () => {
  const base = { A11Y_ALLOWED_ORIGINS: APP_ORIGIN, A11Y_AUTH: "dev" };
  it("needs an admin when organizations are on, and reads sizes with units", () => {
    expect(() => readServerConfig({ ...base, A11Y_ORG: "on" })).toThrow(/A11Y_ORG_ADMINS/);
    const config = readServerConfig({
      ...base,
      A11Y_ORG: "on",
      A11Y_ORG_ADMINS: "Admin@Example.com, auth0|123",
      A11Y_ORG_JOIN_DOMAINS: "@Example.org",
      A11Y_DEFAULT_MAX_BYTES: "500MB",
      A11Y_DEFAULT_MAX_RECORDS: "1000",
    });
    expect(config.org).toMatchObject({ enabled: true, admins: ["admin@example.com", "auth0|123"], joinDomains: ["example.org"] });
    expect(config.limitDefaults).toEqual({ maxBytes: 500 * 1024 * 1024, maxRecords: 1000 });
    expect(() => readServerConfig({ ...base, A11Y_DEFAULT_MAX_BYTES: "lots" })).toThrow(/size/);
  });
});
