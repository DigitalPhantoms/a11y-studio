"use client";

import Link from "next/link";
import DocumentPreview from "./document-preview";
import { useTemplate } from "./use-template";

export default function PreviewWorkspace() {
  const { template, storageError } = useTemplate();

  return (
    <main className="workspace-page" id="main-content" tabIndex={-1}>
      <div className="workspace-heading">
        <div>
          <p className="eyebrow">REVIEW YOUR CONTENT</p>
          <h1>Document Preview</h1>
          <p className="workspace-intro">A live PDF preview using the same layout and page breaks as the exported document.</p>
        </div>
        <Link className="button button-secondary" href="/template-builder">Back to builder</Link>
      </div>
      {storageError && <p className="storage-alert" role="status">Saved template data couldn’t be read from this browser. The starter template is shown.</p>}
      <div className="full-preview">
        <div className="preview-toolbar">
          <span className="preview-file-dot" aria-hidden="true" />
          <span>{template.title || "Untitled document"}</span>
          <span className="preview-toolbar-meta">Language: {template.language || "not set"}</span>
        </div>
        <DocumentPreview
          title={template.title}
          language={template.language}
          pageOrientation={template.pageOrientation}
          header={template.header}
          headerEnabled={template.headerEnabled}
          headerAlignment={template.headerAlignment}
          logo={template.logo}
          logoEnabled={template.logoEnabled}
          logoLocation={template.logoLocation}
          logoAlignment={template.logoAlignment}
          footer={template.footer}
          footerEnabled={template.footerEnabled}
          footerAlignment={template.footerAlignment}
          pageNumbersEnabled={template.pageNumbersEnabled}
          pageNumberAlignment={template.pageNumberAlignment}
          layout={template.layout}
          themeStyle={template.themeStyle}
          themeColor={template.themeColor}
          blocks={template.blocks}
        />
      </div>
      <p className="preview-guidance">
        This preview uses the PDF export renderer. Changes may take a moment to appear; page breaks, headers, footers, and page numbers match the exported document.
      </p>
    </main>
  );
}