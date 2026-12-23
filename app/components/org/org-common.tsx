"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { AccountInfo, OrgUnit, Role, ShareKind, UnitLevel } from "../../lib/platform/adapters/org-http";
import { signIn } from "../../lib/platform/runtime";
import { usePlatform } from "../platform-provider";

const ROLE_LABELS: Record<Role, string> = { admin: "Admin", publisher: "Publisher", member: "Member" };
export const ROLE_HELP: Record<Role, string> = {
  admin: "Manages people, invitations, sub-units, limits and activity here and in every unit below",
  publisher: "Shares their own work with this unit and any unit below it, but can’t change other people’s work",
  member: "Uses what is shared with this unit, and shares their own work with it",
};
export const LEVEL_LABELS: Record<UnitLevel, string> = {
  organization: "Organization",
  department: "Department",
  division: "Division",
  team: "Team",
};
export const CHILD_LEVEL: Record<UnitLevel, UnitLevel | null> = {
  organization: "department",
  department: "division",
  division: "team",
  team: null,
};

/** Broadest first. */
export const LEVELS: readonly UnitLevel[] = ["organization", "department", "division", "team"];

/** What something shared at a level is called: "Org Templates", "Team Documents". */
export function sharedCategory(level: UnitLevel, kind: ShareKind) {
  return `${level === "organization" ? "Org" : LEVEL_LABELS[level]} ${kind === "template" ? "Templates" : "Documents"}`;
}

/** The names of the units above `unitId`, below the organization, broadest first. */
export function unitsAbove(unitId: string, units: OrgUnit[]) {
  const names: string[] = [];
  let unit = units.find((item) => item.id === unitId);
  unit = units.find((item) => item.id === unit?.parentId);
  while (unit?.parentId) {
    names.unshift(unit.name);
    unit = units.find((item) => item.id === unit!.parentId);
  }
  return names;
}

/** A unit and where it is: "Engineering › Platform › Web". */
export function UnitPath({ unitId, name, units }: { unitId: string; name: string; units: OrgUnit[] }) {
  const above = unitsAbove(unitId, units);
  if (above.length === 0) return <>{name}</>;
  return (
    <>
      <span aria-hidden="true">{[...above, name].join(" › ")}</span>
      <span className="sr-only">
        {name}, in {[...above].reverse().join(", in ")}
      </span>
    </>
  );
}

const ADMIN_LABELS: Record<UnitLevel, string> = {
  organization: "Org Admin",
  department: "Department Admin",
  division: "Division Admin",
  team: "Team Admin",
};

/** A role's name. Admins are named after the level of the unit they manage, since that is how far their rights go. */
export function roleLabel(role: Role, level: UnitLevel | undefined) {
  return role === "admin" && level ? ADMIN_LABELS[level] : ROLE_LABELS[role];
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : "That didn't work. Try again.";
}

export function personLabel(person: { name: string | null; email: string | null; userId: string }) {
  return person.name || person.email || person.userId;
}

type Loaded<T> = { key: string; data?: T; error?: string };

/**
 * Loads data for `key` (null: don't load), again when the key changes or on
 * `reload()`. `loading` is true until the current key's data arrives.
 */
export function useLoad<T>(key: string | null, load: () => Promise<T>) {
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  });
  const [round, setRound] = useState(0);
  const [state, setState] = useState<Loaded<T>>({ key: "" });
  const stamp = key === null ? null : `${key}#${round}`;

  useEffect(() => {
    if (stamp === null) return;
    let cancelled = false;
    latest.current().then(
      (data) => !cancelled && setState({ key: stamp, data }),
      (error: unknown) => !cancelled && setState({ key: stamp, error: errorText(error) }),
    );
    return () => {
      cancelled = true;
    };
  }, [stamp]);

  const reload = useCallback(() => setRound((value) => value + 1), []);
  const current = state.key === stamp;
  // Keep showing the last data while a reload runs, so lists don't flicker.
  return { data: state.data, error: current ? state.error : undefined, loading: !current, reload };
}

/**
 * Shows `children` only in a synced build, signed in, and in the
 * organization; otherwise says why not and what to do.
 */
export function OrgGate({
  children,
  need = "member",
  returnTo,
}: {
  children: (account: AccountInfo) => ReactNode;
  need?: "member" | "admin";
  returnTo: string;
}) {
  const platform = usePlatform();
  const router = useRouter();

  if (platform.mode === "local") {
    return (
      <p className="information-lead">
        This site saves work in your browser only, so there are no accounts or organizations. Someone hosting their
        own copy can turn them on; the project’s self-hosting guide (<code>docs/self-hosting.md</code>) explains how.
      </p>
    );
  }
  if (!platform.ready || (platform.session && !platform.account)) return <p role="status">Loading…</p>;
  if (platform.error) return <p className="settings-status" data-problem>{platform.error}</p>;
  if (!platform.session) {
    return (
      <div className="settings-actions">
        <p>Sign in to continue.</p>
        <button
          type="button"
          className="button button-primary"
          onClick={async () => {
            const next = await signIn(returnTo);
            if (next) router.push(next);
          }}
        >
          Sign in
        </button>
      </div>
    );
  }
  const account = platform.account!;
  if (!account.org) {
    return <p className="information-lead">This server doesn’t have organizations turned on, so there is nothing to share or manage here.</p>;
  }
  if (!account.org.member) {
    return (
      <p className="information-lead">
        You’re signed in, but not yet a member of {account.org.name}. Ask an admin to add you, or open the invitation
        link they sent you. You can also paste it on the <Link href="/settings#organization">Settings</Link> page.
      </p>
    );
  }
  if (need === "admin" && !account.org.admin) {
    return <p className="information-lead">Only admins of a unit in {account.org.name} can use this page.</p>;
  }
  return <>{children(account)}</>;
}
