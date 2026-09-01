import { and, eq, inArray } from "drizzle-orm";
import { contatos, contratos, organizacoes, planos } from "../drizzle/schema";
import { effectiveMrrAtMonth } from "../shared/analyticsActivity";
import { annotateContractContinuity } from "../shared/contractContinuity";
import { getAnalyticsMatrices } from "./analyticsActivity";
import { getDb } from "./db";
import {
  contractHasCancellation,
  contractNoticeRange,
  monthKeyToIndex,
  type BillingMatrixRow,
  type BillingSegment,
  type ParentContractPeriod,
} from "./faturamentoMatrix";

export type CancelledContact = {
  code: string;
  name: string;
  email: string;
  phone: string;
};

export type CancelledClientReportRow = {
  id: string;
  segment: BillingSegment;
  organizationName: string;
  clientNames: string[];
  codes: string[];
  churnMonth: string;
  churnMonthLabel: string;
  cancellationDate: string;
  cancellationRequestedAt: string;
  noticePeriod: string;
  churnValue: number;
  contacts: CancelledContact[];
};

type ReportContract = ParentContractPeriod & { code: string; segment: BillingSegment };
type ReportMatrix = { months: Array<{ key: string; label: string }>; rows: BillingMatrixRow[] };

function unique(values: string[]) {
  return Array.from(new Set(values.filter(Boolean)));
}

function comparableDate(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}-${String(value.getUTCDate()).padStart(2, "0")}`;
  }
  const text = String(value).trim();
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const br = text.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return br ? `${br[3]}-${br[2]}-${br[1]}` : null;
}

function displayDate(value: string | Date | null | undefined) {
  const normalized = comparableDate(value);
  if (!normalized) return "";
  const [year, month, day] = normalized.split("-");
  return `${day}/${month}/${year}`;
}

function minDate(values: Array<string | Date | null | undefined>) {
  const normalized = values.map(comparableDate).filter((value): value is string => Boolean(value)).sort();
  return normalized[0] || null;
}

function maxDate(values: Array<string | Date | null | undefined>) {
  const normalized = values.map(comparableDate).filter((value): value is string => Boolean(value)).sort();
  return normalized.at(-1) || null;
}

function displayComparable(value: string | null) {
  if (!value) return "";
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

function firstDayOfMonth(monthKey: string) {
  const [month, year] = monthKey.split("/");
  return `01/${month}/${year}`;
}

export function matrixChurnMonths(row: BillingMatrixRow, months: Array<{ key: string }>) {
  return months.flatMap((month, position) => {
    if (position <= 0 || row.cells[position]?.kind !== "churn") return [];
    const previousMrr = effectiveMrrAtMonth(row.cells, row.contractValues, position - 1);
    const currentMrr = effectiveMrrAtMonth(row.cells, row.contractValues, position);
    return previousMrr > 0 && currentMrr <= 0 ? [month.key] : [];
  });
}

function noticeDescription(records: ReportContract[]) {
  const start = minDate(records.map((record) => record.noticeStart || record.cancelledAt || record.situationAt));
  const end = maxDate(records.map((record) => record.noticeEnd || record.cancelledAt || record.situationAt));
  const declared = unique(records.map((record) => String(record.noticeMonths || "").trim()));
  const range = start && end
    ? `${displayComparable(start)} a ${displayComparable(end)}`
    : start || end
      ? displayComparable(start || end)
      : "Não informado";
  return declared.length > 0 ? `${range} (${declared.join("; ")})` : range;
}

function effectiveCancellationDate(records: ReportContract[], churnMonth: string) {
  const churnIndex = monthKeyToIndex(churnMonth);
  const latestNoticeEnd = records
    .map((record) => ({ raw: record.noticeEnd || record.cancelledAt || record.situationAt, index: contractNoticeRange(record).end }))
    .filter((item) => item.index !== null)
    .sort((left, right) => (right.index || 0) - (left.index || 0))[0];
  if (latestNoticeEnd?.index === churnIndex) return displayDate(latestNoticeEnd.raw) || firstDayOfMonth(churnMonth);
  return firstDayOfMonth(churnMonth);
}

export function buildCancelledClientsReportRows(
  matrices: { hub: ReportMatrix; erp: ReportMatrix },
  contractsByCode: Map<string, ReportContract[]>,
  contactsByCode: Map<string, CancelledContact[]>,
  organizationsByCode: Map<string, string[]>,
) {
  const minimumMonth = monthKeyToIndex("02/2026")!;
  const result: CancelledClientReportRow[] = [];

  const appendMatrix = (matrix: ReportMatrix, segment: BillingSegment) => {
    for (const row of matrix.rows) {
      for (const churnMonth of matrixChurnMonths(row, matrix.months)) {
        const churnIndex = monthKeyToIndex(churnMonth);
        if (churnIndex === null || churnIndex < minimumMonth) continue;
        const position = matrix.months.findIndex((month) => month.key === churnMonth);
        if (position <= 0) continue;
        const churnValue = effectiveMrrAtMonth(row.cells, row.contractValues, position - 1);
        const entityContracts = row.codes.flatMap((code) => contractsByCode.get(code) || [])
          .filter((contract) => contract.segment === segment && contractHasCancellation(contract) && contract.replacementStart == null);
        const contacts = row.codes.flatMap((code) => contactsByCode.get(code) || []);
        const dedupedContacts = Array.from(new Map(contacts.map((contact) => [
          [contact.code, contact.email, contact.phone, contact.name].join("|"),
          contact,
        ])).values());
        const organizationNames = segment === "HUB"
          ? [row.name]
          : unique(row.codes.flatMap((code) => organizationsByCode.get(code) || []));
        const monthLabel = matrix.months[position]?.label || churnMonth;
        result.push({
          id: `${segment}:${row.id}:${churnMonth}`,
          segment,
          organizationName: organizationNames.join("; ") || "—",
          clientNames: unique(row.clientNames),
          codes: unique(row.codes),
          churnMonth,
          churnMonthLabel: monthLabel,
          cancellationDate: effectiveCancellationDate(entityContracts, churnMonth),
          cancellationRequestedAt: displayComparable(maxDate(entityContracts.map((contract) => contract.cancelledAt || contract.situationAt))),
          noticePeriod: noticeDescription(entityContracts),
          churnValue,
          contacts: dedupedContacts,
        });
      }
    }
  };

  appendMatrix(matrices.hub, "HUB");
  appendMatrix(matrices.erp, "ERP");
  return result.sort((left, right) => {
    const monthDifference = (monthKeyToIndex(right.churnMonth) || 0) - (monthKeyToIndex(left.churnMonth) || 0);
    return monthDifference || left.organizationName.localeCompare(right.organizationName, "pt-BR");
  });
}

export async function getCancelledClientsReport() {
  const db = await getDb();
  if (!db) return { months: [] as Array<{ key: string; label: string }>, rows: [] as CancelledClientReportRow[] };
  const matrices = await getAnalyticsMatrices();
  const candidateRows = [
    ...matrices.hub.rows.filter((row) => matrixChurnMonths(row, matrices.hub.months)
      .some((month) => (monthKeyToIndex(month) || 0) >= monthKeyToIndex("02/2026")!)),
    ...matrices.erp.rows.filter((row) => matrixChurnMonths(row, matrices.erp.months)
      .some((month) => (monthKeyToIndex(month) || 0) >= monthKeyToIndex("02/2026")!)),
  ];
  const codes = unique(candidateRows.flatMap((row) => row.codes));
  if (codes.length === 0) return { months: [], rows: [] };

  const [contractRows, contactRows, organizationRows] = await Promise.all([
    db.select({
      code: contratos.codigoT,
      contractNumber: contratos.numeroContrato,
      segment: planos.produto,
      isParent: planos.contratoPai,
      status: contratos.statusContrato,
      cancellationStatus: contratos.statusCancelamento,
      signedAt: contratos.dataAssinaturaItem,
      cancelledAt: contratos.dataCancelamento,
      situationAt: contratos.dataSituacao,
      noticeMonths: contratos.periodoAvisoPrevio,
      noticeStart: contratos.inicioAvisoPrevio,
      noticeEnd: contratos.fimAvisoPrevio,
      bonusStart: contratos.inicioBonificacao,
      bonusEnd: contratos.fimBonificacao,
      billingDueAt: contratos.dataVencimentoItem,
      contractValue: contratos.valorTotalContrato,
    }).from(contratos)
      .innerJoin(planos, eq(planos.codigoProduto, contratos.codigoProduto))
      .where(and(inArray(contratos.codigoT, codes), eq(planos.contratoPai, true), inArray(planos.produto, ["HUB", "ERP"]))),
    db.select({ code: contatos.codigoT, name: contatos.nome, email: contatos.email, phone: contatos.telefone })
      .from(contatos).where(inArray(contatos.codigoT, codes)),
    db.select({ code: organizacoes.codigoT, name: organizacoes.organizacao })
      .from(organizacoes).where(inArray(organizacoes.codigoT, codes)),
  ]);

  const contractsByCode = new Map<string, ReportContract[]>();
  for (const annotated of annotateContractContinuity(contractRows.map((record) => ({
    ...record,
    segment: String(record.segment || "").toUpperCase() as BillingSegment,
  })))) {
    const record: ReportContract = { ...annotated.record, replacementStart: annotated.replacementStart };
    if (!contractsByCode.has(record.code)) contractsByCode.set(record.code, []);
    contractsByCode.get(record.code)!.push(record);
  }
  const contactsByCode = new Map<string, CancelledContact[]>();
  for (const contact of contactRows) {
    const mapped = {
      code: contact.code,
      name: String(contact.name || ""),
      email: String(contact.email || ""),
      phone: String(contact.phone || ""),
    };
    if (!contactsByCode.has(contact.code)) contactsByCode.set(contact.code, []);
    contactsByCode.get(contact.code)!.push(mapped);
  }
  const organizationsByCode = new Map<string, string[]>();
  for (const organization of organizationRows) {
    if (!organization.code || !organization.name) continue;
    if (!organizationsByCode.has(organization.code)) organizationsByCode.set(organization.code, []);
    organizationsByCode.get(organization.code)!.push(organization.name);
  }

  const rows = buildCancelledClientsReportRows(matrices, contractsByCode, contactsByCode, organizationsByCode);
  const months = Array.from(new Map(rows.map((row) => [row.churnMonth, { key: row.churnMonth, label: row.churnMonthLabel }])).values())
    .sort((left, right) => (monthKeyToIndex(right.key) || 0) - (monthKeyToIndex(left.key) || 0));
  return { months, rows };
}
