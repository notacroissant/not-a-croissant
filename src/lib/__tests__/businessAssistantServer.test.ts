import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const state = vi.hoisted(() => ({ docs: new Map<string, Record<string, any>>(), ledger: vi.fn() }));
vi.mock('@/lib/firebase/admin', () => {
  const ref = (path: string) => ({ path, get: async () => snap(path), update: async (patch: object) => { state.docs.set(path, { ...state.docs.get(path), ...patch }); } });
  const snap = (path: string) => ({ exists: state.docs.has(path), data: () => state.docs.get(path) });
  return { adminDb: () => ({ doc: ref, runTransaction: async (callback: (tx: any) => Promise<unknown>) => callback({ getAll: async (...refs: { path: string }[]) => refs.map(r => snap(r.path)), set: (r: { path: string }, value: any) => state.docs.set(r.path, value), create: (r: { path: string }, value: any) => { if (state.docs.has(r.path)) throw new Error('exists'); state.docs.set(r.path, value); } }) }) };
});
vi.mock('../accountingServer', () => ({ accountingData: state.ledger }));
vi.mock('../ingredientCostsServer', () => ({ ingredientData: vi.fn() }));
vi.mock('../kitchenServer', () => ({ loadKitchen: vi.fn() }));
import { runAssistant, savedAssistantResult } from '../businessAssistantServer';
import { defaultLedgerConfig, DEFAULT_ACCOUNTS, ledgerToday } from '../accounting';
const request = { requestId: 'one', mode: 'query' as const, question: 'Gastos', from: '2026-09-01', to: '2026-09-17', recipeId: '', productId: '' };
beforeEach(() => {
  state.docs.clear(); vi.stubEnv('OPENAI_API_KEY', 'test-secret'); vi.stubEnv('OPENAI_MODEL', 'gpt-4.1-mini');
  state.ledger.mockResolvedValue({ config: defaultLedgerConfig(), accounts: DEFAULT_ACCOUNTS, entries: [], bills: [], statements: [], issues: [], receivables: [], complete: false });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ id: 'provider-1', status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify({ answer: 'El libro está incompleto.', factIds: ['expenses'], draft: null }) }] }], usage: { input_tokens: 100, output_tokens: 40 } }), { status: 200 })));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe('real provider contract and persistence', () => {
  it('uses Responses structured outputs, bounded server context and no provider storage', async () => {
    const result = await runAssistant(request, 'admin');
    const [url, options] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/responses');
    const payload = JSON.parse(options!.body as string);
    expect(payload.store).toBe(false); expect(payload.text.format.strict).toBe(true); expect(payload.max_output_tokens).toBe(1800);
    expect(payload.input).not.toContain('test-secret'); expect(payload.input).not.toContain('receiptUrl');
    expect(await savedAssistantResult(result.id, 'admin')).toEqual(result);
    expect(state.docs.get(`businessAssistantRuns/${result.id}`)?.usage.output_tokens).toBe(40);
    expect(await runAssistant(request, 'admin')).toEqual(result); expect(fetch).toHaveBeenCalledTimes(1);
    await expect(savedAssistantResult(result.id, 'another-admin')).rejects.toMatchObject({ status: 404 });
    await expect(runAssistant({ ...request, question: 'Changed' }, 'admin')).rejects.toMatchObject({ status: 409 });
  });
  it('does not call the provider without a key or after the daily cap', async () => {
    vi.stubEnv('OPENAI_API_KEY', ''); await expect(runAssistant(request, 'admin')).rejects.toThrow('falta activar'); expect(fetch).not.toHaveBeenCalled();
    vi.stubEnv('OPENAI_API_KEY', 'key'); state.docs.set(`rateLimits/assistant-day-${ledgerToday()}`, { count: 100 });
    await expect(runAssistant(request, 'admin')).rejects.toMatchObject({ status: 429 }); expect(fetch).not.toHaveBeenCalled();
  });
  it('keeps invalid model output for audit but never exposes it as a valid answer', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ id: 'bad', status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify({ answer: 'Invented', factIds: ['fake-id'], draft: null }) }] }] })));
    await expect(runAssistant(request, 'admin')).rejects.toThrow('No se pudo completar');
    const run = [...state.docs.entries()].find(([path]) => path.startsWith('businessAssistantRuns/'))!;
    expect(run[1].status).toBe('failed'); expect(run[1].rawOutput).toContain('fake-id');
    await expect(runAssistant(request, 'admin')).rejects.toMatchObject({ status: 409 }); expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('does not leak provider errors or retry billing automatically', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('PRIVATE ERROR', { status: 401 }));
    await expect(runAssistant(request, 'admin')).rejects.toThrow('clave o permisos');
    await expect(runAssistant(request, 'admin')).rejects.toMatchObject({ status: 409 }); expect(fetch).toHaveBeenCalledTimes(1);
  });
});
