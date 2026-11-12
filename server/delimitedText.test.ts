import { existsSync, readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import {
  DelimitedTextError,
  detectSeparator,
  parseDelimitedText,
  type DelimitedSeparator,
} from "../shared/delimitedText";
import {
  autoMatchColumns,
  EXPECTED_COLUMNS_VENDAS,
  matchesStandardVendasLayout,
  parseVendasDelimitedText,
} from "../shared/vendasDelimitedText";

const baseRow = [
  "16208",
  "2026-08-08",
  "Casa, Móveis e Decoração",
  "Shopee",
  "0",
  "Shopee",
  "67",
  "46",
  "230.000",
  "3400.338115",
];
const headerRow = EXPECTED_COLUMNS_VENDAS.map(column => column.label);
const standardMapping = Object.fromEntries(
  EXPECTED_COLUMNS_VENDAS.map((column, index) => [column.key, index])
);
const encode = (row: string[], separator: DelimitedSeparator = ",") =>
  row
    .map(cell =>
      /["\r\n]/.test(cell) || cell.includes(separator)
        ? `"${cell.replace(/"/g, '""')}"`
        : cell
    )
    .join(separator);

describe("parseDelimitedText", () => {
  it("parses accented category containing commas into exactly ten fields", () => {
    const parsed = parseDelimitedText(encode(baseRow));
    expect(parsed.separator).toBe(",");
    expect(parsed.rows).toEqual([baseRow]);
    expect(parsed.rowLines).toEqual([1]);
  });

  it("decodes escaped double quotes instead of stripping them", () => {
    const row = [...baseRow];
    row[2] = 'Casa, Móveis e "Decoração"';
    expect(parseDelimitedText(encode(row)).rows).toEqual([row]);
  });

  it.each(["\n", "\r\n", "\r"])(
    "keeps quoted multiline cells and record counts for %j",
    newline => {
      const row = [...baseRow];
      row[2] = `Casa, Móveis${newline}e "Decoração"`;
      const parsed = parseDelimitedText(
        [encode(row), encode(baseRow)].join(newline)
      );
      expect(parsed.rows).toEqual([row, baseRow]);
      expect(parsed.rowLines).toEqual([1, 3]);
    }
  );

  it.each<DelimitedSeparator>([",", ";", "\t"])(
    "supports %j separator",
    separator => {
      const parsed = parseDelimitedText(
        [encode(headerRow, separator), encode(baseRow, separator)].join("\r\n")
      );
      expect(parsed.separator).toBe(separator);
      expect(parsed.rows).toEqual([headerRow, baseRow]);
    }
  );

  it("retains decimal BR strings in semicolon CSV without financial conversion", () => {
    const row = [...baseRow];
    row[8] = "230,000";
    row[9] = "3.400,338115";
    expect(parseDelimitedText(encode(row, ";"))).toMatchObject({
      separator: ";",
      rows: [row],
    });
  });

  it("ignores BOM and blank lines without creating extra rows or dropping the first row", () => {
    const parsed = parseDelimitedText(
      `\uFEFF\r\n  \r\n${encode(baseRow)}\r\n\r\n ${"\n"}${encode(baseRow)}\r\n\r\n`
    );
    expect(parsed.rows).toEqual([baseRow, baseRow]);
    expect(parsed.rowLines).toEqual([3, 6]);
    expect(parseDelimitedText("\uFEFF\n  \r\n").rows).toEqual([]);
  });

  it("preserves empty fields, quoted empty records and trailing empty fields", () => {
    expect(parseDelimitedText(',"",x,').rows).toEqual([["", "", "x", ""]]);
    expect(parseDelimitedText('""\n').rows).toEqual([[""]]);
    expect(parseDelimitedText(",,,\n").rows).toEqual([["", "", "", ""]]);
  });

  it("retains NULL and six-decimal text exactly", () => {
    const row = [...baseRow];
    row[9] = "NULL";
    const precise = [...baseRow];
    precise[9] = "19.899999";
    const parsed = parseDelimitedText(
      [encode(row), encode(precise)].join("\n")
    );
    expect(parsed.rows[0][9]).toBe("NULL");
    expect(parsed.rows[1][9]).toBe("19.899999");
    expect(parsed.rows[0][8]).toBe("230.000");
  });

  it.each([
    'a,"unterminated',
    'a,un"expected',
    'a,"closed"tail',
    'a,"closed""',
    'a,"good"\nb,"bad',
  ])("rejects malformed quotes without returning partial rows: %j", text => {
    expect(() => parseDelimitedText(text, ",")).toThrow(DelimitedTextError);
  });

  it("rejects mixed widths and reports the failing source line", () => {
    expect(() => parseDelimitedText("a,b\n\nx,y,z")).toThrow(
      "Linha 3: Quantidade de colunas inválida: esperadas 2, encontradas 3."
    );
    expect(() => parseDelimitedText("a,b\nx")).toThrow(DelimitedTextError);
  });

  it("rejects a malformed record far after valid records", () => {
    const csv =
      Array(50).fill(encode(baseRow)).join("\n") + '\n16208,"unfinished';
    expect(() => parseVendasDelimitedText(csv)).toThrow(DelimitedTextError);
  });
});

describe("detectSeparator", () => {
  it("ignores all competing separator characters inside quoted categories", () => {
    const row = [...baseRow];
    row[2] = 'Casa; Móveis; e; Decoração;;;;;;;\t, "A"';
    expect(detectSeparator(encode(row))).toBe(",");
    row[2] = 'Casa, Móveis, e, Decoração,,,,,,,,,,,, "A"';
    expect(detectSeparator(encode(row, ";"))).toBe(";");
    expect(detectSeparator(encode(row, "\t"))).toBe("\t");
  });

  it("inspects a logical rather than physical first record", () => {
    expect(detectSeparator('\uFEFF\n"Casa,\nMóveis",outro')).toBe(",");
    expect(detectSeparator('"Casa\t;\nMóveis";outro')).toBe(";");
  });

  it("fails closed for tied delimiters and unterminated quotes", () => {
    expect(() => detectSeparator("a,b;c")).toThrow("Separador ambíguo");
    expect(() => detectSeparator('a,"bad')).toThrow("Aspas não fechadas");
  });
});

describe("Vendas Diárias mapping", () => {
  it("recognizes CSV headers, preserving header-name mapping", () => {
    const parsed = parseVendasDelimitedText(
      [encode(headerRow), encode(baseRow)].join("\n")
    );
    expect(parsed.hasHeader).toBe(true);
    expect(parsed.headers).toEqual(headerRow);
    expect(parsed.mapping).toEqual(standardMapping);
    expect(parsed.rows).toEqual([baseRow]);
  });

  it("maps reordered headers by name, never preferring positional layout", () => {
    const indices = [9, 1, 2, 3, 4, 5, 6, 7, 8, 0];
    const parsed = parseVendasDelimitedText(
      [
        encode(indices.map(index => headerRow[index])),
        encode(indices.map(index => baseRow[index])),
      ].join("\n")
    );
    expect(parsed.hasHeader).toBe(true);
    for (const [index, column] of EXPECTED_COLUMNS_VENDAS.entries()) {
      expect(parsed.mapping[column.key]).toBe(indices.indexOf(index));
    }
  });

  it("normalizes existing underscore/space/case header aliases", () => {
    const headers = headerRow.map(header => header.toUpperCase());
    headers[0] = "tenant_id";
    headers[2] = "categoria raiz";
    const parsed = parseVendasDelimitedText(
      [encode(headers), encode(baseRow)].join("\n")
    );
    expect(parsed.mapping).toEqual(standardMapping);
  });

  it("preserves exact first data record when no header exists, including single-record CSV", () => {
    const parsed = parseVendasDelimitedText(`\uFEFF${encode(baseRow)}\n`);
    expect(parsed.hasHeader).toBe(false);
    expect(parsed.rows).toEqual([baseRow]);
    expect(parsed.headers).toEqual(
      baseRow.map((_, index) => `Coluna ${index + 1}`)
    );
    expect(parsed.mapping).toEqual(standardMapping);
  });

  it("prefers validated ten-field layout even when binary counts are ambiguous and GMV is NULL", () => {
    const row = [...baseRow];
    row[0] = "1";
    row[6] = "1";
    row[7] = "1";
    row[8] = "1.000";
    row[9] = "NULL";
    const parsed = parseVendasDelimitedText(
      [encode(row), encode(baseRow)].join("\n")
    );
    expect(parsed.mapping).toEqual(standardMapping);
    expect(parsed.rows[0]).toEqual(row);
  });

  it("maps headerless semicolon/BR decimals through validated positional layout", () => {
    const row = [...baseRow];
    row[8] = "230,000";
    row[9] = "3400,338115";
    const parsed = parseVendasDelimitedText(encode(row, ";"));
    expect(parsed.mapping).toEqual(standardMapping);
    expect(parsed.rows).toEqual([row]);
  });

  it.each<DelimitedSeparator>([",", ";", "\t"])(
    "maps multiline quoted categories with %j and ignores blank records",
    separator => {
      const row = [...baseRow];
      row[2] = 'Casa, Móveis\ne "Decoração"';
      const parsed = parseVendasDelimitedText(
        `\uFEFF\n${encode(row, separator)}\n\n${encode(baseRow, separator)}\n`
      );
      expect(parsed.mapping).toEqual(standardMapping);
      expect(parsed.rows).toEqual([row, baseRow]);
    }
  );

  it("does not force standard layout when type validation or width fails", () => {
    const bad = [...baseRow];
    bad[4] = "9";
    expect(matchesStandardVendasLayout([bad])).toBe(false);
    expect(autoMatchColumns([bad]).isFulfillment).toBeUndefined();
    expect(matchesStandardVendasLayout([[...baseRow, "extra"]])).toBe(false);
    const changed = [...baseRow];
    [changed[1], changed[2]] = [changed[2], changed[1]];
    const mapping = autoMatchColumns([changed]);
    expect(mapping.dia).toBe(2);
    expect(mapping.categoriaRaiz).toBe(1);
  });

  it("keeps extra header columns available for manual mapping without positional fallback", () => {
    const headers = [...headerRow, "Observação"];
    const row = [...baseRow, "Adicional"];
    const parsed = parseVendasDelimitedText(
      [encode(headers), encode(row)].join("\n")
    );
    expect(parsed.mapping).toEqual(standardMapping);
    expect(parsed.headers).toEqual(headers);
  });

  it("rejects missing data, undersized schema and mixed-width files", () => {
    expect(() => parseVendasDelimitedText("\uFEFF\n\n")).toThrow("Nenhum dado");
    expect(() => parseVendasDelimitedText(encode(headerRow))).toThrow(
      "uma linha de dados"
    );
    expect(() => parseVendasDelimitedText("1,2026-08-08,cat")).toThrow(
      "pelo menos 10 colunas"
    );
    expect(() =>
      parseVendasDelimitedText(
        [encode(headerRow), encode(baseRow), encode(baseRow.slice(0, 9))].join(
          "\n"
        )
      )
    ).toThrow("Quantidade de colunas inválida");
    expect(() =>
      parseVendasDelimitedText(encode([...baseRow, "deslocada"]))
    ).toThrow("exatamente 10 colunas");
  });
});

describe("Vendas UI parser integration (no React mount or server calls)", () => {
  // Execute the actual component's parser body with mocked state/toast only.
  const file = new URL(
    "../client/src/pages/admin/Importacao.tsx",
    import.meta.url
  );
  const source = ts.createSourceFile(
    "Importacao.tsx",
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  let parserNode: ts.VariableDeclaration | undefined;
  const visit = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      node.name.getText(source) === "parseCSV"
    )
      parserNode = node;
    ts.forEachChild(node, visit);
  };
  visit(source);
  if (!parserNode?.initializer)
    throw new Error("Vendas parseCSV não encontrado.");
  const body = ts.transpileModule(
    `const parser = ${parserNode.initializer.getText(source)};`,
    { compilerOptions: { target: ts.ScriptTarget.ES2020 } }
  ).outputText;
  const setup = () => {
    const state = {
      setHeaders: vi.fn(),
      setAllParsedRows: vi.fn(),
      setTotalRows: vi.fn(),
      setPreviewRows: vi.fn(),
      setColumnMapping: vi.fn(),
      setStep: vi.fn(),
    };
    const toast = { info: vi.fn(), error: vi.fn() };
    const parser = new Function(
      "parseVendasDelimitedText",
      "toast",
      ...Object.keys(state),
      `${body}; return parser;`
    )(parseVendasDelimitedText, toast, ...Object.values(state)) as (
      text: string
    ) => void;
    return { parser, state, toast };
  };

  it.each([
    encode(baseRow) + '\n16208,"unfinished',
    encode(baseRow) + "\n1,2,3",
  ])("uses toast.error without committing any partial rows for %j", text => {
    const { parser, state, toast } = setup();
    parser(text);
    expect(toast.error).toHaveBeenCalledOnce();
    expect(toast.info).not.toHaveBeenCalled();
    for (const setter of Object.values(state))
      expect(setter).not.toHaveBeenCalled();
  });

  it("commits complete rows and mapping only after successful validation", () => {
    const { parser, state, toast } = setup();
    parser(encode(baseRow));
    expect(state.setAllParsedRows).toHaveBeenCalledWith([baseRow]);
    expect(state.setTotalRows).toHaveBeenCalledWith(1);
    expect(state.setColumnMapping).toHaveBeenCalledWith(standardMapping);
    expect(state.setStep).toHaveBeenCalledWith("mapping");
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.info).toHaveBeenCalledOnce();
  });
});

const realFiles = [
  "/home/ubuntu/upload/selects4.csv",
  "/home/ubuntu/upload/breno1111.csv",
];
describe("uploaded CSV regression (read-only, no database)", () => {
  it.skipIf(!realFiles.every(path => existsSync(path)))(
    "reads all 236924 rows with correct months, widths, mapping and first rows",
    () => {
      const expectedFirstRows = [
        [
          "15484",
          "2026-10-07",
          "Sem categoria",
          "Magalu Marketplace",
          "0",
          "Magalu Marketplace",
          "5",
          "5",
          "6.000",
          "11554.750000",
        ],
        [
          "14820",
          "2026-08-17",
          "Informática",
          "Mercado Livre",
          "0",
          "Mercado Livre",
          "2",
          "2",
          "2.000",
          "384.120000",
        ],
      ];
      const monthCounts: Record<string, number> = {};
      for (const [index, path] of realFiles.entries()) {
        const text = readFileSync(path, "utf8");
        const parsed = parseVendasDelimitedText(text);
        expect(parsed.separator).toBe(",");
        expect(parsed.hasHeader).toBe(false);
        expect(parsed.mapping).toEqual(standardMapping);
        expect(parsed.rows[0]).toEqual(expectedFirstRows[index]);
        expect(parsed.rows).toHaveLength(index === 0 ? 153078 : 83846);
        expect(parsed.rows.every(row => row.length === 10)).toBe(true);
        expect(
          parsed.rows.some(row => row[2] === "Casa, Móveis e Decoração")
        ).toBe(true);
        for (const row of parsed.rows) {
          const month = row[1].slice(0, 7);
          monthCounts[month] = (monthCounts[month] || 0) + 1;
          expect(row[8]).toMatch(/^-?\d+\.\d{3}$/);
          expect(row[9]).toMatch(/^(NULL|-?\d+\.\d{6})$/);
        }
      }
      expect(monthCounts).toEqual({
        "2026-09": 76490,
        "2026-10": 76588,
        "2026-08": 83846,
      });
      console.info(
        "CSV real readonly: set=76490; out=76588; ago=83846; 236924 registros, 10 colunas, primeira linha preservada."
      );
    },
    30000
  );
});
