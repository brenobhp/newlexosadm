// Junta os e-mails dos contatos por Código T para o copiar da tela Clientes.
// Agrupa no código (e não com GROUP_CONCAT) para não cortar listas longas.

export type ClientEmailRow = { codigo_t?: unknown; email?: unknown };

export function buildEmailsByClientCode(rows: ClientEmailRow[]): Record<string, string[]> {
  const byCode = new Map<string, Map<string, string>>();
  for (const row of rows) {
    const code = String(row.codigo_t ?? "").trim();
    const email = String(row.email ?? "").replace(/[\t\r\n]+/g, " ").trim();
    if (!code || !email) continue;
    if (!byCode.has(code)) byCode.set(code, new Map());
    const emails = byCode.get(code)!;
    const key = email.toLocaleLowerCase("pt-BR");
    if (!emails.has(key)) emails.set(key, email);
  }
  const result: Record<string, string[]> = {};
  for (const [code, emails] of byCode) {
    result[code] = Array.from(emails.values()).sort((left, right) => left.localeCompare(right, "pt-BR"));
  }
  return result;
}

export function formatClientEmails(emails: string[] | undefined): string {
  return (emails || []).join("; ");
}
