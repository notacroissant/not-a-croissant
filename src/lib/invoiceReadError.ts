/** Typed failures keep provider/configuration problems separate from image quality.
 * Never expose or log a provider's raw message, URL, document text or credentials. */
export type InvoiceReadCode = "disabled" | "credentials" | "service_disabled" | "billing_disabled" | "permission" | "quota" | "timeout" | "unavailable" | "invalid_file" | "provider_response" | "no_text" | "pdf_incomplete";
export class InvoiceReadError extends Error {
  constructor(public code: InvoiceReadCode, message: string, public providerStatus = 0, public providerReason = "") { super(message); this.name = "InvoiceReadError"; }
}
const reasons = new Set(["SERVICE_DISABLED", "BILLING_DISABLED", "CONSUMER_INVALID", "IAM_PERMISSION_DENIED", "ACCESS_TOKEN_SCOPE_INSUFFICIENT", "RATE_LIMIT_EXCEEDED", "QUOTA_EXCEEDED", "CREDENTIALS_MISSING", "API_KEY_INVALID"]);
type ProviderError = { code?: number; message?: string; status?: string; details?: { reason?: string }[] };
export function hasVisionError(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const e = value as ProviderError;
  return !!(e.code || e.message || (e.status && e.status !== "OK"));
}
export function visionFailure(value: unknown, httpStatus = 0): InvoiceReadError {
  const e = value && typeof value === "object" ? value as ProviderError : {};
  const reason = Array.isArray(e.details) ? e.details.map(d => d?.reason).find(r => r && reasons.has(r)) || "" : "";
  const message = typeof e.message === "string" ? e.message : "";
  const status = typeof e.code === "number" && Number.isInteger(e.code) && e.code > 0 && e.code < 600 ? e.code : httpStatus;
  const fail = (code: InvoiceReadCode, text: string) => new InvoiceReadError(code, text, status, reason);
  if (reason === "SERVICE_DISABLED" || /has not been used|service.*disabled|api.*disabled/i.test(message)) return fail("service_disabled", "La lectura automática necesita habilitar Google Cloud Vision en el proyecto. El documento se conserva para reintentar después de activar el lector.");
  if (reason === "BILLING_DISABLED" || /billing.*(?:disabled|enable|required)/i.test(message)) return fail("billing_disabled", "El servicio de lectura necesita revisar su facturación en Google Cloud. El documento se conserva para reintentar después.");
  if (status === 16 || status === 401 || e.status === "UNAUTHENTICATED" || reason === "CREDENTIALS_MISSING" || reason === "API_KEY_INVALID") return fail("credentials", "El lector no pudo autenticarse con Google Cloud. Hay que revisar la configuración del servicio; el documento se conserva.");
  if (status === 8 || status === 429 || e.status === "RESOURCE_EXHAUSTED" || reason === "QUOTA_EXCEEDED" || reason === "RATE_LIMIT_EXCEEDED") return fail("quota", "El servicio de lectura alcanzó su límite de uso. Reintenta más tarde; el documento se conserva.");
  if (status === 7 || status === 403 || e.status === "PERMISSION_DENIED") return fail("permission", "Google Cloud no permite al lector acceder al servicio. Hay que revisar sus permisos y configuración; el documento se conserva.");
  if (status === 4 || status === 408 || status === 504 || e.status === "DEADLINE_EXCEEDED") return fail("timeout", "El servicio de lectura tardó demasiado en responder. Puedes reintentar con el mismo documento.");
  if (status === 14 || status === 13 || status >= 500 || e.status === "UNAVAILABLE" || e.status === "INTERNAL") return fail("unavailable", "El servicio de lectura no está disponible temporalmente. Puedes reintentar con el mismo documento.");
  if (status === 3 || status === 400 || e.status === "INVALID_ARGUMENT") return fail("invalid_file", "El lector no pudo procesar el formato del archivo. Prueba exportarlo como JPG o como PDF sin contraseña; el archivo subido se conserva.");
  return fail("provider_response", "El servicio no devolvió un resultado válido de lectura. Reintenta con el mismo documento.");
}
export function invoiceFailureDiagnostic(error: unknown) {
  if (error instanceof InvoiceReadError) return { code: error.code, providerStatus: error.providerStatus, providerReason: error.providerReason };
  const e = error && typeof error === "object" ? error as { code?: unknown; status?: unknown } : {};
  const numeric = typeof e.code === "number" ? e.code : typeof e.status === "number" ? e.status : 0;
  const code = typeof e.code === "string" && ["CONTENT_DOWNLOAD_MISMATCH", "ECONNRESET", "ETIMEDOUT", "ENOENT", "storage/object-not-found", "storage/no-download-token", "storage/unauthorized"].includes(e.code) ? e.code : "unexpected";
  return { code, providerStatus: Number.isInteger(numeric) && numeric >= 0 && numeric < 600 ? numeric : 0, providerReason: "" };
}
