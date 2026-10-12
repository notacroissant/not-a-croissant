"use client";
import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { deviceSubscription, removeDevicePush } from "@/lib/devicePush";
import { IconLabel } from "@/components/ui/Icon";

/** One registration per device. No account-wide switch or artificial device limit. */
export default function PushToggle() {
  const { user, getToken } = useAuth();
  const [busy, setBusy] = useState(false), [active, setActive] = useState(false), [message, setMessage] = useState("");
  const [supported, setSupported] = useState(true), [needsInstall, setNeedsInstall] = useState(false);
  useEffect(() => {
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    setNeedsInstall(ios && !window.matchMedia("(display-mode: standalone)").matches && !(navigator as Navigator & { standalone?: boolean }).standalone);
    setSupported("serviceWorker" in navigator && "PushManager" in window && "Notification" in window);
    let alive = true;
    void deviceSubscription().then(sub => { if (alive) setActive(!!sub && sub.options.applicationServerKey !== null); });
    return () => { alive = false; };
  }, [user?.uid]);
  async function request(action: "register" | "test", subscription: PushSubscription) {
    const token = await getToken();
    if (!token) throw new Error("Vuelve a iniciar sesión.");
    const res = await fetch("/api/admin/push", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ action, subscription: subscription.toJSON(), device: /iPhone|iPad/.test(navigator.userAgent) ? "iPhone / iPad" : "Navegador" }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "No se pudo activar este dispositivo.");
  }
  async function enable() {
    setBusy(true); setMessage("");
    try {
      // Must happen directly from the tap, before any network await on iOS.
      if (await Notification.requestPermission() !== "granted") throw new Error("Permite las notificaciones de NOT en los ajustes del dispositivo.");
      const token = await getToken();
      const response = await fetch("/api/admin/push", { headers: { Authorization: `Bearer ${token}` } });
      const config = await response.json();
      if (!response.ok || !config.configured) throw new Error(config.error || "Los avisos móviles están pendientes de configuración.");
      const reg = await navigator.serviceWorker.register("/not-push-sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const previous = await reg.pushManager.getSubscription();
      if (previous) await previous.unsubscribe();
      const padded = config.publicKey.replace(/-/g, "+").replace(/_/g, "/");
      const bytes = Uint8Array.from(atob(padded), char => char.charCodeAt(0));
      const subscription = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
      try { await request("register", subscription); } catch (e) { await subscription.unsubscribe(); throw e; }
      setActive(true); setMessage("Avisos activados en este dispositivo. Pulsa «Enviar prueba» para comprobarlos.");
    } catch (e) { setMessage((e as Error).message); } finally { setBusy(false); }
  }
  async function test() {
    setBusy(true); setMessage("");
    try { const sub = await deviceSubscription(); if (!sub) throw new Error("Activa primero los avisos."); await request("test", sub); setMessage("Prueba enviada. Comprueba la notificación en este dispositivo."); }
    catch (e) { setMessage((e as Error).message); } finally { setBusy(false); }
  }
  async function disable() {
    setBusy(true);
    try { await removeDevicePush(await getToken()); setActive(false); setMessage("Avisos desactivados en este dispositivo."); }
    catch { setMessage("No se pudo desactivar. Inténtalo otra vez."); } finally { setBusy(false); }
  }
  return <div className="card" style={{ padding: 16, flex: "none" }}>
    <strong><IconLabel name="bell" size={16}>Avisos al móvil</IconLabel></strong>
    <p style={{ fontSize: 13, margin: "6px 0 12px", color: "var(--text-faint)" }}>Pedidos, comprobantes y mensajes de WhatsApp, incluso con NOT cerrado. Actívalos en cada uno de los tres dispositivos.</p>
    {needsInstall ? <p style={{ fontSize: 13 }}>En Safari: Compartir → Añadir a pantalla de inicio. Abre NOT desde ese icono, entra a tu cuenta y vuelve aquí para activar los avisos.</p> : !supported ? <p>Este navegador no admite notificaciones. Prueba Safari instalado en iPhone o Chrome en Android.</p> : <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      <button className="btn" disabled={busy} onClick={enable}>{busy ? "Procesando…" : active ? "Actualizar este dispositivo" : "Activar en este dispositivo"}</button>
      {active && <><button className="btn" disabled={busy} onClick={test}>Enviar prueba</button><button className="btn" disabled={busy} onClick={disable}>Desactivar</button></>}
    </div>}
    {message && <p role="status" style={{ fontSize: 13, marginBottom: 0 }}>{message}</p>}
  </div>;
}
