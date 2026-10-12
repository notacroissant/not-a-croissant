"use client";
export async function deviceSubscription() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  const registration = await navigator.serviceWorker.getRegistration("/");
  return registration?.pushManager ? registration.pushManager.getSubscription() : null;
}
export async function removeDevicePush(token: string | null) {
  const subscription = await deviceSubscription();
  if (!subscription) return;
  if (token) await fetch("/api/admin/push", { method: "DELETE", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ subscription: subscription.toJSON() }) }).catch(() => {});
  await subscription.unsubscribe();
}
