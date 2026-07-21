"use client";

import { getMessaging, getToken, isSupported, onMessage, type MessagePayload } from "firebase/messaging";
import { firebaseApp } from "./client";

const VAPID_KEY = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY || "";

/** True when the Web Push VAPID key is configured. */
export function pushConfigured(): boolean {
  return VAPID_KEY.length > 0;
}

async function registerSw(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  // Pass the (public) Firebase config to the SW via query string so it stays in
  // sync with the app's env.
  const cfg: Record<string, string> = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "",
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || "",
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "",
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || "",
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || "",
  };
  const url = "/firebase-messaging-sw.js?" + new URLSearchParams(cfg).toString();
  return navigator.serviceWorker.register(url, { scope: "/" });
}

/** Request permission and return the FCM token (throws a friendly error otherwise). */
export async function enablePush(): Promise<string> {
  if (!VAPID_KEY) throw new Error("Falta configurar la clave VAPID (NEXT_PUBLIC_FIREBASE_VAPID_KEY).");
  if (!(await isSupported())) {
    throw new Error("Este navegador no soporta notificaciones. En iPhone, agregá la web a la pantalla de inicio primero.");
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Permiso de notificaciones denegado.");
  const reg = await registerSw();
  if (!reg) throw new Error("No se pudo registrar el service worker.");
  const messaging = getMessaging(firebaseApp);
  const token = await getToken(messaging, { vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
  if (!token) throw new Error("No se pudo obtener el token de notificaciones.");
  return token;
}

/** Subscribe to foreground messages (returns an unsubscribe fn). */
export async function onForegroundMessage(cb: (p: MessagePayload) => void): Promise<() => void> {
  if (!(await isSupported())) return () => {};
  return onMessage(getMessaging(firebaseApp), cb);
}
