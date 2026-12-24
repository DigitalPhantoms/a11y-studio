"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { formatBytes, formatDateTime } from "../../lib/format";
import { matchesQuery } from "../../lib/library-filter";
import type { AccountInfo, ActivityList, AuditEntry, Limit, OrgMember, OrgUnit, Role } from "../../lib/platform/adapters/org-http";
import { getOrgClient, refreshAccount } from "../../lib/platform/runtime";
import ConfirmAction from "../confirm-action";
import WorkspaceTabs from "../template-studio/workspace-tabs";
import { CHILD_LEVEL, LEVEL_LABELS, OrgGate, ROLE_HELP, errorText, personLabel, roleLabel, useLoad } from "./org-common";

const ROLES: Role[] = ["member", "publisher", "admin"];
/** The server refuses links that make someone an admin: anyone holding the link could use it. */
const LINK_ROLES: Role[] = ["member", "publisher"];
const MB = 1024 * 1024;

/** Reports the result of an action in the status line under the tabs. */
type Announce = (message: string, problem?: boolean) => void;

type TabId = "members" | "add" | "units" | "limits" | "shared" | "activity" | "settings";
const TAB_IDS: TabId[] = ["members", "add", "units", "limits", "shared", "activity", "settings"];

/**
 * Where the admin is, kept in the address as `#unit=<id>&tab=<tab>`: the unit
 * tree and breadcrumb are real links, so Back, reload and a shared link all
 * return to the same unit and tab.
 */
function subscribeHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

function useLocation() {
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash, () => "");
  const params = new URLSearchParams(hash.slice(1));
  const tab = params.get("tab");
  return { unitId: params.get("unit"), tab: TAB_IDS.includes(tab as TabId) ? (tab as TabId) : null };
}

function hrefFor(unitId: string, tab: TabId) {
  return `#${new URLSearchParams({ unit: unitId, tab })}`;
}

/** Switching tabs replaces the history entry rather than adding one, so Back leaves the unit, not the tab. */
function replaceTab(unitId: string, tab: TabId) {
  window.history.replaceState(window.history.state, "", hrefFor(unitId, tab));
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

/** The admin console: the organization's units, and for the chosen one its people, invitations, limits, shares and activity. */
export default function AdminConsole() {
  return (
    <OrgGate need="admin" returnTo="/admin">
      {(account) => <Console account={account} />}
    </OrgGate>
  );
}

function Console({ account }: { account: AccountInfo }) {
  const tree = useLoad("org", async () => (await getOrgClient()).org());
  const location = useLocation();
  const units = tree.data?.units ?? [];
  const byId = new Map(units.map((unit) => [unit.id, unit]));
  // Start at the top of what this person manages: the organization, or their highest unit.
  const topmost = units.find((item) => item.canAdmin && !(item.parentId && byId.get(item.parentId)?.canAdmin));
  const chosen = location.unitId ? byId.get(location.unitId) : undefined;
  const unit = chosen?.canAdmin ? chosen : topmost;
  const tab = location.tab ?? "members";
  // The first unit shown keeps focus where the page put it; after that, moving to another unit moves focus to its name.
  const shownUnit = useRef<string | null>(null);
  const unitId = unit?.id ?? null;
  useEffect(() => {
    if (!unitId) return;
    if (shownUnit.current !== null && shownUnit.current !== unitId) document.getElementById("unit-title")?.focus();
    shownUnit.current = unitId;
  }, [unitId]);

  return (
    <>
      <p className="information-lead">
        Manage {account.org!.name}: its departments, divisions and teams, who is in each, what they can store, and what
        has been shared. Accounts and passwords are managed by your sign-in provider.
      </p>
      {tree.error && <p className="settings-status" data-problem>{tree.error}</p>}
      {!tree.data && !tree.error && <p>Loading the organization…</p>}
      {tree.data && unit && (
        <div className="admin-layout">
          <nav className="admin-units" aria-labelledby="admin-units-title">
            <h2 className="admin-units-title" id="admin-units-title">
              Units
            </h2>
            <p className="admin-units-hint">Choose a unit to manage.</p>
            <UnitList units={units} parentId={null} current={unit.id} tab={tab} />
          </nav>
          <UnitPanel
            key={unit.id}
            unit={unit}
            units={units}
            tab={tab}
            organizationAdmin={account.org!.organizationAdmin}
            onTreeChanged={() => {
              tree.reload();
              void refreshAccount({ force: true });
            }}
          />
        </div>
      )}
    </>
  );
}

function UnitList({ units, parentId, current, tab }: { units: OrgUnit[]; parentId: string | null; current: string; tab: TabId }) {
  const children = units.filter((unit) => unit.parentId === parentId).sort((a, b) => a.name.localeCompare(b.name));
  if (children.length === 0) return null;
  return (
    <ul>
      {children.map((unit) => (
        <li key={unit.id}>
          {unit.canAdmin ? (
            <a className="admin-unit-link" href={hrefFor(unit.id, tab)} aria-current={unit.id === current ? "page" : undefined}>
              <span className="admin-unit-name">{unit.name}</span>
              <span className="admin-unit-level">{LEVEL_LABELS[unit.level]}</span>
            </a>
          ) : (
            <span className="admin-unit-text">
              <span className="admin-unit-name">{unit.name}</span>
              <span className="admin-unit-level">{LEVEL_LABELS[unit.level]}, managed by its own admins</span>
            </span>
          )}
          <UnitList units={units} parentId={unit.id} current={current} tab={tab} />
        </li>
      ))}
    </ul>
  );
}

/** From the top of the organization down to `unit`. */
function pathTo(unit: OrgUnit, units: OrgUnit[]) {
  const path: OrgUnit[] = [];
  for (let item: OrgUnit | undefined = unit; item; item = units.find((other) => other.id === item!.parentId)) path.unshift(item);
  return path;
}

function plural(level: OrgUnit["level"]) {
  return `${LEVEL_LABELS[level]}s`;
}

function UnitPanel({
  unit,
  units,
  tab,
  organizationAdmin,
  onTreeChanged,
}: {
  unit: OrgUnit;
  units: OrgUnit[];
  tab: TabId;
  organizationAdmin: boolean;
  onTreeChanged: () => void;
}) {
  const [status, setStatus] = useState<{ message: string; problem: boolean }>({ message: "", problem: false });
  const path = pathTo(unit, units);
  const parent = path.at(-2);
  const children = units.filter((item) => item.parentId === unit.id).sort((a, b) => a.name.localeCompare(b.name));
  const childLevel = CHILD_LEVEL[unit.level];
  const level = LEVEL_LABELS[unit.level].toLowerCase();
  const announce: Announce = (message, problem = false) => setStatus({ message, problem });

  // Why this person may manage this unit, so it is clear whose permissions apply.
  const adminOf = [...path].reverse().find((item) => item.yourRole === "admin");
  const why =
    adminOf?.id === unit.id
      ? `You’re ${unit.level === "organization" ? "an" : "a"} ${roleLabel("admin", unit.level)} here.`
      : adminOf
        ? `You manage it as ${roleLabel("admin", adminOf.level)} of ${adminOf.name}.`
        : "You manage it as an Org Admin.";
  const reach = childLevel ? ` Members, limits and shared items here also reach every unit inside it.` : "";

  const intro = (text: ReactNode) => <p className="admin-tab-intro">{text}</p>;
  const tabs = [
    {
      id: "members" as const,
      label: "Members",
      content: (
        <>
          {intro(<>Everyone in {unit.name}. Change someone’s role, see their storage, or remove them.</>)}
          <MembersSection unit={unit} units={units} hasChildren={children.length > 0} organizationAdmin={organizationAdmin} announce={announce} onAddPeople={() => replaceTab(unit.id, "add")} />
        </>
      ),
    },
    {
      id: "add" as const,
      label: "Add People",
      content: (
        <>
          {intro(<>Three ways to bring people into {unit.name}. Each gets the role you choose with them.</>)}
          <AddByEmailSection unit={unit} announce={announce} />
          <FindPeopleSection unit={unit} announce={announce} />
          <InvitesSection unit={unit} announce={announce} />
        </>
      ),
    },
    ...(childLevel
      ? [
          {
            id: "units" as const,
            label: plural(childLevel),
            content: (
              <>
                {intro(<>The {plural(childLevel).toLowerCase()} inside {unit.name}. Open one to manage it, or add a new one.</>)}
                <ChildUnitsSection unit={unit} level={childLevel} units={children} tab={tab} announce={announce} onDone={onTreeChanged} />
              </>
            ),
          },
        ]
      : []),
    {
      id: "limits" as const,
      label: "Limits",
      content: (
        <>
          {intro(<>How much each person in {unit.name} can store on the server.</>)}
          <LimitsSection unit={unit} announce={announce} />
        </>
      ),
    },
    {
      id: "shared" as const,
      label: "Shared Items",
      content: (
        <>
          {intro(<>Templates and documents shared with everyone in {unit.name}. Taking one down removes it here; its owner keeps it.</>)}
          <UnitSharesSection unit={unit} announce={announce} />
        </>
      ),
    },
    {
      id: "activity" as const,
      label: "Activity",
      content: (
        <>
          {intro(<>Changes made to {unit.name} and the units inside it. Only what changed and who changed it is kept, never the content of work.</>)}
          <ActivitySection unit={unit} units={units} />
        </>
      ),
    },
    {
      id: "settings" as const,
      label: "Settings",
      content: (
        <>
          {intro(<>The name of this {level}, and removing it.</>)}
          <SettingsSection unit={unit} parent={parent} hasChildren={children.length > 0} announce={announce} onTreeChanged={onTreeChanged} />
        </>
      ),
    },
  ];
  const active = tabs.some((item) => item.id === tab) ? tab : "members";

  return (
    <div className="admin-panel">
      <header className="admin-unit-header">
        {path.length > 1 && (
          <nav aria-label="Where you are" className="admin-breadcrumb">
            <ol>
              {path.map((item) => (
                <li key={item.id}>
                  {item.id === unit.id ? (
                    <span aria-current="location">{item.name}</span>
                  ) : item.canAdmin ? (
                    <a href={hrefFor(item.id, active)}>{item.name}</a>
                  ) : (
                    <span>{item.name}</span>
                  )}
                </li>
              ))}
            </ol>
          </nav>
        )}
        <p className="eyebrow">{LEVEL_LABELS[unit.level].toUpperCase()}</p>
        <h2 id="unit-title" tabIndex={-1}>
          {unit.name}
        </h2>
        <p className="admin-unit-summary">
          {why}
          {reach}
        </p>
      </header>

      <WorkspaceTabs
        label={`Manage ${unit.name}`}
        idPrefix="admin-"
        className="admin-tabs"
        tabs={tabs}
        active={active}
        onChange={(id) => {
          setStatus({ message: "", problem: false });
          replaceTab(unit.id, id);
        }}
        afterList={
          <p role="status" className="admin-status" data-problem={status.problem || undefined}>
            {status.message}
          </p>
        }
      />
    </div>
  );
}

function Section({
  title,
  id,
  children,
  tone,
  action,
}: {
  title: string;
  id: string;
  children: ReactNode;
  tone?: "danger";
  /** The section's main action, shown beside its heading. */
  action?: ReactNode;
}) {
  return (
    <section className="information-card admin-section" data-tone={tone} aria-labelledby={id}>
      {action ? (
        <div className="admin-section-header">
          <h3 id={id}>{title}</h3>
          {action}
        </div>
      ) : (
        <h3 id={id}>{title}</h3>
      )}
      {children}
    </section>
  );
}

function ChildUnitsSection({
  unit,
  level,
  units,
  tab,
  announce,
  onDone,
}: {
  unit: OrgUnit;
  level: OrgUnit["level"];
  units: OrgUnit[];
  tab: TabId;
  announce: Announce;
  onDone: () => void;
}) {
  const label = LEVEL_LABELS[level].toLowerCase();
  return (
    <>
      <Section title={`${plural(level)} in ${unit.name}`} id="unit-children">
        {units.length === 0 ? (
          <p>None yet. Add the first one below.</p>
        ) : (
          <ul className="admin-unit-rows">
            {units.map((child) => (
              <li key={child.id}>
                <span className="admin-person">{child.name}</span>
                <a className="button button-secondary" href={hrefFor(child.id, tab)}>
                  Manage<span className="sr-only"> {child.name}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title={`Add a ${label}`} id="unit-add-child">
        <AddUnitForm parent={unit} level={level} announce={announce} onDone={onDone} />
      </Section>
    </>
  );
}

function SettingsSection({
  unit,
  parent,
  hasChildren,
  announce,
  onTreeChanged,
}: {
  unit: OrgUnit;
  parent: OrgUnit | undefined;
  hasChildren: boolean;
  announce: Announce;
  onTreeChanged: () => void;
}) {
  const level = LEVEL_LABELS[unit.level].toLowerCase();
  return (
    <>
      <Section title="Name" id="unit-name">
        <RenameForm unit={unit} announce={announce} onDone={onTreeChanged} />
      </Section>
      {parent?.canAdmin && (
        <Section title={`Remove this ${level}`} id="unit-remove" tone="danger">
          {hasChildren ? (
            <p>Remove the units inside it first.</p>
          ) : (
            <ConfirmAction
              label={`Remove ${unit.name}`}
              warning="Its members, invitations, limits and what was shared with it are removed. People keep their own work."
              confirmLabel={`Remove ${unit.name} permanently`}
              onConfirm={async () => {
                try {
                  await (await getOrgClient()).deleteUnit(unit.id);
                  window.location.hash = new URLSearchParams({ unit: parent.id, tab: "units" }).toString();
                  onTreeChanged();
                } catch (error) {
                  announce(errorText(error), true);
                }
              }}
            />
          )}
        </Section>
      )}
    </>
  );
}

function RenameForm({ unit, announce, onDone }: { unit: OrgUnit; announce: Announce; onDone: () => void }) {
  const [name, setName] = useState(unit.name);
  const id = useId();
  async function submit(event: FormEvent) {
    event.preventDefault();
    try {
      await (await getOrgClient()).renameUnit(unit.id, name.trim());
      announce(`Renamed to ${name.trim()}.`);
      onDone();
    } catch (error) {
      announce(errorText(error), true);
    }
  }
  return (
    <form className="settings-form" onSubmit={submit}>
      <label className="field-label" htmlFor={id}>
        Name
      </label>
      <input id={id} className="text-input" value={name} maxLength={100} required onChange={(event) => setName(event.target.value)} />
      <div>
        <button type="submit" className="button button-secondary" disabled={!name.trim() || name.trim() === unit.name}>
          Rename
        </button>
      </div>
    </form>
  );
}

function AddUnitForm({ parent, level, announce, onDone }: { parent: OrgUnit; level: OrgUnit["level"]; announce: Announce; onDone: () => void }) {
  const [name, setName] = useState("");
  const id = useId();
  const label = LEVEL_LABELS[level].toLowerCase();
  async function submit(event: FormEvent) {
    event.preventDefault();
    try {
      await (await getOrgClient()).createUnit(parent.id, name.trim());
      announce(`Added the ${label} ${name.trim()}. Choose Manage to set it up.`);
      setName("");
      onDone();
    } catch (error) {
      announce(errorText(error), true);
    }
  }
  return (
    <form className="settings-form" onSubmit={submit}>
      <label className="field-label" htmlFor={id}>
        New {label} name
      </label>
      <input id={id} className="text-input" value={name} maxLength={100} onChange={(event) => setName(event.target.value)} />
      <div>
        <button type="submit" className="button button-primary" disabled={!name.trim()}>
          Add {label}
        </button>
      </div>
    </form>
  );
}

function MembersSection({
  unit,
  units,
  hasChildren,
  organizationAdmin,
  announce,
  onAddPeople,
}: {
  unit: OrgUnit;
  units: OrgUnit[];
  hasChildren: boolean;
  organizationAdmin: boolean;
  announce: Announce;
  onAddPeople: () => void;
}) {
  const [subtree, setSubtree] = useState(false);
  const [chosen, setChosen] = useState<OrgMember | null>(null);
  const [query, setQuery] = useState("");
  const searchId = useId();
  const searching = query.trim() !== "";
  // A search looks in the units inside too, so an admin at any level finds someone without knowing their team.
  const inside = hasChildren && (subtree || searching);
  const members = useLoad(`members:${unit.id}:${inside}`, async () => (await getOrgClient()).members(unit.id, inside));
  const toggleId = useId();
  const detailsButtons = useRef(new Map<string, HTMLButtonElement>());
  const returnTo = useRef<string | null>(null);

  // Closing someone's details goes back to their row in the table.
  useEffect(() => {
    if (chosen || !returnTo.current) return;
    detailsButtons.current.get(returnTo.current)?.focus();
    returnTo.current = null;
  }, [chosen]);

  if (chosen) {
    return (
      <MemberDetailPanel
        key={chosen.userId}
        member={chosen}
        units={units}
        organizationAdmin={organizationAdmin}
        announce={announce}
        onClose={() => {
          returnTo.current = `${chosen.unitId}:${chosen.userId}`;
          setChosen(null);
        }}
      />
    );
  }

  const everyone = members.data ?? [];
  const found = everyone.filter((member) => matchesQuery(query, [member.name ?? "", member.email ?? "", member.name || member.email ? "" : member.userId]));

  return (
    <Section
      title={`Members of ${unit.name}`}
      id="unit-members"
      action={
        <button type="button" className="button button-primary" onClick={onAddPeople}>
          Add people
        </button>
      }
    >
      {unit.parentId === null && (
        <p className="field-hint">
          This list may not show every Org Admin. The server’s settings can name others (A11Y_ORG_ADMINS and
          A11Y_ORG_ADMIN_GROUPS), and they appear here only if they were also added to a unit. Check those settings too when you
          review access.
        </p>
      )}
      <form className="library-search" role="search" aria-label="Search members" onSubmit={(event) => event.preventDefault()}>
        <div className="library-search-field">
          <label className="field-label" htmlFor={searchId}>
            Search members
          </label>
          <input
            id={searchId}
            className="text-input"
            type="search"
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-describedby={`${searchId}-hint`}
          />
          <p className="field-hint" id={`${searchId}-hint`}>
            Type part of a name or email address.{hasChildren && ` Searches ${unit.name} and every unit inside it.`}
          </p>
        </div>
        <div className="library-search-summary">
          <p className="library-search-status" role="status">
            {searching && !members.loading ? `Showing ${found.length} of ${everyone.length}.` : ""}
          </p>
        </div>
      </form>
      {hasChildren && (
        <label className="checkbox-row" htmlFor={toggleId}>
          <input id={toggleId} type="checkbox" checked={subtree} onChange={(event) => setSubtree(event.target.checked)} />
          Include members of the units inside it
        </label>
      )}
      {members.error && <p className="settings-status" data-problem>{members.error}</p>}
      {!members.data ? (
        <p>Loading…</p>
      ) : searching && found.length === 0 ? (
        <p>{members.loading ? "Searching…" : "No members match your search."}</p>
      ) : members.data.length === 0 ? (
        <p>No members yet. Choose Add people to bring someone in.</p>
      ) : (
        <div className="admin-table-wrap">
          <table className="shortcut-table admin-table">
            <caption className="sr-only">Members of {unit.name}</caption>
            <thead>
              <tr>
                <th scope="col">Name</th>
                {inside && <th scope="col">Unit</th>}
                <th scope="col">Role</th>
                <th scope="col">Last active</th>
                <th scope="col">Storage</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {found.map((member) => {
                const key = `${member.unitId}:${member.userId}`;
                return (
                  <MemberRow
                    key={key}
                    member={member}
                    showUnit={inside}
                    memberUnit={units.find((item) => item.id === member.unitId)}
                    ownUnit={member.unitId === unit.id}
                    announce={announce}
                    onChanged={members.reload}
                    onDetails={() => setChosen(member)}
                    detailsRef={(element) => {
                      if (element) detailsButtons.current.set(key, element);
                      else detailsButtons.current.delete(key);
                    }}
                  />
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

function MemberRow({
  member,
  showUnit,
  memberUnit,
  ownUnit,
  announce,
  onChanged,
  onDetails,
  detailsRef,
}: {
  member: OrgMember;
  showUnit: boolean;
  memberUnit: OrgUnit | undefined;
  ownUnit: boolean;
  announce: Announce;
  onChanged: () => void;
  onDetails: () => void;
  detailsRef: (element: HTMLButtonElement | null) => void;
}) {
  const label = personLabel(member);
  const roleId = useId();
  return (
    <tr>
      <th scope="row">
        <span className="admin-person">{label}</span>
        {member.email && member.email !== label && <span className="admin-person-email">{member.email}</span>}
      </th>
      {showUnit && <td>{ownUnit ? "This unit" : memberUnit?.name}</td>}
      <td>
        <label className="sr-only" htmlFor={roleId}>
          Role for {label}
        </label>
        <select
          id={roleId}
          className="text-input admin-role-select"
          value={member.role}
          disabled={!ownUnit}
          onChange={async (event) => {
            const role = event.target.value as Role;
            try {
              await (await getOrgClient()).setRole(member.unitId, member.userId, role);
              announce(`${label} is now ${roleLabel(role, memberUnit?.level)}.`);
              onChanged();
            } catch (error) {
              announce(errorText(error), true);
              onChanged();
            }
          }}
        >
          {ROLES.map((role) => (
            <option key={role} value={role}>
              {roleLabel(role, memberUnit?.level)}
            </option>
          ))}
        </select>
      </td>
      <td>{formatDateTime(member.lastSeenAt)}</td>
      <td>
        {formatBytes(member.usage.bytes)}, {member.usage.records} items
      </td>
      <td>
        <div className="admin-row-actions">
          <button type="button" className="text-button" onClick={onDetails} ref={detailsRef}>
            Details<span className="sr-only"> for {label}</span>
          </button>
          {ownUnit && (
            <button
              type="button"
              className="text-button"
              onClick={async () => {
                try {
                  await (await getOrgClient()).removeMember(member.unitId, member.userId);
                  announce(`${label} was removed from this unit.`);
                  onChanged();
                } catch (error) {
                  announce(errorText(error), true);
                }
              }}
            >
              Remove<span className="sr-only"> {label}</span>
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

/** One person's details, in place of the members table, with the way back above it. */
function MemberDetailPanel({
  member,
  units,
  organizationAdmin,
  announce,
  onClose,
}: {
  member: OrgMember;
  units: OrgUnit[];
  organizationAdmin: boolean;
  announce: Announce;
  onClose: () => void;
}) {
  const detail = useLoad(`member:${member.userId}`, async () => (await getOrgClient()).member(member.userId));
  const label = personLabel(member);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section className="information-card admin-section" aria-labelledby="member-detail-title">
      <button type="button" className="text-button admin-back" onClick={onClose}>
        <span aria-hidden="true">← </span>Back to members
      </button>
      <h3 id="member-detail-title" ref={heading} tabIndex={-1}>
        {label}
      </h3>
      {detail.error && <p className="settings-status" data-problem>{detail.error}</p>}
      {!detail.data && !detail.error && <p>Loading…</p>}
      {detail.data && (
        <>
          <dl className="settings-facts">
            {detail.data.email && (
              <>
                <dt>Email</dt>
                <dd>{detail.data.email}</dd>
              </>
            )}
            <dt>Units</dt>
            <dd>{detail.data.units.map((unit) => `${unit.name} (${roleLabel(unit.role, units.find((item) => item.id === unit.id)?.level)})`).join(", ") || "None"}</dd>
            <dt>Storage</dt>
            <dd>
              {formatBytes(detail.data.usage.bytes)} of {detail.data.limit.maxBytes === null ? "no limit" : formatBytes(detail.data.limit.maxBytes)}
            </dd>
            <dt>Saved items</dt>
            <dd>
              {detail.data.usage.records} of {detail.data.limit.maxRecords ?? "no limit"}
            </dd>
          </dl>
          {organizationAdmin && (
            <LimitForm
              legend={`A limit for ${label} only`}
              hint="Replaces the limits of their units. Leave both empty to use their units' limits again."
              initial={detail.data.personalLimit ?? { maxBytes: null, maxRecords: null }}
              onSave={async (limit) => {
                await (await getOrgClient()).setPersonalLimits(member.userId, limit);
                announce(`Saved the limit for ${label}.`);
                detail.reload();
              }}
              announce={announce}
            />
          )}
        </>
      )}
    </section>
  );
}

function RoleSelect({ level, value, onChange, hintId }: { level: OrgUnit["level"]; value: Role; onChange: (role: Role) => void; hintId: string }) {
  const id = useId();
  return (
    <>
      <label className="field-label" htmlFor={id}>
        Role
      </label>
      <select id={id} className="text-input" value={value} onChange={(event) => onChange(event.target.value as Role)} aria-describedby={hintId}>
        {ROLES.map((item) => (
          <option key={item} value={item}>
            {roleLabel(item, level)}
          </option>
        ))}
      </select>
      <p className="field-hint" id={hintId}>
        {roleLabel(value, level)}: {ROLE_HELP[value].toLowerCase()}.
      </p>
    </>
  );
}

function AddByEmailSection({ unit, announce }: { unit: OrgUnit; announce: Announce }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("member");
  const emailId = useId();
  const hintId = useId();

  async function addByEmail(event: FormEvent) {
    event.preventDefault();
    try {
      const result = await (await getOrgClient()).createInvite(unit.id, { email: email.trim(), role });
      announce(
        result.added
          ? `${personLabel(result.added)} was added to ${unit.name}.`
          : `Saved. ${email.trim()} joins ${unit.name} the first time they sign in with that email address.`,
      );
      setEmail("");
    } catch (error) {
      announce(errorText(error), true);
    }
  }

  return (
    <Section title="Add Someone by Email" id="unit-add-email">
      <p>If they haven’t signed in yet, they join when they first sign in with this address, which their sign-in provider must confirm.</p>
      <form className="settings-form" onSubmit={addByEmail}>
        <label className="field-label" htmlFor={emailId}>
          Email address
        </label>
        <input id={emailId} className="text-input" type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} />
        <RoleSelect level={unit.level} value={role} onChange={setRole} hintId={hintId} />
        <div>
          <button type="submit" className="button button-primary" disabled={!email.trim()}>
            Add by email
          </button>
        </div>
      </form>
    </Section>
  );
}

function FindPeopleSection({ unit, announce }: { unit: OrgUnit; announce: Announce }) {
  const [role, setRole] = useState<Role>("member");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ userId: string; name: string | null; email: string | null }[] | null>(null);
  const searchId = useId();
  const hintId = useId();

  async function search(event: FormEvent) {
    event.preventDefault();
    try {
      setResults(await (await getOrgClient()).searchPeople(query.trim(), "all"));
    } catch (error) {
      announce(errorText(error), true);
    }
  }

  return (
    <Section title="Find Someone Who Has Signed In" id="unit-add-search">
      <form className="settings-form" onSubmit={search} role="search" aria-label="People who have signed in">
        <label className="field-label" htmlFor={searchId}>
          Name or email
        </label>
        <input id={searchId} className="text-input" value={query} onChange={(event) => setQuery(event.target.value)} />
        <RoleSelect level={unit.level} value={role} onChange={setRole} hintId={hintId} />
        <div>
          <button type="submit" className="button button-secondary" disabled={query.trim().length < 2}>
            Search
          </button>
        </div>
      </form>
      {results &&
        (results.length === 0 ? (
          <p>Nobody found.</p>
        ) : (
          <ul className="admin-unit-rows" aria-label="Search results">
            {results.map((person) => (
              <li key={person.userId}>
                <span>
                  <span className="admin-person">{personLabel(person)}</span>
                  {person.email && person.email !== personLabel(person) && <span className="admin-person-email">{person.email}</span>}
                </span>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={async () => {
                    try {
                      await (await getOrgClient()).setRole(unit.id, person.userId, role);
                      announce(`${personLabel(person)} was added to ${unit.name} as ${roleLabel(role, unit.level)}.`);
                    } catch (error) {
                      announce(errorText(error), true);
                    }
                  }}
                >
                  Add as {roleLabel(role, unit.level)}
                  <span className="sr-only"> {personLabel(person)}</span>
                </button>
              </li>
            ))}
          </ul>
        ))}
    </Section>
  );
}

function InvitesSection({ unit, announce }: { unit: OrgUnit; announce: Announce }) {
  const invites = useLoad(`invites:${unit.id}`, async () => (await getOrgClient()).invites(unit.id));
  const [role, setRole] = useState<Role>("member");
  const [days, setDays] = useState("7");
  const [uses, setUses] = useState("");
  const [link, setLink] = useState("");
  const roleId = useId();
  const roleHintId = useId();
  const daysId = useId();
  const usesId = useId();
  const linkId = useId();
  const now = new Date().toISOString();

  async function create(event: FormEvent) {
    event.preventDefault();
    try {
      const result = await (await getOrgClient()).createInvite(unit.id, {
        role,
        expiresInDays: Number(days),
        maxUses: uses.trim() ? Number(uses) : null,
      });
      if (result.token) setLink(`${window.location.origin}/invite#${result.token}`);
      announce("Invitation link created. Copy it now: it isn’t shown again.");
      invites.reload();
    } catch (error) {
      announce(errorText(error), true);
    }
  }

  return (
    <Section title="Share an Invitation Link" id="unit-invites">
      <p>Anyone who opens the link and signs in joins {unit.name}. Send it only to the people it is for.</p>
      <p className="field-hint" id={roleHintId}>
        A link can’t make someone an admin. Once they’ve joined, change their role under Members.
      </p>
      <form className="settings-form admin-inline-form" onSubmit={create}>
        <div>
          <label className="field-label" htmlFor={roleId}>
            Role
          </label>
          <select id={roleId} className="text-input" value={role} onChange={(event) => setRole(event.target.value as Role)} aria-describedby={roleHintId}>
            {LINK_ROLES.map((item) => (
              <option key={item} value={item}>
                {roleLabel(item, unit.level)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor={daysId}>
            Expires after (days)
          </label>
          <input id={daysId} className="text-input" type="number" min={1} max={90} value={days} onChange={(event) => setDays(event.target.value)} />
        </div>
        <div>
          <label className="field-label" htmlFor={usesId}>
            Uses (empty: any number)
          </label>
          <input id={usesId} className="text-input" type="number" min={1} max={10000} value={uses} onChange={(event) => setUses(event.target.value)} />
        </div>
        <div>
          <button type="submit" className="button button-primary">
            Create link
          </button>
        </div>
      </form>
      {link && (
        <div className="settings-form">
          <label className="field-label" htmlFor={linkId}>
            New invitation link
          </label>
          <input id={linkId} className="text-input" readOnly value={link} onFocus={(event) => event.currentTarget.select()} />
          <div>
            <button
              type="button"
              className="button button-secondary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(link);
                  announce("Link copied.");
                } catch {
                  announce("Couldn’t copy. Select the link and copy it yourself.");
                }
              }}
            >
              Copy link
            </button>
          </div>
        </div>
      )}
      {invites.data && invites.data.length > 0 && (
        <>
          <h4>Invitations for {unit.name}</h4>
          <ul className="admin-plain-list">
            {invites.data.map((invite) => {
              const open = !invite.revoked && invite.expiresAt > now && (invite.maxUses === null || invite.uses < invite.maxUses);
              const what = invite.email ? `For ${invite.email}` : "Link";
              return (
                <li key={invite.id}>
                  {what}, {roleLabel(invite.role, unit.level)}, used {invite.uses}
                  {invite.maxUses !== null ? ` of ${invite.maxUses}` : ""} times,{" "}
                  {invite.revoked ? "withdrawn" : open ? `open until ${formatDateTime(invite.expiresAt)}` : "closed"}.{" "}
                  {open && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={async () => {
                        try {
                          await (await getOrgClient()).revokeInvite(invite.id);
                          announce("Invitation withdrawn.");
                          invites.reload();
                        } catch (error) {
                          announce(errorText(error), true);
                        }
                      }}
                    >
                      Withdraw<span className="sr-only"> {what.toLowerCase()} created {formatDateTime(invite.createdAt)}</span>
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Section>
  );
}

function LimitForm({
  legend,
  hint,
  initial,
  onSave,
  announce,
}: {
  legend: string;
  hint: string;
  initial: Limit;
  onSave: (limit: Limit) => Promise<void>;
  announce: Announce;
}) {
  const [megabytes, setMegabytes] = useState(initial.maxBytes === null ? "" : String(Math.round(initial.maxBytes / MB)));
  const [items, setItems] = useState(initial.maxRecords === null ? "" : String(initial.maxRecords));
  const bytesId = useId();
  const itemsId = useId();
  const hintId = useId();
  async function submit(event: FormEvent) {
    event.preventDefault();
    try {
      await onSave({
        maxBytes: megabytes.trim() ? Math.round(Number(megabytes) * MB) : null,
        maxRecords: items.trim() ? Math.round(Number(items)) : null,
      });
    } catch (error) {
      announce(errorText(error), true);
    }
  }
  return (
    <form className="settings-form" onSubmit={submit}>
      <fieldset className="admin-fieldset" aria-describedby={hintId}>
        <legend>{legend}</legend>
        <p className="field-hint" id={hintId}>
          {hint}
        </p>
        <label className="field-label" htmlFor={bytesId}>
          Storage per person (MB, empty: no limit)
        </label>
        <input id={bytesId} className="text-input" type="number" min={0} step="any" value={megabytes} onChange={(event) => setMegabytes(event.target.value)} />
        <label className="field-label" htmlFor={itemsId}>
          Saved items per person (empty: no limit)
        </label>
        <input id={itemsId} className="text-input" type="number" min={0} value={items} onChange={(event) => setItems(event.target.value)} />
      </fieldset>
      <div>
        <button type="submit" className="button button-secondary">
          Save limit
        </button>
      </div>
    </form>
  );
}

function describeLimit(limit: Limit) {
  const parts = [
    limit.maxBytes !== null ? `${formatBytes(limit.maxBytes)} of storage` : null,
    limit.maxRecords !== null ? `${limit.maxRecords} saved items` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" and ") : "no limit";
}

function LimitsSection({ unit, announce }: { unit: OrgUnit; announce: Announce }) {
  const limits = useLoad(`limits:${unit.id}`, async () => (await getOrgClient()).unitLimits(unit.id));
  return (
    <Section title={`Limit for ${unit.name}`} id="unit-limits">
      {limits.error && <p className="settings-status" data-problem>{limits.error}</p>}
      {limits.data && (
        <>
          <p>
            Each person in {unit.name} and the units below can store up to this much. A unit can only tighten the limit of
            the unit above. Set by units above: {describeLimit(limits.data.fromAbove)}. Server default:{" "}
            {describeLimit(limits.data.defaults)}.
          </p>
          <LimitForm
            key={JSON.stringify(limits.data.limit)}
            legend="Storage per person"
            hint="Someone in several units gets the most generous of their units' limits."
            initial={limits.data.limit}
            onSave={async (limit) => {
              await (await getOrgClient()).setUnitLimits(unit.id, limit);
              announce(`Saved the limit for ${unit.name}.`);
              limits.reload();
            }}
            announce={announce}
          />
        </>
      )}
    </Section>
  );
}

function UnitSharesSection({ unit, announce }: { unit: OrgUnit; announce: Announce }) {
  const shares = useLoad(`unit-shares:${unit.id}`, async () => (await getOrgClient()).unitShares(unit.id));
  return (
    <Section title={`Shared with ${unit.name}`} id="unit-shares">
      {shares.error && <p className="settings-status" data-problem>{shares.error}</p>}
      {shares.data &&
        (shares.data.length === 0 ? (
          <p>Nothing has been shared with this unit.</p>
        ) : (
          <ul className="admin-plain-list">
            {shares.data.map((share) => (
              <li key={share.id}>
                {share.title} ({share.kind}), shared by {personLabel(share.owner)} on {formatDateTime(share.sharedAt)}.{" "}
                <button
                  type="button"
                  className="text-button"
                  onClick={async () => {
                    try {
                      await (await getOrgClient()).removeShare(share.id);
                      announce(`${share.title} is no longer shared with ${unit.name}.`);
                      shares.reload();
                    } catch (error) {
                      announce(errorText(error), true);
                    }
                  }}
                >
                  Stop sharing<span className="sr-only"> {share.title}</span>
                </button>
              </li>
            ))}
          </ul>
        ))}
    </Section>
  );
}

const ACTIONS: Record<string, string> = {
  "unit.create": "added a unit",
  "unit.rename": "renamed a unit",
  "unit.delete": "removed a unit",
  "member.add": "added",
  "member.role": "changed the role of",
  "member.remove": "removed",
  "member.join": "joined",
  "invite.create": "created an invitation",
  "invite.revoke": "withdrew an invitation",
  "invite.accept": "accepted an invitation",
  "limit.set": "set a limit",
  "share.create": "shared an item",
  "share.remove": "stopped sharing an item",
  // "for <person>" follows, from describeEntry.
  "session.start": "signed in or came back",
  "data.wipe": "wiped all their data",
};

const KIND_LABELS: Record<string, string> = {
  template: "template",
  document: "document",
  drafts: "document draft",
  builder: "Template Builder draft",
};

const REFUSED: Record<string, string> = {
  forbidden: "their role doesn’t allow it",
  not_member: "they aren’t in the organization",
  not_shared: "the item isn’t shared with them",
  invite_email: "the invitation is for another email address",
  invite_invalid: "the invitation expired, was used up or was withdrawn",
};

/** The log's separate lists. Unit admins see the ones about their units; the rest are about the whole organization. */
const LISTS: { id: ActivityList; label: string; help: string; wholeOrganization: boolean }[] = [
  { id: "changes", label: "Organization changes", help: "Units, members, roles, invitations, limits and sharing.", wholeOrganization: false },
  {
    id: "signins",
    label: "Sign-ins",
    help: "Someone’s first visit, or their first after 30 minutes away. Wrong passwords are in your identity provider’s log.",
    wholeOrganization: true,
  },
  {
    id: "failed",
    label: "Failed attempts",
    help: "Requests the server refused: a sign-in that isn’t valid, a role that doesn’t allow it, or an item that isn’t shared.",
    wholeOrganization: true,
  },
  {
    id: "views",
    label: "Document views",
    help: "Shared templates and documents that someone else opened or copied. People opening their own work isn’t recorded.",
    wholeOrganization: false,
  },
  {
    id: "edits",
    label: "Document edits",
    help: "Templates, documents and drafts that were created, changed or removed. Work is listed by its id, never its title.",
    wholeOrganization: true,
  },
  { id: "wipes", label: "Data wipes", help: "People who used Wipe data on the Settings page.", wholeOrganization: true },
];

function describeItem(entry: AuditEntry) {
  const kind = KIND_LABELS[String(entry.detail.kind)] ?? "item";
  return entry.detail.kind === "builder" ? `their ${kind}` : `a ${kind} (${String(entry.detail.recordId)})`;
}

/** Entries that read differently from "someone did something to someone". Null for the rest. */
function describeEvent(entry: AuditEntry, who: string): string | null {
  const { detail } = entry;
  switch (entry.action) {
    case "token.refused":
      return detail.reason === "missing" ? "A request without a sign-in was refused" : "A request with an invalid or expired sign-in was refused";
    case "access.denied":
      return `${who} was refused: ${REFUSED[String(detail.reason)] ?? String(detail.reason)} (${String(detail.route)})`;
    case "share.view":
      return `${who} opened ${describeItem(entry)} shared by ${entry.target ? personLabel(entry.target) : "someone"}${entry.unitName ? ` with ${entry.unitName}` : ""}`;
    case "record.create":
      return `${who} created ${describeItem(entry)}`;
    case "record.update":
      return `${who} edited ${describeItem(entry)}`;
    case "record.remove":
      return `${who} removed ${describeItem(entry)}`;
    case "data.wipe":
      return `${who} ${ACTIONS[entry.action]}: ${Number(detail.records)} ${detail.records === 1 ? "item" : "items"}, ${formatBytes(Number(detail.bytes))}`;
    default:
      return null;
  }
}

function describeEntry(entry: AuditEntry, units: OrgUnit[]) {
  const who = personLabel(entry.actor);
  const event = describeEvent(entry, who);
  if (event) {
    const repeats = Number(entry.detail.repeats ?? 0);
    return repeats > 0 ? `${event}, ${repeats} more ${repeats === 1 ? "time" : "times"} in 10 minutes` : event;
  }
  const what = ACTIONS[entry.action] ?? entry.action;
  const target =
    entry.target && entry.target.userId !== entry.actor.userId
      ? `${entry.action.startsWith("share.") || entry.action === "limit.set" ? " for" : ""} ${personLabel(entry.target)}`
      : "";
  const level = units.find((unit) => unit.id === entry.unitId)?.level;
  const role = typeof entry.detail.role === "string" ? ` as ${roleLabel(entry.detail.role as Role, level) ?? entry.detail.role}` : "";
  const where = entry.unitName ? ` (${entry.unitName})` : "";
  return `${who} ${what}${target}${role}${where}`;
}

function ActivitySection({ unit, units }: { unit: OrgUnit; units: OrgUnit[] }) {
  const lists = LISTS.filter((item) => unit.parentId === null || !item.wholeOrganization);
  const [chosen, setChosen] = useState<ActivityList>("changes");
  const list = lists.find((item) => item.id === chosen) ?? lists[0];
  const id = useId();

  return (
    <Section title="Activity" id="unit-activity">
      <div className="settings-form">
        <label htmlFor={id}>Show</label>
        <select
          id={id}
          className="text-input"
          value={list.id}
          onChange={(event) => setChosen(event.target.value as ActivityList)}
          aria-describedby={`${id}-help`}
        >
          {lists.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
        <p className="field-hint" id={`${id}-help`}>
          {list.help}
        </p>
      </div>
      <ActivityEntries key={`${unit.id}:${list.id}`} unit={unit} units={units} list={list} />
    </Section>
  );
}

function ActivityEntries({ unit, units, list }: { unit: OrgUnit; units: OrgUnit[]; list: (typeof LISTS)[number] }) {
  const [pages, setPages] = useState<AuditEntry[][]>([]);
  const [next, setNext] = useState<string | null>(null);
  const first = useLoad(`audit:${unit.id}:${list.id}`, async () => (await getOrgClient()).audit(unit.id, list.id));
  const [error, setError] = useState("");
  const entries = [...(first.data?.entries ?? []), ...pages.flat()];
  const more = pages.length > 0 ? next : (first.data?.next ?? null);

  return (
    <>
      {!first.data && !first.error && <p>Loading…</p>}
      {first.error && <p className="settings-status" data-problem>{first.error}</p>}
      {first.data &&
        (entries.length === 0 ? (
          <p>Nothing here yet.</p>
        ) : (
          <ol className="admin-activity" aria-label={list.label}>
            {entries.map((entry) => (
              <li key={entry.id}>
                <time dateTime={entry.at}>{formatDateTime(entry.at)}</time> {describeEntry(entry, units)}
              </li>
            ))}
          </ol>
        ))}
      {error && <p className="settings-status" data-problem>{error}</p>}
      {more && (
        <div className="settings-actions">
          <button
            type="button"
            className="button button-secondary"
            onClick={async () => {
              try {
                const page = await (await getOrgClient()).audit(unit.id, list.id, more);
                setPages((current) => [...current, page.entries]);
                setNext(page.next);
              } catch (failure) {
                setError(errorText(failure));
              }
            }}
          >
            Show older activity
          </button>
        </div>
      )}
    </>
  );
}
