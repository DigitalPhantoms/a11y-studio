import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "About Us",
  description: "About A11y Studio and its accessible-document workflow.",
};

export default function AboutPage() {
  return (
    <main className="workspace-page guide-page" id="main-content" tabIndex={-1}>
      <header className="guide-header">
        <h1>About Us</h1>
        <p className="guide-lead">
          Better documents start with better structure. A11y Studio helps you create and reuse
          document structures with accessibility in mind.
        </p>
      </header>
      <div className="guide-body">
        <section aria-labelledby="approach-title">
          <h2 id="approach-title">Our Approach</h2>
          <p>
            We help authors organize content, add useful image descriptions, reuse consistent
            templates, and catch some common structural issues before export.
          </p>
          <p>
            Accessibility is more than an automated score. Context, meaningful alternatives, visual
            contrast, document tags, reading order, and assistive-technology behavior all need
            appropriate review.
          </p>
          <div className="information-links">
            <Link className="text-link" href="/how-to-use">
              How to use A11y Studio <span aria-hidden="true">→</span>
            </Link>
            <Link className="text-link" href="/accessibility">
              Learn about WCAG and the ADA <span aria-hidden="true">→</span>
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
