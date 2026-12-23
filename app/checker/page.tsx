import type { Metadata } from "next";
import AccessibilityChecker from "../components/accessibility-checker";

export const instant = false;

export const metadata: Metadata = {
  title: "Document Checker and PDF Export",
  description: "Check your completed document and download its tagged PDF.",
};

export default async function CheckerPage({
  searchParams,
}: {
  searchParams: Promise<{
    templateId?: string | string[];
    documentId?: string | string[];
  }>;
}) {
  const { templateId, documentId } = await searchParams;
  return (
    <AccessibilityChecker
      templateId={typeof templateId === "string" ? templateId : undefined}
      documentId={typeof documentId === "string" ? documentId : undefined}
    />
  );
}
