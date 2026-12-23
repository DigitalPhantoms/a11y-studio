"use client";

import { useSyncExternalStore } from "react";

/** Also read by the script in app/layout.tsx, which picks the theme the same way before the first paint. */
const THEME_STORAGE_KEY = "a11y-studio-theme";
const THEME_CHANGE_EVENT = "a11y-studio-theme-change";

type Theme = "light" | "dark";

/** The visitor's saved choice, or null if they haven't made one (or storage is blocked). */
function savedTheme(): Theme | null {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return saved === "light" || saved === "dark" ? saved : null;
  } catch {
    return null;
  }
}

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
}

function subscribeToTheme(onChange: () => void) {
  const deviceIsLight = window.matchMedia("(prefers-color-scheme: light)");
  const deviceTheme = (): Theme => (deviceIsLight.matches ? "light" : "dark");
  // The device setting changed: follow it, unless the visitor has chosen a theme here.
  const onDeviceChange = () => {
    if (!savedTheme()) applyTheme(deviceTheme());
  };
  // The choice was changed in another tab. The key is null when storage was cleared.
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY || event.key === null) applyTheme(savedTheme() ?? deviceTheme());
  };
  deviceIsLight.addEventListener("change", onDeviceChange);
  window.addEventListener(THEME_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  // The device setting may have changed while the page was loading.
  onDeviceChange();
  return () => {
    deviceIsLight.removeEventListener("change", onDeviceChange);
    window.removeEventListener(THEME_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

const getTheme = (): Theme =>
  document.documentElement.dataset.theme === "light" ? "light" : "dark";

/**
 * Switches between the light and dark themes. The app follows the device until
 * this is used; from then on the choice is saved in this browser and wins
 * (ATAG 2.0 A.3.6.3).
 */
export default function ThemeToggle() {
  const theme = useSyncExternalStore(subscribeToTheme, getTheme, (): Theme => "dark");
  const next: Theme = theme === "dark" ? "light" : "dark";

  function toggleTheme() {
    applyTheme(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch (error) {
      console.error("Unable to save the selected color theme.", error);
    }
  }

  return (
    <button
      aria-label={`Switch to ${next} mode`}
      className="theme-toggle"
      onClick={toggleTheme}
      title={`Switch to ${next} mode`}
      type="button"
    >
      {/* CSS shows one of these, so the right icon is there before the page is interactive. */}
      <span aria-hidden="true" className="theme-toggle-sun">☼</span>
      <span aria-hidden="true" className="theme-toggle-moon">☾</span>
    </button>
  );
}
