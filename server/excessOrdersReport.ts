import { sql } from "drizzle-orm";
import {
  calculateOrderExcess,
  resolveUnitPrice,
  type ExcessAllocation,
  type ExcessOrdersInput,
  type ExcessOrdersRow,
} from "../shared/excessOrders";
import {
  getConsumptionPeriod,
  getDefaultCycle,
} from "../shared/orderConsumptionCycle";
import { getDb, getReleasedCompetenceKeys } from "./db";
import { createOrderPackageRepository } from "./orderPackagesRepository";

export type ReportLink = {
  organizationId: string;
  organizationName: string | null;
  code: string | null;
  clientName: string | null;
  /** Razão social, used in billing files. */
  legalName?: string | null;
  tenantId: number | null;
  channel: string | null;
};
export type ReportContract = {
  id: number;
  code: string;
  group: string | null;
  plan: string | null;
  product: string | null;
  description?: string | null;
  unitPrice: string | null;
  signedAt: string | null;
};
export type ReportUsage = {
  tenantId: number;
  day: string;
  full: number;
  orders: number;
};
export type ReportSnapshot = {
  links: ReportLink[];
  contracts: ReportContract[];
  packages: Map<string, { orders: number | null; fullOrders: number | null }>;
  settings: Array<{ organizationId: string; startDay: number; endDay: number }>;
  usage: ReportUsage[];
  testTenants: number[];
  releasedMonths: Set<string>;
  availableMonths: string[];
  firstDataDay: string | null;
  lastDataDay: string | null;
};
const key = (value: string) => value.trim().toLowerCase();
const codeKey = (value: string) => value.trim().toUpperCase();

function monthsInPeriod(start: string, end: string) {
  const first = start.slice(0, 7);
  const last = end.slice(0, 7);
  return first === last ? [first] : [first, last];
}

/** Dimensions and daily facts are joined in memory only after independent aggregation. */
export function buildExcessOrdersReport(
  snapshot: ReportSnapshot,
  month: string,
  allocation: ExcessAllocation
): ExcessOrdersRow[] {
  if (
    !snapshot.releasedMonths.has(month) ||
    !snapshot.availableMonths.includes(month)
  )
    throw new Error("Mês indisponível ou não liberado para apuração.");
  const tests = new Set(snapshot.testTenants);
  const groups = new Map<string, ReportLink[]>();
  const tenantOrganizations = new Map<number, Set<string>>();
  for (const link of snapshot.links) {
    const id = key(link.organizationId);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(link);
    if (link.tenantId !== null && !tests.has(link.tenantId)) {
      if (!tenantOrganizations.has(link.tenantId))
        tenantOrganizations.set(link.tenantId, new Set());
      tenantOrganizations.get(link.tenantId)!.add(id);
    }
  }
  const contractByCode = new Map<string, ReportContract[]>();
  for (const contract of snapshot.contracts) {
    const code = codeKey(contract.code);
    if (!contractByCode.has(code)) contractByCode.set(code, []);
    contractByCode.get(code)!.push(contract);
  }
  const usageByTenant = new Map<number, ReportUsage[]>();
  for (const item of snapshot.usage) {
    if (!usageByTenant.has(item.tenantId)) usageByTenant.set(item.tenantId, []);
    usageByTenant.get(item.tenantId)!.push(item);
  }
  const settingsByOrg = new Map(
    snapshot.settings.map(item => [key(item.organizationId), item])
  );
  const rows: ExcessOrdersRow[] = [];
  for (const [organizationId, links] of groups) {
    const allTenants = [
      ...new Set(
        links.flatMap(link => (link.tenantId === null ? [] : [link.tenantId]))
      ),
    ];
    const tenantIds = allTenants.filter(id => !tests.has(id));
    // Do not turn excluded test organizations into apparent zero-use customers.
    if (allTenants.length && tenantIds.length === 0) continue;
    const channels = new Set(
      links.map(link =>
        String(link.channel || "INBOUND")
          .trim()
          .toUpperCase()
      )
    );
    const channel = channels.has("AR") ? "AR" : "INBOUND";
    const cycle = settingsByOrg.get(organizationId) ?? getDefaultCycle(channel);
    const period = getConsumptionPeriod(month, cycle);
    const blockingIssues: string[] = [];
    if (channels.size > 1 && !settingsByOrg.has(organizationId))
      blockingIssues.push("Canal divergente nos vínculos da organização");
    if (!tenantIds.length)
      blockingIssues.push("Organização sem tenant vinculado");
    if (
      tenantIds.some(tenant => (tenantOrganizations.get(tenant)?.size ?? 0) > 1)
    )
      blockingIssues.push(
        "Tenant vinculado a múltiplas organizações; consumo não atribuído"
      );
    if (
      monthsInPeriod(period.start, period.end).some(
        item =>
          !snapshot.releasedMonths.has(item) ||
          !snapshot.availableMonths.includes(item)
      )
    )
      blockingIssues.push("Ciclo alcança mês sem dados diários liberados");
    if (
      !snapshot.firstDataDay ||
      !snapshot.lastDataDay ||
      period.start < snapshot.firstDataDay ||
      period.end > snapshot.lastDataDay
    )
      blockingIssues.push("Base diária não cobre todo o período de consumo");
    if (
      tenantIds.some(
        tenant =>
          !(usageByTenant.get(tenant) || []).some(
            item => item.day >= period.start && item.day < period.endExclusive
          )
      )
    )
      blockingIssues.push(
        "Tenant sem registros diários no ciclo; consumo não confirmado"
      );
    let collectionOrders: number | null = blockingIssues.length ? null : 0;
    let fullOrders: number | null = blockingIssues.length ? null : 0;
    if (collectionOrders !== null && fullOrders !== null) {
      for (const tenant of tenantIds) {
        for (const item of usageByTenant.get(tenant) || []) {
          if (item.day < period.start || item.day >= period.endExclusive)
            continue;
          if (
            !Number.isSafeInteger(item.orders) ||
            item.orders < 0 ||
            ![0, 1].includes(item.full)
          )
            throw new Error("Consumo diário inválido na origem.");
          if (item.full === 1) fullOrders += item.orders;
          else collectionOrders += item.orders;
        }
      }
    }
    const codes = [
      ...new Set(
        links.flatMap(link => (link.code?.trim() ? [codeKey(link.code)] : []))
      ),
    ].sort();
    const candidates = [
      ...new Map(
        codes
          .flatMap(code => contractByCode.get(code) || [])
          .map(item => [item.id, item])
      ).values(),
    ];
    const collectionPrice = resolveUnitPrice(
      candidates
        .filter(item => item.group === "Pedido Coleta")
        .map(item => item.unitPrice)
    );
    const fullPrice = resolveUnitPrice(
      candidates
        .filter(item => item.group === "Pedido Full")
        .map(item => item.unitPrice)
    );
    const planCandidates = candidates
      .filter(
        item =>
          item.product === "HUB" &&
          item.plan?.trim() &&
          !["Pedido Coleta", "Pedido Full"].includes(item.group || "")
      )
      .sort(
        (left, right) =>
          (right.signedAt || "").localeCompare(left.signedAt || "") ||
          right.id - left.id
      );
    const current = snapshot.packages.get(organizationId);
    const input: ExcessOrdersInput = {
      collectionPackage: current?.orders ?? null,
      fullPackage: current?.fullOrders ?? null,
      collectionOrders,
      fullOrders,
      collectionPriceCents: collectionPrice.cents,
      fullPriceCents: fullPrice.cents,
      fullPriceConflict: fullPrice.conflict,
      blockingIssues,
      pricingIssues: [
        ...(collectionPrice.conflict
          ? ["Tarifas Coleta divergentes ou incompletas nos contratos ativos"]
          : []),
        ...(fullPrice.conflict
          ? ["Tarifas Full divergentes ou incompletas nos contratos ativos"]
          : []),
      ],
    };
    rows.push({
      ...input,
      ...calculateOrderExcess(input, allocation),
      organizationId,
      organizationName:
        links
          .find(item => item.organizationName?.trim())
          ?.organizationName?.trim() || organizationId,
      clientNames: [
        ...new Set(
          links.flatMap(item =>
            item.clientName?.trim() ? [item.clientName.trim()] : []
          )
        ),
      ].sort((a, b) => a.localeCompare(b, "pt-BR")),
      codes,
      tenantIds,
      channel,
      plan: planCandidates[0]?.plan?.trim() || null,
      periodStart: period.start,
      periodEnd: period.end,
    });
  }
  return rows.sort((a, b) =>
    a.organizationName.localeCompare(b.organizationName, "pt-BR")
  );
}

export async function loadExcessReportMonths() {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const releasedMonths = await getReleasedCompetenceKeys();
  const [result] = (await db.execute(
    sql`SELECT DATE_FORMAT(dia, '%Y-%m') AS month, MIN(dia) AS firstDay, MAX(dia) AS lastDay FROM vendas_diarias GROUP BY DATE_FORMAT(dia, '%Y-%m') ORDER BY month DESC`
  )) as any;
  const rows = result as Array<{
    month: string;
    firstDay: string | Date;
    lastDay: string | Date;
  }>;
  const dateText = (value: string | Date) =>
    value instanceof Date
      ? value.toISOString().slice(0, 10)
      : String(value).slice(0, 10);
  return {
    releasedMonths,
    availableMonths: rows
      .map(item => String(item.month))
      .filter(item => item >= "2026-01" && releasedMonths.has(item)),
    // Prior-year data may complete the first Inbound cycle, even if not offered as a tab.
    dataMonths: rows
      .map(item => String(item.month))
      .filter(item => releasedMonths.has(item)),
    firstDataDay: rows.length
      ? rows.map(item => dateText(item.firstDay)).sort()[0]
      : null,
    lastDataDay: rows.length
      ? rows
          .map(item => dateText(item.lastDay))
          .sort()
          .at(-1)!
      : null,
  };
}

export async function loadExcessReportSnapshot(
  month: string,
  calendar = undefined as
    | Awaited<ReturnType<typeof loadExcessReportMonths>>
    | undefined
): Promise<ReportSnapshot> {
  calendar ??= await loadExcessReportMonths();
  if (!calendar.availableMonths.includes(month))
    throw new Error("Mês indisponível ou não liberado para apuração.");
  const db = (await getDb())!;
  const [year, monthNumber] = month.split("-").map(Number);
  const date = (value: Date) => value.toISOString().slice(0, 10);
  const earliest = date(new Date(Date.UTC(year, monthNumber - 2, 1)));
  const latestExclusive = date(new Date(Date.UTC(year, monthNumber, 1)));
  const [linkResult, contractResult, settingResult, testResult, usageResult] =
    (await Promise.all([
      db.execute(
        sql`SELECT o.organizacao_id AS organizationId, o.organizacao AS organizationName, o.codigo_t AS code, COALESCE(NULLIF(c.nome_fantasia, ''), c.nome) AS clientName, NULLIF(TRIM(c.nome), '') AS legalName, o.tenant_id AS tenantId, o.canal AS channel FROM organizacoes o LEFT JOIN clientes c ON c.codigo_t=o.codigo_t ORDER BY o.id`
      ),
      db.execute(
        sql`SELECT ct.id, ct.codigo_t AS code, p.agrupador AS \`group\`, p.plano AS plan, p.produto AS product, COALESCE(NULLIF(p.descricao_produto, ''), ct.descricao_produto) AS description, ct.valor_unitario AS unitPrice, DATE_FORMAT(ct.data_assinatura_item, '%Y-%m-%d') AS signedAt FROM contratos ct JOIN planos p ON p.codigo_produto=ct.codigo_produto WHERE UPPER(TRIM(ct.status_contrato))='ATIVO' AND (p.agrupador IN ('Pedido Coleta','Pedido Full') OR (p.produto='HUB' AND p.plano IS NOT NULL AND p.plano<>''))`
      ),
      db.execute(
        sql`SELECT organizacao_id AS organizationId, start_day AS startDay, end_day AS endDay FROM organization_consumption_settings`
      ),
      db.execute(sql`SELECT tenant_id AS tenantId FROM test_tenants`),
      db.execute(
        sql`SELECT vd.tenant_id AS tenantId, DATE_FORMAT(vd.dia, '%Y-%m-%d') AS day, vd.is_fulfillment AS full, SUM(vd.pedidos) AS orders FROM vendas_diarias vd JOIN competencias_publicacao cp ON cp.ano=YEAR(vd.dia) AND cp.mes=MONTH(vd.dia) AND cp.liberado=1 WHERE vd.dia>=${earliest} AND vd.dia<${latestExclusive} GROUP BY vd.tenant_id, vd.dia, vd.is_fulfillment`
      ),
    ])) as any[];
  const links: ReportLink[] = (linkResult[0] || []).map((item: any) => ({
    ...item,
    tenantId: item.tenantId === null ? null : Number(item.tenantId),
  }));
  const packages = new Map<
    string,
    { orders: number | null; fullOrders: number | null }
  >();
  const ids = [...new Set(links.map(item => key(item.organizationId)))];
  const repository = createOrderPackageRepository(db);
  for (let start = 0; start < ids.length; start += 1000) {
    for (const [id, item] of await repository.latest(
      ids.slice(start, start + 1000)
    ))
      packages.set(id, { orders: item.orders, fullOrders: item.fullOrders });
  }
  return {
    links,
    contracts: contractResult[0] || [],
    packages,
    settings: settingResult[0] || [],
    usage: (usageResult[0] || []).map((item: any) => ({
      ...item,
      tenantId: Number(item.tenantId),
      full: Number(item.full),
      orders: Number(item.orders),
    })),
    testTenants: (testResult[0] || [])
      .map((item: any) => Number(item.tenantId))
      .filter(Number.isSafeInteger),
    releasedMonths: calendar.releasedMonths,
    availableMonths: calendar.dataMonths,
    firstDataDay: calendar.firstDataDay,
    lastDataDay: calendar.lastDataDay,
  };
}

export async function loadExcessOrdersReport(
  month: string,
  allocation: ExcessAllocation,
  calendar?: Awaited<ReturnType<typeof loadExcessReportMonths>>
) {
  const snapshot = await loadExcessReportSnapshot(month, calendar);
  return { month, rows: buildExcessOrdersReport(snapshot, month, allocation) };
}
