import "server-only";
import { NextResponse } from "next/server";
import { verifyAdmin } from "./firebase/admin";
import { rateLimit, tooManyRequests } from "./rateLimit";
import { CampaignError } from "./emailCampaignServer";

export const emailJson = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
export async function emailAdmin(req: Request, mutation = false) {
  const admin = await verifyAdmin(req.headers.get("authorization"));
  if (!admin) return { response: emailJson({ error: "Sin permiso." }, 403), admin: null };
  if (mutation) {
    const limit = await rateLimit(`email-admin:${admin.uid}`, 30, 60_000);
    if (!limit.ok) return { response: tooManyRequests(limit.retryAfterSec), admin: null };
  }
  return { response: null, admin };
}
export async function emailBody(req: Request): Promise<Record<string, unknown>> {
  const raw = await req.text();
  if (raw.length > 40_000) throw new CampaignError("La campaña supera el tamaño permitido.", 413);
  let value: unknown; try { value = JSON.parse(raw); } catch { throw new CampaignError("Solicitud no válida."); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new CampaignError("Solicitud no válida.");
  return value as Record<string, unknown>;
}
export function emailApiError(error: unknown) {
  if (error instanceof CampaignError) return emailJson({ error: error.message }, error.status);
  console.error("[email] admin operation unavailable");
  return emailJson({ error: "No se pudo completar la operación. Los datos guardados se conservan; vuelve a intentarlo." }, 503);
}
