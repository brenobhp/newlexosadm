export const COMPETENCIA_START_KEY = "2026-01";

export const MESES_ABREV = [
  "JAN",
  "FEV",
  "MAR",
  "ABR",
  "MAI",
  "JUN",
  "JUL",
  "AGO",
  "SET",
  "OUT",
  "NOV",
  "DEZ",
] as const;

const MESES_LABEL = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
] as const;

export function competenciaKey(ano: number, mes: number): string {
  return `${ano}-${String(mes).padStart(2, "0")}`;
}

export function competenciaBrToKey(value: unknown): string | null {
  const match = String(value ?? "").trim().match(/^(\d{2})\/(\d{4})$/);
  if (!match) return null;
  const mes = Number(match[1]);
  if (mes < 1 || mes > 12) return null;
  return competenciaKey(Number(match[2]), mes);
}

export function competenciaKeyToBr(value: string): string | null {
  const match = value.match(/^(\d{4})-(\d{2})$/);
  if (!match) return null;
  const mes = Number(match[2]);
  if (mes < 1 || mes > 12) return null;
  return `${match[2]}/${match[1]}`;
}

export function competenciaMesAnoToKey(mes: unknown, ano: unknown): string | null {
  const year = Number(ano);
  if (!Number.isInteger(year)) return null;
  const text = String(mes ?? "").trim().toUpperCase();
  const numeric = /^\d{1,2}$/.test(text) ? Number(text) : MESES_ABREV.indexOf(text as (typeof MESES_ABREV)[number]) + 1;
  if (numeric < 1 || numeric > 12) return null;
  return competenciaKey(year, numeric);
}

export function competenciaDateToKey(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return competenciaKey(value.getUTCFullYear(), value.getUTCMonth() + 1);
  }
  const match = String(value ?? "").trim().match(/^(\d{4})-(\d{2})/);
  if (!match) return null;
  const mes = Number(match[2]);
  if (mes < 1 || mes > 12) return null;
  return `${match[1]}-${match[2]}`;
}

export function competenciaLabel(ano: number, mes: number): string {
  return `${MESES_LABEL[mes - 1] || String(mes).padStart(2, "0")}/${ano}`;
}

export function isCompetenciaLiberada(key: string | null, releasedKeys: ReadonlySet<string>): boolean {
  return Boolean(key && releasedKeys.has(key));
}

export function filterCompetenciasLiberadas<T>(
  rows: T[],
  releasedKeys: ReadonlySet<string>,
  getKey: (row: T) => string | null,
): T[] {
  return rows.filter((row) => isCompetenciaLiberada(getKey(row), releasedKeys));
}
