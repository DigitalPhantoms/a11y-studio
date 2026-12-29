import type { Metadata } from "next";
import CreateDocumentWorkspace from "../components/create-document-workspace";

export const instant = false;

export const metadata: Metadata = {
  title: "Create a Document",
  description: "Write a one-time document and export it as a tagged PDF, with no template needed.",
};

export default async function CreateDocumentPage({
  searchParams,
}: {
  searchParams: Promise<{
    mode?: string | string[];
    documentId?: string | string[];
  }>;
}) {
  const { mode, documentId } = await searchParams;
  const id = typeof documentId === "string" && documentId ? documentId : undefined;
  // The key starts the editor afresh, undo history included, for each document.
  return <CreateDocumentWorkspace documentId={id} isNew={mode === "new"} key={id ?? "new"} />;
}
