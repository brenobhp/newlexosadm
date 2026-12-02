import { describe, expect, it, vi } from "vitest";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { hasBillingAttempt, isBillingTelemetryMissing, markBillingAttempt, readBillingTelemetry, recordBillingPause,
  sanitizeBillingActivity, sanitizeBillingDiagnostics, sanitizeBillingFinishOptions, sanitizeBillingHeartbeatOptions,
  sanitizeBillingMessage, sanitizeBillingResultMetadata, writeBillingActivity, writeBillingClientTelemetry } from "./billingTelemetry";

const dialect = new MySqlDialect();
function memoryTx() {
  const events = new Map<string, any>();
  const execute = vi.fn(async (query: any) => {
    const { sql, params } = dialect.sqlToQuery(query);
    if (sql.startsWith("INSERT")) {
      const [eventId, jobId, runId, type, payloadJson, createdAt] = params;
      if (!events.has(eventId) || sql.includes("run_id = VALUES")) events.set(eventId, { eventId, jobId, runId, type, payloadJson, createdAt });
      return [[]];
    }
    const types = sql.includes("'client'") ? ["activity", "client", "pause"] : ["activity", "pause"];
    return [[...events.values()].filter(row => sql.includes("WHERE event_id") ? row.eventId === params[0] : row.jobId === params[0] && types.includes(row.type))];
  });
  return { execute, events };
}
const activity = (updatedAt = 100) => ({ currentClient: "T1", phase: "retry_errors" as const, queueIndex: 2, queueTotal: 5, reprocessedFailures: 1, totalFailures: 3, cycle: 1, updatedAt });
const diagnostic = (message = "Failed to fetch") => ({ name: "TypeError", message, stage: "download", attempt: 2, elapsedMs: 1200 });

describe("billing telemetry sanitizers", () => {
  it("descarta desconhecidos, limita 12 diagnósticos e mensagens 400 sem credenciais/URLs", () => {
    const data = sanitizeBillingDiagnostics(Array.from({ length: 20 }, () => ({ ...diagnostic("x".repeat(500)), headers: { cookie: "SECRET" }, url: "https://private.test" })));
    expect(data).toHaveLength(12);
    expect(data.every(row => row.message.length === 400 && !('headers' in row) && !('url' in row))).toBe(true);
    for (const message of [
      'failed https://private.test?a=SECRET', 'Bearer SECRET', 'Cookie: a=SECRET; b=PRIVATE',
      '{"token":"SECRET"}', "{'authorization':'[REMOVIDO:CREDENCIAL]'}", 'refresh_token=SECRET', 'token SECRET',
      'Set-Cookie: a=SECRET; b=PRIVATE',
    ]) expect(sanitizeBillingMessage(message)).not.toMatch(/SECRET|PRIVATE|https:\/\//);
    expect(sanitizeBillingResultMetadata({ errorKind: "invalid", attemptId: {}, headers: {}, cookie: "SECRET" })).toEqual({});
  });

  it("rejeita valores fora dos limites, null, objetos, NaN e tipos numéricos string", () => {
    expect(sanitizeBillingDiagnostics([null, {}, { ...diagnostic(), attempt: -1 }, { ...diagnostic(), elapsedMs: Infinity }, { ...diagnostic(), attempt: "1" }])).toEqual([]);
    expect(sanitizeBillingActivity({ ...activity(), queueIndex: 10 })).toBeUndefined();
    expect(sanitizeBillingActivity({ ...activity(), currentClient: 'https://bad' })).toBeUndefined();
    expect(sanitizeBillingActivity({ ...activity(), cycle: NaN })).toBeUndefined();
    expect(sanitizeBillingHeartbeatOptions({ autoResume: "true", clientCode: {}, headers: { token: 'SECRET' }, pause: {} })).toEqual({});
    expect(sanitizeBillingFinishOptions({ paused: "false", aborted: "false", nextRetryAt: -1, cookie: "SECRET" })).toEqual({});
    const longId = `${"a".repeat(80)}:pause:1796238896529:2:abcd`;
    expect(sanitizeBillingResultMetadata({ attemptId: longId }).attemptId).toBe(longId);
  });
});

describe("transaction-injected billing telemetry", () => {
  it("progresso leve lê atividade e pausas sem carregar diagnósticos de milhares de clientes", async () => {
    const tx = memoryTx();
    await writeBillingActivity(tx, "job", "run", activity());
    await recordBillingPause(tx, "job", "run", { id: "manual", source: "manual", message: "Pausado", at: 100, autoResume: false });
    await writeBillingClientTelemetry(tx, "job", "run", "T1", { errorKind: "network", diagnostics: [diagnostic()] });
    const data = await readBillingTelemetry(tx, "job", false);
    expect(data.activity?.phase).toBe("retry_errors");
    expect(data.pauseHistory).toHaveLength(1);
    expect(data.clients.size).toBe(0);
    const last = dialect.sqlToQuery(tx.execute.mock.calls.at(-1)![0]);
    expect(last.sql).toContain("('activity', 'pause')");
    expect(last.sql).not.toContain("'client'");
  });
  it("deduplica pausas e preserva horário offline e run original em resume", async () => {
    const tx = memoryTx();
    const pause = { id: "pause-1", source: "network", message: "ADM indisponível", at: 100, runId: "run-old", autoResume: true };
    await recordBillingPause(tx, "job", "run-old", pause);
    await recordBillingPause(tx, "job", "run-new", { ...pause, message: "changed" });
    const data = await readBillingTelemetry(tx, "job");
    expect(tx.events.size).toBe(1);
    expect(data.pauseHistory).toEqual([pause]);
    const future = { ...pause, id: "future", at: Date.now() + 999_999 };
    await recordBillingPause(tx, "job", "run-new", future);
    expect((await readBillingTelemetry(tx, "job")).pauseHistory[1].at).toBeLessThanOrEqual(Date.now() + 120_000);
  });

  it("guarda updatedAt servidor; heartbeat antigo não sobrescreve ACK/fim nem troca run", async () => {
    const tx = memoryTx(), before = Date.now();
    await writeBillingActivity(tx, "job", "run-1", activity(100));
    await writeBillingActivity(tx, "job", "run-1", activity(110), "confirming");
    await writeBillingActivity(tx, "job", "run-1", activity(105));
    let data = await readBillingTelemetry(tx, "job");
    expect(data.activity).toMatchObject({ phase: "confirming", currentClient: null, runId: "run-1" });
    expect(data.activity!.updatedAt).toBeGreaterThanOrEqual(before);
    await writeBillingActivity(tx, "job", "run-1", undefined, "completed");
    await writeBillingActivity(tx, "job", "run-1", activity(110));
    expect((await readBillingTelemetry(tx, "job")).activity?.phase).toBe("completed");
    await writeBillingActivity(tx, "job", "run-2", activity(1));
    expect((await readBillingTelemetry(tx, "job")).activity).toMatchObject({ runId: "run-2", phase: "retry_errors" });
  });

  it("limita por cliente, deduplica diagnosticId mesmo após outro ID e tentativas por run", async () => {
    const tx = memoryTx();
    await writeBillingClientTelemetry(tx, "job", "run-1", "T1", { errorKind: "network", diagnostics: [diagnostic()], diagnosticId: "diag-1" });
    await writeBillingClientTelemetry(tx, "job", "run-1", "T1", { errorKind: "timeout", diagnostics: [diagnostic("timeout")], diagnosticId: "diag-2" });
    await writeBillingClientTelemetry(tx, "job", "run-1", "T1", { errorKind: "network", diagnostics: [diagnostic("must ignore")], diagnosticId: "diag-1" });
    const data = await readBillingTelemetry(tx, "job");
    expect(data.clients.get("T1")).toMatchObject({ errorKind: "timeout", diagnostics: [diagnostic(), diagnostic("timeout")] });
    expect(await hasBillingAttempt(tx, "job", "run-1", "T1", "attempt-1")).toBe(false);
    await markBillingAttempt(tx, "job", "run-1", "T1", "attempt-1");
    expect(await hasBillingAttempt(tx, "job", "run-1", "T1", "attempt-1")).toBe(true);
    expect(await hasBillingAttempt(tx, "job", "run-2", "T1", "attempt-1")).toBe(false);
  });

  it("fallback somente tabela ausente; falhas reais propagam para rollback", async () => {
    const missing = Object.assign(new Error("missing"), { code: "ER_NO_SUCH_TABLE", errno: 1146 });
    const tx = { execute: vi.fn().mockRejectedValue(missing) };
    expect(isBillingTelemetryMissing({ cause: missing })).toBe(true);
    expect((await readBillingTelemetry(tx, "job")).pauseHistory).toEqual([]);
    await expect(writeBillingActivity(tx, "job", "run", activity())).resolves.toBeUndefined();
    tx.execute.mockRejectedValue(new Error("connection lost"));
    await expect(readBillingTelemetry(tx, "job")).rejects.toThrow("connection lost");
    await expect(writeBillingActivity(tx, "job", "run", activity())).rejects.toThrow("connection lost");
  });
});
