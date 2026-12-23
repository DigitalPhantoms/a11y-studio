"use client";

import { useState } from "react";
import type { TemplateBlock } from "../../types/template";
import {
  ISO_639_1_LANGUAGES,
  LANGUAGE_CODES,
  isValidLanguageTag,
} from "../../lib/languages";

/** Page breaks and dividers have no text, so a language would mean nothing. */
function supportsLanguage(block: TemplateBlock) {
  return block.type !== "page-break" && block.type !== "divider";
}

/**
 * Lets one block be marked as a different language from the document
 * (WCAG 3.1.2 Language of Parts). It stays collapsed behind a checkbox so the
 * block editor is not cluttered. `block.lang === undefined` means "same as the
 * document"; an empty string means "turned on, language not chosen yet".
 */
export default function BlockLanguage({
  block,
  idPrefix,
  onChange,
}: {
  block: TemplateBlock;
  idPrefix: string;
  onChange: (updates: Partial<TemplateBlock>) => void;
}) {
  // "Other" was picked. Without this the code field would disappear the moment
  // the typed text happened to match a listed language (for example "es").
  const [otherSelected, setOtherSelected] = useState(false);

  if (!supportsLanguage(block)) return null;

  const enabled = block.lang !== undefined;
  const lang = block.lang ?? "";
  const isListed = LANGUAGE_CODES.includes(lang);
  const showCodeField =
    enabled && (otherSelected || (lang !== "" && !isListed));
  const selectValue = showCodeField ? "custom" : isListed ? lang : "";
  const invalid = enabled && !isValidLanguageTag(lang);
  const baseId = `${idPrefix}block-${block.id}-language`;
  const hintId = `${baseId}-hint`;

  const hint =
    enabled && lang === ""
      ? "Choose a language for this block, or turn this option off."
      : enabled && invalid
        ? "Enter a valid language code, such as fr or es-MX."
        : "Screen readers and PDF tools switch to this language for this block only. The rest of the document keeps the document language.";

  return (
    <div style={{ marginTop: 12 }}>
      <label className="optional-document-toggle" htmlFor={`${baseId}-enabled`}>
        <input
          id={`${baseId}-enabled`}
          type="checkbox"
          checked={enabled}
          onChange={(event) => {
            setOtherSelected(false);
            onChange({ lang: event.target.checked ? "" : undefined });
          }}
        />
        <span>
          This block is in a different language{" "}
          <span className="optional-label">than the document</span>
        </span>
      </label>

      {enabled && (
        <div className="optional-document-input">
          <label className="field-label" htmlFor={`${baseId}-select`}>
            Block language
          </label>
          <select
            id={`${baseId}-select`}
            className="text-input"
            aria-describedby={hintId}
            value={selectValue}
            onChange={(event) => {
              const value = event.target.value;
              setOtherSelected(value === "custom");
              onChange({ lang: value === "custom" ? "" : value });
            }}
          >
            <option value="">Select a language…</option>
            {ISO_639_1_LANGUAGES.map((language) => (
              <option key={language.code} value={language.code}>
                {language.name} ({language.code})
              </option>
            ))}
            <option value="custom">Other — enter a language code</option>
          </select>

          {showCodeField && (
            <div className="custom-language-field">
              <label className="field-label" htmlFor={`${baseId}-code`}>
                Language code
              </label>
              <input
                id={`${baseId}-code`}
                className="text-input"
                aria-describedby={hintId}
                aria-invalid={invalid}
                list={`${baseId}-list`}
                value={lang}
                onChange={(event) =>
                  onChange({ lang: event.target.value.trim() })
                }
                placeholder="Type or select a language code (e.g. fr, es-MX)"
              />
              <datalist id={`${baseId}-list`}>
                {ISO_639_1_LANGUAGES.map((language) => (
                  <option key={language.code} value={language.code}>
                    {language.name} ({language.code})
                  </option>
                ))}
              </datalist>
            </div>
          )}

          <p className="field-hint" id={hintId}>
            {hint}
          </p>
        </div>
      )}
    </div>
  );
}
