import type { Metadata } from "next";
import SharedWithMe from "../components/org/shared-with-me";

export const metadata: Metadata = {
  title: "Shared with Me",
  description: "Templates and documents people in your organization shared with you.",
  robots: { index: false },
};

export default function SharedPage() {
  return (
    <main className="workspace-page information-page" id="main-content" tabIndex={-1}>
      <p className="eyebrow">ORGANIZATION</p>
      <h1>Shared with Me</h1>
      <SharedWithMe />
    </main>
  );
}
