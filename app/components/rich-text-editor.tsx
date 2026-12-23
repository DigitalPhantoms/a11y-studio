"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import { Placeholder } from "@tiptap/extensions";
import { encodeRichText, richTextEditorContent } from "../lib/rich-text";
import { LanguageMark, languageName, PhraseLanguageForm } from "./rich-text-language";

type RichTextEditorProps = {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  minHeight?: number;
  inline?: boolean;
  /** Extra controls shown in their own toolbar group beside the text formatting buttons. */
  toolbarExtras?: ReactNode;
  /** Accessible name of the extras group, e.g. "Form field options". */
  toolbarExtrasLabel?: string;
  /** Extra buttons at the end of the text formatting row, e.g. alignment. */
  toolbarEnd?: ReactNode;
  /** Keeps the toolbar behind a "Formatting" button, for short answers that rarely need it. */
  collapsibleToolbar?: boolean;
};

export default function RichTextEditor({
  id,
  value,
  onChange,
  placeholder,
  minHeight,
  inline = false,
  toolbarExtras,
  toolbarExtrasLabel = "More options",
  toolbarEnd,
  collapsibleToolbar = false,
}: RichTextEditorProps) {
  const lastValue = useRef(value);
  const [isToolbarOpen, setIsToolbarOpen] = useState(!collapsibleToolbar);
  const [isLinkFormOpen, setIsLinkFormOpen] = useState(false);
  const [isLanguageFormOpen, setIsLanguageFormOpen] = useState(false);
  const [linkHref, setLinkHref] = useState("");
  const [linkError, setLinkError] = useState("");
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: false }),
      Link.configure({ openOnClick: false, autolink: true }),
      LanguageMark,
      Placeholder.configure({ placeholder }),
    ],
    content: richTextEditorContent(value),
    immediatelyRender: false,
    editorProps: {
      attributes: {
        id,
        "aria-label": placeholder,
        "data-placeholder": placeholder,
      },
      handleKeyDown: inline
        ? (_view, event) => event.key === "Enter"
        : undefined,
    },
    onUpdate: ({ editor: currentEditor }) => {
      const nextValue = encodeRichText(currentEditor.getHTML());
      lastValue.current = nextValue;
      onChange(nextValue);
    },
  });

  useEffect(() => {
    if (!editor) return;
    if (lastValue.current !== value) {
      lastValue.current = value;
      editor.commands.setContent(richTextEditorContent(value), { emitUpdate: false });
    }
  }, [editor, value]);

  function applyLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const href = linkHref.trim();
    if (!/^(https?:\/\/|mailto:)[^\s]+$/i.test(href)) {
      setLinkError("Enter a web address starting with http:// or https://, or an email link starting with mailto:.");
      return;
    }

    editor?.chain().focus().extendMarkRange("link").setLink({ href }).run();
    setIsLinkFormOpen(false);
    setLinkHref("");
    setLinkError("");
  }

  if (!editor) {
    return <div className="rich-text-editor" style={{ minHeight }} aria-hidden="true" />;
  }

  const editorBox = (
    <div className={`rich-text-editor${inline ? " rich-text-editor-inline" : ""}`}>
      <div
        aria-label="Text formatting"
        className="rich-text-toolbar"
        hidden={!isToolbarOpen}
        role="group"
      >
        <button
          aria-label="Bold"
          aria-pressed={editor.isActive("bold")}
          className="rich-text-tool"
          onClick={() => editor.chain().focus().toggleBold().run()}
          type="button"
        >
          <strong>B</strong>
        </button>
        <button
          aria-label="Italic"
          aria-pressed={editor.isActive("italic")}
          className="rich-text-tool"
          onClick={() => editor.chain().focus().toggleItalic().run()}
          type="button"
        >
          <em>I</em>
        </button>
        <button
          aria-label="Strikethrough"
          aria-pressed={editor.isActive("strike")}
          className="rich-text-tool"
          onClick={() => editor.chain().focus().toggleStrike().run()}
          type="button"
        >
          <s>S</s>
        </button>
        {!inline && (
          <>
            <button
              aria-pressed={editor.isActive("bulletList")}
              className="rich-text-tool rich-text-tool-bullets"
              onClick={() => editor.chain().focus().toggleBulletList().run()}
              type="button"
            >
              Bulleted list
            </button>
            <button
              aria-pressed={editor.isActive("orderedList")}
              className="rich-text-tool rich-text-tool-numbers"
              onClick={() => editor.chain().focus().toggleOrderedList().run()}
              type="button"
            >
              Numbered list
            </button>
          </>
        )}
        <button
          aria-label={editor.isActive("link") ? "Remove link" : "Add link"}
          aria-pressed={editor.isActive("link")}
          className="rich-text-tool"
          onClick={() => {
            if (editor.isActive("link")) {
              editor.chain().focus().unsetLink().run();
            } else {
              setLinkHref(editor.getAttributes("link").href ?? "");
              setLinkError("");
              setIsLanguageFormOpen(false);
              setIsLinkFormOpen((current) => !current);
            }
          }}
          type="button"
        >
          {editor.isActive("link") ? "Remove link" : "Add link"}
        </button>
        <button
          aria-describedby={editor.isActive("language") ? `${id}-phrase-language-current` : undefined}
          aria-expanded={isLanguageFormOpen}
          className={`rich-text-tool${editor.isActive("language") ? " is-active" : ""}`}
          onClick={() => {
            setIsLinkFormOpen(false);
            setIsLanguageFormOpen((current) => !current);
          }}
          type="button"
        >
          Language
        </button>
        {editor.isActive("language") && (
          <span className="sr-only" id={`${id}-phrase-language-current`}>
            {languageName(editor.getAttributes("language").lang ?? "")}
          </span>
        )}
        {toolbarEnd}
      </div>
      {toolbarExtras && (
        <div
          className="rich-text-toolbar rich-text-toolbar-extras"
          role="group"
          aria-label={toolbarExtrasLabel}
        >
          {toolbarExtras}
        </div>
      )}
      {isLanguageFormOpen && (
        <PhraseLanguageForm
          editor={editor}
          id={id}
          key={editor.getAttributes("language").lang ?? ""}
          onClose={() => setIsLanguageFormOpen(false)}
        />
      )}
      {isLinkFormOpen && (
        <form className="rich-text-link-form" onSubmit={applyLink}>
          <label htmlFor={`${id}-link-address`}>Link address</label>
          <input
            autoComplete="url"
            id={`${id}-link-address`}
            onChange={(event) => setLinkHref(event.target.value)}
            placeholder="https://example.com"
            type="text"
            value={linkHref}
          />
          <button className="rich-text-tool" type="submit">Apply link</button>
          <button
            className="rich-text-tool"
            onClick={() => {
              setIsLinkFormOpen(false);
              setLinkError("");
            }}
            type="button"
          >
            Cancel
          </button>
          {linkError && <p className="rich-text-link-error" role="alert">{linkError}</p>}
        </form>
      )}
      <EditorContent
        className="rich-text-content"
        editor={editor}
        style={{ minHeight }}
      />
    </div>
  );

  if (!collapsibleToolbar) return editorBox;
  return (
    <div className="rich-text-collapsible">
      <button
        aria-describedby={`${id}-label`}
        aria-expanded={isToolbarOpen}
        className="rich-text-format-toggle"
        onClick={() => {
          setIsToolbarOpen((current) => !current);
          setIsLinkFormOpen(false);
          setIsLanguageFormOpen(false);
        }}
        type="button"
      >
        Formatting <span aria-hidden="true">{isToolbarOpen ? "▴" : "▾"}</span>
      </button>
      {editorBox}
    </div>
  );
}
