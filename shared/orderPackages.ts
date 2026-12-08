import { normalizeClientCode } from "./clientCode";

export const MAX_PACKAGE_ORDERS = 2_147_483_647;
export const MAX_PACKAGE_IMPORT_ROWS = 1_000;
export const MAX_PACKAGE_IMPORT_CHARS = 100_000;
export const MAX_PACKAGE_EXPORT_BATCH_ROWS = 1_000;

export function canManageOrderPackages(
  role: string | undefined | null
): boolean {
  return role === "admin" || role === "contract_admin";
}

export class OrderPackageInputError extends Error {}

export type OrderPackageRecord = {
  id: number;
  organizacaoId: string;
  /** Existing orders field is the Coleta package, including historical versions. */
  orders: number | null;
  previousOrders: number | null;
  fullOrders: number | null;
  previousFullOrders: number | null;
  actorUserId: number;
  actorName: string;
  actorEmail: string | null;
  source: "manual" | "import";
  createdAt: number;
};

export type OrderPackageImportRow = {
  line: number;
  codigoT: string | null;
  organizacaoId: string | null;
  orders: number | null;
  fullOrders: number | null;
  /** Omitted columns preserve the current package; explicit empty cells mean null. */
  ordersProvided: boolean;
  fullOrdersProvided: boolean;
  error: string | null;
};

export type OrderPackagePreviewRow = Omit<OrderPackageImportRow, "error"> & {
  organizationName: string | null;
  previousOrders: number | null;
  previousFullOrders: number | null;
  expectedRevisionId: number | null;
  status: "ready" | "error" | "unchanged" | "duplicate";
  message: string;
};

export type OrderPackagePreview = {
  rows: OrderPackagePreviewRow[];
  readyCount: number;
  errorCount: number;
  unchangedCount: number;
  duplicateCount: number;
};

export type OrderPackageOrganizationLink = {
  organizacaoId: string;
  codigoT: string | null;
  organizationName: string | null;
};

/** Coverage is descriptive, never a duplicated or summed allowance. Zero is present. */
export function getOrderPackageCoverage(
  orders: number | null,
  fullOrders: number | null
): string {
  if (orders !== null && fullOrders !== null)
    return "Pacotes separados para Coleta e Full.";
  if (orders !== null) return "Pacote compartilhado entre Coleta e Full.";
  if (fullOrders !== null) return "Somente Full; sem pacote de Coleta.";
  return "Pacotes não cadastrados.";
}

const key = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
const CODE_HEADERS = new Set([
  "codigo",
  "codigot",
  "codigocliente",
  "codigodocliente",
  "codigodocadastrodocliente",
  "codtotvs",
  "codigototvs",
]);
const ORG_HEADERS = new Set([
  "organizacaoid",
  "idorganizacao",
  "organizationid",
]);
const ORDER_HEADERS = new Set([
  "pacote",
  "pacotepedidos",
  "pacotedepedidos",
  "pedidos",
  "pedidosinclusos",
  "numerodepedidos",
  "numeropedidos",
  "quantidadepedidos",
  "orders",
  "coleta",
  "pacotecoleta",
  "pacotepedidoscoleta",
  "pacotedepedidoscoleta",
  "pedidoscoleta",
  "pedidosinclusoscoleta",
  "coletaorders",
  "orderscoleta",
  "limitecoleta",
  "limitepedidoscoleta",
]);
const FULL_HEADERS = new Set([
  "full",
  "fulfillment",
  "pacotefull",
  "pacotefulfillment",
  "pacotepedidosfull",
  "pacotedepedidosfull",
  "pacotepedidosfulfillment",
  "pacotedepedidosfulfillment",
  "pedidosfull",
  "pedidosfulfillment",
  "pedidosinclusosfull",
  "pedidosinclusosfulfillment",
  "fullorders",
  "ordersfull",
  "limitefull",
  "limitefulfillment",
  "limitepedidosfull",
]);

/** Integers only; pt-BR thousands separators accepted, decimals never truncated. */
export function parsePackageOrders(value: string): number | null {
  const text = value.trim();
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(text)) return null;
  const number = Number(text.replace(/\./g, ""));
  return Number.isSafeInteger(number) &&
    number >= 0 &&
    number <= MAX_PACKAGE_ORDERS
    ? number
    : null;
}

/** Pasted TSV. Do not trim raw lines: leading/trailing empty columns matter. */
export function parseOrderPackageImport(text: string): OrderPackageImportRow[] {
  if (!text.trim())
    throw new OrderPackageInputError("Cole ao menos uma linha de dados.");
  if (text.length > MAX_PACKAGE_IMPORT_CHARS)
    throw new OrderPackageInputError("A lista excede 100.000 caracteres.");
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r\n|\n|\r/)
    .map((raw, index) => ({ raw, line: index + 1 }))
    .filter(({ raw }) => raw.trim());
  const first = lines[0].raw.split("\t").map(cell => cell.trim());
  const headerKeys = first.map(key);
  const hasHeader = headerKeys.some(
    cell =>
      CODE_HEADERS.has(cell) ||
      ORG_HEADERS.has(cell) ||
      ORDER_HEADERS.has(cell) ||
      FULL_HEADERS.has(cell)
  );
  let codeIndex = 0;
  let orgIndex = 1;
  let ordersIndex = 2;
  // Headerless legacy three-column input never clears an existing Full package.
  let fullIndex = first.length === 4 ? 3 : -1;
  let expectedColumns = first.length === 4 ? 4 : 3;
  if (hasHeader) {
    const indices = (headers: Set<string>) =>
      headerKeys.flatMap((cell, index) => (headers.has(cell) ? [index] : []));
    const codes = indices(CODE_HEADERS),
      orgs = indices(ORG_HEADERS),
      orders = indices(ORDER_HEADERS),
      full = indices(FULL_HEADERS);
    if (
      codes.length > 1 ||
      orgs.length > 1 ||
      orders.length > 1 ||
      full.length > 1 ||
      headerKeys.some(
        cell =>
          cell.startsWith("limite") &&
          !ORDER_HEADERS.has(cell) &&
          !FULL_HEADERS.has(cell)
      ) ||
      (!orders.length && !full.length) ||
      (!codes.length && !orgs.length)
    ) {
      throw new OrderPackageInputError(
        "Cabeçalho inválido. Informe Código do cliente ou Organização ID e pacote Coleta ou Full, sem colunas repetidas."
      );
    }
    codeIndex = codes[0] ?? -1;
    orgIndex = orgs[0] ?? -1;
    ordersIndex = orders[0] ?? -1;
    fullIndex = full[0] ?? -1;
    expectedColumns = first.length;
    lines.shift();
  }
  if (!lines.length)
    throw new OrderPackageInputError("O cabeçalho não contém linhas de dados.");
  if (lines.length > MAX_PACKAGE_IMPORT_ROWS)
    throw new OrderPackageInputError(
      `Importe no máximo ${MAX_PACKAGE_IMPORT_ROWS.toLocaleString("pt-BR")} linhas por vez.`
    );
  return lines.map(({ raw, line }) => {
    const cells = raw.split("\t").map(cell => cell.trim());
    const rawCode = codeIndex < 0 ? "" : (cells[codeIndex] ?? "");
    const rawOrg = orgIndex < 0 ? "" : (cells[orgIndex] ?? "");
    const rawOrders = ordersIndex < 0 ? "" : (cells[ordersIndex] ?? "");
    const rawFull = fullIndex < 0 ? "" : (cells[fullIndex] ?? "");
    const codigoT = normalizeClientCode(rawCode) || null;
    const organizacaoId = rawOrg || null;
    const orders = parsePackageOrders(rawOrders);
    const fullOrders = parsePackageOrders(rawFull);
    let error: string | null = null;
    if (cells.length !== expectedColumns)
      error = `Número de colunas inválido: esperado ${expectedColumns}, recebido ${cells.length}.`;
    else if (rawCode && (!codigoT || codigoT.length > 50 || /\s/.test(codigoT)))
      error = "Código do cliente inválido.";
    else if (
      rawOrg &&
      (rawOrg.length > 36 || /\s/.test(rawOrg) || !normalizeClientCode(rawOrg))
    )
      error = "Organização ID inválida.";
    else if (!codigoT && !organizacaoId)
      error = "Informe Código do cliente ou Organização ID.";
    else if (rawOrders && orders === null)
      error = "Pacote Coleta deve ser inteiro entre 0 e 2.147.483.647.";
    else if (rawFull && fullOrders === null)
      error = "Pacote Full deve ser inteiro entre 0 e 2.147.483.647.";
    else if (orders === null && fullOrders === null)
      error =
        "Informe ao menos um pacote: Coleta ou Full; vazio não equivale a zero.";
    return {
      line,
      codigoT,
      organizacaoId,
      orders,
      fullOrders,
      ordersProvided: ordersIndex >= 0,
      fullOrdersProvided: fullIndex >= 0,
      error,
    };
  });
}

/** Resolve BOTH identifiers when provided; NEVER pick an ambiguous organization. */
export function buildOrderPackagePreview(
  parsed: OrderPackageImportRow[],
  links: OrderPackageOrganizationLink[],
  current: Map<string, OrderPackageRecord>
): OrderPackagePreview {
  const rows: OrderPackagePreviewRow[] = parsed.map(row => {
    const result: OrderPackagePreviewRow = {
      ...row,
      organizationName: null,
      previousOrders: null,
      previousFullOrders: null,
      expectedRevisionId: null,
      status: "error",
      message: row.error ?? "",
    };
    delete (result as Partial<OrderPackageImportRow>).error;
    if (row.error) return result;
    const byOrg = row.organizacaoId
      ? links.filter(
          link =>
            link.organizacaoId.toLowerCase() ===
            row.organizacaoId!.toLowerCase()
        )
      : [];
    const byCode = row.codigoT
      ? links.filter(link => normalizeClientCode(link.codigoT) === row.codigoT)
      : [];
    let candidates: OrderPackageOrganizationLink[];
    if (row.organizacaoId) {
      if (!byOrg.length)
        return { ...result, message: "Organização não encontrada." };
      candidates = row.codigoT
        ? byOrg.filter(
            link => normalizeClientCode(link.codigoT) === row.codigoT
          )
        : byOrg;
      if (!candidates.length)
        return {
          ...result,
          message:
            "Código do cliente e Organização ID não correspondem ao mesmo vínculo.",
        };
    } else {
      candidates = byCode;
      if (!candidates.length)
        return {
          ...result,
          message: "Código do cliente sem organização vinculada.",
        };
    }
    const ids = [
      ...new Set(candidates.map(link => link.organizacaoId.toLowerCase())),
    ];
    if (ids.length !== 1)
      return {
        ...result,
        message:
          "Código vinculado a múltiplas organizações. Informe também Organização ID para desambiguar.",
      };
    const org = candidates[0];
    const latest = current.get(org.organizacaoId.toLowerCase());
    const orders = row.ordersProvided ? row.orders : (latest?.orders ?? null);
    const fullOrders = row.fullOrdersProvided
      ? row.fullOrders
      : (latest?.fullOrders ?? null);
    const unchanged =
      !!latest && latest.orders === orders && latest.fullOrders === fullOrders;
    const preserved = [
      !row.ordersProvided && "Coleta",
      !row.fullOrdersProvided && "Full",
    ].filter(Boolean);
    return {
      ...result,
      organizacaoId: org.organizacaoId,
      organizationName: org.organizationName,
      orders,
      fullOrders,
      previousOrders: latest?.orders ?? null,
      previousFullOrders: latest?.fullOrders ?? null,
      expectedRevisionId: latest?.id ?? null,
      status: unchanged ? "unchanged" : "ready",
      message:
        (unchanged
          ? "Valores já registrados; sem novo histórico."
          : "Adicionar ao histórico.") +
        (preserved.length
          ? ` Coluna ${preserved.join("/")} omitida: pacote atual preservado.`
          : ""),
    };
  });
  const groups = new Map<string, OrderPackagePreviewRow[]>();
  rows
    .filter(row => row.status !== "error" && row.organizacaoId)
    .forEach(row => {
      const id = row.organizacaoId!.toLowerCase();
      groups.set(id, [...(groups.get(id) ?? []), row]);
    });
  for (const group of groups.values()) {
    if (
      new Set(group.map(row => JSON.stringify([row.orders, row.fullOrders])))
        .size > 1
    ) {
      group.forEach(row => {
        row.status = "error";
        row.message =
          "Pacotes conflitantes para a mesma organização nesta lista; nenhuma dessas linhas será importada.";
      });
    } else {
      group.slice(1).forEach(row => {
        row.status = "duplicate";
        row.message =
          "Organização repetida com os mesmos pacotes; linha ignorada.";
      });
    }
  }
  return {
    rows,
    readyCount: rows.filter(row => row.status === "ready").length,
    errorCount: rows.filter(row => row.status === "error").length,
    unchangedCount: rows.filter(row => row.status === "unchanged").length,
    duplicateCount: rows.filter(row => row.status === "duplicate").length,
  };
}
