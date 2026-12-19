import { NextResponse } from "next/server";
import { adminDb, verifyStaff } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";
import {
  type CorreoId,
  CORREOS_POR_ID,
  MAX_AVISOS_INTERNOS,
  avisosInternos,
  correosApagados,
  esCorreoId,
} from "@/lib/correos";
import { CORREOS_DOC, olvidarAjustesDeCorreo } from "@/lib/correosServer";

export const runtime = "nodejs";

/**
 * Los ajustes de los correos: cuáles se mandan y a quién van los internos.
 *
 * SÓLO admin, ni siquiera editor. Apagar un correo aquí decide si un cliente
 * que acaba de pagar recibe algo, y la lista de avisos decide quién se entera
 * de los pedidos que entran. No es una decisión de quien edita la portada.
 */

async function leer(): Promise<Record<string, unknown>> {
  const snap = await adminDb().doc(CORREOS_DOC).get();
  return (snap.data() ?? {}) as Record<string, unknown>;
}

export async function GET(req: Request) {
  const staff = await verifyStaff(req.headers.get("authorization"), ["admin"]);
  if (!staff?.decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const doc = await leer();
  return NextResponse.json({ apagados: correosApagados(doc), avisosInternos: avisosInternos(doc) });
}

export async function POST(req: Request) {
  const staff = await verifyStaff(req.headers.get("authorization"), ["admin"]);
  if (!staff?.decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let body: { apagados?: unknown; avisosInternos?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Cuerpo inválido" }, { status: 400 });
  }

  const antes = await leer();
  const update: Record<string, unknown> = {};

  if (Array.isArray(body.apagados)) {
    // Un correo que se pide apagar y no se puede se RECHAZA en voz alta, en vez
    // de guardarse y desaparecer al leerlo. Un ajuste que se guarda sin efecto
    // es peor que uno que falla: parece hecho.
    const malos = body.apagados.filter((x) => !esCorreoId(x) || !CORREOS_POR_ID[x].apagable);
    if (malos.length > 0) {
      return NextResponse.json(
        { error: `Estos correos no se pueden apagar: ${malos.map(String).join(", ")}` },
        { status: 400 }
      );
    }
    update.apagados = correosApagados({ apagados: body.apagados });
    if (body.apagados.includes("recordatorio-carrito")) update.cartPausedAt = Date.now();
  }

  if (Array.isArray(body.avisosInternos)) {
    if (body.avisosInternos.length > MAX_AVISOS_INTERNOS) {
      return NextResponse.json(
        { error: `Como mucho ${MAX_AVISOS_INTERNOS} direcciones para los avisos.` },
        { status: 400 }
      );
    }
    const limpias = avisosInternos({ avisosInternos: body.avisosInternos });
    // Si escribió algo y no quedó nada, es que ninguna dirección valía. Callarlo
    // dejaría la lista vacía —que significa "manda a ADMIN_EMAILS"— y ella
    // creería que sus direcciones están puestas.
    if (body.avisosInternos.length > 0 && limpias.length === 0) {
      return NextResponse.json({ error: "Ninguna de esas direcciones es válida." }, { status: 400 });
    }
    update.avisosInternos = limpias;
  }

  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: "No hay nada que guardar." }, { status: 400 });
  }

  await adminDb().doc(CORREOS_DOC).set(update, { merge: true });
  olvidarAjustesDeCorreo();

  const partes: string[] = [];
  if (update.apagados) {
    const nuevos = update.apagados as CorreoId[];
    const viejos = correosApagados(antes);
    const encendidos = viejos.filter((c) => !nuevos.includes(c));
    const apagados = nuevos.filter((c) => !viejos.includes(c));
    if (apagados.length) partes.push(`apagó ${apagados.map((c) => CORREOS_POR_ID[c].nombre).join(", ")}`);
    if (encendidos.length) partes.push(`encendió ${encendidos.map((c) => CORREOS_POR_ID[c].nombre).join(", ")}`);
  }
  if (update.avisosInternos) {
    partes.push(`avisos internos → ${(update.avisosInternos as string[]).join(", ") || "(los de Vercel)"}`);
  }

  await auditLog({
    action: "emails.config",
    actor: actorFrom(staff.decoded),
    summary: `Correos: ${partes.join(" · ") || "sin cambios"}`,
    meta: update,
    // Apagar el correo de un cliente que pagó no deja rastro en ningún sitio
    // salvo aquí, y se nota semanas después cuando alguien pregunta por qué no
    // le llegó nada. Va marcado para que salte en el Registro.
    flagged: true,
  });

  return NextResponse.json({ ok: true, apagados: correosApagados(update), avisosInternos: avisosInternos(update) });
}
