import type { Metadata } from "next";
import TemplateUseWorkspace from "../../components/template-use-workspace";

export const instant = false;

export const metadata: Metadata = {
  title: "Use a Template",
  description: "Fill in a saved template and export your document.",
};

export default async function UseTemplatePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    mode?: string | string[];
    documentId?: string | string[];
  }>;
}) {
  const { id } = await params;
  const { mode, documentId } = await searchParams;
  return (
    <TemplateUseWorkspace
      templateId={id}
      mode={mode === "new" ? "new" : "resume"}
      documentId={typeof documentId === "string" ? documentId : undefined}
    />
  );
}
