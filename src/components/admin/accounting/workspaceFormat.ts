export const dateLabel = (s: string) =>
  new Date(`${s}T12:00:00Z`).toLocaleDateString("es", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
export const normalized = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
export const originLabel = {
  manual: "Manual",
  order: "Pedido",
  expense: "Gasto importado",
  stripe: "Stripe",
  bill: "Cuenta pendiente",
  system: "Corrección",
};
