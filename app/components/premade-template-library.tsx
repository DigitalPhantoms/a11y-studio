"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  getPremadeTemplates,
  PREMADE_PAGES,
  type PremadeCategory,
} from "../lib/premade-templates";
import type { Template } from "../types/template";
import { saveTemplate } from "./use-template";

const COPY: Record<
  PremadeCategory,
  { eyebrow: string; intro: string; noun: string; label: string }
> = {
  document: {
    eyebrow: "PRE-MADE DOCUMENT TEMPLATES",
    intro:
      "Start from a ready-made document. Fill it in, check it and export a tagged PDF.",
    noun: "document template",
    label: "Document templates",
  },
  table: {
    eyebrow: "PRE-MADE TABLE TEMPLATES",
    intro:
      "Start from a ready-made table with a caption and column headings already in place.",
    noun: "table template",
    label: "Table templates",
  },
  form: {
    eyebrow: "PRE-MADE FORM TEMPLATES",
    intro:
      "Start from a ready-made form with labelled fields. Fill it in and export a fillable, tagged PDF.",
    noun: "form template",
    label: "Form templates",
  },
};

export default function PremadeTemplateLibrary({
  category,
}: {
  category: PremadeCategory;
}) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const copy = COPY[category];

  // The copy gets its own id and its own content, so editing it in the Template
  // Builder never changes the premade original. Saving twice makes two copies.
  function saveCopy(template: Template) {
    setMessage("");
    setError("");
    const copyOfTemplate: Template = {
      ...structuredClone(template),
      id: window.crypto.randomUUID(),
    };
    if (saveTemplate(copyOfTemplate)) {
      setMessage(`“${template.title}” was saved to your Template Library.`);
    } else {
      setError(
        "The template couldn’t be saved in this browser. Check that browser storage is available and try again.",
      );
    }
  }

  const entries = getPremadeTemplates(category);

  return (
    <main className="workspace-page" id="main-content" tabIndex={-1}>
      <div className="workspace-heading">
        <div>
          <p className="eyebrow">{copy.eyebrow}</p>
          <h1>{PREMADE_PAGES[category].title}</h1>
          <p className="workspace-intro">{copy.intro}</p>
        </div>
        <div className="workspace-actions">
          <Link className="button button-secondary" href="/doc-library">
            Document Library
          </Link>
        </div>
      </div>

      {message && (
        <p className="success-alert" role="status">
          {message}{" "}
          <Link href="/template-library">Open your Template Library</Link>
        </p>
      )}
      {error && (
        <p className="storage-alert" role="alert">
          {error}
        </p>
      )}

      {entries.length === 0 ? (
        <section className="empty-library">
          <span className="checker-empty-icon" aria-hidden="true">▤</span>
          <h2>No Templates Here Yet</h2>
          <p>Pre-made {copy.noun}s will appear here.</p>
        </section>
      ) : (
        <section className="template-grid" aria-label={copy.label}>
          {entries.map(({ template, description }) => (
            <article className="template-card" key={template.id}>
              <div className="template-card-top">
                <span className="template-card-icon" aria-hidden="true">▤</span>
                <span className="template-language">Language: {template.language}</span>
              </div>
              <h2>{template.title}</h2>
              <p>{description}</p>
              <div className="template-card-actions">
                <div className="template-card-primary-actions">
                  <button
                    className="button button-primary button-small"
                    onClick={() =>
                      router.push(
                        `/template-library/${encodeURIComponent(template.id)}?mode=new&documentId=${window.crypto.randomUUID()}`,
                      )
                    }
                    type="button"
                  >
                    Use template <span aria-hidden="true">→</span>
                  </button>
                  <button
                    aria-label={`Save a copy of ${template.title} to my Template Library`}
                    className="button button-secondary button-small"
                    onClick={() => saveCopy(template)}
                    type="button"
                  >
                    Save a copy
                  </button>
                </div>
              </div>
            </article>
          ))}
        </section>
      )}
      <p className="library-storage-note">
        Pre-made templates can’t be edited or removed. To customize one, save a
        copy to your Template Library and edit the copy. When you use a template,
        your finished document is saved to your Document Library in this browser.
      </p>
    </main>
  );
}
