import { describe, expect, it } from "vitest";
import {
  buildOrderPackagePreview,
  MAX_PACKAGE_IMPORT_ROWS,
  parseOrderPackageImport,
} from "../shared/orderPackages";
import { getOrderPackagesImportTextError } from "../client/src/lib/orderPackages";

const header = "COD TOTVS\tLimite Full\tLimite Coleta\n";
const reportedLinks = [
  {
    codigoT: "TDCL1C",
    organizacaoId: "org-one",
    organizationName: "Organização de teste um",
  },
  {
    codigoT: "TDCLMI",
    organizacaoId: "org-two",
    organizationName: "Organização de teste dois",
  },
];

// Synthetic fixtures are versioned here; no upload path, database or real names.
describe("pacotes: layout COD TOTVS / Limite Full / Limite Coleta", () => {
  it("reconhece nomes reais e não interpreta Full como Organização ID", () => {
    const parsed = parseOrderPackageImport(
      header + "TDCL1C\t1000\t500\nTDCLMI\t7000\t3000"
    );
    expect(parsed).toMatchObject([
      {
        line: 2,
        codigoT: "TDCL1C",
        organizacaoId: null,
        fullOrders: 1000,
        orders: 500,
        error: null,
      },
      {
        line: 3,
        codigoT: "TDCLMI",
        organizacaoId: null,
        fullOrders: 7000,
        orders: 3000,
        error: null,
      },
    ]);
    expect(
      buildOrderPackagePreview(parsed, reportedLinks, new Map()).rows
    ).toMatchObject([
      {
        codigoT: "TDCL1C",
        organizacaoId: "org-one",
        fullOrders: 1000,
        orders: 500,
        status: "ready",
      },
      {
        codigoT: "TDCLMI",
        organizacaoId: "org-two",
        fullOrders: 7000,
        orders: 3000,
        status: "ready",
      },
    ]);
  });
  it("aceita Full vazio ou Coleta vazia e mantém zero", () => {
    expect(
      parseOrderPackageImport(
        header + "TDCL1C\t\t500\nTDCLMI\t999.999\t\nT0\t0\t0"
      )
    ).toMatchObject([
      {
        fullOrders: null,
        orders: 500,
        fullOrdersProvided: true,
        ordersProvided: true,
        error: null,
      },
      { fullOrders: 999999, orders: null, error: null },
      { fullOrders: 0, orders: 0, error: null },
    ]);
  });
  it.each([
    ["Limite Coleta", "Limite Full"],
    ["Limite Pedidos Coleta", "Limite Pedidos Full"],
    ["limite coleta", "Limite Fulfillment"],
  ])(
    "aliases reordenados %s / %s preservam as quantidades",
    (coletaHeader, fullHeader) => {
      expect(
        parseOrderPackageImport(
          `${coletaHeader}\tCódigo TOTVS\t${fullHeader}\n3.000\tTDCLMI\t7.000`
        )[0]
      ).toMatchObject({
        codigoT: "TDCLMI",
        organizacaoId: null,
        orders: 3000,
        fullOrders: 7000,
        error: null,
      });
    }
  );
  it.each([
    "COD TOTVS\tLimite desconhecido\nTDCL1C\t1000",
    "COD TOTVS\tLimite Full\tLimite Colet\nTDCL1C\t1000\t500",
    "COD TOTVS\tLimite Ful\tLimite Coleta\nTDCL1C\t1000\t500",
  ])(
    "limite desconhecido falha fechado mesmo com outro pacote válido",
    input => {
      expect(() => parseOrderPackageImport(input)).toThrow(
        /Cabeçalho inválido/
      );
    }
  );
  it.each([
    "COD TOTVS\tCódigo do cliente\tLimite Full\nTDCL1C\tTDCL1C\t1000",
    "COD TOTVS\tLimite Coleta\tPacote de pedidos Coleta\nTDCL1C\t500\t500",
    "COD TOTVS\tLimite Full\tPacote Full\nTDCL1C\t1000\t1000",
  ])(
    "aliases novos e antigos da mesma coluna são duplicidade inválida",
    input => {
      expect(() => parseOrderPackageImport(input)).toThrow(
        /Cabeçalho inválido/
      );
    }
  );
  it("coluna extra sem quantidade continua aceita", () => {
    expect(
      parseOrderPackageImport(
        "COD TOTVS\tLimite Full\tObservação\nTDCL1C\t1000\tExemplo"
      )[0]
    ).toMatchObject({ fullOrders: 1000, ordersProvided: false, error: null });
  });
  it("aceita exatamente mil dados mais cabeçalho, rejeita mil e um sem truncar", () => {
    expect(MAX_PACKAGE_IMPORT_ROWS).toBe(1000);
    expect(
      parseOrderPackageImport(
        header + Array(1000).fill("T001\t\t500").join("\n")
      )
    ).toHaveLength(1000);
    expect(() =>
      parseOrderPackageImport(
        header + Array(1001).fill("T001\t\t500").join("\n")
      )
    ).toThrow(/1\.000/);
  });
  it("validar texto no cliente usa o mesmo layout e limite", () => {
    expect(
      getOrderPackagesImportTextError(
        header + Array(506).fill("T001\t\t500").join("\n")
      )
    ).toBeNull();
    expect(
      getOrderPackagesImportTextError(
        header + Array(1001).fill("T001\t\t500").join("\n")
      )
    ).toMatch(/1\.000/);
  });
  it("conflitos permanecem rejeitados mesmo no novo cabeçalho", () => {
    expect(
      buildOrderPackagePreview(
        parseOrderPackageImport(header + "TDCLMI\t7000\t3000\nTDCLMI\t\t4000"),
        reportedLinks,
        new Map()
      )
    ).toMatchObject({ readyCount: 0, errorCount: 2 });
  });
  it("BOM, CRLF, linhas vazias e tabs finais mantêm números das linhas físicas", () => {
    const input =
      "\uFEFFCOD TOTVS\tLimite Full\tLimite Coleta\r\n\r\nTDCLMI\t7.000\t3.000\r\n\t\t\r\nTDCL1C\t1.000\t500\r\nTFULL\t2.000\t\r\nTZERO\t0\t0\r\n";
    expect(parseOrderPackageImport(input)).toMatchObject([
      {
        line: 3,
        codigoT: "TDCLMI",
        fullOrders: 7000,
        orders: 3000,
        error: null,
      },
      {
        line: 5,
        codigoT: "TDCL1C",
        fullOrders: 1000,
        orders: 500,
        error: null,
      },
      {
        line: 6,
        codigoT: "TFULL",
        fullOrders: 2000,
        orders: null,
        error: null,
      },
      { line: 7, codigoT: "TZERO", fullOrders: 0, orders: 0, error: null },
    ]);
  });
});
