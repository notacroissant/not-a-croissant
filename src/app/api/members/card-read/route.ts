import { checkShopper } from '@/lib/botProtection';
import { clientIp, rateLimit, tooManyRequests } from '@/lib/rateLimit';
import { readSocioBody, socioImage } from '@/lib/socioImageServer';
import { emptySocioCard, parseSocioCard } from '@/lib/socioCard';
import { readInvoiceDocument } from '@/lib/invoiceOcr';
import { MemberError } from '@/lib/membersServer';
export const runtime = 'nodejs';
export const maxDuration = 60;
export async function POST(req: Request) {
  const blocked = await checkShopper(); if (blocked) return blocked;
  const ip = await rateLimit(`socio-read:${clientIp(req)}`, 8, 60 * 60 * 1000);
  if (!ip.ok) return tooManyRequests(ip.retryAfterSec);
  try {
    const b = await readSocioBody(req), image = await socioImage(b.image);
    // Public OCR has its own global cost ceiling, independent of IP rotation.
    const budget = await rateLimit('socio-read:daily-budget', 150, 24 * 60 * 60 * 1000);
    if (!budget.ok) return Response.json({ fields: emptySocioCard(), read: false }, { headers: { 'Cache-Control': 'no-store' } });
    let fields = emptySocioCard(), read = false;
    try { fields = parseSocioCard(await readInvoiceDocument(image, 'image/jpeg')); read = Boolean(fields.name || fields.club || fields.memberCode); } catch { /* Manual entry remains available; no source image/text in logs. */ }
    // No photo, OCR text, account or membership is persisted by this endpoint.
    return Response.json({ fields, read }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return Response.json({ error: e instanceof MemberError ? e.message : 'No se pudo leer la imagen.' }, { status: e instanceof MemberError ? e.status : 503 });
  }
}
