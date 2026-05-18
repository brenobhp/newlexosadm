/**
 * Format a number as Brazilian currency (R$ 1.234,56)
 */
export function formatCurrency(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const num = typeof value === "string" ? parseFloat(value) : value;
  if (isNaN(num)) return "—";
  return num.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * Format a date string to dd/mm/aaaa
 */
export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const date = typeof value === "string" ? new Date(value) : value;
  if (isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/**
 * Month abbreviation map for receita contabil
 */
export const MONTH_MAP: Record<string, string> = {
  JAN: "jan.",
  FEV: "fev.",
  MAR: "mar.",
  ABR: "abr.",
  MAI: "mai.",
  JUN: "jun.",
  JUL: "jul.",
  AGO: "ago.",
  SET: "set.",
  OUT: "out.",
  NOV: "nov.",
  DEZ: "dez.",
};

export function formatMonthYear(mes: string, ano: number): string {
  const monthLabel = MONTH_MAP[mes.toUpperCase()] || mes.toLowerCase();
  const anoShort = String(ano).slice(-2);
  return `${monthLabel}/${anoShort}`;
}
