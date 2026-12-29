'use client';

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import AccountMenu from "./account-menu";
import { usePlatform } from "./platform-provider";
import ThemeToggle from "./theme-toggle";

const WORKSPACE_LINKS = [
  { href: "/create-document", label: "Create a Document" },
  { href: "/template-builder", label: "Template Builder" },
  { href: "/template-library", label: "Template Library" },
  { href: "/doc-library", label: "Document Library" },
];
const PREMADE_LINKS = [
  { href: "/doc-templates", label: "Document Templates" },
  { href: "/table-templates", label: "Table Templates" },
  { href: "/form-templates", label: "Form Templates" },
];
const PAGE_LINKS = [
  { href: "/audit-pdf", label: "Audit a PDF" },
  { href: "/how-to-use", label: "How to Use" },
  { href: "/accessibility", label: "WCAG & ADA" },
];

export default function SiteNav() {
  const pathname = usePathname();
  const platform = usePlatform();
  // Members of an organization (synced builds only) also get what others shared with them.
  const workspaceLinks = platform.session && platform.account?.org?.member
    ? [...WORKSPACE_LINKS, { href: "/shared", label: "Shared with Me" }]
    : WORKSPACE_LINKS;
  const isCurrent = (href: string) => pathname === href;
  const pageLink = ({ href, label }: { href: string; label: string }) => (
    <Link
      aria-current={isCurrent(href) ? "page" : undefined}
      href={href}
      key={href}
      onClick={() => setOpenDropdown(null)}
    >
      {label}
    </Link>
  );
  const [openDropdown, setOpenDropdown] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);

  // Close dropdown when clicking outside the navbar or pressing Escape
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (navRef.current && !navRef.current.contains(event.target as Node)) {
        setOpenDropdown(null);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpenDropdown(null);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  // Handles tabbing away from the navbar entirely
  const handleBlur = () => {
    setTimeout(() => {
      if (navRef.current && !navRef.current.contains(document.activeElement)) {
        setOpenDropdown(null);
      }
    }, 0);
  };

  const handleButtonFocus = (name: string, e: React.FocusEvent<HTMLButtonElement>) => {
    // Only open on focus if focus arrived via keyboard Tab (not mouse click)
    if (e.target.matches(':focus-visible')) {
      setOpenDropdown(name);
    }
  };

  return (
    <header className="site-header">
      <nav 
        className="site-nav content-width" 
        aria-label="Main navigation" 
        ref={navRef}
        onBlur={handleBlur}
      >
        <Link className="brand" href="/" onClick={() => setOpenDropdown(null)}>
          <span className="brand-mark" aria-hidden="true">A</span>
          <span>A11y<span className="brand-light">Studio</span></span>
        </Link>
        
        <div className="nav-links">
          {/* The visitor's own templates and documents */}
          <div className="dropdown">
            <button
              type="button"
              className="dropdown-toggle"
              aria-expanded={openDropdown === 'documents'}
              data-current={workspaceLinks.some(({ href }) => isCurrent(href))}
              onClick={() => setOpenDropdown(prev => prev === 'documents' ? null : 'documents')}
              onFocus={(e) => handleButtonFocus('documents', e)}
            >
              <span className="dropdown-label">My Workspace</span> <span aria-hidden="true">▾</span>
            </button>
            {openDropdown === 'documents' && (
              <div className="dropdown-menu">
                {workspaceLinks.map(pageLink)}
              </div>
            )}
          </div>

          {/* Templates that come with the app */}
          <div className="dropdown">
            <button
              type="button"
              className="dropdown-toggle"
              aria-expanded={openDropdown === 'templates'}
              data-current={PREMADE_LINKS.some(({ href }) => isCurrent(href))}
              onClick={() => setOpenDropdown(prev => prev === 'templates' ? null : 'templates')}
              onFocus={(e) => handleButtonFocus('templates', e)}
            >
              <span className="dropdown-label">Pre-Made Templates</span> <span aria-hidden="true">▾</span>
            </button>
            {openDropdown === 'templates' && (
              <div className="dropdown-menu">
                {PREMADE_LINKS.map(pageLink)}
              </div>
            )}
          </div>

          {PAGE_LINKS.map(pageLink)}
        </div>
        
        <div className="header-actions">
          <AccountMenu
            open={openDropdown === 'account'}
            onToggle={() => setOpenDropdown(prev => prev === 'account' ? null : 'account')}
            onButtonFocus={(e) => handleButtonFocus('account', e)}
            onNavigate={() => setOpenDropdown(null)}
            isCurrent={isCurrent}
          />
          <ThemeToggle />
        </div>
      </nav>
    </header>
  );
}