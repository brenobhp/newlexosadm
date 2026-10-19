/** Rejects blank/placeholder identifiers; does not impose a product-specific code pattern. */
const INVALID_CLIENT_CODES = new Set([
  "", "(VAZIO)", "VAZIO", "NULL", "(NULL)", "UNDEFINED", "(UNDEFINED)",
]);

export function normalizeClientCode(value: unknown): string {
  if (typeof value !== "string" && typeof value !== "number") return "";
  const code = String(value).trim().toUpperCase();
  return INVALID_CLIENT_CODES.has(code) ? "" : code;
}

export function sanitizeClientCodes(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return Array.from(new Set(values.map(normalizeClientCode).filter(Boolean)));
}
