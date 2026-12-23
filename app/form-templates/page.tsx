import type { Metadata } from "next";
import PremadeTemplateLibrary from "../components/premade-template-library";

export const metadata: Metadata = {
  title: "Form Templates",
  description: "Choose a ready-made form template.",
};

export default function Page() {
  return <PremadeTemplateLibrary category="form" />;
}
