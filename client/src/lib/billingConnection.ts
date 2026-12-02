export const BILLING_PORTAL_URL = "https://suporte.totvs.com/portal/p/10098/autoatendimento-interno";
export const BILLING_MIN_EXTENSION_VERSION = "5.9.12";
export const BILLING_SESSION_MAX_AGE_MS = 45_000;
export const BILLING_CONNECTION_TIMEOUT_MS = 15_000;
export const BILLING_ABORT_TIMEOUT_MS = 40_000;

export type BillingSessionStatus = "unknown" | "checking" | "active" | "inactive" | "error";
export interface BillingSession {
  status: BillingSessionStatus;
  validated: boolean;
  checkedAt: number | null;
  reason: string;
  message: string;
}
export interface BillingConnection {
  installed: boolean;
  configured: boolean;
  version: string | null;
  session: BillingSession;
}
export function billingSession(status: BillingSessionStatus, reason: string, message: string): BillingSession {
  return { status, validated: false, checkedAt: null, reason, message };
}
export function initialBillingConnection(): BillingConnection {
  return { installed: false, configured: false, version: null,
    session: billingSession("unknown", "not_checked", "Sessão TOTVS ainda não verificada.") };
}
export function billingExtensionSupported(version: unknown): boolean {
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) return false;
  const actual = version.split(".").map(Number);
  const minimum = BILLING_MIN_EXTENSION_VERSION.split(".").map(Number);
  for (let index = 0; index < minimum.length; index++) {
    if (actual[index] !== minimum[index]) return actual[index] > minimum[index];
  }
  return true;
}

/** A bridge's presence/cookies are not proof of a portal login. */
export function billingSessionFromStatus(data: Record<string, unknown>, version: string | null,
  checkStartedAt: number, now = Date.now()): BillingSession {
  if (!billingExtensionSupported(version)) {
    return billingSession("error", "extension_outdated", `Atualize a extensão para ${BILLING_MIN_EXTENSION_VERSION} ou superior e recarregue esta página.`);
  }
  const reason = typeof data.reason === "string" ? data.reason : "";
  const message = typeof data.message === "string" ? data.message : typeof data.error === "string" ? data.error : "";
  if (data.error || /timeout|bridge|network|unavailable|check_failed|validation_failed/i.test(reason)) {
    return billingSession("error", reason || "check_failed", message || "Falha ao verificar a sessão TOTVS. Verifique a conexão e tente novamente.");
  }
  if (data.loggedIn !== true) {
    return billingSession("inactive", reason || "login_required", message || "Sessão TOTVS inativa. Faça login no Portal de Suporte TOTVS e verifique a conexão.");
  }
  if (data.validated !== true) {
    return billingSession("unknown", reason || "unvalidated", "A extensão não confirmou uma sessão real no Portal de Suporte TOTVS. Verifique a conexão.");
  }
  const checkedAt = data.checkedAt == null ? now : typeof data.checkedAt === "number" ? data.checkedAt : Date.parse(String(data.checkedAt));
  if (!Number.isFinite(checkedAt) || checkedAt < checkStartedAt - 1_000 || checkedAt > now + 1_000 || now - checkedAt > BILLING_SESSION_MAX_AGE_MS) {
    return billingSession("error", "stale_session", "Validação de sessão expirada. Clique em Verificar conexão.");
  }
  return { status: "active", validated: true, checkedAt: Math.min(checkedAt, now), reason: reason || "portal_validated",
    message: message || "Sessão real validada no Portal de Suporte TOTVS." };
}
export function billingConnectionReady(connection: BillingConnection, now = Date.now()): boolean {
  const session = connection.session;
  return connection.installed && connection.configured && billingExtensionSupported(connection.version) &&
    session.status === "active" && session.validated === true && session.checkedAt !== null &&
    now >= session.checkedAt && now - session.checkedAt <= BILLING_SESSION_MAX_AGE_MS;
}

export type BillingRequestKind = "start" | "resume" | "monitor";
export interface BillingRequest {
  requestId: string | null;
  jobId: string | null;
  kind: BillingRequestKind;
  phase: "preparing" | "running" | "stopping" | "stopped" | "finished";
  aborted: boolean;
  sawRunning: boolean;
  startedAt: number;
}
export function createBillingRequest(requestId: string | null, kind: BillingRequestKind, jobId: string | null = null): BillingRequest {
  return { requestId, kind, jobId, phase: "preparing", aborted: false, sawRunning: false, startedAt: Date.now() };
}
export function billingRequestMatches(request: BillingRequest | null, data: { requestId?: unknown; jobId?: unknown }): boolean {
  if (!request) return false;
  if (request.requestId ? data.requestId !== request.requestId : request.kind !== "monitor" || !request.jobId || data.jobId !== request.jobId) return false;
  return !(request.jobId && data.jobId && request.jobId !== data.jobId);
}
export function billingCallbackAccepted(request: BillingRequest | null, data: { requestId?: unknown; jobId?: unknown }): boolean {
  return billingRequestMatches(request, data) && !request!.aborted &&
    (request!.phase === "preparing" || request!.phase === "running");
}
export function abortBillingRequest(request: BillingRequest): void {
  request.aborted = true;
  request.phase = "stopping";
}
export function billingLateCancelledJob(request: BillingRequest | null, data: { requestId?: unknown; jobId?: unknown }): string | null {
  // Only the current canceled request: never pause an older run after a new resume rotated its runId.
  return request?.aborted && billingRequestMatches(request, data) && typeof data.jobId === "string" && data.jobId ? data.jobId : null;
}
export function billingErrorKind(data: Record<string, unknown>): "totvs" | "app_token" | "network" | "other" {
  const source = String(data.authSource || data.errorSource || data.source || data.code || "").toLowerCase();
  const error = String(data.error || "").toLowerCase();
  // TOTVS 401/invalid session must never trigger application token setup.
  if (/totvs|session|login|portal/.test(source) || /totvs|sessão|sessao|login/.test(error)) return "totvs";
  if (/adm_token|app_token|application_token|extension_token|^token$|^app$/.test(source) || /token (adm|do aplicativo|da extensão|da extensao)/.test(error)) return "app_token";
  if (/network|connection|offline|server|bridge/.test(source) || /conexão|conexao|rede|indisponível|indisponivel|receiving end|extension context/.test(error)) return "network";
  return "other";
}
