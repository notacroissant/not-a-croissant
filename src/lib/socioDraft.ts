import { emptySocioCard, type SocioCardFields } from './socioCard';
export const SOCIO_DRAFT_KEY = 'nac.socio-card.v1';
export interface SocioDraft { image: string; fields: SocioCardFields; savedAt: number }
export function loadSocioDraft(): SocioDraft | null {
  try {
    const b = JSON.parse(sessionStorage.getItem(SOCIO_DRAFT_KEY) || 'null');
    if (!b || Date.now() - b.savedAt > 24 * 60 * 60 * 1000 || !Number.isFinite(b.savedAt) || typeof b.image !== 'string' || b.image.length > 850_000 || !/^data:image\/(jpeg|png|webp);base64,/.test(b.image)) { sessionStorage.removeItem(SOCIO_DRAFT_KEY); return null; }
    const fields = emptySocioCard();
    for (const k of Object.keys(fields) as (keyof SocioCardFields)[]) fields[k] = typeof b.fields?.[k] === 'string' ? b.fields[k].slice(0, 100) : '';
    return { image: b.image, fields, savedAt: b.savedAt };
  } catch { return null; }
}
export function saveSocioDraft(draft: SocioDraft) {
  try { sessionStorage.setItem(SOCIO_DRAFT_KEY, JSON.stringify(draft)); return true; } catch { return false; }
}
export function clearSocioDraft() { try { sessionStorage.removeItem(SOCIO_DRAFT_KEY); } catch { /* Storage can be disabled. */ } }
