import { describe, expect, it } from "vitest";
import { matchesFaturamentoMatrixFilters } from "../shared/faturamentoMatrixFilters";

const baseRow = {
  cells: [{ kind: "active" }, { kind: "notice" }],
  contractedMonths: ["03/2026"],
  cancelledMonths: ["08/2026"],
  cancellationRequestMonths: ["06/2026"],
  billingStartedMonth: "04/2026",
};

const filters = {
  situation: "all" as const,
  cancelledMonth: "all",
  cancellationRequestMonth: "all",
  contractedMonth: "all",
  billingStartedMonth: "all",
};

describe("matchesFaturamentoMatrixFilters", () => {
  it("considera aviso somente quando vigente no último mês exibido", () => {
    expect(matchesFaturamentoMatrixFilters(baseRow, { ...filters, situation: "notice" })).toBe(true);
    expect(matchesFaturamentoMatrixFilters({ ...baseRow, cells: [{ kind: "notice" }, { kind: "active" }] }, { ...filters, situation: "notice" })).toBe(false);
  });

  it("considera ativos no último mês, incluindo aviso prévio", () => {
    expect(matchesFaturamentoMatrixFilters(baseRow, { ...filters, situation: "active" })).toBe(true);
    expect(matchesFaturamentoMatrixFilters({ ...baseRow, cells: [{ kind: "churn" }] }, { ...filters, situation: "active" })).toBe(false);
  });

  it("localiza cobrança residual em qualquer mês exibido", () => {
    const row = { ...baseRow, cells: [{ kind: "residual" }, { kind: "churn" }] };
    expect(matchesFaturamentoMatrixFilters(row, { ...filters, situation: "residual" })).toBe(true);
  });

  it("combina meses de cancelamento, contratação e início do faturamento", () => {
    expect(matchesFaturamentoMatrixFilters(baseRow, {
      ...filters,
      cancelledMonth: "08/2026",
      cancellationRequestMonth: "06/2026",
      contractedMonth: "03/2026",
      billingStartedMonth: "04/2026",
    })).toBe(true);
    expect(matchesFaturamentoMatrixFilters(baseRow, { ...filters, cancelledMonth: "06/2026" })).toBe(false);
    expect(matchesFaturamentoMatrixFilters(baseRow, { ...filters, cancellationRequestMonth: "05/2026" })).toBe(false);
  });
});
