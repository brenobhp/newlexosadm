export type DelimitedSeparator = "," | ";" | "\t";

export class DelimitedTextError extends Error {
  constructor(
    message: string,
    public readonly line: number
  ) {
    super(`Linha ${line}: ${message}`);
    this.name = "DelimitedTextError";
  }
}

/** Count separators only outside quotes in the first nonblank logical record. */
export function detectSeparator(text: string): DelimitedSeparator {
  const source = text.replace(/^\uFEFF/, "");
  const counts: Record<DelimitedSeparator, number> = {
    ",": 0,
    ";": 0,
    "\t": 0,
  };
  let quoted = false;
  let touched = false;
  let line = 1;
  let quoteLine = 1;

  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === '"') {
      touched = true;
      if (quoted && source[i + 1] === '"') {
        i++;
      } else {
        quoted = !quoted;
        if (quoted) quoteLine = line;
      }
    } else if (char === "\r" || char === "\n") {
      if (!quoted && touched) break;
      if (char === "\r" && source[i + 1] === "\n") i++;
      line++;
    } else if (!quoted && (char === "," || char === ";" || char === "\t")) {
      counts[char]++;
      touched = true;
    } else if (char.trim() !== "") {
      touched = true;
    }
  }

  if (quoted) throw new DelimitedTextError("Aspas não fechadas.", quoteLine);
  const separators: DelimitedSeparator[] = [",", ";", "\t"];
  const max = Math.max(...separators.map(separator => counts[separator]));
  if (max === 0) return ",";
  const candidates = separators.filter(separator => counts[separator] === max);
  if (candidates.length !== 1) {
    throw new DelimitedTextError(
      "Separador ambíguo; use somente vírgula, ponto e vírgula ou tabulação entre colunas.",
      line
    );
  }
  return candidates[0];
}

/**
 * Parse CSV/TSV without coercing values. Supports BOM, CR/LF/CRLF, escaped
 * double quotes and multiline fields. Blank physical records are ignored;
 * records containing separators or quoted empty fields are not discarded.
 * Any malformed quote or inconsistent width rejects the entire input.
 */
export function parseDelimitedText(
  text: string,
  separator: DelimitedSeparator = detectSeparator(text)
): { separator: DelimitedSeparator; rows: string[][]; rowLines: number[] } {
  const source = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  const rowLines: number[] = [];
  let row: string[] = [];
  let field = "";
  let state: "start" | "unquoted" | "quoted" | "closed" = "start";
  let touched = false;
  let line = 1;
  let rowLine = 1;
  let quoteLine = 1;
  let width: number | undefined;

  const finishField = () => {
    row.push(field);
    field = "";
    state = "start";
  };
  const finishRow = () => {
    finishField();
    if (touched) {
      if (width !== undefined && row.length !== width) {
        throw new DelimitedTextError(
          `Quantidade de colunas inválida: esperadas ${width}, encontradas ${row.length}.`,
          rowLine
        );
      }
      width = row.length;
      rows.push(row);
      rowLines.push(rowLine);
    }
    row = [];
    touched = false;
  };

  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (state === "quoted") {
      if (char === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          state = "closed";
        }
      } else {
        field += char;
        if (char === "\r" || char === "\n") {
          if (char === "\r" && source[i + 1] === "\n") {
            field += "\n";
            i++;
          }
          line++;
        }
      }
      continue;
    }

    if (char === separator) {
      touched = true;
      finishField();
    } else if (char === "\r" || char === "\n") {
      finishRow();
      if (char === "\r" && source[i + 1] === "\n") i++;
      line++;
      rowLine = line;
    } else if (char === '"') {
      if (state !== "start") {
        throw new DelimitedTextError(
          "Aspas inesperadas fora de campo delimitado por aspas.",
          line
        );
      }
      state = "quoted";
      quoteLine = line;
      touched = true;
    } else if (state === "closed") {
      // Permit harmless whitespace after a closing quote, never other text.
      if (char !== " " && char !== "\t") {
        throw new DelimitedTextError(
          "Texto inesperado após fechamento de aspas.",
          line
        );
      }
    } else {
      state = "unquoted";
      field += char;
      if (char.trim() !== "") touched = true;
    }
  }

  if (state === "quoted")
    throw new DelimitedTextError("Aspas não fechadas.", quoteLine);
  finishRow();
  return { separator, rows, rowLines };
}
