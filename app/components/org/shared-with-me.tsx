"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { formatDateTime } from "../../lib/format";
import type { IncomingShare, OrgUnit, OutgoingShare, ShareKind } from "../../lib/platform/adapters/org-http";
import { getOrgClient, openSharedItem } from "../../lib/platform/runtime";
import { isSavedDocument, saveDocument } from "../../lib/saved-documents";
import { isTemplate, normalizeTemplate } from "../../lib/template-validation";
import { saveTemplate, useTemplateLibrary } from "../use-template";
import { useSavedDocuments } from "../use-saved-documents";
import { LEVELS, LEVEL_LABELS, OrgGate, UnitPath, errorText, personLabel, sharedCategory, useLoad } from "./org-common";

/** Templates and documents others shared with you, and what you have shared. */
export default function SharedWithMe() {
  return <OrgGate returnTo="/shared">{() => <Shared />}</OrgGate>;
}

/**
 * Copies a shared item into this browser's library (and, by sync, the
 * account), with a new id so it is the visitor's own from then on. The data
 * came from another person, so it is checked like an imported file.
 */
async function copyToLibrary(share: IncomingShare) {
  const opened = await openSharedItem(share.id);
  if (share.kind === "template") {
    if (!isTemplate(opened.data)) throw new Error("This shared template couldn’t be read.");
    const copy = { ...normalizeTemplate(opened.data), id: window.crypto.randomUUID() };
    if (!saveTemplate(copy)) throw new Error("The copy couldn’t be saved in this browser.");
    return { href: "/template-library", where: "your Template Library" };
  }
  if (!isSavedDocument(opened.data)) throw new Error("This shared document couldn’t be read.");
  const { createdAt: _createdAt, updatedAt: _updatedAt, ...input } = opened.data;
  if (!saveDocument({ ...input, id: window.crypto.randomUUID() })) throw new Error("The copy couldn’t be saved in this browser.");
  return { href: "/doc-library", where: "your Document Library" };
}

const KINDS: { kind: ShareKind; heading: string }[] = [
  { kind: "template", heading: "Templates" },
  { kind: "document", heading: "Documents" },
];

/** One kind's items by how widely they were shared: the organization first, then each level down, then personal shares. */
function categorize(kind: ShareKind, shares: IncomingShare[], units: OrgUnit[]) {
  const items = shares.filter((share) => share.kind === kind);
  const levelOf = ({ via }: IncomingShare) => {
    if (via.type === "user") return "person";
    // Both lists were read together, so a unit is only missing if it was added in between.
    return units.find((unit) => unit.id === via.id)?.level ?? "team";
  };
  return [
    ...LEVELS.map((level) => ({ id: level as string, title: sharedCategory(level, kind) })),
    { id: "person", title: "Shared Directly with You" },
  ]
    .map((category) => ({ ...category, items: items.filter((share) => levelOf(share) === category.id) }))
    .filter((category) => category.items.length > 0);
}

function SharedCard({ title, heading: Heading, audience, meta, children }: { title: string; heading: "h3" | "h4"; audience: ReactNode; meta: ReactNode; children: ReactNode }) {
  return (
    <li className="template-card shared-card">
      <p className="shared-audience">{audience}</p>
      <Heading>{title}</Heading>
      <p className="shared-meta">{meta}</p>
      <div className="template-card-actions">{children}</div>
    </li>
  );
}

function Shared() {
  const incoming = useLoad("incoming", async () => {
    const client = await getOrgClient();
    const [shares, org] = await Promise.all([client.incoming(), client.org()]);
    return { shares, units: org.units };
  });
  const outgoing = useLoad("outgoing", async () => (await getOrgClient()).outgoing());
  const { templates } = useTemplateLibrary();
  const { documents } = useSavedDocuments();
  const [message, setMessage] = useState<{ text: string; href?: string; label?: string }>({ text: "" });
  const [busy, setBusy] = useState<string | null>(null);
  const units = incoming.data?.units ?? [];

  const titleOf = (share: OutgoingShare) =>
    (share.kind === "template" ? templates.find((item) => item.id === share.recordId)?.title : documents.find((item) => item.id === share.recordId)?.title) ||
    "Untitled";

  async function copy(share: IncomingShare) {
    setBusy(share.id);
    try {
      const result = await copyToLibrary(share);
      setMessage({ text: `A copy of “${share.title}” was added to ${result.where}.`, href: result.href, label: "Open it" });
    } catch (error) {
      setMessage({ text: errorText(error) });
    } finally {
      setBusy(null);
    }
  }

  async function stop(share: OutgoingShare) {
    try {
      await (await getOrgClient()).removeShare(share.id);
      setMessage({ text: `${titleOf(share)} is no longer shared with ${share.target.name ?? "them"}.` });
      outgoing.reload();
    } catch (error) {
      setMessage({ text: errorText(error) });
    }
  }

  return (
    <>
      <p className="information-lead">
        Templates and documents people in your organization shared with you or with your units, grouped by how widely they were
        shared. Copy one to make it your own: your copy doesn’t change when they edit theirs.
      </p>
      <p role="status" className="settings-message">
        {message.text}
        {message.href && (
          <>
            {" "}
            <Link href={message.href}>{message.label}</Link>
          </>
        )}
      </p>

      {incoming.error && <p className="settings-status" data-problem>{incoming.error}</p>}
      {!incoming.data && !incoming.error && <p>Loading…</p>}
      {incoming.data &&
        KINDS.map(({ kind, heading }) => {
          const categories = categorize(kind, incoming.data!.shares, units);
          return (
            <section key={kind} className="shared-section" aria-labelledby={`shared-${kind}`}>
              <h2 id={`shared-${kind}`}>{heading}</h2>
              {categories.length === 0 && <p>No {heading.toLowerCase()} shared with you yet.</p>}
              {categories.map((category) => (
                <section key={category.id} className="shared-category" aria-labelledby={`shared-${kind}-${category.id}`}>
                  <div className="shared-category-heading">
                    <h3 id={`shared-${kind}-${category.id}`}>{category.title}</h3>
                    <span className="panel-count">
                      {category.items.length} {category.items.length === 1 ? "item" : "items"}
                    </span>
                  </div>
                  <ul className="shared-grid">
                    {category.items.map((share) => (
                      <SharedCard
                        key={share.id}
                        title={share.title}
                        heading="h4"
                        audience={share.via.type === "unit" ? <UnitPath unitId={share.via.id} name={share.via.name ?? "Your unit"} units={units} /> : "Only you"}
                        meta={
                          <>
                            From {personLabel(share.owner)}
                            <br />
                            Updated {formatDateTime(share.updatedAt)}
                          </>
                        }
                      >
                        <button type="button" className="button button-secondary button-small" disabled={busy === share.id} onClick={() => void copy(share)}>
                          Copy to my {heading.toLowerCase()}
                          <span className="sr-only">: {share.title}</span>
                        </button>
                      </SharedCard>
                    ))}
                  </ul>
                </section>
              ))}
            </section>
          );
        })}

      <section className="shared-section" aria-labelledby="shared-by-you">
        <h2 id="shared-by-you">Shared by You</h2>
        <p>Share from the Template Library or the Document Library.</p>
        {outgoing.error && <p className="settings-status" data-problem>{outgoing.error}</p>}
        {outgoing.data &&
          (outgoing.data.length === 0 ? (
            <p>You haven’t shared anything.</p>
          ) : (
            <ul className="shared-grid">
              {outgoing.data.map((share) => {
                const { target } = share;
                const name = target.name ?? target.id;
                const level = target.type === "unit" ? units.find((unit) => unit.id === target.id)?.level : undefined;
                return (
                  <SharedCard
                    key={share.id}
                    title={titleOf(share)}
                    heading="h3"
                    audience={target.type === "unit" ? <UnitPath unitId={target.id} name={name} units={units} /> : name}
                    meta={
                      <>
                        {share.kind === "template" ? "Template" : "Document"}, shared with{" "}
                        {target.type === "user" ? "one person" : level === "organization" ? "the whole organization" : `a ${level ? LEVEL_LABELS[level].toLowerCase() : "unit"}`}
                      </>
                    }
                  >
                    <button type="button" className="text-button" onClick={() => void stop(share)}>
                      Stop sharing
                      <span className="sr-only">
                        {" "}
                        {titleOf(share)} with {name}
                      </span>
                    </button>
                  </SharedCard>
                );
              })}
            </ul>
          ))}
      </section>
    </>
  );
}
