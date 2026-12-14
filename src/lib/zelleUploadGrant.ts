/** Browser-only caller for one immutable, server-authorized receipt upload. */
export async function requestZelleUploadGrant(orderId: string, token: string, extension: string): Promise<string> {
  const response = await fetch("/api/orders/zelle-upload-grant", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ orderId, extension }),
    cache: "no-store",
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || typeof body.path !== "string") {
    throw new Error(body.error || "No se pudo autorizar la carga del comprobante.");
  }
  return body.path;
}
