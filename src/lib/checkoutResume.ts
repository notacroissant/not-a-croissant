/** Persist an order reference, never payment secrets, across checkout reloads. */
export function checkoutResumeTarget(search: string): string | null {
  const id = new URLSearchParams(search).get("resumeOrder");
  return id && /^[a-zA-Z0-9_-]{1,128}$/.test(id) ? `/app/pay?order=${encodeURIComponent(id)}` : null;
}

export function rememberCheckoutLocation(orderId: string): void {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(orderId)) return;
  const url = new URL(window.location.href);
  url.searchParams.set("resumeOrder", orderId);
  window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
}
