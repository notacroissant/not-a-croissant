import { NextResponse } from "next/server";
import { promotionDestination } from "@/lib/promotionLink";
export const dynamic = "force-dynamic";

/** No database writes or eligibility checks on a link visit (including previews). */
export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const source = new URL(request.url);
  const response = NextResponse.redirect(new URL(promotionDestination(code, source.searchParams), source.origin), 307);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}
