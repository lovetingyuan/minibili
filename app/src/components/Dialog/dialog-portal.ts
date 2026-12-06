import type { ReactNode } from "react";

import type { DialogPortalEntry } from "./Dialog.types";

const listeners = new Set<() => void>();

let entries: readonly DialogPortalEntry[] = [];
let nextDialogId = 0;

function emitChange() {
  listeners.forEach((listener) => listener());
}

export function allocateDialogId() {
  nextDialogId += 1;
  return nextDialogId;
}

export function upsertDialogPortal(id: number, node: ReactNode) {
  const index = entries.findIndex((entry) => entry.id === id);
  if (index === -1) {
    entries = [...entries, { id, node }];
  } else {
    entries = entries.map((entry) => (entry.id === id ? { id, node } : entry));
  }
  emitChange();
}

export function removeDialogPortal(id: number) {
  if (!entries.some((entry) => entry.id === id)) {
    return;
  }
  entries = entries.filter((entry) => entry.id !== id);
  emitChange();
}

export const dialogPortalStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getSnapshot() {
    return entries;
  },
};
