import { describe, expect, it } from "vitest";
import {
  buildHubOperationalGmvMonth,
  summarizeHubOperationalGmvPeriod,
  type HubOperationalGmvMonthInput,
} from "./hubGmvOperational";

const LABELS = [
  "Em projeto", "Sem GMV / abaixo de 1K", "1K - 100K", "100K - 200K", "200K - 300K",
  "300K - 500K", "500K - 700K", "700K - 1M", "1M - 3M", "3M - 5M", "5M - 10M", "10M+",
  "Sem vínculo com organização", "Vínculo ambíguo", "Tenants de teste",
];
function month(
  sales: Array<[string, number]> = [],
  bindings: Array<[string, string[]]> = [],
  options: Partial<HubOperationalGmvMonthInput> = {},
) {
  return buildHubOperationalGmvMonth({
    gmvByTenant: new Map(sales), organizationsByTenant: new Map(bindings),
    testTenantIds: new Set(), ...options,
  });
}
function range<T extends { range: string }>(ranges: T[], label: string): T {
  const found = ranges.find((item) => item.range === label);
  if (!found) throw new Error(`Missing range: ${label}`);
  return found;
}
function total(ranges: ReturnType<typeof month>) {
  return ranges.reduce((sum, item) => sum + item.gmvTotal, 0);
}

describe("buildHubOperationalGmvMonth", () => {
  it("always returns all exact normal and special labels, without financial fields", () => {
    const ranges = month();
    expect(ranges.map((item) => item.range)).toEqual(LABELS);
    for (const item of ranges) {
      expect(item).toEqual({ range: item.range, gmvTotal: 0, organizationIds: [], tenantIds: [] });
    }
  });

  it("includes sales without requiring an active/opening revenue population", () => {
    const ranges = month([["t", 50_000]], [["t", ["new-org"]]]);
    expect(range(ranges, "1K - 100K")).toEqual({
      range: "1K - 100K", gmvTotal: 50_000, organizationIds: ["new-org"], tenantIds: ["t"],
    });
  });

  it("sums multiple tenants of one organization before selecting its range", () => {
    const ranges = month([["a", 60_000], ["b", 60_000]], [["a", ["org"]], ["b", ["org"]]]);
    expect(range(ranges, "100K - 200K")).toMatchObject({
      gmvTotal: 60_000 + 60_000, organizationIds: ["org"], tenantIds: ["a", "b"],
    });
    expect(range(ranges, "1K - 100K").gmvTotal).toBe(0);
  });

  it("deduplicates repeated bindings and contributes each Map tenant only once", () => {
    const ranges = month([["t", 50_000], ["t", 50_000]], [["t", ["org", "org", "org"]]]);
    expect(range(ranges, "1K - 100K")).toMatchObject({
      gmvTotal: 50_000, organizationIds: ["org"], tenantIds: ["t"],
    });
    expect(range(ranges, "Vínculo ambíguo").tenantIds).toEqual([]);
  });

  it("does not multiply or arbitrarily attribute ambiguous GMV", () => {
    const ranges = month([["t", 120_000]], [["t", ["a", "a", "b", "b"]]]);
    expect(range(ranges, "Vínculo ambíguo")).toMatchObject({
      gmvTotal: 120_000, organizationIds: [], tenantIds: ["t"],
    });
    expect(total(ranges)).toBe(120_000);
    expect(ranges.flatMap((item) => item.organizationIds)).toEqual([]);
  });

  it("keeps unknown and explicitly unlinked tenants in the unassigned range", () => {
    const ranges = month([["unknown", 20_000], ["empty", 0]], [["empty", []]]);
    expect(range(ranges, "Sem vínculo com organização")).toMatchObject({
      gmvTotal: 20_000, organizationIds: [], tenantIds: ["unknown", "empty"],
    });
  });

  it("gives test status precedence over unique, ambiguous and missing bindings", () => {
    const sales: Array<[string, number]> = [["bound", 10_000], ["ambiguous", 20_000], ["unknown", 30_000]];
    const ranges = month(sales, [["bound", ["a"]], ["ambiguous", ["b", "c"]]], {
      testTenantIds: new Set(sales.map(([id]) => id)),
    });
    expect(range(ranges, "Tenants de teste")).toMatchObject({
      gmvTotal: 10_000 + 20_000 + 30_000, organizationIds: [], tenantIds: sales.map(([id]) => id),
    });
    expect(range(ranges, "Vínculo ambíguo").gmvTotal).toBe(0);
    expect(ranges.flatMap((item) => item.organizationIds)).toEqual([]);
  });

  it("filters normal, test and ambiguous tenants using any matching binding", () => {
    const sales: Array<[string, number]> = [
      ["ar", 2_000], ["inbound", 3_000], ["mixed", 4_000], ["rejected", 5_000],
      ["test-ar", 6_000], ["test-mixed", 7_000], ["test-rejected", 8_000],
    ];
    const channels = new Map([["a", "AR"], ["b", "INBOUND"], ["c", "INBOUND"]]);
    const ranges = month(sales, [
      ["ar", ["a"]], ["inbound", ["b"]], ["mixed", ["b", "a"]], ["rejected", ["b", "c"]],
      ["test-ar", ["a"]], ["test-mixed", ["b", "a"]], ["test-rejected", ["b", "c"]],
    ], {
      testTenantIds: new Set(["test-ar", "test-mixed", "test-rejected"]),
      includeOrganization: (id) => channels.get(id) === "AR",
    });
    expect(range(ranges, "1K - 100K")).toMatchObject({ gmvTotal: 2_000, organizationIds: ["a"], tenantIds: ["ar"] });
    expect(range(ranges, "Vínculo ambíguo")).toMatchObject({ gmvTotal: 4_000, organizationIds: [], tenantIds: ["mixed"] });
    expect(range(ranges, "Tenants de teste")).toMatchObject({ gmvTotal: 6_000 + 7_000, organizationIds: [], tenantIds: ["test-ar", "test-mixed"] });
    expect(total(ranges)).toBe(2_000 + 4_000 + 6_000 + 7_000);
  });

  it("allows unassigned and unassigned tests by default even when callback excludes organizations", () => {
    const ranges = month([["unknown", 10], ["test", 20]], [], {
      testTenantIds: new Set(["test"]), includeOrganization: () => false,
    });
    expect(range(ranges, "Sem vínculo com organização").tenantIds).toEqual(["unknown"]);
    expect(range(ranges, "Tenants de teste").tenantIds).toEqual(["test"]);
  });

  it("includeUnassigned=false removes only unlinked regular/test tenants", () => {
    const ranges = month([["unknown", 10], ["test", 20], ["bound", 30], ["mixed", 40]], [
      ["bound", ["a"]], ["mixed", ["a", "b"]],
    ], { testTenantIds: new Set(["test", "bound"]), includeUnassigned: false });
    expect(range(ranges, "Sem vínculo com organização").tenantIds).toEqual([]);
    expect(range(ranges, "Tenants de teste").tenantIds).toEqual(["bound"]);
    expect(range(ranges, "Vínculo ambíguo").tenantIds).toEqual(["mixed"]);
    expect(total(ranges)).toBe(30 + 40);
  });

  it("retains sales-present zero GMV without requiring active membership", () => {
    const ranges = month([["zero", 0]], [["zero", ["org"]]]);
    expect(range(ranges, "Sem GMV / abaixo de 1K")).toMatchObject({ gmvTotal: 0, organizationIds: ["org"], tenantIds: ["zero"] });
  });

  it("adds allowed active organizations without sales, without fabricating tenant counts", () => {
    const ranges = month([["sale", 2_000]], [["sale", ["sold"]]], {
      activeOrganizationIds: new Set(["sold", "active", "excluded"]), includeOrganization: (id) => id !== "excluded",
    });
    expect(range(ranges, "Sem GMV / abaixo de 1K")).toMatchObject({ gmvTotal: 0, organizationIds: ["active"], tenantIds: [] });
    expect(range(ranges, "1K - 100K").organizationIds).toEqual(["sold"]);
    expect(total(ranges)).toBe(2_000);
  });

  it("does not add active logos identified only through test/ambiguous bindings, even without sales", () => {
    const ranges = month([], [["test", ["test-org"]], ["mixed", ["a", "b"]], ["valid", ["a"]]], {
      testTenantIds: new Set(["test"]), activeOrganizationIds: new Set(["test-org", "a", "b", "no-binding"]),
    });
    expect(range(ranges, "Sem GMV / abaixo de 1K").organizationIds).toEqual(["a", "no-binding"]);
  });

  it("uses the prepared project set only for organization aggregate GMV below 1000", () => {
    const ranges = month([["low", 999], ["boundary", 1_000], ["part-a", 600], ["part-b", 600]], [
      ["low", ["low"]], ["boundary", ["boundary"]], ["part-a", ["sum"]], ["part-b", ["sum"]],
    ], {
      activeOrganizationIds: new Set(["zero"]), projectOrganizationIds: new Set(["low", "boundary", "sum", "zero"]),
    });
    expect(range(ranges, "Em projeto")).toMatchObject({ gmvTotal: 999, organizationIds: ["low", "zero"], tenantIds: ["low"] });
    expect(range(ranges, "1K - 100K").organizationIds).toEqual(["boundary", "sum"]);
  });

  it.each([
    [-10, "Sem GMV / abaixo de 1K"], [0, "Sem GMV / abaixo de 1K"], [999.99, "Sem GMV / abaixo de 1K"],
    [1_000, "1K - 100K"], [99_999.99, "1K - 100K"], [100_000, "100K - 200K"],
    [200_000, "200K - 300K"], [300_000, "300K - 500K"], [500_000, "500K - 700K"],
    [700_000, "700K - 1M"], [1_000_000, "1M - 3M"], [3_000_000, "3M - 5M"],
    [5_000_000, "5M - 10M"], [10_000_000, "10M+"],
  ])("classifies GMV %s in %s with inclusive lower/exclusive upper bounds", (gmv, label) => {
    const ranges = month([["t", gmv]], [["t", ["org"]]]);
    expect(range(ranges, label)).toMatchObject({ gmvTotal: gmv, organizationIds: ["org"], tenantIds: ["t"] });
    expect(total(ranges)).toBe(gmv);
  });

  it("conserves negative GMV for normal, project and all special ranges", () => {
    const sales: Array<[string, number]> = [["positive", 2_000], ["negative", -3_000], ["project", -10], ["unknown", -20], ["mixed", -30], ["test", -40]];
    const ranges = month(sales, [["positive", ["org"]], ["negative", ["org"]], ["project", ["project"]], ["mixed", ["a", "b"]]], {
      testTenantIds: new Set(["test"]), projectOrganizationIds: new Set(["project"]),
    });
    expect(range(ranges, "Sem GMV / abaixo de 1K").gmvTotal).toBe(2_000 - 3_000);
    expect(range(ranges, "Em projeto").gmvTotal).toBe(-10);
    expect(range(ranges, "Sem vínculo com organização").gmvTotal).toBe(-20);
    expect(range(ranges, "Vínculo ambíguo").gmvTotal).toBe(-30);
    expect(range(ranges, "Tenants de teste").gmvTotal).toBe(-40);
    expect(total(ranges)).toBe(sales.reduce((sum, [, gmv]) => sum + gmv, 0));
  });
});

describe("summarizeHubOperationalGmvPeriod", () => {
  it("sums monthly GMV but deduplicates organization/tenant counts across months and migrating ranges", () => {
    const bindings: Array<[string, string[]]> = [["mover", ["a"]], ["stable", ["b"]]];
    const summary = summarizeHubOperationalGmvPeriod([
      { key: "01/2026", ranges: month([["mover", 50_000], ["stable", 50_000], ["unknown", 10_000]], bindings) },
      { key: "02/2026", ranges: month([["mover", 150_000], ["stable", 80_000], ["unknown", 20_000]], bindings) },
    ]);
    const expectedGmv = 50_000 + 50_000 + 10_000 + 150_000 + 80_000 + 20_000;
    expect(range(summary.ranges, "1K - 100K")).toEqual({
      range: "1K - 100K", gmvTotal: 50_000 + 50_000 + 80_000, gmvOrganizations: 2, gmvTenants: 2,
      gmvSharePercent: ((50_000 + 50_000 + 80_000) / expectedGmv) * 100,
    });
    expect(range(summary.ranges, "100K - 200K")).toMatchObject({ gmvTotal: 150_000, gmvOrganizations: 1, gmvTenants: 1 });
    expect(range(summary.ranges, "Sem vínculo com organização")).toMatchObject({ gmvTotal: 10_000 + 20_000, gmvOrganizations: 0, gmvTenants: 1 });
    expect(summary.totals).toEqual({ gmvTotal: expectedGmv, gmvOrganizations: 2, gmvTenants: 3, gmvSharePercent: 100 });
    expect(summary.ranges.reduce((sum, item) => sum + item.gmvOrganizations, 0)).toBe(3);
    expect(summary.ranges.reduce((sum, item) => sum + item.gmvTenants, 0)).toBe(4);
    expect(summary.ranges.reduce((sum, item) => sum + item.gmvSharePercent, 0)).toBeCloseTo(100);
    expect(summary.ranges.map((item) => item.range)).toEqual(LABELS);
    expect(Object.keys(summary.totals).sort()).toEqual(["gmvOrganizations", "gmvSharePercent", "gmvTenants", "gmvTotal"]);
  });

  it("deduplicates a tenant that migrates from normal to ambiguous and then test status", () => {
    const summary = summarizeHubOperationalGmvPeriod([
      { key: "01/2026", ranges: month([["t", 10]], [["t", ["org"]]]) },
      { key: "02/2026", ranges: month([["t", 20]], [["t", ["a", "b"]]]) },
      { key: "03/2026", ranges: month([["t", 30]], [], { testTenantIds: new Set(["t"]) }) },
    ]);
    expect(summary.totals).toMatchObject({ gmvTotal: 10 + 20 + 30, gmvOrganizations: 1, gmvTenants: 1 });
    expect(range(summary.ranges, "Vínculo ambíguo").gmvTenants).toBe(1);
    expect(range(summary.ranges, "Tenants de teste").gmvOrganizations).toBe(0);
  });

  it("uses a nonzero negative denominator without discarding signed shares", () => {
    const summary = summarizeHubOperationalGmvPeriod([
      { key: "01/2026", ranges: month([["negative", -1_200], ["unknown", 200]], [["negative", ["org"]]]) },
    ]);
    expect(range(summary.ranges, "Sem GMV / abaixo de 1K").gmvSharePercent).toBe((-1_200 / (-1_200 + 200)) * 100);
    expect(range(summary.ranges, "Sem vínculo com organização").gmvSharePercent).toBe((200 / (-1_200 + 200)) * 100);
    expect(summary.totals.gmvSharePercent).toBe(100);
    expect(summary.ranges.reduce((sum, item) => sum + item.gmvSharePercent, 0)).toBeCloseTo(100);
  });

  it("returns zero shares for offsetting sales while retaining amounts and counts", () => {
    const summary = summarizeHubOperationalGmvPeriod([
      { key: "01/2026", ranges: month([["negative", -200], ["unknown", 200]], [["negative", ["org"]]]) },
    ]);
    expect(summary.totals).toEqual({ gmvTotal: 0, gmvOrganizations: 1, gmvTenants: 2, gmvSharePercent: 0 });
    expect(summary.ranges.every((item) => item.gmvSharePercent === 0)).toBe(true);
    expect(range(summary.ranges, "Sem GMV / abaixo de 1K").gmvTotal).toBe(-200);
  });

  it("retains zero-sales tenants and active-zero logos across months", () => {
    const ranges = month([["t", 0]], [["t", ["org"]]], { activeOrganizationIds: new Set(["org", "active"]) });
    const summary = summarizeHubOperationalGmvPeriod([{ key: "01/2026", ranges }, { key: "02/2026", ranges }]);
    expect(summary.totals).toEqual({ gmvTotal: 0, gmvOrganizations: 2, gmvTenants: 1, gmvSharePercent: 0 });
    expect(range(summary.ranges, "Sem GMV / abaixo de 1K")).toMatchObject({ gmvOrganizations: 2, gmvTenants: 1 });
  });

  it("returns all labels and zero totals for an empty period", () => {
    const summary = summarizeHubOperationalGmvPeriod([]);
    expect(summary.ranges.map((item) => item.range)).toEqual(LABELS);
    expect(summary.totals).toEqual({ gmvTotal: 0, gmvOrganizations: 0, gmvTenants: 0, gmvSharePercent: 0 });
    expect(summary.ranges.every((item) => item.gmvSharePercent === 0 && item.gmvTotal === 0)).toBe(true);
  });
});
