import { NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/firebase/admin";
import { actorFrom } from "@/lib/audit";
import { parseSubscriberFilters } from "@/lib/newsletter";
import { isSubscriberId, listNewsletterSubscribers, NewsletterInputError, unsubscribeNewsletter } from "@/lib/newsletterServer";
import { rateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) => NextResponse.json(body, { status, headers: { ...headers, ...extra } });

export async function GET(req: Request) {
  const actor = await verifyAdmin(req.headers.get("authorization"));
  if (!actor) return json({ error: "Sin permiso." }, 403);
  const limit = await rateLimit(`newsletter-admin-read:${actor.uid}`, 60, 60_000);
  if (!limit.ok) return json({ error: "Espera un momento antes de volver a consultar." }, 429, { "Retry-After": String(limit.retryAfterSec) });
  let filters;
  try { filters = parseSubscriberFilters(new URL(req.url).searchParams); }
  catch { return json({ error: "Filtros o paginación inválidos." }, 400); }
  try { return json(await listNewsletterSubscribers(filters)); }
  catch (error) {
    if (error instanceof NewsletterInputError) return json({ error: error.message }, 400);
    console.error("[newsletter] subscriber list unavailable");
    return json({ error: "No se pudo cargar la lista. Inténtalo de nuevo." }, 503);
  }
}

export async function POST(req: Request) {
  const actor = await verifyAdmin(req.headers.get("authorization"));
  if (!actor) return json({ error: "Sin permiso." }, 403);
  const limit = await rateLimit(`newsletter-admin-write:${actor.uid}`, 20, 60_000);
  if (!limit.ok) return json({ error: "Espera un momento antes de volver a intentarlo." }, 429, { "Retry-After": String(limit.retryAfterSec) });
  let body: Record<string, unknown>;
  try {
    const raw = await req.text();
    if (raw.length > 4096) return json({ error: "Solicitud demasiado larga." }, 413);
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return json({ error: "Solicitud inválida." }, 400);
    body = value as Record<string, unknown>;
  } catch { return json({ error: "JSON inválido." }, 400); }
  if (body.action !== "unsubscribe" || !isSubscriberId(body.id) || Object.keys(body).some(key => !["action", "id"].includes(key))) return json({ error: "Solo se permite dar de baja a un suscriptor existente." }, 400);
  try {
    const row = await unsubscribeNewsletter(decodeURIComponent(body.id), "admin", { actor: actorFrom(actor) });
    return json({ ok: true, row });
  } catch (error) {
    if (error instanceof NewsletterInputError) return json({ error: error.message }, 400);
    console.error("[newsletter] manual unsubscribe unavailable");
    return json({ error: "No se pudo guardar la baja. No se ha confirmado ningún cambio." }, 503);
  }
}
