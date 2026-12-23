"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { OutgoingShare, Person, ShareKind } from "../../lib/platform/adapters/org-http";
import { getOrgClient, syncNow } from "../../lib/platform/runtime";
import { usePlatform } from "../platform-provider";
import { LEVELS, LEVEL_LABELS, errorText, personLabel, sharedCategory, unitsAbove, useLoad } from "./org-common";

/**
 * "Share" for one template or saved document. Shown only in a synced build,
 * to members of an organization; renders nothing otherwise.
 */
export function ShareButton({ kind, recordId, title }: { kind: ShareKind; recordId: string; title: string }) {
  const platform = usePlatform();
  const [open, setOpen] = useState(false);
  if (platform.mode !== "remote" || !platform.session || !platform.account?.org?.member) return null;
  const label = title || "Untitled";
  return (
    <>
      <button type="button" className="button button-secondary button-small" onClick={() => setOpen(true)}>
        Share<span className="sr-only"> {label}</span>
      </button>
      {open && <ShareDialog kind={kind} recordId={recordId} title={label} onClose={() => setOpen(false)} />}
    </>
  );
}

function ShareDialog({ kind, recordId, title, onClose }: { kind: ShareKind; recordId: string; title: string; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const id = useId();
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<Person[] | null>(null);
  const [unitId, setUnitId] = useState("");
  const [busy, setBusy] = useState(false);

  const org = useLoad("share-units", async () => (await getOrgClient()).org());
  const outgoing = useLoad(`outgoing:${kind}:${recordId}`, async () =>
    (await (await getOrgClient()).outgoing()).filter((share) => share.kind === kind && share.recordId === recordId),
  );
  const units = org.data?.units ?? [];
  const shareable = units.filter((unit) => unit.canShare);
  const chosen = shareable.find((unit) => unit.id === unitId);
  const levelOf = (id: string) => units.find((unit) => unit.id === id)?.level;

  // Opened once; see spreadsheet-import-dialog.tsx for why close() isn't in a cleanup.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!openerRef.current && document.activeElement instanceof HTMLElement) openerRef.current = document.activeElement;
    if (!dialog.open) dialog.showModal();
  }, []);

  const finish = () => {
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
    openerRef.current?.focus();
    onClose();
  };

  async function shareWith(target: { type: "user" | "unit"; id: string }, name: string) {
    setBusy(true);
    try {
      // The server shares what it has: send the latest copy first.
      await syncNow();
      await (await getOrgClient()).share(kind, recordId, target);
      setMessage(`Shared with ${name}.`);
      outgoing.reload();
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function search(event: FormEvent) {
    event.preventDefault();
    try {
      setPeople(await (await getOrgClient()).searchPeople(query.trim(), "members"));
    } catch (error) {
      setMessage(errorText(error));
    }
  }

  async function stop(share: OutgoingShare) {
    try {
      await (await getOrgClient()).removeShare(share.id);
      setMessage(`No longer shared with ${share.target.name ?? "them"}.`);
      outgoing.reload();
    } catch (error) {
      setMessage(errorText(error));
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="ss-import-dialog share-dialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-intro`}
      onClose={() => {
        openerRef.current?.focus();
        onClose();
      }}
    >
      <h2 id={`${id}-title`} className="ss-import-title">
        Share “{title}”
      </h2>
      <p id={`${id}-intro`} className="ss-import-intro">
        People you share with can view this {kind} and make their own copy. They always see your latest synced version, and
        you can stop sharing at any time.
      </p>
      <p role="status" className="settings-message">
        {message}
      </p>

      <h3 className="ss-import-heading">With People</h3>
      <form className="settings-form" onSubmit={search} role="search" aria-label="People in your organization">
        <label className="field-label" htmlFor={`${id}-person`}>
          Name or email
        </label>
        <input id={`${id}-person`} className="text-input" value={query} onChange={(event) => setQuery(event.target.value)} />
        <div>
          <button type="submit" className="button button-secondary button-small" disabled={query.trim().length < 2}>
            Find people
          </button>
        </div>
      </form>
      {people &&
        (people.length === 0 ? (
          <p>Nobody in your organization matches.</p>
        ) : (
          <ul className="admin-plain-list" aria-label="People found">
            {people.map((person) => (
              <li key={person.userId}>
                {personLabel(person)}
                {person.email && person.email !== personLabel(person) ? ` (${person.email})` : ""}{" "}
                <button type="button" className="text-button" disabled={busy} onClick={() => shareWith({ type: "user", id: person.userId }, personLabel(person))}>
                  Share<span className="sr-only"> with {personLabel(person)}</span>
                </button>
              </li>
            ))}
          </ul>
        ))}

      {shareable.length > 0 && (
        <>
          <h3 className="ss-import-heading">With a Unit</h3>
          <div className="settings-form">
            <label className="field-label" htmlFor={`${id}-unit`}>
              Unit
            </label>
            <select id={`${id}-unit`} className="text-input" value={unitId} onChange={(event) => setUnitId(event.target.value)} aria-describedby={`${id}-reach`}>
              <option value="">Choose who it’s for</option>
              {LEVELS.map((level) => ({ level, items: shareable.filter((unit) => unit.level === level) }))
                .filter(({ items }) => items.length > 0)
                .map(({ level, items }) => (
                  <optgroup key={level} label={level === "organization" ? "Whole organization" : `${LEVEL_LABELS[level]}s`}>
                    {items.map((unit) => {
                      const above = unitsAbove(unit.id, units);
                      return (
                        <option key={unit.id} value={unit.id}>
                          {unit.name}
                          {above.length > 0 && ` (in ${above.join(", ")})`}
                        </option>
                      );
                    })}
                  </optgroup>
                ))}
            </select>
            <p className="field-hint" id={`${id}-reach`} aria-live="polite">
              {chosen
                ? `Everyone in ${chosen.name}${chosen.level === "team" ? "" : " and the units inside it"} will find it under ${sharedCategory(chosen.level, kind)} in Shared with Me.`
                : "It reaches everyone in the unit and in the units inside it."}
            </p>
            <div>
              <button
                type="button"
                className="button button-secondary button-small"
                disabled={busy || !chosen}
                onClick={() => chosen && void shareWith({ type: "unit", id: chosen.id }, chosen.name)}
              >
                Share with unit
              </button>
            </div>
          </div>
        </>
      )}

      <h3 className="ss-import-heading">Shared With</h3>
      {outgoing.error && <p className="settings-status" data-problem>{outgoing.error}</p>}
      {outgoing.data &&
        (outgoing.data.length === 0 ? (
          <p>Nobody yet.</p>
        ) : (
          <ul className="admin-plain-list">
            {outgoing.data.map((share) => (
              <li key={share.id}>
                {share.target.name ?? share.target.id} ({share.target.type === "unit" ? (levelOf(share.target.id) ?? "unit") : "person"}){" "}
                <button type="button" className="text-button" onClick={() => void stop(share)}>
                  Stop sharing<span className="sr-only"> with {share.target.name ?? share.target.id}</span>
                </button>
              </li>
            ))}
          </ul>
        ))}

      <div className="settings-actions">
        <button type="button" className="button button-primary" onClick={finish}>
          Done
        </button>
      </div>
    </dialog>
  );
}
