"use client";

import Link from "next/link";
import { useEffect, useId, useState, type FormEvent } from "react";
import { CACHE_KEYS, clearCache, estimateCacheSize, readCache } from "../lib/platform/local-cache";
import {
  getOrgClient,
  refreshAccount,
  signIn,
  signInAs,
  signOut,
  syncNow,
  UnsyncedChangesError,
  wipeData,
} from "../lib/platform/runtime";
import { safeReturnPath } from "../lib/platform/return-path";
import { downloadTextFile } from "../lib/template-output";
import { syncLabel } from "./account-menu";
import ConfirmAction from "./confirm-action";
import { roleLabel } from "./org/org-common";
import { formatBytes } from "../lib/format";
import { useCacheStatus, usePlatform } from "./platform-provider";

/** Everything this browser holds for the visitor, as one JSON file. */
function backupJson() {
  const read = (key: (typeof CACHE_KEYS)[keyof typeof CACHE_KEYS]) => {
    try {
      const raw = readCache(key);
      return raw ? (JSON.parse(raw) as unknown) : null;
    } catch {
      return null;
    }
  };
  return `${JSON.stringify(
    {
      format: "a11y-studio-backup",
      version: 1,
      exportedAt: new Date().toISOString(),
      library: read(CACHE_KEYS.library),
      documentDrafts: read(CACHE_KEYS.drafts),
      documents: read(CACHE_KEYS.documents),
    },
    null,
    2,
  )}\n`;
}

function formatTime(iso: string | undefined) {
  if (!iso) return "Not yet";
  return new Date(iso).toLocaleString();
}

function DevSignIn({ onMessage }: { onMessage: (message: string) => void }) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const inputId = useId();
  const errorId = useId();

  async function submit(event: FormEvent) {
    event.preventDefault();
    try {
      await signInAs(name);
      setError("");
      onMessage(`Signed in as ${name.trim()}.`);
      const returnTo = new URLSearchParams(window.location.search).get("returnTo");
      if (returnTo) window.location.assign(safeReturnPath(returnTo));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not sign in.");
    }
  }

  return (
    <form className="settings-form" onSubmit={submit} id="sign-in" noValidate>
      <label className="field-label" htmlFor={inputId}>
        Name (development sign-in, no password)
      </label>
      <input
        id={inputId}
        className="text-input"
        value={name}
        autoComplete="username"
        onChange={(event) => setName(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
      />
      {error && (
        <p className="storage-alert" id={errorId}>
          {error}
        </p>
      )}
      <div>
        <button type="submit" className="button button-primary">
          Sign in
        </button>
      </div>
    </form>
  );
}

const LEVEL_WORDS = { organization: "organization", department: "department", division: "division", team: "team" } as const;

/** The account's organization, its units and roles, what it stores on the server, and joining with a link. */
function OrganizationSection({ onMessage }: { onMessage: (message: string) => void }) {
  const platform = usePlatform();
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const inputId = useId();
  const errorId = useId();
  const account = platform.account;
  if (!account) return null;
  const { usage, limit, org } = account;

  async function join(event: FormEvent) {
    event.preventDefault();
    const token = link.trim().split("#").pop()?.trim() ?? "";
    try {
      const result = await (await getOrgClient()).acceptInvite(token);
      await refreshAccount({ force: true });
      setLink("");
      setError("");
      onMessage(`You joined ${result.unit.name} as ${roleLabel(result.role, result.unit.level)}.`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "That link didn’t work.");
    }
  }

  return (
    <section className="information-section" aria-labelledby="organization-title" id="organization">
      <div className="information-section-heading">
        <h2 id="organization-title">{org ? "Organization" : "Storage on the Server"}</h2>
      </div>
      <div className="information-steps information-steps-single">
        <section className="information-card">
          <dl className="settings-facts">
            {org && (
              <>
                <dt>Organization</dt>
                <dd>{org.name}</dd>
                <dt>Your units</dt>
                <dd>
                  {org.units.length > 0
                    ? org.units.map((unit) => `${unit.name} (${unit.role === "admin" ? "" : `${LEVEL_WORDS[unit.level]}, `}${roleLabel(unit.role, unit.level)})`).join("; ")
                    : org.configAdmin
                      ? "Org Admin (set by the server)"
                      : "None yet"}
                </dd>
              </>
            )}
            <dt>Saved on the server</dt>
            <dd>
              {formatBytes(usage.bytes)}
              {limit.maxBytes !== null ? ` of ${formatBytes(limit.maxBytes)}` : ""}, {usage.records}
              {limit.maxRecords !== null ? ` of ${limit.maxRecords}` : ""} items
            </dd>
          </dl>
          {org?.member && (
            <p>
              <Link href="/shared">Shared with Me</Link>
              {org.admin && (
                <>
                  {" · "}
                  <Link href="/admin">Admin</Link>
                </>
              )}
            </p>
          )}
          {org && !org.member && (
            <form className="settings-form" onSubmit={join} noValidate>
              <p>You’re not in {org.name} yet, so your work isn’t saved to the server. Paste the invitation link an admin sent you.</p>
              <label className="field-label" htmlFor={inputId}>
                Invitation link
              </label>
              <input
                id={inputId}
                className="text-input"
                value={link}
                onChange={(event) => setLink(event.target.value)}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId : undefined}
              />
              {error && (
                <p className="storage-alert" id={errorId}>
                  {error}
                </p>
              )}
              <div>
                <button type="submit" className="button button-primary" disabled={!link.trim()}>
                  Join
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </section>
  );
}

type SpaceEstimate = { copy: number; usage?: number; quota?: number; persisted?: boolean };

/** How much room the browser copy takes, how much the browser allows, and whether it may be cleared. */
function BrowserSpace({ onMessage }: { onMessage: (message: string) => void }) {
  const status = useCacheStatus();
  const [space, setSpace] = useState<SpaceEstimate | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (!status.ready) return;
    let cancelled = false;
    const storage = typeof navigator !== "undefined" ? navigator.storage : undefined;
    void Promise.all([
      storage?.estimate?.().catch(() => undefined),
      storage?.persisted?.().catch(() => undefined),
    ]).then(([estimate, persisted]) => {
      if (cancelled) return;
      setSpace({ copy: estimateCacheSize(), usage: estimate?.usage, quota: estimate?.quota, persisted });
    });
    return () => {
      cancelled = true;
    };
  }, [status.ready, status.persistFailed, refresh]);

  const canPersist = typeof navigator !== "undefined" && typeof navigator.storage?.persist === "function";

  return (
    <section className="information-section" aria-labelledby="space-title" id="storage">
      <div className="information-section-heading">
        <h2 id="space-title">Space in This Browser</h2>
      </div>
      <div className="information-steps information-steps-single">
        <section className="information-card">
          {status.persistFailed && (
            <p className="settings-status" data-problem>
              The last save failed because this browser is out of space for this site. Download a backup,
              then remove documents you no longer need or free up space on this device.
            </p>
          )}
          {!space ? (
            <p>Checking…</p>
          ) : (
            <dl className="settings-facts">
              <dt>Your work in this browser</dt>
              <dd>About {formatBytes(space.copy)}</dd>
              <dt>Kept in</dt>
              <dd>
                {status.backend === "indexeddb"
                  ? "The browser’s site database (IndexedDB)"
                  : "localStorage, which browsers limit to about 5 MB per site"}
              </dd>
              {space.quota !== undefined && space.usage !== undefined && (
                <>
                  <dt>Room this browser allows the site</dt>
                  <dd>
                    {formatBytes(space.usage)} used of about {formatBytes(space.quota)}
                  </dd>
                </>
              )}
              {space.persisted !== undefined && (
                <>
                  <dt>Protected from automatic clearing</dt>
                  <dd>{space.persisted ? "Yes" : "No. The browser may clear it if the device runs low on space."}</dd>
                </>
              )}
            </dl>
          )}
          {canPersist && space?.persisted === false && (
            <div className="settings-actions">
              <button
                type="button"
                className="button button-secondary"
                onClick={async () => {
                  const granted = await navigator.storage.persist().catch(() => false);
                  onMessage(
                    granted
                      ? "This browser will keep your work unless you clear it yourself."
                      : "This browser declined. It may agree after you use the site more, or bookmark it.",
                  );
                  setRefresh((value) => value + 1);
                }}
              >
                Ask the browser to keep my work
              </button>
            </div>
          )}
        </section>
      </div>
    </section>
  );
}

export default function SettingsPanel() {
  const platform = usePlatform();
  const [message, setMessage] = useState("");
  const [unsynced, setUnsynced] = useState(false);
  const remote = platform.mode === "remote";
  const session = platform.session;
  const problem = platform.sync?.state === "error" || platform.sync?.state === "auth" || platform.sync?.state === "offline";

  async function run(action: () => Promise<void>, done: string) {
    try {
      await action();
      setMessage(done);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "That did not work. Try again.");
    }
  }

  return (
    <>
      <p className="information-lead">
        {remote
          ? "This site saves your work to your account, so you can open it on any device where you sign in. A copy is kept in this browser so the app works offline."
          : "This site saves your work in this browser only. Nothing you make is sent to a server, and there is no account."}
      </p>

      <p role="status" className="settings-message">
        {message}
      </p>

      <section className="information-section" aria-labelledby="storage-title">
        <div className="information-section-heading">
          <h2 id="storage-title">Where Your Work Is Saved</h2>
        </div>
        <div className="information-steps information-steps-single">
          <section className="information-card">
            {!remote ? (
              <p>
                In this browser, on this device. Other browsers and devices can’t see it. To move work,
                download templates and documents as JSON files and import them elsewhere.
              </p>
            ) : !platform.ready ? (
              <p>Checking your account…</p>
            ) : platform.error ? (
              <p className="settings-status" data-problem>
                The account service could not be started: {platform.error}
              </p>
            ) : session ? (
              <>
                <dl className="settings-facts">
                  <dt>Status</dt>
                  <dd className="settings-status" data-problem={problem || undefined}>
                    {syncLabel(platform.sync)}
                    {platform.sync?.message && platform.sync.state !== "synced" ? `. ${platform.sync.message}` : ""}
                  </dd>
                  <dt>Last synced</dt>
                  <dd>{formatTime(platform.sync?.lastSyncedAt)}</dd>
                </dl>
                <div className="settings-actions">
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={platform.sync?.state === "syncing"}
                    onClick={() => run(syncNow, "Sync finished.")}
                  >
                    Sync now
                  </button>
                  {platform.sync?.state === "auth" && (
                    <button type="button" className="button button-primary" onClick={() => run(async () => void (await signIn("/settings")), "")}>
                      Sign in again
                    </button>
                  )}
                </div>
              </>
            ) : (
              <p>
                You’re signed out, so work stays in this browser only. Sign in to save it to your account;
                what is already here is added to your account.
              </p>
            )}
          </section>
        </div>
      </section>

      {remote && platform.ready && !platform.error && (
        <section className="information-section" aria-labelledby="account-title">
          <div className="information-section-heading">
            <h2 id="account-title">Account</h2>
          </div>
          <div className="information-steps information-steps-single">
            <section className="information-card">
              {session ? (
                <>
                  <dl className="settings-facts">
                    <dt>Signed in as</dt>
                    <dd>{session.name ?? session.userId}</dd>
                    {session.email && (
                      <>
                        <dt>Email</dt>
                        <dd>{session.email}</dd>
                      </>
                    )}
                  </dl>
                  <p>Signing out removes your work from this browser. It stays in your account.</p>
                  <div className="settings-actions">
                    {!unsynced ? (
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={async () => {
                          try {
                            await signOut();
                          } catch (error) {
                            if (error instanceof UnsyncedChangesError) {
                              setUnsynced(true);
                              setMessage(error.message);
                            } else {
                              setMessage(error instanceof Error ? error.message : "Could not sign out.");
                            }
                          }
                        }}
                      >
                        Sign out
                      </button>
                    ) : (
                      <ConfirmAction
                        label="Sign out anyway"
                        warning="Changes that have not reached the server will be lost."
                        confirmLabel="Sign out and lose unsynced changes"
                        onConfirm={() => run(() => signOut({ discardUnsynced: true }), "Signed out.")}
                      />
                    )}
                  </div>
                  <p>
                    Your name, email, and password are managed by this site’s sign-in provider, not by
                    A11y Studio.
                  </p>
                </>
              ) : platform.auth === "dev" ? (
                <DevSignIn onMessage={setMessage} />
              ) : (
                <div className="settings-actions">
                  <button type="button" className="button button-primary" onClick={() => run(async () => void (await signIn("/settings")), "")}>
                    Sign in
                  </button>
                </div>
              )}
            </section>
          </div>
        </section>
      )}

      {remote && session && <OrganizationSection onMessage={setMessage} />}

      <BrowserSpace onMessage={setMessage} />

      <section className="information-section" aria-labelledby="data-title">
        <div className="information-section-heading">
          <h2 id="data-title">Your Data</h2>
        </div>
        <div className="information-steps information-steps-single">
          <section className="information-card">
            <h3>Download Everything</h3>
            <p>
              One JSON file with your templates, the Template Builder draft, document drafts, and finished
              documents in this browser.
            </p>
            <div className="settings-actions">
              <button
                type="button"
                className="button button-secondary"
                onClick={() => {
                  const stamp = new Date().toISOString().slice(0, 10);
                  downloadTextFile(`a11y-studio-backup-${stamp}.json`, backupJson(), "application/json");
                  setMessage("Backup downloaded.");
                }}
              >
                Download backup (JSON)
              </button>
            </div>
          </section>
          <section className="information-card">
            {remote && session ? (
              <>
                <h3>Wipe Your Data</h3>
                <p>
                  Deletes every template, draft, document, and image you have saved to this site’s server and in this
                  browser, and stops sharing anything you shared. This can’t be undone. Your account
                  {platform.account?.org ? " and your place in the organization stay" : " stays"}, and you stay signed
                  in.
                </p>
                <div className="settings-actions">
                  <ConfirmAction
                    label="Wipe data"
                    warning="Everything you saved to this site will be deleted from the server and this browser. Download a backup first if you may want it."
                    confirmLabel="Wipe everything permanently"
                    onConfirm={() => run(wipeData, "Your data was wiped. You’re still signed in.")}
                  />
                </div>
              </>
            ) : (
              <>
                <h3>Remove Your Work from This Browser</h3>
                <p>
                  Removes your templates, drafts, and documents from this browser.
                  {remote ? " Anything already in your account stays there." : " This can’t be undone."} Your
                  theme choice is kept.
                </p>
                <div className="settings-actions">
                  <ConfirmAction
                    label="Remove from this browser"
                    warning="Your templates, drafts, and documents will be removed from this browser. Download a backup first if you may want them."
                    confirmLabel="Remove everything from this browser"
                    onConfirm={() => {
                      clearCache();
                      setMessage("Your work was removed from this browser.");
                    }}
                  />
                </div>
              </>
            )}
          </section>
        </div>
      </section>

      <p>
        <Link href="/privacy-policy">Read the Privacy Policy</Link> for what is stored and where.
      </p>
    </>
  );
}
