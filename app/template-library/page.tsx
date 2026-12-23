import type { Metadata } from "next";
import TemplateLibrary from "../components/template-library";

export const metadata: Metadata = {
  title: "Template Library",
  description: "Choose or import a reusable document template.",
};

export default function TemplatesPage() {
  return <TemplateLibrary />;
}
