import type { Coupon } from "@/lib/types";
import type { Badge } from "@/lib/badges";
import type { CustomerMeta } from "@/app/api/admin/customer-meta/route";
import type { GetAdminToken } from "./types";

export function createCustomerActions(getToken: GetAdminToken) {
  async function listCoupons(): Promise<Coupon[]> {
    const token = await getToken();
    if (!token) throw new Error("Recarga la página para verificar tu sesión.");
    const res = await fetch("/api/admin/coupons", {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error("No se pudieron cargar los cupones.");
    return (await res.json()).coupons as Coupon[];
  }
  async function saveCoupon(patch: Record<string, unknown>): Promise<boolean> {
    const token = await getToken();
    if (!token) return false;
    const res = await fetch("/api/admin/coupons", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(patch),
    });
    if (!res.ok)
      throw new Error(
        (await res.json()).error || "No se pudo guardar el cambio.",
      );
    return true;
  }
  async function deleteCoupon(code: string): Promise<boolean> {
    const token = await getToken();
    if (!token) return false;
    const res = await fetch(
      `/api/admin/coupons?code=${encodeURIComponent(code)}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (!res.ok)
      throw new Error(
        (await res.json()).error || "No se pudo guardar el cambio.",
      );
    return true;
  }
  const couponActions = {
    list: listCoupons,
    save: saveCoupon,
    remove: deleteCoupon,
    metrics: true,
  };

  // Customer badges (custom, on top of the builtin set) + per-customer meta.
  async function listBadges(): Promise<Badge[]> {
    const token = await getToken();
    if (!token) throw new Error("Sesión no disponible");
    const res = await fetch("/api/admin/badges", {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error("No se pudieron cargar las etiquetas");
    return (await res.json()).badges as Badge[];
  }
  async function saveBadge(patch: Record<string, unknown>): Promise<boolean> {
    const token = await getToken();
    if (!token) return false;
    const res = await fetch("/api/admin/badges", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(patch),
    });
    return res.ok;
  }
  async function deleteBadge(id: string): Promise<boolean> {
    const token = await getToken();
    if (!token) return false;
    const res = await fetch(`/api/admin/badges?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    return res.ok;
  }
  const badgeActions = {
    list: listBadges,
    save: saveBadge,
    remove: deleteBadge,
  };

  async function listCustomerMeta(): Promise<CustomerMeta[]> {
    const token = await getToken();
    if (!token) throw new Error("Sesión no disponible");
    const res = await fetch("/api/admin/customer-meta", {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error("No se pudieron cargar las fichas");
    return (await res.json()).metas as CustomerMeta[];
  }
  async function saveCustomerMeta(
    patch: Record<string, unknown>,
  ): Promise<boolean> {
    const token = await getToken();
    if (!token) return false;
    const res = await fetch("/api/admin/customer-meta", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(patch),
    });
    return res.ok;
  }
  const customerMetaActions = {
    list: listCustomerMeta,
    save: saveCustomerMeta,
  };

  return { couponActions, badgeActions, customerMetaActions };
}
