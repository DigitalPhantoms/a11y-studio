import type { Metadata } from "next";
import TemplateBuilder from "../components/template-builder";

export const metadata: Metadata = {
  title: "Template Builder",
  description: "Create a structured, accessible document template.",
};

export default function BuilderPage() {
  return <TemplateBuilder />;
}
