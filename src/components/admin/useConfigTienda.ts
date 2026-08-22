"use client";

import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { bizConfigDesde, diasCerrados, tiendaAbierta, BIZ_CONFIG_VACIA, type BizConfig } from "@/lib/bizConfig";

/**
 * Los ajustes de la tienda, en vivo.
 *
 * En vivo y no leídos una vez: la tienda se abre y se cierra desde el teléfono,
 * y dos pantallas del panel abiertas a la vez tienen que decir lo mismo. El
 * parseo está en lib/bizConfig.ts para que se pueda probar sin Firebase.
 */
export function useConfigTienda(): { cfg: BizConfig; abierta: boolean; cerrados: string[] } {
  const [cfg, setCfg] = useState<BizConfig>(BIZ_CONFIG_VACIA);
  const [abierta, setAbierta] = useState(true);
  const [cerrados, setCerrados] = useState<string[]>([]);

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, "config", "store"),
      (snap) => {
        const d = (snap.exists() ? snap.data() : {}) as Record<string, unknown>;
        setCfg(bizConfigDesde(d));
        setAbierta(tiendaAbierta(d));
        setCerrados(diasCerrados(d));
      },
      // Sin permiso o sin red: se deja lo último que se supo. Pintar la tienda
      // como cerrada por un fallo de lectura sería mentir en la dirección cara.
      () => {}
    );
    return unsub;
  }, []);

  return { cfg, abierta, cerrados };
}
