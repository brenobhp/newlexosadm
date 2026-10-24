export const INTEGRATION_SCOPES = [
  "clientes:write", "contratos:write", "faturamento:write", "contatos:write",
] as const;

export type IntegrationScope = (typeof INTEGRATION_SCOPES)[number];

export const INTEGRATION_SCOPE_LABELS: Record<IntegrationScope, string> = {
  "clientes:write": "Clientes",
  "contratos:write": "Contratos",
  "faturamento:write": "Faturamento",
  "contatos:write": "Contatos e unidades TOTVS",
};

export interface IntegrationKeyMetadata {
  id: number;
  name: string;
  tokenHint: string;
  scopes: IntegrationScope[];
  createdAt: number;
  createdByName: string | null;
  lastUsedAt: number | null;
  revokedAt: number | null;
}
