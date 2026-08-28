export type ContractContinuityRecord = {
  code: string;
  contractNumber?: string | null;
  segment?: string | null;
  isParent?: boolean;
  status?: string | null;
  signedAt?: string | Date | null;
  bonusStart?: string | Date | null;
  cancelledAt?: string | Date | null;
  situationAt?: string | Date | null;
  noticeEnd?: string | Date | null;
};

function normalize(value: unknown) {
  return String(value ?? "").trim().toUpperCase();
}

export function continuityMonthIndex(value: unknown): number | null {
  if (!value) return null;
  if (value instanceof Date) return value.getUTCFullYear() * 12 + value.getUTCMonth();
  const text = String(value).trim();
  let match = text.match(/^(\d{2})\/(\d{4})$/);
  if (match) return Number(match[2]) * 12 + Number(match[1]) - 1;
  match = text.match(/^(\d{4})-(\d{2})/);
  if (match) return Number(match[1]) * 12 + Number(match[2]) - 1;
  match = text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (match) return Number(match[3]) * 12 + Number(match[2]) - 1;
  return null;
}

function contractStart(record: ContractContinuityRecord) {
  const signed = continuityMonthIndex(record.signedAt);
  const bonus = continuityMonthIndex(record.bonusStart);
  if (signed === null) return bonus;
  if (bonus === null) return signed;
  return Math.min(signed, bonus);
}

function cancellationEnd(record: ContractContinuityRecord) {
  return continuityMonthIndex(record.noticeEnd)
    ?? continuityMonthIndex(record.cancelledAt)
    ?? continuityMonthIndex(record.situationAt);
}

function isCancelled(record: ContractContinuityRecord) {
  return normalize(record.status).includes("CANCEL");
}

function isLiveParent(record: ContractContinuityRecord) {
  const status = normalize(record.status);
  return Boolean(record.isParent)
    && !status.includes("CANCEL")
    && !status.includes("TROC")
    && !status.includes("SUBSTIT");
}

function continuityGroup(record: ContractContinuityRecord) {
  return [normalize(record.code), normalize(record.contractNumber), normalize(record.segment)].join("|");
}

export function annotateContractContinuity<T extends ContractContinuityRecord>(records: T[]) {
  const groups = new Map<string, T[]>();
  for (const record of records) {
    const key = continuityGroup(record);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(record);
  }

  return records.map((record) => {
    if (!isCancelled(record)) return { record, replacementStart: null as number | null };
    if (!normalize(record.contractNumber)) return { record, replacementStart: null as number | null };
    const start = contractStart(record);
    const end = cancellationEnd(record);
    if (start === null || end === null) return { record, replacementStart: null as number | null };
    const replacement = (groups.get(continuityGroup(record)) || [])
      .filter(isLiveParent)
      .map((candidate) => contractStart(candidate))
      .filter((candidate): candidate is number => candidate !== null && candidate > start && candidate >= end && candidate <= end + 1)
      .sort((left, right) => left - right)[0] ?? null;
    return { record, replacementStart: replacement };
  });
}
