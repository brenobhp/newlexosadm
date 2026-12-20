import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { billingPlanName, billingZipName } from "../shared/excessBilling";
import { buildBillingZip } from "../shared/excessBillingZip";
import { buildExcessBilling } from "./excessOrdersBilling";
import type { ReportSnapshot } from "./excessOrdersReport";

type Item = [code: string, group: string, description: string];
type Org = {
  id: string;
  codes: string[];
  items: Item[];
  pack?: [number | null, number | null];
  usage?: [number, number];
  channel?: string;
};
const C = "Pedido Coleta";
const F = "Pedido Full";
const HUB = "Lexos HUB";

function snapshot(orgs: Org[]): ReportSnapshot {
  let id = 0;
  return {
    links: orgs.flatMap((org, index) =>
      (org.codes.length ? org.codes : [null]).map(code => ({
        organizationId: org.id,
        organizationName: `Org ${org.id}`,
        code,
        clientName: `Fantasia ${code}`,
        legalName: `Razão ${code}`,
        tenantId: index + 1,
        channel: org.channel ?? "INBOUND",
      }))
    ),
    contracts: orgs.flatMap(org =>
      org.items.map(([code, group, description]) => ({
        id: ++id,
        code,
        group,
        plan: group === HUB ? "Business" : null,
        product: "HUB",
        description,
        unitPrice: "0.30",
        signedAt: "2026-01-01",
      }))
    ),
    packages: new Map(
      orgs.flatMap(org =>
        org.pack
          ? [
              [
                org.id,
                { orders: org.pack[0], fullOrders: org.pack[1] },
              ] as const,
            ]
          : []
      )
    ),
    settings: [],
    usage: orgs.flatMap((org, index) => {
      const [coleta, full] = org.usage ?? [150, 0];
      return [
        { tenantId: index + 1, day: "2026-11-10", full: 0, orders: coleta },
        { tenantId: index + 1, day: "2026-11-10", full: 1, orders: full },
      ];
    }),
    testTenants: [],
    releasedMonths: new Set(["2026-10", "2026-11"]),
    availableMonths: ["2026-11", "2026-10"],
    firstDataDay: "2025-01-01",
    lastDataDay: "2026-11-30",
  };
}
const billing = (...orgs: Org[]) =>
  buildExcessBilling(snapshot(orgs), "2026-11");
const org = (patch: Partial<Org> = {}): Org => ({
  id: "a",
  codes: ["TAAAAA"],
  items: [
    ["TAAAAA", HUB, "SAAS HUB BUSINESS"],
    ["TAAAAA", C, "COLETA BUSINESS - EXCEDENTE"],
    ["TAAAAA", F, "FULFILLMENT BUSINESS - EXCEDENTE"],
  ],
  pack: [100, 10],
  usage: [150, 30],
  ...patch,
});
const filled = (data: ReturnType<typeof billing>) =>
  data.files
    .filter(file => file.lines.length)
    .map(file => [
      file.fileName,
      file.lines.map(line => [line.code, line.quantity]),
    ]);

describe("nome do plano pelo produto contratado", () => {
  it.each([
    ["COLETA BUSINESS - EXCEDENTE", "Business"],
    ["COLETA BUSINESS PLUS - EXCEDENTE", "Business Plus"],
    ["FULFILLMENT ENTERPRISE PLUS - EXCEDENTE", "Hub Enterprise Plus"],
    ["COLETA ERP / HUB - EXCEDENTE", "ERP _ HUB"],
    ["SAAS ADVANCED PLUS", "Advanced Plus"],
    ["INT.MKTP BY LEXOS SOBCONS/COR+", "Corporate Plus"],
    ["INT.MKTP BY LEXOS SOBCONS/ENTE", "Hub Enterprise"],
    ["INT.MKTP BY LEXOS ENTERP", "Hub Enterprise"],
    ["LEXOS NOVO DIGITAL", "Novo no Digital"],
    ["SERVIÇO QUALQUER", null],
  ])("%s", (description, plan) =>
    expect(billingPlanName(description)).toBe(plan)
  );
});

describe("arquivos de cobrança de excedentes", () => {
  it("separa Coleta e Full do mesmo cliente e lista planos sem excedente", () => {
    const data = billing(org());
    expect(filled(data)).toEqual([
      ["Business - COLETA - EXCEDENTE.xlsx", [["TAAAAA", 50]]],
      ["Business - FULL - EXCEDENTE.xlsx", [["TAAAAA", 20]]],
    ]);
    expect(data.files).toHaveLength(12);
    expect(data).toMatchObject({
      pending: [],
      conflicts: [],
      notCalculated: [],
    });
  });
  it("usa o código T que tem o item de excedente e a razão social dele", () => {
    const data = billing(
      org({
        codes: ["TAAAAA", "TBBBBB"],
        items: [
          ["TAAAAA", HUB, "SAAS HUB BUSINESS PLUS"],
          ["TBBBBB", C, "COLETA BUSINESS PLUS - EXCEDENTE"],
        ],
        usage: [150, 0],
      })
    );
    expect(filled(data)).toEqual([
      ["Business Plus - COLETA - EXCEDENTE.xlsx", [["TBBBBB", 50]]],
    ]);
    expect(data.files.flatMap(file => file.lines)[0]).toMatchObject({
      clientName: "Razão TBBBBB",
      periodStart: "2026-10-21",
      periodEnd: "2026-11-20",
    });
  });
  it("período segue o ciclo da organização", () => {
    const data = billing(org({ channel: "AR" }));
    expect(data.files.flatMap(file => file.lines)[0]).toMatchObject({
      periodStart: "2026-11-01",
      periodEnd: "2026-11-30",
    });
  });
  it("sem excedente não entra em arquivo nem em pendência", () => {
    const data = billing(org({ usage: [100, 10] }));
    expect(filled(data)).toEqual([]);
    expect(data.pending).toEqual([]);
  });
  it("Full sem item Full no contrato é somado no arquivo de Coleta", () => {
    const items: Item[] = [["TAAAAA", C, "COLETA BUSINESS - EXCEDENTE"]];
    const both = billing(org({ items, pack: [100, null] }));
    expect(filled(both)).toEqual([
      ["Business - COLETA - EXCEDENTE.xlsx", [["TAAAAA", 80]]],
    ]);
    expect(both.files[0].lines[0]).toMatchObject({
      fullIncluded: 30,
      missingContractItem: false,
    });
    // Only Full exceeded: still billed, in the Coleta file.
    expect(filled(billing(org({ items, usage: [100, 30] })))).toEqual([
      ["Business - COLETA - EXCEDENTE.xlsx", [["TAAAAA", 20]]],
    ]);
  });
  it("com item Full no contrato nada é somado na Coleta", () => {
    expect(
      billing(org()).files.flatMap(file =>
        file.lines.map(line => [file.type, line.quantity, line.fullIncluded])
      )
    ).toEqual([
      ["COLETA", 50, 0],
      ["FULL", 20, 0],
    ]);
  });
  it("sem item de excedente usa o plano HUB e fica sinalizado", () => {
    const data = billing(
      org({ items: [["TAAAAA", HUB, "SAAS HUB BUSINESS PLUS"]] })
    );
    expect(filled(data)).toEqual([
      ["Business Plus - COLETA - EXCEDENTE.xlsx", [["TAAAAA", 70]]],
    ]);
    expect(data.files.flatMap(file => file.lines)[0]).toMatchObject({
      fullIncluded: 20,
      missingContractItem: true,
    });
  });
  it("cliente em dois planos bloqueia a geração e é listado", () => {
    const data = billing(
      org(),
      org({
        id: "b",
        codes: ["TBBBBB"],
        items: [
          ["TBBBBB", C, "COLETA BUSINESS - EXCEDENTE"],
          ["TBBBBB", F, "FULFILLMENT BUSINESS PLUS - EXCEDENTE"],
        ],
      })
    );
    expect(data.conflicts).toEqual([
      {
        organizationName: "Org b",
        codes: ["TBBBBB"],
        reason: "Cliente em mais de um plano: Business, Business Plus",
      },
    ]);
    expect(() => buildBillingZip(data)).toThrow("conflitos");
  });
  it("mesmo código T em duas organizações bloqueia em vez de repetir", () => {
    const data = billing(org(), org({ id: "b" }));
    expect(data.conflicts).toHaveLength(1);
    expect(data.conflicts[0]).toMatchObject({
      codes: ["TAAAAA"],
      organizationName: "Org a; Org b",
    });
  });
  it.each([
    ["Sem TotvsCode", { codes: [], items: [] }],
    ["Sem plano HUB", { items: [] }],
    [
      "Mais de um TotvsCode",
      {
        codes: ["TAAAAA", "TBBBBB"],
        items: [
          ["TAAAAA", C, "COLETA BUSINESS - EXCEDENTE"],
          ["TBBBBB", C, "COLETA BUSINESS - EXCEDENTE"],
        ] as Item[],
      },
    ],
    [
      "fora do padrão",
      { codes: ["T1"], items: [["T1", C, "COLETA BUSINESS"]] as Item[] },
    ],
  ])("pendência com excedente não some: %s", (reason, patch) => {
    const data = billing(org({ usage: [150, 0], ...patch }));
    expect(filled(data)).toEqual([]);
    expect(data.pending).toHaveLength(1);
    expect(data.pending[0]).toMatchObject({ type: "COLETA", quantity: 50 });
    expect(data.pending[0].reason).toContain(reason);
  });
  it("cliente HUB sem pacote aparece como não calculado", () => {
    const data = billing(org({ pack: undefined }));
    expect(filled(data)).toEqual([]);
    expect(data.notCalculated).toEqual([
      expect.objectContaining({
        codes: ["TAAAAA"],
        collectionOrders: 150,
        fullOrders: 30,
        reason: "Pacote de pedidos não cadastrado",
      }),
    ]);
  });
});

describe("zip de cobrança", () => {
  it("abre com um xlsx por plano e tipo, no layout dos arquivos atuais", () => {
    const zip = XLSX.CFB.read(Buffer.from(buildBillingZip(billing(org()))), {
      type: "buffer",
    });
    const entries = zip.FullPaths.map((path, index) => ({
      name: path.replace("Root Entry/", ""),
      content: zip.FileIndex[index].content as Uint8Array,
    })).filter(entry => entry.name.endsWith(".xlsx"));
    expect(entries.map(entry => entry.name).sort()).toEqual([
      "Business - COLETA - EXCEDENTE.xlsx",
      "Business - FULL - EXCEDENTE.xlsx",
    ]);
    const book = XLSX.read(
      entries.find(entry => entry.name.includes("COLETA"))!.content,
      { type: "array", cellNF: true }
    );
    expect(book.SheetNames).toEqual(["COLETA BUSINESS - EXCEDENTE"]);
    const sheet = book.Sheets[book.SheetNames[0]];
    expect(XLSX.utils.sheet_to_json(sheet, { header: 1 })).toEqual([
      [
        "TotvsCode",
        "Nome do Cliente",
        "Dt de Inicio do Consumo",
        "Dt de Fim do Consumo",
        "Total Consumo",
        "Origem",
        "Descrição",
      ],
      ["TAAAAA", "Razão TAAAAA", 46316, 46346, 50, "APURACAO LEXOS"],
    ]);
    expect(sheet.C2.w).toBe("21/10/2026");
    expect(sheet.D2.w).toBe("20/11/2026");
  });
  it("recusa zip vazio e nomeia pelo mês de referência", () => {
    expect(() => buildBillingZip(billing(org({ usage: [1, 1] })))).toThrow(
      "Nenhum excedente"
    );
    expect(billingZipName("2026-11")).toBe("Excedentes_2026-11.zip");
  });
});
