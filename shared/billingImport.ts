export type BillingClientStatus = "pending" | "error" | "success";
export type BillingErrorKind = "network" | "timeout" | "permanent" | "unknown";
export interface BillingDiagnostic {
  name: string;
  message: string;
  stage: string;
  attempt: number;
  elapsedMs: number;
  at?: number;
  status?: number;
  transportStage?: string;
}
export interface BillingActivity {
  currentClient: string | null;
  phase: "pending" | "retry_errors" | "retry_network" | "confirming" | "paused" | "completed";
  queueIndex: number;
  queueTotal: number;
  reprocessedFailures: number;
  totalFailures: number;
  cycle: number;
  updatedAt: number;
}
export interface BillingPauseEvent {
  id: string;
  source: string;
  message: string;
  at: number;
  runId?: string;
  autoResume?: boolean;
  nextRetryAt?: number | null;
  clientCode?: string | null;
}
export interface BillingResultMetadata {
  errorKind?: BillingErrorKind;
  diagnostics?: BillingDiagnostic[];
  activity?: BillingActivity;
  attemptId?: string;
}
export interface BillingImportClient {
  code: string;
  name: string | null;
  status: BillingClientStatus;
  error: string | null;
  errorKind?: BillingErrorKind;
  diagnostics?: BillingDiagnostic[];
  recordCount: number;
  attempts: number;
  updatedAt: number | null;
}
export interface BillingImportOverview {
  jobId: string;
  status: string;
  reason: string | null;
  resumable: boolean;
  canResume: boolean;
  stale: boolean;
  dateFrom: string;
  dateTo: string;
  useFallback: boolean;
  totalClients: number;
  successCount: number;
  errorCount: number;
  pendingCount: number;
  totalRecords: number;
  lastHeartbeatAt: number | null;
  activity?: BillingActivity | null;
  pauseHistory?: BillingPauseEvent[];
  clients: BillingImportClient[];
}
export interface BillingResumePlan {
  jobId: string;
  runId: string;
  clients: string[];
  dateFrom: string;
  dateTo: string;
  useFallback: boolean;
  totalClients: number;
  successCount: number;
  errorCount: number;
  pendingCount?: number;
  totalRecords?: number;
  clientStates?: Pick<BillingImportClient, "code" | "status" | "error" | "errorKind">[];
}
/** Legacy text classification is conservative: unknown failures remain retryable before known definitive errors. */
export function classifyBillingError(error: unknown, kind?: unknown): BillingErrorKind {
  if (["network", "timeout", "permanent", "unknown"].includes(String(kind))) return kind as BillingErrorKind;
  const text = typeof error === "string" ? error : "";
  if (/timeout|tempo.{0,20}(?:esgot|limite)/i.test(text)) return "timeout";
  if (/falha de rede|failed to fetch|network|download totvs http (?:429|5\d\d)/i.test(text)) return "network";
  if (/TOTVS n[aã]o gerou ficha|cliente n[aã]o (?:localizado|encontrado)|arquivo vazio ou inv[aá]lido|XLSX\) ileg[ií]vel/i.test(text)) return "permanent";
  return "unknown";
}
export function billingResumePriority(client: Pick<BillingImportClient, "status" | "error" | "errorKind">): number {
  if (client.status === "pending") return 0;
  return classifyBillingError(client.error, client.errorKind) === "permanent" ? 2 : 1;
}
export function orderBillingResumeClients<T extends Pick<BillingImportClient, "status" | "error" | "errorKind">>(clients: T[]): T[] {
  return clients.map((client, index) => ({ client, index }))
    .sort((a, b) => billingResumePriority(a.client) - billingResumePriority(b.client) || a.index - b.index)
    .map(entry => entry.client);
}
