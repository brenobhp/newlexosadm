import { describe, expect, it } from "vitest";
import { buildMrrMatrixFromBilling, keepMrrRowsActiveInPeriod } from "./mrrMatrix";
import { countMatrixActiveByMonth } from "./analyticsActivity";
import { matchesMrrMatrixFilters } from "../shared/mrrMatrixFilters";

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "org-1",
    name: "Cliente",
    tenantId: "1",
    codes: ["T1"],
    clientNames: ["Cliente"],
    contractedMonths: ["01/2026"],
    cancelledMonths: ["04/2026"],
    cancellationRequestMonths: [],
    billingStartedMonth: "01/2026",
    analyticsActiveMonths: [],
    analyticsActiveMonthsWithoutGmv: [],
    gmvActiveMonths: [],
    contractValues: [150, 150, 150, 0],
    cells: [
      { kind: "active", label: "Ativo", reason: "Faturamento", faturamento: 100, receita: 0 },
      { kind: "exemption", label: "Isenção", reason: "Sem faturamento", faturamento: 0, receita: 0 },
      { kind: "notice", label: "Aviso", reason: "Aviso prévio", faturamento: 0, receita: 0 },
      { kind: "churn", label: "Churn", reason: "Cancelado", faturamento: 0, receita: 0 },
    ],
    ...overrides,
  } as any;
}

describe("MRR activity matrix", () => {
  const months = ["01/2026", "02/2026", "03/2026", "04/2026"].map((key) => ({ key, label: key }));

  it("prioritizes billing, carries prior billing and marks NMRR, churn and missing billing", () => {
    const result = buildMrrMatrixFromBilling({ segment: "HUB" as const, months, rows: [row()] });
    const item = result.rows[0];
    expect(item.cells.map((cell) => cell.mrr)).toEqual([100, 100, 100, 0]);
    expect(item.cells[0]).toMatchObject({ nmrr: true, mrrSource: "billing", mrrWithoutBilling: false });
    expect(item.cells[1]).toMatchObject({ mrrSource: "prior_billing", mrrWithoutBilling: true });
    expect(item.cells[3]).toMatchObject({ churnStarted: true, mrr: 0 });
    expect(item.nmrrMonths).toEqual(["01/2026"]);
    expect(item.churnMonths).toEqual(["04/2026"]);
    expect(item.mrrWithoutBillingMonths).toEqual(["02/2026", "03/2026"]);
  });

  it("uses contract value for initial bonus and never treats residual as MRR", () => {
    const result = buildMrrMatrixFromBilling({
      segment: "ERP" as const,
      months: months.slice(0, 2),
      rows: [row({
        contractedMonths: ["01/2026"],
        cancelledMonths: [],
        contractValues: [250, 0],
        cells: [
          { kind: "bonus", label: "Bonificação", reason: "Inicial", faturamento: 0, receita: 0 },
          { kind: "residual", label: "Residual", reason: "Pós-churn", faturamento: 90, receita: 0 },
        ],
      })],
    });
    expect(result.rows[0].cells[0]).toMatchObject({ mrr: 250, mrrSource: "contract", nmrr: true, mrrWithoutBilling: true });
    expect(result.rows[0].cells[1]).toMatchObject({ mrr: 0, mrrSource: "none", nmrr: false });
  });

  it("combines monthly filters", () => {
    const item = {
      analyticsActiveMonthsWithoutGmv: ["01/2026"],
      mrrActiveMonths: ["01/2026", "02/2026"],
      nmrrMonths: ["01/2026"],
      churnMonths: ["04/2026"],
      mrrWithoutBillingMonths: ["02/2026"],
    };
    expect(matchesMrrMatrixFilters(item, { activeMonth: "01/2026", nmrrMonth: "all", churnMonth: "all", mrrWithoutBillingMonth: "all" })).toBe(true);
    expect(matchesMrrMatrixFilters(item, { activeMonth: "02/2026", nmrrMonth: "all", churnMonth: "all", mrrWithoutBillingMonth: "all" })).toBe(false);
    expect(matchesMrrMatrixFilters(item, { activeMonth: "all", nmrrMonth: "03/2026", churnMonth: "all", mrrWithoutBillingMonth: "all" })).toBe(false);
  });

  it("uses the same active population as Analytics, not every row with contractual MRR", () => {
    const rows = [
      row({ id: "active", analyticsActiveMonthsWithoutGmv: ["01/2026"] }),
      row({ id: "contract-only", analyticsActiveMonthsWithoutGmv: [] }),
    ];
    const result = buildMrrMatrixFromBilling({ segment: "HUB" as const, months, rows });
    const analyticsCount = countMatrixActiveByMonth(result, false)[0].active;
    const filteredCount = result.rows.filter((item) => matchesMrrMatrixFilters(item, {
      activeMonth: "01/2026",
      nmrrMonth: "all",
      churnMonth: "all",
      mrrWithoutBillingMonth: "all",
    })).length;
    expect(analyticsCount).toBe(1);
    expect(filteredCount).toBe(analyticsCount);
  });
});

describe("MRR matrix keeps only rows with activity in the loaded period", () => {
  const months = ["01/2026", "02/2026", "03/2026"].map((key) => ({ key, label: key }));
  const empty = (kind = "churn") => ({ kind, label: kind, reason: "", faturamento: 0, receita: 0 });
  const base = (overrides: Record<string, unknown>) => ({
    id: "x", name: "X", tenantId: "1", codes: ["T1"], clientNames: ["X"],
    contractedMonths: [], cancelledMonths: [], cancellationRequestMonths: [], noticeStartedMonths: [],
    billingStartedMonth: null, analyticsActiveMonths: [], analyticsActiveMonthsWithoutGmv: [], gmvActiveMonths: [],
    contractValues: [0, 0, 0], cells: [empty(), empty(), empty()],
    ...overrides,
  }) as any;

  it("removes old churn without activity and keeps each kind of activity in the period", () => {
    const rows = [
      base({ id: "old-churn", cancelledMonths: ["05/2024"], noticeStartedMonths: ["03/2024"], cancellationRequestMonths: ["03/2024"] }),
      base({ id: "never-contracted", cells: [empty("before"), empty("before"), empty("before")] }),
      base({ id: "gmv", gmvActiveMonths: ["02/2026"] }),
      base({ id: "receita", cells: [empty(), { ...empty("residual"), receita: 50 }, empty()] }),
      base({ id: "contract", cells: [empty("before"), empty("contracted_no_billing"), empty("contracted_no_billing")] }),
      base({ id: "bonus", cells: [empty("bonus"), empty("bonus"), empty("bonus")] }),
      base({ id: "churn-2026", cancelledMonths: ["01/2026"] }),
      base({ id: "notice-start", noticeStartedMonths: ["03/2026"] }),
      base({ id: "mrr", cells: [{ ...empty("active"), faturamento: 100 }, empty("observation"), empty("observation")] }),
    ];
    const result = keepMrrRowsActiveInPeriod(buildMrrMatrixFromBilling({ segment: "HUB" as const, months, rows }));
    expect(result.rows.map((item) => item.id)).toEqual(["gmv", "receita", "contract", "bonus", "churn-2026", "notice-start", "mrr"]);
  });
});
