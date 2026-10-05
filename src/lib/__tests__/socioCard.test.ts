import { describe, expect, it } from 'vitest';
import { emptySocioCard, normalizeSocioCode, parseSocioCard, validSocioFields } from '../socioCard';
describe('SOCIO card suggestions', () => {
  it('reads the shared card layout without turning LIVE or an unlabelled date into approval/expiry', () => {
    expect(parseSocioCard('S O C I O\nLIVE\nMARIA LOPEZ\nTEST CLUB LLC\nID TST - 0003\nAUG 2026\nView Socio Benefits')).toEqual({ name: 'MARIA LOPEZ', club: 'TEST CLUB LLC', memberCode: 'TST-0003' });
  });
  it('supports explicit labels and accented names', () => {
    expect(parseSocioCard('SOCIO\nNombre: José Pérez\nClub: Atlético NY\nID: NY-001')).toEqual({ name: 'José Pérez', club: 'Atlético NY', memberCode: 'NY-001' });
  });
  it('leaves absent or ambiguous details blank and never manufactures contacts', () => {
    expect(parseSocioCard('SOCIO\nLIVE\nID ABC-123\nJUL 2026')).toEqual({ name: '', club: '', memberCode: 'ABC-123' });
    expect(parseSocioCard('Invoice\nCustomer Name\nTEST CLUB\nID ABC-123')).toEqual(emptySocioCard());
  });
  it('normalizes ID formatting for duplicate detection without changing ambiguous O/0', () => {
    expect(normalizeSocioCode('nut - 0003')).toBe(normalizeSocioCode('NUT0003'));
    expect(normalizeSocioCode('NUT-OOO3')).not.toBe(normalizeSocioCode('NUT-0003'));
    expect(validSocioFields({ name: 'A B', club: 'Test', memberCode: 'TST-123' })).toBe(true);
    expect(validSocioFields({ name: '', club: 'Test', memberCode: 'TST-123' })).toBe(false);
    expect(validSocioFields({ name: 'A B', club: 'Test', memberCode: '../../id' })).toBe(false);
  });
});
