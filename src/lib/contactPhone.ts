/** Contact phone format only; this does not verify ownership or opt into messages. */
export function validContactPhone(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const input = value.trim();
  if (input.length > 40) return false;
  const raw = input.replace(/\s*(?:ext\.?|x|#)\s*\d{1,6}$/i, "").trim();
  if (!raw || raw.length > 40 || !/^\+?[\d\s().-]+$/.test(raw)) return false;
  const digits = raw.replace(/\D/g, "");
  if (raw.startsWith("+")) return /^[1-9]\d{7,14}$/.test(digits);
  if (raw.startsWith("00")) return /^00[1-9]\d{7,14}$/.test(digits);
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(digits) || /^1[2-9]\d{2}[2-9]\d{6}$/.test(digits);
}
