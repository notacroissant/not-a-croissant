import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { campaignInput, campaignLink, MAX_CAMPAIGNS, type FunnelCampaign } from "@/lib/funnel";
import { rateLimit, tooManyRequests } from "@/lib/rateLimit";
export const runtime = "nodejs";

export async function POST(req: Request) {
  const user = await verifyAdmin(req.headers.get("authorization"));
  if (!user) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  if (Number(req.headers.get("content-length")) > 1024) return NextResponse.json({ error: "Solicitud demasiado larga" }, { status: 413 });
  let input;
  try { const raw = await req.text(); if (raw.length > 1024) throw new Error(); input = campaignInput(JSON.parse(raw)); }
  catch { return NextResponse.json({ error: "Revisa los datos de la campaña." }, { status: 400 }); }
  if (!input) return NextResponse.json({ error: "Usa un nombre de 2 a 64 caracteres, sin datos personales ni enlaces, y selecciona un canal y un destino." }, { status: 400 });
  const limit = await rateLimit(`analytics-campaign:${user.uid}`, 10, 3_600_000);
  if (!limit.ok) return tooManyRequests(limit.retryAfterSec);
  const campaign: FunnelCampaign = { ...input, id: randomUUID(), createdAt: Date.now() };
  try {
    const db = adminDb(), registry = db.doc("systemHealth/websiteCampaigns");
    const created = await db.runTransaction(async tx => {
      const count = Number((await tx.get(registry)).data()?.count) || 0;
      if (count >= MAX_CAMPAIGNS) return false;
      tx.create(db.doc(`websiteCampaigns/${campaign.id}`), campaign);
      tx.set(registry, { count: count + 1, updatedAt: Date.now() });
      return true;
    });
    if (!created) return NextResponse.json({ error: `Ya hay ${MAX_CAMPAIGNS} enlaces. Puedes seguir reutilizando los existentes.` }, { status: 409 });
    return NextResponse.json({ campaign, url: campaignLink(campaign) }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch { return NextResponse.json({ error: "No se pudo crear el enlace. Actualiza el panel antes de volver a intentarlo." }, { status: 503 }); }
}
