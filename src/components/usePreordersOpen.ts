"use client";

import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase/client";

/** Live "are pre-orders open?" flag from Firestore `config/store` (defaults to open). */
export function usePreordersOpen(): boolean {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, "config", "store"),
      (snap) => setOpen(snap.exists() ? snap.data()?.preordersOpen !== false : true),
      () => setOpen(true)
    );
    return unsub;
  }, []);
  return open;
}
