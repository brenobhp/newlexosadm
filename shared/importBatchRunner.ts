export type ImportBatchError = {
  line: number;
  endLine?: number;
  error: string;
  retriable?: boolean;
};

export type ImportBatchResult = {
  inserted: number;
  updated: number;
  clientesCriados?: number;
  errors?: Array<{ line: number; error: string }>;
};

export type ImportEntry<T> = { row: T; line: number };

function rawErrorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "Erro desconhecido";
}

export function isTransientImportError(error: unknown) {
  const message = rawErrorMessage(error).toLowerCase();
  return [
    "unexpected token '<'",
    "doctype",
    "not valid json",
    "failed to fetch",
    "networkerror",
    "network request failed",
    "timeout",
    "timed out",
    "gateway",
    "service unavailable",
    "bad gateway",
    "internal server error",
    "502",
    "503",
    "504",
  ].some((fragment) => message.includes(fragment));
}

export function formatImportBatchError(error: unknown) {
  const message = rawErrorMessage(error);
  if (message.includes("Unexpected token '<'") || /doctype/i.test(message) || /not valid json/i.test(message)) {
    return "Servidor retornou HTML em vez de JSON. Possível reinício, proxy ou indisponibilidade temporária.";
  }
  if (isTransientImportError(error)) {
    return `Falha temporária de comunicação: ${message}`;
  }
  return message;
}

export async function runImportBatches<T>(params: {
  entries: ImportEntry<T>[];
  batchSize: number;
  importBatch: (rows: T[]) => Promise<ImportBatchResult>;
  maxRetries?: number;
  retryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  onProgress?: (completedBatches: number, totalBatches: number) => void;
}) {
  const {
    entries,
    batchSize,
    importBatch,
    maxRetries = 2,
    retryDelayMs = 600,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    onProgress,
  } = params;
  const totalBatches = Math.ceil(entries.length / batchSize);
  const result = { inserted: 0, updated: 0, clientesCriados: 0, errors: [] as ImportBatchError[] };
  const failedEntries: ImportEntry<T>[] = [];

  for (let batchIndex = 0; batchIndex < totalBatches; batchIndex++) {
    const batch = entries.slice(batchIndex * batchSize, (batchIndex + 1) * batchSize);
    let response: ImportBatchResult | null = null;
    let lastError: unknown = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        response = await importBatch(batch.map((entry) => entry.row));
        break;
      } catch (error) {
        lastError = error;
        if (!isTransientImportError(error) || attempt === maxRetries) break;
        await sleep(retryDelayMs * (attempt + 1));
      }
    }

    if (response) {
      result.inserted += response.inserted || 0;
      result.updated += response.updated || 0;
      result.clientesCriados += response.clientesCriados || 0;
      for (const error of response.errors || []) {
        const relativeIndex = Math.max(0, Number(error.line || 2) - 2);
        result.errors.push({
          line: batch[relativeIndex]?.line ?? batch[0]?.line ?? 1,
          error: error.error,
          retriable: false,
        });
      }
    } else {
      failedEntries.push(...batch);
      result.errors.push({
        line: batch[0]?.line ?? 1,
        endLine: batch[batch.length - 1]?.line,
        error: formatImportBatchError(lastError),
        retriable: true,
      });
    }

    onProgress?.(batchIndex + 1, totalBatches);
  }

  return { result, failedEntries };
}
