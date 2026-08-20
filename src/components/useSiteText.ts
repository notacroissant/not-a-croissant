"use client";

import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { cleanOverrides, type TextOverrides } from "@/lib/i18n/siteText";

/**
 * Los textos cambiados desde el panel, en vivo.
 *
 * Calcado de `useStoreConfig`: `config/texts` es lectura pública igual que
 * `config/store` (ver firestore.rules), así que el navegador puede leerlo sin
 * más. Y como es una suscripción, un cambio guardado en el panel se ve en la
 * tienda sin recargar.
 *
 * Esto es para las rutas de SÓLO CLIENTE, como la tienda /app, que ya arrancan
 * detrás de un spinner esperando la config. Las páginas de servidor —la
 * portada— NO usan esto: reciben los textos ya resueltos desde el servidor
 * (ver ../lib/i18n/textsServer.ts), o el primer pintado no coincidiría con el
 * HTML y React se quejaría de la hidratación.
 */
export function useSiteTextOverrides(): TextOverrides {
  const [overrides, setOverrides] = useState<TextOverrides>({});

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, "config", "texts"),
      (snap) => setOverrides(cleanOverrides(snap.exists() ? snap.data()?.values : null)),
      () => setOverrides({})
    );
    return unsub;
  }, []);

  return overrides;
}
