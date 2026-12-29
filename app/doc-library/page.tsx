import type { Metadata } from "next";
import DocumentLibrary from "../components/document-library";

export const metadata: Metadata = {
  title: "Document Library",
  description: "Your unfinished documents, and the ones you downloaded as PDFs.",
};

export default function DocumentsPage() {
  return <DocumentLibrary />;
}
