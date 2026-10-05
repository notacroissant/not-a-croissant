export interface SocioCardFields { name: string; club: string; memberCode: string }
export const emptySocioCard = (): SocioCardFields => ({ name: '', club: '', memberCode: '' });
export const normalizeSocioCode = (value: string) => value.normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Suggestions only. Never infer membership status, expiry or contact details. */
export function parseSocioCard(text: string): SocioCardFields {
  const lines = text.slice(0, 8000).split(/\r?\n/).map(s => s.trim().replace(/\s+/g, ' ')).filter(Boolean);
  if (!lines.some(s => /\bS\s*O\s*C\s*I\s*O\b/i.test(s))) return emptySocioCard();
  const labeled = (pattern: RegExp) => {
    const i = lines.findIndex(s => pattern.test(s));
    if (i < 0) return '';
    return lines[i].replace(pattern, '').trim() || lines[i + 1] || '';
  };
  const idLine = lines.findIndex(s => /^(?:SOCIO\s+ID|MEMBER\s+ID|ID|N[ÚU]MERO\s+DE\s+SOCIO)\b/i.test(s));
  const rawCode = labeled(/^(?:SOCIO\s+ID|MEMBER\s+ID|ID|N[ÚU]MERO\s+DE\s+SOCIO)\b\s*[:#-]?\s*/i);
  const codeMatch = rawCode.match(/^([A-Z]{2,12}\s*[-–—]\s*\d{1,12}|[A-Z0-9-]{3,32})(?:\s|$)/i);
  const memberCode = codeMatch ? codeMatch[1].replace(/\s/g, '').replace(/[–—]/g, '-').toUpperCase() : '';
  let name = labeled(/^(?:FULL NAME|MEMBER NAME|NAME|NOMBRE(?: COMPLETO)?)\s*:\s*/i);
  let club = labeled(/^(?:CLUB|TEAM|EQUIPO)\s*:\s*/i);
  // The shared SOCIO layout puts the member name and club immediately above ID.
  if (!name && !club && memberCode && idLine >= 2) {
    const pair = lines.slice(idLine - 2, idLine);
    const plausible = (s: string) => s.length >= 3 && s.length <= 100 && /^[\p{L}\p{M} .&'’()-]+$/u.test(s)
      && !/soc io|socio|live|benefit|member|valid|expire|https|www\./i.test(s);
    if (pair.every(plausible) && pair[0].split(' ').length >= 2) [name, club] = pair;
  }
  return { name: name.length <= 100 ? name : '', club: club.length <= 100 ? club : '', memberCode };
}

export function validSocioFields(value: unknown): value is SocioCardFields {
  if (!value || typeof value !== 'object') return false;
  const b = value as Record<string, unknown>;
  return ['name', 'club'].every(k => typeof b[k] === 'string' && (b[k] as string).trim().length >= 2 && (b[k] as string).length <= 100 && !/[\u0000-\u001f]/.test(b[k] as string))
    && typeof b.memberCode === 'string' && /^[A-Za-z0-9][A-Za-z0-9 -]{1,38}[A-Za-z0-9]$/.test(b.memberCode)
    && normalizeSocioCode(b.memberCode).length >= 3;
}
