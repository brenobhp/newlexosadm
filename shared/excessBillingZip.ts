import * as XLSX from "xlsx";
import type { BillingFile, ExcessBilling } from "./excessBilling";

const HEADER = [
  "TotvsCode",
  "Nome do Cliente",
  "Dt de Inicio do Consumo",
  "Dt de Fim do Consumo",
  "Total Consumo",
  "Origem",
  "Descrição",
];
const ORIGIN = "APURACAO LEXOS";
const DATE_FORMAT = 'dd"/"mm"/"yyyy';

/** Calendar date to Excel serial, with no timezone involved. */
function dateSerial(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return (Date.UTC(year, month - 1, day) - Date.UTC(1899, 11, 30)) / 86400000;
}

function buildWorkbook(file: BillingFile): Uint8Array {
  const sheet = XLSX.utils.aoa_to_sheet([
    HEADER,
    ...file.lines.map(line => [
      { t: "s", v: line.code, z: "@" },
      { t: "s", v: line.clientName, z: "@" },
      { t: "n", v: dateSerial(line.periodStart), z: DATE_FORMAT },
      { t: "n", v: dateSerial(line.periodEnd), z: DATE_FORMAT },
      { t: "n", v: line.quantity, z: "0" },
      ORIGIN,
      null,
    ]),
  ]);
  sheet["!cols"] = [12, 44, 24, 22, 15, 18, 12].map(wch => ({ wch }));
  const workbook = XLSX.utils.book_new();
  // Same tab name as the current files. Excel limits it to 31 characters.
  const tab = `${file.type} ${file.plan.toUpperCase()} - EXCEDENTE`
    .replace(/[\\/:*?[\]]/g, "_")
    .slice(0, 31)
    .trim();
  XLSX.utils.book_append_sheet(workbook, sheet, tab);
  return new Uint8Array(
    XLSX.write(workbook, { type: "array", bookType: "xlsx", compression: true })
  );
}

/** Refuses to produce anything while a client is in two plans or codes repeat. */
export function buildBillingZip(billing: ExcessBilling): Uint8Array {
  if (billing.conflicts.length)
    throw new Error("Resolva os conflitos antes de gerar os arquivos.");
  const files = billing.files.filter(file => file.lines.length > 0);
  if (!files.length) throw new Error("Nenhum excedente para gerar.");
  // Archive writer that ships with xlsx: no extra dependency.
  const zip = XLSX.CFB.utils.cfb_new({ fileType: "zip" } as never);
  for (const file of files)
    XLSX.CFB.utils.cfb_add(zip, `/${file.fileName}`, buildWorkbook(file));
  return new Uint8Array(
    XLSX.CFB.write(zip, { type: "array", fileType: "zip" } as never) as never
  );
}
