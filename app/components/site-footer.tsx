import Link from "next/link";

export default function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="footer-inner content-width">
        <Link className="brand footer-brand" href="/">
          <span className="brand-mark" aria-hidden="true">A</span>
          <span>A11y<span className="brand-light">Studio</span></span>
        </Link>
        <nav className="footer-links" aria-label="Footer navigation">
          <Link href="/template-builder">Template Builder</Link>
          <Link href="/how-to-use">How to Use</Link>
          <Link href="/about">About Us</Link>
          <Link href="/accessibility">WCAG &amp; ADA</Link>
          <Link href="/settings">Settings</Link>
          <Link href="/privacy-policy">Privacy Policy</Link>
        </nav>
      </div>
    </footer>
  );
}
