import { sql } from "drizzle-orm";
import { getDb, getReleasedCompetenceKeys } from "./db";
import { competenciaBrToKey } from "../shared/competenciaPublicacao";
import type { HubProjectStageInput } from "./hubPlanChurn";
import {
  buildHubOperationalGmvMonth,
  summarizeHubOperationalGmvPeriod,
} from "./hubGmvOperational";

function tenantKey(value: unknown) {
  const text = String(value ?? "").trim();
  return /^\d+$/.test(text) ? BigInt(text).toString() : text;
}

function previousMonth(key: string) {
  const [month, year] = key.split("/").map(Number);
  const index = year * 12 + month - 2;
  return `${String(index % 12 + 1).padStart(2, "0")}/${Math.floor(index / 12)}`;
}

type Input = {
  months: Array<{ key: string; label: string }>;
  erpFilter?: string[];
  includeUnassigned: boolean;
  includeOrganization: (id: string, month: string) => boolean;
  activeOrganizationIds: (month: string) => Set<string>;
  contractAgeMonths: (id: string, month: string) => number | null;
  isProjectStage: (input: HubProjectStageInput) => boolean;
  planAtMonth: (id: string, month: string) => string;
};

/** Operational GMV has its own time axis; it never gates sales on opening MRR. */
export async function loadHubSelectedMonthGmv(input: Input) {
  const db = await getDb();
  if (!db) throw new Error("Banco indisponível para consultar GMV");
  const released = await getReleasedCompetenceKeys();
  const months = input.months.filter(month => released.has(competenciaBrToKey(month.key) || ""));
  const activityMonths = [...new Set(months.flatMap(month => [month.key, previousMonth(month.key)]))]
    .filter(key => released.has(competenciaBrToKey(key) || ""));
  if (!activityMonths.length) {
    return { monthly: [], summary: summarizeHubOperationalGmvPeriod([]), plans: [] as string[] };
  }
  const erpCondition = input.erpFilter?.length
    ? sql`AND EXISTS (SELECT 1 FROM erp_integracoes e WHERE e.tenant_id = vd.tenant_id AND e.nome IN (${sql.join(input.erpFilter.map(erp => sql`${erp}`), sql`, `)}))`
    : sql``;
  const [salesResult, organizationResult, testResult] = await Promise.all([
    db.execute(sql`
      SELECT vd.tenant_id, DATE_FORMAT(vd.dia, '%m/%Y') AS competencia,
        SUM(vd.gmv_total_rateado) AS gmv, SUM(vd.pedidos) AS orders
      FROM vendas_diarias vd
      WHERE DATE_FORMAT(vd.dia, '%m/%Y') IN (${sql.join(activityMonths.map(key => sql`${key}`), sql`, `)})
        ${erpCondition}
      GROUP BY vd.tenant_id, DATE_FORMAT(vd.dia, '%m/%Y')
    `),
    db.execute(sql`SELECT DISTINCT organizacao_id, tenant_id FROM organizacoes WHERE tenant_id IS NOT NULL`),
    db.execute(sql`SELECT tenant_id FROM test_tenants`),
  ]);
  const organizationsByTenant = new Map<string, string[]>();
  for (const record of ((organizationResult as any)[0] || [])) {
    const tenant = tenantKey(record.tenant_id);
    const organization = String(record.organizacao_id);
    const ids = organizationsByTenant.get(tenant) || [];
    if (!ids.includes(organization)) ids.push(organization);
    organizationsByTenant.set(tenant, ids);
  }
  const testTenantIds = new Set<string>(((testResult as any)[0] || []).map((record: any) => tenantKey(record.tenant_id)));
  const normalOrganizationIds = new Set<string>();
  for (const [tenant, ids] of organizationsByTenant) {
    if (ids.length === 1 && !testTenantIds.has(tenant)) normalOrganizationIds.add(ids[0]);
  }
  const gmvByMonthTenant = new Map<string, Map<string, number>>();
  const gmvByMonthOrganization = new Map<string, Map<string, number>>();
  const ordersByMonthOrganization = new Map<string, Map<string, number>>();
  for (const record of ((salesResult as any)[0] || [])) {
    const month = String(record.competencia);
    const tenant = tenantKey(record.tenant_id);
    const gmv = Number(record.gmv) || 0;
    if (!gmvByMonthTenant.has(month)) gmvByMonthTenant.set(month, new Map());
    gmvByMonthTenant.get(month)!.set(tenant, gmv);
    const ids = organizationsByTenant.get(tenant) || [];
    if (testTenantIds.has(tenant) || ids.length !== 1) continue;
    const id = ids[0];
    if (!gmvByMonthOrganization.has(month)) gmvByMonthOrganization.set(month, new Map());
    if (!ordersByMonthOrganization.has(month)) ordersByMonthOrganization.set(month, new Map());
    const values = gmvByMonthOrganization.get(month)!;
    const orders = ordersByMonthOrganization.get(month)!;
    values.set(id, (values.get(id) || 0) + gmv);
    orders.set(id, (orders.get(id) || 0) + (Number(record.orders) || 0));
  }
  const plans = new Set<string>();
  const monthly = months.map(month => {
    const activeOrganizationIds = new Set([...input.activeOrganizationIds(month.key)]
      .filter(id => normalOrganizationIds.has(id)));
    const candidateIds = new Set([
      ...activeOrganizationIds,
      ...[...(gmvByMonthTenant.get(month.key)?.keys() || [])]
        .flatMap(tenant => organizationsByTenant.get(tenant) || []),
    ]);
    for (const id of candidateIds) plans.add(input.planAtMonth(id, month.key));
    const projectOrganizationIds = new Set([...candidateIds].filter(id => input.isProjectStage({
      gmv: gmvByMonthOrganization.get(month.key)?.get(id) || 0,
      contractAgeMonths: input.contractAgeMonths(id, month.key),
      orders: ordersByMonthOrganization.get(month.key)?.get(id) || 0,
      previousOrders: ordersByMonthOrganization.get(previousMonth(month.key))?.get(id) || 0,
    })));
    return {
      ...month,
      ranges: buildHubOperationalGmvMonth({
        gmvByTenant: gmvByMonthTenant.get(month.key) || new Map(),
        organizationsByTenant,
        testTenantIds,
        activeOrganizationIds,
        projectOrganizationIds,
        includeOrganization: id => input.includeOrganization(id, month.key),
        includeUnassigned: input.includeUnassigned,
      }),
    };
  });
  return { monthly, summary: summarizeHubOperationalGmvPeriod(monthly), plans: [...plans] };
}
