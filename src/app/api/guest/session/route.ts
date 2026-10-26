import { contactErrors } from "@/lib/checkoutContact";
import { checkShopper } from "@/lib/botProtection";
import { NextResponse } from "next/server";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/rateLimit";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { guestContact, guestHash, startGuest } from "@/lib/guest";
export const runtime = "nodejs";
export async function POST(req: Request) {
  const blocked = await checkShopper();
  if (blocked) return blocked;
  const ip = await rateLimit(`guest-session:${clientIp(req)}`, 10, 3_600_000);
  if (!ip.ok) return tooManyRequests(ip.retryAfterSec);
  const body = await req.json().catch(() => null);
  const contact = guestContact(body);
  if (!contact) return NextResponse.json({ error: "Revisa tu nombre, correo y teléfono.", field: contactErrors(body)[0] }, { status: 400 });
  const email = await rateLimit(`guest-contact:${guestHash(contact.email)}`, 6, 3_600_000);
  if (!email.ok) return tooManyRequests(email.retryAfterSec);
  const caller = await verifyBearer(req.headers.get("authorization"));
  if (caller && caller.guest !== true) return NextResponse.json({ error: "Ya tienes una sesión iniciada. Continúa con tu cuenta." }, { status: 409 });
  if ((await adminDb().doc("config/store").get()).data()?.preordersOpen === false) return NextResponse.json({ error: "La tienda está cerrada por el momento." }, { status: 409 });
  try { return NextResponse.json(await startGuest(contact, caller?.guest === true ? caller.uid : undefined), { headers: { "Cache-Control": "no-store" } }); }
  catch { return NextResponse.json({ error: "No se pudo iniciar tu compra. Inténtalo de nuevo." }, { status: 503 }); }
}
