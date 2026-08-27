import { getTableConfig } from "drizzle-orm/mysql-core";
import { describe, expect, it } from "vitest";
import { totvsFaturamento } from "../drizzle/schema";

describe("totvs_faturamento natural key", () => {
  it("inclui proposta para não sobrescrever itens distintos da mesma NF", () => {
    const config = getTableConfig(totvsFaturamento);
    const index = config.indexes.find(
      (candidate) => candidate.config.name === "uq_fat_natural_key",
    );

    expect(index).toBeDefined();
    expect(index?.config.unique).toBe(true);
    expect(index?.config.columns.map((column) => column.name)).toEqual([
      "cliente_fatu",
      "compet",
      "contrato",
      "proposta",
      "produto",
      "nf_eletr",
      "parcela",
    ]);
  });

  it("normaliza proposta ausente como string vazia", () => {
    const config = getTableConfig(totvsFaturamento);
    const proposta = config.columns.find((column) => column.name === "proposta");

    expect(proposta?.notNull).toBe(true);
    expect(proposta?.default).toBe("");
  });
});
