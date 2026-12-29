import Link from "next/link";
import type { Metadata } from "next";
import { GuideLayout, GuideTopic } from "../components/guide";
import { isRemoteEnabled, readPlatformConfig } from "../lib/platform/config";

/** Whether this build saves work to accounts (docs/self-hosting.md). */
const synced = isRemoteEnabled(readPlatformConfig());

export const metadata: Metadata = {
  title: "How to Use A11y Studio",
  description:
    "A guide to the whole app: build templates, create documents, check them, and download tagged PDFs.",
};

const sections = [
  { id: "menus", label: "Where Things Are" },
  { id: "premade", label: "Pre-Made Templates" },
  { id: "builder", label: "Template Builder" },
  { id: "template-library", label: "Template Library" },
  { id: "create-document", label: "Create a Document" },
  { id: "check-export", label: "Check and Export" },
  { id: "document-library", label: "Document Library" },
  { id: "saving", label: "What Gets Saved" },
  { id: "review", label: "Review Before Sharing" },
  { id: "using-the-app", label: "Keyboard and Assistive Technology" },
  { id: "keyboard-shortcuts", label: "Keyboard Shortcuts" },
];

type Shortcut = { keys: string[][]; action: string };

/** Each entry in `keys` is one way to press it; each inner list is held together. */
const shortcutGroups: { id: string; title: string; where: string; shortcuts: Shortcut[] }[] = [
  {
    id: "shortcuts-everywhere",
    title: "Everywhere",
    where: "On every page.",
    shortcuts: [
      { keys: [["Tab"]], action: "Move to the next control. The first press on a page shows “Skip to main content”." },
      { keys: [["Shift", "Tab"]], action: "Move to the previous control." },
      { keys: [["Enter"]], action: "Follow the focused link, or press the focused button." },
      { keys: [["Space"]], action: "Press the focused button, or check or uncheck the focused checkbox." },
      { keys: [["Escape"]], action: "Close the open menu or dialog and go back to where you were." },
    ],
  },
  {
    id: "shortcuts-editor",
    title: "Template Builder and Document Editor",
    where: "While editing blocks.",
    shortcuts: [
      {
        keys: [["Alt", "Page Down"], ["Option", "Fn", "↓"]],
        action: "Open the next block and move into it.",
      },
      {
        keys: [["Alt", "Page Up"], ["Option", "Fn", "↑"]],
        action: "Open the previous block and move into it.",
      },
      {
        keys: [["Ctrl", "Z"], ["⌘", "Z"]],
        action: "Undo the last change to the template or document. In a text field, undoes typing in that field.",
      },
      {
        keys: [["Ctrl", "Shift", "Z"], ["Ctrl", "Y"], ["⌘", "Shift", "Z"]],
        action: "Redo the change you last undid.",
      },
    ],
  },
    {
    id: "shortcuts-tabs",
    title: "Tabs",
    where: "On a tab, such as Content or Document setup.",
    shortcuts: [
      { keys: [["←"], ["→"]], action: "Show the previous or next tab." },
      { keys: [["Home"], ["End"]], action: "Show the first or last tab." },
    ],
  },
  {
    id: "shortcuts-reorder",
    title: "Reordering Blocks, Table Rows and Table Columns",
    where: "On a reorder handle (⠿).",
    shortcuts: [
      { keys: [["Space"]], action: "Pick up the item, or put it down." },
      { keys: [["↑"], ["↓"]], action: "Move a picked-up block or row." },
      { keys: [["←"], ["→"]], action: "Move a picked-up table column." },
      { keys: [["Escape"]], action: "Put the item back where it was." },
    ],
  },
  {
    id: "shortcuts-text",
    title: "Formatting Text",
    where: "In a text area with a formatting toolbar. On a Mac, use ⌘ for Ctrl.",
    shortcuts: [
      { keys: [["Ctrl", "B"]], action: "Bold." },
      { keys: [["Ctrl", "I"]], action: "Italic." },
      { keys: [["Ctrl", "Shift", "S"]], action: "Strikethrough." },
      { keys: [["Ctrl", "Shift", "8"]], action: "Bulleted list." },
      { keys: [["Ctrl", "Shift", "7"]], action: "Numbered list." },
      {
        keys: [["Tab"], ["Shift", "Tab"]],
        action: "In a list item, nest it under the item above or move it back out. Elsewhere, Tab moves to the next control as usual.",
      },
    ],
  },
  {
    id: "shortcuts-preview",
    title: "PDF Preview",
    where: "In the live preview.",
    shortcuts: [
      { keys: [["Enter"]], action: "In the Find box, find the next match. In the page number box, go to that page." },
      {
        keys: [["↑"], ["↓"], ["Page Up"], ["Page Down"]],
        action: "Scroll the pages, once the pages area has focus.",
      },
    ],
  },
];

function Keys({ keys }: { keys: string[][] }) {
  return (
    <>
      {keys.map((combo, index) => (
        <span className="shortcut-combo" key={combo.join("+")}>
          {index > 0 && <span className="shortcut-or"> or </span>}
          {combo.map((key, keyIndex) => (
            <span key={key}>
              {keyIndex > 0 && "+"}
              <kbd>{key}</kbd>
            </span>
          ))}
        </span>
      ))}
    </>
  );
}

export default function HowToUsePage() {
  return (
    <GuideLayout
      collapsible
      lead="Build a document structure once, fill it in whenever you need a new document, check the result, and download a tagged PDF."
      sections={sections}
      summary={
        <ol className="guide-steps">
          <li>
            <strong>Choose or build a template.</strong> Start from a{" "}
            <Link href="/doc-templates">pre-made template</Link>, or make your own in the{" "}
            <Link href="/template-builder">Template Builder</Link>.
          </li>
          <li>
            <strong>Fill in a document.</strong> Enter the details, then make any edits that apply
            only to this document.
          </li>
          <li>
            <strong>Check, export, and keep.</strong> Run the checker and download a tagged PDF.
            The document is kept in your <Link href="/doc-library">Document Library</Link>.
          </li>
        </ol>
      }
      title="How to Use A11y Studio"
    >
      <section aria-labelledby="menus-title" className="guide-section" id="menus">
        <div className="guide-section-heading">
          <h2 id="menus-title">Where Things Are</h2>
          <p>
            The menus open when you tab to them or select them, and Escape closes them.
          </p>
        </div>
        <dl className="information-definitions">
          <dt>My Workspace</dt>
          <dd>
            Template Builder, Template Library, and Document Library: the tools for your own
            templates and documents.
          </dd>
          <dt>Pre-Made Templates</dt>
          <dd>Ready-made Document, Table, and Form templates you can use right away.</dd>
          <dt>Audit a PDF</dt>
          <dd>Checks the tags of a PDF you already have.</dd>
          <dt>How to Use and WCAG &amp; ADA</dt>
          <dd>This guide, plus background on accessibility standards and the law.</dd>
          <dt>Theme button</dt>
          <dd>
            At the end of the top bar. The app follows your device’s light or dark setting until
            you select this button. After that, your choice is kept in this browser.
          </dd>
        </dl>
      </section>

      {/* 1. Pre-made templates */}
      <section
        className="guide-section"
        id="premade"
        aria-labelledby="premade-title"
      >
        <div className="guide-section-heading">
          <h2 id="premade-title">Pre-Made Templates</h2>
          <p>
            Open the Pre-Made Templates menu to browse templates that come with
            the app. They are always available.
          </p>
        </div>
        <div className="guide-topics">
          <GuideTopic collapsible title="Document Templates">
            <p>
              Ready-made documents with headings and sections already in place,
              such as a project proposal, a workplace policy, or a newsletter.
            </p>
          </GuideTopic>
          <GuideTopic collapsible title="Table Templates">
            <p>
              Tables with a caption and headings already set, such as an invoice,
              an attendance sheet, or a weekly schedule.
            </p>
          </GuideTopic>
          <GuideTopic collapsible title="Form Templates">
            <p>
              Forms with labelled fields, such as a job application, an expense
              claim, or an event registration. They export as fillable, tagged
              PDFs.
            </p>
          </GuideTopic>
          <GuideTopic collapsible title="Two Ways to Use One">
            <ul className="information-list">
              <li>
                <strong>Use template</strong> opens the document workspace with a
                new document, so you can fill it in straight away.
              </li>
              <li>
                <strong>Save a copy</strong> adds your own copy to the Template
                Library, where you can change it in the Template Builder. Saving
                twice makes two copies.
              </li>
              <li>
                Pre-made originals can’t be edited or removed. To customize one,
                save a copy and edit the copy.
              </li>
            </ul>
          </GuideTopic>
        </div>
        <div className="information-links">
              <Link className="text-link" href="/doc-templates">
                Browse document templates <span aria-hidden="true">→</span>
              </Link>
              <Link className="text-link" href="/table-templates">
                Browse table templates <span aria-hidden="true">→</span>
              </Link>
              <Link className="text-link" href="/form-templates">
                Browse form templates <span aria-hidden="true">→</span>
              </Link>
        </div>
      </section>

      {/* 2. Template Builder */}
      <section
        className="guide-section"
        id="builder"
        aria-labelledby="builder-title"
      >
        <div className="guide-section-heading">
          <h2 id="builder-title">Template Builder</h2>
          <p>
            Open the My Workspace menu and choose Template Builder. Use it
            to create a structure of your own, or to edit a copy of a pre-made
            template. The Content tab holds the title and the blocks, and the Document
            Setup tab holds everything about the page itself. A live preview
            beside them uses the same layout as the PDF.
          </p>
        </div>
        <div className="guide-topics">
          <GuideTopic collapsible title="Title and Document Setup">
            <ul className="information-list">
              <li>
                <strong>Title.</strong> At the top of the Content tab. It becomes
                the H1 heading. Its alignment is in Document Setup, with the rest
                of the settings below.
              </li>
              <li>
                <strong>Language.</strong> Pick a language from the list or enter
                a code such as <code>en</code>, <code>es</code>, or{" "}
                <code>ht</code>, so assistive technology reads the text
                correctly.
              </li>
              <li>
                <strong>Style and color.</strong> Choose how headings, tables, and
                callouts are drawn, and a color. Every pair meets WCAG AA
                contrast.
              </li>
              <li>
                <strong>Page.</strong> Choose portrait or landscape. Page margins
                and text sizes are under “Change margins and text sizes”.
              </li>
              <li>
                <strong>Logo (optional).</strong> Upload a PNG, JPEG, WebP, or
                GIF up to 1 MB and write its alternative text. Place it in the
                header or footer, on the first page only or on every page.
              </li>
              <li>
                <strong>Header, footer, and page numbers (optional).</strong>{" "}
                Header and footer text repeats on every page. Page numbers have
                their own alignment, separate from the footer.
              </li>
            </ul>
          </GuideTopic>

          <GuideTopic collapsible title="Content Blocks">
            <p>
              Choose a block under “Add a block at the end”, or open any block and
              select “Add block below” to add one there.
            </p>
            <dl className="information-definitions">
              <dt>Heading and Paragraph</dt>
              <dd>
                Section titles and body text. Keep heading levels in order,
                without skipping.
              </dd>
              <dt>List and Columns</dt>
              <dd>
                Bulleted, numbered, or lettered lists with levels, and text laid
                out side by side.
              </dd>
              <dt>Image</dt>
              <dd>
                Upload a picture, write its alternative text, and add an optional
                caption. Set its size and alignment.
              </dd>
              <dt>Table</dt>
              <dd>
                Choose Edit table to set a caption, column headings, and rows.
                You can import a CSV or Excel (.xlsx) file; it is read in your
                browser. Any cell can become a fillable text field or checkbox.
              </dd>
              <dt>Callout</dt>
              <dd>A highlighted box with a title and text.</dd>
              <dt>Form field</dt>
              <dd>
                A text, multi-line text, checkbox, dropdown, or signature field,
                with a label, optional helper text, and a required setting.
              </dd>
              <dt>Page break and Divider</dt>
              <dd>
                A page break starts the next block on a new page. A divider draws
                a line between sections.
              </dd>
              <dt>Table of contents</dt>
              <dd>
                Built from your headings. Choose how deep it goes, from H2 only
                down to H2 through H6.
              </dd>
            </dl>
          </GuideTopic>
          <GuideTopic collapsible title="Arrange, Format, and Reuse">
            <ul className="information-list">
              <li>
                <strong>Editing a block.</strong> Each block is one row. Select a
                row to open it, or select the block in the live preview. One
                block is open at a time, and the preview highlights it.
              </li>
              <li>
                <strong>Reading order.</strong> Blocks are read from top to
                bottom. Drag a block by its handle to move it. With a keyboard,
                focus the handle, press Space, use the arrow keys, then press
                Space to drop or Escape to cancel. An open block also has Move up, Move down, and Remove buttons. To jump to a block, open “Go to a
                block” above the list, or press Alt+Page Down and Alt+Page Up.
              </li>
              <li>
                <strong>Formatting.</strong> The text toolbar adds bold, italic,
                strikethrough, links, bulleted or numbered lists, alignment, and the language of
                selected words. Open “Spacing and language” in a block to set
                its text size, spacing, and indent.
              </li>
              <li>
                <strong>Language of parts.</strong> If a block is in a different language from the rest of the
                document, mark it under “Spacing and language” so the right
                language is announced. For a table, this is in the table editor. For a phrase inside a block, select the
                words, choose Language in the text toolbar, pick the language
                and select Apply language. Marked words get a dotted underline
                and their language code. Names and words in common use in your
                language don’t need marking.
              </li>
              <li>
                <strong>Placeholders.</strong> Type a name in double braces, such
                as <code>{"{{event_name}}"}</code>,{" "}
                <code>{"{{contact_person}}"}</code>, or{" "}
                <code>{"{{meeting_date}}"}</code>, anywhere in the content. Each
                placeholder becomes a field when someone uses the template, and
                its value replaces the placeholder everywhere it appears.
              </li>
              <li>
                <strong>Preview.</strong> Select “Full preview” above the live
                preview for a larger view of your pages and page breaks.
              </li>
              <li>
                <strong>Saving.</strong> “Save template”, at the top of the page, adds or updates the
                template in your Template Library. “Template Library”, beside it, opens
                your saved templates. The More menu has “Download
                backup file (JSON)” and “New template”, which starts over from a
                blank starter. Select Undo to go back to the last one. The builder also keeps its current
                draft in this browser as you work.
              </li>
              <li>
                <strong>Saving unfinished work.</strong> “Save draft”, beside
                Undo and Redo, puts the template in your Template Library as it
                is, even when something still needs fixing. If the template is
                already there, the draft replaces it. The library shows how many
                things are left to fix. “Save template” checks for those first.
              </li>
            </ul>
          </GuideTopic>
        </div>
        <div className="information-links">
              <Link className="text-link" href="/template-builder">
                Open Template Builder <span aria-hidden="true">→</span>
              </Link>
              <Link className="text-link" href="/preview">
                Open the full preview <span aria-hidden="true">→</span>
              </Link>
        </div>
      </section>

      {/* 3. Template Library */}
      <section
        className="guide-section"
        id="template-library"
        aria-labelledby="template-library-title"
      >
        <div className="guide-section-heading">
          <h2 id="template-library-title">Template Library</h2>
          <p>
            Open the My Workspace menu and choose Template Library to see
            every template you have saved or copied.
          </p>
        </div>
        <div className="guide-topics">
          <GuideTopic collapsible title="Add and Find Templates">
            <ul className="information-list">
              <li>
                <strong>Build a new template</strong> opens the builder with a
                fresh starter. <strong>Resume current template</strong> returns
                you to the draft you were working on.
              </li>
              <li>
                <strong>Import JSON template file</strong> adds a template from a
                backup, which is how you restore one or move it to another
                browser or device.
              </li>
              <li>
                Search by title or language code, filter by language, and sort by
                recently saved or by title.
              </li>
            </ul>
          </GuideTopic>

          <GuideTopic collapsible title="Work with a Saved Template">
            <ul className="information-list">
              <li>
                <strong>Use template</strong> opens a menu. Choose “Use on a new
                document” for a fresh copy, or “Resume previous document” to
                continue your latest draft. Resuming is unavailable until a
                draft exists. “Generate many from a spreadsheet” makes one
                document for each row of a spreadsheet.
              </li>
              <li>
                <strong>Edit template</strong> opens it in the builder. Save it
                again to update the library.
              </li>
              <li>
                <strong>Remove</strong> deletes the template and its drafts from
                this browser. Keep its JSON file if you want to use it again.
              </li>
            </ul>
          </GuideTopic>
        </div>
        <div className="information-links">
              <Link className="text-link" href="/template-library">
                Open Template Library <span aria-hidden="true">→</span>
              </Link>
        </div>
      </section>

      {/* 4. Create a document */}
      <section
        className="guide-section"
        id="create-document"
        aria-labelledby="create-document-title"
      >
        <div className="guide-section-heading">
          <h2 id="create-document-title">Create a Document</h2>
          <p>
            Write a document on its own when you need it once. Use a template
            when you will make the same kind of document again.
          </p>
        </div>
        <div className="guide-topics">
          <GuideTopic collapsible title="Create a Document without a Template">
            <ol className="information-list">
              <li>
                Open the My Workspace menu and choose Create a Document.
              </li>
              <li>
                Give it a title and add blocks in the Content tab. Set the
                language, header, footer, logo, and page style in the Document
                Setup tab. Both work like the Template Builder.
              </li>
              <li>
                Type your text as it should appear. There are no fields to fill
                in, so double braces are printed as you typed them.
              </li>
              <li>
                Your work saves in this browser as you type. From the first
                change, the document is listed under Unfinished Documents in
                your Document Library.
              </li>
              <li>Select “Check &amp; export” when you are ready.</li>
            </ol>
            <p>
              If you need it again later, open the More menu. “Save as template”
              puts a copy in your Template Library and leaves the document as it
              is. “Create in bulk from a spreadsheet” also saves a copy, then
              opens it to make one document for each row. In the copy, text in
              double braces, such as <code>{"{{client_name}}"}</code>, becomes a
              field.
            </p>
          </GuideTopic>

          <GuideTopic collapsible title="Create a Document from a Template">
            <ol className="information-list">
              <li>
                Select “Use template” on a pre-made template, or open the “Use
                template” menu on a saved one and choose a new or previous
                document.
              </li>
              <li>
                In the Fill In tab, complete one field for each placeholder. A
                counter shows how many are done. Select Formatting beside a
                field for bold, lists, links, and language.
              </li>
              <li>
                If you need to, open the Edit Content tab to change this
                document’s blocks. It works like the Template Builder: edit,
                add, move, or remove any block.
              </li>
              <li>
                Watch the live preview, which uses the PDF export layout. Select
                a place on the page to go to its field or block.
              </li>
              <li>Select “Check &amp; export” when you are ready.</li>
            </ol>
          </GuideTopic>

          <GuideTopic collapsible title="Edits to a Template’s Document">
            <ul className="information-list">
              <li>
                Changes made here apply only to this document. They never update
                the saved template.
              </li>
              <li>
                Any block can be moved or removed, including blocks that came
                from the template. Select Undo at the top of the page to take
                back a change.
              </li>
              <li>
                Your values and edits save automatically as a draft in this
                browser. Each new document gets its own draft, separate from
                others made with the same template.
              </li>
              <li>
                Select <strong>Save draft</strong> to list the document under
                Unfinished Documents in your Document Library, so you can come
                back to it. You can save a draft at any point, but the PDF can’t
                be downloaded until every check passes.
              </li>
              <li>
                If the template changes after you started, the template content
                is refreshed. Your values, added blocks, and any blocks you
                moved or removed are kept that way, but edits to the text of
                the template’s blocks are replaced.
              </li>
              <li>
                If a warning says your browser couldn’t save the draft, download
                your PDF before leaving the page.
              </li>
            </ul>
          </GuideTopic>

          <GuideTopic collapsible title="Many Documents from a Spreadsheet">
            <ol className="information-list">
              <li>
                In the Template Library, open “Use template” and choose
                “Generate many from a spreadsheet”.
              </li>
              <li>
                Upload a .csv or .xlsx file with column headings in the first
                row and one document per row. Name each column after a field,
                such as <code>{"client_name"}</code>, or match columns by hand.
              </li>
              <li>
                Rows with a missing value, or that fail the automated checks,
                are listed and skipped.
              </li>
              <li>
                Download a sample PDF, review it, and tick the manual review
                checklist once for the whole batch.
              </li>
              <li>
                Generate. The PDFs download together in one .zip file, and can
                also be added to your Document Library.
              </li>
            </ol>
          </GuideTopic>
        </div>
      </section>

      {/* 5. Check and export */}
      <section
        className="guide-section"
        id="check-export"
        aria-labelledby="check-export-title"
      >
        <div className="guide-section-heading">
          <h2 id="check-export-title">Check and Export</h2>
          <p>
            The checker works on the finished document, with your values filled
            in. It does not check the template on its own.
          </p>
        </div>
        <div className="guide-topics">
          <GuideTopic collapsible title="Automated Checks">
            <p>
              Each check shows Passed, Needs attention, or Review. Together they
              cover a limited set of common issues:
            </p>
            <ul className="information-list">
              <li>
                <strong>Basics:</strong> document title, document language,
                language of parts, and whether there is content.
              </li>
              <li>
                <strong>Structure:</strong> heading order, heading text, table
                structure, and callouts.
              </li>
              <li>
                <strong>Images:</strong> alternative text, usable image files,
                logo alternative text, and alternative text that looks like a
                file name or a placeholder such as “image”.
              </li>
              <li>
                <strong>Links:</strong> links with no text, and link text that
                is vague, such as “click here”, or a bare web address.
              </li>
              <li>
                <strong>Forms:</strong> field labels, unique labels, dropdown
                options, and fillable table cells.
              </li>
            </ul>
          </GuideTopic>

          <GuideTopic collapsible title="Manual Review Checklist">
            <p>
              Some things need a human eye. Tick each item once you have reviewed
              it:
            </p>
            <ul className="information-list">
              <li>Check color contrast in the final document.</li>
              <li>Confirm alternative text is meaningful in context.</li>
              <li>Review the document’s reading order.</li>
              <li>
                If the document has form fields, open the PDF and test tab order,
                labels, and required fields.
              </li>
            </ul>
            <p>
              The checklist resets if the document changes or you leave the
              page, so complete it last.
            </p>
          </GuideTopic>
          <GuideTopic collapsible title="Download Your Tagged PDF">
            <p>
              “Download tagged PDF” turns on once every field is filled in, no
              check says Needs attention, and the manual checklist is complete.
              If something is holding it back, select “Edit this document,” fix
              it, and return. After the download, the document is also added to
              your Document Library.
            </p>
            <p>
              Open the downloaded PDF with accessibility tools before you share
              it. A tagged PDF is a good start, not a guarantee.
            </p>
            <p>
              To keep a record of the review, enter the reviewer’s name under
              “Download a review report” and download the report as a PDF or
              JSON file. The PDF is a short overview: each check and its
              result, the manual checks you did, who reviewed and when. The
              JSON file adds what each check can’t confirm and more details
              about the document and template. Download it before you leave the
              page: the checklist doesn’t carry over.
            </p>
          </GuideTopic>
        </div>
      </section>

      {/* 6. Document Library */}
      <section
        className="guide-section"
        id="document-library"
        aria-labelledby="document-library-title"
      >
        <div className="guide-section-heading">
          <h2 id="document-library-title">Document Library</h2>
          <p>
            Open the My Workspace menu and choose Document Library. A
            document appears here after you download its PDF. Until then, one
            you saved with “Save draft” is listed under Unfinished Documents:
            select <strong>Continue editing</strong> to go back to it.
          </p>
        </div>
        <div className="guide-topics">
          <div className="guide-topic">
            <ul className="information-list">
              <li>
                <strong>Search and filter.</strong> Search by title, template
                name, or the details you typed into fields. Filter by template,
                language, or date saved, and sort newest, oldest, or by title.
              </li>
              <li>
                <strong>Edit again</strong> reopens the document in the
                workspace so you can change it and export a new PDF. It appears
                when the document’s template is still in your Template Library or
                is a pre-made one.
              </li>
              <li>
                <strong>Download JSON</strong> saves a backup of the document.{" "}
                <strong>Import JSON document file</strong> adds one back, on this
                browser or another. Importing the same file twice updates the
                entry instead of duplicating it.
              </li>
              <li>
                <strong>Remove</strong> deletes a document and its draft from
                this browser.
              </li>
              <li>
                The library keeps the document’s content, not the PDF file.
                Download the PDF again from Check &amp; export whenever you need
                it.
              </li>
            </ul>
          </div>
        </div>
        <div className="information-links">
              <Link className="text-link" href="/doc-library">
                Open Document Library <span aria-hidden="true">→</span>
              </Link>
        </div>
      </section>

      {/* 7. What gets saved */}
      <section
        className="guide-section"
        id="saving"
        aria-labelledby="saving-title"
      >
        <div className="guide-section-heading">
          <h2 id="saving-title">What Gets Saved</h2>
          <p>
            {synced
              ? "Your work is saved in this browser. Sign in to also save it to your account and open it on your other devices."
              : "A11y Studio has no accounts. Your work stays in this browser unless you download it."}
          </p>
        </div>
        <div className="guide-topics">
          <GuideTopic collapsible title="Saved Automatically">
            <ul className="information-list">
              <li>Your saved templates and the builder’s current draft.</li>
              <li>Document drafts, one for each document you start.</li>
              <li>Finished documents in the Document Library.</li>
              <li>Your light or dark theme choice, if you make one.</li>
            </ul>
            <p>
              {synced
                ? "While you are signed out, clearing site data, using a private window, or switching browser or device means this work won’t be there. Signed in, it comes back when you sign in again."
                : "Clearing site data, using a private window, or switching browser or device means this work won’t be there. Download backups for anything you want to keep."}
            </p>
            <p>
              <Link href="/settings">Settings</Link> shows where your work is
              saved, downloads a backup of everything, and removes your work
              {synced ? " from this browser or your account." : " from this browser."}
            </p>
          </GuideTopic>

          <GuideTopic collapsible title="Files You Can Keep">
            <dl className="information-definitions">
              <dt>Template JSON file</dt>
              <dd>
                From the builder. Import it in the Template Library to restore a
                template or move it to another device.
              </dd>
              <dt>Document JSON file</dt>
              <dd>
                From the Document Library. Import it there to bring a document
                back.
              </dd>
              <dt>Tagged PDF</dt>
              <dd>
                From Check &amp; export. Drafts aren’t included in a template
                backup, so download the PDF to keep a finished copy.
              </dd>
            </dl>
            <p>
              Previews and the tagged PDF are built in your browser, so your
              content isn’t sent anywhere. Read the{" "}
              <Link href="/privacy-policy">Privacy Policy</Link> for details.
            </p>
          </GuideTopic>

          {synced && (
            <GuideTopic collapsible title="Share with Your Team">
              <p>
                If this site uses organizations, signed-in members see a{" "}
                <strong>Share</strong> button on each template in the Template
                Library and each document in the Document Library. Share with
                people by name or email, or with a team, division or
                department you belong to.
              </p>
              <p>
                What others share with you is under{" "}
                <Link href="/shared">Shared with Me</Link>, grouped by how widely it was shared:
                Org, Department, Division and Team Templates and Documents,
                then items shared directly with you. Copy an item to make
                it your own. Admins manage people, invitations and storage
                limits on the <Link href="/admin">Admin</Link> page.
              </p>
              <p>
                There are Org, Department, Division and Team Admins. Each
                manages their own unit and the ones inside it, and can make
                others admins there but not above. Invitation links add
                Members and Publishers only; an admin can change someone’s role
                after they join.
                A Publisher can share their own work with their unit and any
                unit inside it. A Member shares only with units they belong to.
              </p>
            </GuideTopic>
          )}
        </div>
      </section>

      {/* 8. Review before sharing */}
      <section
        className="guide-section"
        id="review"
        aria-labelledby="review-title"
      >
        <div className="guide-section-heading">
          <h2 id="review-title">Review Before Sharing</h2>
          <p>
            Automated checks help, but they can’t decide whether a document is
            accessible.
          </p>
        </div>
        <div className="guide-topics">
          <GuideTopic collapsible title="Read It as a Person Would">
            <p>
              The checker covers a limited set of common structure issues. Also
              confirm that headings make sense, links are descriptive, tables
              have clear headings, and meaningful images have useful alternative
              text.
            </p>
          </GuideTopic>
          <GuideTopic collapsible title="Test the Exported File">
            <p>
              Check visual contrast, reading order, and the exported PDF with
              accessibility tools or assistive technology. A passing check or
              checklist does not certify accessibility or compliance.
            </p>
            <p>
              To check a PDF made anywhere, including one exported here, use
              “Audit a PDF.” It reports problems with the file’s tags, image
              descriptions, language and title, and shows a text preview of
              what a screen reader would read, with definite problems marked.
              The preview follows the tags; screen readers differ, so still test
              with the ones your audience uses.
            </p>
            <p>
              To keep a record of the audit, check off the items you reviewed by
              hand, enter the reviewer’s name under “Download an optional review
              report,” and download a PDF or JSON file. Download it before you
              leave the page or choose another file.
            </p>
          </GuideTopic>
        </div>
        <div className="information-links">
              <Link className="text-link" href="/audit-pdf">
                Audit a PDF <span aria-hidden="true">→</span>
              </Link>
              <Link className="text-link" href="/accessibility">
                Learn about WCAG and the ADA <span aria-hidden="true">→</span>
              </Link>
        </div>
      </section>

      {/* 9. Using the app with a keyboard or assistive technology */}
      <section
        className="guide-section"
        id="using-the-app"
        aria-labelledby="using-the-app-title"
      >
        <div className="guide-section-heading">
          <h2 id="using-the-app-title">Keyboard and Assistive Technology</h2>
          <p>
            The app’s own pages are built to meet WCAG 2.2 Level AA, so people
            who use a keyboard, a screen reader, magnification, or voice
            control can make documents too.
          </p>
        </div>
        <div className="guide-topics">
          <GuideTopic collapsible title="Moving Around and Editing">
            <ul className="information-list">
              <li>
                <strong>Skip link.</strong> Press Tab on any page to reach
                “Skip to main content”.
              </li>
              <li>
                <strong>Everything works from the keyboard.</strong> Every
                button, menu, dialog, and text field can be reached with Tab and
                used with Enter or Space. Escape closes menus and dialogs, and
                focus goes back to where you were.
              </li>
              <li>
                <strong>Jump between blocks.</strong> Open “Go to a block”
                above the blocks for a list of every block, with headings
                indented by level, and select one to open it and move into it.
                Or press Alt+Page Down and Alt+Page Up.
              </li>
              <li>
                <strong>No dragging needed.</strong> Blocks, table rows, and
                table columns each have Move buttons, so nothing needs to be
                dragged.
              </li>
              <li>
                <strong>Undo and redo.</strong> In the Template Builder
                and when editing a document, press
                Ctrl+Z to undo and Ctrl+Shift+Z to redo (Command on a Mac), or
                use the buttons at the top of the page. When you remove a
                saved template or document, an Undo button appears and takes
                focus.
              </li>
              <li>
                <strong>No time limits.</strong> Drafts are saved in this
                browser as you work, and nothing signs you out.
              </li>
            </ul>
          </GuideTopic>
          <GuideTopic collapsible title="Hearing and Seeing Your Work">
            <ul className="information-list">
              <li>
                <strong>Problems you can jump to.</strong> When something blocks
                saving or downloading, it is announced, and each problem is a
                link that moves focus to the field to fix.
              </li>
              <li>
                <strong>Two previews.</strong> The live preview shows the PDF’s
                pages, with text you can search. The screen reader preview in
                “Audit a PDF” lists the tagged content as text, in reading
                order, with what each part is announced as.
              </li>
              <li>
                <strong>Your display settings.</strong> Pages reflow at 400%
                zoom and on narrow screens, respect your text spacing, and
                follow your device’s light or dark, reduced-motion and
                high-contrast settings. The button in the top bar overrides
                light or dark. None of this changes your PDF.
              </li>
              <li>
                <strong>Images in the preview.</strong> The live preview reads
                the PDF’s tags, so a screen reader announces each image there
                with the alternative text you wrote.
              </li>
            </ul>
          </GuideTopic>
        </div>
        <div className="information-links">
              <Link className="text-link" href="/accessibility#app-conformance">
                How the app meets WCAG 2.2 and ATAG 2.0{" "}
                <span aria-hidden="true">→</span>
              </Link>
        </div>
      </section>

      {/* 10. Keyboard shortcuts */}
      <section
        className="guide-section"
        id="keyboard-shortcuts"
        aria-labelledby="keyboard-shortcuts-title"
      >
        <div className="guide-section-heading">
          <h2 id="keyboard-shortcuts-title">Keyboard Shortcuts</h2>
          <p>
            Every shortcut uses a modifier key or works only where it is
            listed, so none of them fire while you type. Screen reader users
            may need to switch to focus or forms mode first.
          </p>
        </div>
        <div className="guide-topics">
          {shortcutGroups.map((group) => (
            <GuideTopic collapsible key={group.id} title={group.title}>
              <p>{group.where}</p>
              <table className="shortcut-table">
                <caption className="sr-only">{group.title} keyboard shortcuts</caption>
                <thead>
                  <tr>
                    <th scope="col">Keys</th>
                    <th scope="col">What it does</th>
                  </tr>
                </thead>
                <tbody>
                  {group.shortcuts.map((shortcut) => (
                    <tr key={shortcut.action}>
                      <td>
                        <Keys keys={shortcut.keys} />
                      </td>
                      <td>{shortcut.action}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </GuideTopic>
          ))}
        </div>
      </section>

      <aside className="export-notice information-notice">
        {synced
          ? "Templates, drafts, and documents are stored in this browser, and in your account while you are signed in. Download JSON backups whenever you want a safe copy. Review every generated PDF with accessibility tools before sharing it."
          : "Templates, drafts, and documents are stored only in this browser. Download JSON backups whenever you want to move work to another device or keep a safe copy. Review every generated PDF with accessibility tools before sharing it."}
      </aside>
    </GuideLayout>
  );
}