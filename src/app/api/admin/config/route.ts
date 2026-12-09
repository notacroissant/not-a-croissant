import { NextResponse } from "next/server";
import { esImagenDeCasa } from "@/lib/imageHost";
import { invoiceDaysFrom } from "@/lib/invoice";
import { adminDb, verifyStaff } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";

import { deliverySchedule, schedulePatchError } from '@/lib/serviceSchedule';
import { coverageConfig, deliveryCoveragePatchError } from "@/lib/deliveryArea";
import { normalizarBloqueadas } from "@/lib/agenda";

export const runtime = "nodejs";

/** Plain-Spanish name for each setting, so the audit line reads like a sentence. */
const CONFIG_LABELS: Record<string, string> = {
  preordersOpen: "abrir/cerrar tienda",
  closedMessage: "mensaje de tienda cerrada",
  zelleRecipient: "datos de Zelle",
  zelleName: "datos de Zelle",
  pickupPoints: "puntos de retiro",
  maxDozensPerDay: "tope de docenas",
  blockedDates: "días cerrados",
  deliveryFeeCents: "costo de envío",
  deliveryDays: "días de reparto",
  deliveryExceptions: "excepciones de reparto",
  deliveryWindowStart: "franja de reparto",
  deliveryWindowEnd: "franja de reparto",
  deliveryBoroughs: "zonas de reparto",
  cardFeePct: "recargo por tarjeta",
  heroUrl: "fotos de la página",
  storyUrl: "fotos de la página",
  processUrl: "fotos de la página",
  gallery: "fotos de la página",
};

/** Admin toggles store config (currently: whether pre-orders are open). */
export async function POST(req: Request) {
  // Editors own the site's LOOK (the landing photos); everything that touches
  // money, capacity or whether the store is open stays with the owner.
  const staff = await verifyStaff(req.headers.get("authorization"), ["admin", "editor"]);
  if (!staff?.decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const { decoded, role } = staff;
  const isAdmin = role === "admin";

  let body: {
    preordersOpen?: boolean;
    closedMessage?: string;
    zelleRecipient?: string;
    zelleName?: string;
    pickupPoints?: unknown;
    maxDozensPerDay?: unknown;
    blockedDates?: unknown;
    deliveryFeeCents?: unknown;
    deliveryDays?: unknown;
    deliveryExceptions?: unknown;
    deliveryWindowStart?: unknown;
    deliveryWindowEnd?: unknown;
    deliveryBoroughs?: unknown;
    cardFeePct?: unknown;
    invoiceDaysUntilDue?: unknown;
    heroUrl?: unknown;
    storyUrl?: unknown;
    processUrl?: unknown;
    gallery?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: 'Configuración inválida' }, { status: 400 });
  const scheduleError = schedulePatchError(body) ?? deliveryCoveragePatchError(body);
  if (isAdmin && scheduleError) return NextResponse.json({ error: scheduleError }, { status: 400 });
  const update: Record<string, unknown> = { updatedAt: Date.now() };
  if (isAdmin && body.deliveryDays !== undefined) update.deliveryDays = deliverySchedule(body).deliveryDays;
  if (isAdmin && body.deliveryExceptions !== undefined) update.deliveryExceptions = deliverySchedule(body).deliveryExceptions;
  if (isAdmin && body.deliveryBoroughs !== undefined) update.deliveryBoroughs = coverageConfig(body).deliveryBoroughs;
  if (isAdmin && body.deliveryWindowStart !== undefined && body.deliveryWindowEnd !== undefined) {
    update.deliveryWindowStart = body.deliveryWindowStart;
    update.deliveryWindowEnd = body.deliveryWindowEnd;
  }
  if (typeof body.preordersOpen === "boolean" && isAdmin) update.preordersOpen = body.preordersOpen;
  if (typeof body.closedMessage === "string" && isAdmin) update.closedMessage = body.closedMessage.trim().slice(0, 300);
  if (typeof body.zelleRecipient === "string" && isAdmin) update.zelleRecipient = body.zelleRecipient.trim();
  if (typeof body.zelleName === "string" && isAdmin) update.zelleName = body.zelleName.trim();
  if (Array.isArray(body.pickupPoints) && isAdmin) {
    update.pickupPoints = body.pickupPoints.map((p) => String(p).trim()).filter(Boolean).slice(0, 20);
  }
  if (body.maxDozensPerDay !== undefined && isAdmin) {
    const n = Math.floor(Number(body.maxDozensPerDay));
    update.maxDozensPerDay = Number.isFinite(n) && n > 0 ? n : 0; // 0 = sin límite
  }
  // Los días que el obrador no hornea. Sólo el dueño: cerrar un día es dejar
  // de vender ese día, y eso no lo decide quien edita las fotos.
  if (body.blockedDates !== undefined && isAdmin) {
    update.blockedDates = normalizarBloqueadas(body.blockedDates);
  }
  if (body.deliveryFeeCents !== undefined && isAdmin) {
    const n = Math.floor(Number(body.deliveryFeeCents));
    update.deliveryFeeCents = Number.isFinite(n) && n >= 0 ? n : 0; // 0 = envío gratis
  }
  // El plazo de pago de las facturas. Lo tenía el panel, lo mandaba, y esta
  // ruta no lo aceptaba: se descartaba en silencio y las facturas salían
  // siempre con el plazo por defecto. No es un agujero, es el panel mintiendo.
  if (body.invoiceDaysUntilDue !== undefined && isAdmin) {
    update.invoiceDaysUntilDue = invoiceDaysFrom(body.invoiceDaysUntilDue);
  }
  if (body.cardFeePct !== undefined && isAdmin) {
    const n = Number(body.cardFeePct);
    update.cardFeePct = Number.isFinite(n) && n > 0 ? Math.min(10, n) : 0; // 0 = sin recargo
  }
  // Landing-page media (uploaded from the admin).
  //
  // Sólo enlaces de NUESTRO Storage. Se guardaba cualquier cadena, así que
  // quien edita la página podía apuntar la portada a un servidor ajeno: cada
  // visitante pediría esa imagen —dejando su IP en un sitio de otro— y el dueño
  // de ese servidor decide qué se ve en la portada, y cuándo cambiarlo.
  for (const k of ["heroUrl", "storyUrl", "processUrl"] as const) {
    if (typeof body[k] === "string") {
      const url = String(body[k]).trim().slice(0, 500);
      if (url && !esImagenDeCasa(url)) {
        return NextResponse.json({ error: "Esa foto no está subida a la tienda. Súbela desde aquí." }, { status: 400 });
      }
      update[k] = url;
    }
  }
  if (Array.isArray(body.gallery)) {
    const fotos = body.gallery.map((u) => String(u).trim()).filter(Boolean).slice(0, 8);
    if (fotos.some((u) => !esImagenDeCasa(u))) {
      return NextResponse.json({ error: "Alguna foto de la galería no está subida a la tienda." }, { status: 400 });
    }
    update.gallery = fotos;
  }

  // Snapshot the money-related settings BEFORE writing, so the audit entry can
  // show the old → new pair (e.g. which Zelle account the payments used to go to).
  const ref = adminDb().doc("config/store");
  const prev = ((await ref.get()).data() ?? {}) as Record<string, unknown>;
  // Replace the exception map as a whole: removing a date must remove its override.
  await ref.set(update, { mergeFields: Object.keys(update) });

  // Name what changed, de-duped (Zelle and the photos are several keys each).
  const changed = Object.keys(update).filter((k) => k !== "updatedAt");
  const labels: string[] = [];
  for (const k of changed) {
    // The store toggle is worth spelling out which way it went, and the Zelle
    // recipient (where ALL the customers' money goes) names the new value.
    const label =
      k === "preordersOpen"
        ? update.preordersOpen
          ? "tienda abierta"
          : "tienda cerrada"
        : k === "zelleRecipient"
          ? `datos de Zelle → ${String(update.zelleRecipient).slice(0, 60) || "(vacío)"}`
          : CONFIG_LABELS[k];
    if (label && !labels.includes(label)) labels.push(label);
  }
  // Keep the detail readable: trim long strings, count list items.
  const values: Record<string, unknown> = {};
  for (const k of changed) {
    const v = update[k];
    values[k] = Array.isArray(v) ? v.length : typeof v === "string" ? v.slice(0, 80) : v;
  }
  // Old → new for the settings that decide where/how much money moves.
  const before: Record<string, unknown> = {};
  for (const k of ["zelleRecipient", "zelleName", "deliveryFeeCents", "cardFeePct"]) {
    if (changed.includes(k)) before[k] = typeof prev[k] === "string" ? String(prev[k]).slice(0, 80) : prev[k] ?? null;
  }

  // Anything that touches sales or money is worth a second look:
  // open/close, card surcharge, the Zelle account, and the delivery fee.
  const SENSITIVE = ["preordersOpen", "cardFeePct", "zelleRecipient", "zelleName", "deliveryFeeCents"];
  await auditLog({
    action: "config.save",
    actor: actorFrom(decoded),
    summary: labels.length
      ? `Cambió los ajustes del negocio: ${labels.join(", ")}`
      : "Guardó los ajustes del negocio (sin cambios)",
    meta: { changed, values, ...(Object.keys(before).length ? { before } : {}) },
    flagged: changed.some((k) => SENSITIVE.includes(k)),
  });
  return NextResponse.json({ ok: true });
}

