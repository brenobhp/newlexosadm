import { describe, expect, it } from "vitest";
import { buildCancelledReportTsv, matchesCancelledReportFilters, type CancelledReportFilterRow } from "../shared/cancelledClientsReport";

const row: CancelledReportFilterRow = {
  segment: "HUB",
  organizationName: "Loja Exemplo",
  clientNames: ["Cliente Financeiro"],
  codes: ["TDCL01", "TFEX02"],
  churnMonth: "03/2026",
  churnMonthLabel: "MAR/2026",
  cancellationDate: "02/03/2026",
  cancellationRequestedAt: "15/01/2026",
  noticePeriod: "15/01/2026 a 02/03/2026 (1 mês)",
  churnValue: 1234.56,
  contacts: [{ code: "TDCL01", name: "Ana", email: "ana@example.com", phone: "11999999999" }],
};

describe("cancelled clients report filters and copy", () => {
  it("filters by month, segment, organization, client and code", () => {
    expect(matchesCancelledReportFilters(row, { month: "03/2026", segment: "HUB", search: "loja" })).toBe(true);
    expect(matchesCancelledReportFilters(row, { month: "03/2026", segment: "HUB", search: "financeiro" })).toBe(true);
    expect(matchesCancelledReportFilters(row, { month: "03/2026", segment: "HUB", search: "tfex02" })).toBe(true);
    expect(matchesCancelledReportFilters(row, { month: "02/2026", segment: "HUB", search: "" })).toBe(false);
    expect(matchesCancelledReportFilters(row, { month: "03/2026", segment: "ERP", search: "" })).toBe(false);
  });

  it("builds Google Sheets TSV with contact and decimal comma", () => {
    const tsv = buildCancelledReportTsv([row]);
    expect(tsv.split("\n")).toHaveLength(2);
    expect(tsv).toContain("Organização\tClientes\tCódigos T");
    expect(tsv).toContain("TDCL01; TFEX02");
    expect(tsv).toContain("1234,56");
    expect(tsv).toContain("Ana — 11999999999 · ana@example.com");
  });
});
