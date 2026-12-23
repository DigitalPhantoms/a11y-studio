import type { Metadata } from "next";
import PremadeTemplateLibrary from "../components/premade-template-library";

export const metadata: Metadata = {
  title: "Document Templates",
  description: "Choose a ready-made document template.",
};

export default function Page() {
  return <PremadeTemplateLibrary category="document" />;
}
