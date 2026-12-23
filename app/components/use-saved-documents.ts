"use client";

import { useMemo, useSyncExternalStore } from "react";
import {
  getDocumentsSnapshot,
  serverDocumentsSnapshot,
  subscribeDocuments,
  type SavedDocumentsState,
} from "../lib/saved-documents";

export function useSavedDocuments() {
  const snapshot = useSyncExternalStore(
    subscribeDocuments,
    getDocumentsSnapshot,
    () => serverDocumentsSnapshot,
  );
  return useMemo(() => JSON.parse(snapshot) as SavedDocumentsState, [snapshot]);
}