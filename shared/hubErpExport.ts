// Junta os ERPs importados (Importação > ERPs) por Tenant ID para o Copiar tudo de Organizações Hub.
// Um tenant pode ter mais de um ERP: ficam todos, sem repetir, em ordem alfabética.

export type HubErpRow = { tenant_id?: unknown; nome?: unknown };

export function buildErpsByTenantMap(rows: HubErpRow[]): Record<string, string[]> {
  const byTenant = new Map<string, Map<string, string>>();
  for (const row of rows) {
    const tenant = String(row.tenant_id ?? "").trim();
    const nome = String(row.nome ?? "").replace(/[\t\r\n]+/g, " ").trim();
    if (!tenant || !nome) continue;
    if (!byTenant.has(tenant)) byTenant.set(tenant, new Map());
    const names = byTenant.get(tenant)!;
    const key = nome.toLowerCase();
    if (!names.has(key)) names.set(key, nome);
  }
  const result: Record<string, string[]> = {};
  byTenant.forEach((names, tenant) => {
    result[tenant] = Array.from(names.values()).sort((a, b) => a.localeCompare(b, "pt-BR"));
  });
  return result;
}

export function formatTenantErps(map: Record<string, string[]> | null | undefined, tenantId: unknown): string {
  const tenant = String(tenantId ?? "").trim();
  if (!tenant || !map) return "";
  return (map[tenant] || []).join("; ");
}
