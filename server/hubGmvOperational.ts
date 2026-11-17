// Labels and upper bounds mirror hubPlanChurn.ts; no financial/DB dependency.
const GMV_RANGES: Array<[string, number]> = [
  ["Em projeto", Number.NEGATIVE_INFINITY],
  ["Sem GMV / abaixo de 1K", 1_000],
  ["1K - 100K", 100_000],
  ["100K - 200K", 200_000],
  ["200K - 300K", 300_000],
  ["300K - 500K", 500_000],
  ["500K - 700K", 700_000],
  ["700K - 1M", 1_000_000],
  ["1M - 3M", 3_000_000],
  ["3M - 5M", 5_000_000],
  ["5M - 10M", 10_000_000],
  ["10M+", Number.POSITIVE_INFINITY],
];
const UNASSIGNED = "Sem vínculo com organização";
const AMBIGUOUS = "Vínculo ambíguo";
const TEST = "Tenants de teste";
const LABELS = [...GMV_RANGES.map(([range]) => range), UNASSIGNED, AMBIGUOUS, TEST];

export type HubOperationalGmvMonthInput = {
  gmvByTenant: Map<string, number>;
  organizationsByTenant: Map<string, string[]>;
  testTenantIds: Set<string>;
  activeOrganizationIds?: Set<string>;
  projectOrganizationIds?: Set<string>;
  includeOrganization?: (id: string) => boolean;
  includeUnassigned?: boolean;
};
export type HubOperationalGmvMonthRange = {
  range: string;
  gmvTotal: number;
  organizationIds: string[];
  tenantIds: string[];
};
type Accumulator = {
  range: string;
  gmvTotal: number;
  organizationIds: Set<string>;
  tenantIds: Set<string>;
};
function emptyRanges() {
  return new Map<string, Accumulator>(LABELS.map((range) => [range, {
    range, gmvTotal: 0, organizationIds: new Set<string>(), tenantIds: new Set<string>(),
  }]));
}

/** Each sales tenant contributes once; uniquely linked tenants aggregate before classification. */
export function buildHubOperationalGmvMonth(input: HubOperationalGmvMonthInput): HubOperationalGmvMonthRange[] {
  const ranges = emptyRanges();
  const includeOrganization = input.includeOrganization ?? (() => true);
  const bindings = new Map<string, string[]>();
  const normalOrganizations = new Set<string>();
  const specialOrganizations = new Set<string>();
  for (const [tenantId, ids] of input.organizationsByTenant) {
    const uniqueIds = [...new Set(ids)];
    bindings.set(tenantId, uniqueIds);
    const organizations = !input.testTenantIds.has(tenantId) && uniqueIds.length === 1
      ? normalOrganizations : specialOrganizations;
    uniqueIds.forEach((id) => organizations.add(id));
  }
  const byOrganization = new Map<string, { gmv: number; tenantIds: Set<string> }>();
  for (const [tenantId, gmv] of input.gmvByTenant) {
    const ids = bindings.get(tenantId) ?? [];
    if (ids.length ? !ids.some(includeOrganization) : input.includeUnassigned === false) continue;
    const special = input.testTenantIds.has(tenantId) ? TEST
      : ids.length === 0 ? UNASSIGNED : ids.length > 1 ? AMBIGUOUS : null;
    if (special) {
      const range = ranges.get(special)!;
      range.gmvTotal += gmv;
      range.tenantIds.add(tenantId);
      continue;
    }
    const organization = byOrganization.get(ids[0]) ?? { gmv: 0, tenantIds: new Set<string>() };
    organization.gmv += gmv;
    organization.tenantIds.add(tenantId);
    byOrganization.set(ids[0], organization);
  }
  for (const id of input.activeOrganizationIds ?? []) {
    // An organization with only test/ambiguous bindings is never counted as a normal logo.
    if (!includeOrganization(id) || (specialOrganizations.has(id) && !normalOrganizations.has(id))) continue;
    if (!byOrganization.has(id)) byOrganization.set(id, { gmv: 0, tenantIds: new Set<string>() });
  }
  for (const [id, organization] of byOrganization) {
    const label = organization.gmv < 1_000 && input.projectOrganizationIds?.has(id)
      ? "Em projeto"
      : GMV_RANGES.find(([range, max]) => range !== "Em projeto" && organization.gmv < max)![0];
    const range = ranges.get(label)!;
    range.gmvTotal += organization.gmv;
    range.organizationIds.add(id);
    organization.tenantIds.forEach((tenantId) => range.tenantIds.add(tenantId));
  }
  return [...ranges.values()].map((range) => ({
    range: range.range, gmvTotal: range.gmvTotal,
    organizationIds: [...range.organizationIds], tenantIds: [...range.tenantIds],
  }));
}

export type HubOperationalGmvPeriodValues = {
  gmvTotal: number;
  gmvOrganizations: number;
  gmvTenants: number;
  gmvSharePercent: number;
};
export type HubOperationalGmvPeriodSummary = {
  ranges: Array<HubOperationalGmvPeriodValues & { range: string }>;
  totals: HubOperationalGmvPeriodValues;
};

/** GMV sums across months; organization/tenant counts are unique within each range and globally. */
export function summarizeHubOperationalGmvPeriod(
  monthly: Array<{ key: string; ranges: ReturnType<typeof buildHubOperationalGmvMonth> }>,
): HubOperationalGmvPeriodSummary {
  const ranges = emptyRanges();
  let gmvTotal = 0;
  const organizationIds = new Set<string>();
  const tenantIds = new Set<string>();
  for (const month of monthly) {
    for (const range of month.ranges) {
      const summary = ranges.get(range.range)!;
      summary.gmvTotal += range.gmvTotal;
      gmvTotal += range.gmvTotal;
      range.organizationIds.forEach((id) => { summary.organizationIds.add(id); organizationIds.add(id); });
      range.tenantIds.forEach((id) => { summary.tenantIds.add(id); tenantIds.add(id); });
    }
  }
  return {
    ranges: [...ranges.values()].map((range) => ({
      range: range.range,
      gmvTotal: range.gmvTotal,
      gmvOrganizations: range.organizationIds.size,
      gmvTenants: range.tenantIds.size,
      gmvSharePercent: gmvTotal !== 0 ? (range.gmvTotal / gmvTotal) * 100 : 0,
    })),
    totals: {
      gmvTotal, gmvOrganizations: organizationIds.size, gmvTenants: tenantIds.size,
      gmvSharePercent: gmvTotal !== 0 ? 100 : 0,
    },
  };
}
