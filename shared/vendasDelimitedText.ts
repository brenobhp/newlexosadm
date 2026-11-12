import { parseDelimitedText } from "./delimitedText";

export const EXPECTED_COLUMNS_VENDAS = [
  { key: "tenantId", label: "TenantId", type: "number" as const },
  { key: "dia", label: "Dia", type: "date" as const },
  { key: "categoriaRaiz", label: "CategoriaRaiz", type: "string" as const },
  { key: "plataforma", label: "Plataforma", type: "string" as const },
  { key: "isFulfillment", label: "IsFulfillment", type: "number" as const },
  { key: "plataformaLabel", label: "PlataformaLabel", type: "string" as const },
  { key: "itens", label: "Itens", type: "number" as const },
  { key: "pedidos", label: "Pedidos", type: "number" as const },
  { key: "unidades", label: "Unidades", type: "number" as const },
  { key: "gmvTotalRateado", label: "GmvTotalRateado", type: "number" as const },
];

const normalizeHeader = (value: string) =>
  value.toLowerCase().replace(/[_\s]/g, "");
const isDate = (value: string) =>
  /^\d{2}\/\d{2}\/\d{4}$/.test(value) ||
  /^\d{4}-\d{2}-\d{2}(?:$|[ T])/.test(value);
const isInteger = (value: string) => /^\d+$/.test(value.replace(/\./g, ""));
// Format validation only: never round, scale or coerce financial values here.
const isDecimal = (value: string) => /^-?\d+(?:[.,]\d+)*$/.test(value);
const isText = (value: string) =>
  value !== "" && !isDecimal(value) && !isDate(value);

/** Retain the existing first-row/header heuristic used by the mapping UI. */
export function detectHasHeader(firstRow: string[]): boolean {
  const col0 = firstRow[0]?.trim() || "";
  const col1 = firstRow[1]?.trim() || "";
  if (isInteger(col0) && isDate(col1)) return false;
  const keywords = [
    "tenantid",
    "dia",
    "categoriaraiz",
    "plataforma",
    "isfulfillment",
    "plataformlabel",
    "itens",
    "pedidos",
    "unidades",
    "gmv",
  ];
  if (
    firstRow.some(cell =>
      keywords.some(keyword => normalizeHeader(cell).includes(keyword))
    )
  )
    return true;
  return !isInteger(col0);
}

/** Only prefer the standard positional layout for a validated, headerless 10-column sample. */
export function matchesStandardVendasLayout(sampleRows: string[][]): boolean {
  return (
    sampleRows.length > 0 &&
    sampleRows.every(row => {
      if (row.length !== 10) return false;
      const cells = row.map(cell => cell.trim());
      return (
        isInteger(cells[0]) &&
        /[1-9]/.test(cells[0]) &&
        isDate(cells[1]) &&
        (cells[2] === "" || isText(cells[2])) &&
        isText(cells[3]) &&
        /^[01]$/.test(cells[4]) &&
        isText(cells[5]) &&
        isInteger(cells[6]) &&
        isInteger(cells[7]) &&
        isDecimal(cells[8]) &&
        (isDecimal(cells[9]) || cells[9].toUpperCase() === "NULL")
      );
    })
  );
}

/** Existing type-based auto-match, with a safe standard-layout preference. */
export function autoMatchColumns(
  sampleRows: string[][]
): Record<string, number> {
  if (sampleRows.length === 0) return {};
  const numCols = sampleRows[0].length;
  if (numCols < 10) return {};
  const samples = sampleRows.slice(0, Math.min(10, sampleRows.length));
  if (matchesStandardVendasLayout(samples)) {
    return Object.fromEntries(
      EXPECTED_COLUMNS_VENDAS.map((column, index) => [column.key, index])
    );
  }

  const colAnalysis: Array<{
    isInt: boolean;
    isDate: boolean;
    isBinary: boolean;
    isText: boolean;
    maxVal: number;
  }> = [];
  for (let col = 0; col < numCols; col++) {
    let intCount = 0,
      dateCount = 0,
      binaryCount = 0,
      textCount = 0,
      maxVal = 0;
    for (const row of samples) {
      const val = (row[col] || "").trim();
      const cleanNum = val.replace(/\./g, "");
      if (isDate(val)) dateCount++;
      else if (/^\d+$/.test(cleanNum)) {
        intCount++;
        maxVal = Math.max(maxVal, parseInt(cleanNum));
      } else textCount++;
      if (val === "0" || val === "1") binaryCount++;
    }
    colAnalysis.push({
      isInt: intCount >= samples.length * 0.8,
      isDate: dateCount >= samples.length * 0.8,
      isBinary: binaryCount >= samples.length * 0.9,
      isText: textCount >= samples.length * 0.5,
      maxVal,
    });
  }

  const mapping: Record<string, number> = {};
  const used = new Set<number>();
  const dateCol = colAnalysis.findIndex(analysis => analysis.isDate);
  if (dateCol >= 0) {
    mapping.dia = dateCol;
    used.add(dateCol);
  }
  for (let i = 0; i < numCols; i++) {
    if (used.has(i)) continue;
    if (
      colAnalysis[i].isInt &&
      colAnalysis[i].maxVal > 1000 &&
      i < (dateCol >= 0 ? dateCol : 2)
    ) {
      mapping.tenantId = i;
      used.add(i);
      break;
    }
  }
  for (let i = 0; i < numCols; i++) {
    if (used.has(i)) continue;
    if (colAnalysis[i].isBinary && colAnalysis[i].maxVal <= 1) {
      mapping.isFulfillment = i;
      used.add(i);
      break;
    }
  }
  const textCols = colAnalysis
    .map((analysis, idx) => ({ idx, ...analysis }))
    .filter(analysis => analysis.isText && !used.has(analysis.idx));
  if (textCols.length >= 3) {
    mapping.categoriaRaiz = textCols[0].idx;
    used.add(textCols[0].idx);
    mapping.plataforma = textCols[1].idx;
    used.add(textCols[1].idx);
    mapping.plataformaLabel = textCols[2].idx;
    used.add(textCols[2].idx);
  } else if (textCols.length === 2) {
    mapping.categoriaRaiz = textCols[0].idx;
    used.add(textCols[0].idx);
    mapping.plataforma = textCols[1].idx;
    used.add(textCols[1].idx);
  }
  const numericCols = colAnalysis
    .map((analysis, idx) => ({ idx, ...analysis }))
    .filter(analysis => analysis.isInt && !used.has(analysis.idx));
  numericCols.sort((a, b) => a.idx - b.idx);
  if (numericCols.length >= 4) {
    mapping.itens = numericCols[0].idx;
    mapping.pedidos = numericCols[1].idx;
    mapping.unidades = numericCols[2].idx;
    mapping.gmvTotalRateado = numericCols[3].idx;
  } else if (numericCols.length >= 2) {
    mapping.pedidos = numericCols[0].idx;
    mapping.gmvTotalRateado = numericCols[numericCols.length - 1].idx;
  }
  return mapping;
}

/** Validate the whole file before the UI commits any rows or mappings. */
export function parseVendasDelimitedText(text: string) {
  const parsed = parseDelimitedText(text);
  // Keep the UI's existing whitespace normalization; numeric strings remain strings.
  const rows = parsed.rows.map(row => row.map(cell => cell.trim()));
  if (rows.length === 0) throw new Error("Nenhum dado encontrado no arquivo.");
  const firstRow = rows[0];
  if (firstRow.length < EXPECTED_COLUMNS_VENDAS.length) {
    throw new Error(
      `Arquivo deve ter pelo menos 10 colunas; encontradas ${firstRow.length}.`
    );
  }
  const hasHeader = detectHasHeader(firstRow);
  if (!hasHeader && firstRow.length !== EXPECTED_COLUMNS_VENDAS.length) {
    throw new Error(
      `Arquivo sem cabeçalho deve ter exatamente 10 colunas; encontradas ${firstRow.length}.`
    );
  }
  const headers = hasHeader
    ? firstRow
    : firstRow.map((_, index) => `Coluna ${index + 1}`);
  const dataRows = hasHeader ? rows.slice(1) : rows;
  if (dataRows.length === 0)
    throw new Error("Arquivo deve ter pelo menos uma linha de dados.");
  let mapping: Record<string, number>;
  if (hasHeader) {
    mapping = {};
    for (const column of EXPECTED_COLUMNS_VENDAS) {
      const index = headers.findIndex(
        header => normalizeHeader(header) === normalizeHeader(column.label)
      );
      if (index >= 0) mapping[column.key] = index;
    }
  } else {
    mapping = autoMatchColumns(dataRows);
  }
  return {
    separator: parsed.separator,
    hasHeader,
    headers,
    rows: dataRows,
    mapping,
  };
}
