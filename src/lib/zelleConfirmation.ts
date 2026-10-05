import type { Order } from "./types";

/** Receipt acceptance authorizes preparation, never settles the bank payment. */
export function zelleConfirmationSignature(o: Order): string {
  return JSON.stringify([o.checkoutMode, o.paymentMethod, o.totalCents, o.balanceDueCents || 0,
    o.fulfillment, o.confirmedDate || null, o.confirmedTimeSlot || o.timeSlot || null,
    o.zelleProofSha256 || null, o.zelleProofAmountCents ?? null,
    [...(o.items || [])].map(i => [i.productId, i.unit, i.qty]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))]);
}

export function zelleOrderConfirmed(o: Order): boolean {
  return o.checkoutMode === "zelle-link" && o.paymentMethod === "zelle" &&
    !o.cancelledAt && !["refunded", "failed"].includes(o.paymentStatus) &&
    !!o.confirmedDate && !!o.zelleProofUrl && !!o.zelleProofSha256 &&
    !!o.zelleOrderConfirmedAt && !o.zelleProofWarnings?.length && !o.zelleProofTipReview &&
    typeof o.zelleProofAmountCents === "number" && o.zelleProofAmountCents >= o.totalCents &&
    o.zelleOrderConfirmedSignature === zelleConfirmationSignature(o);
}

const normalized = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Match the complete order code, never a bank confirmation number or a substring. */
export function receiptMatchesOrder(text: string, orderNum: string): boolean {
  const parts = orderNum.toUpperCase().match(/[A-Z0-9]+/g);
  if (!parts || parts.join("").length < 6) return false;
  const pattern = parts.join("[\\s\\-–—]*");
  return new RegExp(`(?:^|[^A-Z0-9])${pattern}(?=$|[^A-Z0-9])`, "i").test(text);
}

/** Accept an exact contact or the full configured name after a recipient label. */
export function receiptMatchesRecipient(text: string, recipient: string, name: string): boolean {
  const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const label = /^(?:(?:you\s+)?(?:sent|paid)\s+(?:\$[\d,.]+\s+)?to|to|recipient(?:\s+name)?|para|a|destinatario|beneficiario)\b\s*[:\-]?\s*/i;
  const nextField = /^(?:from|de|amount|monto|importe|date|fecha|memo|note|concepto|confirmation|transaction|status)\b/i;
  const recipientLines: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!label.test(lines[i])) continue;
    const value = lines[i].replace(label, "").trim();
    if (value) recipientLines.push(value);
    for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
      if (nextField.test(lines[j]) || label.test(lines[j])) break;
      recipientLines.push(lines[j]);
    }
  }
  // A matching sender is not evidence that NOT received the payment.
  const recipientText = recipientLines.join("\n");
  const contact = recipient.trim().toLowerCase();
  if (contact.includes("@")) {
    const emails: string[] = recipientText.toLowerCase().match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || [];
    if (emails.includes(contact)) return true;
  } else {
    const phone = contact.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
    const phones = recipientText.match(/(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}/g) || [];
    if (phone.length === 10 && phones.some(p => p.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "") === phone)) return true;
  }
  const expected = normalized(name);
  if (expected.length < 6 || expected.split(" ").length < 2) return false;
  return recipientLines.some(line => normalized(line) === expected);
}

export function receiptReference(text: string): string | null {
  const match = /(?:confirmation|transaction|confirmaci[oó]n|transacci[oó]n|referencia)\s*(?:number|n[uú]mero|no\.?|id|code|c[oó]digo|#)?\s*[:#\-]?\s*([a-z0-9][a-z0-9-]{5,63})\b/i.exec(text);
  const ref = match?.[1].replace(/-/g, "").toUpperCase() || "";
  return /\d/.test(ref) && ref.length >= 6 ? ref : null;
}

function day(year: number, month: number, date: number): number | null {
  const d = Date.UTC(year, month - 1, date);
  const parsed = new Date(d);
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === date ? d : null;
}

/** Missing/old/future dates are exceptions for staff, not guesses by the OCR. */
export function receiptDateIsCurrent(text: string, createdAt: number, now: number): boolean {
  let value: number | null = null;
  const iso = /\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/.exec(text);
  const us = /\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/.exec(text);
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const named = /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{1,2}),?\s+(20\d{2})\b/i.exec(text);
  if (iso) value = day(+iso[1], +iso[2], +iso[3]);
  else if (us) value = day(+us[3], +us[1], +us[2]);
  else if (named) value = day(+named[3], months.indexOf(named[1].slice(0, 3).toLowerCase()) + 1, +named[2]);
  const oneDay = 86_400_000;
  return value !== null && Number.isFinite(createdAt) && value >= Math.floor(createdAt / oneDay) * oneDay - oneDay && value <= Math.floor(now / oneDay) * oneDay + oneDay;
}
