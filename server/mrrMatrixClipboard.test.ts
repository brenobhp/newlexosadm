import { describe, expect, it } from "vitest";
import { buildMrrMatrixClipboardText } from "../shared/mrrMatrixClipboard";

const months = [
  { key: "2026-10", label: "out/26" },
  { key: "2026-11", label: "nov/26" },
];

describe("buildMrrMatrixClipboardText", () => {
  it("monta HUB com organização, tenant, códigos, canal e MRR por mês", () => {
    const text = buildMrrMatrixClipboardText("HUB", months, [
      { name: "Loja\tUm", tenantId: "123", codes: ["TAAA01", "TBBB02"], channel: "AR", cells: [{ mrr: 1234.5 }, { mrr: 0 }] },
      { name: "Loja Dois", tenantId: null, codes: [], cells: [{ mrr: "99.999" }, null] },
    ]);
    expect(text.split("\n")).toEqual([
      "Organização\tTenant ID\tCódigos T\tCanal\tout/26\tnov/26",
      "Loja Um\t123\tTAAA01; TBBB02\tAR\t1234,50\t",
      "Loja Dois\t\t\tInbound\t100,00\t",
    ]);
  });

  it("monta ERP com Código T e cliente", () => {
    const text = buildMrrMatrixClipboardText("ERP", months, [
      { name: "Cliente\nERP", codes: ["TCCC03"], cells: [{ mrr: 10 }, { mrr: 20.1 }] },
    ]);
    expect(text.split("\n")).toEqual([
      "Código T\tCliente\tout/26\tnov/26",
      "TCCC03\tCliente ERP\t10,00\t20,10",
    ]);
  });

  it("gera só o cabeçalho quando não há linhas", () => {
    expect(buildMrrMatrixClipboardText("ERP", months, [])).toBe("Código T\tCliente\tout/26\tnov/26");
  });
});
