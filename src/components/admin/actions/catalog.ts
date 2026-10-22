import type { GetAdminToken } from "./types";

export function createCatalogActions(getToken: GetAdminToken) {
  async function saveProduct(patch: Record<string, unknown>) {
    const token = await getToken();
    if (!token) return false;
    const res = await fetch("/api/admin/products", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(patch),
    });
    return res.ok;
  }
  async function deleteProduct(id: string) {
    const token = await getToken();
    if (!token) return false;
    const res = await fetch(
      `/api/admin/products?id=${encodeURIComponent(id)}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    return res.ok;
  }
  async function saveConfig(patch: Record<string, unknown>) {
    const token = await getToken();
    if (!token) return false;
    const res = await fetch("/api/admin/config", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(patch),
    });
    return res.ok;
  }
  const productActions = {
    save: saveProduct,
    remove: deleteProduct,
    saveConfig,
  };

  return { productActions, saveConfig };
}
