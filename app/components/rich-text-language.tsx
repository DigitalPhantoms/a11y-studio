"use client";

import { Mark, mergeAttributes, type Editor } from "@tiptap/react";
import { useState, type FormEvent } from "react";
import { ISO_639_1_LANGUAGES, LANGUAGE_CODES, isValidLanguageTag } from "../lib/languages";

/**
 * The language of a phrase inside a block (WCAG 3.1.2, ATAG 2.0 B.2.1.1).
 * Stored as <span lang="…">, which sanitizeRichHtml keeps only with a valid
 * tag, and written to the PDF as a Span with its own /Lang.
 */
export const LanguageMark = Mark.create({
  name: "language",
  // Typing just after the phrase goes back to the surrounding language.
  inclusive: false,
  addAttributes() {
    return {
      lang: {
        default: null,
        parseHTML: (element) => element.getAttribute("lang"),
        renderHTML: (attributes) => (attributes.lang ? { lang: attributes.lang } : {}),
      },
    };
  },
  parseHTML() {
    return [
      {
        tag: "span[lang]",
        getAttrs: (element) => (isValidLanguageTag(element.getAttribute("lang") ?? "") ? null : false),
      },
    ];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes), 0];
  },
});

export function languageName(code: string) {
  return ISO_639_1_LANGUAGES.find((language) => language.code === code)?.name ?? code;
}

/**
 * The form under the toolbar that marks the selected words as another
 * language, changes that language, or removes it.
 */
export function PhraseLanguageForm({
  editor,
  id,
  onClose,
}: {
  editor: Editor;
  id: string;
  onClose: () => void;
}) {
  const current = (editor.getAttributes("language").lang as string | undefined) ?? "";
  const [selected, setSelected] = useState(
    current && !LANGUAGE_CODES.includes(current) ? "custom" : current,
  );
  const [code, setCode] = useState(current);
  const [error, setError] = useState("");
  const isMarked = editor.isActive("language");
  const baseId = `${id}-phrase-language`;

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const lang = (selected === "custom" ? code : selected).trim();
    if (!isValidLanguageTag(lang)) {
      setError(
        selected === "custom" || selected
          ? "Enter a valid language code, such as fr or es-MX."
          : "Choose the language of the selected words.",
      );
      return;
    }
    if (editor.state.selection.empty && !isMarked) {
      setError("Select the words that are in another language first.");
      return;
    }
    editor.chain().focus().extendMarkRange("language").setMark("language", { lang }).run();
    onClose();
  }

  function remove() {
    editor.chain().focus().extendMarkRange("language").unsetMark("language").run();
    onClose();
  }

  return (
    <form
      className="rich-text-link-form rich-text-language-form"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        editor.commands.focus();
        onClose();
      }}
      onSubmit={apply}
    >
      <label htmlFor={`${baseId}-select`}>Language of the selected words</label>
      <select
        autoFocus
        className="rich-text-language-select"
        id={`${baseId}-select`}
        onChange={(event) => {
          setSelected(event.target.value);
          setError("");
        }}
        value={selected}
      >
        <option value="">Select a language…</option>
        {ISO_639_1_LANGUAGES.map((language) => (
          <option key={language.code} value={language.code}>
            {language.name} ({language.code})
          </option>
        ))}
        <option value="custom">Other — enter a language code</option>
      </select>
      {selected === "custom" && (
        <>
          <label htmlFor={`${baseId}-code`}>Language code</label>
          <input
            aria-invalid={Boolean(error)}
            id={`${baseId}-code`}
            onChange={(event) => {
              setCode(event.target.value);
              setError("");
            }}
            placeholder="For example fr or es-MX"
            type="text"
            value={code}
          />
        </>
      )}
      <button className="rich-text-tool" type="submit">
        {isMarked ? "Change language" : "Apply language"}
      </button>
      {isMarked && (
        <button className="rich-text-tool" onClick={remove} type="button">
          Remove language
        </button>
      )}
      <button
        className="rich-text-tool"
        onClick={() => {
          editor.commands.focus();
          onClose();
        }}
        type="button"
      >
        Cancel
      </button>
      {error && (
        <p className="rich-text-link-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
