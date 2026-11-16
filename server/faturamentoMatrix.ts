import { sql } from "drizzle-orm";
import {
  buildCompetenciaEfetivaSQL,
  buildDuplicateExclusionSQL,
  getDb,
  getExcecoesCompetenciaSet,
  getReleasedCompetenceKeys,
} from "./db";
import { annotateContractContinuity } from "../shared/contractContinuity";
import { isAnalyticsActiveCell } from "../shared/analyticsActivity";
import { competenciaBrToKey, competenciaMesAnoToKey } from "../shared/competenciaPublicacao";

export type BillingSegment = "HUB" | "ERP";
export type BillingCellKind =
  | "before"
  | "contracted_no_billing"
  | "active"
  | "bonus"
  | "bonus_notice"
  | "exemption"
  | "notice"
  | "observation"
  | "churn"
  | "residual"
  | "reactivated";

export type BillingActivity = {
  faturamento: number;
  receita: number;
};

export type ParentContractPeriod = {
  contractNumber?: string | null;
  segment?: string | null;
  status: string | null;
  cancellationStatus?: string | null;
  isParent?: boolean;
  contractValue?: number | string | null;
  signedAt: string | Date | null;
  cancelledAt: string | Date | null;
  situationAt?: string | Date | null;
  noticeMonths: string | null;
  noticeStart: string | null;
  noticeEnd: string | null;
  bonusStart?: string | Date | null;
  bonusEnd?: string | Date | null;
  billingDueAt?: string | Date | null;
  replacementStart?: number | null;
};

export type BillingMatrixCell = BillingActivity & {
  kind: BillingCellKind;
  label: string;
  reason: string;
  billingStarted?: boolean;
  futureBillingMonth?: string;
  futureBillingMonthLabel?: string;
  futureBillingAmount?: number;
  futureBillingReason?: string;
};

export type BillingMatrixRow = {
  id: string;
  name: string;
  tenantId: string | null;
  codes: string[];
  clientNames: string[];
  contractedMonths: string[];
  cancelledMonths: string[];
  cancellationRequestMonths: string[];
  noticeStartedMonths?: string[];
  billingStartedMonth: string | null;
  analyticsActiveMonths: string[];
  analyticsActiveMonthsWithoutGmv: string[];
  gmvActiveMonths: string[];
  contractValues: number[];
  cells: BillingMatrixCell[];
};

const MONTH_NAMES = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toText(value: unknown): string {
  if (Buffer.isBuffer(value)) return value.toString("utf8");
  return String(value ?? "").trim();
}

export function monthKeyToIndex(value: unknown): number | null {
  if (!value) return null;
  if (value instanceof Date) return value.getUTCFullYear() * 12 + value.getUTCMonth();
  const text = toText(value);
  let match = text.match(/^(\d{2})\/(\d{4})$/);
  if (match) return Number(match[2]) * 12 + Number(match[1]) - 1;
  match = text.match(/^(\d{4})-(\d{2})/);
  if (match) return Number(match[1]) * 12 + Number(match[2]) - 1;
  match = text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (match) return Number(match[3]) * 12 + Number(match[2]) - 1;
  return null;
}

function monthIndexToKey(index: number): string {
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${String(month).padStart(2, "0")}/${year}`;
}

function monthIndexToLabel(index: number): string {
  const year = Math.floor(index / 12);
  const month = index % 12;
  return `${MONTH_NAMES[month]}/${year}`;
}

function normalizeStatus(value: string | null): string {
  return toText(value).toUpperCase();
}

function displayDate(value: string | Date | null | undefined): string {
  if (value instanceof Date) {
    return `${String(value.getUTCDate()).padStart(2, "0")}/${String(value.getUTCMonth() + 1).padStart(2, "0")}/${value.getUTCFullYear()}`;
  }
  const text = toText(value);
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : text;
}

export function contractNoticeRange(contract: ParentContractPeriod): { start: number | null; end: number | null } {
  const cancelled = monthKeyToIndex(contract.cancelledAt) ?? monthKeyToIndex(contract.situationAt);
  let start = monthKeyToIndex(contract.noticeStart);
  let end = monthKeyToIndex(contract.noticeEnd);
  const noticeMonths = Number.parseInt(toText(contract.noticeMonths).match(/\d+/)?.[0] || "0", 10);

  if (end === null && start !== null && noticeMonths > 0) end = start + noticeMonths;
  if (end === null) end = cancelled;
  if (start === null && end !== null && noticeMonths > 0) start = end - noticeMonths;
  if (start === null) start = cancelled;
  return { start, end };
}

export function contractHasCancellation(contract: ParentContractPeriod): boolean {
  if (contract.replacementStart !== null && contract.replacementStart !== undefined) return false;
  const status = normalizeStatus(contract.status);
  const cancellationStatus = normalizeStatus(contract.cancellationStatus ?? null);
  if (cancellationStatus === "CANCELADO" && !status.includes("CANCEL")) return false;
  return status.includes("CANCEL") || cancellationStatus.includes("PROGRAM") || cancellationStatus.includes("CANCEL");
}

export function contractValueAtMonth(contracts: ParentContractPeriod[], monthIndex: number): number {
  return contracts.reduce((total, contract) => {
    const status = normalizeStatus(contract.status);
    if (status.includes("TROC") || status.includes("SUBSTIT")) return total;
    const signedIndex = monthKeyToIndex(contract.signedAt);
    const bonusStartIndex = monthKeyToIndex(contract.bonusStart);
    const effectiveStart = signedIndex === null
      ? bonusStartIndex
      : bonusStartIndex === null
        ? signedIndex
        : Math.min(signedIndex, bonusStartIndex);
    if (effectiveStart !== null && effectiveStart > monthIndex) return total;
    if (contract.replacementStart !== null && contract.replacementStart !== undefined && monthIndex >= contract.replacementStart) return total;
    if (contractHasCancellation(contract)) {
      const { end } = contractNoticeRange(contract);
      if (end !== null && monthIndex > end) return total;
    }
    return total + toNumber(contract.contractValue);
  }, 0);
}

function parentStateAtMonth(contracts: ParentContractPeriod[], monthIndex: number) {
  const parentCandidates = contracts.some((contract) => contract.isParent)
    ? contracts.filter((contract) => contract.isParent)
    : contracts;
  const hasStartedContract = parentCandidates.some((contract) => {
    const signed = monthKeyToIndex(contract.signedAt);
    return signed === null || signed <= monthIndex;
  });
  const hasFutureContract = parentCandidates.some((contract) => {
    const signed = monthKeyToIndex(contract.signedAt);
    return signed !== null && signed > monthIndex;
  });
  const started = contracts.filter((contract) => {
    const signed = monthKeyToIndex(contract.signedAt);
    return signed === null || signed <= monthIndex;
  });
  if (started.length === 0) {
    return {
      inNotice: false,
      noticeFinalMonth: false,
      clearlyEnded: false,
      inBonus: false,
      partialBonus: false,
      bonusReason: "",
      noticeReason: "",
      hasStartedContract,
      hasFutureContract,
      hasAnyContract: parentCandidates.length > 0,
    };
  }

  const parents = started.some((contract) => contract.isParent)
    ? started.filter((contract) => contract.isParent)
    : started;
  const noticeContract = parents.find((contract) => {
    if (!contractHasCancellation(contract)) return false;
    const range = contractNoticeRange(contract);
    return range.start !== null && range.end !== null && monthIndex >= range.start && monthIndex <= range.end;
  });
  const inNotice = Boolean(noticeContract);
  const noticeFinalMonth = inNotice && parents.every((contract) => {
    if (!contractHasCancellation(contract)) return false;
    const { end } = contractNoticeRange(contract);
    return end !== null && end <= monthIndex;
  });

  const clearlyEnded = parents.every((contract) => {
    if (!contractHasCancellation(contract)) return false;
    const { end } = contractNoticeRange(contract);
    return end !== null && monthIndex > end;
  });

  const bonusContracts = started.filter((contract) => {
    const start = monthKeyToIndex(contract.bonusStart);
    const due = monthKeyToIndex(contract.billingDueAt);
    let end = monthKeyToIndex(contract.bonusEnd);
    if (end === null && due !== null) end = due - 1;
    if (start === null || end === null) return false;
    return monthIndex >= start && monthIndex <= end;
  });
  const bonusContract = bonusContracts[0];
  const partialBonus = bonusContracts.length > 0 && bonusContracts.length < started.length;
  const bonusReason = bonusContract
    ? `${partialBonus ? `Bonificação parcial (${bonusContracts.length}/${started.length} itens)` : "Bonificação contratual"} de ${displayDate(bonusContract.bonusStart)} a ${displayDate(bonusContract.bonusEnd)}${bonusContract.billingDueAt ? `; primeiro vencimento em ${displayDate(bonusContract.billingDueAt)}` : ""}.`
    : "";
  const noticeReason = noticeContract
    ? `${normalizeStatus(noticeContract.cancellationStatus ?? null).includes("PROGRAM") ? "Cancelamento programado" : "Cancelamento"}${noticeContract.cancelledAt ? ` em ${displayDate(noticeContract.cancelledAt)}` : ""}${noticeContract.noticeEnd ? `; aviso prévio até ${displayDate(noticeContract.noticeEnd)}` : ""}.`
    : "";

  return {
    inNotice,
    noticeFinalMonth,
    clearlyEnded,
    inBonus: Boolean(bonusContract),
    partialBonus,
    bonusReason,
    noticeReason,
    hasStartedContract,
    hasFutureContract,
    hasAnyContract: parentCandidates.length > 0,
  };
}

function futureBillingProjection(contracts: ParentContractPeriod[], monthIndex: number) {
  const parentCandidates = contracts.some((contract) => contract.isParent)
    ? contracts.filter((contract) => contract.isParent)
    : contracts;
  const liveParents = parentCandidates.filter((contract) => {
    const status = normalizeStatus(contract.status);
    const signed = monthKeyToIndex(contract.signedAt);
    if (status.includes("TROC") || status.includes("SUBSTIT") || status.includes("CANCEL")) return false;
    if (signed !== null && signed > monthIndex) return false;
    if (contractHasCancellation(contract)) return false;
    return true;
  });
  if (liveParents.length === 0) return null;

  const withinProjectionWindow = (candidate: number | null) => (
    candidate !== null && candidate > monthIndex && candidate - monthIndex <= 24
  );
  const dueContract = liveParents
    .map((contract) => ({ contract, index: monthKeyToIndex(contract.billingDueAt) }))
    .filter(({ index }) => withinProjectionWindow(index))
    .sort((left, right) => left.index! - right.index!)[0];

  let projectedMonth = dueContract?.index ?? null;
  let source: "due" | "bonus_end" | "new_contract" = "due";
  let sourceContract = dueContract?.contract ?? null;

  if (projectedMonth === null) {
    const bonusContract = liveParents
      .map((contract) => ({
        contract,
        start: monthKeyToIndex(contract.bonusStart),
        end: monthKeyToIndex(contract.bonusEnd),
      }))
      .filter(({ start, end }) => start !== null && end !== null && monthIndex >= start && monthIndex <= end && withinProjectionWindow(end + 1))
      .sort((left, right) => left.end! - right.end!)[0];
    if (bonusContract) {
      projectedMonth = bonusContract.end! + 1;
      source = "bonus_end";
      sourceContract = bonusContract.contract;
    }
  }

  if (projectedMonth === null) {
    const newContract = liveParents.find((contract) => monthKeyToIndex(contract.signedAt) === monthIndex);
    if (newContract) {
      projectedMonth = monthIndex + 1;
      source = "new_contract";
      sourceContract = newContract;
    }
  }
  if (projectedMonth === null || !sourceContract) return null;

  const amount = contracts
    .filter((contract) => {
      const status = normalizeStatus(contract.status);
      const signed = monthKeyToIndex(contract.signedAt);
      if (status.includes("TROC") || status.includes("SUBSTIT")) return false;
      if (signed !== null && signed > monthIndex) return false;
      if (contract.replacementStart !== null && contract.replacementStart !== undefined && monthIndex >= contract.replacementStart) return false;
      if (!contractHasCancellation(contract)) return true;
      const { end } = contractNoticeRange(contract);
      return end !== null && monthIndex <= end;
    })
    .reduce((sum, contract) => sum + toNumber(contract.contractValue), 0);
  const projectedLabel = monthIndexToLabel(projectedMonth);
  const reason = source === "due"
    ? `Cobrança prevista para ${projectedLabel}; primeiro vencimento em ${displayDate(sourceContract.billingDueAt)}.`
    : source === "bonus_end"
      ? `Cobrança prevista para ${projectedLabel} após o término da bonificação em ${displayDate(sourceContract.bonusEnd)}.`
      : `Cobrança prevista para ${projectedLabel} após a contratação em ${displayDate(sourceContract.signedAt)}.`;

  return {
    month: monthIndexToKey(projectedMonth),
    monthLabel: projectedLabel,
    amount,
    reason,
  };
}

function sourceLabel(activity: BillingActivity): string {
  if (activity.faturamento > 0 && activity.receita > 0) return "Faturamento + receita contábil";
  if (activity.faturamento > 0) return "Faturamento";
  return "Receita contábil";
}

export function billingTimelineMetadata(
  activity: BillingActivity[],
  parentContracts: ParentContractPeriod[],
  monthIndexes: number[],
  knownBillingStartedMonth?: string | null,
) {
  const parentCandidates = parentContracts.some((contract) => contract.isParent)
    ? parentContracts.filter((contract) => contract.isParent)
    : parentContracts;
  const validParents = parentCandidates.filter((contract) => {
    const status = normalizeStatus(contract.status);
    return !status.includes("TROC") && !status.includes("SUBSTIT");
  });
  const uniqueMonths = (values: Array<number | null>) => Array.from(new Set(
    values.filter((value): value is number => value !== null).map(monthIndexToKey),
  )).sort((left, right) => (monthKeyToIndex(left) ?? 0) - (monthKeyToIndex(right) ?? 0));
  const knownBillingStartedIndex = monthKeyToIndex(knownBillingStartedMonth);
  const cancellationRequestMonths = uniqueMonths(validParents
    .filter(contractHasCancellation)
    .map((contract) => monthKeyToIndex(contract.cancelledAt) ?? monthKeyToIndex(contract.situationAt)));
  // Start dates come from contracts, never from the first visible notice cell.
  const noticeStartedMonths = uniqueMonths(validParents
    .filter(contractHasCancellation)
    .map(contractNoticeRange)
    .filter((range) => range.start !== null && range.end !== null && range.start <= range.end)
    .map((range) => range.start));
  const endedParentRanges = validParents.map((contract) => ({
    hasCancellation: contractHasCancellation(contract),
    end: contractNoticeRange(contract).end,
  }));
  const latestNoticeEnd = endedParentRanges.length > 0
    && endedParentRanges.every((range) => range.hasCancellation && range.end !== null)
    ? Math.max(...endedParentRanges.map((range) => range.end!))
    : null;
  const latestNoticePosition = latestNoticeEnd === null ? -1 : monthIndexes.indexOf(latestNoticeEnd);
  const latestNoticeHasNoActivity = latestNoticePosition >= 0
    && activity[latestNoticePosition].faturamento <= 0
    && activity[latestNoticePosition].receita <= 0;
  const effectiveChurnIndex = latestNoticeEnd === null
    ? null
    : latestNoticeEnd + (latestNoticeHasNoActivity ? 0 : 1);
  const cancelledMonths = effectiveChurnIndex === null ? [] : [monthIndexToKey(effectiveChurnIndex)];
  const firstContractedIndex = validParents
    .map((contract) => {
      const signedIndex = monthKeyToIndex(contract.signedAt);
      const bonusStartIndex = monthKeyToIndex(contract.bonusStart);
      if (signedIndex === null) return bonusStartIndex;
      if (bonusStartIndex === null) return signedIndex;
      return Math.min(signedIndex, bonusStartIndex);
    })
    .filter((value): value is number => value !== null)
    .sort((left, right) => left - right)[0] ?? null;
  const contractedMonths = firstContractedIndex !== null
    && (knownBillingStartedIndex === null || knownBillingStartedIndex >= firstContractedIndex)
    ? [monthIndexToKey(firstContractedIndex)]
    : [];
  const detectedBillingStartedPosition = activity.findIndex((item) => item.faturamento > 0);
  const detectedBillingStartedIndex = detectedBillingStartedPosition >= 0
    ? monthIndexes[detectedBillingStartedPosition]
    : null;
  const signedInKnownStartMonth = knownBillingStartedIndex !== null && validParents.some(
    (contract) => monthKeyToIndex(contract.signedAt) === knownBillingStartedIndex,
  );
  const boundaryStartUnconfirmed = knownBillingStartedIndex !== null
    && knownBillingStartedIndex === monthIndexes[0]
    && !signedInKnownStartMonth;
  const billingStartedIndex = boundaryStartUnconfirmed
    ? null
    : knownBillingStartedIndex ?? detectedBillingStartedIndex;
  const residualOnlyStart = billingStartedIndex !== null
    && effectiveChurnIndex !== null
    && billingStartedIndex >= effectiveChurnIndex;
  const validBillingStartedIndex = residualOnlyStart ? null : billingStartedIndex;
  const billingStartedPosition = validBillingStartedIndex === null
    ? -1
    : monthIndexes.indexOf(validBillingStartedIndex);

  return {
    contractedMonths,
    cancelledMonths,
    cancellationRequestMonths,
    noticeStartedMonths,
    billingStartedMonth: validBillingStartedIndex !== null
      ? monthIndexToKey(validBillingStartedIndex)
      : null,
    billingStartedPosition,
  };
}

export function classifyBillingTimeline(
  activity: BillingActivity[],
  parentContracts: ParentContractPeriod[],
  monthIndexes: number[],
  knownBillingStartedMonth?: string | null,
): BillingMatrixCell[] {
  const activeIndexes = activity
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.faturamento > 0 || item.receita > 0)
    .map(({ index }) => index);

  const result: BillingMatrixCell[] = activity.map((item) => ({
    ...item,
    kind: "before",
    label: "Sem histórico anterior",
    reason: "Nenhuma atividade identificada até este mês.",
  }));

  activeIndexes.forEach((index) => {
    result[index] = {
      ...activity[index],
      kind: "active",
      label: "Ativo",
      reason: sourceLabel(activity[index]),
    };
  });

  for (let position = 0; position < activeIndexes.length - 1; position += 1) {
    const previous = activeIndexes[position];
    const next = activeIndexes[position + 1];
    const gapLength = next - previous - 1;
    if (gapLength <= 0) continue;
    if (gapLength <= 3) {
      for (let index = previous + 1; index < next; index += 1) {
        result[index] = {
          ...activity[index],
          kind: "exemption",
          label: "Isenção",
          reason: `Retorno identificado após ${gapLength} ${gapLength === 1 ? "mês" : "meses"} sem atividade.`,
        };
      }
    } else {
      for (let index = previous + 1; index < next; index += 1) {
        result[index] = {
          ...activity[index],
          kind: "churn",
          label: index === previous + 1 ? "Churn confirmado" : "Inativo pós-churn",
          reason: "Mais de 3 meses consecutivos sem faturamento ou receita contábil.",
        };
      }
      result[next] = {
        ...activity[next],
        kind: "reactivated",
        label: "Reativado",
        reason: sourceLabel(activity[next]),
      };
    }
  }

  if (activeIndexes.length > 0) {
    const lastActive = activeIndexes.at(-1)!;
    const trailingGap = activity.length - lastActive - 1;
    for (let index = lastActive + 1; index < activity.length; index += 1) {
      const confirmedByWindow = trailingGap > 3;
      result[index] = {
        ...activity[index],
        kind: confirmedByWindow ? "churn" : "observation",
        label: confirmedByWindow ? (index === lastActive + 1 ? "Churn confirmado" : "Inativo pós-churn") : "Em observação",
        reason: confirmedByWindow
          ? "Mais de 3 meses consecutivos sem faturamento ou receita contábil."
          : "Ainda dentro da janela de 3 meses sem atividade.",
      };
    }
  }

  const classified: BillingMatrixCell[] = result.map((cell, index): BillingMatrixCell => {
    const parentState = parentStateAtMonth(parentContracts, monthIndexes[index]);
    if (parentState.noticeFinalMonth && cell.faturamento <= 0 && cell.receita <= 0) {
      return {
        ...cell,
        kind: "churn",
        label: "Churn confirmado",
        reason: `${parentState.noticeReason} Último mês do aviso prévio sem faturamento ou receita contábil.`.trim(),
      };
    }
    if (parentState.inNotice && parentState.inBonus && cell.faturamento <= 0) {
      return {
        ...cell,
        kind: "bonus_notice",
        label: "Bonificação + aviso prévio",
        reason: `${parentState.noticeReason} ${parentState.bonusReason}`.trim(),
      };
    }
    if (parentState.inNotice) {
      return {
        ...cell,
        kind: "notice",
        label: "Aviso prévio",
        reason: `${parentState.noticeReason}${cell.faturamento > 0 ? " Faturamento mantido." : ""}`.trim(),
      };
    }
    if (parentState.clearlyEnded) {
      const hasResidual = cell.faturamento > 0 || cell.receita > 0;
      return {
        ...cell,
        kind: hasResidual ? "residual" : "churn",
        label: hasResidual ? "Faturamento residual pós-churn" : "Churn confirmado",
        reason: hasResidual
          ? "Contrato-pai cancelado e aviso encerrado, mas ainda existe faturamento ou receita contábil."
          : "Contrato-pai cancelado e período de aviso prévio encerrado.",
      };
    }
    if (parentState.inBonus && cell.faturamento <= 0) {
      return {
        ...cell,
        kind: "bonus",
        label: "Bonificação",
        reason: parentState.bonusReason || "Mês coberto por bonificação contratual.",
      };
    }
    if (cell.faturamento <= 0 && cell.receita <= 0 && !parentState.hasStartedContract && parentState.hasAnyContract) {
      return {
        ...cell,
        kind: "before",
        label: parentState.hasFutureContract ? "Ainda não contratado" : "Sem contrato identificado",
        reason: parentState.hasFutureContract
          ? "Mês anterior à assinatura do contrato-pai."
          : "Nenhum contrato-pai vigente identificado neste mês.",
      };
    }
    if (cell.faturamento <= 0 && cell.receita <= 0 && parentState.hasStartedContract && cell.kind === "before") {
      return {
        ...cell,
        kind: "contracted_no_billing",
        label: "Faturamento não iniciado",
        reason: "Contrato-pai vigente, mas o faturamento ainda não foi iniciado neste mês.",
      };
    }
    return cell;
  });

  const latestIndex = classified.length - 1;
  const latestCell = classified[latestIndex];
  if (latestCell && latestCell.faturamento <= 0 && latestCell.receita <= 0) {
    const projection = futureBillingProjection(parentContracts, monthIndexes[latestIndex]);
    if (projection) {
      classified[latestIndex] = {
        ...latestCell,
        futureBillingMonth: projection.month,
        futureBillingMonthLabel: projection.monthLabel,
        futureBillingAmount: projection.amount,
        futureBillingReason: projection.reason,
      };
    }
  }

  const { billingStartedPosition } = billingTimelineMetadata(activity, parentContracts, monthIndexes, knownBillingStartedMonth);
  if (billingStartedPosition >= 0) {
    classified[billingStartedPosition] = {
      ...classified[billingStartedPosition],
      billingStarted: true,
    };
  }

  return classified;
}

function monthFromRevenue(mes: unknown, ano: unknown): string | null {
  const month = MONTH_NAMES.indexOf(toText(mes).toUpperCase()) + 1;
  const year = Number(ano);
  if (month <= 0 || !Number.isFinite(year)) return null;
  return `${String(month).padStart(2, "0")}/${year}`;
}

export async function getFaturamentoActivityMatrix(segment: BillingSegment) {
  const db = await getDb();
  if (!db) return { segment, months: [], rows: [] as BillingMatrixRow[] };

  const releasedKeys = await getReleasedCompetenceKeys();
  const exceptionSet = await getExcecoesCompetenciaSet();
  const competenciaExpr = buildCompetenciaEfetivaSQL(exceptionSet);
  const duplicateExclusion = buildDuplicateExclusionSQL("tf");

  const billingResult = await db.execute(sql`
    SELECT
      tf.cliente_fatu AS codigo_t,
      ${sql.raw(`(${competenciaExpr})`)} AS competencia,
      SUM(CAST(tf.val_total AS DECIMAL(14,2))) AS faturamento
    FROM totvs_faturamento tf
    INNER JOIN planos p ON p.codigo_produto = tf.produto AND UPPER(p.produto) = ${segment}
    WHERE STR_TO_DATE(CONCAT('01/', ${sql.raw(`(${competenciaExpr})`)}), '%d/%m/%Y') >= '2026-01-01'
      AND ${sql.raw(duplicateExclusion)}
    GROUP BY tf.cliente_fatu, competencia
  `);

  const billingStartResult = await db.execute(sql`
    SELECT
      tf.cliente_fatu AS codigo_t,
      DATE_FORMAT(
        MIN(STR_TO_DATE(CONCAT('01/', ${sql.raw(`(${competenciaExpr})`)}), '%d/%m/%Y')),
        '%m/%Y'
      ) AS inicio_faturamento
    FROM totvs_faturamento tf
    INNER JOIN planos p ON p.codigo_produto = tf.produto AND UPPER(p.produto) = ${segment}
    WHERE ${sql.raw(duplicateExclusion)}
    GROUP BY tf.cliente_fatu
  `);

  const revenueResult = await db.execute(sql`
    SELECT rc.codigo_t, rc.mes, rc.ano, SUM(CAST(rc.valor AS DECIMAL(14,2))) AS receita
    FROM receita_contabil rc
    WHERE rc.ano >= 2026
      AND CAST(rc.valor AS DECIMAL(14,2)) > 0
      AND (
        EXISTS (
          SELECT 1 FROM contratos ct
          INNER JOIN planos p ON p.codigo_produto = ct.codigo_produto
          WHERE ct.codigo_t = rc.codigo_t AND UPPER(p.produto) = ${segment}
        )
        OR EXISTS (
          SELECT 1 FROM totvs_faturamento tf2
          INNER JOIN planos p2 ON p2.codigo_produto = tf2.produto
          WHERE tf2.cliente_fatu = rc.codigo_t AND UPPER(p2.produto) = ${segment}
        )
      )
    GROUP BY rc.codigo_t, rc.mes, rc.ano
  `);

  const contractsResult = await db.execute(sql`
    SELECT
      ct.codigo_t,
      ct.numero_contrato,
      p.contrato_pai,
      p.produto,
      ct.status_contrato,
      ct.status_cancelamento,
      ct.data_assinatura_item,
      ct.data_cancelamento,
      ct.data_situacao,
      ct.periodo_aviso_previo,
      ct.inicio_aviso_previo,
      ct.fim_aviso_previo,
      ct.inicio_bonificacao,
      ct.fim_bonificacao,
      ct.data_vencimento_item
      ,ct.valor_total_contrato
    FROM contratos ct
    INNER JOIN planos p ON p.codigo_produto = ct.codigo_produto
      AND UPPER(p.produto) = ${segment}
    WHERE UPPER(COALESCE(ct.status_contrato, '')) <> 'TROCADO'
  `);

  const organizationsResult = segment === "HUB"
    ? await db.execute(sql`
        SELECT
          o.organizacao_id,
          MAX(o.organizacao) AS organizacao,
          MAX(o.tenant_id) AS tenant_id,
          GROUP_CONCAT(DISTINCT o.codigo_t ORDER BY o.codigo_t SEPARATOR ';') AS codigos_t,
          GROUP_CONCAT(DISTINCT COALESCE(NULLIF(TRIM(c.nome_fantasia), ''), NULLIF(TRIM(c.nome), ''), o.codigo_t) ORDER BY o.codigo_t SEPARATOR ';') AS clientes
        FROM organizacoes o
        LEFT JOIN clientes c ON c.codigo_t = o.codigo_t
        WHERE o.tenant_id IS NOT NULL
          AND o.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
        GROUP BY o.organizacao_id
      `)
    : null;

  const gmvResult = segment === "HUB"
    ? await db.execute(sql`
        SELECT DISTINCT DATE_FORMAT(vd.dia, '%m/%Y') AS periodo, o.organizacao_id
        FROM vendas_diarias vd
        INNER JOIN organizacoes o ON o.tenant_id = vd.tenant_id
        WHERE vd.gmv_total_rateado > 0
          AND o.tenant_id IS NOT NULL
          AND o.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
      `)
    : null;

  const clientsResult = await db.execute(sql`
    SELECT codigo_t, COALESCE(NULLIF(TRIM(nome_fantasia), ''), NULLIF(TRIM(nome), ''), codigo_t) AS cliente
    FROM clientes
  `);

  const billingRows = ((billingResult as any)[0] || []) as any[];
  const billingStartRows = ((billingStartResult as any)[0] || []) as any[];
  const revenueRows = ((revenueResult as any)[0] || []) as any[];
  const contractRows = ((contractsResult as any)[0] || []) as any[];
  const clientRows = ((clientsResult as any)[0] || []) as any[];
  const gmvRows = ((((gmvResult as any)?.[0]) || [])) as any[];

  const monthIndexes = new Set<number>();
  for (const row of billingRows) {
    const key = competenciaBrToKey(row.competencia);
    const index = releasedKeys.has(key || "") ? monthKeyToIndex(row.competencia) : null;
    if (index !== null) monthIndexes.add(index);
  }
  for (const row of revenueRows) {
    const key = competenciaMesAnoToKey(row.mes, row.ano);
    const index = releasedKeys.has(key || "") ? monthKeyToIndex(monthFromRevenue(row.mes, row.ano)) : null;
    if (index !== null) monthIndexes.add(index);
  }
  for (const row of gmvRows) {
    const key = competenciaBrToKey(row.periodo);
    const index = releasedKeys.has(key || "") ? monthKeyToIndex(row.periodo) : null;
    if (index !== null) monthIndexes.add(index);
  }

  const firstMonth = 2026 * 12;
  const lastMonth = Math.max(firstMonth - 1, ...monthIndexes);
  const months = Array.from({ length: lastMonth - firstMonth + 1 }, (_, offset) => {
    const index = firstMonth + offset;
    return { key: monthIndexToKey(index), label: monthIndexToLabel(index), index };
  });
  const monthPosition = new Map(months.map((month, index) => [month.key, index]));

  const clientNames = new Map(clientRows.map((row) => [toText(row.codigo_t), toText(row.cliente)]));
  const billingStartedByCode = new Map(billingStartRows.map((row) => [toText(row.codigo_t), toText(row.inicio_faturamento)]));
  const codeActivity = new Map<string, BillingActivity[]>();
  const ensureActivity = (code: string) => {
    if (!codeActivity.has(code)) {
      codeActivity.set(code, months.map(() => ({ faturamento: 0, receita: 0 })));
    }
    return codeActivity.get(code)!;
  };

  for (const row of billingRows) {
    const code = toText(row.codigo_t);
    const position = monthPosition.get(toText(row.competencia));
    if (!code || position === undefined) continue;
    ensureActivity(code)[position].faturamento += toNumber(row.faturamento);
  }
  for (const row of revenueRows) {
    const code = toText(row.codigo_t);
    const position = monthPosition.get(monthFromRevenue(row.mes, row.ano) || "");
    if (!code || position === undefined) continue;
    ensureActivity(code)[position].receita += toNumber(row.receita);
  }

  const rawContractsByCode = new Map<string, ParentContractPeriod[]>();
  for (const row of contractRows) {
    const code = toText(row.codigo_t);
    if (!rawContractsByCode.has(code)) rawContractsByCode.set(code, []);
    rawContractsByCode.get(code)!.push({
      contractNumber: row.numero_contrato,
      segment: row.produto,
      status: row.status_contrato,
      cancellationStatus: row.status_cancelamento,
      isParent: Number(row.contrato_pai) === 1,
      signedAt: row.data_assinatura_item,
      cancelledAt: row.data_cancelamento,
      situationAt: row.data_situacao,
      noticeMonths: row.periodo_aviso_previo,
      noticeStart: row.inicio_aviso_previo,
      noticeEnd: row.fim_aviso_previo,
      bonusStart: row.inicio_bonificacao,
      bonusEnd: row.fim_bonificacao,
      billingDueAt: row.data_vencimento_item,
      contractValue: row.valor_total_contrato,
    });
  }
  const contractsByCode = new Map<string, ParentContractPeriod[]>();
  for (const [code, records] of rawContractsByCode) {
    const annotated = annotateContractContinuity(records.map((record) => ({
      ...record,
      code,
    })));
    contractsByCode.set(code, annotated.map(({ record, replacementStart }) => ({
      ...record,
      replacementStart,
    })));
  }

  const gmvMonthsByOrganization = new Map<string, Set<string>>();
  for (const row of gmvRows) {
    const organizationId = toText(row.organizacao_id);
    const period = toText(row.periodo);
    if (!organizationId || !period) continue;
    if (!gmvMonthsByOrganization.has(organizationId)) gmvMonthsByOrganization.set(organizationId, new Set());
    gmvMonthsByOrganization.get(organizationId)!.add(period);
  }

  const rows: BillingMatrixRow[] = [];
  if (segment === "HUB") {
    const organizationRows = (((organizationsResult as any)?.[0]) || []) as any[];
    for (const organization of organizationRows) {
      const organizationId = toText(organization.organizacao_id);
      const codes = toText(organization.codigos_t).split(";").map((value) => value.trim()).filter(Boolean);
      const hasActivity = codes.some((code) => codeActivity.has(code) || contractsByCode.has(code))
        || gmvMonthsByOrganization.has(organizationId);
      if (!hasActivity) continue;
      const activity = months.map((_, index) => codes.reduce(
        (total, code) => {
          const item = codeActivity.get(code)?.[index];
          return {
            faturamento: total.faturamento + (item?.faturamento || 0),
            receita: total.receita + (item?.receita || 0),
          };
        },
        { faturamento: 0, receita: 0 },
      ));
      const parentContracts = codes.flatMap((code) => contractsByCode.get(code) || []);
      const organizationBillingStartedIndex = codes
        .map((code) => monthKeyToIndex(billingStartedByCode.get(code)))
        .filter((value): value is number => value !== null)
        .sort((left, right) => left - right)[0] ?? null;
      const organizationBillingStartedMonth = organizationBillingStartedIndex === null
        ? null
        : monthIndexToKey(organizationBillingStartedIndex);
      const metadata = billingTimelineMetadata(activity, parentContracts, months.map((month) => month.index), organizationBillingStartedMonth);
      const cells = classifyBillingTimeline(activity, parentContracts, months.map((month) => month.index), organizationBillingStartedMonth);
      const analyticsActiveMonthsWithoutGmv = months
        .filter((_, index) => isAnalyticsActiveCell(cells[index]))
        .map((month) => month.key);
      const gmvActiveMonths = months
        .filter((month) => gmvMonthsByOrganization.get(organizationId)?.has(month.key))
        .map((month) => month.key);
      rows.push({
        id: organizationId,
        name: toText(organization.organizacao) || organizationId,
        tenantId: toText(organization.tenant_id) || null,
        codes,
        clientNames: toText(organization.clientes).split(";").map((value) => value.trim()).filter(Boolean),
        contractedMonths: metadata.contractedMonths,
        cancelledMonths: metadata.cancelledMonths,
        cancellationRequestMonths: metadata.cancellationRequestMonths,
        noticeStartedMonths: metadata.noticeStartedMonths,
        billingStartedMonth: metadata.billingStartedMonth,
        analyticsActiveMonthsWithoutGmv,
        analyticsActiveMonths: Array.from(new Set([...analyticsActiveMonthsWithoutGmv, ...gmvActiveMonths])),
        gmvActiveMonths,
        contractValues: months.map((month) => contractValueAtMonth(parentContracts, month.index)),
        cells,
      });
    }
  } else {
    const allCodes = new Set([...codeActivity.keys(), ...contractsByCode.keys()]);
    for (const code of allCodes) {
      const activity = codeActivity.get(code) || months.map(() => ({ faturamento: 0, receita: 0 }));
      const parentContracts = contractsByCode.get(code) || [];
      const knownBillingStartedMonth = billingStartedByCode.get(code) || null;
      const metadata = billingTimelineMetadata(activity, parentContracts, months.map((month) => month.index), knownBillingStartedMonth);
      const cells = classifyBillingTimeline(activity, parentContracts, months.map((month) => month.index), knownBillingStartedMonth);
      const analyticsActiveMonths = months
        .filter((_, index) => isAnalyticsActiveCell(cells[index]))
        .map((month) => month.key);
      rows.push({
        id: code,
        name: clientNames.get(code) || code,
        tenantId: null,
        codes: [code],
        clientNames: [clientNames.get(code) || code],
        contractedMonths: metadata.contractedMonths,
        cancelledMonths: metadata.cancelledMonths,
        cancellationRequestMonths: metadata.cancellationRequestMonths,
        noticeStartedMonths: metadata.noticeStartedMonths,
        billingStartedMonth: metadata.billingStartedMonth,
        analyticsActiveMonths,
        analyticsActiveMonthsWithoutGmv: analyticsActiveMonths,
        gmvActiveMonths: [],
        contractValues: months.map((month) => contractValueAtMonth(parentContracts, month.index)),
        cells,
      });
    }
  }

  rows.sort((left, right) => left.name.localeCompare(right.name, "pt-BR"));
  return { segment, months: months.map(({ key, label }) => ({ key, label })), rows };
}
