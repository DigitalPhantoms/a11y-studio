import type { Metadata } from "next";
import AuthCallback from "../../components/auth-callback";

export const metadata: Metadata = {
  title: "Signing In",
  robots: { index: false },
};

/** Where the identity provider sends the browser back after sign-in. */
export default function AuthCallbackPage() {
  return (
    <main className="workspace-page information-page" id="main-content" tabIndex={-1}>
      <h1>Signing In</h1>
      <AuthCallback />
    </main>
  );
}
