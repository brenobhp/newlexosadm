import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildOrderPackagePreview,
  canManageOrderPackages,
  getOrderPackageCoverage,
  MAX_PACKAGE_ORDERS,
  parseOrderPackageImport,
  parsePackageOrders,
  type OrderPackageRecord,
  type OrderPackageOrganizationLink,
} from "../shared/orderPackages";
import {
  appendOrderPackage,
  commitOrderPackageImport,
  previewOrderPackageImport,
} from "./orderPackagesService";
import type {
  OrderPackageRepository,
  NewOrderPackageRecord,
} from "./orderPackagesRepository";
import type { TrpcContext } from "./_core/context";

const repositoryCalls = vi.hoisted(() => ({
  read: vi.fn(),
  transaction: vi.fn(),
}));
vi.mock("./orderPackagesRepository", () => ({
  withOrderPackageRepository: repositoryCalls.read,
  withOrderPackageTransaction: repositoryCalls.transaction,
}));
import { orderPackagesRouter } from "./orderPackagesRouter";

const links: OrderPackageOrganizationLink[] = [
  {
    organizacaoId: "ORG1",
    codigoT: "T001",
    organizationName: "Organização um",
  },
  {
    organizacaoId: "ORG1",
    codigoT: "T002",
    organizationName: "Organização um",
  },
  {
    organizacaoId: "ORG2",
    codigoT: "T003",
    organizationName: "Organização dois",
  },
  {
    organizacaoId: "ORG1",
    codigoT: "TAMB",
    organizationName: "Organização um",
  },
  {
    organizacaoId: "ORG2",
    codigoT: "TAMB",
    organizationName: "Organização dois",
  },
  { organizacaoId: "ORG3", codigoT: null, organizationName: "Sem código" },
];
const actor = { id: 7, name: "Ana Contratos", email: "ana@example.test" };
const record = (
  orders: number | null = 100,
  id = 1,
  organizacaoId = "ORG1",
  fullOrders: number | null = null
): OrderPackageRecord => ({
  id,
  organizacaoId,
  orders,
  previousOrders: null,
  fullOrders,
  previousFullOrders: null,
  actorUserId: 1,
  actorName: "Autor original",
  actorEmail: null,
  source: "manual",
  createdAt: 1700000000000,
});

function memory(initial: OrderPackageRecord[] = []) {
  const records = initial.map(row => ({ ...row }));
  const repo: OrderPackageRepository = {
    findLinks: vi.fn(async (orgIds, codes) =>
      links.filter(
        link =>
          orgIds.some(
            id => id.toLowerCase() === link.organizacaoId.toLowerCase()
          ) || codes.includes(link.codigoT ?? "")
      )
    ),
    latest: vi.fn(async ids => {
      const result = new Map<string, OrderPackageRecord>();
      records
        .filter(row =>
          ids.some(id => id.toLowerCase() === row.organizacaoId.toLowerCase())
        )
        .sort((a, b) => a.id - b.id)
        .forEach(row => result.set(row.organizacaoId.toLowerCase(), row));
      return result;
    }),
    history: vi.fn(async (orgId, cursor, limit) => {
      const list = records
        .filter(
          row =>
            row.organizacaoId === orgId &&
            (cursor === undefined || row.id < cursor)
        )
        .sort((a, b) => b.id - a.id);
      const items = list.slice(0, limit);
      return {
        items,
        nextCursor: list.length > limit ? items[items.length - 1].id : null,
      };
    }),
    insert: vi.fn(async (newRows: NewOrderPackageRecord[]) => {
      newRows.forEach(row =>
        records.push({ ...row, id: (records.at(-1)?.id ?? 0) + 1 })
      );
    }),
  };
  return { repo, records };
}
const preview = (
  text: string,
  current = new Map<string, OrderPackageRecord>()
) => buildOrderPackagePreview(parseOrderPackageImport(text), links, current);

function context(
  role: NonNullable<TrpcContext["user"]>["role"] | null
): TrpcContext {
  return {
    user: role
      ? {
          ...actor,
          role,
          openId: "test-only",
          loginMethod: "manus",
          createdAt: new Date(),
          updatedAt: new Date(),
          lastSignedIn: new Date(),
        }
      : null,
    req: { headers: {}, protocol: "https" } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  const { repo } = memory();
  repositoryCalls.read.mockImplementation(work => work(repo));
  repositoryCalls.transaction.mockImplementation(work => work(repo));
});

describe("pacotes: inteiros sem arredondamento", () => {
  it.each([
    ["0", 0],
    ["1000", 1000],
    ["1.000", 1000],
    ["2.147.483.647", MAX_PACKAGE_ORDERS],
    [" 500 ", 500],
  ])("aceita %s", (text, expected) =>
    expect(parsePackageOrders(text)).toBe(expected)
  );
  it.each([
    "",
    " ",
    "-1",
    "1,5",
    "1.5",
    "NaN",
    "Infinity",
    "1e3",
    "2147483648",
    "1.00",
    "10.000.00",
    "+5",
  ])('rejeita "%s"', text => expect(parsePackageOrders(text)).toBeNull());
});

describe("pacotes: layout colado", () => {
  it("preserva primeira coluna vazia, zero e linhas físicas", () => {
    const parsed = parseOrderPackageImport(
      "\uFEFFCódigo do cliente\tOrganização ID\tPacote de pedidos\r\n\tORG3\t0\r\n\r\n t001 \t\t1.000\r\n"
    );
    expect(parsed).toEqual([
      {
        line: 2,
        codigoT: null,
        organizacaoId: "ORG3",
        orders: 0,
        fullOrders: null,
        ordersProvided: true,
        fullOrdersProvided: false,
        error: null,
      },
      {
        line: 4,
        codigoT: "T001",
        organizacaoId: null,
        orders: 1000,
        fullOrders: null,
        ordersProvided: true,
        fullOrdersProvided: false,
        error: null,
      },
    ]);
  });
  it("aceita cabeçalho de duas colunas por organização", () =>
    expect(
      parseOrderPackageImport("OrganizacaoId\tPacote\nORG1\t300")[0]
    ).toMatchObject({ organizacaoId: "ORG1", orders: 300, error: null }));
  it("aceita cabeçalho de duas colunas por código", () =>
    expect(
      parseOrderPackageImport("CodigoT\tPedidos inclusos\nT001\t300")[0]
    ).toMatchObject({
      codigoT: "T001",
      organizacaoId: null,
      orders: 300,
      error: null,
    }));
  it("aceita cabeçalho reordenado", () =>
    expect(
      parseOrderPackageImport(
        "Pacote\tOrganizacaoId\tCodigoT\n300\tORG1\tT001"
      )[0].error
    ).toBeNull());
  it("sem cabeçalho exige três colunas e mantém coluna de código vazia", () =>
    expect(parseOrderPackageImport("\tORG1\t300")[0]).toMatchObject({
      codigoT: null,
      organizacaoId: "ORG1",
      error: null,
    }));
  it.each([
    "",
    "CodigoT\tPacote\n",
    "CodigoT\tOrganizacaoId\nT001\tORG1",
    "CodigoT\tCodigo do cliente\tPacote\nT001\tT002\t3",
  ])('rejeita entrada/cabeçalho inválido "%s"', text =>
    expect(() => parseOrderPackageImport(text)).toThrow()
  );
  it("rejeita linha de duas colunas sem adivinhar identidade", () =>
    expect(parseOrderPackageImport("T001\t100")[0].error).toMatch(/colunas/));
  it("vazio nunca vira zero", () =>
    expect(parseOrderPackageImport("T001\t\t")[0]).toMatchObject({
      orders: null,
      error: expect.stringContaining("vazio"),
    }));
  it("exige ao menos uma identidade", () =>
    expect(parseOrderPackageImport("\t\t500")[0].error).toMatch(/Informe/));
  it("rejeita placeholder de código mesmo quando organização está preenchida", () =>
    expect(parseOrderPackageImport("NULL\tORG1\t500")[0].error).toMatch(
      /Código/
    ));
  it("rejeita organização placeholder", () =>
    expect(parseOrderPackageImport("\tNULL\t500")[0].error).toMatch(
      /Organização ID/
    ));
  it("limita quantidade de linhas", () =>
    expect(() =>
      parseOrderPackageImport(Array(501).fill("T001\t\t100").join("\n"))
    ).toThrow(/500/));
  it("limita tamanho", () =>
    expect(() => parseOrderPackageImport("x".repeat(100001))).toThrow(
      /100.000/
    ));
});

describe("pacotes: organização lógica e conciliação", () => {
  it("resolve por Código T", () =>
    expect(preview("T001\t\t400").rows[0]).toMatchObject({
      status: "ready",
      organizacaoId: "ORG1",
      organizationName: "Organização um",
    }));
  it("resolve por Organização ID sem código", () =>
    expect(preview("\tORG3\t0").rows[0]).toMatchObject({
      status: "ready",
      organizacaoId: "ORG3",
      orders: 0,
    }));
  it("normaliza caixa sem trocar identidade canônica", () =>
    expect(preview("t001\torg1\t400").rows[0]).toMatchObject({
      status: "ready",
      organizacaoId: "ORG1",
    }));
  it("não escolhe organização arbitrária em código ambíguo", () =>
    expect(preview("TAMB\t\t400").rows[0]).toMatchObject({
      status: "error",
      message: expect.stringContaining("múltiplas"),
    }));
  it("ambíguo é permitido quando ambos identificam vínculo real", () =>
    expect(preview("TAMB\tORG2\t400").rows[0]).toMatchObject({
      status: "ready",
      organizacaoId: "ORG2",
    }));
  it("ambos conflitantes são rejeitados", () =>
    expect(preview("T001\tORG2\t400").rows[0].message).toMatch(
      /não correspondem/
    ));
  it("identifica organização inexistente", () =>
    expect(preview("\tORGX\t400").rows[0].message).toMatch(/não encontrada/));
  it("identifica código sem vínculo", () =>
    expect(preview("TX\t\t400").rows[0].message).toMatch(/sem organização/));
  it("deduplica diferentes Códigos T da mesma organização", () =>
    expect(preview("T001\t\t400\nT002\t\t400")).toMatchObject({
      readyCount: 1,
      duplicateCount: 1,
    }));
  it("rejeita TODOS os valores conflitantes por organização, sem último vencer", () => {
    const result = preview("T001\t\t400\nT002\t\t500\nT003\t\t600");
    expect(result).toMatchObject({ errorCount: 2, readyCount: 1 });
    expect(result.rows.slice(0, 2).every(row => row.status === "error")).toBe(
      true
    );
  });
  it("mesmo pacote não produz histórico duplicado", () =>
    expect(preview("T001\t\t100", new Map([["org1", record()]]))).toMatchObject(
      { readyCount: 0, unchangedCount: 1 }
    ));
  it("erros não suprimem linhas válidas de outras organizações", () =>
    expect(preview("TX\t\t100\nT003\t\t100")).toMatchObject({
      errorCount: 1,
      readyCount: 1,
    }));
});

describe("pacotes: versões e auditoria", () => {
  it("append preserva versão anterior, autor e origem, por organização", async () => {
    const { repo, records } = memory([record()]);
    const result = await appendOrderPackage(
      repo,
      { organizacaoId: "org1", orders: 200, expectedRevisionId: 1 },
      actor
    );
    expect(result.changed).toBe(true);
    expect(records[0]).toEqual(record());
    expect(records[1]).toMatchObject({
      organizacaoId: "ORG1",
      orders: 200,
      previousOrders: 100,
      actorUserId: 7,
      actorName: "Ana Contratos",
      actorEmail: actor.email,
      source: "manual",
    });
    expect(Number.isSafeInteger(records[1].createdAt)).toBe(true);
    expect(repo.findLinks).toHaveBeenCalledWith(["org1"], [], true);
  });
  it("novo pacote inicial aceita zero e previousOrders nulo", async () => {
    const { repo, records } = memory();
    await appendOrderPackage(
      repo,
      { organizacaoId: "ORG3", orders: 0, expectedRevisionId: null },
      actor
    );
    expect(records[0]).toMatchObject({ orders: 0, previousOrders: null });
  });
  it("retry do mesmo valor é idempotente mesmo com revisão anterior", async () => {
    const { repo, records } = memory([record()]);
    expect(
      await appendOrderPackage(
        repo,
        { organizacaoId: "ORG1", orders: 100, expectedRevisionId: null },
        actor
      )
    ).toMatchObject({ changed: false });
    expect(records).toHaveLength(1);
    expect(repo.insert).not.toHaveBeenCalled();
  });
  it("edição stale nunca sobrescreve histórico recente", async () => {
    const { repo, records } = memory([record()]);
    await expect(
      appendOrderPackage(
        repo,
        { organizacaoId: "ORG1", orders: 200, expectedRevisionId: null },
        actor
      )
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(records).toHaveLength(1);
  });
  it("não cria organização/vínculo para salvar pacote", async () => {
    const { repo, records } = memory();
    await expect(
      appendOrderPackage(
        repo,
        { organizacaoId: "ORGX", orders: 200, expectedRevisionId: null },
        actor
      )
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(records).toHaveLength(0);
  });
  it("consulta de preview não escreve dados", async () => {
    const { repo } = memory([record()]);
    await previewOrderPackageImport(repo, "T001\t\t200");
    expect(repo.insert).not.toHaveBeenCalled();
  });
  it("importa só organizações válidas únicas e registra ator/origem", async () => {
    const { repo, records } = memory([record()]);
    const text = "T001\t\t200\nT002\t\t200\nT003\t\t300\nTX\t\t400";
    const result = await commitOrderPackageImport(
      repo,
      {
        text,
        expectedRevisions: [
          { organizacaoId: "ORG1", revisionId: 1 },
          { organizacaoId: "ORG2", revisionId: null },
        ],
      },
      actor
    );
    expect(result).toMatchObject({
      inserted: 2,
      duplicates: 1,
      unchanged: 0,
      total: 4,
      errors: [{ line: 4, message: expect.any(String) }],
    });
    expect(records).toHaveLength(3);
    expect(records[1]).toMatchObject({
      source: "import",
      actorUserId: actor.id,
      previousOrders: 100,
    });
    expect(records[2]).toMatchObject({
      source: "import",
      orders: 300,
      previousOrders: null,
    });
  });
  it("reimportação idêntica não duplica versões", async () => {
    const { repo, records } = memory([record()]);
    const input = {
      text: "T001\t\t200",
      expectedRevisions: [{ organizacaoId: "ORG1", revisionId: 1 }],
    };
    await commitOrderPackageImport(repo, input, actor);
    expect(await commitOrderPackageImport(repo, input, actor)).toMatchObject({
      inserted: 0,
      unchanged: 1,
    });
    expect(records).toHaveLength(2);
  });
  it("stale em uma organização impede TODO insert do lote", async () => {
    const { repo, records } = memory([record()]);
    await expect(
      commitOrderPackageImport(
        repo,
        {
          text: "T003\t\t300\nT001\t\t200",
          expectedRevisions: [
            { organizacaoId: "ORG1", revisionId: null },
            { organizacaoId: "ORG2", revisionId: null },
          ],
        },
        actor
      )
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(repo.insert).not.toHaveBeenCalled();
    expect(records).toHaveLength(1);
  });
  it("novos vínculos não presentes no preview precisam de nova revisão", async () => {
    const { repo } = memory();
    await expect(
      commitOrderPackageImport(
        repo,
        {
          text: "T001\t\t200",
          expectedRevisions: [{ organizacaoId: "ORG2", revisionId: null }],
        },
        actor
      )
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("revisões duplicadas são rejeitadas", async () => {
    const { repo } = memory();
    await expect(
      commitOrderPackageImport(
        repo,
        {
          text: "T001\t\t200",
          expectedRevisions: [
            { organizacaoId: "ORG1", revisionId: null },
            { organizacaoId: "org1", revisionId: null },
          ],
        },
        actor
      )
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
  it("falha ao persistir não é tratada como sucesso", async () => {
    const { repo } = memory();
    vi.mocked(repo.insert).mockRejectedValueOnce(new Error("write failure"));
    await expect(
      commitOrderPackageImport(
        repo,
        {
          text: "T001\t\t200",
          expectedRevisions: [{ organizacaoId: "ORG1", revisionId: null }],
        },
        actor
      )
    ).rejects.toThrow("write failure");
  });
});

describe("pacotes: autorização no servidor", () => {
  it.each(["admin", "contract_admin"] as const)(
    "%s lê, adiciona e importa",
    async role => {
      expect(canManageOrderPackages(role)).toBe(true);
      const caller = orderPackagesRouter.createCaller(context(role));
      await caller.current({ organizacaoId: "ORG1" });
      await caller.history({ organizacaoId: "ORG1" });
      await caller.append({
        organizacaoId: "ORG1",
        orders: 200,
        expectedRevisionId: null,
      });
      await caller.previewImport({ text: "T003\t\t300" });
      await caller.commitImport({
        text: "T003\t\t300",
        expectedRevisions: [{ organizacaoId: "ORG2", revisionId: null }],
      });
      expect(repositoryCalls.transaction).toHaveBeenCalledTimes(2);
    }
  );
  it.each(["user", "viewer"] as const)(
    "%s lê mas não altera nem importa",
    async role => {
      expect(canManageOrderPackages(role)).toBe(false);
      const caller = orderPackagesRouter.createCaller(context(role));
      await caller.current({ organizacaoId: "ORG1" });
      await caller.history({ organizacaoId: "ORG1" });
      await expect(
        caller.append({
          organizacaoId: "ORG1",
          orders: 200,
          expectedRevisionId: null,
        })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        caller.previewImport({ text: "T001\t\t300" })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        caller.commitImport({ text: "T001\t\t300", expectedRevisions: [] })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(repositoryCalls.transaction).not.toHaveBeenCalled();
    }
  );
  it("anônimo não consulta histórico nem altera", async () => {
    const caller = orderPackagesRouter.createCaller(context(null));
    await expect(
      caller.current({ organizacaoId: "ORG1" })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      caller.history({ organizacaoId: "ORG1" })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      caller.append({
        organizacaoId: "ORG1",
        orders: 0,
        expectedRevisionId: null,
      })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(repositoryCalls.read).not.toHaveBeenCalled();
    expect(repositoryCalls.transaction).not.toHaveBeenCalled();
  });
  it.each([-1, 0.5, MAX_PACKAGE_ORDERS + 1, NaN, Infinity])(
    "valida número %s no servidor antes de escrever",
    async orders => {
      const caller = orderPackagesRouter.createCaller(context("admin"));
      await expect(
        caller.append({
          organizacaoId: "ORG1",
          orders,
          expectedRevisionId: null,
        })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(repositoryCalls.transaction).not.toHaveBeenCalled();
    }
  );
  it("não aceita ator/origem forjados pelo cliente", async () => {
    const { repo, records } = memory();
    repositoryCalls.transaction.mockImplementation(work => work(repo));
    await orderPackagesRouter.createCaller(context("contract_admin")).append({
      organizacaoId: "ORG1",
      orders: 10,
      expectedRevisionId: null,
      actorUserId: 999,
      actorName: "Forjado",
      source: "import",
      createdAt: 0,
    } as any);
    expect(records[0]).toMatchObject({
      actorUserId: actor.id,
      actorName: actor.name,
      source: "manual",
    });
    expect(records[0].createdAt).not.toBe(0);
  });
  it("erros de cabeçalho retornam BAD_REQUEST legível", async () => {
    await expect(
      orderPackagesRouter
        .createCaller(context("admin"))
        .previewImport({ text: "CodigoT\tOrganizacaoId\nT001\tORG1" })
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("Cabeçalho inválido"),
    });
  });
  it("API não oferece update/delete de versões", () => {
    expect(Object.keys(orderPackagesRouter._def.procedures)).toEqual([
      "current",
      "history",
      "append",
      "previewImport",
      "commitImport",
    ]);
  });
});

const splitHeader =
  "Código do cliente\tOrganização ID\tPacote de pedidos Coleta\tPacote de pedidos Full\n";

describe("pacotes Coleta/Full: layout e cobertura", () => {
  it.each([
    { text: "T001\t\t1000\t", orders: 1000, fullOrders: null },
    { text: "T001\t\t\t500", orders: null, fullOrders: 500 },
    { text: "T001\t\t1000\t500", orders: 1000, fullOrders: 500 },
    { text: "\tORG3\t0\t", orders: 0, fullOrders: null },
    { text: "\tORG3\t\t0", orders: null, fullOrders: 0 },
    { text: "T001\tORG1\t0\t0", orders: 0, fullOrders: 0 },
  ])(
    "aceita par $orders/$fullOrders com ou sem cabeçalho",
    ({ text, orders, fullOrders }) => {
      for (const input of [text, splitHeader + text]) {
        expect(parseOrderPackageImport(input)[0]).toMatchObject({
          orders,
          fullOrders,
          ordersProvided: true,
          fullOrdersProvided: true,
          error: null,
        });
        expect(preview(input).readyCount).toBe(1);
      }
    }
  );
  it("preserva Full vazio final, BOM e números de linha físicos", () => {
    const parsed = parseOrderPackageImport(
      "\uFEFF" + splitHeader + "T001\t\t1.000\t\r\n\r\n\tORG3\t\t2.000\r\n"
    );
    expect(parsed).toMatchObject([
      { line: 2, orders: 1000, fullOrders: null, error: null },
      { line: 4, orders: null, fullOrders: 2000, error: null },
    ]);
  });
  it("cabeçalho reordenado identifica Fulfillment e Coleta", () => {
    expect(
      parseOrderPackageImport(
        "Fulfillment\tOrganização ID\tColeta\n900\tORG3\t"
      )[0]
    ).toMatchObject({
      orders: null,
      fullOrders: 900,
      organizacaoId: "ORG3",
      error: null,
    });
  });
  it("Full omitido em formato antigo não é célula Full vazia", () => {
    expect(parseOrderPackageImport("T001\t\t100")[0]).toMatchObject({
      fullOrdersProvided: false,
    });
    expect(parseOrderPackageImport("T001\t\t100\t")[0]).toMatchObject({
      fullOrdersProvided: true,
    });
  });
  it("cabeçalho com Full exige a célula final mesmo vazia, sem inferir exclusão", () => {
    expect(
      parseOrderPackageImport(splitHeader + "T001\t\t100")[0].error
    ).toMatch(/colunas/);
  });
  it.each(["-1", "1,5", "1.5", "NaN", "Infinity", "2147483648"])(
    "rejeita Full inválido %s sem aceitar como ausente",
    full => {
      expect(parseOrderPackageImport(`T001\t\t100\t${full}`)[0].error).toMatch(
        /Full.*inteiro/
      );
    }
  );
  it("Coleta inválida não é ausência mesmo quando Full está preenchido", () => {
    expect(parseOrderPackageImport("T001\t\t-1\t500")[0].error).toMatch(
      /Coleta.*inteiro/
    );
  });
  it("ambos vazios são rejeitados, não convertidos para zero", () => {
    expect(preview("T001\t\t\t")).toMatchObject({
      errorCount: 1,
      readyCount: 0,
    });
  });
  it("cabeçalhos duplicados Full ou Coleta são rejeitados", () => {
    expect(() =>
      parseOrderPackageImport("Código\tFull\tFulfillment\nT001\t1\t2")
    ).toThrow(/repetidas/);
    expect(() =>
      parseOrderPackageImport("Código\tPacote\tColeta\nT001\t1\t2")
    ).toThrow(/repetidas/);
  });
  it.each([
    {
      orders: 100,
      full: null,
      coverage: "Pacote compartilhado entre Coleta e Full.",
    },
    {
      orders: 0,
      full: null,
      coverage: "Pacote compartilhado entre Coleta e Full.",
    },
    { orders: null, full: 0, coverage: "Somente Full; sem pacote de Coleta." },
    {
      orders: 100,
      full: 50,
      coverage: "Pacotes separados para Coleta e Full.",
    },
    { orders: 0, full: 0, coverage: "Pacotes separados para Coleta e Full." },
    { orders: null, full: null, coverage: "Pacotes não cadastrados." },
  ])(
    "cobertura $orders/$full sem duplicar quantidades",
    ({ orders, full, coverage }) => {
      expect(getOrderPackageCoverage(orders, full)).toBe(coverage);
    }
  );
});

describe("pacotes Coleta/Full: preview e histórico seguros", () => {
  it("layout antigo preserva Full atual e apresenta o par efetivo", () => {
    const result = preview(
      "T001\t\t200",
      new Map([["org1", record(100, 1, "ORG1", 500)]])
    );
    expect(result.rows[0]).toMatchObject({
      orders: 200,
      fullOrders: 500,
      previousOrders: 100,
      previousFullOrders: 500,
      status: "ready",
      message: expect.stringContaining("Full omitida"),
    });
  });
  it("cabeçalho somente Full preserva Coleta omitida", () => {
    const result = preview(
      "Código\tFull\nT001\t600",
      new Map([["org1", record(100, 1, "ORG1", 500)]])
    );
    expect(result.rows[0]).toMatchObject({
      orders: 100,
      fullOrders: 600,
      ordersProvided: false,
      status: "ready",
    });
  });
  it("Full explicitamente vazio cria snapshot sem Full, preservando versão anterior", async () => {
    const original = record(100, 1, "ORG1", 500);
    const { repo, records } = memory([original]);
    const result = await commitOrderPackageImport(
      repo,
      {
        text: "T001\t\t100\t",
        expectedRevisions: [{ organizacaoId: "ORG1", revisionId: 1 }],
      },
      actor
    );
    expect(result.inserted).toBe(1);
    expect(records[0]).toEqual(original);
    expect(records[1]).toMatchObject({
      orders: 100,
      fullOrders: null,
      previousOrders: 100,
      previousFullOrders: 500,
    });
  });
  it("diferença somente em Full é conflito entre linhas da mesma organização", () => {
    expect(preview("T001\t\t100\t500\nT002\t\t100\t600")).toMatchObject({
      readyCount: 0,
      errorCount: 2,
    });
  });
  it("null e zero em Full conflitam entre linhas, não deduplicam", () => {
    expect(preview("T001\t\t100\t\nT002\t\t100\t0")).toMatchObject({
      readyCount: 0,
      errorCount: 2,
    });
  });
  it("deduplica Full-only igual para diferentes códigos da mesma organização", () => {
    expect(preview("T001\t\t\t500\nT002\t\t\t500")).toMatchObject({
      readyCount: 1,
      duplicateCount: 1,
    });
  });
  it("par igual com Full não produz nova versão", () => {
    expect(
      preview(
        "T001\t\t100\t500",
        new Map([["org1", record(100, 1, "ORG1", 500)]])
      )
    ).toMatchObject({ readyCount: 0, unchangedCount: 1 });
  });
  it("importação antiga igual não remove Full nem cria versão", () => {
    expect(
      preview("T001\t\t100", new Map([["org1", record(100, 1, "ORG1", 500)]]))
    ).toMatchObject({ readyCount: 0, unchangedCount: 1 });
  });
  it("mudança manual somente Full registra antes/depois e ator", async () => {
    const original = record(100, 1, "ORG1", 500);
    const { repo, records } = memory([original]);
    await appendOrderPackage(
      repo,
      {
        organizacaoId: "ORG1",
        orders: 100,
        fullOrders: 600,
        expectedRevisionId: 1,
      },
      actor
    );
    expect(records[0]).toEqual(original);
    expect(records[1]).toMatchObject({
      orders: 100,
      previousOrders: 100,
      fullOrders: 600,
      previousFullOrders: 500,
      actorUserId: actor.id,
      source: "manual",
    });
  });
  it.each([
    { orders: null, fullOrders: 500 },
    { orders: 100, fullOrders: null },
    { orders: 100, fullOrders: 500 },
    { orders: null, fullOrders: 0 },
  ])(
    "append aceita par $orders/$fullOrders sem copiar Coleta em Full",
    async values => {
      const { repo, records } = memory();
      await appendOrderPackage(
        repo,
        { organizacaoId: "ORG3", ...values, expectedRevisionId: null },
        actor
      );
      expect(records[0]).toMatchObject({
        ...values,
        previousOrders: null,
        previousFullOrders: null,
      });
    }
  );
  it("chamada antiga de append preserva Full atual", async () => {
    const { repo, records } = memory([record(100, 1, "ORG1", 500)]);
    await appendOrderPackage(
      repo,
      { organizacaoId: "ORG1", orders: 200, expectedRevisionId: 1 },
      actor
    );
    expect(records[1]).toMatchObject({
      orders: 200,
      fullOrders: 500,
      previousFullOrders: 500,
    });
  });
  it("par igual em retry stale é idempotente", async () => {
    const { repo, records } = memory([record(null, 1, "ORG1", 500)]);
    expect(
      await appendOrderPackage(
        repo,
        {
          organizacaoId: "ORG1",
          orders: null,
          fullOrders: 500,
          expectedRevisionId: null,
        },
        actor
      )
    ).toMatchObject({ changed: false });
    expect(records).toHaveLength(1);
    expect(repo.insert).not.toHaveBeenCalled();
  });
  it("edição stale apenas Full é recusada sem alterar histórico", async () => {
    const { repo, records } = memory([record(100, 1, "ORG1", 500)]);
    await expect(
      appendOrderPackage(
        repo,
        {
          organizacaoId: "ORG1",
          orders: 100,
          fullOrders: 600,
          expectedRevisionId: null,
        },
        actor
      )
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(records).toHaveLength(1);
    expect(repo.insert).not.toHaveBeenCalled();
  });
  it("importação Full-only registra Coleta ausente e reimportação é idempotente", async () => {
    const { repo, records } = memory([record(100, 1, "ORG1", 500)]);
    const input = {
      text: "T001\t\t\t700",
      expectedRevisions: [{ organizacaoId: "ORG1", revisionId: 1 }],
    };
    expect(await commitOrderPackageImport(repo, input, actor)).toMatchObject({
      inserted: 1,
    });
    expect(records[1]).toMatchObject({
      orders: null,
      fullOrders: 700,
      previousOrders: 100,
      previousFullOrders: 500,
      source: "import",
    });
    expect(await commitOrderPackageImport(repo, input, actor)).toMatchObject({
      inserted: 0,
      unchanged: 1,
    });
    expect(records).toHaveLength(2);
  });
  it("mudança concorrente em Full invalida lote inclusive com outras organizações prontas", async () => {
    const { repo, records } = memory([record(100, 2, "ORG1", 600)]);
    await expect(
      commitOrderPackageImport(
        repo,
        {
          text: "T003\t\t\t300\nT001\t\t100\t500",
          expectedRevisions: [
            { organizacaoId: "ORG2", revisionId: null },
            { organizacaoId: "ORG1", revisionId: 1 },
          ],
        },
        actor
      )
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(records).toHaveLength(1);
    expect(repo.insert).not.toHaveBeenCalled();
  });
  it("both-null no serviço não cria versão", async () => {
    const { repo, records } = memory();
    await expect(
      appendOrderPackage(
        repo,
        {
          organizacaoId: "ORG3",
          orders: null,
          fullOrders: null,
          expectedRevisionId: null,
        },
        actor
      )
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(records).toHaveLength(0);
    expect(repo.insert).not.toHaveBeenCalled();
  });
});

describe("pacotes Coleta/Full: validação tRPC", () => {
  it.each([-1, 0.5, MAX_PACKAGE_ORDERS + 1, NaN, Infinity])(
    "Full %s é validado antes da transação",
    async fullOrders => {
      await expect(
        orderPackagesRouter
          .createCaller(context("admin"))
          .append({
            organizacaoId: "ORG3",
            orders: 100,
            fullOrders,
            expectedRevisionId: null,
          })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(repositoryCalls.transaction).not.toHaveBeenCalled();
    }
  );
  it("par explicitamente vazio é recusado antes da transação", async () => {
    await expect(
      orderPackagesRouter
        .createCaller(context("admin"))
        .append({
          organizacaoId: "ORG3",
          orders: null,
          fullOrders: null,
          expectedRevisionId: null,
        })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(repositoryCalls.transaction).not.toHaveBeenCalled();
  });
  it.each(["admin", "contract_admin"] as const)(
    "%s pode gravar Full-only sem Coleta",
    async role => {
      const { repo, records } = memory();
      repositoryCalls.transaction.mockImplementation(work => work(repo));
      await orderPackagesRouter
        .createCaller(context(role))
        .append({
          organizacaoId: "ORG3",
          orders: null,
          fullOrders: 0,
          expectedRevisionId: null,
        });
      expect(records[0]).toMatchObject({
        orders: null,
        fullOrders: 0,
        actorUserId: actor.id,
      });
    }
  );
  it.each(["user", "viewer"] as const)(
    "%s continua sem permissão para Full",
    async role => {
      await expect(
        orderPackagesRouter
          .createCaller(context(role))
          .append({
            organizacaoId: "ORG3",
            orders: null,
            fullOrders: 500,
            expectedRevisionId: null,
          })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(repositoryCalls.transaction).not.toHaveBeenCalled();
    }
  );
});
