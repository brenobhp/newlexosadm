import { MySqlDialect } from "drizzle-orm/mysql-core";
import type { SQL } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { competenciaBrToKey } from "../shared/competenciaPublicacao";
import type { BillingMatrixRow } from "./faturamentoMatrix";

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  getDb: vi.fn(),
  getReleasedCompetenceKeys: vi.fn(),
  getExcecoesCompetenciaSet: vi.fn(),
  getFatorLiquido: vi.fn(),
  getAnalyticsMatrices: vi.fn(),
}));

// Entire modules are replaced: neither the real connection nor matrix loaders run.
vi.mock("./db", () => ({
  getDb: mocks.getDb,
  getReleasedCompetenceKeys: mocks.getReleasedCompetenceKeys,
  getExcecoesCompetenciaSet: mocks.getExcecoesCompetenciaSet,
  getFatorLiquido: mocks.getFatorLiquido,
  buildCompetenciaEfetivaSQL: () => "tf.competencia",
  buildDuplicateExclusionSQL: () => "1 = 1",
}));
vi.mock("./analyticsActivity", () => ({ getAnalyticsMatrices: mocks.getAnalyticsMatrices }));

import { loadHubSelectedMonthGmv } from "./hubGmvSelectedMonth";
import {
  buildHubGmvRangeRevenueChurn,
  getHubGmvRangeRevenueChurn,
  isHubProjectStage,
  mergeHubGmvRangeDimensions,
  summarizeHubGmvRangePeriod,
} from "./hubPlanChurn";
import { buildHubOperationalGmvMonth, summarizeHubOperationalGmvPeriod } from "./hubGmvOperational";

const dialect = new MySqlDialect();
const db = { execute: mocks.execute };
const SEPTEMBER = { key: "09/2026", label: "SET/2026" };
const OCTOBER = { key: "10/2026", label: "OUT/2026" };
const NOVEMBER = { key: "11/2026", label: "NOV/2026" };
type Sale = { tenant_id: string; competencia: string; gmv: number; orders: number };
type Organization = { organizacao_id: string; tenant_id: string };
type FinancialSale = Omit<Sale, "tenant_id"> & { organizacao_id: string };
type Matrix = { months: Array<{ key: string; label: string }>; rows: BillingMatrixRow[] };
let sales: Sale[];
let financialSales: FinancialSale[];
let organizations: Organization[];
let testTenants: Array<{ tenant_id: string }>;
let erps: Array<{ tenant_id: string; nome: string }>;
let matrix: Matrix;

function row(id: string, values: number[], kinds: BillingMatrixRow["cells"][number]["kind"][]): BillingMatrixRow {
  return {
    id, name: id, tenantId: `tenant-${id}`, codes: [id], clientNames: [],
    contractedMonths: [], cancelledMonths: [], cancellationRequestMonths: [], billingStartedMonth: null,
    analyticsActiveMonths: [], analyticsActiveMonthsWithoutGmv: [], gmvActiveMonths: [], contractValues: values,
    cells: values.map((value, index) => ({
      kind: kinds[index], faturamento: value, receita: value, label: "", reason: "",
    })),
  };
}

function compile(query: SQL) {
  const compiled = dialect.sqlToQuery(query);
  return { ...compiled, sql: compiled.sql.replace(/\s+/g, " ").trim() };
}
function queries() {
  return mocks.execute.mock.calls.map(([query]) => compile(query as SQL));
}
function operationalQueries() {
  return queries().filter(query => query.sql.includes("FROM vendas_diarias vd") && !query.sql.includes("SUM(g.orders)"));
}
function range<T extends { range: string }>(ranges: T[], label: string): T {
  const result = ranges.find(item => item.range === label);
  expect(result, `faixa ausente: ${label}`).toBeDefined();
  return result!;
}
function loaderInput(overrides: Partial<Parameters<typeof loadHubSelectedMonthGmv>[0]> = {}) {
  return {
    months: [OCTOBER], includeUnassigned: true,
    includeOrganization: vi.fn(() => true), activeOrganizationIds: vi.fn(() => new Set(["lost"])),
    contractAgeMonths: vi.fn(() => null), isProjectStage: vi.fn(() => false),
    planAtMonth: vi.fn(() => "Plano não identificado"), ...overrides,
  };
}
function financialFields(value: ReturnType<typeof summarizeHubGmvRangePeriod>["ranges"][number]) {
  return {
    openingRevenue: value.openingRevenue, churnRevenue: value.churnRevenue,
    churnRevenuePercent: value.churnRevenuePercent, openingOrganizations: value.openingOrganizations,
    churnOrganizations: value.churnOrganizations, revenueSharePercent: value.revenueSharePercent,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  sales = [
    { tenant_id: "tenant-lost", competencia: "09/2026", gmv: 200_000, orders: 12 },
    { tenant_id: "tenant-lost", competencia: "10/2026", gmv: 5_000_000, orders: 40 },
  ];
  financialSales = [
    { organizacao_id: "lost", competencia: "08/2026", gmv: 150_000, orders: 10 },
    { organizacao_id: "lost", competencia: "09/2026", gmv: 200_000, orders: 12 },
    { organizacao_id: "lost", competencia: "10/2026", gmv: 5_000_000, orders: 40 },
  ];
  organizations = [
    { organizacao_id: "lost", tenant_id: "tenant-lost" },
    { organizacao_id: "lost", tenant_id: "tenant-lost" }, // duplicate binding must not duplicate GMV
    { organizacao_id: "new", tenant_id: "tenant-new" },
  ];
  testTenants = [];
  erps = [
    { tenant_id: "tenant-lost", nome: "Tiny" },
    { tenant_id: "tenant-lost", nome: "Tiny" }, // duplicate integrations exercise EXISTS semantics
    { tenant_id: "tenant-new", nome: "Other" },
  ];
  matrix = {
    months: [{ key: "08/2026", label: "AGO/2026" }, SEPTEMBER, OCTOBER, NOVEMBER],
    rows: [
      row("lost", [100, 100, 0, 0], ["active", "active", "churn", "before"]),
      row("new", [0, 0, 50, 50], ["before", "before", "active", "active"]),
    ],
  };
  mocks.getDb.mockResolvedValue(db);
  mocks.getReleasedCompetenceKeys.mockResolvedValue(new Set(["2026-08", "2026-09", "2026-10"]));
  mocks.getExcecoesCompetenciaSet.mockResolvedValue(new Set());
  mocks.getFatorLiquido.mockResolvedValue(0.9);
  mocks.getAnalyticsMatrices.mockImplementation(async () => ({ hub: matrix }));
  mocks.execute.mockImplementation(async (query: SQL) => {
    const { sql, params } = compile(query);
    // Reject writes and unexpected queries rather than falling back to a real DB.
    expect(sql).toMatch(/^SELECT\b/i);
    expect(sql).not.toMatch(/\b(?:INSERT|UPDATE|DELETE|REPLACE|DROP|ALTER|TRUNCATE)\b/i);
    const matchingErpTenant = (tenant: string) => !sql.includes("erp_integracoes")
      || erps.some(erp => erp.tenant_id === tenant && params.includes(erp.nome));
    if (sql.includes("FROM contratos ct") || sql.includes("FROM totvs_faturamento tf")) return [[]];
    if (sql.includes("SUM(g.orders)")) return [financialSales.filter(record => params.includes(record.competencia))];
    if (sql.includes("FROM vendas_diarias vd") && sql.includes("GROUP BY vd.tenant_id")) {
      return [sales.filter(record => params.includes(record.competencia) && matchingErpTenant(record.tenant_id))];
    }
    if (sql.startsWith("SELECT DISTINCT organizacao_id, tenant_id FROM organizacoes")) return [organizations];
    if (sql === "SELECT tenant_id FROM test_tenants") return [testTenants];
    if (sql.startsWith("SELECT DISTINCT o.organizacao_id")) {
      return [organizations.filter(record => matchingErpTenant(record.tenant_id))];
    }
    if (sql.includes("MAX(canal) AS canal")) return [[
      { organizacao_id: "lost", canal: "AR" }, { organizacao_id: "new", canal: "INBOUND" },
    ]];
    throw new Error(`SQL não previsto no banco simulado: ${sql}`);
  });
});

afterEach(async () => {
  expect(vi.isMockFunction(mocks.getDb)).toBe(true);
  for (const query of queries()) {
    expect(query.sql).toMatch(/^SELECT\b/i);
    expect(query.sql).not.toMatch(/\b(?:INSERT|UPDATE|DELETE|REPLACE|DROP|ALTER|TRUNCATE)\b/i);
  }
  for (const result of mocks.getDb.mock.results) expect(await result.value).toBe(db);
});

describe("loadHubSelectedMonthGmv — competência operacional com banco simulado", () => {
  it("usa outubro (5M), não GMV de setembro (200K) nem soma os meses de atividade", async () => {
    const result = await loadHubSelectedMonthGmv(loaderInput());
    expect(result.monthly.map(month => month.key)).toEqual(["10/2026"]);
    expect(result.summary.totals.gmvTotal).toBe(5_000_000);
    expect(range(result.summary.ranges, "5M - 10M")).toMatchObject({ gmvTotal: 5_000_000, gmvOrganizations: 1, gmvTenants: 1 });
    expect(range(result.summary.ranges, "200K - 300K").gmvTotal).toBe(0);
    expect(operationalQueries()[0].params).toEqual(["10/2026", "09/2026"]);
  });

  it("janeiro consulta dezembro do ano anterior somente quando liberado", async () => {
    sales = [
      { tenant_id: "tenant-lost", competencia: "12/2025", gmv: 200_000, orders: 4 },
      { tenant_id: "tenant-lost", competencia: "01/2026", gmv: 400, orders: 3 },
    ];
    const input = loaderInput({
      months: [{ key: "01/2026", label: "JAN/2026" }],
      contractAgeMonths: vi.fn(() => 5), isProjectStage: vi.fn(isHubProjectStage),
    });
    mocks.getReleasedCompetenceKeys.mockResolvedValue(new Set(["2025-12", "2026-01"]));
    expect(competenciaBrToKey("12/2025")).toBe("2025-12");
    const released = await loadHubSelectedMonthGmv(input);
    expect(operationalQueries()[0].params).toEqual(["01/2026", "12/2025"]);
    expect(input.isProjectStage).toHaveBeenLastCalledWith({ gmv: 400, contractAgeMonths: 5, orders: 3, previousOrders: 4 });
    expect(range(released.summary.ranges, "Sem GMV / abaixo de 1K").gmvTotal).toBe(400);

    mocks.execute.mockClear();
    mocks.getReleasedCompetenceKeys.mockResolvedValue(new Set(["2026-01"]));
    const blockedPrevious = await loadHubSelectedMonthGmv(input);
    expect(operationalQueries()[0].params).toEqual(["01/2026"]);
    expect(input.isProjectStage).toHaveBeenLastCalledWith({ gmv: 400, contractAgeMonths: 5, orders: 3, previousOrders: 0 });
    expect(range(blockedPrevious.summary.ranges, "Em projeto").gmvTotal).toBe(400);
  });

  it("novembro bloqueado retorna vazio sem qualquer consulta de vendas", async () => {
    const result = await loadHubSelectedMonthGmv(loaderInput({ months: [NOVEMBER] }));
    expect(result.monthly).toEqual([]);
    expect(result.plans).toEqual([]);
    expect(result.summary.totals).toMatchObject({ gmvTotal: 0, gmvOrganizations: 0, gmvTenants: 0, gmvSharePercent: 0 });
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("seleção mista ignora novembro bloqueado também nos parâmetros SQL", async () => {
    const result = await loadHubSelectedMonthGmv(loaderInput({ months: [OCTOBER, NOVEMBER] }));
    expect(result.monthly.map(month => month.key)).toEqual([OCTOBER.key]);
    expect(operationalQueries()[0].params).not.toContain("11/2026");
    expect(result.summary.totals.gmvTotal).toBe(5_000_000);
  });

  it("ERP usa EXISTS correlacionado e parâmetros, sem JOIN multiplicador", async () => {
    sales.push({ tenant_id: "tenant-new", competencia: "10/2026", gmv: 600_000, orders: 20 });
    const result = await loadHubSelectedMonthGmv(loaderInput({ erpFilter: ["Tiny", "Bling"] }));
    const query = operationalQueries()[0];
    expect(query.sql).toContain("EXISTS (SELECT 1 FROM erp_integracoes e WHERE e.tenant_id = vd.tenant_id");
    expect(query.sql).toContain("e.nome IN (?, ?)");
    expect(query.sql).not.toMatch(/\bJOIN\b/i);
    expect(query.sql).not.toContain("Tiny");
    expect(query.sql).not.toContain("Bling");
    expect(query.params).toEqual(["10/2026", "09/2026", "Tiny", "Bling"]);
    expect(result.summary.totals.gmvTotal).toBe(5_000_000);
  });

  it("callback recebe idade/GMV/pedidos correntes e pedidos do mês anterior", async () => {
    sales[0] = { ...sales[0], gmv: 900, orders: 8 };
    sales[1] = { ...sales[1], gmv: 400, orders: 3 };
    const input = loaderInput({
      contractAgeMonths: vi.fn((_id: string, month: string) => month === "10/2026" ? 4 : 3),
      isProjectStage: vi.fn(isHubProjectStage),
    });
    const result = await loadHubSelectedMonthGmv(input);
    expect(input.contractAgeMonths).toHaveBeenCalledTimes(1);
    expect(input.contractAgeMonths).toHaveBeenCalledWith("lost", "10/2026");
    expect(input.isProjectStage).toHaveBeenCalledTimes(1);
    expect(input.isProjectStage).toHaveBeenCalledWith({ gmv: 400, contractAgeMonths: 4, orders: 3, previousOrders: 8 });
    expect(input.planAtMonth).toHaveBeenCalledWith("lost", "10/2026");
    expect(input.includeOrganization).toHaveBeenCalledWith("lost", "10/2026");
    expect(range(result.summary.ranges, "Em projeto").gmvTotal).toBe(400);
  });

  it("usa registros simulados de tenants de teste sem atribuí-los à faixa normal", async () => {
    testTenants = [{ tenant_id: "tenant-lost" }];
    const result = await loadHubSelectedMonthGmv(loaderInput());
    expect(range(result.summary.ranges, "Tenants de teste")).toMatchObject({ gmvTotal: 5_000_000, gmvOrganizations: 0, gmvTenants: 1 });
    expect(range(result.summary.ranges, "5M - 10M").gmvTotal).toBe(0);
    expect(result.summary.totals.gmvTotal).toBe(5_000_000);
  });

  it.each(["00123", " 00123 "])("normaliza tenant de teste %j para o mesmo ID numérico das vendas", async (testId) => {
    sales = [{ tenant_id: "123", competencia: "10/2026", gmv: 500, orders: 10 }];
    organizations = [{ organizacao_id: "lost", tenant_id: "000123" }];
    testTenants = [{ tenant_id: testId }];
    const result = await loadHubSelectedMonthGmv(loaderInput());
    expect(range(result.summary.ranges, "Tenants de teste")).toMatchObject({
      gmvTotal: 500, gmvOrganizations: 0, gmvTenants: 1,
    });
    expect(result.summary.totals).toMatchObject({ gmvTotal: 500, gmvOrganizations: 0, gmvTenants: 1 });
    expect(result.monthly[0].ranges.find(item => item.range === "Tenants de teste")?.tenantIds).toEqual(["123"]);
  });
});

describe("getHubGmvRangeRevenueChurn — dimensões corrente e abertura independentes", () => {
  it("outubro mostra 5M em 5M–10M e preserva abertura/churn na faixa 200K–300K de setembro", async () => {
    const result = await getHubGmvRangeRevenueChurn({ startMonth: "10/2026", endMonth: "10/2026" });
    expect(result).toMatchObject({ churnMonth: "10/2026", gmvMonth: "10/2026", baseMonth: "09/2026", baseStartMonth: "09/2026" });
    expect(range(result.ranges, "200K - 300K")).toMatchObject({
      openingRevenue: 100, churnRevenue: 100, churnRevenuePercent: 100,
      openingOrganizations: 1, churnOrganizations: 1, gmvTotal: 0,
    });
    expect(range(result.ranges, "5M - 10M")).toMatchObject({ openingRevenue: 0, churnRevenue: 0, gmvTotal: 5_000_000, gmvSharePercent: 100 });
    expect(result.totals).toMatchObject({ openingRevenue: 100, churnRevenue: 100, churnRevenuePercent: 100, gmvTotal: 5_000_000 });
    const oldSnapshot = summarizeHubGmvRangePeriod([{
      ...OCTOBER, ranges: buildHubGmvRangeRevenueChurn(matrix, 2, new Map([["lost", 200_000]])),
    }]);
    for (const oldRange of oldSnapshot.ranges) {
      expect(range(result.ranges, oldRange.range)).toMatchObject(financialFields(oldRange));
    }
    const openingQuery = queries().find(query => query.sql.includes("SUM(g.orders)"))!;
    expect(openingQuery.params).toEqual(["09/2026", "08/2026"]);
    expect(operationalQueries()[0].params).toEqual(["10/2026", "09/2026"]);
    expect(result.monthly[0]).toMatchObject({ key: "10/2026", baseMonth: "09/2026" });
    expect(result.monthly[0].ranges).toEqual(result.ranges);
  });

  it("bruto/líquido altera somente receita, não GMV, contagens nem faixas", async () => {
    const gross = await getHubGmvRangeRevenueChurn({ startMonth: "10/2026", endMonth: "10/2026", tipoFaturamento: "bruto" });
    const net = await getHubGmvRangeRevenueChurn({ startMonth: "10/2026", endMonth: "10/2026", tipoFaturamento: "liquido" });
    expect(mocks.getFatorLiquido).toHaveBeenCalledTimes(1);
    for (const grossRange of gross.ranges) {
      const netRange = range(net.ranges, grossRange.range);
      expect(netRange.openingRevenue).toBeCloseTo(grossRange.openingRevenue * 0.9);
      expect(netRange.churnRevenue).toBeCloseTo(grossRange.churnRevenue * 0.9);
      for (const field of ["gmvTotal", "gmvSharePercent", "gmvOrganizations", "gmvTenants", "openingOrganizations", "churnOrganizations", "churnRevenuePercent", "revenueSharePercent"] as const) {
        expect(netRange[field]).toBe(grossRange[field]);
      }
    }
    expect(net.totals).toMatchObject({ openingRevenue: 90, churnRevenue: 90, gmvTotal: 5_000_000 });
    expect(net.monthly[0].ranges).toEqual(net.ranges);
  });

  it("campos mensais coincidem com seleção simples; período soma GMV/receita e normaliza seleção invertida", async () => {
    const september = await getHubGmvRangeRevenueChurn({ startMonth: "09/2026", endMonth: "09/2026" });
    const october = await getHubGmvRangeRevenueChurn({ startMonth: "10/2026", endMonth: "10/2026" });
    const period = await getHubGmvRangeRevenueChurn({ startMonth: "09/2026", endMonth: "10/2026" });
    const reversed = await getHubGmvRangeRevenueChurn({ startMonth: "10/2026", endMonth: "09/2026" });
    expect(reversed).toEqual(period);
    expect(period).toMatchObject({ startMonth: "09/2026", endMonth: "10/2026", baseStartMonth: "08/2026", baseMonth: "09/2026", gmvMonth: "10/2026" });
    expect(period.monthly.map(month => [month.key, month.baseMonth])).toEqual([["09/2026", "08/2026"], ["10/2026", "09/2026"]]);
    expect(period.monthly[0].ranges).toEqual(september.ranges);
    expect(period.monthly[1].ranges).toEqual(october.ranges);
    expect(period.totals).toMatchObject({ openingRevenue: 200, churnRevenue: 100, churnRevenuePercent: 50, openingOrganizations: 1, churnOrganizations: 1, gmvTotal: 5_200_000 });
    for (const item of period.ranges) {
      const first = range(september.ranges, item.range);
      const second = range(october.ranges, item.range);
      expect(item.months).toBe(2);
      expect(item.gmvTotal).toBe(first.gmvTotal + second.gmvTotal);
      expect(item.openingRevenue).toBe(first.openingRevenue + second.openingRevenue);
      expect(item.churnRevenue).toBe(first.churnRevenue + second.churnRevenue);
      expect(item.gmvSharePercent).toBeCloseTo(item.gmvTotal / 5_200_000 * 100);
    }
  });

  it("cliente novo sem MRR de abertura contribui 600K de GMV com denominador financeiro zero", async () => {
    matrix.rows = [matrix.rows[1]];
    organizations = [{ organizacao_id: "new", tenant_id: "tenant-new" }];
    financialSales = [];
    sales = [{ tenant_id: "tenant-new", competencia: "10/2026", gmv: 600_000, orders: 20 }];
    const result = await getHubGmvRangeRevenueChurn({ startMonth: "10/2026", endMonth: "10/2026" });
    expect(range(result.ranges, "500K - 700K")).toMatchObject({
      gmvTotal: 600_000, gmvOrganizations: 1, gmvTenants: 1, openingRevenue: 0,
      churnRevenue: 0, churnRevenuePercent: 0, openingOrganizations: 0, churnOrganizations: 0,
    });
    expect(result.totals).toMatchObject({ gmvTotal: 600_000, openingRevenue: 0, churnRevenue: 0, churnRevenuePercent: 0 });
  });

  it("filtros ERP/canal preservam população financeira e filtram GMV corrente", async () => {
    sales.push({ tenant_id: "tenant-new", competencia: "10/2026", gmv: 600_000, orders: 20 });
    const result = await getHubGmvRangeRevenueChurn({
      startMonth: "10/2026", endMonth: "10/2026", erpFilter: ["Tiny"], channel: "AR", plans: ["Plano não identificado"],
    });
    expect(result.totals).toMatchObject({ openingRevenue: 100, churnRevenue: 100, gmvTotal: 5_000_000 });
    expect(range(result.ranges, "500K - 700K").gmvTotal).toBe(0);
    expect(queries().some(query => query.sql.startsWith("SELECT DISTINCT o.organizacao_id"))).toBe(true);
    expect(queries().some(query => query.sql.includes("MAX(canal) AS canal"))).toBe(true);
    expect(operationalQueries()[0].params).toContain("Tiny");
  });

  it("merge puro preserva snapshot financeiro e não modifica matrizes, vendas ou mapas de entrada", async () => {
    const financial = summarizeHubGmvRangePeriod([{
      ...OCTOBER, ranges: buildHubGmvRangeRevenueChurn(matrix, 2, new Map([["lost", 200_000]])),
    }]);
    const gmvByTenant = new Map([["tenant-lost", 600_000]]);
    const bindings = new Map([["tenant-lost", ["lost"]]]);
    const operational = summarizeHubOperationalGmvPeriod([{
      ...OCTOBER, ranges: buildHubOperationalGmvMonth({ gmvByTenant, organizationsByTenant: bindings, testTenantIds: new Set() }),
    }]);
    const snapshot = structuredClone({ financial, operational, matrix, sales, organizations, gmvByTenant, bindings });
    const merged = mergeHubGmvRangeDimensions(financial, operational);
    await getHubGmvRangeRevenueChurn({ startMonth: "10/2026", endMonth: "10/2026" });
    expect({ financial, operational, matrix, sales, organizations, gmvByTenant, bindings }).toEqual(snapshot);
    expect(range(merged.ranges, "200K - 300K")).toMatchObject({ openingRevenue: 100, churnRevenue: 100, gmvTotal: 0 });
    expect(range(merged.ranges, "500K - 700K")).toMatchObject({ openingRevenue: 0, churnRevenue: 0, gmvTotal: 600_000 });
    expect(merged.totals).toMatchObject({ openingRevenue: 100, churnRevenue: 100, gmvTotal: 600_000 });
    expect(mocks.getAnalyticsMatrices).toHaveBeenCalledTimes(1);
    expect(mocks.getDb).toHaveBeenCalled();
  });
});
