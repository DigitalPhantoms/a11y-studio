"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { getOrgClient, refreshAccount, signIn } from "../../lib/platform/runtime";
import { usePlatform } from "../platform-provider";
import { LEVEL_LABELS, errorText, roleLabel } from "./org-common";

const TOKEN = /^[A-Za-z0-9_-]{20,200}$/;

function subscribeHash(listener: () => void) {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}

/**
 * Accepts an invitation link (/invite#<code>). The code is in the fragment,
 * so it is never sent to the site's web server or written to its logs; it
 * goes only to the API, once, when the visitor chooses to join.
 */
export default function InviteAccept() {
  const platform = usePlatform();
  const router = useRouter();
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash.slice(1), () => "");
  const [state, setState] = useState<{ busy?: boolean; error?: string; joined?: string }>({});
  const token = TOKEN.test(hash) ? hash : null;

  if (platform.mode === "local") {
    return <p className="information-lead">This site saves work in your browser only, so there are no organizations to join.</p>;
  }
  if (state.joined) {
    return (
      <>
        <p className="information-lead" role="status">
          {state.joined}
        </p>
        <p>
          <Link href="/shared">See what is shared with you</Link> or <Link href="/settings#organization">open Settings</Link>.
        </p>
      </>
    );
  }
  if (!token) {
    return <p className="information-lead">This link is missing its invitation code. Ask the person who sent it for a new link.</p>;
  }
  if (!platform.ready) return <p role="status">Loading…</p>;
  if (!platform.session) {
    return (
      <>
        <p className="information-lead">You’ve been invited to join an organization on this site. Sign in first, then come back here to join.</p>
        <div className="settings-actions">
          <button
            type="button"
            className="button button-primary"
            onClick={async () => {
              const next = await signIn(`/invite#${token}`);
              if (next) router.push(next);
            }}
          >
            Sign in
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <p className="information-lead">
        You’ve been invited to join an organization as {platform.session.name ?? "this account"}. Its admins will see your
        name, email address, when you last used the site and how much you store, and people in it can share with you.
      </p>
      {state.error && (
        <p className="settings-status" data-problem role="alert">
          {state.error}
        </p>
      )}
      <div className="settings-actions">
        <button
          type="button"
          className="button button-primary"
          disabled={state.busy}
          onClick={async () => {
            setState({ busy: true });
            try {
              const result = await (await getOrgClient()).acceptInvite(token);
              // The code is used: take it out of the address bar and history.
              window.history.replaceState(null, "", "/invite");
              await refreshAccount({ force: true });
              setState({
                joined: `You joined ${result.unit.name} (${LEVEL_LABELS[result.unit.level].toLowerCase()}) as ${roleLabel(result.role, result.unit.level)}.`,
              });
            } catch (error) {
              setState({ error: errorText(error) });
            }
          }}
        >
          Join
        </button>
      </div>
    </>
  );
}
