const partsFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const parts = (date: number) => Object.fromEntries(partsFormat.formatToParts(new Date(date)).map(part => [part.type, part.value]));

export function newYorkInput(date: number): string {
  const p = parts(date);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** Reject missing and repeated clock times at DST boundaries instead of silently shifting them. */
export function parseNewYorkInput(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Error("Elige una fecha y una hora válidas.");
  const wall = Date.parse(`${value}:00Z`);
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 16) !== value) throw new Error("Elige una fecha y una hora válidas.");
  const offsets = new Set<number>();
  for (const delta of [-86_400_000, 0, 86_400_000]) {
    const sample = wall + delta, p = parts(sample);
    offsets.add(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute)) - sample);
  }
  const candidates = [...offsets].map(offset => wall - offset).filter(instant => newYorkInput(instant) === value);
  if (candidates.length === 0) throw new Error("Esa hora no existe por el cambio de horario de Nueva York. Elige otra hora.");
  if (candidates.length > 1) throw new Error("Esa hora se repite por el cambio de horario de Nueva York. Elige una hora posterior a las 2:00.");
  return candidates[0];
}

export function emailDate(value?: number | null): string {
  return typeof value === "number" && Number.isFinite(value)
    ? new Intl.DateTimeFormat("es-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" }).format(new Date(value))
    : "Sin fecha registrada";
}
