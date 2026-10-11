import { NextResponse } from "next/server";

/** Retired benefit registration: no input is read or persisted. */
function retired() {
  return NextResponse.json({ error: "Esta función ya no está disponible. Utiliza tu código promocional al completar el pedido." }, { status: 410, headers: { "Cache-Control": "no-store" } });
}
export const GET = retired;
export const POST = retired;
export const PATCH = retired;
export const DELETE = retired;
