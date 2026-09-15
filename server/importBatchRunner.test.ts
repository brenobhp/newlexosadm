import { describe, expect, it, vi } from "vitest";
import { formatImportBatchError, runImportBatches } from "../shared/importBatchRunner";
import { prepareReceitaContabilRows } from "./db";

describe("resiliência da importação em lotes", () => {
  it("repete resposta HTML temporária e conclui sem duplicar o lote", async () => {
    const importBatch = vi.fn()
      .mockRejectedValueOnce(new SyntaxError("Unexpected token '<', \"<!DOCTYPE \"... is not valid JSON"))
      .mockResolvedValueOnce({ inserted: 2, updated: 0, errors: [] });

    const output = await runImportBatches({
      entries: [{ row: { id: 1 }, line: 1 }, { row: { id: 2 }, line: 2 }],
      batchSize: 2,
      importBatch,
      retryDelayMs: 0,
      sleep: async () => undefined,
    });

    expect(importBatch).toHaveBeenCalledTimes(2);
    expect(output.result).toMatchObject({ inserted: 2, updated: 0, errors: [] });
    expect(output.failedEntries).toEqual([]);
  });

  it("preserva intervalo e registros de um lote ainda falho após retentativas", async () => {
    const importBatch = vi.fn().mockRejectedValue(new Error("503 Service Unavailable"));
    const entries = Array.from({ length: 3 }, (_, index) => ({ row: { id: index }, line: 5501 + index }));

    const output = await runImportBatches({
      entries,
      batchSize: 3,
      importBatch,
      maxRetries: 2,
      retryDelayMs: 0,
      sleep: async () => undefined,
    });

    expect(importBatch).toHaveBeenCalledTimes(3);
    expect(output.failedEntries).toEqual(entries);
    expect(output.result.errors).toEqual([expect.objectContaining({ line: 5501, endLine: 5503, retriable: true })]);
  });

  it("traduz resposta HTML para mensagem operacional clara", () => {
    expect(formatImportBatchError(new Error("Unexpected token '<', <!DOCTYPE is not valid JSON")))
      .toContain("Servidor retornou HTML em vez de JSON");
  });
});

describe("preparação idempotente da receita contábil", () => {
  it("normaliza a chave e mantém somente o último valor duplicado", () => {
    const prepared = prepareReceitaContabilRows([
      { codigo_t: " tdcl01 ", mes: "jul", ano: "2026", valor: "1.234,56", cliente_nome: "Cliente" },
      { codigo_t: "TDCL01", mes: "JUL", ano: 2026, valor: "2.000,00", cliente_nome: "Cliente Atualizado" },
    ]);

    expect(prepared.errors).toEqual([]);
    expect(prepared.rows).toEqual([{ codigoT: "TDCL01", mes: "JUL", ano: 2026, valor: "2000.00", clienteNome: "Cliente Atualizado" }]);
  });

  it("informa a linha original quando a chave obrigatória é inválida", () => {
    const prepared = prepareReceitaContabilRows([{ codigo_t: "", mes: "JUL", ano: 2026, valor: 10 }]);
    expect(prepared.rows).toEqual([]);
    expect(prepared.errors).toEqual([{ line: 2, error: "Código T, mês e ano são obrigatórios" }]);
  });
});
