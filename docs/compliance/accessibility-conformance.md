# Accessibility conformance: WCAG 2.2 AA and ATAG 2.0 AA

This document records how A11y Studio meets the
[Web Content Accessibility Guidelines (WCAG) 2.2](https://www.w3.org/TR/WCAG22/)
at Level AA and the
[Authoring Tool Accessibility Guidelines (ATAG) 2.0](https://www.w3.org/TR/ATAG20/)
at Level AA, and the evidence for each. Like `soc2.md`, it is kept true by
every change: when a feature changes how a criterion is met, update the row in
the same change.

This is a self-assessment, not a third-party audit or certification.

## Scope

- **Product:** A11y Studio, a browser-based authoring tool that builds document
  templates and produces tagged PDFs. All routes under `app/`.
- **Why ATAG applies:** the app is used to author content (PDF documents), so
  it is an authoring tool. ATAG Part A covers the app's own interface; Part B
  covers the support it gives authors for making accessible PDFs.
- **Content technology produced:** PDF (tagged, with PDF/UA-1 identification).
  WCAG applies to PDFs through the W3C PDF techniques.
- **Targets:** WCAG 2.2 Level AA for the app's interface (ATAG A.1.1.1).
  ATAG 2.0 Level AA conformance, Part A and Part B.
- **Tested with:** axe-core 4.x, tags `wcag2a`, `wcag2aa`, `wcag21a`,
  `wcag21aa` and `wcag22aa`. Every end-to-end test runs in three browser
  engines through Playwright: Chromium (the engine of Chrome and Edge), Firefox
  and WebKit (the engine of Safari). These are Playwright's own builds. The
  released Chrome, Edge, Firefox and Safari apps are covered by the manual
  checklist, Safari on macOS and iOS in particular.

## Evidence

| Evidence | What it shows |
| --- | --- |
| `tests/e2e/accessibility.spec.ts` | axe WCAG 2.2 AA scan of every route, in light and dark, including the builder, preview, document workspace, checker and bulk pages. Reflow at 320 px (1.4.10). Follows the OS light or dark setting, before the app's scripts load and also when it changes while a page is open, until a theme is chosen; the choice is saved (ATAG A.3.6.2, A.3.6.3). The guide pages mark the section on screen with `aria-current`, and every collapsed topic is scanned open. A removed template can be undone and focus moves to Undo (A.4.1.1). The live preview exposes image alternative text (A.2.1.1). The block outline and Alt+Page Down/Up move focus between blocks in both editors (A.3.4.1). |
| `tests/e2e-sync/sync.spec.ts` | axe WCAG 2.2 AA scan of the account controls that exist only in synced builds: the header sign-in and sync status, and the Settings page signed out and signed in. The two-step "Wipe data" moves focus to the button that confirms it, and back to the first button afterwards (2.4.3). |
| `tests/e2e-sync/org.spec.ts` | axe WCAG 2.2 AA scans of the organization screens in a synced build: the admin console with its unit tree (links, the current one marked with `aria-current`), breadcrumb, ARIA tabs, members table and member details (focus moves to the unit or person shown and back to the row on return, 2.4.3), the Share dialog (a modal `dialog` that returns focus to its button), and Shared with me. Every control has a visible label or a name that includes the item it acts on (2.5.3, 4.1.2); results are announced in a status region (4.1.3). |
| `tests/e2e/undo.spec.ts` | Builder undo and redo, by button and keyboard (A.4.1.1). |
| `tests/e2e/save-draft.spec.ts` | "Save draft" keeps an unfinished template or document to come back to (A.3.2.1), its PDF stays blocked until the checks pass, and removing a draft can be undone (A.4.1.1). axe scan of the Document Library with an unfinished document. |
| `tests/e2e/create-document.spec.ts` | A document made without a template is saved from the first edit (A.3.2.1), its changes can be undone (A.4.1.1), and what stops its export is listed with a link to the field (B.3.1.3). axe scan of the empty editor. |
| `tests/e2e/editor.spec.ts` | Blocks open only when asked (A.3.2.3), focus when a block is opened, added or removed (2.4.3), problem links (B.3.1.3), tabs by keyboard, and builder reflow at 320 px (1.4.10). In the document editor: moving blocks by button and by keyboard drag, and undo and redo (A.4.1.1). |
| `tests/unit/accessibility-checks.test.ts` | The automated checks, including heading text, link text and alternative-text wording (B.3.1.1). |
| `tests/unit/phrase-language.test.ts` | A phrase's language survives the sanitizer only as a valid tag and is written as a `Span` with `Lang` (B.2.1.1, WCAG 3.1.2). The editor test in `accessibility.spec.ts` marks and unmarks a phrase. |
| `tests/unit/premade-templates-accessible.test.ts` | Every bundled template passes the automated checks once filled in (B.2.4.1, B.2.5.1). |
| `tests/unit/review-report.test.ts`, `tests/e2e/review-report.spec.ts`, `tests/unit/pdf-audit-report.test.ts`, `tests/e2e/pdf-audit.spec.ts` | The accessibility status report (B.3.1.4). |
| `tests/unit/pdf-engine-*.test.ts`, `tests/e2e/pdf-structure.spec.ts` | Tagged PDF output: structure, alternative text, artifacts, languages (B.1.1.1, B.1.2.4). |
| PAC results, below | An independent checker found no problems in 15 generated PDFs that cover the block types in different combinations and lengths (B.1.1.1, B.1.1.2, B.1.2.4). |
| Manual review, below | The criteria that automated tools can't test. |

## WCAG 2.2: criteria new in 2.2

The criteria carried over from WCAG 2.1 are covered by the axe scan plus the
manual review. These are the ones WCAG 2.2 adds, and how the app meets them.

| Criterion | Level | Result | How |
| --- | --- | --- | --- |
| 2.4.11 Focus Not Obscured (Minimum) | AA | Meets | No sticky header. Sticky panels (builder preview, manual review card) sit beside the content and become static on narrow screens. Dialogs are modal (`showModal`). |
| 2.4.12 Focus Not Obscured (Enhanced) | AAA | Not assessed | Outside the AA target. |
| 2.4.13 Focus Appearance | AAA | Not assessed | Outside the AA target. The focus ring is 3 px. |
| 2.5.7 Dragging Movements | AA | Meets | Blocks, table rows and table columns each have Move buttons beside the drag handle. |
| 2.5.8 Target Size (Minimum) | AA | Meets | axe `target-size` passes on every route. |
| 3.2.6 Consistent Help | A | Meets | The footer, on every page, links to "How to Use" in the same place. |
| 3.3.7 Redundant Entry | A | Meets | Values entered for a document are kept in its draft. Spreadsheet generation reuses one review for the whole batch. |
| 3.3.8 Accessible Authentication (Minimum) | AA | Not applicable | The app has no sign-in. |
| 3.3.9 Accessible Authentication (Enhanced) | AAA | Not applicable | No sign-in. |
| 4.1.1 Parsing | — | Removed in 2.2 | — |

## ATAG 2.0 Part A: the authoring tool's interface is accessible

| Criterion | Level | Result | How |
| --- | --- | --- | --- |
| A.1.1.1 Web-Based Accessible (WCAG) | A/AA | Meets | WCAG 2.2 AA, as above. |
| A.1.2.1 Accessibility Guidelines (non-web) | A | Not applicable | Web-based only. |
| A.1.2.2 Platform Accessibility Services | A | Not applicable | Web-based only. |
| A.2.1.1 Text Alternatives for Rendered Non-Text Content | A | Meets | Images appear only in the live preview. PDF.js builds its structure layer from the PDF's tags, so each figure is exposed as `role="img"` with its alternative text. The editor shows each image's alternative text as an editable field. |
| A.2.1.2 Alternatives for Rendered Time-Based Media | A | Not applicable | No audio or video. |
| A.2.2.1 Editing-View Status Indicators | A | Meets | Check results are given in words ("Passed", "Needs attention", "Review"), not only by color. Problems are announced (`role="alert"`). The open block, which the preview highlights, has `aria-current`. |
| A.2.2.2 Access to Rendered Text Properties | AA | Meets | Formatting buttons report their state (`aria-pressed`). Size, spacing, alignment and language are form controls showing their values, and a block's "Spacing and language" button says when something in it was changed. |
| A.3.1.1 Keyboard Access (Minimum) | A | Meets | Every control works from the keyboard, including drag and drop (Space, arrow keys, Space). |
| A.3.1.2 No Keyboard Traps | A | Meets | Escape closes every dialog and menu and returns focus. The rich-text fields don't capture Tab outside lists. |
| A.3.1.3 Efficient Keyboard Access | AA | Meets | Skip link. Problem lists link to the field to fix. Undo, redo and block navigation shortcuts, all listed on How to Use › Keyboard Shortcuts. Headings and landmarks on every page. |
| A.3.2.1 Auto-Save (Minimum) | A | Meets | Builder and document drafts are saved in the browser (IndexedDB) as the author works (and, in synced builds, to the author's account in the background). "Save draft" also keeps an unfinished template or document in its library, without checking it. |
| A.3.2.2 Timing Adjustable | A | Not applicable | No time limits. |
| A.3.2.3 Static Input Components | A | Meets | Controls don't move unless the author moves them. Blocks open and close only when the author selects one, never on scroll, and the selected row keeps its place on screen. |
| A.3.3.1 Static View Option | A | Meets | Nothing in the editing views flashes or animates. Motion is reduced under `prefers-reduced-motion`. |
| A.3.4.1 Navigate By Structure | AA | Meets | "Go to a block", above the blocks in the builder and the document editor, lists every block in order, with headings indented by level. Selecting one opens that block and moves focus to its main field. Alt+Page Down and Alt+Page Up do the same for the next or previous block from anywhere in the editor, and say which block. Blocks are also a labelled list for assistive technology, and rich-text fields expose their headings and lists. |
| A.3.5.1 Text Search | AA | Meets | The live preview has a Find box. It searches all of the document's text. In the editing view, the browser's find also covers the open block and the start of each closed block's text (up to 160 characters, shown on two lines). |
| A.3.6.1 Independence of Display | AA | Meets | The light and dark themes change only the app, never the PDF. |
| A.3.6.2 Save Settings | AA | Meets | The theme choice is saved. PDF style and color are saved with each template. |
| A.3.6.3 Apply Platform Settings | AA | Meets | Follows the OS light or dark setting until the author picks a theme with the button in the header. Honors reduced motion, browser zoom and text size. High contrast (forced colors) is applied by the browser and is on the manual checklist. |
| A.3.7.1 Preview (Minimum) | AA | Meets | The preview renders with PDF.js, the PDF viewer built into Firefox. Downloads open in any PDF reader. "Audit a PDF" adds a text preview of what a screen reader reads. |
| A.4.1.1 Content Changes Reversible (Minimum) | A | Meets | Undo and redo in the builder, including "New template", and in the document editor, including moved or removed blocks and filled-in values. Removing a saved template (with its drafts), a saved document (with its draft) or a saved draft shows an Undo button that takes focus. |
| A.4.1.2 Settings Change Confirmation | A | Meets | No setting makes a hidden or wide-reaching change. Theme and PDF style changes are visible straight away and can be changed back. |
| A.4.2.1 Describe Accessibility Features | AA | Meets | How to Use › "Keyboard and Assistive Technology", and the Accessibility page. |
| A.4.2.2 Document All Features | AA | Meets | The How to use page covers every page and feature. |

## ATAG 2.0 Part B: support for producing accessible content

| Criterion | Level | Result | How |
| --- | --- | --- | --- |
| B.1.1.1 Content Auto-Generated After Authoring Sessions | A/AA | Meets | PDFs and review reports are tagged, with title, language, `Document` root, list, table, link and figure structure, artifacts for page matter and repeated logos, and PDF/UA-1 identification. |
| B.1.1.2 Content Auto-Generated During Authoring Sessions | A/AA | Meets | Generated parts (table of contents, page numbers, headers, footers, form field names) are tagged or artifacted the same way. |
| B.1.2.1 Restructuring and Recoding Transformations | A/AA | Meets | JSON export and import, and spreadsheet generation, keep every structure and accessibility property. |
| B.1.2.2 Copy-Paste Inside Authoring Tool | AA | Meets | Rich text copied between fields keeps headings, lists, emphasis and links. |
| B.1.2.3 Optimizations Preserve Accessibility | AA | Meets | Font subsetting and image embedding keep text, alternative text and tags. |
| B.1.2.4 Text Alternatives for Non-Text Content are Preserved | AA | Meets | Alternative text goes into each figure's `Alt` entry. |
| B.2.1.1 Accessible Content Possible | AA | Meets | Authors can set everything WCAG needs for PDFs: title, language, the language of a block or of a phrase inside one, headings, lists, tables with headings and captions, alternative text, labelled fields. A marked phrase is written as a `Span` with its own `Lang` (PDF19). Built-in themes pass contrast. |
| B.2.2.1 Accessible Option Prominence | A | Meets | Accessible choices are the defaults. Headings, lists and tables are real structure, not styling. |
| B.2.2.2 Setting Accessibility Properties | A | Meets | Alternative text, captions, headings, labels and language sit beside the content they describe. |
| B.2.3.1 Alternative Content is Editable | A | Meets | Every alternative text is an editable field. |
| B.2.3.2 Conditions on Automated Suggestions | A | Meets | Alternative text is never filled in automatically, for example from a file name. The checker flags alternative text that looks like a file name or a placeholder. |
| B.2.4.1 Accessible Template Options | AA | Meets | Every bundled template passes the checks (unit test). |
| B.2.4.2 Identify Template Accessibility | AA | Meets | No bundled template is inaccessible. |
| B.2.4.3 Author-Created Templates | AA | Meets | Pre-made templates and the author's own templates are listed on separate pages. |
| B.2.5.1 Accessible Pre-Authored Content Options | AA | Meets | Pre-authored content is the bundled templates (as B.2.4.1). |
| B.3.1.1 Checking Assistance | A/AA | Meets | Automated checks for title, languages, heading order and text, images, alternative-text wording, tables, form fields, link text and content, plus a manual review list for what software can't judge (contrast in images, meaning, reading order). |
| B.3.1.2 Help Authors Decide | A | Meets | Each check explains what it tests, what it can't confirm, and the WCAG, PDF technique or PDF/UA source. |
| B.3.1.3 Help Authors Locate | A | Meets | Problems that block saving or download link to the field to fix, opening its tab, block or table dialog first. |
| B.3.1.4 Status Report | AA | Meets | Downloadable review report (tagged PDF or JSON) with each result, the manual items confirmed, the reviewer and a SHA-256 fingerprint of the document. The PDF is an overview; the JSON adds what each check can't confirm. "Audit a PDF" offers the same report for an existing PDF. |
| B.3.2.1 Repair Assistance | A | Meets | Each problem says what to do and moves focus to the field. |
| B.4.1.1 Features Active by Default | A | Meets | Checks always run, and download is blocked while issues remain. |
| B.4.1.2 Option to Reactivate Features | A | Not applicable | Checks can't be turned off. |
| B.4.1.3 Feature Deactivation Warning | AA | Not applicable | Checks can't be turned off. |
| B.4.1.4 Feature Prominence | AA | Meets | The checker is a step of the export flow, not a separate menu item. |
| B.4.2.1 Model Practice | A | Meets | The help pages pass the WCAG 2.2 scan, and their examples use descriptive links and alternative text. |
| B.4.2.2 Feature Instructions | AA | Meets | How to Use › Check and Export, and Keyboard and Assistive Technology. |

## PAC results for generated PDFs

[PAC](https://pac.pdf-accessibility.org/) (PDF Accessibility Checker) is an
independent PDF checker. It is run by hand, not as part of the automated tests.

- **Date:** 2026-12-28
- **Result:** all 15 documents (51 pages) passed, as reported by the project
  owner. The PAC version was not recorded.
- **PDFs made from:** commit `0882b8f` plus the then uncommitted change to
  `app/lib/pdf-engine/pdf/writer.ts` that sets colors before drawing paths. The
  PDF engine ran in Node, not through the browser's download button.
- **Also checked:** the app's own PDF audit found no issues in the same files.

| Document | What it covers | Pages | PAC |
| --- | --- | --- | --- |
| 01 | Title and one sentence | 1 | Passed |
| 02 | Paragraphs from one sentence to longer than a page | 3 | Passed |
| 03 | Heading levels 1 to 6 and a table of contents | 4 | Passed |
| 04 | Rich text, links that wrap, lists and quotes inside a text block | 1 | Passed |
| 05 | Bulleted, numbered and lettered lists, four levels, long items | 3 | Passed |
| 06 | Tables: small, empty and long cells, 90 rows over several pages | 9 | Passed |
| 07 | Tables with row headings and grouped headings, landscape | 4 | Passed |
| 08 | PNG and JPEG images, long captions and alternative text, logo on every page | 2 | Passed |
| 09 | Dividers and callouts, including one with no title and one longer than a page | 4 | Passed |
| 10 | Two and three columns, uneven lengths, longer than a page | 4 | Passed |
| 11 | Every form field type and a fillable table | 2 | Passed |
| 12 | 32 form fields over several pages | 5 | Passed |
| 13 | Blocks in 11 languages besides English, and a phrase in French | 1 | Passed |
| 14 | The main block types combined, logo on the first page | 5 | Passed |
| 15 | Long unbroken text, symbols, custom text sizes and margins | 3 | Passed |

Together the documents use all eight PDF styles. They don't cover WebP and GIF
images, which are converted in the browser, or every style and color
combination. PAC can't judge whether alternative text, reading order or layout
make sense to a reader: see open item 2 for layout problems seen in these files.

## Conformance result

No conformance claim is made yet. No known failures of WCAG 2.2 AA (app
interface) or of ATAG 2.0 Level A and Level AA remain, on the evidence above.
Finish open item 1 (screen reader testing) and the manual review checklist
before publishing a claim.

## Open items

1. **Screen reader testing.** Test the builder, workspace, checker and audit
   pages with NVDA and Firefox, JAWS and Chrome, and VoiceOver and Safari.
   Record the date and results here. Automated scans can't confirm how the
   pages sound.
2. **PDF layout.** Seen by eye on 2026-12-28 in the documents checked with PAC,
   which did not report them:
   - Arabic and Hebrew paragraphs (13) are laid out left to right: they align
     left, and the final period is on the wrong side.
   - A callout with no title leaves a blank gap where the title would be (09).

## Manual review checklist

Repeat for every release that changes the interface:

- [ ] Keyboard only: build a template with every block type, reorder blocks,
  rows and columns, open and close each dialog, and download a PDF.
- [ ] Every shortcut on How to Use › Keyboard Shortcuts works as described,
  in Windows and macOS. If a shortcut changes, update that list.
- [ ] 400% zoom, or a 320 px wide window: no sideways scrolling except in data
  tables and the PDF preview.
- [ ] Text spacing (WCAG 1.4.12 bookmarklet): no clipped or overlapping text.
- [ ] Focus never hidden behind sticky panels.
- [ ] Windows High Contrast / forced colors: focus rings and selected states
  visible.
- [ ] Released browsers: build a template, preview it and download a PDF in
  Chrome, Edge, Firefox, and Safari on a Mac.
- [ ] Screen reader pass, as in open item 1.
