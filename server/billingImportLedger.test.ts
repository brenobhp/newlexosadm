import { beforeEach, describe, expect, it, vi } from "vitest";
import { MySqlDialect } from "drizzle-orm/mysql-core";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  db: null as any,
  tx: null as any,
  transaction: vi.fn(),
  execute: vi.fn(),
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  insertValues: vi.fn(),
  duplicate: vi.fn(),
  updateSet: vi.fn(),
  updateWhere: vi.fn(),
  selectRows: [] as any[][],
  executeRows: [] as any[],
  events: new Map<string, any>(),
  telemetryError: null as Error | null,
}));

vi.mock("./db", () => ({ getDb: mocks.getDb }));

import {
  appendBillingLedgerResults,
  createResumableBillingJob,
  finishBillingJob,
  getBillingImportOverview,
  heartbeatBillingJob,
  prepareBillingResume,
  stopBillingJobManually,
} from "./billingImportLedger";

const dialect = new MySqlDialect();

function rawJob(overrides: Record<string, any> = {}) {
  return {
    id: "job-1",
    user_id: 7,
    status: "running",
    resumable: 1,
    run_id: "run-current",
    date_from: "2026-01-01",
    date_to: "2026-01-31",
    use_fallback: 1,
    total_clients: 2,
    processed_clients: 0,
    success_count: 0,
    error_count: 0,
    total_records: 0,
    paused_reason: null,
    ...overrides,
  };
}

function chainRows(rows: any[]) {
  const limit = vi.fn().mockResolvedValue(rows);
  const orderBy = vi.fn().mockResolvedValue(rows);
  const where = vi.fn(() => ({ limit, orderBy }));
  const leftJoin = vi.fn(() => ({ where }));
  const from = vi.fn(() => ({ where, leftJoin, orderBy }));
  return { from, where, limit, orderBy, leftJoin };
}

function nextSelect(...rows: any[][]) {
  mocks.selectRows.push(...rows);
}

function sqlText(query: any) {
  return dialect.sqlToQuery(query).sql.replace(/\s+/g, " ").trim();
}

function sqlParams(query: any) {
  return dialect.sqlToQuery(query).params;
}

function makeDb() {
  const db: any = {
    transaction: mocks.transaction,
    execute: mocks.execute,
    select: mocks.select,
    insert: mocks.insert,
    update: mocks.update,
  };

  mocks.select.mockImplementation(() => {
    const rows = mocks.selectRows.shift() || [];
    return chainRows(rows);
  });
  mocks.insert.mockImplementation(() => ({ values: mocks.insertValues }));
  mocks.insertValues.mockImplementation(() => ({ onDuplicateKeyUpdate: mocks.duplicate }));
  mocks.update.mockImplementation(() => ({ set: mocks.updateSet }));
  mocks.updateSet.mockImplementation(() => ({ where: mocks.updateWhere }));
  mocks.execute.mockImplementation(async (query: any) => {
    const text = sqlText(query), params = sqlParams(query);
    if (text.includes("totvs_job_events")) {
      if (mocks.telemetryError) throw mocks.telemetryError;
      if (text.startsWith("INSERT")) {
        const [eventId, jobId, runId, type, payloadJson, createdAt] = params;
        if (!mocks.events.has(eventId) || text.includes("run_id = VALUES")) mocks.events.set(eventId, { eventId, jobId, runId, type, payloadJson, createdAt });
        return [[]];
      }
      const rows = text.includes("WHERE event_id")
        ? [...mocks.events.values()].filter(row => row.eventId === params[0])
        : [...mocks.events.values()].filter(row => row.jobId === params[0] && ["activity", "client", "pause"].includes(row.type));
      return [rows.sort((a, b) => a.createdAt - b.createdAt)];
    }
    const next = mocks.executeRows.shift();
    if (next instanceof Error) throw next;
    return next ?? [[]];
  });
  mocks.transaction.mockImplementation(async (callback: (tx: any) => unknown) => callback(mocks.tx));
  mocks.tx = db;
  return db;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.selectRows = [];
  mocks.executeRows = [];
  mocks.events.clear();
  mocks.telemetryError = null;
  mocks.db = makeDb();
  mocks.getDb.mockResolvedValue(mocks.db);
  mocks.updateWhere.mockResolvedValue(undefined);
});

describe("createResumableBillingJob", () => {
  it("persiste job original e seleção saneada, ordenada e particionada em blocos de 300", async () => {
    const rawCodes = [" (vazio) ", " t002 ", "T001", "t002", " ", "T003"];
    rawCodes.push(...Array.from({ length: 601 }, (_, index) => ` c${String(index).padStart(3, "0")} `));

    const created = await createResumableBillingJob(7, "job-1", rawCodes, "2026-01-01", "2026-01-31", undefined, "run-original");

    expect(created).toEqual({ success: true, jobId: "job-1", runId: "run-original" });
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.insertValues.mock.calls[0][0]).toMatchObject({
      id: "job-1", userId: 7, status: "running", resumable: true,
      useFallback: true, runId: "run-original", dateFrom: "2026-01-01", dateTo: "2026-01-31",
      totalClients: 604,
    });

    const batches = mocks.insertValues.mock.calls.slice(1).map(call => call[0]);
    expect(batches.map(batch => batch.length)).toEqual([300, 300, 4]);
    expect(batches.flat().map((client: any) => client.codigoT)).toEqual([
      "T002", "T001", "T003", ...Array.from({ length: 601 }, (_, index) => `C${String(index).padStart(3, "0")}`),
    ]);
    expect(batches.flat().map((client: any) => client.position)).toEqual(Array.from({ length: 604 }, (_, index) => index));
    expect(batches.flat().every((client: any) => client.status === "pending" && client.jobId === "job-1")).toBe(true);
  });

  it("não retorna sucesso quando banco indisponível ou transação falha", async () => {
    mocks.getDb.mockResolvedValueOnce(null);
    await expect(createResumableBillingJob(7, "job-1", ["T1"], "2026-01-01", "2026-01-31"))
      .rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });

    mocks.transaction.mockRejectedValueOnce(new Error("insert failed"));
    await expect(createResumableBillingJob(7, "job-1", ["T1"], "2026-01-01", "2026-01-31"))
      .rejects.toThrow("insert failed");
  });
});

describe("appendBillingLedgerResults", () => {
  function ledgerResponses(job = rawJob(), client = { id: 19, status: "pending", error: null }) {
    mocks.executeRows.push([[job]]);
    nextSelect([client]);
  }

  function counts(total = 2, successes = 1, errors = 0, pending = 1, records = 3, failures: any[] = []) {
    // Successes sync clientes before refreshCounts runs the aggregate and error queries.
    mocks.executeRows.push([[]], [[{ total, successes, errors, pending, records }]], [failures]);
  }

  it("trava job antes de gravar, exige proprietário, execução atual e status running", async () => {
    ledgerResponses(rawJob({ user_id: 7, run_id: "run-current", status: "running", resumable: 1 }));
    counts();

    await appendBillingLedgerResults(7, "job-1", "t-1.00", [], null, "run-current");

    const firstQuery = mocks.execute.mock.calls[0][0];
    expect(sqlText(firstQuery)).toBe("SELECT * FROM totvs_jobs WHERE id = ? FOR UPDATE");
    expect(sqlParams(firstQuery)).toEqual(["job-1"]);
    expect(mocks.select).toHaveBeenCalledTimes(1);
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.update.mock.calls[0][0]).toBeDefined();

    const lockedWrites = mocks.insert.mock.invocationCallOrder[0] ?? Infinity;
    const lock = mocks.execute.mock.invocationCallOrder[0];
    expect(lock).toBeLessThan(lockedWrites);
  });

  it.each([
    ["outro administrador", rawJob({ user_id: 8 }), 7, "run-current", "FORBIDDEN"],
    ["runId obsoleto", rawJob({ run_id: "run-new" }), 7, "run-old", "CONFLICT"],
    ["job pausado manualmente", rawJob({ status: "paused", paused_reason: "manual" }), 7, "run-current", "CONFLICT"],
    ["execução revogada na parada", rawJob({ status: "paused", run_id: null, paused_reason: "manual" }), 7, "run-current", "CONFLICT"],
  ])("não reconhece resultado para %s", async (_label, job, userId, runId, code) => {
    mocks.executeRows.push([[job]]);

    await expect(appendBillingLedgerResults(userId, "job-1", "T1", [{ PRODUTO: "P" }], null, runId))
      .rejects.toMatchObject({ code });
    expect(mocks.select).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("recusa código que não pertence à seleção antes de qualquer dado ou ACK", async () => {
    mocks.executeRows.push([[rawJob()]]);
    nextSelect([]);

    await expect(appendBillingLedgerResults(7, "job-1", "T-MISSING", [], null, "run-current"))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("sucesso repetido é ACK idempotente sem escrita, contador ou heartbeat extra", async () => {
    ledgerResponses(rawJob(), { id: 19, status: "success", error: null });

    await expect(appendBillingLedgerResults(7, "job-1", "T1", [{ PRODUTO: "P" }], null, "run-current"))
      .resolves.toEqual({ success: true, confirmed: true, status: "success", alreadyConfirmed: true,
        previousStatus: "success", successCount: 0, errorCount: 0, pendingCount: 2, totalRecords: 0 });
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.execute).toHaveBeenCalledTimes(1);
  });

  it("mesmo erro repetido é ACK idempotente sem escrita ou contadores", async () => {
    ledgerResponses(rawJob(), { id: 19, status: "error", error: "TOTVS fora" });

    await expect(appendBillingLedgerResults(7, "job-1", "T1", [], "TOTVS fora", "run-current"))
      .resolves.toEqual({ success: true, confirmed: true, status: "error", alreadyConfirmed: true,
        previousStatus: "error", successCount: 0, errorCount: 0, pendingCount: 2, totalRecords: 0 });
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.execute).toHaveBeenCalledTimes(1);
  });

  it("sucesso vazio grava ACK com record_count zero sem linhas financeiras", async () => {
    ledgerResponses();
    counts(1, 1, 0, 0, 0);

    await expect(appendBillingLedgerResults(7, "job-1", "T1.00", [], null, "run-current"))
      .resolves.toMatchObject({ status: "success", alreadyConfirmed: false });

    expect(mocks.insert).not.toHaveBeenCalled();
    const clientUpdate = mocks.updateSet.mock.calls[0][0];
    expect(clientUpdate).toMatchObject({ status: "success", error: null, recordCount: 0 });
    expect(mocks.execute.mock.calls.some(call => sqlText(call[0]).includes("UPDATE clientes SET ultima_sync_faturamento = NOW()"))).toBe(true);
  });

  it("erro convertido em sucesso limpa erro e recalcula agregados sem GREATEST", async () => {
    ledgerResponses(rawJob(), { id: 19, status: "error", error: "anterior" });
    counts(1, 1, 0, 0, 2, []);

    await appendBillingLedgerResults(7, "job-1", "T1", [{ PRODUTO: "P1" }, { PRODUTO: "P2" }], null, "run-current");

    const clientUpdate = mocks.updateSet.mock.calls.find(call => call[0].status === "success")![0];
    expect(clientUpdate).toMatchObject({ status: "success", error: null, recordCount: 2 });
    const aggregate = mocks.execute.mock.calls.find(call => sqlText(call[0]).includes("SUM(status = 'success')"))![0];
    expect(sqlText(aggregate)).not.toContain("GREATEST");
    expect(mocks.updateSet.mock.calls.at(-1)![0]).toMatchObject({
      totalClients: 1, processedClients: 1, successCount: 1, errorCount: 0, totalRecords: 2, errorsJson: "[]",
    });
  });

  it("mapeia registros reais mantendo campos, datas, rates e source antes do ACK", async () => {
    ledgerResponses();
    counts(1, 1, 0, 0, 1);
    const source = {
      CLIEN_FATU: "T1.00", NOME_CLIEN: " Cliente ", CONTRATO: "C-9", PROPOSTA: "P-2",
      COND_PAGTO: "30D", PRODUTO: "SKU", DESCPRO: "Produto", QUANT: "2", UN: "UN",
      VAL_UNIT: "12.50", VAL_TOTAL: "25.00", PER_RATEIO: "45", QTD_RATEIO: "0.9",
      COMPET: "01/2026", RPS: "R", NF_ELETR: "NF", EMISSAO: "31/01/2026",
      VENCTO: "2026-02-15T10:00:00Z", PARCELA: "1", VAL_LIQD: "24", MENNOTA: "nota", SOURCE: "rps",
    };

    await appendBillingLedgerResults(7, "job-1", "T1", [source], null, "run-current");

    const values = mocks.insertValues.mock.calls[0][0];
    expect(values).toEqual([expect.objectContaining({
      userId: 7, jobId: "job-1", clienteFatu: "T1", nomeClien: "Cliente", contrato: "C-9", proposta: "P-2",
      condPagto: "30D", produto: "SKU", descpro: "Produto", quant: "2", un: "UN", valUnit: "12.50", valTotal: "25.00",
      perRateio: "45", qtdRateio: "0.9", compet: "01/2026", rps: "R", nfEletr: "NF", parcela: "1", valLiqd: "24", mennota: "nota",
      emissao: "2026-01-31", vencto: "2026-02-15", dateFrom: "2026-01-01", dateTo: "2026-01-31", source: "rps",
    })]);
    expect(mocks.duplicate).toHaveBeenCalledTimes(1);
    expect(mocks.insert.mock.invocationCallOrder[0]).toBeLessThan(mocks.update.mock.invocationCallOrder[0]);
  });

  it("limita apenas o resumo legado sem truncar o erro registrado por cliente", async () => {
    ledgerResponses();
    const message = "Falha de conexão ".repeat(100);
    mocks.executeRows.push([[{ total: 3500, successes: 0, errors: 3500, pending: 0, records: 0 }]],
      [Array.from({ length: 3500 }, (_, i) => ({ code: `T${i}`, error: message }))]);
    await appendBillingLedgerResults(7, "job-1", "T1", [], message, "run-current");
    const detail = mocks.updateSet.mock.calls[0][0];
    expect(detail.error).toBe(message.slice(0, 2000));
    const summary = mocks.updateSet.mock.calls.at(-1)![0];
    expect(Buffer.byteLength(summary.errorsJson, "utf8")).toBeLessThanOrEqual(48000);
    expect(summary.errorCount).toBe(3500);
  });

  it("falha de lote posterior rejeita transação e não confirma cliente", async () => {
    ledgerResponses();
    const financialInsert = mocks.insertValues
      .mockReturnValueOnce({ onDuplicateKeyUpdate: mocks.duplicate })
      .mockReturnValueOnce({ onDuplicateKeyUpdate: vi.fn().mockRejectedValue(new Error("batch 2 failed")) });
    // 51 records force 2 financial batches; no ACK is reached after second reject.
    await expect(appendBillingLedgerResults(7, "job-1", "T1", Array.from({ length: 51 }, (_, i) => ({ PRODUTO: `P${i}` })), null, "run-current"))
      .rejects.toThrow("batch 2 failed");
    expect(financialInsert).toHaveBeenCalledTimes(2);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
  });
});

describe("finishBillingJob", () => {
  function finishRows(job: any, aggregate: any, failures: any[] = []) {
    mocks.executeRows.push([[job]], [[aggregate]], [failures]);
  }

  it("conclusão atrasada não sobrescreve pausa com execução revogada", async () => {
    mocks.executeRows.push([[rawJob({ status: "paused", run_id: null, paused_reason: "manual" })]]);
    await expect(finishBillingJob(7, "job-1", { runId: "run-current" })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.execute).toHaveBeenCalledOnce();
  });

  it("heartbeat atrasado não reativa execução pausada manualmente", async () => {
    mocks.executeRows.push([[rawJob({ status: "paused", run_id: null, paused_reason: "manual" })]]);
    await expect(heartbeatBillingJob(7, "job-1", "run-current")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("pausa se há pendentes, conclui com erros e conclui manual sem pendentes", async () => {
    finishRows(rawJob(), { total: 2, successes: 1, errors: 0, pending: 1, records: 3 });
    await expect(finishBillingJob(7, "job-1", { runId: "run-current" })).resolves.toMatchObject({ status: "paused", pendingCount: 1 });
    expect(mocks.updateSet.mock.calls.at(-1)![0]).toMatchObject({ status: "paused", pausedReason: "Clientes pendentes de confirmação", completedAt: null });

    vi.clearAllMocks();
    mocks.selectRows = [];
    mocks.executeRows = [];
    mocks.db = makeDb();
    mocks.getDb.mockResolvedValue(mocks.db);
    finishRows(rawJob(), { total: 2, successes: 1, errors: 1, pending: 0, records: 3 }, [{ code: "T2", error: "falha" }]);
    await expect(finishBillingJob(7, "job-1", { runId: "run-current" })).resolves.toMatchObject({ status: "completed_with_errors", errorCount: 1 });
    expect(mocks.updateSet.mock.calls.at(-1)![0]).toMatchObject({ status: "completed_with_errors", pausedReason: null });

    vi.clearAllMocks();
    mocks.selectRows = [];
    mocks.executeRows = [];
    mocks.db = makeDb();
    mocks.getDb.mockResolvedValue(mocks.db);
    finishRows(rawJob(), { total: 1, successes: 1, errors: 0, pending: 0, records: 0 });
    await expect(finishBillingJob(7, "job-1", { paused: true, reason: "manual", runId: "run-current" }))
      .resolves.toMatchObject({ status: "paused" });
    expect(mocks.updateSet.mock.calls.at(-1)![0]).toMatchObject({ status: "paused", pausedReason: "manual", completedAt: null });
  });
});

describe("prepareBillingResume", () => {
  it("exclui sucessos, errors-only é seletivo, preserva snapshot e roda novo runId", async () => {
    mocks.executeRows.push([[rawJob({ date_from: "2026-03-01", date_to: "2026-03-31", use_fallback: 0, total_clients: 3, success_count: 1, error_count: 1 })]]);
    nextSelect([
      { codigoT: "OK", status: "success" }, { codigoT: "RETRY", status: "error" }, { codigoT: "WAIT", status: "pending" },
    ]);

    const plan = await prepareBillingResume(7, "job-1");
    expect(plan.clients).toEqual(["WAIT", "RETRY"]);
    expect(plan).toMatchObject({ jobId: "job-1", dateFrom: "2026-03-01", dateTo: "2026-03-31", useFallback: false, totalClients: 3, successCount: 1, errorCount: 1 });
    expect(plan.runId).toMatch(/^[0-9a-f-]{36}$/);
    expect(plan.runId).not.toBe("run-current");
    expect(mocks.updateSet.mock.calls[0][0]).toMatchObject({ runId: plan.runId, status: "running", pausedReason: null, completedAt: null });

    vi.clearAllMocks();
    mocks.selectRows = [];
    mocks.executeRows = [];
    mocks.db = makeDb();
    mocks.getDb.mockResolvedValue(mocks.db);
    mocks.executeRows.push([[rawJob()]]);
    nextSelect([{ codigoT: "OK", status: "success" }, { codigoT: "RETRY", status: "error" }, { codigoT: "WAIT", status: "pending" }]);
    await expect(prepareBillingResume(7, "job-1", "errors")).resolves.toMatchObject({ clients: ["RETRY"] });
  });

  it("recusa legado e seleção sem elegíveis sem atualizar job", async () => {
    mocks.executeRows.push([[rawJob({ resumable: 0 })]]);
    await expect(prepareBillingResume(7, "job-1")).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.update).not.toHaveBeenCalled();

    vi.clearAllMocks();
    mocks.selectRows = [];
    mocks.executeRows = [];
    mocks.db = makeDb();
    mocks.getDb.mockResolvedValue(mocks.db);
    mocks.executeRows.push([[rawJob()]]);
    nextSelect([{ codigoT: "OK", status: "success" }]);
    await expect(prepareBillingResume(7, "job-1")).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

describe("getBillingImportOverview", () => {
  it("mantém compatibilidade legado resumable false não-verdadeiro e relatório completed", async () => {
    nextSelect([{
      id: "legacy", userId: 7, status: "completed", resumable: false, errorsJson: JSON.stringify([
        { code: "T1", error: "falhou" }, { code: "T1", error: "duplicado" }, { error: "sem código" },
      ]),
      totalClients: 3, processedClients: 2, successCount: 1, errorCount: 1, totalRecords: 9,
      dateFrom: "2026-01-01", dateTo: "2026-01-31", useFallback: true, pausedReason: null, lastHeartbeatAt: null,
    }]);

    const overview = await getBillingImportOverview("legacy", 7);
    expect(overview).toMatchObject({ resumable: false, status: "completed", canResume: false, pendingCount: 1, totalRecords: 9, stale: false });
    expect(overview.clients).toEqual([{ code: "T1", name: null, status: "error", error: "duplicado", errorKind: "unknown", recordCount: 0, attempts: 1, updatedAt: null }]);
    expect(mocks.select).toHaveBeenCalledTimes(1);
  });

  it.each(["null", "{}", "true", "12", '"text"', "not JSON"])("histórico com errorsJson %s não derruba consulta nem inventa pendentes", async errorsJson => {
    nextSelect([{ id: "legacy", userId: 7, status: "completed", resumable: false, errorsJson,
      totalClients: 1003, processedClients: 1003, successCount: 974, errorCount: 29, totalRecords: 13296,
      dateFrom: "20260801", dateTo: "20261031", useFallback: true, pausedReason: null, lastHeartbeatAt: null }]);
    const overview = await getBillingImportOverview("legacy", 7);
    expect(overview).toMatchObject({ clients: [], resumable: false, canResume: false, pendingCount: 0,
      successCount: 974, errorCount: 29, totalRecords: 13296 });
    expect(mocks.select).toHaveBeenCalledOnce(); expect(mocks.update).not.toHaveBeenCalled(); expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("ignora erros legados sem código textual, mantendo registros válidos e contadores", async () => {
    nextSelect([{ id: "legacy", userId: 7, status: "completed", resumable: false,
      errorsJson: JSON.stringify([null, { code: {} }, { code: 123 }, { code: " " }, { code: "T1", error: "falha" }]),
      totalClients: 5, processedClients: 5, successCount: 0, errorCount: 5, totalRecords: 0 }]);
    const overview = await getBillingImportOverview("legacy", 7);
    expect(overview.clients.map(client => client.code)).toEqual(["T1"]); expect(overview.errorCount).toBe(5);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("importação ausente permanece NOT_FOUND e não vira histórico vazio", async () => {
    nextSelect([]);
    await expect(getBillingImportOverview("missing", 7)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

describe("v5.9.13 durable telemetry and fences", () => {
  const activity = (updatedAt = 100) => ({ currentClient: "T1", phase: "retry_network" as const, queueIndex: 0, queueTotal: 2, reprocessedFailures: 0, totalFailures: 1, cycle: 1, updatedAt });
  const diag = { name: "TypeError", message: 'fetch https://secret.test Bearer PRIVATE', stage: "download", attempt: 1, elapsedMs: 12 };
  function overviewJob(overrides: any = {}) { return { id: "job-1", userId: 7, status: "running", resumable: true, runId: "run-current", errorsJson: null,
    totalClients: 2, processedClients: 1, successCount: 0, errorCount: 1, totalRecords: 0, dateFrom: "2026-01-01", dateTo: "2026-01-31", useFallback: true,
    pausedReason: null, lastHeartbeatAt: Date.now(), ...overrides }; }

  it("erro→erro novo attemptId atualiza tentativa sem inflar counts; replay é idempotente com counts", async () => {
    mocks.executeRows.push([[rawJob({ processed_clients: 1, error_count: 1 })]], [[{ total: 2, successes: 0, errors: 1, pending: 1, records: 0 }]], [[{ code: "T1", error: "rede" }]]);
    nextSelect([{ id: 1, codigoT: "T1", status: "error", error: "rede", attempts: 2 }]);
    const metadata = { attemptId: "attempt-2", errorKind: "network" as const, diagnostics: [diag], activity: activity() };
    const ack = await appendBillingLedgerResults(7, "job-1", "T1", [], "rede", "run-current", metadata);
    expect(ack).toMatchObject({ previousStatus: "error", alreadyConfirmed: false, errorCount: 1, successCount: 0, pendingCount: 1, totalRecords: 0 });
    expect(mocks.updateSet.mock.calls.find(call => call[0].status === "error")![0]).toMatchObject({ error: "rede", recordCount: 0, updatedAt: expect.any(Number) });
    expect(mocks.insert).not.toHaveBeenCalled();
    const writes = mocks.updateSet.mock.calls.length;
    mocks.executeRows.push([[rawJob({ processed_clients: 1, error_count: 1 })]]);
    nextSelect([{ id: 1, codigoT: "T1", status: "error", error: "rede", attempts: 3 }]);
    expect(await appendBillingLedgerResults(7, "job-1", "T1", [], "rede", "run-current", metadata)).toMatchObject({ alreadyConfirmed: true, errorCount: 1, pendingCount: 1, previousStatus: "error" });
    expect(mocks.updateSet).toHaveBeenCalledTimes(writes);
    expect(JSON.stringify([...mocks.events.values()])).not.toMatch(/SECRET|PRIVATE|https:\/\//);
  });

  it("resume ordena pendentes, rede/timeout/unknown, definitivos; preserva snapshot/seleção e fences", async () => {
    mocks.executeRows.push([[rawJob({ total_clients: 6, processed_clients: 4, error_count: 3, success_count: 1, total_records: 9, use_fallback: 0 })]]);
    nextSelect([{ codigoT: "DEF", status: "error", error: "TOTVS não gerou ficha para o período" },
      { codigoT: "NET", status: "error", error: "Falha de rede no download TOTVS." }, { codigoT: "P2", status: "pending", error: null },
      { codigoT: "TIME", status: "error", error: "Timeout" }, { codigoT: "P1", status: "pending", error: null }, { codigoT: "OK", status: "success", error: null }]);
    const plan = await prepareBillingResume(7, "job-1");
    expect(plan.clients).toEqual(["P2", "P1", "NET", "TIME", "DEF"]);
    expect(plan).toMatchObject({ pendingCount: 2, totalRecords: 9, useFallback: false });
    expect(plan.clientStates).toHaveLength(6);
    expect(plan.clientStates?.find(row => row.code === "DEF")?.errorKind).toBe("permanent");
    mocks.executeRows.push([[rawJob({ user_id: 8 })]]);
    await expect(prepareBillingResume(7, "job-1")).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("pausa persistida sobrevive resume; autoResume só rede TOTVS mesmo run; manual nunca reabre", async () => {
    mocks.executeRows.push([[rawJob()]], [[{ total: 2, successes: 0, errors: 0, pending: 2, records: 0 }]], [[]]);
    await finishBillingJob(7, "job-1", { paused: true, reason: "totvs_download_network", runId: "run-current", pauseId: "pause-1", autoResume: true, activity: activity(),
      pauseHistory: [{ id: "pause-1", source: "totvs_download_network", message: "offline", at: 42, runId: "run-current", autoResume: true }] });
    mocks.executeRows.push([[rawJob({ status: "paused", paused_reason: "totvs_download_network" })]]);
    await expect(heartbeatBillingJob(7, "job-1", "run-current", { autoResume: true })).resolves.toMatchObject({ status: "running" });
    expect(mocks.updateSet.mock.calls.at(-1)![0]).toMatchObject({ status: "running", pausedReason: null });
    for (const overrides of [{ paused_reason: "manual" }, { paused_reason: "totvs_connection" }, { run_id: "run-new" }]) {
      mocks.executeRows.push([[rawJob({ status: "paused", paused_reason: "totvs_download_network", ...overrides })]]);
      await expect(heartbeatBillingJob(7, "job-1", "run-current", { autoResume: true })).rejects.toMatchObject({ code: "CONFLICT" });
    }
    mocks.executeRows.push([[rawJob()]]);
    nextSelect([{ codigoT: "T1", status: "pending", error: null }, { codigoT: "T2", status: "pending", error: null }]);
    const plan = await prepareBillingResume(7, "job-1");
    nextSelect([overviewJob({ runId: plan.runId })], [{ code: "T1", status: "pending", error: null }, { code: "T2", status: "pending", error: null }]);
    const overview = await getBillingImportOverview("job-1", 7);
    expect(overview.pauseHistory).toMatchObject([{ id: "pause-1", source: "totvs_download_network", runId: "run-current", autoResume: true, at: 42 }]);
    expect(overview.activity).toBeNull();
  });

  it("heartbeat diagnósticos não altera ledger/financeiro; mantém pausas ADM e protege atividade/fences", async () => {
    mocks.executeRows.push([[rawJob()]]);
    nextSelect([{ id: 1, codigoT: "T1", status: "pending" }]);
    await heartbeatBillingJob(7, "job-1", "run-current", { clientCode: "T1", errorKind: "network", diagnostics: [diag], diagnosticId: "diag-1", activity: activity(),
      pause: { id: "adm-pause", at: 42, source: "network", message: "ADM offline", autoResume: true } });
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.update.mock.calls.every(call => call[0] !== undefined)).toBe(true);
    expect(mocks.updateSet.mock.calls).toEqual([[{ lastHeartbeatAt: expect.any(Number) }]]);
    nextSelect([overviewJob()], [{ code: "T1", status: "pending", error: null }]);
    const overview = await getBillingImportOverview("job-1", 7);
    expect(overview.clients[0]).toMatchObject({ status: "pending", errorKind: "network", diagnostics: [{ name: "TypeError", message: expect.not.stringContaining("SECRET") }] });
    expect(overview.pauseHistory).toMatchObject([{ id: "adm-pause", at: 42 }]);
    expect(overview.activity).toMatchObject({ currentClient: "T1", phase: "retry_network", updatedAt: expect.any(Number) });
    const eventsBefore = mocks.events.size;
    for (const overrides of [{ user_id: 8 }, { run_id: "run-new" }, { status: "completed" }]) {
      mocks.executeRows.push([[rawJob(overrides)]]);
      await expect(heartbeatBillingJob(7, "job-1", "run-current", { activity: activity(200) })).rejects.toBeDefined();
      expect(mocks.events.size).toBe(eventsBefore);
    }
  });

  it("sem tabela opcional fallback funciona; erros DB não são engolidos", async () => {
    mocks.telemetryError = Object.assign(new Error("missing"), { code: "ER_NO_SUCH_TABLE" });
    mocks.executeRows.push([[rawJob()]]);
    await expect(heartbeatBillingJob(7, "job-1", "run-current", { activity: activity() })).resolves.toMatchObject({ success: true });
    mocks.telemetryError = new Error("permission denied");
    mocks.executeRows.push([[rawJob()]]);
    await expect(heartbeatBillingJob(7, "job-1", "run-current", { activity: activity() })).rejects.toThrow("permission denied");
  });

  it("parada manual do ADM preserva histórico e invalida run sem alterar contadores financeiros", async () => {
    mocks.executeRows.push([[rawJob()]]);
    await expect(stopBillingJobManually("job-1")).resolves.toEqual({ success: true });
    const pauses = [...mocks.events.values()].filter(event => event.type === "pause");
    expect(pauses).toHaveLength(1);
    expect(JSON.parse(pauses[0].payloadJson)).toMatchObject({ source: "manual", message: "Importação interrompida pelo usuário no ADM.", autoResume: false });
    expect(mocks.updateSet.mock.calls.at(-1)).toEqual([{ status: "paused", pausedReason: "manual", runId: null }]);
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.execute.mock.calls.some(([query]) => sqlText(query).includes("FOR UPDATE"))).toBe(true);
    mocks.executeRows.push([[rawJob({ status: "paused", paused_reason: "manual", run_id: null })]]);
    await stopBillingJobManually("job-1");
    expect([...mocks.events.values()].filter(event => event.type === "pause")).toHaveLength(1);
    mocks.executeRows.push([[rawJob({ status: "paused", paused_reason: "manual", run_id: null })]]);
    await expect(heartbeatBillingJob(7, "job-1", "run-current", { autoResume: true })).rejects.toMatchObject({ code: "CONFLICT" });
  });
});
