"use client";

import Link from "next/link";
import { useEffect, useSyncExternalStore } from "react";
import { getCacheStatus, subscribeCacheStatus } from "../lib/platform/local-cache";
import {
  getPlatformSnapshot,
  getServerPlatformSnapshot,
  startPlatform,
  subscribePlatform,
} from "../lib/platform/runtime";

const serverCacheStatus = { ready: false, backend: "pending", persistFailed: false } as const;

/** The browser copy's state: loaded yet, where it lives, and whether the last save failed. */
export function useCacheStatus() {
  return useSyncExternalStore(subscribeCacheStatus, getCacheStatus, () => serverCacheStatus);
}

/**
 * Starts the configured backend once the page is interactive. In local mode
 * (the default) that does nothing. Shows a notice on every page if the
 * browser refused to save the visitor's work (usually because it is full).
 */
export default function PlatformProvider() {
  useEffect(() => {
    startPlatform();
  }, []);
  const { persistFailed } = useCacheStatus();
  if (!persistFailed) return null;
  return (
    <aside className="storage-notice" aria-label="Storage problem">
      <p role="alert">
        This browser couldn’t save your latest changes, most likely because it has run out of
        space for this site. They are kept only until you close this tab.{" "}
        <Link href="/settings#storage">Download a backup or free up space</Link>.
      </p>
    </aside>
  );
}

/** The current mode, session and sync status. */
export function usePlatform() {
  return useSyncExternalStore(subscribePlatform, getPlatformSnapshot, getServerPlatformSnapshot);
}
