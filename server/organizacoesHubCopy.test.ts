import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import {
  formatOrganizationExternalContacts,
  type OrganizationExternalContact,
} from "../shared/organizationContactExport";
import { MAX_PACKAGE_EXPORT_BATCH_ROWS } from "../shared/orderPackages";
import { formatTenantErps } from "../shared/hubErpExport";

const sourcePath = new URL("../client/src/pages/OrganizacoesHub.tsx", import.meta.url);
const sourceFile = ts.createSourceFile(
  sourcePath.pathname,
  readFileSync(sourcePath, "utf8"),
  ts.ScriptTarget.ES2022,
  true,
  ts.ScriptKind.TSX,
);

function findVariable(name: string): ts.VariableDeclaration {
  const matches: ts.VariableDeclaration[] = [];
  function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name) {
      matches.push(node);
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  if (matches.length !== 1) {
    throw new Error(`Esperada uma declaração AST de ${name}; encontradas ${matches.length}`);
  }
  return matches[0];
}

const handlerInitializer = findVariable("handleCopyToClipboard").initializer;
if (!handlerInitializer) {
  throw new Error("handleCopyToClipboard sem initializer no AST de OrganizacoesHub.tsx");
}
// Execute the actual handler, without importing/rendering the page or rewriting its source.
const handlerJs = ts.transpileModule(
  "const copy = " + handlerInitializer.getText(sourceFile) + "; copy;",
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } },
).outputText;

const latestFatLabel = "11/2026";
const latestGmvLabel = "10/2026";

type OrganizationFixture = {
  organizacao_id: string;
  tenant_id: string;
  nome: string;
  categoria_principal?: string | null;
  plano: string;
  mrr: string | number;
  ultimo_gmv: string | number;
  faturamento: string | number;
  receita_contabil: string | number;
  total_clientes: number;
  codigos_clientes: string;
  ultima_atividade: string | null;
  cliente_nao_localizado: number;
  tem_fat_sem_contrato: number;
};

function organization(overrides: Partial<OrganizationFixture> = {}): OrganizationFixture {
  return {
    organizacao_id: "org-z",
    tenant_id: "tenant-42",
    nome: "Loja São João, Matriz",
    categoria_principal: "Vestuário, Calçados e Acessórios",
    plano: "Plano Avançado",
    mrr: "1234.56",
    ultimo_gmv: "98765.43",
    faturamento: "2100.90",
    receita_contabil: "2200.10",
    total_clientes: 2,
    codigos_clientes: "T-02, T-19",
    ultima_atividade: "2026-11-17T12:00:00",
    cliente_nao_localizado: 1,
    tem_fat_sem_contrato: 1,
    ...overrides,
  };
}

const contactsMap: Record<string, OrganizationExternalContact[]> = {
  "org-z": [
    { nome: "Ana Sá", telefone: "(11) 99999-0000", email: "ana@example.com" },
    { nome: "João Lima", telefone: "", email: "joao@example.com" },
  ],
  // A contact for an excluded organization must not become an exported row.
  "org-excluida": [{ nome: "Não exportar", telefone: "", email: "fora@example.com" }],
};
const expectedContacts = "1) Ana Sá | Tel: (11) 99999-0000 | E-mail: ana@example.com • 2) João Lima | E-mail: joao@example.com";
const erpsByTenant: Record<string, string[]> = {
  "tenant-42": ["Bling", "Tiny"],
  "tenant-fora": ["Não exportar"],
};
type ExportPackage = { orders?: number | null; fullOrders?: number | null };
const packagesMap: Record<string, ExportPackage> = {
  "org-z": { orders: 1500, fullOrders: 6000 },
  "org-excluida": { orders: 999, fullOrders: 999 },
};

type CopyOptions = {
  packagesMap?: Record<string, ExportPackage>;
  packageErrorOnCall?: number;
  contactsError?: Error;
  erpsByTenant?: Record<string, string[]>;
};

function expectedHeaders(showReceitaCol: boolean) {
  return [
    "Organização ID", "Tenant ID", "Organização", "Categoria principal", "Plano", "ERP",
    "Limite de pedidos Coleta", "Limite de pedidos Full",
    "Contrato Lexos", `GMV (${latestGmvLabel})`, `Faturamento (${latestFatLabel})`,
    ...(showReceitaCol ? [`Receita Contábil (${latestFatLabel})`] : []),
    "Clientes", "Códigos Clientes", "Contatos do cliente", "Última Atividade", "Inconsistências",
  ];
}

function expectedRichRow(showReceitaCol: boolean, category: string) {
  return [
    "org-z", "tenant-42", "Loja São João, Matriz", category, "Plano Avançado", "Bling; Tiny",
    "1500", "6000",
    "1234,56", "98765,43", "2100,90", ...(showReceitaCol ? ["2200,10"] : []),
    "2", "T-02, T-19", expectedContacts, "17/11/2026",
    "Sem acesso ao faturamento, Fat s/ Contrato",
  ];
}

function createCopyHarness(filtered: OrganizationFixture[], showReceitaCol: boolean, options: CopyOptions = {}) {
  const fetch = vi.fn().mockResolvedValue(contactsMap);
  if (options.contactsError) fetch.mockRejectedValue(options.contactsError);
  const packageError = new Error("Falha sintética na consulta de pacotes");
  let packageCalls = 0;
  const packageFetch = vi.fn(async ({ organizacaoIds }: { organizacaoIds: string[] }) => {
    packageCalls++;
    if (packageCalls === options.packageErrorOnCall) throw packageError;
    const currentPackages = options.packagesMap ?? packagesMap;
    return Object.fromEntries(organizacaoIds
      .filter(id => Object.hasOwn(currentPackages, id))
      .map(id => [id, currentPackages[id]]));
  });
  const erpFetch = vi.fn().mockResolvedValue(options.erpsByTenant ?? erpsByTenant);
  const writeText = vi.fn().mockResolvedValue(undefined);
  const setIsCopying = vi.fn();
  const toast = { success: vi.fn(), error: vi.fn() };
  const consoleMock = { error: vi.fn() };
  const copy = runInNewContext(handlerJs, {
    // Only the two export endpoints are available; per-organization queries must fail.
    trpcUtils: {
      contatos_crud: { externalContactsMap: { fetch } },
      orderPackages: { currentForExport: { fetch: packageFetch } },
      organizacoesHub: { erpsByTenantMap: { fetch: erpFetch } },
    },
    MAX_PACKAGE_EXPORT_BATCH_ROWS,
    filtered,
    // Deliberately different from filtered: the handler must neither export all orgs nor paginate.
    orgs: [organization({ organizacao_id: "org-excluida" }), ...filtered],
    paginatedOrgs: filtered.slice(0, 1),
    latestFatLabel,
    latestGmvLabel,
    showReceitaCol,
    setIsCopying,
    getFatScenario: () => null,
    isSemFatUltimoMes: () => false,
    isContratoNovo: () => false,
    formatOrganizationExternalContacts,
    formatTenantErps,
    navigator: { clipboard: { writeText } },
    toast,
    console: consoleMock,
  }, { timeout: 1000 }) as () => Promise<void>;

  return { copy, fetch, erpFetch, packageFetch, packageError, writeText, setIsCopying, toast, consoleMock };
}

async function executeCopy(filtered: OrganizationFixture[], showReceitaCol: boolean, options: CopyOptions = {}) {
  const { copy, fetch, erpFetch, packageFetch, writeText, setIsCopying, toast, consoleMock } = createCopyHarness(filtered, showReceitaCol, options);
  await copy();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith();
  expect(erpFetch.mock.calls).toEqual([[undefined, { staleTime: 0 }]]);
  const ids = [...new Set(filtered.map(org => org.organizacao_id.trim().toLowerCase()).filter(Boolean))];
  const expectedCalls = [];
  for (let start = 0; start < ids.length; start += MAX_PACKAGE_EXPORT_BATCH_ROWS) {
    expectedCalls.push([{ organizacaoIds: ids.slice(start, start + MAX_PACKAGE_EXPORT_BATCH_ROWS) }, { staleTime: 0 }]);
  }
  expect(packageFetch.mock.calls).toEqual(expectedCalls);
  expect(writeText).toHaveBeenCalledTimes(1);
  expect(toast.error).not.toHaveBeenCalled();
  expect(consoleMock.error).not.toHaveBeenCalled();
  expect(toast.success).toHaveBeenCalledTimes(1);
  expect(toast.success).toHaveBeenCalledWith(
    `${filtered.length} organizações copiadas para a área de transferência`,
  );
  expect(setIsCopying.mock.calls).toEqual([[true], [false]]);
  const text = writeText.mock.calls[0][0] as string;
  const rows = text.split("\n").map(line => line.split("\t"));
  expect(rows[0]).toEqual(expectedHeaders(showReceitaCol));
  expect(rows).toHaveLength(filtered.length + 1);
  for (const row of rows) expect(row).toHaveLength(rows[0].length);
  return rows;
}

describe.each([false, true])("Organizações Hub: Copiar tudo, showReceitaCol=%s", showReceitaCol => {
  it("insere categoria após Organização e preserva vírgulas, acentos e todas as outras células", async () => {
    const rows = await executeCopy([organization()], showReceitaCol);
    expect(rows[1]).toEqual(expectedRichRow(showReceitaCol, "Vestuário, Calçados e Acessórios"));
  });

  it.each([null, undefined])("exporta categoria %s como célula vazia, sem deslocar Plano ou demais colunas", async category => {
    const rows = await executeCopy([organization({ categoria_principal: category })], showReceitaCol);
    expect(rows[1]).toEqual(expectedRichRow(showReceitaCol, ""));
    expect(rows[1][3]).toBe("");
    expect(rows[1][4]).toBe("Plano Avançado");
    expect(rows[1][5]).toBe("Bling; Tiny");
  });

  it("higieniza tabs, CR e LF da categoria e remove espaços nas extremidades", async () => {
    const rows = await executeCopy([
      organization({ categoria_principal: " \tModa,\r\ncalçados\tacessórios\n " }),
    ], showReceitaCol);
    expect(rows[1]).toEqual(expectedRichRow(showReceitaCol, "Moda, calçados acessórios"));
  });

  it("usa todas as fixtures filtered na ordem recebida, sem incluir organizações extras nem mudar contatos/defaults", async () => {
    const filtered = [
      organization(),
      organization({
        organizacao_id: "org-a",
        tenant_id: "tenant-7",
        nome: "Outra Organização",
        categoria_principal: null,
        plano: "",
        mrr: 0,
        ultimo_gmv: 0,
        faturamento: 0,
        receita_contabil: 0,
        total_clientes: 0,
        codigos_clientes: "",
        ultima_atividade: null,
        cliente_nao_localizado: 0,
        tem_fat_sem_contrato: 0,
      }),
    ];
    const rows = await executeCopy(filtered, showReceitaCol);
    expect(rows.slice(1).map(row => row[0])).toEqual(["org-z", "org-a"]);
    expect(rows[1]).toEqual(expectedRichRow(showReceitaCol, "Vestuário, Calçados e Acessórios"));
    expect(rows[2]).toEqual([
      "org-a", "tenant-7", "Outra Organização", "", "", "", "", "", "0", "0", "0",
      ...(showReceitaCol ? ["0"] : []), "0", "", "", "", "",
    ]);
  });

  it.each([
    { label: "ambos", limits: { orders: 2147483647, fullOrders: 1200000 }, expected: ["2147483647", "1200000"] },
    { label: "somente Coleta, sem repetir limite em Full", limits: { orders: 1500, fullOrders: null }, expected: ["1500", ""] },
    { label: "somente Full", limits: { orders: null, fullOrders: 6000 }, expected: ["", "6000"] },
    { label: "ambos zero", limits: { orders: 0, fullOrders: 0 }, expected: ["0", "0"] },
    { label: "somente Coleta zero", limits: { orders: 0, fullOrders: null }, expected: ["0", ""] },
    { label: "somente Full zero", limits: { orders: null, fullOrders: 0 }, expected: ["", "0"] },
    { label: "limites nulos", limits: { orders: null, fullOrders: null }, expected: ["", ""] },
    { label: "limites undefined", limits: {}, expected: ["", ""] },
  ])("exporta $label em dígitos simples e preserva demais campos", async ({ limits, expected }) => {
    const rows = await executeCopy([organization()], showReceitaCol, { packagesMap: { "org-z": limits } });
    const expectedRow = expectedRichRow(showReceitaCol, "Vestuário, Calçados e Acessórios");
    expectedRow.splice(6, 2, ...expected);
    expect(rows[1]).toEqual(expectedRow);
  });

  it("exporta organização sem versão com ambos os limites vazios", async () => {
    const rows = await executeCopy([organization()], showReceitaCol, { packagesMap: {} });
    const expectedRow = expectedRichRow(showReceitaCol, "Vestuário, Calçados e Acessórios");
    expectedRow.splice(6, 2, "", "");
    expect(rows[1]).toEqual(expectedRow);
  });

  it("deduplica IDs lower/trim, ignora IDs vazios e preserva todas as linhas filtered", async () => {
    const ids = [" ORG-Z ", "org-z", "OrG-Z", "org-a", "", "   "];
    const rows = await executeCopy(ids.map(organizacao_id => organization({ organizacao_id })), showReceitaCol, {
      packagesMap: { "org-z": { orders: 4500, fullOrders: 7000 }, "org-a": { orders: null, fullOrders: 8000 } },
    });
    const contactsIndex = expectedHeaders(showReceitaCol).indexOf("Contatos do cliente");
    expect(rows.slice(1).map(row => row[0])).toEqual(ids);
    for (const [index, id] of ids.entries()) {
      const expectedRow = expectedRichRow(showReceitaCol, "Vestuário, Calçados e Acessórios");
      expectedRow[0] = id;
      expectedRow[contactsIndex] = id === "org-z" ? expectedContacts : "";
      const limits = id.trim().toLowerCase() === "org-z" ? ["4500", "7000"] : id === "org-a" ? ["", "8000"] : ["", ""];
      expectedRow.splice(6, 2, ...limits);
      expect(rows[index + 1]).toEqual(expectedRow);
    }
  });

  it("consulta 1001 organizações em lotes 1000+1, não por organização nem somente paginated", async () => {
    expect(MAX_PACKAGE_EXPORT_BATCH_ROWS).toBe(1000);
    const filtered = Array.from({ length: 1001 }, (_, index) => organization({ organizacao_id: `org-${index}` }));
    const currentPackages = Object.fromEntries(filtered.map((org, index) => [org.organizacao_id, { orders: index, fullOrders: index + 10000 }]));
    const rows = await executeCopy(filtered, showReceitaCol, { packagesMap: currentPackages });
    const contactsIndex = expectedHeaders(showReceitaCol).indexOf("Contatos do cliente");
    for (const [index, org] of filtered.entries()) {
      const expectedRow = expectedRichRow(showReceitaCol, "Vestuário, Calçados e Acessórios");
      expectedRow[0] = org.organizacao_id;
      expectedRow[contactsIndex] = "";
      expectedRow.splice(6, 2, String(index), String(index + 10000));
      expect(rows[index + 1]).toEqual(expectedRow);
    }
  });

  it("busca pacotes atuais em cada clique com staleTime zero", async () => {
    const currentPackages = { "org-z": { orders: 1500, fullOrders: 6000 } };
    const harness = createCopyHarness([organization()], showReceitaCol, { packagesMap: currentPackages });
    await harness.copy();
    currentPackages["org-z"] = { orders: 2000, fullOrders: 8000 };
    await harness.copy();
    expect(harness.packageFetch.mock.calls).toEqual([
      [{ organizacaoIds: ["org-z"] }, { staleTime: 0 }],
      [{ organizacaoIds: ["org-z"] }, { staleTime: 0 }],
    ]);
    expect(harness.fetch).toHaveBeenCalledTimes(2);
    expect(harness.writeText).toHaveBeenCalledTimes(2);
    const expectedRow = expectedRichRow(showReceitaCol, "Vestuário, Calçados e Acessórios");
    expect((harness.writeText.mock.calls[0][0] as string).split("\n")[1].split("\t")).toEqual(expectedRow);
    expectedRow.splice(6, 2, "2000", "8000");
    expect((harness.writeText.mock.calls[1][0] as string).split("\n")[1].split("\t")).toEqual(expectedRow);
    expect(harness.toast.error).not.toHaveBeenCalled();
    expect(harness.toast.success).toHaveBeenCalledTimes(2);
    expect(harness.setIsCopying.mock.calls).toEqual([[true], [false], [true], [false]]);
  });

  it.each([1, 2])("não escreve clipboard parcial se consulta de pacotes falhar no lote %s", async packageErrorOnCall => {
    const filtered = Array.from({ length: 1001 }, (_, index) => organization({ organizacao_id: `org-${index}` }));
    const harness = createCopyHarness(filtered, showReceitaCol, {
      packageErrorOnCall,
      packagesMap: { "org-0": { orders: 1500, fullOrders: 6000 }, "org-1000": { orders: 0, fullOrders: 0 } },
    });
    await harness.copy();
    expect(harness.fetch).toHaveBeenCalledTimes(1);
    expect(harness.packageFetch).toHaveBeenCalledTimes(packageErrorOnCall);
    expect(harness.writeText).not.toHaveBeenCalled();
    expect(harness.toast.success).not.toHaveBeenCalled();
    expect(harness.toast.error).toHaveBeenCalledTimes(1);
    expect(harness.toast.error).toHaveBeenCalledWith("Erro ao copiar dados", { duration: 10000 });
    expect(harness.consoleMock.error).toHaveBeenCalledTimes(1);
    expect(harness.consoleMock.error).toHaveBeenCalledWith(harness.packageError);
    expect(harness.setIsCopying.mock.calls).toEqual([[true], [false]]);
  });

  it.each([
    { label: "um ERP", map: { "tenant-42": ["Bling"] }, expected: "Bling" },
    { label: "vários ERPs na ordem do mapa", map: { "tenant-42": ["Bling", "Omie", "Tiny"] }, expected: "Bling; Omie; Tiny" },
    { label: "tenant sem ERP importado", map: { "tenant-7": ["Bling"] }, expected: "" },
    { label: "mapa vazio", map: {}, expected: "" },
  ])("coluna ERP: $label", async ({ map, expected }) => {
    const rows = await executeCopy([organization()], showReceitaCol, { erpsByTenant: map });
    const erpIndex = expectedHeaders(showReceitaCol).indexOf("ERP");
    expect(erpIndex).toBe(5);
    const expectedRow = expectedRichRow(showReceitaCol, "Vestuário, Calçados e Acessórios");
    expectedRow[erpIndex] = expected;
    expect(rows[1]).toEqual(expectedRow);
  });

  it("preserva erro de contatos externos sem escrever clipboard parcial", async () => {
    const contactsError = new Error("Falha sintética nos contatos externos");
    const harness = createCopyHarness([organization()], showReceitaCol, { contactsError });
    await harness.copy();
    expect(harness.fetch).toHaveBeenCalledTimes(1);
    expect(harness.erpFetch).not.toHaveBeenCalled();
    expect(harness.packageFetch).not.toHaveBeenCalled();
    expect(harness.writeText).not.toHaveBeenCalled();
    expect(harness.toast.success).not.toHaveBeenCalled();
    expect(harness.toast.error).toHaveBeenCalledTimes(1);
    expect(harness.toast.error).toHaveBeenCalledWith("Erro ao copiar dados", { duration: 10000 });
    expect(harness.consoleMock.error).toHaveBeenCalledTimes(1);
    expect(harness.consoleMock.error).toHaveBeenCalledWith(contactsError);
    expect(harness.setIsCopying.mock.calls).toEqual([[true], [false]]);
  });
});

it("mantém botão Copiar tudo protegido por canExport/useCanExport", () => {
  expect(findVariable("canExport").initializer?.getText(sourceFile)).toBe("useCanExport()");
  const buttons: ts.JsxElement[] = [];
  function visit(node: ts.Node) {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(sourceFile) === "Button") {
      const handler = node.openingElement.attributes.properties.find(attribute =>
        ts.isJsxAttribute(attribute)
        && attribute.name.getText(sourceFile) === "onClick"
        && attribute.initializer
        && ts.isJsxExpression(attribute.initializer)
        && attribute.initializer.expression?.getText(sourceFile) === "handleCopyToClipboard",
      );
      if (handler) buttons.push(node);
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  expect(buttons).toHaveLength(1);
  let guarded = false;
  for (let parent = buttons[0].parent; parent; parent = parent.parent) {
    if (ts.isBinaryExpression(parent)
      && parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
      && ts.isIdentifier(parent.left)
      && parent.left.text === "canExport") {
      guarded = true;
    }
  }
  expect(guarded).toBe(true);
});
