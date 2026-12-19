import { verifyBearer, adminDb } from "@/lib/firebase/admin";
import { readDeliveryPhoto } from "@/lib/deliveryPhotoServer";
import type { Order } from "@/lib/types";

export async function POST(req: Request) {
  const user = await verifyBearer(req.headers.get("authorization"));
  if (!user?.uid || user.uid === "manual") return new Response(null, { status: 403 });
  const body = await req.json().catch(() => null);
  if (typeof body?.orderId !== "string" || !/^[\w-]{1,128}$/.test(body.orderId)) return new Response(null, { status: 400 });
  const snap = await adminDb().doc("orders/" + body.orderId).get();
  const data = snap.data();
  if (!data || data.userId !== user.uid) return new Response(null, { status: 404 });
  return readDeliveryPhoto({ ...data, id: snap.id } as Order);
}
