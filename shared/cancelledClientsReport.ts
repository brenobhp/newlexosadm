export type CancelledReportContact = { code: string; name: string; email: string; phone: string };

export type CancelledReportFilterRow = {
  segment: "HUB" | "ERP";
  organizationName: string;
  clientNames: string[];
  codes: string[];
  churnMonth: string;
  churnMonthLabel: string;
  cancellationDate: string;
  cancellationRequestedAt: string;
  noticePeriod: string;
  churnValue: number;
  contacts: CancelledReportContact[];
};

export function matchesCancelledReportFilters(
  row: CancelledReportFilterRow,
  filters: { month: string; segment: string; search: string },
) {
  if (filters.month !== "all" && row.churnMonth !== filters.month) return false;
  if (filters.segment !== "all" && row.segment !== filters.segment) return false;
  const needle = filters.search.trim().toLocaleLowerCase("pt-BR");
  if (!needle) return true;
  return [row.organizationName, ...row.clientNames, ...row.codes]
    .join(" ")
    .toLocaleLowerCase("pt-BR")
    .includes(needle);
}

export function cancelledReportContactsText(row: CancelledReportFilterRow) {
  return row.contacts.map((contact) => {
    const identity = contact.name || "Contato sem nome";
    const details = [contact.phone, contact.email].filter(Boolean).join(" · ");
    return `${contact.code}: ${identity}${details ? ` — ${details}` : ""}`;
  }).join(" | ");
}

export function buildCancelledReportTsv(rows: CancelledReportFilterRow[]) {
  const headers = [
    "Segmento",
    "Organização",
    "Clientes",
    "Códigos T",
    "Churn em",
    "Data de cancelamento",
    "Solicitação de cancelamento",
    "Aviso prévio cumprido",
    "Valor do churn",
    "Contatos",
  ];
  const body = rows.map((row) => [
    row.segment,
    row.organizationName,
    row.clientNames.join("; "),
    row.codes.join("; "),
    row.churnMonthLabel,
    row.cancellationDate,
    row.cancellationRequestedAt || "Não informado",
    row.noticePeriod,
    Number(row.churnValue || 0).toFixed(2).replace(".", ","),
    cancelledReportContactsText(row),
  ]);
  return [headers.join("\t"), ...body.map((row) => row.join("\t"))].join("\n");
}
