import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { classifyBillingError, orderBillingResumeClients } from "../shared/billingImport";

const source = readFileSync(new URL("../extensions/totvs/billing-runner.js", import.meta.url), "utf8");
const json = (data: any, status = 200) => new Response(JSON.stringify(data), { status });
const failure = (kind = "network") => ({ success: false, retryable: true, errorKind: kind,
  error: kind === "timeout" ? "Timeout TOTVS." : "Falha de rede no download TOTVS.",
  diagnostics: [{ name: "TypeError", message: "Failed to fetch", stage: "download", attempt: 1, elapsedMs: 12, at: 1000 }] });
function state(extra: Record<string, any> = {}) {
  return { type: "faturamento", status: "running", runId: "run1", jobId: "job1", appUrl: "https://adm.test",
    clients: ["T1"], originalClients: ["T1"], totalClients: 1, dateFrom: "20261101", dateTo: "20261130",
    useFallback: false, index: 0, successCount: 0, errorCount: 0, totalRecords: 0, inFlight: null, ...extra };
}
function harness(extra: Record<string, any> = {}) {
  const saves: any[] = [];
  let time = 1000;
  const deps = {
    fetch: vi.fn(async (url: string, options: any) => {
      const body = options?.body ? JSON.parse(options.body) : {};
      if (url.includes("heartbeat")) return json({ success: true, status: "running" });
      if (url.includes("receive-results")) return json({ success: true, confirmed: true, status: body.error ? "error" : "success" });
      if (url.includes("complete-job")) return json({ success: true, status: body.paused ? "paused" : "completed", pendingCount: 0 });
      return json({ runId: "run1", status: "running", clients: [{ code: "T1", status: "pending" }], totalClients: 1, pendingCount: 1 });
    }),
    getConfig: vi.fn(async () => ({ token: "dummy", appUrl: "https://adm.test" })),
    saveState: vi.fn(async (value: any) => { saves.push(JSON.parse(JSON.stringify(value))); }),
    clearState: vi.fn(async () => {}), download: vi.fn(async () => ({ success: true, rows: [] })),
    fallback: vi.fn(async () => ({ success: true, rows: [] })), cancelDownload: vi.fn(),
    sleep: vi.fn(async () => {}), setInterval: vi.fn(() => 1), clearInterval: vi.fn(),
    now: () => time, random: () => 0, ...extra,
  };
  const context = vm.createContext({ self: {}, AbortController, Blob, setTimeout, clearTimeout, setInterval, clearInterval, console });
  vm.runInContext(source, context);
  return { runner: context.self.BA360BillingRunner.create(deps), deps, saves, advance: () => { time += 30_001; },
    bodies: (path: string) => deps.fetch.mock.calls.filter(([url]: any) => url.includes(path)).map(([, options]: any) => JSON.parse(options.body)) };
}

describe("Billing runner prioritized durable queue", () => {
  it("mesma classificação legacy do shared; pending, repetíveis, definitivos estáveis", async () => {
    const messages = ["TOTVS não gerou ficha para o período", "Falha de rede no download TOTVS.", "Timeout TOTVS.",
      "Cliente não localizado", "Falha desconhecida", "Download TOTVS HTTP 503", "Arquivo vazio ou inválido", "XLSX) ilegível"];
    const clients = messages.map((error, i) => ({ code: `E${i}`, status: "error" as const, error }))
      .flatMap((client, i) => i === 2 ? [client, { code: "P1", status: "pending" as const, error: "" }] : [client]);
    clients.push({ code: "P2", status: "pending", error: "" });
    const h = harness({ fetch: vi.fn(async () => json({ runId: "run1", status: "running", clients, totalClients: clients.length })) });
    const s = state({ clients: clients.map(c => c.code), totalClients: clients.length });
    await h.runner.reconcile(s);
    expect(s.clients).toEqual(orderBillingResumeClients(clients).map(c => c.code));
    for (const client of clients) expect(s.errorKinds[client.code]).toBe(classifyBillingError(client.error));
  });

  it("559 sucessos/361 erros/2745 pendentes: pending primeiro e atividade avança sem erro→erro inflar", async () => {
    const clients = [
      ...Array.from({ length: 559 }, (_, i) => ({ code: `S${i}`, status: "success", recordCount: 1 })),
      ...Array.from({ length: 361 }, (_, i) => ({ code: `E${i}`, status: "error", error: "Falha de rede no download TOTVS." })),
      ...Array.from({ length: 2745 }, (_, i) => ({ code: `P${i}`, status: "pending" })),
    ];
    const h = harness({ fetch: vi.fn(async (url: string, options: any) => {
      if (url.includes("job-state")) return json({ runId: "run1", status: "running", clients, totalClients: 3665, successCount: 559, errorCount: 361, pendingCount: 2745, totalRecords: 7939 });
      if (url.includes("receive-results")) return json({ success: true, confirmed: true, status: "error", previousStatus: "pending", successCount: 559, errorCount: 362, pendingCount: 2744, totalRecords: 7939 });
      return json({ success: true, status: "running" });
    }), download: vi.fn(async (code: string) => code === "P0" ? ({ success: false, clientFailed: true, retryable: false, error: "Cliente não localizado" }) : ({ success: false, expired: true })) });
    const s = state({ clients: clients.filter(c => c.status !== "success").map(c => c.code), totalClients: 3665 });
    await expect(h.runner.run(s, { reconcile: true })).resolves.toMatchObject({ paused: true, authSource: "totvs_session" });
    expect(h.deps.download.mock.calls.map(([code]: any) => code)).toEqual(["P0", "P1"]);
    expect(s).toMatchObject({ successCount: 559, errorCount: 362, pendingCount: 2744, totalRecords: 7939 });
    expect(s.activity).toMatchObject({ queueIndex: 1, queueTotal: 3106, currentClient: "P1", phase: "paused", totalFailures: 361 });
    expect(h.bodies("heartbeat").some(body => body.activity?.queueIndex === 1)).toBe(true);
  });

  it("rede é deferida duas vezes sem ACK nem fallback; terceira falha confirma erro individual", async () => {
    let h: ReturnType<typeof harness>;
    h = harness({ download: vi.fn(async () => {
      expect(h.bodies("receive-results")).toHaveLength(0);
      return failure();
    }) });
    const s = state();
    await expect(h.runner.run(s)).resolves.toMatchObject({ success: true });
    expect(h.deps.download).toHaveBeenCalledTimes(3);
    expect(h.deps.fallback).not.toHaveBeenCalled();
    expect(h.bodies("receive-results")).toHaveLength(1);
    expect(h.bodies("receive-results")[0]).toMatchObject({ errorKind: "network", diagnostics: [{ ...failure().diagnostics[0], attempt: 3 }], activity: { cycle: 3 }, attemptId: expect.any(String) });
    expect(h.saves.filter(v => v.downloadRetryCounts?.T1 === 1 || v.downloadRetryCounts?.T1 === 2).every(v => v.errorCount === 0 && v.inFlight === null)).toBe(true);
    expect(s).toMatchObject({ errorCount: 1, pendingCount: 0, downloadRetryCounts: { T1: 3 } });
  });

  it("deferrals ficam no fim após reconcile; inFlight continua fixado com payload e attemptId", async () => {
    const payload = { clientCode: "E1", records: [{ PRODUTO: "P" }], error: null,
      metadata: { attemptId: "stable", activity: { phase: "confirming" } } };
    const clients = [{ code: "D1", status: "pending" }, { code: "E1", status: "error", error: "Falha de rede" },
      { code: "P1", status: "pending" }, { code: "E2", status: "error", error: "Cliente não localizado" }];
    const h = harness({ fetch: vi.fn(async () => json({ runId: "run1", status: "running", clients })) });
    const s = state({ clients: ["D1", "P1", "E1", "E2"], deferredClients: ["D1"], downloadRetryCounts: { D1: 2 }, inFlight: payload });
    await h.runner.reconcile(s);
    expect(s.clients).toEqual(["E1", "P1", "E2", "D1"]);
    expect(s.inFlight).toBe(payload);
    await h.runner.reconcile(s);
    expect(s.clients).toEqual(["E1", "P1", "E2", "D1"]);
    expect(s.downloadRetryCounts.D1).toBe(2);
    expect(s.inFlight.metadata.attemptId).toBe("stable");
  });

  it("cinco falhas consecutivas pausam sem ACK; retomadas preservam máximo três downloads por código", async () => {
    const clients = Array.from({ length: 6 }, (_, i) => ({ code: `T${i}`, status: "pending" }));
    const downloads: string[] = [];
    const h = harness({ download: vi.fn(async (code: string) => { downloads.push(code); return failure(); }),
      fetch: vi.fn(async (url: string, options: any) => {
        const body = options?.body ? JSON.parse(options.body) : {};
        if (url.includes("job-state")) return json({ runId: "run1", status: "running", clients, totalClients: 6, pendingCount: 6 });
        if (url.includes("receive-results")) return json({ success: true, confirmed: true, status: "error" });
        if (url.includes("complete-job")) return json({ success: true, status: body.paused ? "paused" : "completed", pendingCount: 0 });
        return json({ success: true, status: "running" });
      }) });
    const s = state({ clients: clients.map(c => c.code), totalClients: 6 });
    await expect(h.runner.run(s)).resolves.toMatchObject({ paused: true, authSource: "totvs_download_network" });
    expect(downloads).toEqual(["T0", "T1", "T2", "T3", "T4"]);
    expect(h.bodies("receive-results")).toHaveLength(0);
    expect(s).toMatchObject({ errorCount: 0, pendingCount: 6, pause: { autoResume: true, nextRetryAt: 31000 } });
    expect(s.clients).toEqual(["T5", "T0", "T1", "T2", "T3", "T4"]);
    expect(h.bodies("complete-job")[0]).toMatchObject({ reason: "totvs_download_network", pauseId: s.pause.id, activity: { phase: "paused" } });
    for (let restart = 0; restart < 4 && s.status === "paused"; restart++) {
      h.advance();
      const previousCalls = h.deps.fetch.mock.calls.length;
      await h.runner.run(s, { reconcile: true });
      const first = h.deps.fetch.mock.calls[previousCalls];
      if (restart < 3) expect(JSON.parse(first[1].body)).toMatchObject({ autoResume: true, pause: { source: "totvs_download_network" } });
    }
    for (const client of clients) expect(downloads.filter(code => code === client.code).length).toBeLessThanOrEqual(3);
    expect(Object.values(s.downloadRetryCounts).every(count => Number(count) <= 3)).toBe(true);
    expect(s.autoResumeAttempts).toBeLessThanOrEqual(3);
  });

  it("terceira falha interrompida pelo limiar é persistida antes da pausa e não baixa quarta vez", async () => {
    const h = harness({ download: vi.fn(async () => failure()) });
    const s = state({ downloadRetryCounts: { T1: 2 }, consecutiveNetworkFailures: 4 });
    await h.runner.run(s);
    expect(h.deps.download).toHaveBeenCalledOnce();
    expect(s.downloadRetryCounts.T1).toBe(3);
    expect(s.inFlight).toBeNull();
    expect(h.bodies("receive-results")).toHaveLength(0);
    h.advance();
    await h.runner.run(s, { reconcile: true });
    expect(h.deps.download).toHaveBeenCalledOnce();
    expect(h.bodies("receive-results")).toHaveLength(1);
    expect(s.errorCount).toBe(1);
  });

  it.each(["success", "permanent"])("%s zera streak, mas erro ACK não zera budget automático", async outcome => {
    const h = harness({ download: vi.fn(async () => outcome === "success" ? { success: true, rows: [] }
      : { success: false, clientFailed: true, retryable: false, error: "Cliente não localizado" }) });
    const s = state({ consecutiveNetworkFailures: 4, autoResumeAttempts: 2, downloadNetworkResumeAttempts: 2 });
    await h.runner.run(s);
    expect(s.consecutiveNetworkFailures).toBe(0);
    expect(s.autoResumeAttempts).toBe(outcome === "success" ? 0 : 2);
    expect(s.downloadNetworkResumeAttempts).toBe(outcome === "success" ? 0 : 2);
  });

  it.each(["error", "success"])("erro→%s usa mapa sem counts; registros não são duplicados", async status => {
    const h = harness({ download: vi.fn(async () => status === "success" ? { success: true, rows: [{ PRODUTO: "P" }] }
      : { success: false, clientFailed: true, retryable: false, error: "Cliente não localizado" }) });
    const s = state({ clientStatuses: { T1: "error" }, totalClients: 10, successCount: 5, errorCount: 1, pendingCount: 4, totalRecords: 8 });
    await h.runner.run(s);
    expect(s).toMatchObject({ successCount: status === "success" ? 6 : 5, errorCount: status === "success" ? 0 : 1,
      pendingCount: 4, totalRecords: status === "success" ? 9 : 8 });
  });

  it("ACK counts autoritativos substituem estimativa local", async () => {
    const h = harness({ fetch: vi.fn(async (url: string) => url.includes("receive-results")
      ? json({ success: true, confirmed: true, status: "success", previousStatus: "error", counts: { successCount: 560, errorCount: 360, pendingCount: 2745, totalRecords: 7940 } })
      : json({ success: true, status: url.includes("heartbeat") ? "running" : "completed", pendingCount: 0 })) });
    const s = state({ clientStatuses: { T1: "error" }, totalClients: 3665, successCount: 559, errorCount: 361, totalRecords: 7939 });
    await h.runner.run(s);
    expect(s).toMatchObject({ successCount: 560, errorCount: 360, pendingCount: 2745, totalRecords: 7940 });
  });

  it("ACK perdido mantém metadata estável e entrega retry não redownload", async () => {
    let sends = 0;
    const h = harness({ fetch: vi.fn(async (url: string) => {
      if (url.includes("receive-results") && ++sends <= 3) throw new Error("offline");
      if (url.includes("receive-results")) return json({ success: true, confirmed: true, status: "error" });
      return json({ success: true, status: url.includes("heartbeat") ? "running" : "completed", pendingCount: 0 });
    }), download: vi.fn(async () => ({ success: false, clientFailed: true, retryable: false, error: "Cliente não localizado" })) });
    const s = state();
    await h.runner.run(s);
    const metadata = JSON.parse(JSON.stringify(s.inFlight.metadata));
    await h.runner.run(s);
    expect(h.deps.download).toHaveBeenCalledOnce();
    expect(h.bodies("receive-results").every(body => body.attemptId === metadata.attemptId)).toBe(true);
    expect(h.bodies("receive-results").at(-1)).toMatchObject({ isRetry: true, errorKind: "permanent" });
    expect(s.errorCount).toBe(1);
  });

  it("sem fila mas pending no complete não informa sucesso nem apaga estado", async () => {
    const h = harness({ fetch: vi.fn(async () => json({ success: true, status: "completed", pendingCount: 1 })) });
    await expect(h.runner.run(state({ clients: [], index: 0 }))).resolves.toMatchObject({ paused: true, authSource: "server_paused" });
    expect(h.deps.clearState).not.toHaveBeenCalled();
  });

  it("pausa offline mantém outbox; heartbeat posterior confirma mesmos IDs sem registros fictícios", async () => {
    let offline = true;
    const h = harness({ fetch: vi.fn(async (url: string) => {
      if (offline) throw new Error("offline");
      if (url.includes("receive-results")) return json({ success: true, confirmed: true, status: "success" });
      return json({ success: true, status: url.includes("heartbeat") ? "running" : "completed", pendingCount: 0 });
    }) });
    const s = state();
    await h.runner.run(s);
    expect(s.pendingPauseHistory).toHaveLength(1);
    const id = s.pendingPauseHistory[0].id;
    expect(h.bodies("receive-results")).toHaveLength(0);
    offline = false;
    await h.runner.run(s);
    expect(h.bodies("heartbeat").some(body => body.pauseHistory?.some((pause: any) => pause.id === id))).toBe(true);
    expect(s.pendingPauseHistory).toHaveLength(0);
  });

  it("novo runId pode resetar budget; reconcile no mesmo run não reseta", async () => {
    const h = harness();
    const s = state({ retryBudgetRunId: "run1", downloadRetryCounts: { T1: 3 }, deferredClients: ["T1"], settledClients: ["X"] });
    await h.runner.reconcile(s);
    expect(s.downloadRetryCounts.T1).toBe(3);
    s.runId = "run2";
    h.deps.fetch.mockImplementation(async () => json({ runId: "run2", status: "running", clients: [{ code: "T1", status: "pending" }] }));
    await h.runner.reconcile(s);
    expect(s.downloadRetryCounts).toEqual({});
    expect(s.deferredClients).toEqual([]);
    expect(s.settledClients).toEqual([]);
  });

  it("fallback continua permitido somente após três falhas de transporte", async () => {
    let h: ReturnType<typeof harness>;
    h = harness({ download: vi.fn(async () => failure("timeout")), fallback: vi.fn(async () => {
      expect(h.deps.download).toHaveBeenCalledTimes(3);
      expect(h.saves.at(-1).downloadRetryCounts.T1).toBe(3);
      return { success: true, rows: [{ PRODUTO: "P" }] };
    }) });
    const s = state({ useFallback: true });
    await h.runner.run(s);
    expect(h.deps.fallback).toHaveBeenCalledOnce();
    expect(h.bodies("receive-results")[0]).toMatchObject({ error: null, records: [{ PRODUTO: "P" }] });
    expect(s).toMatchObject({ successCount: 1, errorCount: 0, consecutiveNetworkFailures: 0 });
  });

  it("budget automático esgotado pausa manualmente e ACK de erro não renova budget", async () => {
    const h = harness({ download: vi.fn(async () => failure()) });
    const s = state({ consecutiveNetworkFailures: 4, autoResumeAttempts: 3, downloadNetworkResumeAttempts: 3 });
    await h.runner.run(s);
    expect(s.pause).toMatchObject({ source: "totvs_download_network", autoResume: false, nextRetryAt: null });
    expect(h.bodies("complete-job")[0]).toMatchObject({ autoResume: false, nextRetryAt: null });
    expect(h.bodies("receive-results")).toHaveLength(0);
    expect(s.downloadRetryCounts.T1).toBe(1);
  });

  it("mantém fence de 8MB sem enviar ACK ou concluir indevidamente", async () => {
    const h = harness({ download: vi.fn(async () => ({ success: true, rows: [{ value: "x".repeat(8 * 1024 * 1024) }] })) });
    const s = state();
    await expect(h.runner.run(s)).resolves.toMatchObject({ paused: true, authSource: "storage" });
    expect(s.index).toBe(0);
    expect(h.bodies("receive-results")).toHaveLength(0);
    expect(h.bodies("complete-job")).toHaveLength(0);
    expect(h.deps.clearState).not.toHaveBeenCalled();
  });

  it("terminal inconsistente com pendingCount positivo não apaga estado", async () => {
    const h = harness({ fetch: vi.fn(async () => json({ runId: "run1", status: "completed", pendingCount: 1, clients: [] })) });
    await expect(h.runner.reconcile(state({ clients: [] }))).resolves.toMatchObject({ paused: true, authSource: "server" });
    expect(h.deps.clearState).not.toHaveBeenCalled();
  });

  it("reserva terceira tentativa antes do disparo; restart durante download nunca dispara quarta", async () => {
    let started!: () => void, finish!: (value: any) => void;
    const waiting = new Promise<void>(resolve => { started = resolve; });
    let original: ReturnType<typeof harness>;
    original = harness({ download: vi.fn(() => {
      expect(original.saves.at(-1)).toMatchObject({ downloadRetryCounts: { T1: 3 },
        pendingDownloadAttempt: { clientCode: "T1", attempt: 3, status: "reserved", runId: "run1" } });
      started();
      return new Promise(resolve => { finish = resolve; });
    }) });
    const run = original.runner.run(state({ downloadRetryCounts: { T1: 2 } }));
    await waiting;
    const restored = structuredClone(original.saves.at(-1));
    original.runner.cancel(); finish({ success: false, aborted: true }); await run;
    const restarted = harness();
    await expect(restarted.runner.run(restored, { reconcile: true })).resolves.toMatchObject({ success: true });
    expect(original.deps.download).toHaveBeenCalledOnce();
    expect(restarted.deps.download).not.toHaveBeenCalled();
    expect(restarted.bodies("receive-results")).toHaveLength(1);
    expect(restored.downloadRetryCounts.T1).toBe(3);
    expect(restored.pendingDownloadAttempt).toBeNull();
  });

  it.each([false, true])("recupera marker legacy de terceira chamada (resposta já processada=%s) sem cobrar duas vezes", async processed => {
    const h = harness();
    const s = state({ downloadRetryCounts: { T1: processed ? 3 : 2 },
      pendingDownloadAttempt: { clientCode: "T1", attemptId: "legacy-third" },
      deferredDownloads: processed ? { T1: { attemptId: "legacy-third", result: failure() } } : {} });
    await h.runner.run(s, { reconcile: true });
    expect(h.deps.download).not.toHaveBeenCalled();
    expect(s.downloadRetryCounts.T1).toBe(3);
    expect(h.bodies("receive-results")).toHaveLength(1);
  });

  it("resposta recebida antes do restart é reaproveitada sem virar falha ou novo download", async () => {
    const h = harness();
    const s = state({ downloadRetryCounts: { T1: 3 }, pendingDownloadAttempt: { runId: "run1", clientCode: "T1",
      attemptId: "third-received", attempt: 3, status: "received", result: { success: true, rows: [{ PRODUTO: "HUB" }] } } });
    await h.runner.run(s, { reconcile: true });
    expect(h.deps.download).not.toHaveBeenCalled();
    expect(h.bodies("receive-results")[0]).toMatchObject({ error: null, attemptId: "third-received", records: [{ PRODUTO: "HUB" }] });
    expect(s).toMatchObject({ successCount: 1, downloadRetryCounts: { T1: 3 } });
  });

  it("run explícito novo descarta reserva antiga e reabre orçamento, reconcile mesmo run não", async () => {
    const h = harness();
    const s = state({ retryBudgetRunId: "old-run", downloadRetryCounts: { T1: 3 }, pendingDownloadAttempt: {
      runId: "old-run", clientCode: "T1", attemptId: "old-third", attempt: 3, status: "reserved" } });
    await h.runner.run(s, { reconcile: true });
    expect(h.deps.download).toHaveBeenCalledOnce();
    expect(s.downloadRetryCounts.T1).toBe(1);
    expect(h.bodies("receive-results")[0].attemptId).not.toBe("old-third");
  });

  it("reabertura offline preserva pauseId/source e reagenda 30s; próxima tentativa reabre servidor ainda pausado", async () => {
    let offline = true, serverPaused = true;
    const h = harness({ fetch: vi.fn(async (url: string, options: any) => {
      const body = options?.body ? JSON.parse(options.body) : {};
      if (url.includes("heartbeat")) {
        if (offline) throw new Error("offline ao reabrir");
        if (body.autoResume) serverPaused = false;
        if (serverPaused) return json({ error: "Importação pausada" }, 409);
        return json({ success: true, status: "running" });
      }
      if (url.includes("job-state")) return json({ runId: "run1", status: serverPaused ? "paused" : "running", clients: [{ code: "T1", status: "pending" }] });
      if (url.includes("receive-results")) return json({ success: true, confirmed: true, status: "success" });
      return json({ success: true, status: "completed", pendingCount: 0 });
    }) });
    const s = state({ status: "paused", autoResumeAttempts: 1, downloadNetworkResumeAttempts: 1, networkResumeAttempts: 0,
      pause: { id: "original-pause", pauseId: "original-pause", source: "totvs_download_network", reason: "Cooldown TOTVS.",
        autoResume: true, nextRetryAt: 1000 }, downloadRetryCounts: { T1: 1 } });
    h.advance();
    await expect(h.runner.run(s, { reconcile: true })).resolves.toMatchObject({ paused: true, authSource: "totvs_download_network", autoResume: true, nextRetryAt: 61001 });
    expect(s).toMatchObject({ autoResumeAttempts: 1, networkResumeAttempts: 0, downloadNetworkResumeAttempts: 1,
      pause: { source: "totvs_download_network", pauseId: "original-pause", autoResume: true, nextRetryAt: 61001 } });
    expect(h.deps.fetch.mock.calls.some(([url]: any) => url.includes("job-state"))).toBe(false);
    expect(h.deps.download).not.toHaveBeenCalled();
    offline = false; h.advance(); s.downloadNetworkResumeAttempts++;
    const before = h.deps.fetch.mock.calls.length;
    await expect(h.runner.run(s, { reconcile: true })).resolves.toMatchObject({ success: true });
    expect(JSON.parse(h.deps.fetch.mock.calls[before][1].body)).toMatchObject({ autoResume: true, pause: { pauseId: "original-pause" } });
    expect(serverPaused).toBe(false);
    expect(h.deps.download).toHaveBeenCalledOnce();
    expect(s.downloadRetryCounts.T1).toBe(2);
  });

  it("reabertura offline não renova orçamento automático esgotado", async () => {
    const h = harness({ fetch: vi.fn(async () => { throw new Error("offline"); }) });
    const s = state({ status: "paused", autoResumeAttempts: 3, downloadNetworkResumeAttempts: 3,
      pause: { id: "same", pauseId: "same", source: "totvs_download_network", reason: "Cooldown TOTVS.", autoResume: true } });
    await expect(h.runner.run(s, { reconcile: true })).resolves.toMatchObject({ paused: true, authSource: "totvs_download_network", autoResume: false, nextRetryAt: null });
    expect(s.pause.pauseId).toBe("same");
    expect(s.autoResumeAttempts).toBe(3);
    expect(h.deps.download).not.toHaveBeenCalled();
  });

  it.each([[401, "adm_token"], [403, "forbidden"], [409, "server_paused"]])("reabertura HTTP %s não faz auto-resume", async (status, source) => {
    const h = harness({ fetch: vi.fn(async () => json({ error: "Importação pausada" }, Number(status))) });
    const s = state({ status: "paused", pause: { id: "old", pauseId: "old", source: "totvs_download_network", reason: "Cooldown TOTVS.", autoResume: true } });
    await expect(h.runner.run(s, { reconcile: true })).resolves.toMatchObject({ paused: true, authSource: source, autoResume: false, nextRetryAt: null });
    expect(h.deps.download).not.toHaveBeenCalled();
  });

  it("diagnóstico offline sobrevive restart e sucesso posterior, entregue com mesmo ID sem settings.extra", async () => {
    let offline = false;
    const first = harness({ download: vi.fn(async () => { offline = true; return failure(); }),
      fetch: vi.fn(async () => { if (offline) throw new Error("offline"); return json({ success: true, status: "running" }); }) });
    const s = state(); await first.runner.run(s);
    expect(first.deps.download).toHaveBeenCalledOnce();
    expect(first.bodies("receive-results")).toHaveLength(0);
    expect(s.pendingDiagnostics).toHaveLength(1);
    const diagnostic = structuredClone(s.pendingDiagnostics[0]);
    expect(first.bodies("heartbeat").some(body => body.diagnosticId === diagnostic.diagnosticId)).toBe(true);
    const restored = structuredClone(first.saves.at(-1));
    const second = harness();
    await expect(second.runner.run(restored, { reconcile: true })).resolves.toMatchObject({ success: true });
    expect(second.bodies("heartbeat").find(body => body.diagnosticId === diagnostic.diagnosticId)).toMatchObject(diagnostic);
    expect(restored.pendingDiagnostics).toEqual([]);
    expect(restored.deferredDownloads).toEqual({});
    expect(second.bodies("receive-results")).toHaveLength(1);
    expect(second.bodies("receive-results")[0].error).toBeNull();
  });

  it("diagnóstico só sai após ACK heartbeat explícito; sucesso de cliente não apaga outbox", async () => {
    let ack = false;
    const event = { jobId: "job1", runId: "run1", clientCode: "T1", diagnosticId: "stable-diag", errorKind: "network", diagnostics: failure().diagnostics };
    const h = harness({ fetch: vi.fn(async (url: string, options: any) => {
      const body = options?.body ? JSON.parse(options.body) : {};
      if (url.includes("heartbeat") && body.diagnosticId) return json(ack ? { success: true, status: "running" } : { status: "running" });
      if (url.includes("heartbeat")) return json({ success: true, status: "running" });
      if (url.includes("job-state")) return json({ runId: "run1", status: "running", clients: [] });
      if (url.includes("receive-results")) return json({ success: true, confirmed: true, status: "success" });
      return json({ success: true, status: "completed", pendingCount: 0 });
    }) });
    const s = state({ pendingDiagnostics: [event], deferredDownloads: { T1: { result: failure(), attemptId: "stable-diag", diagnosticQueued: true } } });
    await expect(h.runner.run(s)).resolves.toMatchObject({ paused: true, authSource: "network" });
    expect(s.pendingDiagnostics).toEqual([event]);
    expect(s.deferredDownloads).toEqual({});
    expect(h.deps.clearState).not.toHaveBeenCalled();
    expect(h.bodies("complete-job")).toHaveLength(0);
    ack = true;
    await expect(h.runner.run(s, { reconcile: true })).resolves.toMatchObject({ success: true });
    expect(s.pendingDiagnostics).toEqual([]);
    expect(h.deps.clearState).toHaveBeenCalledOnce();
    expect(h.bodies("heartbeat").filter(body => body.diagnosticId).every(body => body.diagnosticId === "stable-diag")).toBe(true);
  });

  it("novo run envia diagnóstico antigo pelo fence atual, preservando ID e cliente originais", async () => {
    const base = harness();
    const normal = base.deps.fetch.getMockImplementation()!;
    const h = harness({ fetch: vi.fn(async (url: string, options: any) => {
      const body = options?.body ? JSON.parse(options.body) : {};
      if (url.includes("heartbeat") && body.runId !== "run1") return json({ error: "runId obsoleto" }, 409);
      return normal(url, options);
    }) });
    const s = state({ retryBudgetRunId: "old-run", clients: ["T1"], deferredDownloads: {
      ORIGINAL: { result: failure(), attemptId: "original-diag" } } });
    await expect(h.runner.run(s, { reconcile: true })).resolves.toMatchObject({ success: true });
    expect(h.bodies("heartbeat").find(body => body.diagnosticId === "original-diag")).toMatchObject({
      jobId: "job1", runId: "run1", clientCode: "ORIGINAL", diagnosticId: "original-diag" });
    expect(h.saves.some(saved => saved.pendingDiagnostics?.some((event: any) => event.runId === "old-run" && event.diagnosticId === "original-diag"))).toBe(true);
    expect(s.pendingDiagnostics).toEqual([]);
  });

  it("outbox bounded nunca descarta evento sem ACK: aplica backpressure antes de novos downloads", async () => {
    const events = Array.from({ length: 100 }, (_, index) => ({ jobId: "job1", runId: "run1", clientCode: "T1",
      diagnosticId: `diag-${index}`, errorKind: "network", diagnostics: failure().diagnostics }));
    const h = harness({ fetch: vi.fn(async (url: string, options: any) => {
      const body = options?.body ? JSON.parse(options.body) : {};
      if (url.includes("heartbeat") && body.diagnosticId) throw new Error("telemetry offline");
      return json({ success: true, status: "running" });
    }) });
    const s = state({ pendingDiagnostics: structuredClone(events) });
    await expect(h.runner.run(s)).resolves.toMatchObject({ paused: true, authSource: "network" });
    expect(s.pendingDiagnostics).toEqual(events);
    expect(h.deps.download).not.toHaveBeenCalled();
    expect(h.bodies("receive-results")).toHaveLength(0);
  });

  it("substituir defer e confirmar cliente não perde diagnósticos anteriores offline", async () => {
    const h = harness({ download: vi.fn(async () => failure()), fetch: vi.fn(async (url: string, options: any) => {
      const body = options?.body ? JSON.parse(options.body) : {};
      if (url.includes("heartbeat") && body.diagnosticId) throw new Error("diagnostics offline");
      if (url.includes("heartbeat")) return json({ success: true, status: "running" });
      if (url.includes("receive-results")) return json({ success: true, confirmed: true, status: "error" });
      return json({ success: true, status: "completed_with_errors", pendingCount: 0 });
    }) });
    const s = state();
    await expect(h.runner.run(s)).resolves.toMatchObject({ paused: true, authSource: "network" });
    expect(s.pendingDiagnostics).toHaveLength(3);
    expect(new Set(s.pendingDiagnostics.map((event: any) => event.diagnosticId)).size).toBe(3);
    expect(s.pendingDiagnostics.map((event: any) => event.diagnostics[0].attempt)).toEqual([1, 2, 3]);
    expect(h.bodies("receive-results")).toHaveLength(1);
    expect(s.deferredDownloads).toEqual({});
    expect(h.bodies("complete-job")).toHaveLength(0);
    expect(h.deps.clearState).not.toHaveBeenCalled();
  });

  it("outbox nunca transmite diagnóstico vinculado a outro job", async () => {
    const h = harness();
    const event = { jobId: "foreign-job", runId: "old-run", clientCode: "T9", diagnosticId: "foreign-diag",
      errorKind: "network", diagnostics: failure().diagnostics };
    const s = state({ pendingDiagnostics: [event] });
    await expect(h.runner.run(s)).resolves.toMatchObject({ paused: true, authSource: "network" });
    expect(h.bodies("heartbeat").some(body => body.diagnosticId === "foreign-diag")).toBe(false);
    expect(s.pendingDiagnostics).toEqual([event]);
    expect(h.bodies("complete-job")).toHaveLength(0);
  });
  it("outbox serializada não sobrepõe heartbeat periódico enquanto espera ACK", async () => {
    let started!: () => void, release!: (value: Response) => void;
    const waiting = new Promise<void>(resolve => { started = resolve; });
    let active = 0, maximum = 0;
    const h = harness({ fetch: vi.fn(async (url: string, options: any) => {
      const body = options?.body ? JSON.parse(options.body) : {};
      if (url.includes("heartbeat")) {
        maximum = Math.max(maximum, ++active);
        try {
          if (body.diagnosticId) { started(); return await new Promise<Response>(resolve => { release = resolve; }); }
          return json({ success: true, status: "running" });
        } finally { active--; }
      }
      if (url.includes("receive-results")) return json({ success: true, confirmed: true, status: "success" });
      return json({ success: true, status: "completed", pendingCount: 0 });
    }) });
    const s = state({ pendingDiagnostics: [{ jobId: "job1", runId: "run1", clientCode: "T1", diagnosticId: "serial",
      errorKind: "network", diagnostics: failure().diagnostics }] });
    const run = h.runner.run(s); await waiting;
    const tick = h.deps.setInterval.mock.calls[0][0]; tick(); tick();
    expect(h.bodies("heartbeat")).toHaveLength(1);
    expect(s.pendingDiagnostics).toHaveLength(1);
    expect(h.deps.download).not.toHaveBeenCalled();
    release(json({ success: true, status: "running" }));
    await expect(run).resolves.toMatchObject({ success: true });
    expect(maximum).toBe(1);
    expect(s.pendingDiagnostics).toEqual([]);
  });
});
