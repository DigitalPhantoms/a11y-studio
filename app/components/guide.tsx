import type { ReactNode } from "react";
import GuideNav from "./guide-nav";
import GuideTopicsToggle from "./guide-topics-toggle";

export type GuideSection = { id: string; label: string };

/**
 * The layout of the pages people read: How to Use, WCAG & ADA, and the Privacy
 * Policy. One column of text at a readable width, with the page's contents
 * beside it, always in view and marking where you are. On small screens the
 * contents come first instead.
 */
export function GuideLayout({
  title,
  meta,
  lead,
  summary,
  sections,
  collapsible = false,
  children,
}: {
  title: string;
  /** A line under the title, such as the date of the last change. */
  meta?: string;
  lead: ReactNode;
  /** The short version, above the first section. */
  summary: ReactNode;
  sections: GuideSection[];
  /** Offers one button that opens or closes every collapsible topic. */
  collapsible?: boolean;
  children: ReactNode;
}) {
  return (
    <main className="workspace-page guide-page" id="main-content" tabIndex={-1}>
      <header className="guide-header">
        <h1>{title}</h1>
        {meta && <p className="guide-meta">{meta}</p>}
        <p className="guide-lead">{lead}</p>
      </header>
      <div className="guide-layout">
        <GuideNav sections={sections} />
        <div className="guide-body">
          {summary}
          {collapsible && <GuideTopicsToggle />}
          {children}
        </div>
      </div>
    </main>
  );
}

/**
 * One topic in a section. Collapsible topics start closed, so a long section
 * reads as a short list of what it covers.
 */
export function GuideTopic({
  title,
  collapsible = false,
  children,
}: {
  title: string;
  collapsible?: boolean;
  children: ReactNode;
}) {
  if (collapsible) {
    return (
      <details className="guide-topic guide-topic-collapsible disclosure">
        <summary>
          <h3>{title}</h3>
        </summary>
        {children}
      </details>
    );
  }
  return (
    <section className="guide-topic">
      <h3>{title}</h3>
      {children}
    </section>
  );
}
