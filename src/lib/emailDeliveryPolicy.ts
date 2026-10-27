/** Shared retry policy: provider keys are never reused after an uncertain window. */
export const EMAIL_RETRY_WINDOW_MS = 23 * 3_600_000;
export function emailRetryAllowed(data: { providerId?: string | null; permanentFailure?: boolean; status: string; mayHaveBeenSent?: boolean; firstAttemptAt?: number }, now = Date.now()): boolean {
  if (data.providerId || data.permanentFailure || ["sent", "delivered", "disabled", "suppressed"].includes(data.status)) return false;
  return !((data.mayHaveBeenSent || ["unknown", "sending"].includes(data.status)) && data.firstAttemptAt && now - data.firstAttemptAt >= EMAIL_RETRY_WINDOW_MS);
}
