// Monta o texto da matriz de MRR para colar no Google Sheets ou no Excel:
// colunas separadas por tabulação, linhas por quebra de linha e valores com
// vírgula decimal, sem separador de milhar, para virarem número na planilha.

type ClipboardMonth = { key: string; label: string };

type ClipboardRow = {
  name?: string | null;
  tenantId?: string | null;
  codes?: Array<string | null | undefined> | null;
  channel?: "AR" | "INBOUND" | null;
  // A resposta da consulta é tipada como matriz de faturamento; aqui só importa `mrr`.
  cells: ReadonlyArray<object | null | undefined>;
};

function cleanText(value: unknown) {
  return String(value ?? "").replace(/[\t\r\n]+/g, " ").trim();
}

function formatMrr(value: unknown) {
  const mrr = Number(value || 0);
  if (!Number.isFinite(mrr) || mrr <= 0) return "";
  return mrr.toFixed(2).replace(".", ",");
}

export function buildMrrMatrixClipboardText(segment: "HUB" | "ERP", months: ClipboardMonth[], rows: ClipboardRow[]) {
  const isHub = segment === "HUB";
  const fixedHeaders = isHub ? ["Organização", "Tenant ID", "Códigos T", "Canal"] : ["Código T", "Cliente"];
  const lines = [[...fixedHeaders, ...months.map((month) => cleanText(month.label))].join("\t")];

  for (const row of rows) {
    const codes = (row.codes || []).map(cleanText).filter(Boolean);
    const fixedCells = isHub
      ? [cleanText(row.name), cleanText(row.tenantId), codes.join("; "), row.channel === "AR" ? "AR" : "Inbound"]
      : [codes[0] || "", cleanText(row.name)];
    const monthCells = months.map((_, index) => formatMrr((row.cells[index] as { mrr?: unknown } | null | undefined)?.mrr));
    lines.push([...fixedCells, ...monthCells].join("\t"));
  }

  return lines.join("\n");
}
