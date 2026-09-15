import { describe, expect, it } from "vitest";
import { summarizeHubPlanChurnAverages } from "../shared/hubPlanChurn";
import { monthKeyToIndex } from "./faturamentoMatrix";
import {
  buildHubGmvRangeRevenueChurn,
  buildHubPlanChurnSeries,
  isHubProjectStage,
  selectHubPlanAtMonth,
  summarizeHubGmvRangePeriod,
  type HubPlanContract,
} from "./hubPlanChurn";

function contract(code: string, plan: string, value: number): HubPlanContract {
  return {
    code,
    plan,
    status: "ATIVO",
    cancellationStatus: null,
    contractValue: value,
    signedAt: "2025-01-01",
    cancelledAt: null,
    situationAt: null,
    noticeMonths: null,
    noticeStart: null,
    noticeEnd: null,
    replacementStart: null,
  };
}

const months = [
  { key: "01/2026", label: "JAN/2026" },
  { key: "02/2026", label: "FEV/2026" },
];

describe("HUB churn by plan", () => {
  it("assigns opening base and churn to the highest-value active parent plan", () => {
    const matrix = {
      months,
      rows: [
        { id: "lost-a", codes: ["A"], cells: [{ kind: "active", faturamento: 100 }, { kind: "churn", faturamento: 0 }], contractValues: [100, 0] },
        { id: "kept", codes: ["B"], cells: [{ kind: "active", faturamento: 300 }, { kind: "active", faturamento: 300 }], contractValues: [300, 300] },
        { id: "lost-c", codes: ["C"], cells: [{ kind: "active", faturamento: 50 }, { kind: "churn", faturamento: 0 }], contractValues: [50, 0] },
      ],
    } as any;
    const contracts = new Map<string, HubPlanContract[]>([
      ["A", [contract("A", "Business", 100)]],
      ["B", [contract("B", "Corporate", 300)]],
      ["C", [contract("C", "Business", 50)]],
    ]);
    const series = buildHubPlanChurnSeries(matrix, contracts);
    const business = series.find((point) => point.plan === "Business")!;
    const corporate = series.find((point) => point.plan === "Corporate")!;

    expect(business).toMatchObject({ openingRevenue: 150, churnRevenue: 150, openingLogos: 2, churnLogos: 2 });
    expect(business.revenuePercent).toBe(100);
    expect(business.logoPercent).toBe(100);
    expect(corporate).toMatchObject({ openingRevenue: 300, churnRevenue: 0, openingLogos: 1, churnLogos: 0 });
  });

  it("ignores a parent contract after its continuous replacement starts", () => {
    const index = monthKeyToIndex("02/2026")!;
    const business = contract("A", "Business", 100);
    const replaced = { ...contract("A", "Corporate", 300), replacementStart: index };
    expect(selectHubPlanAtMonth(["A"], new Map([["A", [business, replaced]]]), index)).toBe("Business");
  });

  it("uses the billed plan when the organization has no identifiable parent contract", () => {
    const matrix = {
      months,
      rows: [{
        id: "lost",
        codes: ["A"],
        cells: [{ kind: "active", faturamento: 100 }, { kind: "churn", faturamento: 0 }],
        contractValues: [100, 0],
      }],
    } as any;
    const series = buildHubPlanChurnSeries(
      matrix,
      new Map(),
      1,
      new Map([["A|01/2026", [{ plan: "Enterprise", value: 100 }]]]),
    );
    expect(series[0]).toMatchObject({ plan: "Enterprise", churnRevenue: 100, churnLogos: 1 });
  });

  it("calculates revenue churn percentage over opening base inside the GMV range", () => {
    const matrix = {
      months,
      rows: [
        { id: "lost", cells: [{ kind: "active", faturamento: 100 }, { kind: "churn", faturamento: 0 }], contractValues: [100, 0] },
        { id: "kept", cells: [{ kind: "active", faturamento: 300 }, { kind: "active", faturamento: 300 }], contractValues: [300, 300] },
      ],
    } as any;
    const ranges = buildHubGmvRangeRevenueChurn(
      matrix,
      1,
      new Map([["lost", "1K - 100K"], ["kept", "1K - 100K"]]),
    );
    expect(ranges.find((range) => range.range === "1K - 100K")).toMatchObject({
      openingRevenue: 400,
      churnRevenue: 100,
      churnRevenuePercent: 25,
      openingOrganizations: 2,
      churnOrganizations: 1,
    });
  });

  it("keeps organizations without qualifying GMV in an explicit range and preserves total churn", () => {
    const matrix = {
      months,
      rows: [
        { id: "without-gmv", cells: [{ kind: "active", faturamento: 200 }, { kind: "churn", faturamento: 0 }], contractValues: [200, 0] },
        { id: "with-gmv", cells: [{ kind: "active", faturamento: 300 }, { kind: "active", faturamento: 300 }], contractValues: [300, 300] },
      ],
    } as any;
    const ranges = buildHubGmvRangeRevenueChurn(matrix, 1, new Map([["with-gmv", 50_000]]));
    const withoutGmv = ranges.find((range) => range.range === "Sem GMV / abaixo de 1K")!;
    expect(withoutGmv).toMatchObject({ openingRevenue: 200, churnRevenue: 200, openingOrganizations: 1, churnOrganizations: 1 });
    expect(ranges.reduce((sum, range) => sum + range.openingRevenue, 0)).toBe(500);
    expect(ranges.reduce((sum, range) => sum + range.churnRevenue, 0)).toBe(200);
  });

  it("separates project-stage organizations from the low-GMV range", () => {
    const matrix = {
      months,
      rows: [
        { id: "project", cells: [{ kind: "active", faturamento: 200 }, { kind: "churn", faturamento: 0 }], contractValues: [200, 0] },
        { id: "small-stable", cells: [{ kind: "active", faturamento: 300 }, { kind: "active", faturamento: 300 }], contractValues: [300, 300] },
      ],
    } as any;
    const ranges = buildHubGmvRangeRevenueChurn(
      matrix,
      1,
      new Map([["project", 0], ["small-stable", 500]]),
      1,
      () => true,
      new Set(["project"]),
    );
    expect(ranges.find((range) => range.range === "Em projeto")).toMatchObject({
      openingRevenue: 200,
      churnRevenue: 200,
      openingOrganizations: 1,
      churnOrganizations: 1,
    });
    expect(ranges.find((range) => range.range === "Sem GMV / abaixo de 1K")).toMatchObject({
      openingRevenue: 300,
      churnRevenue: 0,
      openingOrganizations: 1,
      churnOrganizations: 0,
    });
  });

  it("identifies implementation using contract age, zero orders and unstable test volume", () => {
    expect(isHubProjectStage({ gmv: 900, contractAgeMonths: 3, orders: 200, previousOrders: 0 })).toBe(true);
    expect(isHubProjectStage({ gmv: 0, contractAgeMonths: 5, orders: 0, previousOrders: 100 })).toBe(true);
    expect(isHubProjectStage({ gmv: 400, contractAgeMonths: 5, orders: 3, previousOrders: 0 })).toBe(true);
    expect(isHubProjectStage({ gmv: 400, contractAgeMonths: 5, orders: 4, previousOrders: 5 })).toBe(false);
    expect(isHubProjectStage({ gmv: 0, contractAgeMonths: 7, orders: 0, previousOrders: 0 })).toBe(false);
    expect(isHubProjectStage({ gmv: 2_000, contractAgeMonths: 2, orders: 1, previousOrders: 0 })).toBe(false);
  });

  it("converts revenue values to net while preserving the churn percentage", () => {
    const matrix = {
      months,
      rows: [
        { id: "lost", cells: [{ kind: "active", faturamento: 100 }, { kind: "churn", faturamento: 0 }], contractValues: [100, 0] },
        { id: "kept", cells: [{ kind: "active", faturamento: 300 }, { kind: "active", faturamento: 300 }], contractValues: [300, 300] },
      ],
    } as any;
    const gross = buildHubGmvRangeRevenueChurn(matrix, 1, new Map(), 1);
    const net = buildHubGmvRangeRevenueChurn(matrix, 1, new Map(), 0.9165);
    const grossTotal = gross.reduce((sum, range) => sum + range.churnRevenue, 0);
    const netTotal = net.reduce((sum, range) => sum + range.churnRevenue, 0);
    expect(grossTotal).toBe(100);
    expect(netTotal).toBeCloseTo(91.65, 6);
    expect(net.find((range) => range.churnRevenue > 0)?.churnRevenuePercent).toBe(25);
  });

  it("sums monthly values and calculates weighted percentages across the selected range", () => {
    const summary = summarizeHubGmvRangePeriod([
      {
        key: "02/2026",
        label: "FEV/2026",
        ranges: [
          { range: "1K - 100K", openingRevenue: 400, churnRevenue: 100, churnRevenuePercent: 25, openingOrganizations: 2, churnOrganizations: 1, gmvTotal: 4_000, organizationIds: ["a", "b"], churnOrganizationIds: ["a"] },
          { range: "100K - 200K", openingRevenue: 600, churnRevenue: 0, churnRevenuePercent: 0, openingOrganizations: 3, churnOrganizations: 0, gmvTotal: 6_000, organizationIds: ["c", "d", "e"], churnOrganizationIds: [] },
        ],
      },
      {
        key: "03/2026",
        label: "MAR/2026",
        ranges: [
          { range: "1K - 100K", openingRevenue: 200, churnRevenue: 100, churnRevenuePercent: 50, openingOrganizations: 1, churnOrganizations: 1, gmvTotal: 2_000, organizationIds: ["b"], churnOrganizationIds: ["b"] },
          { range: "100K - 200K", openingRevenue: 800, churnRevenue: 200, churnRevenuePercent: 25, openingOrganizations: 4, churnOrganizations: 1, gmvTotal: 8_000, organizationIds: ["b", "d", "f", "g"], churnOrganizationIds: ["b"] },
        ],
      },
    ] as any);
    const firstRange = summary.ranges.find((range) => range.range === "1K - 100K")!;
    expect(firstRange).toMatchObject({
      openingRevenue: 600,
      churnRevenue: 200,
      openingOrganizations: 2,
      churnOrganizations: 2,
      gmvTotal: 6_000,
      gmvSharePercent: 30,
      revenueSharePercent: 30,
    });
    expect(firstRange.churnRevenuePercent).toBeCloseTo(33.333333, 5);
    expect(summary.totals).toMatchObject({
      openingRevenue: 2_000,
      churnRevenue: 400,
      churnRevenuePercent: 20,
      openingOrganizations: 7,
      churnOrganizations: 2,
      gmvTotal: 20_000,
    });
    expect(summary.ranges.reduce((sum, range) => sum + range.openingOrganizations, 0)).toBe(8);
    expect(summary.totals.openingOrganizations).toBe(7);
  });

  it("filters every plan denominator and churn event by the shared channel population", () => {
    const matrix = {
      months,
      rows: [
        { id: "ar", codes: ["A"], cells: [{ kind: "active", faturamento: 100 }, { kind: "churn", faturamento: 0 }], contractValues: [100, 0] },
        { id: "inbound", codes: ["B"], cells: [{ kind: "active", faturamento: 300 }, { kind: "churn", faturamento: 0 }], contractValues: [300, 0] },
      ],
    } as any;
    const contracts = new Map<string, HubPlanContract[]>([
      ["A", [contract("A", "Business", 100)]],
      ["B", [contract("B", "Corporate", 300)]],
    ]);
    const series = buildHubPlanChurnSeries(matrix, contracts, 1, new Map(), (row) => row.id === "ar");
    expect(series).toHaveLength(1);
    expect(series[0]).toMatchObject({ plan: "Business", openingRevenue: 100, churnRevenue: 100, churnLogos: 1 });
  });

  it("calculates monthly revenue and logo churn averages inside the selected period", () => {
    const averages = summarizeHubPlanChurnAverages([
      { key: "02/2026", plan: "Business", churnRevenue: 100, revenuePercent: 10, churnLogos: 2, logoPercent: 5 },
      { key: "03/2026", plan: "Business", churnRevenue: 300, revenuePercent: 20, churnLogos: 4, logoPercent: 15 },
      { key: "04/2026", plan: "Business", churnRevenue: 900, revenuePercent: 90, churnLogos: 9, logoPercent: 90 },
    ], "02/2026", "03/2026");
    expect(averages[0]).toEqual({
      plan: "Business",
      months: 2,
      averageRevenuePercent: 15,
      averageLogoPercent: 10,
      averageRevenue: 200,
      averageLogos: 3,
    });
  });
});
