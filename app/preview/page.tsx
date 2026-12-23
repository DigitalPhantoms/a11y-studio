import type { Metadata } from "next";
import PreviewWorkspace from "../components/preview-workspace";

export const metadata: Metadata = {
  title: "Document Preview",
  description: "Review the structure of your document template.",
};

export default function PreviewPage() {
  return <PreviewWorkspace />;
}
