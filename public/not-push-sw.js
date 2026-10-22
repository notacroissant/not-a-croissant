/* Native Web Push: works on iPhone Home Screen apps without loading Firebase. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("push", event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { /* An invalid push payload falls back to the generic notification. */ }
  const path = typeof payload.url === "string" && /^\/app\/admin(?:[?#]|$)/.test(payload.url) && !/[\\\r\n]/.test(payload.url) ? payload.url : "/app/admin";
  event.waitUntil(self.registration.showNotification(payload.title || "Not a Croissant", {
    body: payload.body || "Tienes una actualización en NOT.", icon: "/icon-192.png", badge: "/icon-192.png", tag: payload.tag, data: { url: path },
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/app/admin", self.location.origin);
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async clients => {
    for (const client of clients) {
      if (new URL(client.url).origin === url.origin && "navigate" in client) { await client.navigate(url.href); return client.focus(); }
    }
    return self.clients.openWindow(url.href);
  }));
});
