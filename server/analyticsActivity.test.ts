import { describe, expect, it } from "vitest";
import { effectiveMrrAtMonth, isAnalyticsActiveCell } from "../shared/analyticsActivity";
import { countMatrixActiveByMonth, summarizeAlignedWaterfall, type AlignedWaterfallEntity } from "./analyticsActivity";
import { matchesFaturamentoMatrixFilters } from "../shared/faturamentoMatrixFilters";
import { contractValueAtMonth, monthKeyToIndex, type ParentContractPeriod } from "./faturamentoMatrix";

describe("analytics activity aligned with billing matrix", () => {
  it("keeps bonus and exemption active but excludes churn and residual", () => {
    expect(isAnalyticsActiveCell({ kind: "bonus" })).toBe(true);
    expect(isAnalyticsActiveCell({ kind: "exemption" })).toBe(true);
    expect(isAnalyticsActiveCell({ kind: "notice" })).toBe(true);
    expect(isAnalyticsActiveCell({ kind: "churn" })).toBe(false);
    expect(isAnalyticsActiveCell({ kind: "residual", faturamento: 100 })).toBe(false);
  });

  it("carries prior MRR through exemption and uses contract value for initial bonus", () => {
    expect(effectiveMrrAtMonth(
      [{ kind: "active", faturamento: 100 }, { kind: "exemption", faturamento: 0 }],
      [100, 100],
      1,
    )).toBe(100);
    expect(effectiveMrrAtMonth(
      [{ kind: "before", faturamento: 0 }, { kind: "bonus", faturamento: 0 }],
      [0, 250],
      1,
    )).toBe(250);
    expect(effectiveMrrAtMonth(
      [{ kind: "active", faturamento: 100 }, { kind: "residual", faturamento: 30 }],
      [100, 0],
      1,
    )).toBe(0);
  });

  it("uses bonus start before signature and stops contract value after notice", () => {
    const contracts: ParentContractPeriod[] = [{
      status: "CANCELADO",
      contractValue: 300,
      signedAt: "2026-07-31",
      bonusStart: "2026-06-02",
      bonusEnd: "2026-07-31",
      cancelledAt: "2026-08-01",
      noticeMonths: null,
      noticeStart: "08/2026",
      noticeEnd: "08/2026",
    }];

    expect(contractValueAtMonth(contracts, monthKeyToIndex("06/2026")!)).toBe(300);
    expect(contractValueAtMonth(contracts, monthKeyToIndex("08/2026")!)).toBe(300);
    expect(contractValueAtMonth(contracts, monthKeyToIndex("09/2026")!)).toBe(0);
  });

  it("classifies exemption as retained, residual as churn and initial bonus as new sale", () => {
    const entities: AlignedWaterfallEntity[] = [
      {
        key: "retained", name: "Retained", organizationId: "1", codes: ["A"],
        initialActive: true, finalActive: true, initialValue: 100, finalValue: 100,
        initialBySegment: { HUB: 100 }, finalBySegment: { HUB: 100 },
      },
      {
        key: "residual", name: "Residual", organizationId: "2", codes: ["B"],
        initialActive: true, finalActive: false, initialValue: 90, finalValue: 0,
        initialBySegment: { ERP: 90 }, finalBySegment: {},
      },
      {
        key: "bonus", name: "Bonus", organizationId: "3", codes: ["C"],
        initialActive: false, finalActive: true, initialValue: 0, finalValue: 120,
        initialBySegment: {}, finalBySegment: { HUB: 120 },
      },
    ];
    const components = summarizeAlignedWaterfall(entities);

    expect(components.find((item) => item.name === "Churn")).toMatchObject({ value: -90, clientCount: 1 });
    expect(components.find((item) => item.name === "Novas Vendas")).toMatchObject({ value: 120, clientCount: 1 });
    expect(components.find((item) => item.name === "MRR Final")).toMatchObject({ value: 220, clientCount: 2 });
  });

  it("uses the exact same monthly population in Analytics without GMV and the Ativo em filter", () => {
    const rows = [
      { analyticsActiveMonths: ["01/2026", "02/2026"], analyticsActiveMonthsWithoutGmv: ["01/2026"], cells: [] },
      { analyticsActiveMonths: ["02/2026"], analyticsActiveMonthsWithoutGmv: ["02/2026"], cells: [] },
      { analyticsActiveMonths: [], analyticsActiveMonthsWithoutGmv: [], cells: [] },
    ] as any[];
    const matrix = { months: [{ key: "01/2026", label: "JAN/2026" }, { key: "02/2026", label: "FEV/2026" }], rows } as any;
    const filters = {
      situation: "all" as const,
      activeMonth: "02/2026",
      cancelledMonth: "all",
      cancellationRequestMonth: "all",
      contractedMonth: "all",
      billingStartedMonth: "all",
    };

    const graphCount = countMatrixActiveByMonth(matrix, false).find((item) => item.key === "02/2026")?.active;
    const filterCount = rows
      .map((row) => ({ ...row, analyticsActiveMonths: row.analyticsActiveMonthsWithoutGmv }))
      .filter((row) => matchesFaturamentoMatrixFilters(row, filters)).length;

    expect(graphCount).toBe(1);
    expect(filterCount).toBe(graphCount);
    expect(countMatrixActiveByMonth(matrix, true)[1].active).toBe(2);
  });
});
