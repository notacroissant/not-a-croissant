"use client";

import { useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import type { Locale } from "@/lib/i18n";
import styles from "./SmsConsent.module.css";

type Preference = { checked: boolean; available: boolean };
const pending = new Map<string, Promise<Preference>>();

// Preserve the order of requests when the basket is emptied during a save.
function preference(user: User, method: "POST" | "DELETE" | "GET", locale?: Locale) {
  const run = async () => {
    const token = await user.getIdToken();
    const response = await fetch("/api/cart-reminder", {
      method, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      keepalive: method === "DELETE", cache: "no-store",
      body: method === "POST" ? JSON.stringify({ consent: true, locale }) : undefined,
    });
    if (!response.ok) throw new Error("Preference unavailable");
    return await response.json() as Preference;
  };
  const request = (pending.get(user.uid) ?? Promise.resolve()).then(run, run);
  pending.set(user.uid, request);
  const done = () => { if (pending.get(user.uid) === request) pending.delete(user.uid); };
  void request.then(done, done);
  return request;
}

export function CancelEmptyCartReminder() {
  const { user, isGuest } = useAuth();
  const { hydrated, hasItems } = useCart();
  const previous = useRef<string | null>(null);
  useEffect(() => {
    if (!hydrated) return;
    if (!hasItems && user?.emailVerified && !isGuest && previous.current === user.uid) {
      void preference(user, "DELETE").catch(() => {});
    }
    previous.current = hasItems && user ? user.uid : null;
  }, [hydrated, hasItems, user, isGuest]);
  return null;
}

export default function CartReminder({ user, locale }: { user: User; locale: Locale }) {
  const [state, setState] = useState<Preference | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const en = locale === "en";
  useEffect(() => {
    let active = true;
    void preference(user, "GET").then(data => { if (active) setState(data); }).catch(() => {});
    return () => { active = false; };
  }, [user]);

  async function change(checked: boolean) {
    setSaving(true);
    setError(false);
    try {
      const next = await preference(user, checked ? "POST" : "DELETE", locale);
      if (next.checked !== checked) throw new Error("Unavailable");
      setState(next);
    } catch { setError(true); }
    finally { setSaving(false); }
  }

  if (!state?.available) return null;
  return <div className={styles.consent}>
    <label className={styles.checkbox}>
      <input type="checkbox" autoComplete="off" checked={state.checked} disabled={saving} onChange={e => void change(e.target.checked)} />
      <strong className={styles.title}>{en ? "Remind me about this cart by email" : "Recordarme este carrito por correo"}</strong>
      <span className={styles.disclosure}>{en
        ? "One email in 24 hours if you haven’t ordered. Uncheck to cancel. This won’t subscribe you to the newsletter."
        : "Un solo correo en 24 horas si no haces el pedido. Desmarca para cancelar. No te suscribe al boletín."}</span>
    </label>
    {saving && <p role="status">{en ? "Saving…" : "Guardando…"}</p>}
    {error && <p role="alert">{en ? "We couldn’t confirm the change. Try again." : "No pudimos confirmar el cambio. Inténtalo de nuevo."}</p>}
  </div>;
}
