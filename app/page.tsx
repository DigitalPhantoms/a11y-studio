import Link from "next/link";

const features = [
  {
    number: "01",
    title: "Build with Structure",
    description:
      "Create clear headings, meaningful content, and a logical reading order from the start.",
    icon: "Aa",
  },
  {
    number: "02",
    title: "Check as You Go",
    description:
      "Catch common accessibility gaps while you work, with practical guidance on what to review.",
    icon: "✓",
  },
  {
    number: "03",
    title: "Save and Reuse",
    description:
      "Save a reusable template, fill it in, then check the final document and download its tagged PDF.",
    icon: "▤",
  },
];

export default function Home() {
  return (
    <main id="main-content" tabIndex={-1}>
      {/* Original Hero Section */}
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow"><span className="eyebrow-dot" /> DOCUMENTS FOR EVERYONE</p>
          <h1>Build templates for <span>accessible PDFs.</span></h1>
          <p className="hero-description">
            Write a one-time document or build a reusable template, review
            common accessibility requirements, and download a tagged PDF.
          </p>
          <div className="hero-actions">
            <Link className="button button-primary" href="/doc-templates">
              Start from a template <span aria-hidden="true">→</span>
            </Link>
            <Link className="button button-secondary" href="/create-document">
              Create a document
            </Link>
          </div>
        </div>

        <div
          className="hero-visual"
          role="img"
          aria-label="Preview of an accessible document template"
        >
          <div className="visual-orbit orbit-one" />
          <div className="visual-orbit orbit-two" />
          <div className="preview-card">
            <div className="preview-card-top">
              <span className="mini-brand"><span>A</span> A11y Studio</span>
              <span className="ready-pill"><span /> READY TO REVIEW</span>
            </div>
            <div className="preview-document">
              <div className="doc-kicker">COMMUNITY RESOURCE</div>
              <div className="doc-heading-line" />
              <div className="doc-heading-line doc-heading-short" />
              <div className="doc-rule" />
              <div className="doc-section-title">Getting started</div>
              <div className="doc-copy-line" />
              <div className="doc-copy-line doc-copy-medium" />
              <div className="doc-copy-line doc-copy-short" />
              <div className="doc-callout">
                <span className="callout-icon" aria-hidden="true">i</span>
                <span><b>Clear structure.</b> Easy to follow.</span>
              </div>
              <div className="doc-section-title second-section">What you’ll need</div>
              <div className="doc-copy-line doc-copy-medium" />
              <div className="doc-copy-line doc-copy-short" />
            </div>
            <div className="preview-card-bottom">
              <span><span className="bottom-dot" /> Semantic structure</span>
              <span>Accessibility-first workflow</span>
            </div>
          </div>
          <div className="floating-note">
            <span className="floating-check" aria-hidden="true">✓</span>
            <span><b>Good structure</b><small>Headings in order</small></span>
          </div>
          <div className="floating-spark" aria-hidden="true">✳</div>
        </div>
      </section>

      {/* Original Trust Strip */}
      <section className="trust-strip" aria-label="Product principles">
        <span>DESIGNED AROUND</span>
        <span className="trust-item"><b>WCAG 2.1</b> Level AA</span>
        <span className="trust-divider" />
        <span className="trust-item"><b>Tagged PDF</b> workflow</span>
        <span className="trust-divider" />
        <span className="trust-item"><b>Built for</b> clarity</span>
      </section>

      {/* Original Features Section */}
      <section className="features-section">
        <div className="section-heading">
          <div>
            <p className="eyebrow">A BETTER WAY TO BEGIN</p>
            <h2>Accessibility, built into the process.</h2>
          </div>
          <p>
            Good documents aren’t an afterthought. Make accessibility part of
            the first draft, not the last-minute fix.
          </p>
        </div>
        <div className="feature-grid">
          {features.map((feature) => (
            <article className="feature-card" key={feature.number}>
              <div className="feature-card-top">
                <span className="feature-icon" aria-hidden="true">{feature.icon}</span>
                <span className="feature-number">{feature.number}</span>
              </div>
              <h3>{feature.title}</h3>
              <p>{feature.description}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Original Home CTA */}
      <section className="home-cta">
        <div>
          <p className="eyebrow">YOUR NEXT DOCUMENT CAN BE BETTER</p>
          <h2>Build a template once. Use it whenever you need it.</h2>
        </div>
        <Link className="button button-light" href="/how-to-use">
          See how it works <span aria-hidden="true">→</span>
        </Link>
      </section>
    </main>
  );
}