import type { Metadata } from "next";
import AdminConsole from "../components/org/admin-console";

export const metadata: Metadata = {
  title: "Organization Admin",
  description: "Manage your organization's units, members, invitations, limits, shared items and activity.",
  robots: { index: false },
};

/** The admin console. Works only in a synced build with organizations on; otherwise it says so. */
export default function AdminPage() {
  return (
    <main className="workspace-page information-page" id="main-content" tabIndex={-1}>
      <p className="eyebrow">ORGANIZATION</p>
      <h1>Admin</h1>
      <AdminConsole />
    </main>
  );
}
