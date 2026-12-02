import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, asc, eq, sql } from "drizzle-orm";
import { getDb } from "./db";
import { clientes, totvsFaturamento, totvsJobClients, totvsJobs } from "../drizzle/schema";
import { normalizeClientCode, sanitizeClientCodes } from "../shared/clientCode";
import { classifyBillingError, orderBillingResumeClients, type BillingImportOverview, type BillingResumePlan, type BillingResultMetadata } from "../shared/billingImport";
import { mapBillingRecords } from "./billingRecordMapper";
import { hasBillingAttempt, markBillingAttempt, newBillingPause, readBillingTelemetry, recordBillingPause,
  sanitizeBillingFinishOptions, sanitizeBillingHeartbeatOptions, sanitizeBillingResultMetadata,
  writeBillingActivity, writeBillingClientTelemetry, type BillingFinishOptions, type BillingHeartbeatOptions } from "./billingTelemetry";

async function database() {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Banco indisponível" });
  return db;
}

export async function getBillingJob(jobId: string, userId?: number) {
  const db = await database();
  const [job] = await db.select().from(totvsJobs).where(eq(totvsJobs.id, jobId)).limit(1);
  if (!job) throw new TRPCError({ code: "NOT_FOUND", message: "Importação não encontrada" });
  if (userId !== undefined && job.userId !== userId) throw new TRPCError({ code: "FORBIDDEN", message: "Importação de outro administrador" });
  return job;
}

export async function createResumableBillingJob(userId: number, jobId: string, codes: string[], dateFrom: string, dateTo: string, useFallback = true, proposedRunId?: string) {
  const db = await database();
  const clients = sanitizeClientCodes(codes).map(code => code.replace(/\.0+$/, ""));
  const selection = [...new Set(clients)];
  if (!clients.length || clients.some(code => code.length > 50) || !/^[A-Za-z0-9_-]{1,50}$/.test(jobId)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Selecione Códigos T válidos e um jobId de até 50 caracteres" });
  }
  const runId = proposedRunId || randomUUID();
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(runId)) throw new TRPCError({ code: "BAD_REQUEST", message: "runId inválido" });
  await db.transaction(async tx => {
    await tx.insert(totvsJobs).values({ id: jobId, userId, totalClients: selection.length, dateFrom, dateTo,
      status: "running", resumable: true, useFallback, runId, lastHeartbeatAt: Date.now() });
    for (let offset = 0; offset < selection.length; offset += 300) {
      await tx.insert(totvsJobClients).values(selection.slice(offset, offset + 300).map((codigoT, index) => ({
        jobId, codigoT, position: offset + index, status: "pending",
      })));
    }
  }).catch(async err => {
    if (err?.code !== "ER_DUP_ENTRY" && err?.errno !== 1062) throw err;
    const existing = await getBillingJob(jobId, userId);
    if (!existing.resumable || existing.runId !== runId || existing.dateFrom !== dateFrom || existing.dateTo !== dateTo || existing.useFallback !== useFallback) {
      throw new TRPCError({ code: "CONFLICT", message: "jobId já pertence a outra execução. Retome pelo histórico." });
    }
    const previous = await db.select({ code: totvsJobClients.codigoT }).from(totvsJobClients)
      .where(eq(totvsJobClients.jobId, jobId)).orderBy(asc(totvsJobClients.position));
    if (JSON.stringify(previous.map(row => row.code)) !== JSON.stringify(selection)) {
      throw new TRPCError({ code: "CONFLICT", message: "A seleção desta importação já foi definida e não pode ser substituída." });
    }
  });
  return { success: true as const, jobId, runId };
}

/** Serializes state changes per job; runId fences workers from a previous resume. */
async function lockedJob(tx: any, userId: number, jobId: string, runId?: string, requireRunning = true) {
  const [rows] = await tx.execute(sql`SELECT * FROM totvs_jobs WHERE id = ${jobId} FOR UPDATE`) as any;
  const job = rows?.[0];
  if (!job) throw new TRPCError({ code: "NOT_FOUND", message: "Importação não encontrada" });
  if (Number(job.user_id) !== userId) throw new TRPCError({ code: "FORBIDDEN", message: "Importação de outro administrador" });
  if (job.resumable && (!runId || job.run_id !== runId)) {
    throw new TRPCError({ code: "CONFLICT", message: "Esta execução foi substituída. Retome a importação pelo histórico." });
  }
  if (requireRunning && job.status !== "running") throw new TRPCError({ code: "CONFLICT", message: "Importação pausada ou encerrada. Retome pelo histórico." });
  return job;
}

async function refreshCounts(tx: any, jobId: string) {
  const [rows] = await tx.execute(sql`
    SELECT COUNT(*) AS total,
      SUM(status = 'success') AS successes, SUM(status = 'error') AS errors,
      SUM(status = 'pending') AS pending,
      COALESCE(SUM(CASE WHEN status = 'success' THEN record_count ELSE 0 END),0) AS records
    FROM totvs_job_clients WHERE job_id = ${jobId}
  `) as any;
  const row = rows[0];
  const counts = { total: Number(row.total), success: Number(row.successes || 0), error: Number(row.errors || 0), pending: Number(row.pending || 0), records: Number(row.records || 0) };
  const [failures] = await tx.execute(sql`SELECT codigo_t AS code, error FROM totvs_job_clients WHERE job_id = ${jobId} AND status = 'error' ORDER BY position`) as any;
  // errors_json is legacy TEXT (64 KiB); full, untruncated errors remain in the per-client ledger.
  const summary: { code: string; error: string }[] = [];
  for (const failure of failures) {
    const item = { code: String(failure.code), error: String(failure.error || "").slice(0, 300) };
    if (Buffer.byteLength(JSON.stringify([...summary, item]), "utf8") > 48000) break;
    summary.push(item);
  }
  await tx.update(totvsJobs).set({ totalClients: counts.total, processedClients: counts.success + counts.error,
    successCount: counts.success, errorCount: counts.error, totalRecords: counts.records,
    errorsJson: JSON.stringify(summary), lastHeartbeatAt: Date.now() }).where(eq(totvsJobs.id, jobId));
  return counts;
}

function jobCounts(job: any) {
  return { pending: Math.max(0, Number(job.total_clients) - Number(job.processed_clients)), error: Number(job.error_count),
    success: Number(job.success_count), total: Number(job.total_clients), records: Number(job.total_records) };
}
function acknowledgementCounts(counts: ReturnType<typeof jobCounts>) {
  return { successCount: counts.success, errorCount: counts.error, pendingCount: counts.pending, totalRecords: counts.records };
}

export async function appendBillingLedgerResults(userId: number, jobId: string, code: string, records: Record<string, any>[], error: string | null, runId?: string, rawMetadata?: BillingResultMetadata) {
  const db = await database();
  const clientCode = normalizeClientCode(code.replace(/\.0+$/, ""));
  if (!clientCode || !Array.isArray(records)) throw new TRPCError({ code: "BAD_REQUEST", message: "Código T ou registros inválidos" });
  const metadata = sanitizeBillingResultMetadata(rawMetadata);
  return db.transaction(async tx => {
    const job = await lockedJob(tx, userId, jobId, runId);
    const [client] = await tx.select().from(totvsJobClients)
      .where(and(eq(totvsJobClients.jobId, jobId), eq(totvsJobClients.codigoT, clientCode))).limit(1);
    if (!client) throw new TRPCError({ code: "BAD_REQUEST", message: "Cliente não pertence à seleção desta importação" });
    const previousStatus = client.status;
    const duplicate = client.status === "success" || (metadata.attemptId
      ? await hasBillingAttempt(tx, jobId, runId || "", clientCode, metadata.attemptId)
      : error && client.status === "error" && client.error === error.slice(0, 2000));
    if (duplicate) {
      return { success: true as const, confirmed: true as const, status: client.status as "success" | "error", alreadyConfirmed: true,
        previousStatus, ...acknowledgementCounts(jobCounts(job)) };
    }
    if (!error) {
      const values = mapBillingRecords(userId, jobId, clientCode, records, job.date_from || "", job.date_to || "");
      for (let i = 0; i < values.length; i += 50) {
        await tx.insert(totvsFaturamento).values(values.slice(i, i + 50)).onDuplicateKeyUpdate({ set: {
          userId: sql`VALUES(user_id)`, jobId: sql`VALUES(job_id)`, nomeClien: sql`VALUES(nome_clien)`,
          proposta: sql`VALUES(proposta)`, condPagto: sql`VALUES(cond_pagto)`, descpro: sql`VALUES(descpro)`,
          quant: sql`VALUES(quant)`, un: sql`VALUES(un)`, valUnit: sql`VALUES(val_unit)`, valTotal: sql`VALUES(val_total)`,
          perRateio: sql`VALUES(per_rateio)`, qtdRateio: sql`VALUES(qtd_rateio)`, rps: sql`VALUES(rps)`,
          emissao: sql`VALUES(emissao)`, vencto: sql`VALUES(vencto)`, valLiqd: sql`VALUES(val_liqd)`,
          mennota: sql`VALUES(mennota)`, dateFrom: sql`VALUES(date_from)`, dateTo: sql`VALUES(date_to)`, source: sql`VALUES(source)`,
        } });
      }
      await tx.execute(sql`UPDATE clientes SET ultima_sync_faturamento = NOW() WHERE codigo_t = ${clientCode}`);
    }
    const status = error ? "error" : "success";
    await tx.update(totvsJobClients).set({ status, error: error ? error.slice(0, 2000) : null,
      recordCount: error ? 0 : records.length, attempts: sql`${totvsJobClients.attempts} + 1`, updatedAt: Date.now() })
      .where(eq(totvsJobClients.id, client.id));
    const counts = await refreshCounts(tx, jobId);
    if (metadata.attemptId) await markBillingAttempt(tx, jobId, runId || "", clientCode, metadata.attemptId);
    if (rawMetadata) {
      await writeBillingClientTelemetry(tx, jobId, runId || "", clientCode, metadata);
      await writeBillingActivity(tx, jobId, runId || "", metadata.activity, "confirming");
    }
    return { success: true as const, confirmed: true as const, status, alreadyConfirmed: false,
      previousStatus, ...acknowledgementCounts(counts) };
  });
}

export async function getBillingImportOverview(jobId: string, viewerId: number): Promise<BillingImportOverview> {
  const db = await database();
  const job = await getBillingJob(jobId);
  const rows = job.resumable ? await db.select({ code: totvsJobClients.codigoT, name: clientes.nome,
    status: totvsJobClients.status, error: totvsJobClients.error, recordCount: totvsJobClients.recordCount,
    attempts: totvsJobClients.attempts, updatedAt: totvsJobClients.updatedAt,
  }).from(totvsJobClients).leftJoin(clientes, eq(clientes.codigoT, totvsJobClients.codigoT))
    .where(eq(totvsJobClients.jobId, jobId)).orderBy(asc(totvsJobClients.position)) : [];
  let legacyErrors: any[] = [];
  try {
    const parsed: unknown = job.errorsJson ? JSON.parse(job.errorsJson) : [];
    legacyErrors = Array.isArray(parsed) ? parsed : [];
  } catch { /* Don't crash a historical report. */ }
  const clients = job.resumable ? rows.map(row => ({ ...row, status: row.status as "pending" | "error" | "success" })) :
    [...new Map(legacyErrors.filter(e => typeof e?.code === "string" && e.code.trim()).map(e => [e.code, { code: e.code, name: null, status: "error" as const,
      error: String(e.error || "Falha no histórico legado"), recordCount: 0, attempts: 1, updatedAt: null }])).values()] as any[];
  const telemetry = await readBillingTelemetry(db, jobId);
  for (const client of clients) {
    const details = telemetry.clients.get(client.code);
    if (client.status === "error" || details) client.errorKind = classifyBillingError(client.error, details?.errorKind);
    if (details) client.diagnostics = details.diagnostics;
  }
  const pendingCount = job.resumable ? clients.filter(c => c.status === "pending").length : Math.max(0, job.totalClients - job.processedClients);
  const heartbeat = job.lastHeartbeatAt ?? null;
  return { jobId, status: job.status, reason: job.pausedReason, resumable: job.resumable,
    canResume: job.resumable && job.userId === viewerId && clients.some(c => c.status !== "success"),
    stale: job.status === "running" && !!heartbeat && Date.now() - heartbeat > 120000,
    dateFrom: job.dateFrom || "", dateTo: job.dateTo || "", useFallback: job.useFallback,
    totalClients: job.totalClients, successCount: job.successCount, errorCount: job.errorCount,
    pendingCount, totalRecords: job.totalRecords, lastHeartbeatAt: heartbeat,
    activity: telemetry.activity?.runId === (job.runId || "") ? telemetry.activity : null, pauseHistory: telemetry.pauseHistory, clients };
}

export async function prepareBillingResume(userId: number, jobId: string, mode: "unfinished" | "errors" = "unfinished"): Promise<BillingResumePlan> {
  const db = await database();
  return db.transaction(async tx => {
    const [rows] = await tx.execute(sql`SELECT * FROM totvs_jobs WHERE id = ${jobId} FOR UPDATE`) as any;
    const job = rows?.[0];
    if (!job) throw new TRPCError({ code: "NOT_FOUND", message: "Importação não encontrada" });
    if (Number(job.user_id) !== userId) throw new TRPCError({ code: "FORBIDDEN", message: "Somente o administrador que iniciou pode retomar esta importação" });
    if (!job.resumable) throw new TRPCError({ code: "BAD_REQUEST", message: "Histórico legado sem seleção completa. Não é possível inferir todos os pendentes com segurança." });
    const pending = await tx.select().from(totvsJobClients).where(eq(totvsJobClients.jobId, jobId)).orderBy(asc(totvsJobClients.position));
    const telemetry = await readBillingTelemetry(tx, jobId);
    const clientStates = pending.map(c => ({ code: c.codigoT, status: c.status as "pending" | "error" | "success", error: c.error,
      errorKind: classifyBillingError(c.error, telemetry.clients.get(c.codigoT)?.errorKind) }));
    const selected = orderBillingResumeClients(clientStates.filter(c => mode === "errors" ? c.status === "error" : c.status !== "success")).map(c => c.code);
    if (!selected.length) throw new TRPCError({ code: "BAD_REQUEST", message: "Não há clientes elegíveis para retomar" });
    const runId = randomUUID();
    await tx.update(totvsJobs).set({ runId, status: "running", pausedReason: null, completedAt: null, lastHeartbeatAt: Date.now() }).where(eq(totvsJobs.id, jobId));
    return { jobId, runId, clients: selected, dateFrom: job.date_from || "", dateTo: job.date_to || "",
      useFallback: !!job.use_fallback, totalClients: Number(job.total_clients), successCount: Number(job.success_count), errorCount: Number(job.error_count),
      pendingCount: clientStates.filter(c => c.status === "pending").length, totalRecords: Number(job.total_records), clientStates };
  });
}

export async function heartbeatBillingJob(userId: number, jobId: string, runId?: string, rawOptions?: BillingHeartbeatOptions) {
  const db = await database();
  const options = sanitizeBillingHeartbeatOptions(rawOptions);
  await db.transaction(async tx => {
    const job = await lockedJob(tx, userId, jobId, runId, false);
    const mayAutoResume = options.autoResume === true && job.status === "paused" && job.paused_reason === "totvs_download_network" && !!runId && job.run_id === runId;
    if (job.status !== "running" && !mayAutoResume) throw new TRPCError({ code: "CONFLICT", message: "Importação pausada ou encerrada. Retome pelo histórico." });
    if (options.clientCode) {
      const [client] = await tx.select().from(totvsJobClients).where(and(eq(totvsJobClients.jobId, jobId), eq(totvsJobClients.codigoT, options.clientCode))).limit(1);
      if (!client) throw new TRPCError({ code: "BAD_REQUEST", message: "Cliente não pertence à seleção desta importação" });
      await writeBillingClientTelemetry(tx, jobId, runId || "", options.clientCode, options);
    }
    if (options.pause) await recordBillingPause(tx, jobId, runId || "", options.pause);
    for (const pause of options.pauseHistory || []) await recordBillingPause(tx, jobId, runId || "", pause);
    await writeBillingActivity(tx, jobId, runId || "", options.activity);
    await tx.update(totvsJobs).set({ lastHeartbeatAt: Date.now(), ...(mayAutoResume ? { status: "running", pausedReason: null, completedAt: null } : {}) }).where(eq(totvsJobs.id, jobId));
  });
  return { success: true as const, status: "running" };
}

export async function finishBillingJob(userId: number, jobId: string, rawOptions: BillingFinishOptions = {}) {
  const db = await database();
  const options = sanitizeBillingFinishOptions(rawOptions);
  return db.transaction(async tx => {
    const job = await lockedJob(tx, userId, jobId, options.runId, false);
    const counts = job.resumable ? await refreshCounts(tx, jobId) : jobCounts(job);
    const paused = options.paused || options.aborted || (job.resumable && counts.pending > 0) || job.status === "paused" || job.status === "stopped";
    const status = paused ? "paused" : job.resumable && counts.error > 0 ? "completed_with_errors" : "completed";
    // An old completion cannot turn a manual pause into an auto-resumable network pause.
    const existingManual = ["paused", "stopped"].includes(job.status) && job.paused_reason !== "totvs_download_network";
    const reason = paused ? String(existingManual ? job.paused_reason || "manual" : options.reason || (options.aborted ? "manual" : job.paused_reason || "Clientes pendentes de confirmação")).slice(0, 500) : null;
    if (options.clientCode) {
      const [client] = await tx.select().from(totvsJobClients).where(and(eq(totvsJobClients.jobId, jobId), eq(totvsJobClients.codigoT, options.clientCode))).limit(1);
      if (!client) throw new TRPCError({ code: "BAD_REQUEST", message: "Cliente não pertence à seleção desta importação" });
      await writeBillingClientTelemetry(tx, jobId, options.runId || "", options.clientCode, options);
    }
    for (const pause of options.pauseHistory || []) await recordBillingPause(tx, jobId, options.runId || "", pause);
    if (paused && (job.status === "running" || options.pauseId)) await recordBillingPause(tx, jobId, options.runId || "", newBillingPause(options, reason!));
    await writeBillingActivity(tx, jobId, options.runId || "", options.activity, paused ? "paused" : "completed");
    await tx.update(totvsJobs).set({ status, pausedReason: reason, completedAt: paused ? null : new Date(), lastHeartbeatAt: Date.now() }).where(eq(totvsJobs.id, jobId));
    return { success: true as const, status, pendingCount: counts.pending, errorCount: counts.error,
      successCount: counts.success, totalClients: counts.total, totalRecords: counts.records };
  });
}

export async function getBillingJobState(userId: number, jobId: string) {
  const job = await getBillingJob(jobId, userId);
  return { ...await getBillingImportOverview(jobId, userId), runId: job.runId };
}

/** Called only by the admin-only stop procedure; preserves its cross-admin stop and runId fence. */
export async function stopBillingJobManually(jobId: string) {
  const db = await database();
  return db.transaction(async tx => {
    const [rows] = await tx.execute(sql`SELECT * FROM totvs_jobs WHERE id = ${jobId} FOR UPDATE`) as any;
    const job = rows?.[0];
    if (!job) throw new TRPCError({ code: "NOT_FOUND", message: "Importação não encontrada" });
    if (!["paused", "stopped"].includes(job.status) || job.paused_reason !== "manual") {
      await recordBillingPause(tx, jobId, job.run_id || "", { id: randomUUID(), source: "manual",
        message: "Importação interrompida pelo usuário no ADM.", at: Date.now(), autoResume: false, nextRetryAt: null });
    }
    await writeBillingActivity(tx, jobId, job.run_id || "", undefined, "paused");
    await tx.update(totvsJobs).set({ status: "paused", pausedReason: "manual", runId: null }).where(eq(totvsJobs.id, jobId));
    return { success: true as const };
  });
}
