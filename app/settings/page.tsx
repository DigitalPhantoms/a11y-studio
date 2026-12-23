import type { Metadata } from "next";
import SettingsPanel from "../components/settings-panel";

export const metadata: Metadata = {
  title: "Settings",
  description: "Where your work is saved, your account, and how to download or remove your data.",
};

export default function SettingsPage() {
  return (
    <main className="workspace-page information-page" id="main-content" tabIndex={-1}>
      <p className="eyebrow">YOUR WORK AND YOUR DATA</p>
      <h1>Settings</h1>
      <SettingsPanel />
    </main>
  );
}
