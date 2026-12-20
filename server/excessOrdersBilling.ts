import {
  BILLING_ORDER_TYPES,
  BILLING_PLANS,
  billingFileName,
  billingPlanName,
  type BillingFile,
  type BillingLine,
  type BillingOrderType,
  type ExcessBilling,
} from "../shared/excessBilling";
import {
  buildExcessOrdersReport,
  type ReportContract,
  type ReportSnapshot,
} from "./excessOrdersReport";

type ContractItem = {
  code: string;
  type: BillingOrderType | null;
  plan: string;
};
const codeKey = (value: string) => value.trim().toUpperCase();
const unique = <T>(values: T[]) => [...new Set(values)];

function contractItem(contract: ReportContract): ContractItem | null {
  const type =
    contract.group === "Pedido Coleta"
      ? "COLETA"
      : contract.group === "Pedido Full"
        ? "FULL"
        : null;
  if (type === null && contract.product !== "HUB") return null;
  const plan =
    billingPlanName(contract.description) ||
    (type === null ? contract.plan?.trim() : null);
  return plan ? { code: codeKey(contract.code), type, plan } : null;
}

/** Prices do not block the files: they carry quantities only. */
const isPriceIssue = (issue: string) => /tarifa|preço unitário/i.test(issue);

/**
 * One line per client and order type. TotvsCode and plan come from the active
 * excess item ("COLETA BUSINESS - EXCEDENTE"), which is what gets billed.
 * Anything that cannot be resolved is reported, never dropped or guessed.
 */
export function buildExcessBilling(
  snapshot: ReportSnapshot,
  month: string
): ExcessBilling {
  const rows = buildExcessOrdersReport(snapshot, month, "coleta-first");
  const itemsByCode = new Map<string, ContractItem[]>();
  for (const contract of snapshot.contracts) {
    const item = contractItem(contract);
    if (item)
      itemsByCode.set(item.code, [...(itemsByCode.get(item.code) || []), item]);
  }
  const nameByCode = new Map<string, string>();
  for (const link of snapshot.links) {
    const name = link.legalName?.trim() || link.clientName?.trim();
    if (link.code?.trim() && name) nameByCode.set(codeKey(link.code), name);
  }

  const result: ExcessBilling = {
    month,
    files: [],
    pending: [],
    conflicts: [],
    notCalculated: [],
  };
  const resolved: Array<
    BillingLine & { plan: string; type: BillingOrderType }
  > = [];

  for (const row of rows) {
    const { organizationName, codes } = row;
    const items = codes.flatMap(code => itemsByCode.get(code) || []);
    const consumption = (row.collectionOrders ?? 0) + (row.fullOrders ?? 0);
    if (row.totalExcess === null && (items.length || consumption > 0))
      result.notCalculated.push({
        organizationName,
        codes,
        collectionOrders: row.collectionOrders,
        fullOrders: row.fullOrders,
        reason: row.issues.filter(issue => !isPriceIssue(issue)).join("; "),
      });

    const orderItems = items.filter(item => item.type !== null);
    // User-approved: without a Full item in the contract, Full excess is billed
    // together with Coleta, at the Coleta tariff the report already applies.
    const fullIncluded = items.some(item => item.type === "FULL")
      ? 0
      : (row.fullExcess ?? 0);
    const quantities = {
      COLETA: (row.collectionExcess ?? 0) + fullIncluded,
      FULL: (row.fullExcess ?? 0) - fullIncluded,
    };
    const entries = BILLING_ORDER_TYPES.flatMap(type => {
      const quantity = quantities[type];
      if (quantity <= 0) return [];
      const own = items.filter(item => item.type === type);
      const source = own.length ? own : orderItems.length ? orderItems : items;
      return [{ type, quantity, source, missingContractItem: !own.length }];
    });
    const plans = unique(
      entries.flatMap(entry => entry.source.map(item => item.plan))
    ).sort();
    if (plans.length > 1) {
      result.conflicts.push({
        organizationName,
        codes: unique(
          entries.flatMap(entry => entry.source.map(item => item.code))
        ),
        reason: `Cliente em mais de um plano: ${plans.join(", ")}`,
      });
      continue;
    }
    for (const { type, quantity, source, missingContractItem } of entries) {
      const lineCodes = unique(source.map(item => item.code));
      const [code] = lineCodes;
      const clientName = code && nameByCode.get(code);
      const reason = !codes.length
        ? "Sem TotvsCode cadastrado"
        : !plans.length
          ? "Sem plano HUB nos contratos ativos"
          : lineCodes.length > 1
            ? `Mais de um TotvsCode com item de excedente: ${lineCodes.join(", ")}`
            : !/^[A-Z0-9]{6}$/.test(code)
              ? `TotvsCode fora do padrão de 6 caracteres: ${code}`
              : !clientName
                ? `Cliente ${code} sem nome cadastrado`
                : null;
      if (reason) {
        result.pending.push({
          organizationName,
          codes,
          type,
          quantity,
          reason,
        });
        continue;
      }
      resolved.push({
        organizationId: row.organizationId,
        organizationName,
        code,
        clientName: clientName!,
        periodStart: row.periodStart,
        periodEnd: row.periodEnd,
        quantity,
        fullIncluded: type === "COLETA" ? fullIncluded : 0,
        missingContractItem,
        plan: plans[0],
        type,
      });
    }
  }

  // The same TotvsCode linked to two organizations would bill the client twice.
  for (const code of unique(resolved.map(line => line.code))) {
    const owners = new Map(
      resolved
        .filter(line => line.code === code)
        .map(line => [line.organizationId, line.organizationName])
    );
    if (owners.size > 1)
      result.conflicts.push({
        organizationName: [...owners.values()].join("; "),
        codes: [code],
        reason: "Mesmo TotvsCode em mais de uma organização",
      });
  }

  for (const plan of unique([
    ...BILLING_PLANS,
    ...resolved.map(line => line.plan).sort(),
  ]))
    for (const type of BILLING_ORDER_TYPES) {
      const lines: BillingLine[] = resolved
        .filter(line => line.plan === plan && line.type === type)
        .map(({ plan: _plan, type: _type, ...line }) => line)
        .sort((a, b) => a.clientName.localeCompare(b.clientName, "pt-BR"));
      const file: BillingFile = {
        plan,
        type,
        fileName: billingFileName(plan, type),
        total: lines.reduce((sum, line) => sum + line.quantity, 0),
        lines,
      };
      result.files.push(file);
    }
  return result;
}
