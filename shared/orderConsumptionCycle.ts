import {
  normalizeOrganizationChannel,
  type OrganizationChannel,
} from "./organizationChannel";

export type Cycle = { startDay: number; endDay: number };
export type ConsumptionPeriod = {
  start: string;
  end: string;
  endExclusive: string;
};

/** Defaults are resolved on read, never backfilled into organization links. */
export function getDefaultCycle(channel: OrganizationChannel | string): Cycle {
  return normalizeOrganizationChannel(channel) === "AR"
    ? { startDay: 1, endDay: 31 }
    : { startDay: 21, endDay: 20 };
}

export function isValidCycle(cycle: Cycle): boolean {
  return [cycle.startDay, cycle.endDay].every(
    day => Number.isInteger(day) && day >= 1 && day <= 31
  );
}

function daysInMonth(year: number, month: number): number {
  if (month === 2)
    return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function date(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(Math.min(day, daysInMonth(year, month))).padStart(2, "0")}`;
}

/**
 * User-approved: month (YYYY-MM) identifies the inclusive END month.
 * This convention is independent of the reporting month release policy.
 * Dates are calendar-only ISO strings, independent of timezone and DST.
 * A start day greater than the end day starts in the previous calendar month.
 */
export function getConsumptionPeriod(
  month: string,
  cycle: Cycle
): ConsumptionPeriod {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !isValidCycle(cycle))
    throw new Error("Informe mês YYYY-MM e dias inteiros entre 1 e 31.");
  const [year, endMonth] = month.split("-").map(Number);
  if (year < 1) throw new Error("Ano inválido.");
  const previous = cycle.startDay > cycle.endDay;
  const startMonth = previous ? (endMonth === 1 ? 12 : endMonth - 1) : endMonth;
  const startYear = previous && endMonth === 1 ? year - 1 : year;
  if (startYear < 1) throw new Error("Intervalo fora do calendário suportado.");
  const endDay = Math.min(cycle.endDay, daysInMonth(year, endMonth));
  const nextMonth = endMonth === 12 ? 1 : endMonth + 1;
  const nextYear = endMonth === 12 ? year + 1 : year;
  return {
    start: date(startYear, startMonth, cycle.startDay),
    end: date(year, endMonth, endDay),
    endExclusive:
      endDay < daysInMonth(year, endMonth)
        ? date(year, endMonth, endDay + 1)
        : date(nextYear, nextMonth, 1),
  };
}
