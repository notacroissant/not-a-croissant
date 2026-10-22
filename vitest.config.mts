import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/**
 * Config mínima: sólo resuelve `@/` igual que la app.
 *
 * Sin esto, cualquier módulo que importe con `@/…` no se puede testear — vitest
 * ni siquiera llega a cargarlo. Es lo que dejaba a `rateLimit.ts` sin tests, y
 * ahí vivía la clave del límite por IP, que se podía falsificar con una cabecera.
 */
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
});
