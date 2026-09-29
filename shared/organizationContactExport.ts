export type OrganizationExternalContact = {
  nome: string;
  telefone: string;
  email: string;
};

export type OrganizationExternalContactRow = {
  organizacaoId?: unknown;
  nome?: unknown;
  telefone?: unknown;
  email?: unknown;
};

function cleanCellValue(value: unknown): string {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

export function buildOrganizationExternalContactsMap(
  rows: OrganizationExternalContactRow[],
): Record<string, OrganizationExternalContact[]> {
  const grouped = new Map<string, Map<string, OrganizationExternalContact>>();

  for (const row of rows) {
    const organizacaoId = cleanCellValue(row.organizacaoId);
    const contato = {
      nome: cleanCellValue(row.nome),
      telefone: cleanCellValue(row.telefone),
      email: cleanCellValue(row.email).toLowerCase(),
    };
    if (!organizacaoId || (!contato.nome && !contato.telefone && !contato.email)) continue;

    const key = [contato.nome.toLocaleLowerCase("pt-BR"), contato.telefone, contato.email].join("|");
    if (!grouped.has(organizacaoId)) grouped.set(organizacaoId, new Map());
    grouped.get(organizacaoId)!.set(key, contato);
  }

  return Object.fromEntries(
    Array.from(grouped.entries()).map(([organizacaoId, contacts]) => [
      organizacaoId,
      Array.from(contacts.values()).sort((left, right) =>
        left.nome.localeCompare(right.nome, "pt-BR", { sensitivity: "base" })
        || left.email.localeCompare(right.email, "pt-BR", { sensitivity: "base" })
        || left.telefone.localeCompare(right.telefone, "pt-BR"),
      ),
    ]),
  );
}

export function formatOrganizationExternalContacts(contacts: OrganizationExternalContact[] | undefined): string {
  if (!contacts?.length) return "";

  return contacts.map((contact, index) => {
    const details = [
      contact.telefone ? `Tel: ${contact.telefone}` : "",
      contact.email ? `E-mail: ${contact.email}` : "",
    ].filter(Boolean);
    const identity = contact.nome || "Sem nome";
    return `${index + 1}) ${identity}${details.length ? ` | ${details.join(" | ")}` : ""}`;
  }).join(" • ");
}

export function formatOrganizationExternalContactEmails(contacts: OrganizationExternalContact[] | undefined): string {
  if (!contacts?.length) return "";
  return Array.from(new Set(contacts.map((contact) => contact.email).filter(Boolean))).join(";");
}
