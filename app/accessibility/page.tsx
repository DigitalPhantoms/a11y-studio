import Link from "next/link";
import type { Metadata } from "next";
import { GuideLayout, GuideTopic } from "../components/guide";

export const metadata: Metadata = {
  title: "WCAG, ATAG and ADA Information",
  description:
    "An introduction to WCAG, ATAG, the ADA, how A11y Studio's own pages are made accessible, and how it supports accessible documents without certifying them.",
};

const sections = [
  { id: "wcag", label: "WCAG" },
  { id: "atag", label: "ATAG" },
  { id: "ada", label: "The ADA" },
  { id: "app-conformance", label: "Accessibility of A11y Studio" },
  { id: "helps", label: "How A11y Studio Helps" },
  { id: "checks", label: "What the Checks Relate To" },
  { id: "manual", label: "What Still Needs a Person" },
  { id: "resources", label: "Learn More" },
];

function ExternalLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <a href={href} rel="noreferrer" target="_blank">
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

export default function AccessibilityInformationPage() {
  return (
    <GuideLayout
      lead="The standards behind A11y Studio, what the app does to help, and what it can’t do for you. This is general information, not legal advice or a conformance claim."
      sections={sections}
      summary={
        <dl className="guide-summary">
          <dt>WCAG is a technical standard</dt>
          <dd>
            It describes how to make content usable by more people. The app’s own pages target
            WCAG 2.2 Level AA, and it helps you make documents that meet it.
          </dd>
          <dt>The ADA is a civil rights law</dt>
          <dd>
            Whether and how it applies depends on your organization and the facts. A checklist
            can’t decide that for you.
          </dd>
          <dt>A11y Studio is a starting point</dt>
          <dd>
            It helps you build accessible structure and runs quick checks. It can’t certify a
            document.
          </dd>
        </dl>
      }
      title="WCAG and ADA"
    >

      {/* 1. WCAG */}
      <section
        className="guide-section"
        id="wcag"
        aria-labelledby="wcag-title"
      >
        <div className="guide-section-heading">
          <h2 id="wcag-title">WCAG: Web Content Accessibility Guidelines</h2>
        </div>
        <div className="guide-topics">
          <GuideTopic title="What WCAG Is">
            <p>
              WCAG is a technical standard published by the W3C. It is made of
              testable success criteria at three levels: A, AA, and AAA. Level
              AA is the level that many laws and policies refer to.
            </p>
            <p>
              WCAG was written for web content, and the W3C also describes how
              to apply it to documents such as PDFs. A checklist or automated
              tool can cover only some of its criteria.
            </p>
          </GuideTopic>
          <GuideTopic title="WCAG 2.1 and 2.2">
            <p>
              <ExternalLink href="https://www.w3.org/TR/WCAG21/">
                WCAG 2.1
              </ExternalLink>{" "}
              was published in 2018.{" "}
              <ExternalLink href="https://www.w3.org/TR/WCAG22/">
                WCAG 2.2
              </ExternalLink>
              , published in 2023, adds nine success criteria and removes one
              (4.1.1 Parsing). A11y Studio targets WCAG 2.2. Content that meets
              WCAG 2.2 also meets WCAG 2.1.
            </p>
            <p>
              Which version applies to you depends on the law, contract, or
              policy that you follow.
            </p>
          </GuideTopic>
        </div>
      </section>

      {/* ATAG */}
      <section
        className="guide-section"
        id="atag"
        aria-labelledby="atag-title"
      >
        <div className="guide-section-heading">
          <h2 id="atag-title">ATAG: Authoring Tool Accessibility Guidelines</h2>
        </div>
        <div className="guide-topics">
          <GuideTopic title="What ATAG Is">
            <p>
              <ExternalLink href="https://www.w3.org/TR/ATAG20/">
                ATAG 2.0
              </ExternalLink>{" "}
              is a W3C standard for software that people use to make content,
              such as editors and document builders. A11y Studio is that kind
              of tool, so ATAG applies to it.
            </p>
          </GuideTopic>
          <GuideTopic title="What ATAG Asks of a Tool">
            <ul className="information-list">
              <li>
                <strong>Part A:</strong> the tool itself is accessible, so
                people with disabilities can author content too.
              </li>
              <li>
                <strong>Part B:</strong> the tool helps every author make
                accessible content, by asking for what’s needed, checking it,
                and helping fix problems.
              </li>
            </ul>
          </GuideTopic>
        </div>
      </section>

      {/* 2. ADA */}
      <section
        className="guide-section"
        id="ada"
        aria-labelledby="ada-title"
      >
        <div className="guide-section-heading">
          <h2 id="ada-title">ADA: Americans with Disabilities Act</h2>
        </div>
        <div className="guide-topics">
          <GuideTopic title="What the ADA Is">
            <p>
              The ADA is a U.S. civil rights law. Its application to a
              particular organization, service, or document depends on facts and
              applicable regulations. A technical checklist is not a
              determination of legal compliance.
            </p>
          </GuideTopic>
          <GuideTopic title="State and Local Governments">
            <p>
              In 2024 the U.S. Department of Justice adopted a rule that names
              WCAG 2.1 Level AA as the technical standard for the web content
              and mobile apps of state and local governments. That content
              includes conventional electronic documents such as PDFs, with some
              exceptions.
            </p>
            <p>
              In April 2026 the Department extended that rule’s compliance dates
              by one year: to April 26, 2027 for entities serving 50,000 or more
              people, and to April 26, 2028 for smaller entities and special
              districts. Check the{" "}
              <ExternalLink href="https://www.ada.gov/resources/small-entity-compliance-guide">
                ADA.gov guide to the rule
              </ExternalLink>{" "}
              for the current dates and the exceptions that apply to you.
            </p>
          </GuideTopic>
        </div>
      </section>

      {/* Accessibility of the app itself */}
      <section
        className="guide-section"
        id="app-conformance"
        aria-labelledby="app-conformance-title"
      >
        <div className="guide-section-heading">
          <h2 id="app-conformance-title">Accessibility of A11y Studio</h2>
          <p>
            This is our own assessment of the app, not a third-party
            certification. It covers the app’s pages, not the documents you
            make with it.
          </p>
        </div>
        <div className="guide-topics">
          <GuideTopic title="The App’s Pages">
            <p>
              Every page of the app targets WCAG 2.2 Level AA. Each page is
              tested automatically, in light and dark mode, and reviewed for
              keyboard use, reflow at 400% zoom, focus that stays in view,
              alternatives to dragging, and target size.
            </p>
            <p>
              Known limitation: the live preview draws the PDF’s pages as
              pictures, with its tags read out alongside them. Screen readers
              can handle that differently from a PDF reader, so the download
              buttons are always next to it.
            </p>
          </GuideTopic>
          <GuideTopic title="Making Accessible Documents">
            <ul className="information-list">
              <li>
                The tool’s own pages follow WCAG 2.2, and follow your device’s
                light or dark, reduced-motion and high-contrast settings. A
                button in the top bar overrides light or dark (Part A).
              </li>
              <li>
                Most changes can be undone, including removing a saved template
                or document (Part A).
              </li>
              <li>
                Titles, languages, alternative text, captions and labels are
                asked for as you build, and the templates that come with the app
                pass every check (Part B).
              </li>
              <li>
                Checks run on every document, can’t be turned off, link to the
                field to fix, and can be saved as a review report (Part B).
              </li>
            </ul>
          </GuideTopic>
        </div>
        <div className="information-links">
              <Link className="text-link" href="/how-to-use#using-the-app">
                Using the app with a keyboard or assistive technology{" "}
                <span aria-hidden="true">→</span>
              </Link>
        </div>
      </section>

      {/* 3. How A11y Studio helps */}
      <section
        className="guide-section"
        id="helps"
        aria-labelledby="helps-title"
      >
        <div className="guide-section-heading">
          <h2 id="helps-title">How A11y Studio Helps</h2>
          <p>
            The app steers you toward accessible structure as you build, then
            writes that structure into the PDF.
          </p>
        </div>
        <div className="guide-topics">
          <GuideTopic title="In the Builder and Document Workspace">
            <ul className="information-list">
              <li>
                <strong>Title and language.</strong> Every document needs a
                title, which becomes the H1, and a language. You can also mark a
                block, or a phrase inside one, as a different language.
              </li>
              <li>
                <strong>Headings.</strong> Use one H1 and keep heading levels in
                order, without skipping.
              </li>
              <li>
                <strong>Images and logos.</strong> Each one needs alternative
                text, and images are embedded from uploaded files.
              </li>
              <li>
                <strong>Tables.</strong> Each table needs a caption and column
                headings, with a cell in every column of every row.
              </li>
              <li>
                <strong>Forms.</strong> Every form field needs a label, and you
                can add helper text and mark fields as required.
              </li>
              <li>
                <strong>Reading order.</strong> Content is read in the order of
                its blocks, which you can rearrange with a mouse or a keyboard.
              </li>
              <li>
                <strong>Readable type.</strong> Choose from reading-focused font
                options and adjust text sizes and spacing.
              </li>
            </ul>
          </GuideTopic>
          <GuideTopic title="In the Tagged PDF">
            <ul className="information-list">
              <li>
                A tagged structure with a document root, plus list, table, table
                of contents, link, and image elements.
              </li>
              <li>
                The document title and language are set, and the title shows in
                the PDF viewer’s window title bar.
              </li>
              <li>Image alternative text is kept with each image.</li>
              <li>
                Repeated headers, footers, and page numbers, and a logo that
                repeats on every page, are marked as artifacts so assistive
                technology can skip them.
              </li>
              <li>
                Form fields are fillable and take their names from the labels
                you wrote.
              </li>
              <li>
                PDF/UA-1 identification metadata is added. PDF/UA is a standard
                for accessible PDFs, and this identifier is not a certification.
              </li>
            </ul>
          </GuideTopic>
        </div>
      </section>

      {/* 4. What the checks relate to */}
      <section
        className="guide-section"
        id="checks"
        aria-labelledby="checks-title"
      >
        <div className="guide-section-heading">
          <h2 id="checks-title">What the Checks Relate To</h2>
          <p>
            The checker looks at a limited set of common structure issues in
            your finished document. Most checks relate to a WCAG success
            criterion, but passing one does not mean you meet that criterion.
          </p>
        </div>
        <div className="guide-topics">
          <div className="guide-topic">
            <dl className="information-definitions">
              <dt>Document title</dt>
              <dd>Relates to 2.4.2 Page Titled.</dd>
              <dt>Document language</dt>
              <dd>Relates to 3.1.1 Language of Page.</dd>
              <dt>Language of parts</dt>
              <dd>Relates to 3.1.2 Language of Parts.</dd>
              <dt>Heading order and table structure</dt>
              <dd>Relates to 1.3.1 Info and Relationships.</dd>
              <dt>Heading text</dt>
              <dd>
                Relates to 1.3.1 Info and Relationships and 2.4.6 Headings and
                Labels.
              </dd>
              <dt>Image and logo alternatives, and their wording</dt>
              <dd>Relates to 1.1.1 Non-text Content.</dd>
              <dt>Link text</dt>
              <dd>
                Relates to 2.4.4 Link Purpose (In Context) and 4.1.2 Name, Role,
                Value.
              </dd>
              <dt>Form field labels, unique labels, and dropdown options</dt>
              <dd>
                Relates to 1.3.1 Info and Relationships, 3.3.2 Labels or
                Instructions, and 4.1.2 Name, Role, Value.
              </dd>
              <dt>Callouts, content present, and image files</dt>
              <dd>
                Basic completeness checks, such as a callout having text or an
                image being an uploaded file. They aren’t tied to a single
                success criterion.
              </dd>
            </dl>
          </div>
        </div>
        <div className="information-links">
              <Link className="text-link" href="/how-to-use#check-export">
                How the checker works <span aria-hidden="true">→</span>
              </Link>
        </div>
      </section>

      {/* 5. What still needs a person */}
      <section
        className="guide-section"
        id="manual"
        aria-labelledby="manual-title"
      >
        <div className="guide-section-heading">
          <h2 id="manual-title">What Still Needs a Person</h2>
          <p>
            Software can’t judge context, meaning, or how a document feels to
            use. Before you share a document, review these yourself.
          </p>
        </div>
        <div className="guide-topics">
          <GuideTopic title="Meaning and Wording">
            <ul className="information-list">
              <li>
                <strong>Alternative text</strong> says what the image means in
                context (1.1.1).
              </li>
              <li>
                <strong>Link text</strong> makes sense on its own and describes
                where the link goes (2.4.4).
              </li>
              <li>
                <strong>Headings and table headings</strong> are clear and
                describe what follows.
              </li>
            </ul>
          </GuideTopic>
          <GuideTopic title="Appearance and Behavior">
            <ul className="information-list">
              <li>
                <strong>Color contrast</strong> is enough for text and
                meaningful graphics (1.4.3).
              </li>
              <li>
                <strong>Reading order</strong> follows the visual order (1.3.2).
              </li>
              <li>
                <strong>Form fields</strong> work: test the tab order, labels,
                and required fields in the PDF.
              </li>
              <li>
                <strong>Assistive technology.</strong> Open the exported PDF
                with a screen reader and a PDF accessibility checker.
              </li>
            </ul>
          </GuideTopic>
        </div>
      </section>

      {/* 6. Learn more */}
      <section
        className="guide-section"
        id="resources"
        aria-labelledby="resources-title"
      >
        <div className="guide-section-heading">
          <h2 id="resources-title">Learn More</h2>
        </div>
        <div className="guide-topics">
          <GuideTopic title="W3C Resources">
            <ul className="information-list">
              <li>
                <ExternalLink href="https://www.w3.org/TR/WCAG22/">
                  WCAG 2.2 Recommendation
                </ExternalLink>
              </li>
              <li>
                <ExternalLink href="https://www.w3.org/WAI/WCAG22/Understanding/">
                  Understanding WCAG 2.2
                </ExternalLink>
              </li>
              <li>
                <ExternalLink href="https://www.w3.org/TR/WCAG21/">
                  WCAG 2.1 Recommendation
                </ExternalLink>
              </li>
              <li>
                <ExternalLink href="https://www.w3.org/TR/ATAG20/">
                  ATAG 2.0 Recommendation
                </ExternalLink>
              </li>
              <li>
                <ExternalLink href="https://www.w3.org/WAI/standards-guidelines/wcag/">
                  WCAG 2 overview, including WCAG 2.2
                </ExternalLink>
              </li>
            </ul>
          </GuideTopic>
          <GuideTopic title="U.S. Department of Justice">
            <ul className="information-list">
              <li>
                <ExternalLink href="https://www.ada.gov/">
                  ADA.gov guidance
                </ExternalLink>
              </li>
              <li>
                <ExternalLink href="https://www.ada.gov/resources/small-entity-compliance-guide">
                  Title II web and mobile app rule guide
                </ExternalLink>
              </li>
            </ul>
          </GuideTopic>
        </div>
      </section>

      <div className="export-notice information-notice" role="note">
        A11y Studio’s quick checks are limited and do not certify conformance.
        Tagged PDF generation does not guarantee that the document is
        accessible; review meaningful content, contrast, document tags, reading
        order, and assistive-technology behavior. Consult qualified
        accessibility and legal professionals when appropriate.
      </div>
      <p>
        <Link className="text-link" href="/doc-library">
          Open a document to check <span aria-hidden="true">→</span>
        </Link>
      </p>
    </GuideLayout>
  );
}
