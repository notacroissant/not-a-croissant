"use client";

import { useEffect, useState } from "react";
import type { EstadoDia } from "@/lib/agenda";

/**
 * Qué días se puede pedir, para la web del cliente.
 *
 * Se lee de /api/agenda y no de Firestore directamente porque contar el cupo de
 * un día exige leer los pedidos de ese día, y los pedidos no son públicos. La
 * ruta devuelve sólo el estado —libre, queda poco, lleno, cerrado— sin un solo
 * dato de nadie.
 *
 * Si la llamada falla, se devuelve una agenda VACÍA y quien la use tiene que
 * seguir dejando pedir. Es a propósito: que se caiga una consulta de adorno no
 * puede cerrar la tienda. El servidor rechaza igual lo que no cabe, así que lo
 * peor que pasa es que alguien se lleve el rechazo al final — que es
 * exactamente como funcionaba antes de todo esto.
 */
export interface DiaAgenda {
  fecha: string;
  estado: EstadoDia;
  /** Docenas que caben todavía. null = sin tope. */
  quedan: number | null;
}

export function useAgenda(enabled = true): { dias: DiaAgenda[]; cargando: boolean; error: boolean } {
  const [dias, setDias] = useState<DiaAgenda[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!enabled) { setCargando(false); return; }
    setCargando(true);
    setError(false);
    let vivo = true;
    fetch("/api/agenda", { signal: AbortSignal.timeout(10000) })
      .then((r) => { if (!r.ok) throw new Error("Agenda unavailable"); return r.json(); })
      .then((d: { dias?: DiaAgenda[] }) => {
        if (vivo) setDias(Array.isArray(d.dias) ? d.dias : []);
      })
      .catch(() => {
        if (vivo) { setDias([]); setError(true); }
      })
      .finally(() => {
        if (vivo) setCargando(false);
      });
    return () => {
      vivo = false;
    };
  }, [enabled]);

  return { dias, cargando, error };
}

/** Cómo está un día según la agenda. Sin dato = se deja pedir. */
export function estadoDe(dias: DiaAgenda[], fecha: string): DiaAgenda | null {
  return dias.find((d) => d.fecha === fecha) ?? null;
}

/**
 * Por qué no se puede pedir para este día, o null.
 *
 * `docenas` importa: un día donde caben dos está bien para quien pide una y
 * lleno para quien pide cinco. Decírselo aquí, con el carrito ya hecho, ahorra
 * el rechazo del final.
 */
export function avisoDeFecha(dias: DiaAgenda[], fecha: string, docenas: number, locale: "es" | "en" = "es"): string | null {
  const d = estadoDe(dias, fecha);
  if (!d) return null;
  if (d.estado === "cerrado") return locale === "en" ? "We are not baking that day. Please choose another date." : "Ese día no horneamos. Elige otro, por favor.";
  if (d.estado === "lleno") return locale === "en" ? "That day is fully booked." : "Ese día ya está completo.";
  if (d.quedan !== null && docenas > d.quedan) {
    return locale === "en" ? `Only ${d.quedan} dozen fit on that day. Please choose another date or adjust the quantity.` : `Ese día ya casi no queda sitio: caben ${d.quedan} ${d.quedan === 1 ? "docena" : "docenas"} más.`;
  }
  return null;
}

/** Los primeros días libres a partir de la agenda, para ofrecerlos de un toque. */
export function primerosLibres(dias: DiaAgenda[], docenas: number, cuantos = 3, desde = ""): string[] {
  return dias
    .filter((d) => d.fecha >= desde && d.estado !== "cerrado" && d.estado !== "lleno" && (d.quedan === null || docenas <= d.quedan))
    .slice(0, cuantos)
    .map((d) => d.fecha);
}
