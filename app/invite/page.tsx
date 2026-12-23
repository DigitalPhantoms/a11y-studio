import type { Metadata } from "next";
import InviteAccept from "../components/org/invite-accept";

export const metadata: Metadata = {
  title: "Join an Organization",
  robots: { index: false },
};

/** Where invitation links lead (/invite#<code>). */
export default function InvitePage() {
  return (
    <main className="workspace-page information-page" id="main-content" tabIndex={-1}>
      <h1>Join an Organization</h1>
      <InviteAccept />
    </main>
  );
}
