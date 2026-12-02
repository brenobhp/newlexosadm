import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../extensions/totvs/billing-runner.js", import.meta.url), "utf8");
function state(overrides: Record<string, any> = {}) {
  return { type: "faturamento", status: "running", runId: "run1", jobId: "job1", appUrl: "https://adm.test",
    clients: ["T1"], originalClients: ["T1"], totalClients: 1, dateFrom: "20260901", dateTo: "20260930",
    useFallback: false, index: 0, successCount: 0, errorCount: 0, inFlight: null, ...overrides };
}
function response(data: any, status = 200) { return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } }); }
function harness(extra: Record<string, any> = {}) {
  const saves: any[] = [];
  const fetch = vi.fn(async (url: string, options?: any) => {
    if (url.includes("receive-results")) return response({ success: true, confirmed: true, status: "success" });
    if (url.includes("complete-job")) return response({ success: true, status: options?.body && JSON.parse(options.body).paused ? "paused" : "completed", successCount: 1, errorCount: 0, pendingCount: 0 });
    return response({ success: true, status: "running" });
  });
  const deps = { fetch, getConfig: vi.fn(async () => ({ token: "dummy-current", appUrl: "https://adm.test" })),
    saveState: vi.fn(async (value: any) => { saves.push(JSON.parse(JSON.stringify(value))); }), clearState: vi.fn(async () => {}),
    download: vi.fn(async () => ({ success: true, rows: [{ PRODUTO: "HUB", VAL_TOTAL: "100" }] })),
    sleep: vi.fn(async () => {}), setInterval: vi.fn(() => 1), clearInterval: vi.fn(), random: () => 0, ...extra };
  const context = vm.createContext({ self: {}, AbortController, Blob, setTimeout, clearTimeout, setInterval, clearInterval, console });
  vm.runInContext(source, context);
  const runner = context.self.BA360BillingRunner.create(deps);
  return { runner, deps, saves };
}

describe("Billing worker durable resume", () => {
  it("persiste payload antes do envio e só avança depois do ACK confirmado", async () => {
    const h = harness();
    const s = state();
    await expect(h.runner.run(s)).resolves.toMatchObject({ success: true, status: "completed" });
    expect(h.saves.some(v => v.inFlight?.clientCode === "T1" && v.index === 0)).toBe(true);
    expect(h.saves.some(v => v.inFlight === null && v.index === 1)).toBe(true);
    const firstSend = h.deps.fetch.mock.invocationCallOrder[0];
    expect(h.deps.saveState.mock.invocationCallOrder[0]).toBeLessThan(firstSend);
    expect(h.deps.clearState).toHaveBeenCalledOnce();
  });

  it("rede falha três vezes: mantém índice e payload sem concluir nem apagar estado", async () => {
    const h = harness({ fetch: vi.fn(async (url: string) => {
      if (url.includes("heartbeat")) return response({ success: true, status: "running" });
      throw new Error("offline");
    }) });
    const s = state();
    const result = await h.runner.run(s);
    expect(result).toMatchObject({ paused: true, authSource: "network" });
    expect(s.index).toBe(0);
    expect(s.inFlight.clientCode).toBe("T1");
    expect(s.pause.autoResume).toBe(true);
    expect(h.deps.fetch.mock.calls.filter(([url]: any) => url.includes("receive-results"))).toHaveLength(3);
    expect(h.deps.clearState).not.toHaveBeenCalled();
  });

  it("reabre worker: reenvia payload pendente antes de baixar novamente", async () => {
    const s = state({ inFlight: { clientCode: "T1", records: [{ PRODUTO: "HUB" }], error: null } });
    const h = harness({ fetch: vi.fn(async (url: string) => {
      if (url.includes("heartbeat")) return response({ success: true, status: "running" });
      if (url.includes("job-state")) return response({ runId: "run1", status: "running", clients: [{ code: "T1", status: "pending" }], successCount: 0, errorCount: 0 });
      if (url.includes("receive-results")) return response({ success: true, confirmed: true, status: "success" });
      return response({ success: true, status: "completed", pendingCount: 0, errorCount: 0 });
    }) });
    await expect(h.runner.run(s, { reconcile: true })).resolves.toMatchObject({ success: true });
    expect(h.deps.download).not.toHaveBeenCalled();
    expect(h.deps.fetch.mock.calls.map(([url]: any) => url).filter((url: string) => !url.includes("heartbeat"))).toEqual([
      "https://adm.test/api/totvs-extension/job-state?jobId=job1",
      "https://adm.test/api/totvs-extension/receive-results",
      "https://adm.test/api/totvs-extension/complete-job",
    ]);
  });

  it("ACK perdido mas servidor confirmou: replay idempotente fixado sem baixar cliente confirmado", async () => {
    const s = state({ clients: ["T1", "T2"], totalClients: 2, inFlight: { clientCode: "T1", records: [], error: null } });
    const h = harness({ fetch: vi.fn(async (url: string) => {
      if (url.includes("heartbeat")) return response({ success: true, status: "running" });
      if (url.includes("job-state")) return response({ runId: "run1", status: "running", clients: [{ code: "T1", status: "success" }, { code: "T2", status: "pending" }], successCount: 1, errorCount: 0 });
      if (url.includes("receive-results")) return response({ success: true, confirmed: true, status: "success" });
      return response({ success: true, status: "completed", pendingCount: 0, successCount: 2, errorCount: 0 });
    }) });
    const result = await h.runner.run(s, { reconcile: true });
    expect(result.successCount).toBe(2);
    expect(h.deps.download.mock.calls.map(([code]: any) => code)).toEqual(["T2"]);
    const sends = h.deps.fetch.mock.calls.filter(([url]: any) => url.includes("receive-results"));
    expect(sends.map(([, options]: any) => JSON.parse(options.body).clientCode)).toEqual(["T1", "T2"]);
    expect(s.successCount).toBe(2);
  });

  it("401 do ADM pausa e mantém o payload sem concluir", async () => {
    const h = harness({ fetch: vi.fn(async () => response({}, 401)) });
    const s = state();
    await expect(h.runner.run(s)).resolves.toMatchObject({ paused: true, authSource: "adm_token" });
    expect(s.index).toBe(0);
    expect(s.pause.autoResume).toBe(false);
    expect(h.deps.clearState).not.toHaveBeenCalled();
  });

  it("sessão TOTVS expirada pausa servidor sem confirmar o cliente", async () => {
    const h = harness({ download: vi.fn(async () => ({ success: false, expired: true })) });
    const s = state();
    await expect(h.runner.run(s)).resolves.toMatchObject({ paused: true, authSource: "totvs_session" });
    expect(h.deps.fetch.mock.calls.some(([url]: any) => url.includes("receive-results"))).toBe(false);
    const complete = h.deps.fetch.mock.calls.find(([url]: any) => url.includes("complete-job"));
    expect(JSON.parse(complete![1].body)).toMatchObject({ paused: true, reason: "totvs_session" });
    expect(h.deps.clearState).not.toHaveBeenCalled();
  });

  it("sucesso sem linhas é confirmado como zero registros", async () => {
    const h = harness({ download: vi.fn(async () => ({ success: true, rows: [] })) });
    const s = state();
    await expect(h.runner.run(s)).resolves.toMatchObject({ success: true });
    const send = h.deps.fetch.mock.calls.find(([url]: any) => url.includes("receive-results"));
    expect(JSON.parse(send![1].body)).toMatchObject({ records: [], error: null });
    expect(s.successCount).toBe(1);
  });

  it("não aceita HTTP 200 sem confirmação explícita de gravação", async () => {
    const h = harness({ fetch: vi.fn(async () => response({ success: true })) });
    const s = state();
    await expect(h.runner.run(s)).resolves.toMatchObject({ paused: true });
    expect(s.index).toBe(0);
    expect(h.deps.clearState).not.toHaveBeenCalled();
  });

  it("lê o token atual novamente em cada retentativa", async () => {
    const h = harness({ fetch: vi.fn().mockResolvedValueOnce(response({}, 503)).mockResolvedValueOnce(response({ success: true })),
      getConfig: vi.fn().mockResolvedValueOnce({ token: "old-dummy", appUrl: "https://adm.test" }).mockResolvedValueOnce({ token: "new-dummy", appUrl: "https://adm.test" }) });
    await h.runner.request(state(), "/api/totvs-extension/heartbeat");
    expect(h.deps.fetch.mock.calls[0][1].headers.Authorization).toBe("Bearer old-dummy");
    expect(h.deps.fetch.mock.calls[1][1].headers.Authorization).toBe("Bearer new-dummy");
  });

  it("HTML de proxy é retentado e classificado como falha transitória", async () => {
    const h = harness({ fetch: vi.fn(async () => new Response("<html>proxy</html>", { status: 200 })) });
    const result = await h.runner.request(state(), "/api/totvs-extension/heartbeat");
    expect(result.kind).toBe("network");
    expect(h.deps.fetch).toHaveBeenCalledTimes(3);
  });

  it("conclusão com erros já confirmada é recuperada sem repetir automaticamente os erros", async () => {
    const h = harness({ fetch: vi.fn(async () => response({ runId: "run1", status: "completed_with_errors", clients: [{ code: "T1", status: "error" }], successCount: 0, errorCount: 1 })) });
    await expect(h.runner.run(state(), { reconcile: true })).resolves.toMatchObject({ success: true, terminal: true, status: "completed_with_errors" });
    expect(h.deps.download).not.toHaveBeenCalled();
    expect(h.deps.clearState).toHaveBeenCalledOnce();
  });

  it("repetir somente erros não amplia seleção aos demais pendentes", async () => {
    const h = harness({ fetch: vi.fn(async (url: string) => {
      if (url.includes("heartbeat")) return response({ success: true, status: "running" });
      if (url.includes("job-state")) return response({ runId: "run1", status: "running", clients: [{ code: "T1", status: "error" }, { code: "T2", status: "pending" }] });
      if (url.includes("receive-results")) return response({ success: true, confirmed: true, status: "success" });
      return response({ success: true, status: "paused", pendingCount: 1 });
    }) });
    const s = state({ restrictSelection: true });
    await expect(h.runner.run(s, { reconcile: true })).resolves.toMatchObject({ paused: true });
    expect(h.deps.download.mock.calls.map(([code]: any) => code)).toEqual(["T1"]);
    expect(h.deps.clearState).not.toHaveBeenCalled();
  });

  it("credencial de outro endereço não recebe os dados desta importação", async () => {
    const h = harness({ getConfig: vi.fn(async () => ({ token: "dummy", appUrl: "https://other.test" })) });
    await expect(h.runner.request(state(), "/api/totvs-extension/heartbeat")).resolves.toMatchObject({ kind: "auth" });
    expect(h.deps.fetch).not.toHaveBeenCalled();
  });

  it("execução substituída não envia nem baixa clientes", async () => {
    const h = harness({ fetch: vi.fn(async () => response({ runId: "new-run", status: "running" })) });
    await expect(h.runner.run(state(), { reconcile: true })).resolves.toMatchObject({ paused: true, authSource: "stale_run" });
    expect(h.deps.download).not.toHaveBeenCalled();
    expect(h.deps.clearState).not.toHaveBeenCalled();
  });
});
