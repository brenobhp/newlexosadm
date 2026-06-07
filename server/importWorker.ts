import {
  upsertVendasDiarias,
  updateImportJobProgress,
  completeImportJob,
  failImportJob,
} from "./db";

interface VendasRow {
  tenantId: number;
  dia: string;
  categoriaRaiz: string | null;
  plataforma: string;
  isFulfillment: number;
  plataformaLabel: string;
  itens: number;
  pedidos: number;
  unidades: number;
  gmvTotalRateado: number;
}

// In-memory store for active import data
const activeImports: Map<number, { rows: VendasRow[]; aborted: boolean }> = new Map();

// In-memory store for chunked uploads (accumulating rows before processing)
const pendingChunks: Map<number, VendasRow[]> = new Map();

/**
 * Initialize chunk accumulator for a new job
 */
export function initJobChunks(jobId: number): void {
  pendingChunks.set(jobId, []);
}

/**
 * Add a chunk of rows to a pending job. Returns false if job not found or already started.
 */
export function addJobChunk(jobId: number, rows: VendasRow[]): boolean {
  const existing = pendingChunks.get(jobId);
  if (!existing && !pendingChunks.has(jobId)) return false;
  const current = existing || [];
  current.push(...rows);
  pendingChunks.set(jobId, current);
  return true;
}

/**
 * Finalize chunks and return all accumulated rows. Removes from pendingChunks.
 */
export function finalizeJobChunks(jobId: number): VendasRow[] | null {
  const rows = pendingChunks.get(jobId);
  if (!rows) return null;
  pendingChunks.delete(jobId);
  return rows;
}

/**
 * Start processing an import job in background.
 * The function returns immediately; processing happens asynchronously.
 */
export function startImportJob(jobId: number, rows: VendasRow[]): void {
  activeImports.set(jobId, { rows, aborted: false });

  // Process asynchronously (non-blocking)
  processImportJob(jobId).catch((err) => {
    console.error(`[ImportWorker] Job ${jobId} failed:`, err);
    failImportJob(jobId, err.message || String(err));
    activeImports.delete(jobId);
  });
}

async function processImportJob(jobId: number): Promise<void> {
  const importData = activeImports.get(jobId);
  if (!importData) return;

  const { rows } = importData;
  const BATCH_SIZE = 500;
  let totalProcessed = 0;
  let totalErrors = 0;
  const allErrors: { line: number; error: string }[] = [];

  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    // Check if aborted
    if (importData.aborted) {
      await failImportJob(jobId, "Importação cancelada pelo usuário");
      activeImports.delete(jobId);
      return;
    }

    const batch = rows.slice(i, i + BATCH_SIZE);

    let retries = 0;
    const maxRetries = 2;
    let success = false;

    while (!success && retries <= maxRetries) {
      try {
        const result = await upsertVendasDiarias(batch);
        totalProcessed += batch.length;
        if (result.errors?.length) {
          totalErrors += result.errors.length;
          allErrors.push(...result.errors);
        }
        success = true;
      } catch (err: any) {
        retries++;
        if (retries > maxRetries) {
          totalErrors += batch.length;
          allErrors.push({ line: i + 1, error: err.message || String(err) });
          totalProcessed += batch.length; // Count as processed (with error)
        } else {
          // Backoff exponencial
          await new Promise((r) => setTimeout(r, 2000 * retries));
        }
      }
    }

    // Update progress in DB every batch
    await updateImportJobProgress(jobId, totalProcessed, totalErrors);
  }

  // Mark as completed
  await completeImportJob(jobId, totalProcessed, totalErrors, allErrors);
  activeImports.delete(jobId);
}

/**
 * Abort an active import job
 */
export function abortImportJob(jobId: number): boolean {
  const importData = activeImports.get(jobId);
  if (importData) {
    importData.aborted = true;
    return true;
  }
  return false;
}

/**
 * Check if a job is currently being processed in memory
 */
export function isJobActive(jobId: number): boolean {
  return activeImports.has(jobId);
}
