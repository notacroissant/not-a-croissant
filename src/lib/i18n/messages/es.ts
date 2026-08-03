// Spanish messages — the source of truth. `en.ts` must mirror these keys exactly
// (enforced by `Messages = typeof es` in ../index.ts). Dialect: Argentine "vos".
// Keys are namespaced by screen: nav.*, common.*, account.*, etc. More keys are
// added per screen as each is translated (see the i18n plan).
export const es = {
  // Navegación (TabBar)
  "nav.store": "Tienda",
  "nav.orders": "Pedidos",
  "nav.account": "Cuenta",

  // Comunes
  "common.save": "Guardar",
  "common.saving": "Guardando…",
  "common.cancel": "Cancelar",
  "common.edit": "Editar",

  // Cuenta
  "account.title": "Mi cuenta",
  "account.language": "Idioma",
} as const;
