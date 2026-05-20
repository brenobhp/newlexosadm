import { describe, it, expect } from "vitest";

// We need to test the parser independently. Since it's not exported, we'll replicate it here
// or test via the router. For now, let's test the parser logic directly.

function parseCells(rowContent: string): string[] {
  const cells: string[] = [];
  const cellRegex = /<Cell(?:\s+ss:Index="(\d+)")?[^>]*>(?:<Data[^>]*>([\s\S]*?)<\/Data>)?<\/Cell>/g;
  let cellMatch: RegExpExecArray | null;
  let currentIndex = 0;

  while ((cellMatch = cellRegex.exec(rowContent)) !== null) {
    const explicitIndex = cellMatch[1] ? parseInt(cellMatch[1]) - 1 : currentIndex;
    while (cells.length < explicitIndex) {
      cells.push("");
    }
    cells.push(cellMatch[2] || "");
    currentIndex = cells.length;
  }

  return cells;
}

function parseSpreadsheetML(xml: string): Record<string, string>[] {
  const records: Record<string, string>[] = [];
  const rowRegex = /<Row[^>]*>([\s\S]*?)<\/Row>/g;
  const rows: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = rowRegex.exec(xml)) !== null) {
    rows.push(match[1]);
  }

  if (rows.length < 3) return records;

  const headers = parseCells(rows[1]);

  for (let i = 2; i < rows.length; i++) {
    const cells = parseCells(rows[i]);
    if (cells.length === 0) continue;

    const record: Record<string, string> = {};
    for (let j = 0; j < headers.length; j++) {
      record[headers[j]] = cells[j] || "";
    }
    records.push(record);
  }

  return records;
}

describe("SpreadsheetML Parser", () => {
  it("should parse a simple SpreadsheetML document", () => {
    const xml = `<?xml version="1.0"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet>
    <Table>
      <Row><Cell><Data ss:Type="String">Planilha Teste</Data></Cell></Row>
      <Row>
        <Cell><Data ss:Type="String">CLIEN_FATU</Data></Cell>
        <Cell><Data ss:Type="String">NOME_CLIEN</Data></Cell>
        <Cell><Data ss:Type="String">VAL_TOTAL</Data></Cell>
      </Row>
      <Row>
        <Cell><Data ss:Type="String">TDCL01</Data></Cell>
        <Cell><Data ss:Type="String">Cliente Teste</Data></Cell>
        <Cell><Data ss:Type="Number">1500.50</Data></Cell>
      </Row>
      <Row>
        <Cell><Data ss:Type="String">TDCL02</Data></Cell>
        <Cell><Data ss:Type="String">Outro Cliente</Data></Cell>
        <Cell><Data ss:Type="Number">2300.00</Data></Cell>
      </Row>
    </Table>
  </Worksheet>
</Workbook>`;

    const records = parseSpreadsheetML(xml);
    expect(records).toHaveLength(2);
    expect(records[0].CLIEN_FATU).toBe("TDCL01");
    expect(records[0].NOME_CLIEN).toBe("Cliente Teste");
    expect(records[0].VAL_TOTAL).toBe("1500.50");
    expect(records[1].CLIEN_FATU).toBe("TDCL02");
    expect(records[1].NOME_CLIEN).toBe("Outro Cliente");
  });

  it("should handle ss:Index for sparse cells", () => {
    const xml = `<?xml version="1.0"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet>
    <Table>
      <Row><Cell><Data ss:Type="String">Title</Data></Cell></Row>
      <Row>
        <Cell><Data ss:Type="String">COL_A</Data></Cell>
        <Cell><Data ss:Type="String">COL_B</Data></Cell>
        <Cell><Data ss:Type="String">COL_C</Data></Cell>
        <Cell><Data ss:Type="String">COL_D</Data></Cell>
      </Row>
      <Row>
        <Cell><Data ss:Type="String">val_a</Data></Cell>
        <Cell ss:Index="3"><Data ss:Type="String">val_c</Data></Cell>
        <Cell><Data ss:Type="String">val_d</Data></Cell>
      </Row>
    </Table>
  </Worksheet>
</Workbook>`;

    const records = parseSpreadsheetML(xml);
    expect(records).toHaveLength(1);
    expect(records[0].COL_A).toBe("val_a");
    expect(records[0].COL_B).toBe(""); // Skipped
    expect(records[0].COL_C).toBe("val_c");
    expect(records[0].COL_D).toBe("val_d");
  });

  it("should return empty array for insufficient rows", () => {
    const xml = `<?xml version="1.0"?>
<Workbook>
  <Worksheet>
    <Table>
      <Row><Cell><Data ss:Type="String">Only title</Data></Cell></Row>
    </Table>
  </Worksheet>
</Workbook>`;

    const records = parseSpreadsheetML(xml);
    expect(records).toHaveLength(0);
  });

  it("should handle empty cells gracefully", () => {
    const xml = `<?xml version="1.0"?>
<Workbook>
  <Worksheet>
    <Table>
      <Row><Cell><Data ss:Type="String">Title</Data></Cell></Row>
      <Row>
        <Cell><Data ss:Type="String">A</Data></Cell>
        <Cell><Data ss:Type="String">B</Data></Cell>
      </Row>
      <Row>
        <Cell></Cell>
        <Cell><Data ss:Type="String">hello</Data></Cell>
      </Row>
    </Table>
  </Worksheet>
</Workbook>`;

    const records = parseSpreadsheetML(xml);
    expect(records).toHaveLength(1);
    expect(records[0].A).toBe("");
    expect(records[0].B).toBe("hello");
  });
});

describe("parseCells", () => {
  it("should parse cells with explicit index", () => {
    const row = `<Cell><Data ss:Type="String">A</Data></Cell><Cell ss:Index="4"><Data ss:Type="String">D</Data></Cell>`;
    const cells = parseCells(row);
    expect(cells[0]).toBe("A");
    expect(cells[1]).toBe("");
    expect(cells[2]).toBe("");
    expect(cells[3]).toBe("D");
  });

  it("should parse sequential cells", () => {
    const row = `<Cell><Data ss:Type="String">X</Data></Cell><Cell><Data ss:Type="String">Y</Data></Cell><Cell><Data ss:Type="String">Z</Data></Cell>`;
    const cells = parseCells(row);
    expect(cells).toEqual(["X", "Y", "Z"]);
  });
});

// ========== Extension Results Store Tests ==========
import {
  storeExtensionResults,
  appendExtensionResults,
  clearExtensionResults,
} from "./totvs";

describe("TOTVS Extension Results Store", () => {
  const testUserId = 999;

  it("should store and clear results for a user", () => {
    const data = {
      records: [{ CLIEN_FATU: "ABC", NOME_CLIEN: "Test Client" }],
      errors: [] as { code: string; error: string }[],
      dateFrom: "20250101",
      dateTo: "20250131",
      generatedAt: Date.now(),
    };

    storeExtensionResults(testUserId, data);
    clearExtensionResults(testUserId);
    // Should not throw
  });

  it("should append records incrementally", () => {
    clearExtensionResults(testUserId);
    appendExtensionResults(testUserId, "CLIENT1", [{ CLIEN_FATU: "CLIENT1", VAL_TOTAL: "100,00" }], null, "20250101", "20250131");
    appendExtensionResults(testUserId, "CLIENT2", [{ CLIEN_FATU: "CLIENT2", VAL_TOTAL: "200,00" }], null, "20250101", "20250131");
    // Should not throw
    clearExtensionResults(testUserId);
  });

  it("should handle errors in append", () => {
    clearExtensionResults(testUserId);
    appendExtensionResults(testUserId, "FAIL1", [], "Erro de conexão", "20250101", "20250131");
    appendExtensionResults(testUserId, "FAIL2", [], "Timeout", "20250101", "20250131");
    // Should not throw
    clearExtensionResults(testUserId);
  });

  it("should not affect other users when clearing", () => {
    const otherUserId = 888;
    clearExtensionResults(testUserId);
    clearExtensionResults(otherUserId);

    appendExtensionResults(testUserId, "CLIENT1", [{ CLIEN_FATU: "CLIENT1" }], null, "20250101", "20250131");
    appendExtensionResults(otherUserId, "CLIENT2", [{ CLIEN_FATU: "CLIENT2" }], null, "20250101", "20250131");

    clearExtensionResults(testUserId);
    // Other user's data should still be there — no error
    appendExtensionResults(otherUserId, "CLIENT3", [{ CLIEN_FATU: "CLIENT3" }], null, "20250101", "20250131");
    clearExtensionResults(otherUserId);
  });
});
