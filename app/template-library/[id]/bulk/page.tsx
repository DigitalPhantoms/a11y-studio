import type { Metadata } from "next";
import BulkDocumentWorkspace from "../../../components/bulk-document-workspace";

export const instant = false;

export const metadata: Metadata = {
  title: "Generate Documents from a Spreadsheet",
  description: "Fill one template from each row of a spreadsheet and download the tagged PDFs together.",
};

export default async function BulkDocumentsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BulkDocumentWorkspace templateId={id} />;
}
