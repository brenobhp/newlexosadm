import { sql } from "drizzle-orm";
import { effectiveMrrAtMonth } from "../shared/analyticsActivity";
import { annotateContractContinuity } from "../shared/contractContinuity";
import { getAnalyticsMatrices } from "./analyticsActivity";
import { loadHubSelectedMonthGmv } from "./hubGmvSelectedMonth";
import { summarizeHubOperationalGmvPeriod } from "./hubGmvOperational";
import type { AnalyticsChannel } from "./analyticsActivity";
import {
  contractHasCancellation,
  contractNoticeRange,
  monthKeyToIndex,
  type BillingMatrixRow,
  type ParentContractPeriod,
} from "./faturamentoMatrix";
import {
  buildCompetenciaEfetivaSQL,
  buildDuplicateExclusionSQL,
  getDb,
  getExcecoesCompetenciaSet,
  getFatorLiquido,
} from "./db";

type MatrixLike = {
  months: Array<{ key: string; label: string }>;
  rows: BillingMatrixRow[];
};

export type HubPlanContract = ParentContractPeriod & {
  code: string;
  plan: string;
};

export type HubPlanChurnPoint = {
  key: string;
  label: string;
  plan: string;
  openingRevenue: number;
  churnRevenue: number;
  revenuePercent: number;
  openingLogos: number;
  churnLogos: number;
  logoPercent: number;
};

type BillingPlan = { plan: string; value: number };

export type HubGmvRangeMonthlyResult = {
  key: string;
  label: string;
  ranges: ReturnType<typeof buildHubGmvRangeRevenueChurn>;
};

const GMV_RANGES = [
  { range: "Em projeto", min: Number.NEGATIVE_INFINITY, max: Number.NEGATIVE_INFINITY },
  { range: "Sem GMV / abaixo de 1K", min: 0, max: 1_000 },
  { range: "1K - 100K", min: 1_000, max: 100_000 },
  { range: "100K - 200K", min: 100_000, max: 200_000 },
  { range: "200K - 300K", min: 200_000, max: 300_000 },
  { range: "300K - 500K", min: 300_000, max: 500_000 },
  { range: "500K - 700K", min: 500_000, max: 700_000 },
  { range: "700K - 1M", min: 700_000, max: 1_000_000 },
  { range: "1M - 3M", min: 1_000_000, max: 3_000_000 },
  { range: "3M - 5M", min: 3_000_000, max: 5_000_000 },
  { range: "5M - 10M", min: 5_000_000, max: 10_000_000 },
  { range: "10M+", min: 10_000_000, max: Number.POSITIVE_INFINITY },
];

function numberValue(value: unknown) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export type HubProjectStageInput = {
  gmv: number;
  contractAgeMonths: number | null;
  orders: number;
  previousOrders: number;
};

export function isHubProjectStage({
  gmv,
  contractAgeMonths,
  orders,
  previousOrders,
}: HubProjectStageInput) {
  if (gmv >= 1_000 || contractAgeMonths === null || contractAgeMonths < 1 || contractAgeMonths > 6) return false;
  if (contractAgeMonths <= 3) return true;
  if (orders <= 0) return true;
  if (orders > 10) return false;
  const stableLowVolume = previousOrders > 0
    && previousOrders <= 10
    && Math.min(orders, previousOrders) / Math.max(orders, previousOrders) >= 0.5;
  return !stableLowVolume;
}

function effectiveStart(contract: HubPlanContract) {
  const signed = monthKeyToIndex(contract.signedAt);
  const bonus = monthKeyToIndex(contract.bonusStart);
  if (signed === null) return bonus;
  if (bonus === null) return signed;
  return Math.min(signed, bonus);
}

function contractSupportsMonth(contract: HubPlanContract, monthIndex: number) {
  const status = String(contract.status || "").toUpperCase();
  if (status.includes("TROC") || status.includes("SUBSTIT")) return false;
  const start = effectiveStart(contract);
  if (start !== null && start > monthIndex) return false;
  if (contract.replacementStart !== null && contract.replacementStart !== undefined && monthIndex >= contract.replacementStart) return false;
  if (contractHasCancellation(contract)) {
    const end = contractNoticeRange(contract).end;
    if (end !== null && monthIndex > end) return false;
  }
  return true;
}

export function selectHubPlanAtMonth(
  codes: string[],
  contractsByCode: Map<string, HubPlanContract[]>,
  monthIndex: number,
) {
  const candidates = codes.flatMap((code) => contractsByCode.get(code) || [])
    .filter((contract) => contractSupportsMonth(contract, monthIndex))
    .sort((left, right) => {
      const valueDifference = numberValue(right.contractValue) - numberValue(left.contractValue);
      if (Math.abs(valueDifference) > 0.01) return valueDifference;
      return (effectiveStart(right) || 0) - (effectiveStart(left) || 0);
    });
  return candidates[0]?.plan || "Plano não identificado";
}

function selectHubPlanWithBillingFallback(
  row: BillingMatrixRow,
  monthKey: string,
  contractsByCode: Map<string, HubPlanContract[]>,
  billingPlansByCodeMonth: Map<string, BillingPlan[]>,
) {
  const monthIndex = monthKeyToIndex(monthKey);
  let plan = monthIndex === null ? "Plano não identificado" : selectHubPlanAtMonth(row.codes, contractsByCode, monthIndex);
  if (plan === "Plano não identificado") {
    const billingPlan = row.codes
      .flatMap((code) => billingPlansByCodeMonth.get(`${code}|${monthKey}`) || [])
      .sort((left, right) => right.value - left.value)[0];
    if (billingPlan) plan = billingPlan.plan;
  }
  return plan;
}

export function buildHubPlanChurnSeries(
  matrix: MatrixLike,
  contractsByCode: Map<string, HubPlanContract[]>,
  factor = 1,
  billingPlansByCodeMonth = new Map<string, BillingPlan[]>(),
  includeRow: (row: BillingMatrixRow) => boolean = () => true,
) {
  const values = new Map<string, HubPlanChurnPoint>();
  for (let position = 1; position < matrix.months.length; position += 1) {
    const month = matrix.months[position];
    const previousMonthIndex = monthKeyToIndex(matrix.months[position - 1]?.key);
    if (previousMonthIndex === null) continue;
    for (const row of matrix.rows) {
      if (!includeRow(row)) continue;
      const openingRevenue = effectiveMrrAtMonth(row.cells, row.contractValues, position - 1, factor);
      if (openingRevenue <= 0) continue;
      const plan = selectHubPlanWithBillingFallback(
        row,
        matrix.months[position - 1]?.key,
        contractsByCode,
        billingPlansByCodeMonth,
      );
      const key = `${month.key}|${plan}`;
      const point = values.get(key) || {
        key: month.key,
        label: month.label,
        plan,
        openingRevenue: 0,
        churnRevenue: 0,
        revenuePercent: 0,
        openingLogos: 0,
        churnLogos: 0,
        logoPercent: 0,
      };
      point.openingRevenue += openingRevenue;
      point.openingLogos += 1;
      const currentRevenue = effectiveMrrAtMonth(row.cells, row.contractValues, position, factor);
      if (currentRevenue <= 0 && row.cells[position]?.kind === "churn") {
        point.churnRevenue += openingRevenue;
        point.churnLogos += 1;
      }
      values.set(key, point);
    }
  }
  return Array.from(values.values()).map((point) => ({
    ...point,
    revenuePercent: point.openingRevenue > 0 ? (point.churnRevenue / point.openingRevenue) * 100 : 0,
    logoPercent: point.openingLogos > 0 ? (point.churnLogos / point.openingLogos) * 100 : 0,
  }));
}

async function loadHubPlanContracts(): Promise<Map<string, HubPlanContract[]>> {
  const db = await getDb();
  const result = new Map<string, HubPlanContract[]>();
  if (!db) return result;
  const query = await db.execute(sql`
    SELECT
      ct.codigo_t AS code,
      ct.numero_contrato AS contractNumber,
      COALESCE(NULLIF(TRIM(p.plano), ''), 'Plano não identificado') AS plan,
      ct.status_contrato AS status,
      ct.status_cancelamento AS cancellationStatus,
      ct.valor_total_contrato AS contractValue,
      ct.data_assinatura_item AS signedAt,
      ct.data_cancelamento AS cancelledAt,
      ct.data_situacao AS situationAt,
      ct.periodo_aviso_previo AS noticeMonths,
      ct.inicio_aviso_previo AS noticeStart,
      ct.fim_aviso_previo AS noticeEnd,
      ct.inicio_bonificacao AS bonusStart,
      ct.fim_bonificacao AS bonusEnd,
      ct.data_vencimento_item AS billingDueAt
    FROM contratos ct
    INNER JOIN planos p ON p.codigo_produto = ct.codigo_produto
    WHERE UPPER(COALESCE(p.produto, '')) = 'HUB'
      AND p.contrato_pai = 1
      AND UPPER(COALESCE(ct.status_contrato, '')) <> 'TROCADO'
  `);
  const records = ((query as any)[0] || []).map((record: any) => ({ ...record, isParent: true }));
  for (const annotated of annotateContractContinuity(records)) {
    const contract: HubPlanContract = {
      ...(annotated.record as HubPlanContract),
      replacementStart: annotated.replacementStart,
    };
    if (!result.has(contract.code)) result.set(contract.code, []);
    result.get(contract.code)!.push(contract);
  }
  return result;
}

async function loadHubBillingPlans(): Promise<Map<string, BillingPlan[]>> {
  const db = await getDb();
  const result = new Map<string, BillingPlan[]>();
  if (!db) return result;
  const exceptions = await getExcecoesCompetenciaSet();
  const effectiveCompetence = buildCompetenciaEfetivaSQL(exceptions);
  const query = await db.execute(sql.raw(`
    SELECT
      tf.cliente_fatu AS code,
      (${effectiveCompetence}) AS competencia,
      COALESCE(NULLIF(TRIM(p.plano), ''), 'Plano não identificado') AS plan,
      SUM(CAST(tf.val_total AS DECIMAL(14,2))) AS value
    FROM totvs_faturamento tf
    INNER JOIN planos p ON p.codigo_produto = tf.produto
    WHERE UPPER(COALESCE(p.produto, '')) = 'HUB'
      AND (${effectiveCompetence}) IS NOT NULL
      AND (${effectiveCompetence}) <> ''
      AND ${buildDuplicateExclusionSQL("tf")}
    GROUP BY tf.cliente_fatu, (${effectiveCompetence}), COALESCE(NULLIF(TRIM(p.plano), ''), 'Plano não identificado')
  `));
  for (const record of ((query as any)[0] || [])) {
    const key = `${String(record.code || "").trim()}|${String(record.competencia || "").trim()}`;
    if (!result.has(key)) result.set(key, []);
    result.get(key)!.push({ plan: String(record.plan || "Plano não identificado"), value: numberValue(record.value) });
  }
  return result;
}

export async function getHubPlanChurn(
  tipoFaturamento: "liquido" | "bruto" = "bruto",
  channel: AnalyticsChannel = "ALL",
) {
  const [{ hub }, contractsByCode, billingPlansByCodeMonth] = await Promise.all([
    getAnalyticsMatrices(),
    loadHubPlanContracts(),
    loadHubBillingPlans(),
  ]);
  const factor = tipoFaturamento === "liquido" ? await getFatorLiquido() : 1;
  const channelByOrganization = new Map<string, "INBOUND" | "AR">();
  if (channel !== "ALL") {
    const db = await getDb();
    if (db) {
      const result = await db.execute(sql`
        SELECT organizacao_id, MAX(canal) AS canal
        FROM organizacoes
        GROUP BY organizacao_id
      `);
      for (const record of ((result as any)[0] || [])) {
        channelByOrganization.set(String(record.organizacao_id), record.canal === "AR" ? "AR" : "INBOUND");
      }
    }
  }
  const points = buildHubPlanChurnSeries(
    hub,
    contractsByCode,
    factor,
    billingPlansByCodeMonth,
    (row) => channel === "ALL" || (channelByOrganization.get(row.id) || "INBOUND") === channel,
  );
  const plans = Array.from(new Set(points.map((point) => point.plan))).sort((a, b) => a.localeCompare(b, "pt-BR"));
  return { plans, months: hub.months, points };
}

function previousMonthKey(key: string) {
  const index = monthKeyToIndex(key);
  if (index === null) return null;
  const year = Math.floor((index - 1) / 12);
  const month = ((index - 1) % 12) + 1;
  return `${String(month).padStart(2, "0")}/${year}`;
}

function rangeForGmv(value: number) {
  return GMV_RANGES.find((range) => range.range !== "Em projeto" && value >= range.min && value < range.max)?.range || null;
}

export function buildHubGmvRangeRevenueChurn(
  matrix: MatrixLike,
  position: number,
  gmvOrRangeByOrganization: Map<string, number | string>,
  factor = 1,
  includeRow: (row: BillingMatrixRow) => boolean = () => true,
  projectOrganizationIds = new Set<string>(),
) {
  const ranges = new Map(GMV_RANGES.map((range) => [range.range, {
    range: range.range,
    openingRevenue: 0,
    churnRevenue: 0,
    churnRevenuePercent: 0,
    openingOrganizations: 0,
    churnOrganizations: 0,
    gmvTotal: 0,
    organizationIds: [] as string[],
    churnOrganizationIds: [] as string[],
  }]));
  for (const row of matrix.rows) {
    if (!includeRow(row)) continue;
    const rawGmvOrRange = gmvOrRangeByOrganization.get(row.id);
    const gmv = typeof rawGmvOrRange === "number" ? rawGmvOrRange : 0;
    const defaultRange = typeof rawGmvOrRange === "string"
      ? rawGmvOrRange
      : rangeForGmv(gmv) || "Sem GMV / abaixo de 1K";
    const range = projectOrganizationIds.has(row.id) && defaultRange === "Sem GMV / abaixo de 1K"
      ? "Em projeto"
      : defaultRange;
    if (!ranges.has(range)) continue;
    const openingRevenue = effectiveMrrAtMonth(row.cells, row.contractValues, position - 1, factor);
    if (openingRevenue <= 0) continue;
    const summary = ranges.get(range)!;
    summary.openingRevenue += openingRevenue;
    summary.openingOrganizations += 1;
    summary.organizationIds.push(row.id);
    summary.gmvTotal += gmv;
    const currentRevenue = effectiveMrrAtMonth(row.cells, row.contractValues, position, factor);
    if (currentRevenue <= 0 && row.cells[position]?.kind === "churn") {
      summary.churnRevenue += openingRevenue;
      summary.churnOrganizations += 1;
      summary.churnOrganizationIds.push(row.id);
    }
  }
  return Array.from(ranges.values()).map((range) => ({
    ...range,
    churnRevenuePercent: range.openingRevenue > 0 ? (range.churnRevenue / range.openingRevenue) * 100 : 0,
  }));
}

export function summarizeHubGmvRangePeriod(monthly: HubGmvRangeMonthlyResult[]) {
  const monthCount = monthly.length;
  const summaries = new Map(GMV_RANGES.map((range) => [range.range, {
    range: range.range,
    months: monthCount,
    openingRevenue: 0,
    churnRevenue: 0,
    gmvTotal: 0,
    organizationIds: new Set<string>(),
    churnOrganizationIds: new Set<string>(),
  }]));
  let totalGmv = 0;
  let totalRevenue = 0;
  let totalChurn = 0;
  const totalOrganizationIds = new Set<string>();
  const totalChurnOrganizationIds = new Set<string>();
  for (const month of monthly) {
    const monthGmv = month.ranges.reduce((sum, range) => sum + range.gmvTotal, 0);
    const monthRevenue = month.ranges.reduce((sum, range) => sum + range.openingRevenue, 0);
    const monthChurn = month.ranges.reduce((sum, range) => sum + range.churnRevenue, 0);
    totalGmv += monthGmv;
    totalRevenue += monthRevenue;
    totalChurn += monthChurn;
    for (const range of month.ranges) {
      const summary = summaries.get(range.range)!;
      summary.openingRevenue += range.openingRevenue;
      summary.churnRevenue += range.churnRevenue;
      summary.gmvTotal += range.gmvTotal;
      for (const id of range.organizationIds) {
        summary.organizationIds.add(id);
        totalOrganizationIds.add(id);
      }
      for (const id of range.churnOrganizationIds) {
        summary.churnOrganizationIds.add(id);
        totalChurnOrganizationIds.add(id);
      }
    }
  }
  return {
    months: monthCount,
    ranges: Array.from(summaries.values()).map((summary) => {
      const { organizationIds, churnOrganizationIds, ...values } = summary;
      return {
        ...values,
        openingOrganizations: organizationIds.size,
        churnOrganizations: churnOrganizationIds.size,
        churnRevenuePercent: summary.openingRevenue > 0 ? (summary.churnRevenue / summary.openingRevenue) * 100 : 0,
        gmvSharePercent: totalGmv > 0 ? (summary.gmvTotal / totalGmv) * 100 : 0,
        revenueSharePercent: totalRevenue > 0 ? (summary.openingRevenue / totalRevenue) * 100 : 0,
      };
    }),
    totals: {
      openingRevenue: totalRevenue,
      churnRevenue: totalChurn,
      churnRevenuePercent: totalRevenue > 0 ? (totalChurn / totalRevenue) * 100 : 0,
      openingOrganizations: totalOrganizationIds.size,
      churnOrganizations: totalChurnOrganizationIds.size,
      gmvTotal: totalGmv,
      gmvSharePercent: monthCount > 0 ? 100 : 0,
      revenueSharePercent: monthCount > 0 ? 100 : 0,
    },
  };
}

/** Same band labels, but GMV is classified in the selected month and churn in opening. */
export function mergeHubGmvRangeDimensions(
  financial: ReturnType<typeof summarizeHubGmvRangePeriod>,
  operational: ReturnType<typeof summarizeHubOperationalGmvPeriod>,
) {
  const financialByRange = new Map(financial.ranges.map(range => [range.range, range]));
  const operationalByRange = new Map(operational.ranges.map(range => [range.range, range]));
  const rangeNames = [...new Set([...financialByRange.keys(), ...operationalByRange.keys()])];
  return {
    ranges: rangeNames.map(range => {
      const opening = financialByRange.get(range);
      const current = operationalByRange.get(range);
      return {
        range,
        months: financial.months,
        openingRevenue: opening?.openingRevenue || 0,
        churnRevenue: opening?.churnRevenue || 0,
        churnRevenuePercent: opening?.churnRevenuePercent || 0,
        openingOrganizations: opening?.openingOrganizations || 0,
        churnOrganizations: opening?.churnOrganizations || 0,
        revenueSharePercent: opening?.revenueSharePercent || 0,
        gmvTotal: current?.gmvTotal || 0,
        gmvSharePercent: current?.gmvSharePercent || 0,
        gmvOrganizations: current?.gmvOrganizations || 0,
        gmvTenants: current?.gmvTenants || 0,
      };
    }),
    totals: { ...financial.totals, ...operational.totals },
  };
}

export async function getHubGmvRangeRevenueChurn(input: {
  erpFilter?: string[];
  plans?: string[];
  channel?: AnalyticsChannel;
  startMonth?: string;
  endMonth?: string;
  tipoFaturamento?: "liquido" | "bruto";
} = {}) {
  const db = await getDb();
  if (!db) return { churnMonth: null, baseMonth: null, months: [], monthly: [], ranges: [] as any[], totals: null };
  const [{ hub }, contractsByCode, billingPlansByCodeMonth] = await Promise.all([
    getAnalyticsMatrices(),
    loadHubPlanContracts(),
    loadHubBillingPlans(),
  ]);
  const months = hub.months.slice(1);
  if (months.length === 0) return { churnMonth: null, baseMonth: null, months: [], monthly: [], ranges: [] as any[], totals: null };
  const requestedStart = input.startMonth || months.at(-1)!.key;
  const requestedEnd = input.endMonth || months.at(-1)!.key;
  const requestedStartIndex = hub.months.findIndex((month) => month.key === requestedStart);
  const requestedEndIndex = hub.months.findIndex((month) => month.key === requestedEnd);
  const startIndex = Math.max(1, Math.min(
    requestedStartIndex >= 1 ? requestedStartIndex : hub.months.length - 1,
    requestedEndIndex >= 1 ? requestedEndIndex : hub.months.length - 1,
  ));
  const endIndex = Math.max(startIndex, Math.max(
    requestedStartIndex >= 1 ? requestedStartIndex : hub.months.length - 1,
    requestedEndIndex >= 1 ? requestedEndIndex : hub.months.length - 1,
  ));
  const positions = Array.from({ length: endIndex - startIndex + 1 }, (_, offset) => startIndex + offset);
  const baseMonths = Array.from(new Set(positions.map((position) => hub.months[position - 1].key)));
  const activityMonths = Array.from(new Set([
    ...baseMonths,
    ...baseMonths.map(previousMonthKey).filter((month): month is string => Boolean(month)),
  ]));

  const erpFilter = input.erpFilter;
  const hasErpFilter = Boolean(erpFilter && erpFilter.length > 0);
  const selectedPlans = new Set(input.plans || []);
  const channel = input.channel || "ALL";
  const erpCondition = hasErpFilter
    ? sql`AND EXISTS (SELECT 1 FROM erp_integracoes e WHERE e.tenant_id = g.tenant_id AND e.nome IN (${sql.join(erpFilter!.map((erp) => sql`${erp}`), sql`, `)}))`
    : sql``;
  const gmvResult = await db.execute(sql`
    SELECT o.organizacao_id, g.competencia, SUM(g.gmv) AS gmv, SUM(g.orders) AS orders
    FROM (
      SELECT
        vd.tenant_id,
        DATE_FORMAT(vd.dia, '%m/%Y') AS competencia,
        SUM(vd.gmv_total_rateado) AS gmv,
        SUM(vd.pedidos) AS orders
      FROM vendas_diarias vd
      WHERE DATE_FORMAT(vd.dia, '%m/%Y') IN (${sql.join(activityMonths.map((month) => sql`${month}`), sql`, `)})
        AND vd.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
      GROUP BY vd.tenant_id, DATE_FORMAT(vd.dia, '%m/%Y')
    ) g
    INNER JOIN (
      SELECT DISTINCT organizacao_id, tenant_id
      FROM organizacoes
      WHERE tenant_id IS NOT NULL
    ) o ON o.tenant_id = g.tenant_id
    WHERE 1 = 1
      ${erpCondition}
    GROUP BY o.organizacao_id, g.competencia
  `);
  const gmvByMonthOrganization = new Map<string, Map<string, number>>();
  const ordersByMonthOrganization = new Map<string, Map<string, number>>();
  for (const record of ((gmvResult as any)[0] || [])) {
    const month = String(record.competencia || "");
    if (!gmvByMonthOrganization.has(month)) gmvByMonthOrganization.set(month, new Map());
    if (!ordersByMonthOrganization.has(month)) ordersByMonthOrganization.set(month, new Map());
    gmvByMonthOrganization.get(month)!.set(String(record.organizacao_id), numberValue(record.gmv));
    ordersByMonthOrganization.get(month)!.set(String(record.organizacao_id), numberValue(record.orders));
  }
  const eligibleOrganizations = new Set<string>();
  if (hasErpFilter) {
    const eligibleResult = await db.execute(sql`
      SELECT DISTINCT o.organizacao_id
      FROM organizacoes o
      WHERE o.tenant_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM erp_integracoes e
          WHERE e.tenant_id = o.tenant_id
            AND e.nome IN (${sql.join(erpFilter!.map((erp) => sql`${erp}`), sql`, `)})
        )
    `);
    for (const record of ((eligibleResult as any)[0] || [])) eligibleOrganizations.add(String(record.organizacao_id));
  }
  const channelByOrganization = new Map<string, "INBOUND" | "AR">();
  if (channel !== "ALL") {
    const channelResult = await db.execute(sql`
      SELECT organizacao_id, MAX(canal) AS canal
      FROM organizacoes
      GROUP BY organizacao_id
    `);
    for (const record of ((channelResult as any)[0] || [])) {
      channelByOrganization.set(String(record.organizacao_id), record.canal === "AR" ? "AR" : "INBOUND");
    }
  }
  const allPlans = Array.from(new Set(
    positions.flatMap((position) => hub.rows
      .filter((row) => effectiveMrrAtMonth(row.cells, row.contractValues, position - 1, 1) > 0)
      .map((row) => selectHubPlanWithBillingFallback(
        row,
        hub.months[position - 1].key,
        contractsByCode,
        billingPlansByCodeMonth,
      )))
  )).sort((left, right) => left.localeCompare(right, "pt-BR"));
  const factor = input.tipoFaturamento === "liquido" ? await getFatorLiquido() : 1;
  const monthly: HubGmvRangeMonthlyResult[] = positions.map((position) => {
    const baseMonth = hub.months[position - 1].key;
    const previousMonth = previousMonthKey(baseMonth);
    const baseIndex = monthKeyToIndex(baseMonth);
    const projectOrganizationIds = new Set(hub.rows.filter((row) => {
      const firstContractIndex = row.codes
        .flatMap((code) => contractsByCode.get(code) || [])
        .map(effectiveStart)
        .filter((value): value is number => value !== null)
        .sort((left, right) => left - right)[0] ?? null;
      const contractAgeMonths = firstContractIndex === null || baseIndex === null
        ? null
        : baseIndex - firstContractIndex + 1;
      return isHubProjectStage({
        gmv: gmvByMonthOrganization.get(baseMonth)?.get(row.id) || 0,
        contractAgeMonths,
        orders: ordersByMonthOrganization.get(baseMonth)?.get(row.id) || 0,
        previousOrders: previousMonth ? ordersByMonthOrganization.get(previousMonth)?.get(row.id) || 0 : 0,
      });
    }).map((row) => row.id));
    return {
      key: hub.months[position].key,
      label: hub.months[position].label,
      ranges: buildHubGmvRangeRevenueChurn(
        hub,
        position,
        gmvByMonthOrganization.get(baseMonth) || new Map(),
        factor,
        (row) => {
        if (hasErpFilter && !eligibleOrganizations.has(row.id)) return false;
        if (channel !== "ALL" && (channelByOrganization.get(row.id) || "INBOUND") !== channel) return false;
        if (selectedPlans.size > 0) {
          const plan = selectHubPlanWithBillingFallback(
            row,
            hub.months[position - 1].key,
            contractsByCode,
            billingPlansByCodeMonth,
          );
          if (!selectedPlans.has(plan)) return false;
        }
        return true;
        },
        projectOrganizationIds,
      ),
    };
  });
  const rowById = new Map(hub.rows.map(row => [row.id, row]));
  const firstContractIndexByOrganization = new Map(hub.rows.map(row => [row.id,
    row.codes.flatMap(code => contractsByCode.get(code) || [])
      .map(effectiveStart).filter((value): value is number => value !== null)
      .sort((left, right) => left - right)[0] ?? null,
  ]));
  const planAtMonth = (id: string, month: string) => {
    const row = rowById.get(id);
    return row ? selectHubPlanWithBillingFallback(row, month, contractsByCode, billingPlansByCodeMonth)
      : "Plano não identificado";
  };
  const operational = await loadHubSelectedMonthGmv({
    months: positions.map(position => hub.months[position]),
    erpFilter,
    includeUnassigned: channel === "ALL" && selectedPlans.size === 0,
    includeOrganization: (id, month) => {
      if (hasErpFilter && !eligibleOrganizations.has(id)) return false;
      if (channel !== "ALL" && (channelByOrganization.get(id) || "INBOUND") !== channel) return false;
      return selectedPlans.size === 0 || selectedPlans.has(planAtMonth(id, month));
    },
    activeOrganizationIds: month => {
      const position = hub.months.findIndex(candidate => candidate.key === month);
      return new Set(hub.rows.filter(row => effectiveMrrAtMonth(row.cells, row.contractValues, position, 1) > 0)
        .map(row => row.id));
    },
    contractAgeMonths: (id, month) => {
      const firstIndex = firstContractIndexByOrganization.get(id);
      const index = monthKeyToIndex(month);
      return firstIndex == null || index === null ? null : index - firstIndex + 1;
    },
    isProjectStage: isHubProjectStage,
    planAtMonth,
  });
  const summary = mergeHubGmvRangeDimensions(summarizeHubGmvRangePeriod(monthly), operational.summary);
  const operationalByMonth = new Map(operational.monthly.map(month => [month.key, month]));
  const publicMonthly = monthly.map(month => ({
    key: month.key,
    label: month.label,
    baseMonth: previousMonthKey(month.key),
    ranges: mergeHubGmvRangeDimensions(
      summarizeHubGmvRangePeriod([month]),
      summarizeHubOperationalGmvPeriod(operationalByMonth.has(month.key) ? [operationalByMonth.get(month.key)!] : []),
    ).ranges,
  }));
  const churnMonth = hub.months[endIndex].key;
  const baseMonth = hub.months[endIndex - 1].key;
  return {
    churnMonth,
    baseMonth,
    startMonth: hub.months[startIndex].key,
    endMonth: churnMonth,
    gmvMonth: churnMonth,
    baseStartMonth: hub.months[startIndex - 1].key,
    tipoFaturamento: input.tipoFaturamento || "bruto",
    channel,
    plans: [...new Set([...allPlans, ...operational.plans])].sort((left, right) => left.localeCompare(right, "pt-BR")),
    months,
    monthly: publicMonthly,
    ranges: summary.ranges,
    totals: summary.totals,
  };
}
