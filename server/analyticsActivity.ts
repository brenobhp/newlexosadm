import { sql } from "drizzle-orm";
import { effectiveMrrAtMonth, isAnalyticsActiveCell, isMrrEligibleCell } from "../shared/analyticsActivity";
import { getDb, getFatorLiquido } from "./db";
import { getFaturamentoActivityMatrix, type BillingMatrixRow } from "./faturamentoMatrix";

type MatrixData = Awaited<ReturnType<typeof getFaturamentoActivityMatrix>>;
type Segment = "HUB" | "ERP";

let matrixCache: { expiresAt: number; promise: Promise<{ hub: MatrixData; erp: MatrixData }> } | null = null;

export function invalidateAnalyticsMatricesCache() {
  matrixCache = null;
}

export async function getAnalyticsMatrices() {
  if (matrixCache && matrixCache.expiresAt > Date.now()) return matrixCache.promise;
  const promise = Promise.all([
    getFaturamentoActivityMatrix("HUB"),
    getFaturamentoActivityMatrix("ERP"),
  ]).then(([hub, erp]) => ({ hub, erp }));
  matrixCache = { expiresAt: Date.now() + 45_000, promise };
  try {
    return await promise;
  } catch (error) {
    matrixCache = null;
    throw error;
  }
}

function periodFromKey(key: string) {
  const [month, year] = key.split("/").map(Number);
  const names = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  return { mes: names[month - 1] || key, ano: year, key };
}

function keyFromYearMonth(value: string) {
  const [year, month] = value.split("-");
  return `${month}/${year}`;
}

export function countMatrixActiveByMonth(
  matrix: Pick<MatrixData, "months" | "rows">,
  includeGmv = true,
) {
  return matrix.months.map((month) => ({
    key: month.key,
    active: matrix.rows.filter((row) => (
      includeGmv
        ? row.analyticsActiveMonths.includes(month.key)
        : row.analyticsActiveMonthsWithoutGmv.includes(month.key)
    )).length,
  }));
}

export async function getOrgsAtivasPorMesReceitaFatAligned(includeGmv = true) {
  const { hub } = await getAnalyticsMatrices();
  return countMatrixActiveByMonth(hub, includeGmv).map(({ key, active }) => {
    const period = periodFromKey(key);
    return { mes: period.mes, ano: period.ano, ativos: active };
  });
}

export async function getErpsAtivosPorMesAligned() {
  const { erp } = await getAnalyticsMatrices();
  return countMatrixActiveByMonth(erp, true).map(({ key, active }) => {
    const period = periodFromKey(key);
    return { mes: period.mes, ano: period.ano, ativos: active };
  });
}

export type AlignedWaterfallEntity = {
  key: string;
  name: string;
  organizationId: string | null;
  codes: string[];
  initialActive: boolean;
  finalActive: boolean;
  initialValue: number;
  finalValue: number;
  initialBySegment: Record<string, number>;
  finalBySegment: Record<string, number>;
};

type EntityAccumulator = {
  key: string;
  name: string;
  organizationId: string | null;
  codes: Set<string>;
  initialActive: boolean;
  finalActive: boolean;
  initialBySegment: Record<string, number>;
  finalBySegment: Record<string, number>;
};

function rowSnapshot(row: BillingMatrixRow, position: number, factor: number) {
  if (position < 0) return { active: false, value: 0 };
  return {
    active: isMrrEligibleCell(row.cells[position]),
    value: effectiveMrrAtMonth(row.cells, row.contractValues, position, factor),
  };
}

export type AnalyticsChannel = "ALL" | "INBOUND" | "AR";

export async function getHubChannelRowFilter(channel: AnalyticsChannel): Promise<(row: BillingMatrixRow) => boolean> {
  if (channel === "ALL") return () => true;
  const db = await getDb();
  const channelByOrganization = new Map<string, "INBOUND" | "AR">();
  if (db) {
    const result = await db.execute(sql`
      SELECT organizacao_id, MAX(canal) AS canal
      FROM organizacoes
      GROUP BY organizacao_id
    `);
    for (const row of ((result as any)[0] || [])) {
      channelByOrganization.set(String(row.organizacao_id), row.canal === "AR" ? "AR" : "INBOUND");
    }
  }
  return (row) => (channelByOrganization.get(row.id) || "INBOUND") === channel;
}

export type MonthlyMrrChurnPoint = {
  key: string;
  mes: string;
  ano: number;
  label: string;
  mrr: number;
  openingMrr: number;
  churnValue: number;
  churnPercent: number;
  churnCount: number;
};

export function buildMonthlyMrrChurnSeries(
  matrix: Pick<MatrixData, "months" | "rows">,
  factor = 1,
  includeRow: (row: BillingMatrixRow) => boolean = () => true,
): MonthlyMrrChurnPoint[] {
  const rows = matrix.rows.filter(includeRow);
  return matrix.months.map((month, position) => {
    const mrr = rows.reduce((total, row) => total + effectiveMrrAtMonth(row.cells, row.contractValues, position, factor), 0);
    if (position === 0) {
      const period = periodFromKey(month.key);
      return { ...period, label: `${period.mes}/${period.ano}`, mrr, openingMrr: 0, churnValue: 0, churnPercent: 0, churnCount: 0 };
    }
    let openingMrr = 0;
    let churnValue = 0;
    let churnCount = 0;
    for (const row of rows) {
      const previous = effectiveMrrAtMonth(row.cells, row.contractValues, position - 1, factor);
      const current = effectiveMrrAtMonth(row.cells, row.contractValues, position, factor);
      openingMrr += previous;
      if (previous > 0 && current <= 0 && row.cells[position]?.kind === "churn") {
        churnValue += previous;
        churnCount += 1;
      }
    }
    const period = periodFromKey(month.key);
    return {
      ...period,
      label: `${period.mes}/${period.ano}`,
      mrr,
      openingMrr,
      churnValue,
      churnPercent: openingMrr > 0 ? (churnValue / openingMrr) * 100 : 0,
      churnCount,
    };
  });
}

export async function getMonthlyMrrChurnAligned(
  segment: Segment,
  channel: AnalyticsChannel = "ALL",
  tipoFaturamento: "liquido" | "bruto" = "bruto",
) {
  const matrices = await getAnalyticsMatrices();
  const matrix = segment === "HUB" ? matrices.hub : matrices.erp;
  const factor = tipoFaturamento === "liquido" ? await getFatorLiquido() : 1;
  if (segment === "ERP" || channel === "ALL") return buildMonthlyMrrChurnSeries(matrix, factor);

  return buildMonthlyMrrChurnSeries(matrix, factor, await getHubChannelRowFilter(channel));
}

export function buildAlignedWaterfallEntities(
  hub: MatrixData,
  erp: MatrixData,
  mesInicial: string,
  mesFinal: string,
  factor = 1,
  organizationByCode = new Map<string, { id: string; name: string }>(),
): AlignedWaterfallEntity[] {
  const initialKey = keyFromYearMonth(mesInicial);
  const finalKey = keyFromYearMonth(mesFinal);
  const hubInitialPosition = hub.months.findIndex((month) => month.key === initialKey);
  const hubFinalPosition = hub.months.findIndex((month) => month.key === finalKey);
  const erpInitialPosition = erp.months.findIndex((month) => month.key === initialKey);
  const erpFinalPosition = erp.months.findIndex((month) => month.key === finalKey);
  const codeToHub = new Map<string, BillingMatrixRow>();
  hub.rows.forEach((row) => row.codes.forEach((code) => codeToHub.set(code, row)));
  const entities = new Map<string, EntityAccumulator>();

  const addRow = (row: BillingMatrixRow, segment: Segment, initialPosition: number, finalPosition: number) => {
    const hubRow = segment === "HUB" ? row : codeToHub.get(row.codes[0]);
    const organizationRef = organizationByCode.get(row.codes[0]);
    const organizationId = hubRow?.id || organizationRef?.id || null;
    const key = organizationId ? `org:${organizationId}` : `solo:${row.id}`;
    if (!entities.has(key)) {
      entities.set(key, {
        key,
        name: hubRow?.name || organizationRef?.name || row.name,
        organizationId,
        codes: new Set<string>(),
        initialActive: false,
        finalActive: false,
        initialBySegment: {},
        finalBySegment: {},
      });
    }
    const entity = entities.get(key)!;
    row.codes.forEach((code) => entity.codes.add(code));
    const initial = rowSnapshot(row, initialPosition, factor);
    const final = rowSnapshot(row, finalPosition, factor);
    entity.initialActive ||= initial.active;
    entity.finalActive ||= final.active;
    if (initial.value > 0) entity.initialBySegment[segment] = (entity.initialBySegment[segment] || 0) + initial.value;
    if (final.value > 0) entity.finalBySegment[segment] = (entity.finalBySegment[segment] || 0) + final.value;
  };

  hub.rows.forEach((row) => addRow(row, "HUB", hubInitialPosition, hubFinalPosition));
  erp.rows.forEach((row) => addRow(row, "ERP", erpInitialPosition, erpFinalPosition));

  return Array.from(entities.values()).map((entity) => ({
    ...entity,
    codes: Array.from(entity.codes).sort(),
    initialValue: Object.values(entity.initialBySegment).reduce((sum, value) => sum + value, 0),
    finalValue: Object.values(entity.finalBySegment).reduce((sum, value) => sum + value, 0),
  }));
}

function aggregateBreakdown(items: AlignedWaterfallEntity[], side: "initial" | "final" | "difference") {
  const values = new Map<string, number>();
  for (const item of items) {
    const segments = new Set([...Object.keys(item.initialBySegment), ...Object.keys(item.finalBySegment)]);
    for (const segment of segments) {
      const initial = item.initialBySegment[segment] || 0;
      const final = item.finalBySegment[segment] || 0;
      const value = side === "initial" ? initial : side === "final" ? final : final - initial;
      if (Math.abs(value) > 0.01) values.set(segment, (values.get(segment) || 0) + value);
    }
  }
  return Array.from(values.entries())
    .map(([tipoContrato, valor]) => ({ tipoContrato, valor }))
    .sort((left, right) => Math.abs(right.valor) - Math.abs(left.valor));
}

export function summarizeAlignedWaterfall(entities: AlignedWaterfallEntity[]) {
  const initial = entities.filter((entity) => entity.initialActive);
  const final = entities.filter((entity) => entity.finalActive);
  const churn = entities.filter((entity) => entity.initialActive && !entity.finalActive);
  const newSales = entities.filter((entity) => !entity.initialActive && entity.finalActive);
  const retained = entities.filter((entity) => entity.initialActive && entity.finalActive);
  const contraction = retained.filter((entity) => entity.finalValue < entity.initialValue - 0.01);
  const expansion = retained.filter((entity) => entity.finalValue > entity.initialValue + 0.01);
  const sum = (items: AlignedWaterfallEntity[], selector: (item: AlignedWaterfallEntity) => number) => (
    items.reduce((total, item) => total + selector(item), 0)
  );

  return [
    { name: "MRR Inicial", value: sum(initial, (item) => item.initialValue), clientCount: initial.length, breakdown: aggregateBreakdown(initial, "initial") },
    { name: "Churn", value: -sum(churn, (item) => item.initialValue), clientCount: churn.length, breakdown: aggregateBreakdown(churn, "initial").map((item) => ({ ...item, valor: -Math.abs(item.valor) })) },
    { name: "Novas Vendas", value: sum(newSales, (item) => item.finalValue), clientCount: newSales.length, breakdown: aggregateBreakdown(newSales, "final") },
    { name: "Retração", value: sum(contraction, (item) => item.finalValue - item.initialValue), clientCount: contraction.length, breakdown: aggregateBreakdown(contraction, "difference") },
    { name: "Expansão", value: sum(expansion, (item) => item.finalValue - item.initialValue), clientCount: expansion.length, breakdown: aggregateBreakdown(expansion, "difference") },
    { name: "MRR Final", value: sum(final, (item) => item.finalValue), clientCount: final.length, breakdown: aggregateBreakdown(final, "final") },
  ];
}

async function getAlignedEntities(mesInicial: string, mesFinal: string, tipoFaturamento: "liquido" | "bruto") {
  const { hub, erp } = await getAnalyticsMatrices();
  const factor = tipoFaturamento === "liquido" ? await getFatorLiquido() : 1;
  const organizationByCode = new Map<string, { id: string; name: string }>();
  const db = await getDb();
  const codes = Array.from(new Set(erp.rows.flatMap((row) => row.codes)));
  if (db) {
    for (let index = 0; index < codes.length; index += 500) {
      const batch = codes.slice(index, index + 500);
      if (batch.length === 0) continue;
      const result = await db.execute(sql`
        SELECT codigo_t, organizacao_id, MAX(organizacao) AS organizacao
        FROM organizacoes
        WHERE codigo_t IN (${sql.join(batch.map((code) => sql`${code}`), sql`, `)})
          AND tenant_id IS NOT NULL
          AND tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
        GROUP BY codigo_t, organizacao_id
      `);
      for (const row of ((result as any)[0] || [])) {
        organizationByCode.set(String(row.codigo_t), {
          id: String(row.organizacao_id),
          name: String(row.organizacao || row.organizacao_id),
        });
      }
    }
  }
  return buildAlignedWaterfallEntities(hub, erp, mesInicial, mesFinal, factor, organizationByCode);
}

export async function getMrrWaterfallDataAligned(
  mesInicial: string,
  mesFinal: string,
  tipoFaturamento: "liquido" | "bruto" = "liquido",
) {
  const entities = await getAlignedEntities(mesInicial, mesFinal, tipoFaturamento);
  return { components: summarizeAlignedWaterfall(entities), mesInicial, mesFinal };
}

export async function getMrrWaterfallDrillDownAligned(
  mesInicial: string,
  mesFinal: string,
  componente: "churn" | "novasVendas" | "retracao" | "expansao" | "mrrInicial" | "mrrFinal",
  tipoFaturamento: "liquido" | "bruto" = "liquido",
) {
  const entities = await getAlignedEntities(mesInicial, mesFinal, tipoFaturamento);
  const selected = entities.filter((entity) => {
    if (componente === "mrrInicial") return entity.initialActive;
    if (componente === "mrrFinal") return entity.finalActive;
    if (componente === "churn") return entity.initialActive && !entity.finalActive;
    if (componente === "novasVendas") return !entity.initialActive && entity.finalActive;
    if (componente === "retracao") return entity.initialActive && entity.finalActive && entity.finalValue < entity.initialValue - 0.01;
    return entity.initialActive && entity.finalActive && entity.finalValue > entity.initialValue + 0.01;
  });
  const labels = { churn: "Churn", novasVendas: "Novas Vendas", retracao: "Retração", expansao: "Expansão", mrrInicial: "MRR Inicial", mrrFinal: "MRR Final" };

  return selected.map((entity) => ({
    codigoT: entity.organizationId || entity.codes[0] || entity.key,
    nome: entity.name,
    nomeFantasia: null,
    valorInicial: entity.initialValue,
    valorFinal: entity.finalValue,
    diferenca: entity.finalValue - entity.initialValue,
    tipoContrato: Array.from(new Set([...Object.keys(entity.initialBySegment), ...Object.keys(entity.finalBySegment)])).join(", "),
    componente: labels[componente],
    organizacaoNome: entity.organizationId ? entity.name : null,
    organizacaoId: entity.organizationId,
    tiposContrato: Array.from(new Set([...Object.keys(entity.initialBySegment), ...Object.keys(entity.finalBySegment)])),
    clientesCount: entity.codes.length,
  })).sort((left, right) => Math.abs(right.diferenca) - Math.abs(left.diferenca));
}
