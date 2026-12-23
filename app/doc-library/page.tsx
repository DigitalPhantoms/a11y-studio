import type { Metadata } from "next";
import DocumentLibrary from "../components/document-library";

export const metadata: Metadata = {
  title: "Document Library",
  description: "Documents you created from templates and downloaded as PDFs.",
};

export default function DocumentsPage() {
  return <DocumentLibrary />;
}
