export type BillingClientStatus = "pending" | "error" | "success";
export interface BillingImportClient {
  code: string;
  name: string | null;
  status: BillingClientStatus;
  error: string | null;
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
}
