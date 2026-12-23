/** The permission and limit rules in src/org/policy.ts. */
import { describe, expect, it } from "vitest";
import { Access, UnitTree, childLevel, effectiveLimit, linkCanGrant } from "../src/org/policy.ts";
import type { Limit, Membership, Unit } from "../src/org/types.ts";

const at = "2026-01-01T00:00:00.000Z";
const unit = (id: string, parentId: string | null, level: Unit["level"]): Unit => ({ id, parentId, level, name: id, createdAt: at });
const units = [
  unit("root", null, "organization"),
  unit("eng", "root", "department"),
  unit("sales", "root", "department"),
  unit("platform", "eng", "division"),
  unit("web", "platform", "team"),
  unit("api", "platform", "team"),
];
const tree = new UnitTree(units);
const member = (unitId: string, role: Membership["role"], userId = "u"): Membership => ({ unitId, userId, role, createdAt: at });

describe("organization rules", () => {
  it("goes organization, department, division, team, and no deeper", () => {
    expect(childLevel("organization")).toBe("department");
    expect(childLevel("department")).toBe("division");
    expect(childLevel("division")).toBe("team");
    expect(childLevel("team")).toBeNull();
    expect(tree.path("web").map((u) => u.id)).toEqual(["web", "platform", "eng", "root"]);
    expect(tree.subtree("eng").map((u) => u.id).sort()).toEqual(["api", "eng", "platform", "web"]);
  });

  it("lets an admin manage their unit and everything below it, and nothing else", () => {
    const access = new Access(tree, [member("eng", "admin")], false);
    expect(access.canAdmin("eng")).toBe(true);
    expect(access.canAdmin("web")).toBe(true);
    expect(access.canAdmin("root")).toBe(false);
    expect(access.canAdmin("sales")).toBe(false);
    // Renaming or removing a unit's place needs the unit above.
    expect(access.canAdminParentOf("platform")).toBe(true);
    expect(access.canAdminParentOf("eng")).toBe(false);
    expect(access.adminUnits().map((u) => u.id).sort()).toEqual(["api", "eng", "platform", "web"]);
  });

  it("stops each level of admin at their own unit", () => {
    const manages = (unitId: string) => units.map((u) => u.id).filter((id) => new Access(tree, [member(unitId, "admin")], false).canAdmin(id));
    expect(manages("root")).toEqual(["root", "eng", "sales", "platform", "web", "api"]);
    expect(manages("eng")).toEqual(["eng", "platform", "web", "api"]);
    expect(manages("platform")).toEqual(["platform", "web", "api"]);
    expect(manages("web")).toEqual(["web"]);
  });

  it("never lets a link make an admin", () => {
    expect(linkCanGrant("member")).toBe(true);
    expect(linkCanGrant("publisher")).toBe(true);
    expect(linkCanGrant("admin")).toBe(false);
  });

  it("uses the highest role held in the unit or above it", () => {
    const access = new Access(tree, [member("platform", "publisher"), member("web", "member")], false);
    expect(access.roleIn("web")).toBe("publisher");
    expect(access.roleIn("platform")).toBe("publisher");
    expect(access.roleIn("eng")).toBeUndefined();
  });

  it("lets members share with their own units, and publishers with the units they manage", () => {
    const memberOfWeb = new Access(tree, [member("web", "member")], false);
    expect(memberOfWeb.canShareToUnit("web")).toBe(true);
    expect(memberOfWeb.canShareToUnit("platform")).toBe(false);
    expect(memberOfWeb.canShareToUnit("api")).toBe(false);
    expect(memberOfWeb.canModerateUnit("web")).toBe(false);

    const publisherOfPlatform = new Access(tree, [member("platform", "publisher")], false);
    expect(publisherOfPlatform.canShareToUnit("platform")).toBe(true);
    expect(publisherOfPlatform.canShareToUnit("api")).toBe(true);
    expect(publisherOfPlatform.canShareToUnit("eng")).toBe(false);
    expect(publisherOfPlatform.canModerateUnit("web")).toBe(true);
    expect(publisherOfPlatform.canAdmin("web")).toBe(false);
  });

  it("delivers what is shared with a unit to everyone in it and below it", () => {
    const access = new Access(tree, [member("web", "member")], false);
    expect([...access.reach()].sort()).toEqual(["eng", "platform", "root", "web"]);
    expect(access.reach().has("api")).toBe(false);
    expect(access.reach().has("sales")).toBe(false);
  });

  it("makes admins named in the settings admins of the whole organization", () => {
    const access = new Access(tree, [], true);
    expect(access.isMember).toBe(true);
    expect(access.canAdmin("root")).toBe(true);
    expect(access.canAdmin("api")).toBe(true);
    expect(new Access(tree, [], false).isMember).toBe(false);
  });

  it("ignores memberships of units that no longer exist", () => {
    const access = new Access(tree, [member("gone", "admin")], false);
    expect(access.isMember).toBe(false);
  });
});

describe("limits", () => {
  const limits = (entries: [string, Limit][]) => new Map(entries);
  const none: Limit = { maxBytes: null, maxRecords: null };

  it("applies the tightest limit on the path from the organization", () => {
    const result = effectiveLimit({
      tree,
      memberships: [member("web", "member")],
      limits: limits([
        ["unit:eng", { maxBytes: 100, maxRecords: null }],
        ["unit:web", { maxBytes: 500, maxRecords: 10 }],
      ]),
      userId: "u",
      defaults: none,
    });
    expect(result).toEqual({ maxBytes: 100, maxRecords: 10 });
  });

  it("gives someone in several units the most generous, with the default where a unit sets none", () => {
    const result = effectiveLimit({
      tree,
      memberships: [member("web", "member"), member("sales", "member")],
      limits: limits([["unit:web", { maxBytes: 100, maxRecords: 5 }]]),
      userId: "u",
      defaults: { maxBytes: 50, maxRecords: null },
    });
    expect(result).toEqual({ maxBytes: 100, maxRecords: null });
  });

  it("lets a personal limit win, field by field", () => {
    const result = effectiveLimit({
      tree,
      memberships: [member("web", "member")],
      limits: limits([
        ["unit:web", { maxBytes: 100, maxRecords: 5 }],
        ["user:u", { maxBytes: 1000, maxRecords: null }],
      ]),
      userId: "u",
      defaults: none,
    });
    expect(result).toEqual({ maxBytes: 1000, maxRecords: 5 });
  });

  it("uses the server default outside an organization", () => {
    expect(effectiveLimit({ tree: null, memberships: [], limits: new Map(), userId: "u", defaults: { maxBytes: 7, maxRecords: 3 } })).toEqual({
      maxBytes: 7,
      maxRecords: 3,
    });
  });
});
