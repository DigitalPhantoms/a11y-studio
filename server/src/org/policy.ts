/**
 * Who may do what in an organization, as plain functions over the unit tree
 * and a user's memberships. Everything the HTTP layer allows goes through
 * here, so the rules are tested in one place (server/test/org-policy.test.ts).
 *
 * - A role in a unit applies to every unit below it. The highest role wins.
 * - Organization admins named in the server's settings (A11Y_ORG_ADMINS,
 *   A11Y_ORG_ADMIN_GROUPS) are admins of the root unit.
 * - Only an admin of the unit, or of one above it, makes someone an admin
 *   there. An invitation link never does: whoever holds it could use it.
 * - Something shared with a unit reaches everyone in it and in the units
 *   below it.
 * - A unit's limit can only tighten its parent's: the lowest along the path
 *   from the root applies. Someone in several units gets the most generous.
 */
import { UNIT_LEVELS, limitKey, type Limit, type Membership, type Role, type Unit, type UnitLevel } from "./types.ts";

const RANK: Record<Role, number> = { member: 1, publisher: 2, admin: 3 };

export function higherRole(a: Role | undefined, b: Role | undefined): Role | undefined {
  if (!a) return b;
  if (!b) return a;
  return RANK[a] >= RANK[b] ? a : b;
}

export function atLeast(role: Role | undefined, needed: Role) {
  return role !== undefined && RANK[role] >= RANK[needed];
}

/** Links go to whoever opens them, so they can't make anyone an admin. An admin promotes people by name. */
export function linkCanGrant(role: Role) {
  return role !== "admin";
}

/** The level a new unit under `parent` gets, or null if teams can't have sub-units. */
export function childLevel(parent: UnitLevel): UnitLevel | null {
  const index = UNIT_LEVELS.indexOf(parent);
  return UNIT_LEVELS[index + 1] ?? null;
}

export class UnitTree {
  readonly byId: Map<string, Unit>;
  readonly children: Map<string, Unit[]>;
  readonly root: Unit;

  constructor(units: Unit[]) {
    this.byId = new Map(units.map((unit) => [unit.id, unit]));
    this.children = new Map();
    let root: Unit | undefined;
    for (const unit of units) {
      if (unit.parentId === null) root ??= unit;
      else {
        const list = this.children.get(unit.parentId) ?? [];
        list.push(unit);
        this.children.set(unit.parentId, list);
      }
    }
    if (!root) throw new Error("The organization has no root unit.");
    this.root = root;
  }

  /** The unit and the units above it, nearest first. */
  path(unitId: string): Unit[] {
    const path: Unit[] = [];
    const seen = new Set<string>();
    let current = this.byId.get(unitId);
    while (current && !seen.has(current.id)) {
      path.push(current);
      seen.add(current.id);
      current = current.parentId === null ? undefined : this.byId.get(current.parentId);
    }
    return path;
  }

  /** The unit and every unit below it. */
  subtree(unitId: string): Unit[] {
    const start = this.byId.get(unitId);
    if (!start) return [];
    const result: Unit[] = [];
    const stack = [start];
    const seen = new Set<string>();
    while (stack.length > 0) {
      const unit = stack.pop()!;
      if (seen.has(unit.id)) continue;
      seen.add(unit.id);
      result.push(unit);
      stack.push(...(this.children.get(unit.id) ?? []));
    }
    return result;
  }
}

/** One user's standing in the organization. */
export class Access {
  readonly tree: UnitTree;
  readonly memberships: Membership[];
  readonly configAdmin: boolean;
  private readonly direct: Map<string, Role>;

  constructor(tree: UnitTree, memberships: Membership[], configAdmin: boolean) {
    this.tree = tree;
    this.memberships = memberships.filter((membership) => tree.byId.has(membership.unitId));
    this.configAdmin = configAdmin;
    this.direct = new Map(this.memberships.map((membership) => [membership.unitId, membership.role]));
  }

  /** In the organization: a member of some unit, or an admin named in the settings. */
  get isMember() {
    return this.configAdmin || this.memberships.length > 0;
  }

  /** The role that applies in `unitId`: the highest held there or above. */
  roleIn(unitId: string): Role | undefined {
    let role: Role | undefined;
    for (const unit of this.tree.path(unitId)) role = higherRole(role, this.direct.get(unit.id));
    if (this.configAdmin && this.tree.byId.has(unitId)) role = "admin";
    return role;
  }

  directRole(unitId: string) {
    return this.direct.get(unitId);
  }

  canAdmin(unitId: string) {
    return atLeast(this.roleIn(unitId), "admin");
  }

  /** Admin of the unit above, which is who may rename or remove a unit's place in the tree. */
  canAdminParentOf(unitId: string) {
    const unit = this.tree.byId.get(unitId);
    if (!unit) return false;
    return unit.parentId === null ? this.canAdmin(unit.id) : this.canAdmin(unit.parentId);
  }

  /** Units this user administers (each with everything below it). */
  adminUnits(): Unit[] {
    return [...this.tree.byId.values()].filter((unit) => this.canAdmin(unit.id));
  }

  /** Members share with units they belong to; publishers and admins with their units and those below. */
  canShareToUnit(unitId: string) {
    if (!this.tree.byId.has(unitId)) return false;
    return this.direct.has(unitId) || atLeast(this.roleIn(unitId), "publisher");
  }

  /** Publishers and admins of the unit can take down what was shared with it. */
  canModerateUnit(unitId: string) {
    return atLeast(this.roleIn(unitId), "publisher");
  }

  /**
   * Units whose shares reach this user: the units they are in and every unit
   * above those (a share with a department reaches its teams).
   */
  reach(): Set<string> {
    const units = new Set<string>();
    for (const membership of this.memberships) for (const unit of this.tree.path(membership.unitId)) units.add(unit.id);
    if (this.configAdmin) units.add(this.tree.root.id);
    return units;
  }
}

type Field = keyof Limit;
const FIELDS: Field[] = ["maxBytes", "maxRecords"];

/** Undefined: nothing set along the path. Otherwise the tightest value set on it. */
function pathCap(tree: UnitTree, unitId: string, limits: Map<string, Limit>, field: Field): number | undefined {
  let cap: number | undefined;
  for (const unit of tree.path(unitId)) {
    const value = limits.get(limitKey({ type: "unit", id: unit.id }))?.[field];
    if (value !== null && value !== undefined) cap = cap === undefined ? value : Math.min(cap, value);
  }
  return cap;
}

/** Null is "no limit", which is more generous than any number. */
function moreGenerous(a: number | null, b: number | null) {
  if (a === null || b === null) return null;
  return Math.max(a, b);
}

/**
 * The limit that applies to one user. A per-user limit (set by an
 * organization admin) wins; otherwise each of the user's units gives the
 * tightest limit on its path, or the server default where none is set, and
 * the most generous of those applies.
 */
export function effectiveLimit(options: {
  tree: UnitTree | null;
  memberships: Membership[];
  limits: Map<string, Limit>;
  userId: string;
  defaults: Limit;
}): Limit {
  const own = options.limits.get(limitKey({ type: "user", id: options.userId }));
  const result: Limit = { maxBytes: null, maxRecords: null };
  for (const field of FIELDS) {
    const override = own?.[field];
    if (override !== null && override !== undefined) {
      result[field] = override;
      continue;
    }
    const tree = options.tree;
    if (!tree || options.memberships.length === 0) {
      result[field] = options.defaults[field];
      continue;
    }
    let value: number | null | undefined;
    for (const membership of options.memberships) {
      const candidate = pathCap(tree, membership.unitId, options.limits, field) ?? options.defaults[field];
      value = value === undefined ? candidate : moreGenerous(value, candidate);
    }
    result[field] = value ?? options.defaults[field];
  }
  return result;
}
