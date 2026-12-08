import {
  MAX_PACKAGE_IMPORT_CHARS,
  canManageOrderPackages,
  getOrderPackageCoverage,
  parseOrderPackageImport,
  parsePackageOrders,
} from "@shared/orderPackages";

export { canManageOrderPackages, getOrderPackageCoverage };

export function parseOrderPackageOrders(
  value: string
): { valid: true; orders: number } | { valid: false; message: string } {
  if (!value.trim())
    return {
      valid: false,
      message: "Informe o pacote de pedidos. Zero é um valor válido.",
    };
  const orders = parsePackageOrders(value);
  return orders === null
    ? {
        valid: false,
        message:
          "Use um inteiro de 0 a 2147483647. Milhar como 1.000 é aceito; decimais não.",
      }
    : { valid: true, orders };
}

export function parseOptionalOrderPackageOrders(
  value: string
): { valid: true; orders: number | null } | { valid: false; message: string } {
  return value.trim()
    ? parseOrderPackageOrders(value)
    : { valid: true, orders: null };
}

export function getOrderPackagesImportTextError(text: string): string | null {
  if (!text.trim()) return "Cole os dados para pré-visualizar.";
  if (text.length > MAX_PACKAGE_IMPORT_CHARS) {
    return "O limite é de 100000 caracteres por importação. Divida os dados em lotes menores.";
  }
  try {
    // Valida somente formato/limites; erros de linha e resolução de organizações ficam na prévia do servidor.
    parseOrderPackageImport(text);
    return null;
  } catch (cause) {
    return cause instanceof Error
      ? cause.message
      : "Verifique o formato dos dados.";
  }
}

export function formatOrderPackageOrders(orders: number | null): string {
  return orders === null ? "Não cadastrado" : orders.toLocaleString("pt-BR");
}
