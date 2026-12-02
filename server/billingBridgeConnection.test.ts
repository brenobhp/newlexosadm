import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../extensions/totvs/app-bridge.js', import.meta.url), 'utf8');
function harness() {
  const listeners: any[] = [], posts: any[] = [], requests: { msg: any; cb: any }[] = [];
  const window: any = { location: { href: 'https://adm.test/totvs', origin: 'https://adm.test' },
    addEventListener: (_type: string, fn: any) => listeners.push(fn), postMessage: (value: any) => posts.push(value) };
  const chrome = { runtime: { lastError: null, sendMessage: (msg: any, cb: any) => requests.push({ msg, cb }) } };
  const context = vm.createContext({ window, chrome, document: {}, URL, Date, setInterval, clearInterval, console: { log: vi.fn(), error: vi.fn() } });
  vm.runInContext(source, context);
  const send = (data: any) => listeners.forEach(fn => fn({ source: window, data }));
  return { send, posts, requests };
}
async function flush() { for (let i = 0; i < 10; i++) await Promise.resolve(); }
beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });
const generate = (requestId?: string) => ({ type: 'BA360_GENERATE_BATCH', requestId, clients: ['T1'], dateFrom: '20260901', dateTo: '20260930' });

describe('Billing bridge connection and attempt ownership', () => {
  it('installed/configured remains separate from authenticated TOTVS session', async () => {
    const h = harness(); h.send({ type: 'BA360_CHECK_EXTENSION' });
    h.requests[0].cb({ token: 'fixture' }); await flush();
    expect(h.posts[0]).toMatchObject({ installed: true, configured: true });
    h.send({ type: 'BA360_CHECK_TOTVS_SESSION', requestId: 'connection1' });
    h.requests[1].cb({ loggedIn: false, validated: false, checkedAt: 100, reason: 'login_required' }); await flush();
    expect(h.posts[1]).toMatchObject({ type: 'BA360_TOTVS_SESSION_STATUS', loggedIn: false, validated: false, requestId: 'connection1', checkedAt: 100, reason: 'login_required' });
  });

  it('HTTP200-era unvalidated loggedIn response fails closed', async () => {
    const h = harness(); h.send({ type: 'BA360_CHECK_TOTVS_SESSION' });
    h.requests[0].cb({ loggedIn: true }); await flush();
    expect(h.posts[0]).toMatchObject({ loggedIn: false, validated: false });
  });

  it('late connection result cannot supersede latest failed validation', async () => {
    const h = harness(); h.send({ type: 'BA360_CHECK_TOTVS_SESSION' }); h.send({ type: 'BA360_CHECK_TOTVS_SESSION' });
    h.requests[1].cb({ loggedIn: false, validated: false, checkedAt: 200 }); await flush();
    h.requests[0].cb({ loggedIn: true, validated: true, checkedAt: 100 }); await flush();
    expect(h.posts).toHaveLength(1); expect(h.posts[0].loggedIn).toBe(false);
  });

  it.each(['BA360_GENERATE_BATCH', 'BA360_RESUME_FATURAMENTO'])('forwards requestId and emits correlated job/result: %s', async type => {
    const h = harness();
    h.send(type === 'BA360_GENERATE_BATCH' ? generate('r1') : { type, requestId: 'r1', plan: { jobId: 'job1', clients: ['T1'], totalClients: 1 } });
    expect(h.requests[0].msg).toMatchObject({ requestId: 'r1' });
    await vi.advanceTimersByTimeAsync(500);
    expect(h.requests[1].msg).toEqual({ type: 'GET_CURRENT_JOB_ID', jobType: 'faturamento', requestId: 'r1' });
    h.requests[1].cb({ jobId: 'job1', requestId: 'r1', jobType: 'faturamento', status: 'running' }); await flush();
    expect(h.posts[0]).toMatchObject({ type: 'BA360_JOB_STARTED', requestId: 'r1', jobId: 'job1', totalClients: 1 });
    h.requests[0].cb({ success: true, jobId: 'job1' }); await flush();
    expect(h.posts[1]).toMatchObject({ type: 'BA360_GENERATE_RESULT', requestId: 'r1', success: true });
  });

  it.each([
    { jobId: 'history', status: 'paused', jobType: 'faturamento', requestId: 'r1' },
    { jobId: 'other', status: 'running', jobType: 'contratos', requestId: 'r1' },
    { jobId: 'old', status: 'running', jobType: 'faturamento', requestId: 'old' },
  ])('polling excludes history, wrong type and request mismatch', async reply => {
    const h = harness(); h.send(generate('r1')); await vi.advanceTimersByTimeAsync(500);
    h.requests[1].cb(reply); await flush(); expect(h.posts).toHaveLength(0);
  });

  it('ABORT forwards jobId/requestId, confirms durability and filters pending poll/final responses', async () => {
    const h = harness(); h.send(generate('r1')); await vi.advanceTimersByTimeAsync(500);
    h.send({ type: 'BA360_ABORT_GENERATION', jobId: 'job1', requestId: 'r1' });
    expect(h.requests[2].msg).toEqual({ type: 'ABORT_GENERATION', jobId: 'job1', requestId: 'r1' });
    h.requests[2].cb({ success: true, jobId: 'job1' }); await flush();
    h.requests[1].cb({ jobId: 'job1', requestId: 'r1', jobType: 'faturamento', status: 'running' });
    h.requests[0].cb({ success: true, jobId: 'job1' }); await flush();
    expect(h.posts).toEqual([{ type: 'BA360_ABORT_CONFIRMED', success: true, jobId: 'job1', requestId: 'r1' }]);
    await vi.advanceTimersByTimeAsync(2000); expect(h.requests).toHaveLength(3);
  });

  it('late old poll/result cannot reattach or stop newer polling', async () => {
    const h = harness(); h.send(generate('old')); await vi.advanceTimersByTimeAsync(500);
    h.send(generate('new'));
    h.requests[0].cb({ success: true, jobId: 'old' });
    h.requests[1].cb({ jobId: 'old', requestId: 'old', jobType: 'faturamento', status: 'running' }); await flush();
    expect(h.posts).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(500);
    expect(h.requests[3].msg.requestId).toBe('new');
    h.requests[3].cb({ jobId: 'new', requestId: 'new', jobType: 'faturamento', status: 'running' }); await flush();
    expect(h.posts[0]).toMatchObject({ type: 'BA360_JOB_STARTED', jobId: 'new', requestId: 'new' });
  });

  it('optional requestId still prevents late results using local attempt ownership', async () => {
    const h = harness(); h.send(generate()); const old = h.requests[0];
    h.send(generate()); old.cb({ success: true, jobId: 'old' }); await flush();
    expect(h.posts).toHaveLength(0);
    h.requests[1].cb({ success: true, jobId: 'new' }); await flush();
    expect(h.posts[0]).toMatchObject({ type: 'BA360_GENERATE_RESULT', jobId: 'new' });
  });

  it('failed abort acknowledgement is not reported as successful stop', async () => {
    const h = harness(); h.send({ type: 'BA360_ABORT_GENERATION', requestId: 'r1' });
    h.requests[0].cb({ success: false, error: 'storage failed' }); await flush();
    expect(h.posts[0]).toMatchObject({ type: 'BA360_ABORT_CONFIRMED', requestId: 'r1', success: false });
  });
});
