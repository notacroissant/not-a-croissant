import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ meta: vi.fn(), run: vi.fn(), saved: vi.fn() }));
vi.mock('@/lib/firebase/admin', () => ({ verifyAdmin: async (h: string) => h === 'Bearer admin' ? { uid: 'admin' } : null }));
vi.mock('@/lib/businessAssistantServer', () => ({ assistantMeta: mocks.meta, runAssistant: mocks.run, savedAssistantResult: mocks.saved, AssistantError: class extends Error {} }));
import { GET, POST } from '@/app/api/admin/assistant/route';
const body = { requestId: 'id', mode: 'query', question: 'Gastos', from: '2026-09-01', to: '2026-09-17' };
const req = (method: string, role: string, value = body, query = '') => new Request('https://example.com/api/admin/assistant' + query, { method, headers: { Authorization: 'Bearer ' + role }, ...(method === 'POST' ? { body: JSON.stringify(value) } : {}) });
beforeEach(() => { vi.clearAllMocks(); mocks.meta.mockResolvedValue({ configured: false }); mocks.run.mockResolvedValue({ answer: 'test' }); });
describe('assistant authorization', () => {
  it.each(['customer', 'editor', 'kitchen', ''])('blocks %s before reading or calling a model', async role => {
    expect((await GET(req('GET', role))).status).toBe(403); expect((await POST(req('POST', role))).status).toBe(403);
    expect(mocks.meta).not.toHaveBeenCalled(); expect(mocks.run).not.toHaveBeenCalled();
  });
  it('does not cache and uses the verified identity', async () => {
    expect((await GET(req('GET', 'admin'))).headers.get('Cache-Control')).toBe('private, no-store');
    await POST(req('POST', 'admin')); expect(mocks.run).toHaveBeenCalledWith(expect.objectContaining({ question: 'Gastos' }), 'admin');
  });
  it('rejects malformed requests and does not leak errors', async () => {
    expect((await POST(req('POST', 'admin', { ...body, mode: 'pay' }))).status).toBe(400);
    expect((await GET(req('GET', 'admin', body, '?id=../secret'))).status).toBe(400);
    mocks.run.mockRejectedValue(new Error('SECRET')); const response = await POST(req('POST', 'admin')); expect(response.status).toBe(503); expect(await response.text()).not.toContain('SECRET');
  });
});
