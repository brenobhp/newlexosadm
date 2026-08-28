import { sql } from "drizzle-orm";
import {
  buildCompetenciaEfetivaSQL,
  buildDuplicateExclusionSQL,
  getDb,
  getExcecoesCompetenciaSet,
} from "./db";

export type BillingSegment = "HUB" | "ERP";
export type BillingCellKind =
  | "before"
  | "active"
  | "bonus"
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
  status: string | null;
  signedAt: string | Date | null;
  cancelledAt: string | Date | null;
  situationAt?: string | Date | null;
  noticeMonths: string | null;
  noticeStart: string | null;
  noticeEnd: string | null;
  bonusStart?: string | Date | null;
  bonusEnd?: string | Date | null;
  billingDueAt?: string | Date | null;
};

export type BillingMatrixCell = BillingActivity & {
  kind: BillingCellKind;
  label: string;
  reason: string;
};

export type BillingMatrixRow = {
  id: string;
  name: string;
  tenantId: string | null;
  codes: string[];
  clientNames: string[];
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

function contractNoticeRange(contract: ParentContractPeriod): { start: number | null; end: number | null } {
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

function parentStateAtMonth(contracts: ParentContractPeriod[], monthIndex: number) {
  const started = contracts.filter((contract) => {
    const signed = monthKeyToIndex(contract.signedAt);
    return signed === null || signed <= monthIndex;
  });
  if (started.length === 0) return { inNotice: false, clearlyEnded: false, inBonus: false, bonusReason: "" };

  const inNotice = started.some((contract) => {
    if (!normalizeStatus(contract.status).includes("CANCEL")) return false;
    const range = contractNoticeRange(contract);
    return range.start !== null && range.end !== null && monthIndex >= range.start && monthIndex <= range.end;
  });

  const clearlyEnded = started.every((contract) => {
    if (!normalizeStatus(contract.status).includes("CANCEL")) return false;
    const { end } = contractNoticeRange(contract);
    return end !== null && monthIndex > end;
  });

  const bonusContract = started.find((contract) => {
    const start = monthKeyToIndex(contract.bonusStart);
    const due = monthKeyToIndex(contract.billingDueAt);
    let end = monthKeyToIndex(contract.bonusEnd);
    if (end === null && due !== null) end = due - 1;
    if (start === null || end === null) return false;
    return monthIndex >= start && monthIndex <= end;
  });

  const bonusReason = bonusContract
    ? `Bonificação contratual de ${displayDate(bonusContract.bonusStart)} a ${displayDate(bonusContract.bonusEnd)}${bonusContract.billingDueAt ? `; primeiro vencimento em ${displayDate(bonusContract.billingDueAt)}` : ""}.`
    : "";

  return { inNotice, clearlyEnded, inBonus: Boolean(bonusContract), bonusReason };
}

function sourceLabel(activity: BillingActivity): string {
  if (activity.faturamento > 0 && activity.receita > 0) return "Faturamento + receita contábil";
  if (activity.faturamento > 0) return "Faturamento";
  return "Receita contábil";
}

export function classifyBillingTimeline(
  activity: BillingActivity[],
  parentContracts: ParentContractPeriod[],
  monthIndexes: number[],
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

  return result.map((cell, index) => {
    const parentState = parentStateAtMonth(parentContracts, monthIndexes[index]);
    if (parentState.inNotice) {
      return {
        ...cell,
        kind: "notice",
        label: "Aviso prévio",
        reason: cell.faturamento > 0
          ? "Contrato-pai em aviso prévio; faturamento mantido."
          : "Contrato-pai em aviso prévio.",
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
    if (parentState.inBonus) {
      return {
        ...cell,
        kind: "bonus",
        label: "Bonificação",
        reason: parentState.bonusReason || "Mês coberto por bonificação contratual.",
      };
    }
    return cell;
  });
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
      ct.status_contrato,
      ct.data_assinatura_item,
      ct.data_cancelamento,
      ct.data_situacao,
      ct.periodo_aviso_previo,
      ct.inicio_aviso_previo,
      ct.fim_aviso_previo,
      ct.inicio_bonificacao,
      ct.fim_bonificacao,
      ct.data_vencimento_item
    FROM contratos ct
    INNER JOIN planos p ON p.codigo_produto = ct.codigo_produto
      AND UPPER(p.produto) = ${segment}
      AND p.contrato_pai = 1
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

  const clientsResult = await db.execute(sql`
    SELECT codigo_t, COALESCE(NULLIF(TRIM(nome_fantasia), ''), NULLIF(TRIM(nome), ''), codigo_t) AS cliente
    FROM clientes
  `);

  const billingRows = ((billingResult as any)[0] || []) as any[];
  const revenueRows = ((revenueResult as any)[0] || []) as any[];
  const contractRows = ((contractsResult as any)[0] || []) as any[];
  const clientRows = ((clientsResult as any)[0] || []) as any[];

  const monthIndexes = new Set<number>();
  for (const row of billingRows) {
    const index = monthKeyToIndex(row.competencia);
    if (index !== null) monthIndexes.add(index);
  }
  for (const row of revenueRows) {
    const index = monthKeyToIndex(monthFromRevenue(row.mes, row.ano));
    if (index !== null) monthIndexes.add(index);
  }

  const firstMonth = 2026 * 12;
  const lastMonth = Math.max(firstMonth, ...monthIndexes);
  const months = Array.from({ length: lastMonth - firstMonth + 1 }, (_, offset) => {
    const index = firstMonth + offset;
    return { key: monthIndexToKey(index), label: monthIndexToLabel(index), index };
  });
  const monthPosition = new Map(months.map((month, index) => [month.key, index]));

  const clientNames = new Map(clientRows.map((row) => [toText(row.codigo_t), toText(row.cliente)]));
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

  const contractsByCode = new Map<string, ParentContractPeriod[]>();
  for (const row of contractRows) {
    const code = toText(row.codigo_t);
    if (!contractsByCode.has(code)) contractsByCode.set(code, []);
    contractsByCode.get(code)!.push({
      status: row.status_contrato,
      signedAt: row.data_assinatura_item,
      cancelledAt: row.data_cancelamento,
      situationAt: row.data_situacao,
      noticeMonths: row.periodo_aviso_previo,
      noticeStart: row.inicio_aviso_previo,
      noticeEnd: row.fim_aviso_previo,
      bonusStart: row.inicio_bonificacao,
      bonusEnd: row.fim_bonificacao,
      billingDueAt: row.data_vencimento_item,
    });
  }

  const rows: BillingMatrixRow[] = [];
  if (segment === "HUB") {
    const organizationRows = (((organizationsResult as any)?.[0]) || []) as any[];
    for (const organization of organizationRows) {
      const codes = toText(organization.codigos_t).split(";").map((value) => value.trim()).filter(Boolean);
      const hasActivity = codes.some((code) => codeActivity.has(code) || contractsByCode.has(code));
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
      rows.push({
        id: toText(organization.organizacao_id),
        name: toText(organization.organizacao) || toText(organization.organizacao_id),
        tenantId: toText(organization.tenant_id) || null,
        codes,
        clientNames: toText(organization.clientes).split(";").map((value) => value.trim()).filter(Boolean),
        cells: classifyBillingTimeline(activity, parentContracts, months.map((month) => month.index)),
      });
    }
  } else {
    const allCodes = new Set([...codeActivity.keys(), ...contractsByCode.keys()]);
    for (const code of allCodes) {
      const activity = codeActivity.get(code) || months.map(() => ({ faturamento: 0, receita: 0 }));
      rows.push({
        id: code,
        name: clientNames.get(code) || code,
        tenantId: null,
        codes: [code],
        clientNames: [clientNames.get(code) || code],
        cells: classifyBillingTimeline(activity, contractsByCode.get(code) || [], months.map((month) => month.index)),
      });
    }
  }

  rows.sort((left, right) => left.name.localeCompare(right.name, "pt-BR"));
  return { segment, months: months.map(({ key, label }) => ({ key, label })), rows };
}
