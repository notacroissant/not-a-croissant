import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { publicStoreConfig } from "@/lib/storeConfig";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public fallback when a visitor cannot read Firestore directly. */
export async function GET() {
  try {
    const snap = await adminDb().doc("config/store").get();
    return NextResponse.json(publicStoreConfig(snap.data()), {
      headers: { "Cache-Control": "public, max-age=0, s-maxage=30" },
    });
  } catch (error) {
    console.error("[store] could not read ordering settings", error);
    return NextResponse.json({ error: "Store information unavailable" }, { status: 503 });
  }
}
