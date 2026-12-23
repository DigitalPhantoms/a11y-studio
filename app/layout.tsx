import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import PlatformProvider from "./components/platform-provider";
import SiteFooter from "./components/site-footer";
import SiteNav from "./components/site-nav";
import "./globals.css";
import "pdfjs-dist/web/pdf_viewer.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "A11y Studio | Accessible document templates",
    template: "%s | A11y Studio",
  },
  description:
    "Build reusable document templates, check finished documents, and download tagged PDFs.",
};

/** The device's theme, or the one chosen with the theme toggle (see 1.1 in globals.css). */
export const viewport: Viewport = { colorScheme: "dark light" };

/**
 * Picks the theme while the page is parsed, before anything is painted.
 * `next/script` can't: it waits for Next.js's own scripts, so a light page
 * would show dark first. React escapes quotes, & and < in a script's text, so
 * this uses none of them (rather than dangerouslySetInnerHTML).
 */
const THEME_SCRIPT = "(function(){var t=null;try{t=localStorage.getItem(`a11y-studio-theme`)}catch(e){}if(!/^(light|dark)$/.test(t))t=matchMedia(`(prefers-color-scheme: light)`).matches?`light`:`dark`;document.documentElement.setAttribute(`data-theme`,t)})()";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable}`}
      data-theme="dark"
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <head>
        <script>{THEME_SCRIPT}</script>
      </head>
      <body>
        <a className="skip-link" href="#main-content">
          Skip to main content
        </a>
        <PlatformProvider />
        <SiteNav />
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
