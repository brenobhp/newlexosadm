import { describe, expect, it } from "vitest";
import { buildCancelledClientsReportRows } from "./cancelledClientsReport";

function row(overrides: Record<string, unknown>) {
  return {
    id: "entity",
    name: "Entity",
    tenantId: null,
    codes: ["T1"],
    clientNames: ["Cliente 1"],
    contractedMonths: [],
    cancelledMonths: [],
    cancellationRequestMonths: [],
    billingStartedMonth: "01/2026",
    analyticsActiveMonths: [],
    analyticsActiveMonthsWithoutGmv: [],
    gmvActiveMonths: [],
    contractValues: [1000, 0, 0],
    cells: [
      { kind: "active", label: "Ativo", reason: "Faturamento", faturamento: 1000, receita: 0 },
      { kind: "churn", label: "Churn", reason: "Cancelado", faturamento: 0, receita: 0 },
      { kind: "churn", label: "Churn", reason: "Cancelado", faturamento: 0, receita: 0 },
    ],
    ...overrides,
  } as any;
}

describe("cancelled clients report", () => {
  const months = [
    { key: "01/2026", label: "JAN/2026" },
    { key: "02/2026", label: "FEV/2026" },
    { key: "03/2026", label: "MAR/2026" },
  ];

  it("uses the matrix churn month, previous MRR and associated contacts", () => {
    const hub = row({
      id: "ORG-1",
      name: "Organização HUB",
      codes: ["T1", "T2"],
      clientNames: ["Cliente 1", "Cliente 2"],
      cancelledMonths: ["02/2026"],
    });
    const erp = row({
      id: "T3",
      name: "Cliente ERP",
      codes: ["T3"],
      clientNames: ["Cliente ERP"],
      cancelledMonths: ["03/2026"],
      contractValues: [500, 500, 0],
      cells: [
        { kind: "active", label: "Ativo", reason: "Faturamento", faturamento: 500, receita: 0 },
        { kind: "active", label: "Ativo", reason: "Faturamento", faturamento: 500, receita: 0 },
        { kind: "churn", label: "Churn", reason: "Cancelado", faturamento: 0, receita: 0 },
      ],
    });
    const contracts = new Map<string, any[]>([
      ["T1", [{ code: "T1", segment: "HUB", status: "CANCELADO", isParent: true, signedAt: "2025-01-01", cancelledAt: "2026-01-10", noticeMonths: "1 mês", noticeStart: "2026-01-10", noticeEnd: "2026-02-05", replacementStart: null }]],
      ["T3", [{ code: "T3", segment: "ERP", status: "CANCELADO", isParent: true, signedAt: "2025-01-01", cancelledAt: "2026-02-01", noticeMonths: "1 mês", noticeStart: "2026-02-01", noticeEnd: "2026-03-02", replacementStart: null }]],
    ]);
    const contacts = new Map([
      ["T1", [{ code: "T1", name: "Ana", email: "ana@example.com", phone: "11999999999" }]],
      ["T2", [{ code: "T2", name: "Bruno", email: "bruno@example.com", phone: "" }]],
    ]);
    const organizations = new Map([["T3", ["Organização ERP"]]]);

    const result = buildCancelledClientsReportRows(
      { hub: { months, rows: [hub] }, erp: { months, rows: [erp] } },
      contracts,
      contacts,
      organizations,
    );

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      segment: "ERP",
      organizationName: "Organização ERP",
      churnMonth: "03/2026",
      cancellationDate: "02/03/2026",
      churnValue: 500,
    });
    expect(result[1]).toMatchObject({
      segment: "HUB",
      organizationName: "Organização HUB",
      churnMonth: "02/2026",
      cancellationDate: "05/02/2026",
      churnValue: 1000,
      noticePeriod: "10/01/2026 a 05/02/2026 (1 mês)",
    });
    expect(result[1].contacts.map((contact) => contact.name)).toEqual(["Ana", "Bruno"]);
  });

  it("includes churn inferred by the matrix and excludes entities without a first churn transition", () => {
    const result = buildCancelledClientsReportRows(
      {
        hub: { months, rows: [row({ cancelledMonths: [] })] },
        erp: {
          months,
          rows: [row({
            cancelledMonths: [],
            cells: [
              { kind: "active", label: "Ativo", reason: "Faturamento", faturamento: 100, receita: 0 },
              { kind: "active", label: "Ativo", reason: "Faturamento", faturamento: 100, receita: 0 },
              { kind: "active", label: "Ativo", reason: "Faturamento", faturamento: 100, receita: 0 },
            ],
          })],
        },
      },
      new Map(),
      new Map(),
      new Map(),
    );
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ segment: "HUB", churnMonth: "02/2026", cancellationDate: "01/02/2026", noticePeriod: "Não informado" });
  });
});
