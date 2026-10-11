import { beforeEach, expect, it, vi } from 'vitest';
import sharp from 'sharp';
vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({ blocked: false, limited: false, reads: vi.fn() }));
vi.mock('@/lib/botProtection', () => ({ checkShopper: async () => m.blocked ? new Response('', { status: 403 }) : null }));
vi.mock('@/lib/rateLimit', () => ({ clientIp: () => 'test', rateLimit: async () => ({ ok: !m.limited, retryAfterSec: 30 }), tooManyRequests: () => new Response('', { status: 429 }) }));
vi.mock('@/lib/invoiceOcr', () => ({ readInvoiceDocument: m.reads }));
import { socioImage, readSocioBody } from '../socioImageServer';
import { POST } from '@/app/api/members/card-read/route';
const photo = async () => `data:image/png;base64,${(await sharp({ create: { width: 200, height: 100, channels: 3, background: '#ffffff' } }).png().toBuffer()).toString('base64')}`;
beforeEach(() => { m.blocked = false; m.limited = false; m.reads.mockReset(); });
it('decodes and sanitizes a raster; rejects SVG, URLs, false mime and excessive bytes', async () => {
  expect((await sharp(await socioImage(await photo())).metadata()).format).toBe('jpeg');
  for (const value of ['https://example.test/card.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,aGVsbG8=', 'data:image/png;base64,' + 'A'.repeat(850_000)]) await expect(socioImage(value)).rejects.toThrow();
});
it('bounds a streamed body without trusting Content-Length', async () => {
  await expect(readSocioBody(new Request('http://x', { method: 'POST', body: 'x'.repeat(2000) }), 1000)).rejects.toMatchObject({ status: 413 });
});
it('rejects every card-read request without parsing its body or calling OCR', async () => {
  for (const body of ['{}', 'invalid-json', JSON.stringify({ image: await photo() })]) {
    const req = new Request('http://x', { method: 'POST', body });
    const response = await POST(req);
    expect(response.status).toBe(410); expect(req.bodyUsed).toBe(false);
    expect(await response.json()).toMatchObject({ code: 'MEMBERSHIP_RETIRED' });
  }
  expect(m.reads).not.toHaveBeenCalled();
});
