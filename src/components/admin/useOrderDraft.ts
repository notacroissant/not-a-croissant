"use client";
import { useState } from "react";

/** Follow live data while untouched; keep an edited draft until the user resolves a conflict. */
export function useOrderDraft<T>(remote: T, equal: (a: T, b: T) => boolean = Object.is) {
  const [draft, setDraft] = useState({ base: remote, value: remote });
  const dirty = !equal(draft.value, draft.base);
  const remoteChanged = !equal(remote, draft.base);
  const acknowledged = equal(remote, draft.value);
  if (remoteChanged && (!dirty || acknowledged)) setDraft({ base: remote, value: remote });
  return {
    value: dirty && !acknowledged ? draft.value : remote,
    dirty: dirty && !acknowledged,
    conflict: dirty && remoteChanged && !acknowledged,
    setValue: (value: T) => setDraft(previous => ({ base: equal(previous.value, previous.base) ? remote : previous.base, value })),
    useRemote: () => setDraft({ base: remote, value: remote }),
    keepDraft: () => setDraft(previous => ({ ...previous, base: remote })),
  };
}
