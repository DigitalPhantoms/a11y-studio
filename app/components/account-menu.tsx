"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FocusEvent } from "react";
import { signIn } from "../lib/platform/runtime";
import { usePlatform } from "./platform-provider";
import type { SyncStatus } from "../lib/platform/sync";

/** Short words for the sync state, shown in the account menu and on Settings. */
export function syncLabel(status: SyncStatus | null) {
  switch (status?.state) {
    case "syncing":
      return "Syncing…";
    case "synced":
      return "Saved to your account";
    case "offline":
      return "Offline: saved in this browser";
    case "auth":
      return "Sign in again to sync";
    case "error":
      return "Sync problem";
    default:
      return "Starting sync…";
  }
}

/**
 * The Account menu in the site header: who is signed in, the sync status,
 * Settings, and Admin for organization admins. Shown only when this build
 * syncs to a server; in local mode the header is unchanged (Settings is in
 * the footer). Opened and closed by the navigation, like its other menus.
 */
export default function AccountMenu({
  open,
  onToggle,
  onButtonFocus,
  onNavigate,
  isCurrent,
}: {
  open: boolean;
  onToggle: () => void;
  onButtonFocus: (event: FocusEvent<HTMLButtonElement>) => void;
  onNavigate: () => void;
  isCurrent: (href: string) => boolean;
}) {
  const platform = usePlatform();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  if (platform.mode === "local") return null;
  if (!platform.ready) return <span className="account-menu" aria-hidden="true" />;

  if (!platform.session) {
    return (
      <div className="account-menu">
        <button
          type="button"
          className="button button-secondary account-sign-in"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const next = await signIn();
              if (next) router.push(next);
            } finally {
              setBusy(false);
            }
          }}
        >
          Sign in
        </button>
      </div>
    );
  }

  const problem = platform.sync?.state === "error" || platform.sync?.state === "auth";
  const links = [
    { href: "/settings", label: "Settings" },
    ...(platform.account?.org?.admin ? [{ href: "/admin", label: "Admin" }] : []),
  ];

  return (
    <div className="dropdown account-menu">
      <button
        type="button"
        className="dropdown-toggle"
        aria-expanded={open}
        data-current={links.some(({ href }) => isCurrent(href))}
        onClick={onToggle}
        onFocus={onButtonFocus}
      >
        <span className="dropdown-label">Account</span>
        {problem && (
          <span className="account-alert">
            <span aria-hidden="true">!</span>
            <span className="sr-only">, {syncLabel(platform.sync).toLowerCase()}</span>
          </span>
        )}{" "}
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="dropdown-menu account-dropdown">
          <p className="account-summary">
            <span className="account-name">{platform.session.name ?? "Signed in"}</span>
            <span className="account-status" data-problem={problem || undefined}>
              {syncLabel(platform.sync)}
            </span>
          </p>
          {links.map(({ href, label }) => (
            <Link key={href} href={href} aria-current={isCurrent(href) ? "page" : undefined} onClick={onNavigate}>
              {label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
