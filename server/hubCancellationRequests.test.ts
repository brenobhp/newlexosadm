import { beforeEach, describe, expect, it, vi } from "vitest";
import { matchesMrrMatrixFilters } from "../shared/mrrMatrixFilters";
import { buildMonthlyHubCancellationRequestSeries, getMonthlyHubCancellationRequests } from "./hubCancellationRequests";
import { buildMonthlyMrrChurnSeries, getHubChannelRowFilter } from "./analyticsActivity";
import { billingTimelineMetadata, classifyBillingTimeline, contractValueAtMonth, monthKeyToIndex, type BillingMatrixRow, type ParentContractPeriod } from "./faturamentoMatrix";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  execute: vi.fn(),
  getFatorLiquido: vi.fn(),
  getFaturamentoActivityMatrix: vi.fn(),
}));

vi.mock("./db", () => ({
  getDb: mocks.getDb,
  getFatorLiquido: mocks.getFatorLiquido,
  buildCompetenciaEfetivaSQL: vi.fn(),
  buildDuplicateExclusionSQL: vi.fn(),
  getExcecoesCompetenciaSet: vi.fn(),
  getReleasedCompetenceKeys: vi.fn(),
}));
vi.mock("./faturamentoMatrix", async (importOriginal) => ({
  ...await importOriginal<typeof import("./faturamentoMatrix")>(),
  getFaturamentoActivityMatrix: mocks.getFaturamentoActivityMatrix,
}));

const keys = ["01/2026", "02/2026", "03/2026", "04/2026"];
const months = keys.map((key) => ({ key, label: key, index: monthKeyToIndex(key)! }));
function row(overrides: Partial<BillingMatrixRow> = {}): BillingMatrixRow {
  return {
    id: "org-1", name: "Organização", tenantId: "1", codes: ["T1", "T2"], clientNames: ["Cliente 1", "Cliente 2"],
    contractedMonths: [], cancelledMonths: ["04/2026"], cancellationRequestMonths: ["03/2026"], noticeStartedMonths: ["02/2026"],
    billingStartedMonth: "12/2025", analyticsActiveMonths: keys.slice(0, 3), analyticsActiveMonthsWithoutGmv: keys.slice(0, 3),
    gmvActiveMonths: [], contractValues: [200, 200, 200, 0],
    cells: [
      { kind: "active", faturamento: 100, receita: 0, label: "Ativo", reason: "Faturado" },
      { kind: "notice", faturamento: 120, receita: 0, label: "Aviso", reason: "Aviso" },
      { kind: "bonus_notice", faturamento: 0, receita: 0, label: "Aviso bonificado", reason: "Aviso" },
      { kind: "churn", faturamento: 0, receita: 0, label: "Churn", reason: "Finalizado" },
    ],
    ...overrides,
  };
}
function matrix(rows = [row()]) { return { segment: "HUB" as const, months, rows }; }

beforeEach(async () => {
  vi.clearAllMocks();
  mocks.getDb.mockResolvedValue({ execute: mocks.execute });
  mocks.execute.mockResolvedValue([[{ organizacao_id: "org-1", canal: "AR" }, { organizacao_id: "org-2", canal: "INBOUND" }]]);
  mocks.getFatorLiquido.mockResolvedValue(0.8);
  mocks.getFaturamentoActivityMatrix.mockImplementation(async (segment) => ({ ...matrix(), segment }));
  const { invalidateAnalyticsMatricesCache } = await import("./analyticsActivity");
  invalidateAnalyticsMatricesCache();
});

describe("HUB cancellation requests: month of notice entry", () => {
  it("uses notice entry, not cancellation request date, churn date or every notice cell", () => {
    const result = buildMonthlyHubCancellationRequestSeries(matrix());
    expect(result.map((point) => point.requestCount)).toEqual([0, 1, 0, 0]);
    expect(result[1]).toMatchObject({ key: "02/2026", mes: "Fev", ano: 2026, label: "Fev/2026", openingMrr: 100, requestValue: 120 });
    expect(result[1].requestPercent).toBe((120 / 100) * 100);
    expect(buildMonthlyMrrChurnSeries(matrix())[3].churnCount).toBe(1);
  });

  it("keeps exact population parity with the MRR filter, including zero-valued rows and repeated parent months", () => {
    const rows = [row({ noticeStartedMonths: ["02/2026", "02/2026"] }), row({ id: "org-2", noticeStartedMonths: ["01/2026", "03/2026"], cells: [], contractValues: [] }), row({ id: "org-3", noticeStartedMonths: [] })];
    const source = matrix(rows);
    const result = buildMonthlyHubCancellationRequestSeries(source);
    for (const point of result) {
      const count = rows.filter((item) => matchesMrrMatrixFilters(item, {
        activeMonth: "all", nmrrMonth: "all", churnMonth: "all", mrrWithoutBillingMonth: "all", noticeStartMonth: point.key,
      })).length;
      expect(point.requestCount).toBe(count);
    }
    expect(result[1].requestCount).toBe(1);
    expect(result[0]).toMatchObject({ requestCount: 1, requestValue: 0, unvaluedCount: 1 });
  });

  it("preserves actual first-month requests without inventing previous-month denominator", () => {
    const result = buildMonthlyHubCancellationRequestSeries(matrix([row({ noticeStartedMonths: ["01/2026"] })]));
    expect(result[0]).toMatchObject({ requestCount: 1, requestValue: 100, openingMrr: null, requestPercent: null });
  });

  it("does not infer an old notice start from the first displayed notice month", () => {
    const result = buildMonthlyHubCancellationRequestSeries(matrix([row({ noticeStartedMonths: ["11/2025"] })]));
    expect(result.every((point) => point.requestCount === 0)).toBe(true);
  });

  it("preserves prior billing for bonus_notice and does not use accounting revenue as displayed MRR", () => {
    const item = row({ noticeStartedMonths: ["03/2026"] });
    item.cells[2] = { ...item.cells[2], receita: 99999 };
    const result = buildMonthlyHubCancellationRequestSeries(matrix([item]));
    expect(result[2]).toMatchObject({ requestCount: 1, requestValue: 120, openingMrr: 120, requestPercent: 100 });
  });

  it("uses contractual fallback for notice before first billing", () => {
    const item = row({ cells: row().cells.map((cell) => ({ ...cell, faturamento: 0 })), contractValues: [250, 250, 250, 0] });
    expect(buildMonthlyHubCancellationRequestSeries(matrix([item]))[1]).toMatchObject({ requestValue: 250, openingMrr: 250 });
  });

  it.each(["churn", "residual"] as const)("uses preceding eligible MRR when entry cell is %s, never residual billing", (kind) => {
    const item = row();
    item.cells[1] = { ...item.cells[1], kind, faturamento: 88888 };
    item.contractValues[1] = 0;
    const result = buildMonthlyHubCancellationRequestSeries(matrix([item]));
    expect(result[1]).toMatchObject({ requestCount: 1, requestValue: 100, openingMrr: 100 });
  });

  it("keeps unvalued requests visible without resurrecting residual or prior cancelled MRR", () => {
    const item = row({
      cells: row().cells.map((cell) => ({ ...cell, kind: "residual", faturamento: 99999 })),
      contractValues: [500, 500, 500, 500],
    });
    expect(buildMonthlyHubCancellationRequestSeries(matrix([item]))[1]).toMatchObject({ requestCount: 1, requestValue: 0, openingMrr: 0, requestPercent: null, unvaluedCount: 1 });
  });

  it("uses the entire filtered opening base, not just organizations requesting cancellation", () => {
    const result = buildMonthlyHubCancellationRequestSeries(matrix([row(), row({ id: "org-2", noticeStartedMonths: [] })]));
    expect(result[1]).toMatchObject({ requestValue: 120, openingMrr: 200, requestCount: 1 });
    expect(result[1].requestPercent).toBe((120 / 200) * 100);
  });

  it("converts values and opening MRR, keeping percentages and counts unchanged", () => {
    const gross = buildMonthlyHubCancellationRequestSeries(matrix());
    const net = buildMonthlyHubCancellationRequestSeries(matrix(), 0.8);
    expect(net[1].requestValue).toBe(gross[1].requestValue * 0.8);
    expect(net[1].openingMrr).toBe(gross[1].openingMrr! * 0.8);
    expect(net[1].requestPercent).toBeCloseTo(gross[1].requestPercent!);
    expect(net.map((point) => point.requestCount)).toEqual(gross.map((point) => point.requestCount));
  });

  it("channel-filtered AR + Inbound reconciles values, counts and opening base to ALL", () => {
    const source = matrix([row(), row({ id: "org-2", noticeStartedMonths: ["02/2026"] })]);
    const all = buildMonthlyHubCancellationRequestSeries(source);
    const ar = buildMonthlyHubCancellationRequestSeries(source, 1, (item) => item.id === "org-1");
    const inbound = buildMonthlyHubCancellationRequestSeries(source, 1, (item) => item.id === "org-2");
    all.forEach((point, position) => {
      expect(point.requestValue).toBe(ar[position].requestValue + inbound[position].requestValue);
      expect(point.requestCount).toBe(ar[position].requestCount + inbound[position].requestCount);
      if (position > 0) expect(point.openingMrr).toBe(ar[position].openingMrr! + inbound[position].openingMrr!);
    });
  });

  it("returns only months supplied by the released matrix and handles empty data", () => {
    const source = matrix([row({ noticeStartedMonths: ["08/2026"] })]);
    expect(buildMonthlyHubCancellationRequestSeries(source).map((point) => point.key)).toEqual(keys);
    expect(buildMonthlyHubCancellationRequestSeries(source).every((point) => point.requestCount === 0)).toBe(true);
    expect(buildMonthlyHubCancellationRequestSeries({ months: [], rows: [] })).toEqual([]);
  });

  it("does not change input rows, financial cells or actual churn results", () => {
    const source = matrix();
    const before = structuredClone(source);
    const churn = buildMonthlyMrrChurnSeries(source);
    buildMonthlyHubCancellationRequestSeries(source);
    expect(source).toEqual(before);
    expect(buildMonthlyMrrChurnSeries(source)).toEqual(churn);
  });

  it("reuses contract metadata so bonus, continuous replacements and undone requests match MRR", () => {
    const base: ParentContractPeriod = {
      status: "Ativo", cancellationStatus: "PROGRAMADO", isParent: true, contractNumber: "PAI", signedAt: "2025-01-10",
      cancelledAt: "2026-03-15", noticeStart: "02/2026", noticeEnd: "04/2026", noticeMonths: null,
      bonusStart: "2026-02-01", bonusEnd: "2026-03-31", contractValue: 200,
    };
    const activity = months.map((_, index) => ({ faturamento: index === 0 ? 100 : 0, receita: 0 }));
    const variants = [base, { ...base, replacementStart: monthKeyToIndex("04/2026") }, { ...base, cancellationStatus: "CANCELADO" }];
    const rows = variants.map((contract, index) => {
      const metadata = billingTimelineMetadata(activity, [contract], months.map((month) => month.index));
      return row({ id: `org-${index}`, ...metadata, cells: classifyBillingTimeline(activity, [contract], months.map((month) => month.index)), contractValues: months.map((month) => contractValueAtMonth([contract], month.index)) });
    });
    const result = buildMonthlyHubCancellationRequestSeries(matrix(rows));
    expect(result[1]).toMatchObject({ requestCount: 1, requestValue: 100 });
    expect(rows[0].cells[1].kind).toBe("bonus_notice");
  });
});

describe("shared channel filtering and aligned data access (mocked database)", () => {
  it("ALL does not query organization channels", async () => {
    const include = await getHubChannelRowFilter("ALL");
    expect(include(row())).toBe(true);
    expect(mocks.getDb).not.toHaveBeenCalled();
  });

  it("AR and INBOUND use the same mapping as the MRR/churn graphs, with legacy Inbound default", async () => {
    const ar = await getHubChannelRowFilter("AR");
    const inbound = await getHubChannelRowFilter("INBOUND");
    expect(ar(row())).toBe(true);
    expect(ar(row({ id: "org-2" }))).toBe(false);
    expect(inbound(row({ id: "org-2" }))).toBe(true);
    expect(inbound(row({ id: "unknown" }))).toBe(true);
  });

  it("uses HUB matrix, configured net conversion and AR filter without any real data writes", async () => {
    const source = matrix([row(), row({ id: "org-2" })]);
    mocks.getFaturamentoActivityMatrix.mockImplementation(async (segment) => ({ ...source, segment }));
    const result = await getMonthlyHubCancellationRequests("AR", "liquido");
    expect(mocks.getFatorLiquido).toHaveBeenCalledTimes(1);
    expect(result[1]).toMatchObject({ requestCount: 1, requestValue: 120 * 0.8, openingMrr: 100 * 0.8 });
    expect(mocks.execute).toHaveBeenCalledTimes(1);
  });

  it("defaults to ALL/gross and reuses the matrix cache", async () => {
    await getMonthlyHubCancellationRequests();
    await getMonthlyHubCancellationRequests();
    expect(mocks.getFaturamentoActivityMatrix).toHaveBeenCalledTimes(2);
    expect(mocks.getFatorLiquido).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
  });
});
