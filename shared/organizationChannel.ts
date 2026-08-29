export type OrganizationChannel = "INBOUND" | "AR";

export const INBOUND_INTERNAL_CONTACTS = [
  "breno henrique pinheiro",
  "maria cecilia parente carvalho medeiros silva",
] as const;

function normalize(value: string | null | undefined) {
  return (value || "").trim().toLocaleLowerCase("pt-BR");
}

export function isInboundInternalContact(name: string | null | undefined) {
  const normalized = normalize(name);
  return INBOUND_INTERNAL_CONTACTS.some((contact) => normalized.includes(contact));
}

export function classifyOrganizationChannel(
  organizationName: string | null | undefined,
  internalContactNames: Array<string | null | undefined> = [],
  fallback: OrganizationChannel = "INBOUND",
): OrganizationChannel {
  if (internalContactNames.some(isInboundInternalContact)) return "INBOUND";
  if (/-\s*totvs\b/i.test(organizationName || "")) return "AR";
  return fallback;
}

export function normalizeOrganizationChannel(value: unknown): OrganizationChannel | null {
  const normalized = String(value || "").trim().toUpperCase();
  return normalized === "INBOUND" || normalized === "AR" ? normalized : null;
}
