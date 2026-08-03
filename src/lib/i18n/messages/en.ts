import type { Messages } from "../index";

// English messages — mirror of es.ts. TypeScript enforces the same keys via the
// `Messages` type, so a missing/extra key is a compile error.
export const en: Messages = {
  // Navigation (TabBar)
  "nav.store": "Store",
  "nav.orders": "Orders",
  "nav.account": "Account",

  // Common
  "common.save": "Save",
  "common.saving": "Saving…",
  "common.cancel": "Cancel",
  "common.edit": "Edit",

  // Account
  "account.title": "My account",
  "account.language": "Language",
};
