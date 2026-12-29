import Link from "next/link";
import type { Metadata } from "next";
import { GuideLayout, GuideTopic } from "../components/guide";
import { isRemoteEnabled, readPlatformConfig } from "../lib/platform/config";

/**
 * Whether this build syncs work to a server (docs/self-hosting.md). Decided
 * when the site is built, so the policy always describes the site it is on.
 */
const synced = isRemoteEnabled(readPlatformConfig());

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "What A11y Studio stores in your browser, how PDFs are made on your device, and how to remove your data.",
};

const sections = [
  { id: "collect", label: "What We Collect" },
  { id: "browser", label: "Stored in Your Browser" },
  ...(synced ? [{ id: "account", label: "Saved to Your Account" }] : []),
  { id: "pdfs", label: "PDFs Are Made on Your Device" },
  { id: "third-parties", label: "Cookies and Third Parties" },
  { id: "choices", label: "Your Choices" },
  { id: "good-to-know", label: "Good to Know" },
];

export default function PrivacyPolicy() {
  return (
    <GuideLayout
      lead={
        synced
          ? "A11y Studio works inside your browser. On this site you can also sign in to save your work to your account. This page explains what is stored where, how PDFs are made on your device, and how to remove your data."
          : "A11y Studio works inside your browser. This page explains what stays on your device, how PDFs are made without sending your content anywhere, and how to remove your data."
      }
      meta="Last updated: December 29, 2026"
      sections={sections}
      summary={
        <dl className="guide-summary">
          <dt>{synced ? "Saved in your browser and your account" : "Your work stays in your browser"}</dt>
          <dd>
            {synced
              ? "Your templates, drafts, and finished documents are saved in your browser. When you sign in, they are also saved to your account on this site’s server."
              : "Your templates, drafts, and finished documents are saved on your device, in the browser you use."}
          </dd>
          <dt>PDFs are made on your device</dt>
          <dd>
            Previews and downloaded PDFs are built in your browser. Your document isn’t sent to our
            server or anyone else.
          </dd>
          <dt>{synced ? "No tracking" : "No accounts or tracking"}</dt>
          <dd>
            {synced
              ? "Signing in is optional and handled by this site’s sign-in provider. There are no cookies, and no analytics or advertising scripts in the app."
              : "There is no sign-up, no cookies, and no analytics or advertising scripts in the app."}
          </dd>
        </dl>
      }
      title="Privacy Policy"
    >

      {/* 1. What we collect */}
      <section
        className="guide-section"
        id="collect"
        aria-labelledby="collect-title"
      >
        <div className="guide-section-heading">
          <h2 id="collect-title">What We Collect</h2>
        </div>
        <div className="guide-topics">
          <div className="guide-topic">
            {synced ? (
              <p>
                You can use A11y Studio without signing in. If you sign in,
                this site’s sign-in provider tells the app your account id, and
                your name and email address if you agreed to share them. They
                are shown on the Settings page and used only to keep your work
                in your account. We don’t sell your data.
              </p>
            ) : (
              <p>
                A11y Studio doesn’t ask you to create an account or to give a
                name, an email address, or any other personal details. We don’t
                sell your data, and we don’t keep copies of your templates or
                documents.
              </p>
            )}
            <p>
              What you type into a template is your own content. Avoid entering
              anything you wouldn’t want saved in your browser.
            </p>
          </div>
        </div>
      </section>

      {/* 2. Stored in your browser */}
      <section
        className="guide-section"
        id="browser"
        aria-labelledby="browser-title"
      >
        <div className="guide-section-heading">
          <h2 id="browser-title">Stored in Your Browser</h2>
          <p>
            The app saves your work in your browser’s site database
            (IndexedDB), so it is there when you come back. Browsers let a
            site keep far more there than in <code>localStorage</code>, where
            earlier versions kept it; that work is moved over the first time
            you open the app.
          </p>
        </div>
        <div className="guide-topics">
          <GuideTopic title="Saved on This Device">
            <ul className="information-list">
              <li>
                Your saved templates in the Template Library, and the Template
                Builder’s current draft.
              </li>
              <li>
                Drafts of documents you are filling in, and when you last
                selected Save draft on each. For a document you create without
                a template, the draft is the whole document, with its images,
                and when it was last changed.
              </li>
              <li>
                Finished documents in your Document Library, including the
                details you entered and any logo or images you uploaded.
              </li>
              <li>
                Your light or dark theme choice, if you make one, in{" "}
                <code>localStorage</code>.
              </li>
              {synced && (
                <>
                  <li>
                    While you are signed in: your sign-in session (tokens from
                    the sign-in provider) and a note of what was last synced,
                    so only changes are sent. Signing out removes them.
                  </li>
                </>
              )}
              <li>
                The fonts and program files the PDF maker uses, kept in your
                browser’s cache so later PDFs are quicker. They come from this
                site and contain none of your content.
              </li>
            </ul>
          </GuideTopic>
          <GuideTopic title="It Doesn’t Travel with You">
            <p>
              {synced
                ? "While you are signed out, this information stays on your device unless you download a file. Sign in to copy it to your account and open it on other devices."
                : "This information stays on your device unless you download a file. It isn’t synced between browsers or devices, so use the JSON backups to move work."}
            </p>
            <p>
              Anyone who uses the same browser profile on the same device can
              see it. On a shared computer, use a private window or remove your
              items when you finish.{synced ? " Signing out also removes your work from the browser." : ""}
            </p>
          </GuideTopic>
        </div>
      </section>

      {synced && (
        <section className="guide-section" id="account" aria-labelledby="account-title">
          <div className="guide-section-heading">
            <h2 id="account-title">Saved to Your Account</h2>
            <p>Signing in is optional. Without it, the app works exactly as it does in your browser alone.</p>
          </div>
          <div className="guide-topics">
            <GuideTopic title="Saved on This Site’s Server">
              <ul className="information-list">
                <li>Your saved templates and the Template Builder’s draft.</li>
                <li>Your document drafts and finished documents, including the values you filled in.</li>
                <li>Logos and images you added, each stored once.</li>
              </ul>
              <p>
                They are sent only to this site’s own server, over an encrypted
                connection, with your sign-in token. Only you can read them,
                and the people you choose to share an item with. PDFs are
                still made in your browser.
              </p>
            </GuideTopic>
            <GuideTopic title="Not Sent to the Server">
              <ul className="information-list">
                <li>Your password: you type it only on your sign-in provider’s page.</li>
                <li>PDFs you download, PDFs you audit, and review reports.</li>
                <li>Your theme choice.</li>
              </ul>
              <p>
                The server keeps routine technical logs (the time, the kind of
                request, and whether it worked). They don’t include your content.
              </p>
            </GuideTopic>
            <GuideTopic title="If This Site Uses Organizations">
              <ul className="information-list">
                <li>
                  Admins of the units you belong to (your team, division,
                  department, or the whole organization) see your name, email
                  address, role, when you last used the site, and how much you
                  store. They don’t see your work unless you share it.
                </li>
                <li>
                  People in the organization can find you by name or email to
                  share with you.
                </li>
                <li>
                  What you share, and with whom, is visible to the people it
                  reaches until you stop sharing it. They see your latest
                  version, and can keep a copy.
                </li>
                <li>
                  An activity log records changes to units, members, roles,
                  invitations, limits and shares, and who opens an item shared
                  with a unit. Admins of the units involved can see it.
                </li>
                <li>
                  Admins of the whole organization also see when you sign in or
                  come back, requests the server refused, when you open an item
                  shared with you, when you create, change or remove a
                  template, document or draft (your private ones too), and when
                  you wipe your data. The log lists items by an id, never by
                  their title or content, and is kept after you wipe your data.
                </li>
              </ul>
              <p>
                Wiping your data on the Settings page removes your work and
                withdraws what you shared. Your membership stays until an admin
                removes it.
              </p>
            </GuideTopic>
          </div>
        </section>
      )}

      {/* 3. PDFs are made on your device */}
      <section
        className="guide-section"
        id="pdfs"
        aria-labelledby="pdfs-title"
      >
        <div className="guide-section-heading">
          <h2 id="pdfs-title">PDFs Are Made on Your Device</h2>
          <p>
            {synced
              ? "Making a PDF never sends your content anywhere, whether or not you are signed in."
              : "Your content doesn’t leave your browser, including when you make a tagged PDF."}
          </p>
        </div>
        <div className="guide-topics">
          <GuideTopic title="When PDFs Are Made">
            <ul className="information-list">
              <li>
                <strong>Live previews.</strong> While you edit in the Template
                Builder, the document workspace, or the full preview, a preview
                PDF is drawn a moment after you stop typing.
              </li>
              <li>
                <strong>PDF download.</strong> “Download tagged PDF” builds the
                finished document.
              </li>
              <li>
                <strong>Review report.</strong> “Download report” builds a
                record of your review, as a PDF or a JSON file. It includes the
                reviewer name and notes you type on the checker or “Audit a
                PDF” page. An audit’s report also includes the PDF’s file name,
                title, and (in the JSON file) short excerpts of its text where
                there are problems.
                None of this is saved in your browser or sent anywhere, and the
                name and notes are gone when you leave the page.
              </li>
            </ul>
          </GuideTopic>
          <GuideTopic title="What Happens to Your Document">
            <ul className="information-list">
              <li>
                The PDF is built by a program that runs in your browser, in the
                background of the page. Your document’s content, the values you
                filled in, and any logo or images you added aren’t uploaded.
              </li>
              <li>
                The first time you make a PDF, your browser downloads the fonts
                and program files the PDF maker needs from this site. These
                requests don’t include any of your content.
              </li>
              <li>
                The finished PDF is handed straight to the preview or saved by
                your browser as a download.
              </li>
            </ul>
          </GuideTopic>
          <GuideTopic title="Everything Else Stays in Your Browser Too">
            <p>
              {synced
                ? "Exporting and importing JSON files, importing a CSV or Excel file into a table, and the automated accessibility checks all run in your browser. Nothing is uploaded for them. Saving and removing templates and documents also updates your account while you are signed in."
                : "Saving and removing templates and documents, exporting and importing JSON files, importing a CSV or Excel file into a table, and the automated accessibility checks all run in your browser. Nothing is uploaded for them."}
            </p>
            <p>
              When you audit an existing PDF, the file is read in your browser
              to check its tags and build the screen reader preview. It isn’t
              uploaded or saved, and the results are gone when you leave the
              page.
            </p>
          </GuideTopic>
        </div>
      </section>

      {/* 4. Cookies and third parties */}
      <section
        className="guide-section"
        id="third-parties"
        aria-labelledby="third-parties-title"
      >
        <div className="guide-section-heading">
          <h2 id="third-parties-title">Cookies and Third Parties</h2>
        </div>
        <div className="guide-topics">
          <div className="guide-topic">
            <dl className="information-definitions">
              <dt>Cookies</dt>
              <dd>
                The app doesn’t set cookies. Your theme choice is kept in{" "}
                <code>localStorage</code> instead.
              </dd>
              <dt>Analytics and advertising</dt>
              <dd>
                The app includes no analytics, advertising, or cross-site
                tracking scripts.
              </dd>
              <dt>Fonts</dt>
              <dd>
                The site’s fonts, and the fonts used inside your PDFs, are
                served with the site, so your visit doesn’t load them from other
                companies.
              </dd>
              <dt>Accessibility checks</dt>
              <dd>
                The checks are A11y Studio’s own and run in your browser. Your
                content isn’t sent to third-party scanning services.
              </dd>
              <dt>External links</dt>
              <dd>
                Some pages link to other sites, such as the W3C and ADA.gov,
                which have their own privacy policies. Links you add inside your
                own documents are your content.
              </dd>
            </dl>
          </div>
        </div>
      </section>

      {/* 5. Your choices */}
      <section
        className="guide-section"
        id="choices"
        aria-labelledby="choices-title"
      >
        <div className="guide-section-heading">
          <h2 id="choices-title">Your Choices</h2>
          <p>
            Because your work lives in your browser, you can remove or move it
            yourself at any time.
          </p>
        </div>
        <div className="guide-topics">
          <GuideTopic title="Delete What You Saved">
            <ul className="information-list">
              <li>
                Select <strong>Remove</strong> on a template or a document.
                Removing a template also clears its saved drafts, and removing
                a document clears its draft.
              </li>
              <li>
                To clear everything from this browser, use{" "}
                <Link href="/settings">Settings</Link>, or delete this site’s
                data in your browser settings.
              </li>
              {synced && (
                <li>
                  To delete everything saved to your account, select{" "}
                  <strong>Wipe data</strong> in{" "}
                  <Link href="/settings">Settings</Link>. It is removed from the
                  server and this browser, and from your other devices the next
                  time they sync. Your account isn’t deleted, and you stay
                  signed in.
                </li>
              )}
            </ul>
          </GuideTopic>
          <GuideTopic title="Back Up and Move Your Work">
            <ul className="information-list">
              <li>
                Download a JSON file for any template or document, and import it
                in another browser or on another device.
              </li>
              <li>
                Download one backup file with everything in this browser from{" "}
                <Link href="/settings">Settings</Link>.
              </li>
              <li>
                A PDF you download is saved by your browser like any other
                download. A11y Studio doesn’t keep a copy.
              </li>
            </ul>
          </GuideTopic>
        </div>
        <div className="information-links">
              <Link className="text-link" href="/template-library">
                Template Library <span aria-hidden="true">→</span>
              </Link>
              <Link className="text-link" href="/doc-library">
                Document Library <span aria-hidden="true">→</span>
              </Link>
        </div>
      </section>

      {/* 6. Good to know */}
      <section
        className="guide-section"
        id="good-to-know"
        aria-labelledby="good-to-know-title"
      >
        <div className="guide-section-heading">
          <h2 id="good-to-know-title">Good to Know</h2>
        </div>
        <div className="guide-topics">
          <div className="guide-topic">
            <ul className="information-list">
              <li>
                <strong>Server logs.</strong> Like most websites, the service
                that hosts A11y Studio may keep routine technical logs, such as
                IP addresses and request times for the pages and files your
                browser loads.{" "}
                {synced
                  ? "Logs don’t include your document content."
                  : "Your document content is never sent, so it can’t appear in them."}
              </li>
              <li>
                <strong>Changes.</strong> If this policy changes, we update the
                date at the top of the page.
              </li>
              <li>
                <strong>Questions.</strong> Visit our{" "}
                <Link href="/about">About page</Link>, or read about the
                standards behind the app on the{" "}
                <Link href="/accessibility">WCAG &amp; ADA page</Link>.
              </li>
            </ul>
          </div>
        </div>
      </section>
    </GuideLayout>
  );
}
