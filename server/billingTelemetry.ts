import { createHash, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { normalizeClientCode } from "../shared/clientCode";
import type { BillingActivity, BillingDiagnostic, BillingErrorKind, BillingPauseEvent, BillingResultMetadata } from "../shared/billingImport";

const MAX_COUNTER = 1_000_000;
const MAX_TIME = 8_640_000_000_000_000;
const phases = ["pending", "retry_errors", "retry_network", "confirming", "paused", "completed"];
const kinds = ["network", "timeout", "permanent", "unknown"];
const object = (value: unknown): Record<string, any> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, any> : {};
const integer = (value: unknown, max: number): number | undefined => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= max ? value : undefined;
export const sanitizeBillingId = (value: unknown): string | undefined => typeof value === "string" && /^[A-Za-z0-9_:-]{1,80}$/.test(value) ? value : undefined;
const sanitizeEventId = (value: unknown): string | undefined => typeof value === "string" && /^[A-Za-z0-9_:-]{1,200}$/.test(value) ? value : undefined;

/** Never retain request headers, credentials, URLs or unbounded exception dumps. */
export function sanitizeBillingMessage(value: unknown, limit = 400): string {
  if (typeof value !== "string") return "";
  return value.slice(0, 8000)
    .replace(/(?:https?|wss?|ftp):\/\/[^\s<>"']+/gi, "[redacted]")
    .replace(/\bwww\.[^\s<>"']+/gi, "[redacted]")
    .replace(/\bBearer\s+[^\s,;]+/gi, "[redacted]")
    .replace(/\b(?:authorization|(?:set-)?cookie|[\w-]*token[\w-]*|api[-_]?key|password|secret)\b["']?(?:\s*[:=]|\s+)\s*[^\r\n]*/gi, "[redacted]")
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)?\b/g, "[redacted]")
    .replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, limit);
}

function clientCode(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 60) return null;
  const code = normalizeClientCode(value.replace(/\.0+$/, ""));
  return code && /^[A-Z0-9_-]{1,50}$/.test(code) ? code : null;
}

export function sanitizeBillingDiagnostics(value: unknown): BillingDiagnostic[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 12).flatMap(raw => {
    const row = object(raw);
    const attempt = integer(row.attempt, 1000);
    const elapsedMs = integer(row.elapsedMs, 86_400_000);
    if (attempt === undefined || elapsedMs === undefined || typeof row.name !== "string" || typeof row.message !== "string" || typeof row.stage !== "string") return [];
    const result: BillingDiagnostic = { name: sanitizeBillingMessage(row.name, 80), message: sanitizeBillingMessage(row.message), stage: sanitizeBillingMessage(row.stage, 80), attempt, elapsedMs };
    const at = integer(row.at, MAX_TIME);
    const status = integer(row.status, 599);
    if (at !== undefined) result.at = at;
    if (status !== undefined && status >= 100) result.status = status;
    if (typeof row.transportStage === "string") result.transportStage = sanitizeBillingMessage(row.transportStage, 80);
    return [result];
  });
}

export function sanitizeBillingActivity(value: unknown): BillingActivity | undefined {
  const row = object(value);
  if (!phases.includes(row.phase) || (row.currentClient !== null && !clientCode(row.currentClient))) return undefined;
  const queueIndex = integer(row.queueIndex, MAX_COUNTER), queueTotal = integer(row.queueTotal, MAX_COUNTER);
  const reprocessedFailures = integer(row.reprocessedFailures, MAX_COUNTER), totalFailures = integer(row.totalFailures, MAX_COUNTER);
  const cycle = integer(row.cycle, 1000), updatedAt = integer(row.updatedAt, MAX_TIME);
  if ([queueIndex, queueTotal, reprocessedFailures, totalFailures, cycle, updatedAt].some(v => v === undefined) || queueIndex! > queueTotal! || reprocessedFailures! > totalFailures!) return undefined;
  return { currentClient: clientCode(row.currentClient), phase: row.phase, queueIndex: queueIndex!, queueTotal: queueTotal!, reprocessedFailures: reprocessedFailures!, totalFailures: totalFailures!, cycle: cycle!, updatedAt: updatedAt! };
}

export function sanitizeBillingPause(value: unknown): BillingPauseEvent | undefined {
  const row = object(value), id = sanitizeEventId(row.id), at = integer(row.at, MAX_TIME);
  if (!id || typeof row.source !== "string" || typeof row.message !== "string" || at === undefined) return undefined;
  const pause: BillingPauseEvent = { id, source: sanitizeBillingMessage(row.source, 80), message: sanitizeBillingMessage(row.message), at: Math.min(at, Date.now() + 120_000) };
  const runId = sanitizeBillingId(row.runId);
  if (runId) pause.runId = runId;
  if (typeof row.autoResume === "boolean") pause.autoResume = row.autoResume;
  if (row.nextRetryAt === null || integer(row.nextRetryAt, MAX_TIME) !== undefined) pause.nextRetryAt = row.nextRetryAt;
  if (row.clientCode === null || clientCode(row.clientCode)) pause.clientCode = clientCode(row.clientCode);
  return pause;
}

export interface BillingHeartbeatOptions {
  activity?: BillingActivity;
  diagnostics?: BillingDiagnostic[];
  diagnosticId?: string;
  clientCode?: string;
  errorKind?: BillingErrorKind;
  pause?: BillingPauseEvent;
  pauseHistory?: BillingPauseEvent[];
  autoResume?: boolean;
}
export interface BillingFinishOptions extends BillingResultMetadata {
  paused?: boolean;
  aborted?: boolean;
  reason?: string;
  runId?: string;
  pauseId?: string;
  message?: string;
  autoResume?: boolean;
  nextRetryAt?: number | null;
  clientCode?: string | null;
  pauseHistory?: BillingPauseEvent[];
}

export function sanitizeBillingResultMetadata(value: unknown): BillingResultMetadata {
  const row = object(value), result: BillingResultMetadata = {};
  if (kinds.includes(row.errorKind)) result.errorKind = row.errorKind;
  if (Array.isArray(row.diagnostics)) result.diagnostics = sanitizeBillingDiagnostics(row.diagnostics);
  const activity = sanitizeBillingActivity(row.activity), attemptId = sanitizeEventId(row.attemptId);
  if (activity) result.activity = activity;
  if (attemptId) result.attemptId = attemptId;
  return result;
}
export function sanitizeBillingHeartbeatOptions(value: unknown): BillingHeartbeatOptions {
  const row = object(value), { activity, diagnostics, errorKind } = sanitizeBillingResultMetadata(value);
  const result: BillingHeartbeatOptions = { ...(activity ? { activity } : {}), ...(diagnostics ? { diagnostics } : {}), ...(errorKind ? { errorKind } : {}) };
  const diagnosticId = sanitizeEventId(row.diagnosticId), code = clientCode(row.clientCode), pause = sanitizeBillingPause(row.pause);
  if (diagnosticId) result.diagnosticId = diagnosticId;
  if (code) result.clientCode = code;
  if (pause) result.pause = pause;
  if (Array.isArray(row.pauseHistory)) result.pauseHistory = row.pauseHistory.slice(0, 50).flatMap(value => { const pause = sanitizeBillingPause(value); return pause ? [pause] : []; });
  if (typeof row.autoResume === "boolean") result.autoResume = row.autoResume;
  return result;
}
export function sanitizeBillingFinishOptions(value: unknown): BillingFinishOptions {
  const row = object(value), result: BillingFinishOptions = sanitizeBillingResultMetadata(value);
  for (const key of ["paused", "aborted", "autoResume"] as const) if (typeof row[key] === "boolean") result[key] = row[key];
  const runId = sanitizeBillingId(row.runId), pauseId = sanitizeEventId(row.pauseId);
  if (runId) result.runId = runId;
  if (pauseId) result.pauseId = pauseId;
  if (typeof row.reason === "string") result.reason = sanitizeBillingMessage(row.reason, 500);
  if (typeof row.message === "string") result.message = sanitizeBillingMessage(row.message);
  if (row.nextRetryAt === null || integer(row.nextRetryAt, MAX_TIME) !== undefined) result.nextRetryAt = row.nextRetryAt;
  if (row.clientCode === null || clientCode(row.clientCode)) result.clientCode = clientCode(row.clientCode);
  if (Array.isArray(row.pauseHistory)) result.pauseHistory = sanitizeBillingHeartbeatOptions({ pauseHistory: row.pauseHistory }).pauseHistory;
  return result;
}

/** Only a missing optional table is compatible with the 5.9.12 deployment. */
export function isBillingTelemetryMissing(error: unknown): boolean {
  let current: any = error;
  for (let depth = 0; current && depth < 4; depth++, current = current.cause) {
    if (current.code === "ER_NO_SUCH_TABLE" || current.errno === 1146 || current.sqlState === "42S02") return true;
  }
  return false;
}
async function optionalTable<T>(operation: () => Promise<T>, fallback: T): Promise<T> {
  try { return await operation(); } catch (error) { if (isBillingTelemetryMissing(error)) return fallback; throw error; }
}
function eventId(prefix: string, ...parts: string[]): string {
  const readable = `${prefix}:${parts.join(":")}`;
  return readable.length <= 100 ? readable : `${prefix}:${createHash("sha256").update(JSON.stringify(parts)).digest("hex")}`;
}
function attemptEventId(jobId: string, runId: string, code: string, attemptId: string) {
  return `attempt:${createHash("sha256").update(JSON.stringify([jobId, runId, code, attemptId])).digest("hex")}`;
}
async function readEvent(tx: any, id: string): Promise<any | null> {
  return optionalTable(async () => {
    const [rows] = await tx.execute(sql`SELECT run_id AS runId, payload_json AS payloadJson, created_at AS createdAt FROM totvs_job_events WHERE event_id = ${id} LIMIT 1`);
    if (!rows?.[0]) return null;
    try { return { ...object(JSON.parse(rows[0].payloadJson)), runId: rows[0].runId, createdAt: Number(rows[0].createdAt) }; } catch { return null; }
  }, null);
}
async function writeEvent(tx: any, id: string, jobId: string, runId: string, type: string, payload: unknown, replace = true): Promise<boolean> {
  const json = JSON.stringify(payload), now = Date.now();
  return optionalTable(async () => {
    if (replace) await tx.execute(sql`INSERT INTO totvs_job_events (event_id, job_id, run_id, type, payload_json, created_at) VALUES (${id}, ${jobId}, ${runId}, ${type}, ${json}, ${now}) ON DUPLICATE KEY UPDATE run_id = VALUES(run_id), payload_json = VALUES(payload_json), created_at = VALUES(created_at)`);
    else await tx.execute(sql`INSERT INTO totvs_job_events (event_id, job_id, run_id, type, payload_json, created_at) VALUES (${id}, ${jobId}, ${runId}, ${type}, ${json}, ${now}) ON DUPLICATE KEY UPDATE event_id = event_id`);
    return true;
  }, false);
}

export async function hasBillingAttempt(tx: any, jobId: string, runId: string, code: string, attemptId: string): Promise<boolean> {
  return !!await readEvent(tx, attemptEventId(jobId, runId, code, attemptId));
}
export async function markBillingAttempt(tx: any, jobId: string, runId: string, code: string, attemptId: string): Promise<void> {
  await writeEvent(tx, attemptEventId(jobId, runId, code, attemptId), jobId, runId, "attempt", {}, false);
}

export async function writeBillingClientTelemetry(tx: any, jobId: string, runId: string, code: string, raw: BillingResultMetadata & { diagnosticId?: string }): Promise<void> {
  const metadata = sanitizeBillingResultMetadata(raw);
  if (!metadata.errorKind && !metadata.diagnostics?.length) return;
  const diagnosticId = sanitizeEventId(raw.diagnosticId);
  const diagnosticEvent = diagnosticId ? eventId("diagnostic", createHash("sha256").update(JSON.stringify([jobId, runId, code, diagnosticId])).digest("hex")) : undefined;
  if (diagnosticEvent && await readEvent(tx, diagnosticEvent)) return;
  const id = eventId("client", jobId, code), previous = await readEvent(tx, id);
  const diagnostics = [...sanitizeBillingDiagnostics(previous?.diagnostics), ...(metadata.diagnostics || [])];
  const unique = [...new Map(diagnostics.map(row => [JSON.stringify(row), row])).values()].slice(-12);
  await writeEvent(tx, id, jobId, runId, "client", { code, errorKind: metadata.errorKind || previous?.errorKind || "unknown", diagnostics: unique, ...(diagnosticId ? { diagnosticId } : {}) });
  if (diagnosticEvent) await writeEvent(tx, diagnosticEvent, jobId, runId, "diagnostic", {}, false);
}

/** Job lock must be held. Sender timestamp is a watermark; displayed time is always server time. */
export async function writeBillingActivity(tx: any, jobId: string, runId: string, raw?: BillingActivity, forcePhase?: BillingActivity["phase"]): Promise<void> {
  const incoming = sanitizeBillingActivity(raw);
  if (!incoming && !forcePhase) return;
  const id = eventId("activity", jobId), previous = await readEvent(tx, id);
  const sameRun = previous?.runId === runId;
  const prior = sameRun ? sanitizeBillingActivity(previous) : undefined;
  const sourceUpdatedAt = incoming?.updatedAt ?? 0;
  if (!forcePhase && sameRun && sourceUpdatedAt <= Number(previous.sourceUpdatedAt || 0)) return;
  const activity: BillingActivity = (prior && sourceUpdatedAt < Number(previous.sourceUpdatedAt || 0) ? prior : incoming) || prior || { currentClient: null, phase: "pending", queueIndex: 0, queueTotal: 0, reprocessedFailures: 0, totalFailures: 0, cycle: 0, updatedAt: 0 };
  await writeEvent(tx, id, jobId, runId, "activity", { ...activity,
    ...(forcePhase ? { phase: forcePhase, currentClient: null } : {}),
    updatedAt: Date.now(), sourceUpdatedAt: forcePhase ? Math.max(sourceUpdatedAt, sameRun ? Number(previous.sourceUpdatedAt || 0) : 0) + 1 : sourceUpdatedAt });
}
export async function recordBillingPause(tx: any, jobId: string, runId: string, raw: BillingPauseEvent): Promise<void> {
  const pause = sanitizeBillingPause(raw);
  if (!pause) return;
  // Job-scoped IDs deduplicate delayed history even after resume rotated the current run.
  const originalRunId = pause.runId || runId;
  await writeEvent(tx, eventId("pause", jobId, pause.id), jobId, originalRunId, "pause", { ...pause, runId: originalRunId }, false);
}
export function newBillingPause(options: BillingFinishOptions, reason: string): BillingPauseEvent {
  return { id: options.pauseId || randomUUID(), source: reason, message: options.message || reason, at: Date.now(),
    autoResume: options.autoResume === true && reason === "totvs_download_network", nextRetryAt: options.nextRetryAt ?? null, clientCode: options.clientCode ?? null };
}

export async function readBillingTelemetry(tx: any, jobId: string, includeClients = true): Promise<{ activity: (BillingActivity & { runId?: string }) | null; pauseHistory: BillingPauseEvent[]; clients: Map<string, { errorKind?: BillingErrorKind; diagnostics: BillingDiagnostic[] }> }> {
  const result = { activity: null as (BillingActivity & { runId?: string }) | null, pauseHistory: [] as BillingPauseEvent[], clients: new Map<string, { errorKind?: BillingErrorKind; diagnostics: BillingDiagnostic[] }>() };
  return optionalTable(async () => {
    const types = includeClients ? sql`('activity', 'client', 'pause')` : sql`('activity', 'pause')`;
    const [rows] = await tx.execute(sql`SELECT run_id AS runId, type, payload_json AS payloadJson, created_at AS createdAt FROM totvs_job_events WHERE job_id = ${jobId} AND type IN ${types} ORDER BY created_at, event_id`);
    for (const row of rows || []) {
      let payload: any;
      try { payload = object(JSON.parse(row.payloadJson)); } catch { continue; }
      if (row.type === "activity") {
        const activity = sanitizeBillingActivity(payload);
        if (activity) result.activity = { ...activity, updatedAt: Number(row.createdAt), runId: row.runId };
      } else if (row.type === "pause") {
        const pause = sanitizeBillingPause(payload);
        if (pause) result.pauseHistory.push({ ...pause, runId: row.runId });
      } else if (row.type === "client") {
        const code = clientCode(payload.code), meta = sanitizeBillingResultMetadata(payload);
        if (code) result.clients.set(code, { errorKind: meta.errorKind, diagnostics: meta.diagnostics || [] });
      }
    }
    result.pauseHistory.sort((a, b) => a.at - b.at);
    return result;
  }, result);
}
