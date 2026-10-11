import { NextResponse } from 'next/server';
import { adminDb, verifyAdmin } from '@/lib/firebase/admin';
import { couponDateBoundary } from '@/lib/coupon';
import { promotionMetrics, type PromotionOrder } from '@/lib/promotionMetrics';

export const runtime = 'nodejs';
export const maxDuration = 60;
export async function GET(req: Request) {
  if (!await verifyAdmin(req.headers.get('authorization'))) return NextResponse.json({ error: 'Sin permiso' }, { status: 403 });
  const params = new URL(req.url).searchParams, from = params.get('from') || '', to = params.get('to') || '';
  const start = couponDateBoundary(from), end = couponDateBoundary(to, true);
  if (!start || !end || !Number.isFinite(start) || !Number.isFinite(end) || start > end || end - start > 367 * 86_400_000) {
    return NextResponse.json({ error: 'Selecciona un período válido de hasta un año.' }, { status: 400 });
  }
  try {
    const query = adminDb().collection('orders').where('createdAt', '>=', start).where('createdAt', '<=', end).orderBy('createdAt')
      .select('orderNum', 'createdAt', 'paymentStatus', 'totalCents', 'couponCode', 'customerEmail', 'userId', 'chargedCents', 'refundedCents', 'discountCents', 'cancelledAt', 'paidAt');
    const orders: PromotionOrder[] = [];
    let cursor: FirebaseFirestore.QueryDocumentSnapshot | undefined, scanned = 0;
    while (true) {
      const page = await (cursor ? query.startAfter(cursor) : query).limit(500).get();
      scanned += page.size;
      if (scanned > 10000) return NextResponse.json({ error: 'Hay más de 10.000 pedidos en este período. Reduce las fechas para obtener un informe completo.' }, { status: 422 });
      for (const doc of page.docs) if (doc.data().couponCode) orders.push({ ...doc.data(), id: doc.id } as PromotionOrder);
      if (page.size < 500) break;
      cursor = page.docs[page.docs.length - 1];
    }
    return NextResponse.json(promotionMetrics(orders, from, to), { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('promotion metrics unavailable', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'No se pudo obtener el informe. Reintenta en unos momentos.' }, { status: 500 });
  }
}
