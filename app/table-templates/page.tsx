import type { Metadata } from "next";
import PremadeTemplateLibrary from "../components/premade-template-library";

export const metadata: Metadata = {
  title: "Table Templates",
  description: "Choose a ready-made table template.",
};

export default function Page() {
  return <PremadeTemplateLibrary category="table" />;
}
