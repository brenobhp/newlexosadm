import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../extensions/totvs/billing-runner.js", import.meta.url), "utf8");
const json = (data: any, status = 200) => new Response(JSON.stringify(data), { status });
function state(extra: Record<string, any> = {}) {
  return { type: "faturamento", status: "running", runId: "run1", jobId: "job1", appUrl: "https://adm.test",
    clients: ["T1"], originalClients: ["T1"], totalClients: 1, dateFrom: "20260101", dateTo: "20260131",
    useFallback: false, index: 0, successCount: 0, errorCount: 0, inFlight: null, ...extra };
}
function harness(extra: Record<string, any> = {}) {
  const saves: any[] = [];
  const deps = {
    fetch: vi.fn(async (url: string) => url.includes("heartbeat") ? json({ success: true, status: "running" })
      : url.includes("receive-results") ? json({ success: true, confirmed: true, status: "success" })
        : json({ success: true, status: "completed", pendingCount: 0 })),
    getConfig: vi.fn(async () => ({ token: "dummy", appUrl: "https://adm.test" })),
    saveState: vi.fn(async (value: any) => { saves.push(JSON.parse(JSON.stringify(value))); }),
    clearState: vi.fn(async () => {}),
    download: vi.fn(async () => ({ success: true, rows: [{ PRODUTO: "HUB" }] })),
    fallback: vi.fn(async () => ({ success: true, rows: [] })),
    cancelDownload: vi.fn(), sleep: vi.fn(async () => {}), setInterval: vi.fn(() => 1),
    clearInterval: vi.fn(), random: () => 0, ...extra,
  };
  const context = vm.createContext({ self: {}, AbortController, Blob, setTimeout, clearTimeout, setInterval, clearInterval, console });
  vm.runInContext(source, context);
  return { runner: context.self.BA360BillingRunner.create(deps), deps, saves };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: any) => void;
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

describe("Billing runner cancellation", () => {
  it("parada antes de rodar não baixa nem envia cliente e persiste pausa manual", async () => {
    const h = harness(); const s = state();
    h.runner.cancel();
    await expect(h.runner.run(s)).resolves.toMatchObject({ paused: true, aborted: true, authSource: "manual" });
    expect(h.deps.download).not.toHaveBeenCalled();
    expect(h.deps.fetch.mock.calls.every(([url]: any) => url.includes("complete-job"))).toBe(true);
    expect(s.pause).toMatchObject({ source: "manual", autoResume: false, nextRetryAt: null });
    expect(h.deps.clearState).not.toHaveBeenCalled();
  });

  it("cancela fetch pendente sem tentar de novo e mantém payload não confirmado", async () => {
    const started = deferred<void>();
    const h = harness({ fetch: vi.fn((url: string, options: any) => {
      if (url.includes("heartbeat")) return Promise.resolve(json({ success: true, status: "running" }));
      if (url.includes("complete-job")) return Promise.resolve(json({ success: true, status: "paused" }));
      started.resolve();
      return new Promise((_resolve, reject) => options.signal.addEventListener("abort", () => reject(new DOMException("cancel", "AbortError"))));
    }) });
    const s = state({ inFlight: { clientCode: "T1", records: [{ PRODUTO: "P" }], error: null } });
    const run = h.runner.run(s); await started.promise; h.runner.cancel();
    await expect(run).resolves.toMatchObject({ paused: true, aborted: true });
    expect(h.deps.fetch.mock.calls.filter(([url]: any) => url.includes("receive-results"))).toHaveLength(1);
    expect(s.index).toBe(0); expect(s.inFlight.records).toEqual([{ PRODUTO: "P" }]);
    expect(s.pause.autoResume).toBe(false); expect(h.runner.isRunning()).toBe(false);
  });

  it("interrompe backoff ADM sem aguardar sleep nem novas retentativas", async () => {
    const sleeping = deferred<void>();
    const h = harness({ sleep: vi.fn(() => { sleeping.resolve(); return new Promise(() => {}); }),
      fetch: vi.fn(async (url: string) => url.includes("heartbeat") ? json({ success: true, status: "running" })
        : url.includes("complete-job") ? json({ success: true, status: "paused" }) : json({}, 503)) });
    const s = state(); const run = h.runner.run(s);
    await sleeping.promise; h.runner.cancel();
    await expect(run).resolves.toMatchObject({ paused: true, aborted: true });
    expect(h.deps.fetch.mock.calls.filter(([url]: any) => url.includes("receive-results"))).toHaveLength(1);
    expect(s.inFlight.clientCode).toBe("T1");
  });

  it("interrompe download com callback cancelDownload e não usa fallback", async () => {
    const started = deferred<void>(); const download = deferred<any>();
    const h = harness({ download: vi.fn(() => { started.resolve(); return download.promise; }),
      cancelDownload: vi.fn(() => download.reject(new DOMException("cancel", "AbortError"))) });
    const s = state({ useFallback: true }); const run = h.runner.run(s);
    await started.promise; h.runner.cancel();
    await expect(run).resolves.toMatchObject({ paused: true, aborted: true });
    expect(h.deps.cancelDownload).toHaveBeenCalled(); expect(h.deps.fallback).not.toHaveBeenCalled();
    expect(h.deps.fetch.mock.calls.some(([url]: any) => url.includes("receive-results"))).toBe(false);
    expect(s.index).toBe(0);
  });

  it("resultado já baixado no instante da parada fica salvo para retomar sem redownload", async () => {
    const started = deferred<void>(); const download = deferred<any>();
    const h = harness({ download: vi.fn(() => { started.resolve(); return download.promise; }) });
    const s = state(); const run = h.runner.run(s);
    await started.promise; h.runner.cancel(); download.resolve({ success: true, rows: [{ PRODUTO: "P", VAL_TOTAL: "123" }] });
    await expect(run).resolves.toMatchObject({ paused: true, aborted: true });
    expect(s.inFlight).toMatchObject({ clientCode: "T1", records: [{ PRODUTO: "P", VAL_TOTAL: "123" }] });
    expect(h.saves.at(-1).pause.autoResume).toBe(false);
    expect(h.deps.fetch.mock.calls.some(([url]: any) => url.includes("receive-results"))).toBe(false);
  });

  it("ACK válido que chega junto da parada é contado uma vez e não reativa execução", async () => {
    const started = deferred<void>(); const ack = deferred<Response>();
    const h = harness({ fetch: vi.fn((url: string) => {
      if (url.includes("heartbeat")) return Promise.resolve(json({ success: true, status: "running" }));
      if (url.includes("receive-results")) { started.resolve(); return ack.promise; }
      return Promise.resolve(json({ success: true, status: "paused" }));
    }) });
    const s = state(); const run = h.runner.run(s); await started.promise;
    h.runner.cancel(); ack.resolve(json({ success: true, confirmed: true, status: "success" }));
    await expect(run).resolves.toMatchObject({ paused: true, aborted: true });
    expect(s.index).toBe(1); expect(s.successCount).toBe(1); expect(s.inFlight).toBeNull();
    expect(h.saves.at(-1)).toMatchObject({ status: "paused", pause: { source: "manual", autoResume: false } });
    expect(h.deps.clearState).not.toHaveBeenCalled();
  });

  it.each(["expired", "sessionFailed"])("%s pausa coleta inteira sem marcar milhares como erro", async flag => {
    const h = harness({ download: vi.fn(async () => ({ success: false, [flag]: true, error: "Sessão indisponível" })) });
    const s = state({ useFallback: true, clients: Array.from({ length: 3500 }, (_, i) => `T${i}`), totalClients: 3500 });
    await expect(h.runner.run(s)).resolves.toMatchObject({ paused: true });
    expect(h.deps.download).toHaveBeenCalledOnce(); expect(h.deps.fallback).not.toHaveBeenCalled();
    expect(s.index).toBe(0); expect(s.errorCount).toBe(0); expect(s.pause.autoResume).toBe(false);
    expect(h.deps.fetch.mock.calls.every(([url]: any) => url.includes("complete-job") || url.includes("heartbeat"))).toBe(true);
  });

  it("nova execução só remove cancelamento explicitamente depois da anterior encerrar", async () => {
    const h = harness(); h.runner.cancel(); await h.runner.run(state());
    expect(h.runner.resetCancellation()).toBe(true);
    await expect(h.runner.run(state({ jobId: "job2" }))).resolves.toMatchObject({ success: true, status: "completed" });
    expect(h.deps.download).toHaveBeenCalledOnce();
  });

  it("cancelamento não permite reset durante download em andamento", async () => {
    const started = deferred<void>(); const download = deferred<any>();
    const h = harness({ download: vi.fn(() => { started.resolve(); return download.promise; }) });
    const run = h.runner.run(state()); await started.promise;
    h.runner.cancel(); expect(h.runner.resetCancellation()).toBe(false);
    download.resolve({ success: false, aborted: true }); await run;
    expect(h.runner.resetCancellation()).toBe(true);
  });

  it("create aguardando ACK pode concluir após cancel mas nenhuma chamada normal prossegue", async () => {
    const started = deferred<void>(); const create = deferred<Response>();
    const h = harness({ fetch: vi.fn(() => { started.resolve(); return create.promise; }) });
    const request = h.runner.request(state(), "/api/totvs-extension/create-job", { allowOnAbort: true });
    await started.promise; h.runner.cancel(); create.resolve(json({ success: true, jobId: "job1", runId: "run1" }));
    await expect(request).resolves.toMatchObject({ kind: "ok" });
    await expect(h.runner.request(state(), "/api/totvs-extension/receive-results")).resolves.toMatchObject({ kind: "aborted" });
    expect(h.deps.fetch).toHaveBeenCalledOnce();
  });

  it("heartbeat não sobrepõe requisições e resposta antiga não cancela próxima execução", async () => {
    const download1 = deferred<any>(); const download2 = deferred<any>(); const heartbeat = deferred<Response>();
    const firstStarted = deferred<void>(); const secondStarted = deferred<void>(); const heartbeatStarted = deferred<void>();
    let count = 0; let heartbeatCount = 0;
    const h = harness({
      download: vi.fn(() => {
        if (++count === 1) { firstStarted.resolve(); return download1.promise; }
        secondStarted.resolve(); return download2.promise;
      }),
      fetch: vi.fn((url: string) => {
        if (url.includes("heartbeat") && ++heartbeatCount === 2) { heartbeatStarted.resolve(); return heartbeat.promise; }
        if (url.includes("heartbeat")) return Promise.resolve(json({ success: true, status: "running" }));
        return Promise.resolve(url.includes("receive-results") ? json({ success: true, confirmed: true, status: "success" })
          : json({ success: true, status: "completed", pendingCount: 0 }));
      }),
    });
    const first = h.runner.run(state()); await firstStarted.promise;
    const tick = h.deps.setInterval.mock.calls[0][0]; tick(); await heartbeatStarted.promise; tick();
    expect(h.deps.fetch.mock.calls.filter(([url]: any) => url.includes("heartbeat"))).toHaveLength(2);
    download1.resolve({ success: true, rows: [] }); await first;
    const second = h.runner.run(state({ jobId: "job2" })); await secondStarted.promise;
    heartbeat.resolve(json({}, 403));
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(h.deps.cancelDownload).not.toHaveBeenCalled();
    download2.resolve({ success: true, rows: [] });
    await expect(second).resolves.toMatchObject({ success: true });
  });
});
