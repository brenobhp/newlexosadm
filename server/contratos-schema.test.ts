import { getTableConfig } from "drizzle-orm/mysql-core";
import { describe, expect, it } from "vitest";
import { contratos } from "../drizzle/schema";

describe("contratos natural key and cancellation metadata", () => {
  it("uses stable contract identity without signature date", () => {
    const config = getTableConfig(contratos);
    const index = config.indexes.find((candidate) => candidate.config.name === "uq_contrato_v3");

    expect(index).toBeDefined();
    expect(index?.config.unique).toBe(true);
    expect(index?.config.columns.map((column) => column.name)).toEqual([
      "codigo_t",
      "codigo_produto",
      "numero_contrato",
      "item",
    ]);
  });

  it("normalizes every natural-key field that could previously be null", () => {
    const config = getTableConfig(contratos);
    for (const name of ["codigo_t", "codigo_produto", "numero_contrato", "item"]) {
      const column = config.columns.find((candidate) => candidate.name === name);
      expect(column?.notNull).toBe(true);
    }
  });

  it("persists cancellation and prior-notice metadata", () => {
    const config = getTableConfig(contratos);
    const names = config.columns.map((column) => column.name);

    expect(names).toEqual(expect.arrayContaining([
      "data_cancelamento",
      "status_cancelamento",
      "periodo_aviso_previo",
      "inicio_aviso_previo",
      "fim_aviso_previo",
    ]));
  });

  it("persists bonification and billing schedule metadata", () => {
    const config = getTableConfig(contratos);
    const names = config.columns.map((column) => column.name);

    expect(names).toEqual(expect.arrayContaining([
      "tipo_bonificacao",
      "inicio_bonificacao",
      "fim_bonificacao",
      "valor_bonificacao",
      "tipo_faturamento",
      "data_vencimento_item",
    ]));
  });
});
