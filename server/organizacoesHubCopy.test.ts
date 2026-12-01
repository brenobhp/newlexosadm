import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import {
  formatOrganizationExternalContacts,
  type OrganizationExternalContact,
} from "../shared/organizationContactExport";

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

function expectedHeaders(showReceitaCol: boolean) {
  return [
    "Organização ID", "Tenant ID", "Organização", "Categoria principal", "Plano",
    "Contrato Lexos", `GMV (${latestGmvLabel})`, `Faturamento (${latestFatLabel})`,
    ...(showReceitaCol ? [`Receita Contábil (${latestFatLabel})`] : []),
    "Clientes", "Códigos Clientes", "Contatos do cliente", "Última Atividade", "Inconsistências",
  ];
}

function expectedRichRow(showReceitaCol: boolean, category: string) {
  return [
    "org-z", "tenant-42", "Loja São João, Matriz", category, "Plano Avançado",
    "1234,56", "98765,43", "2100,90", ...(showReceitaCol ? ["2200,10"] : []),
    "2", "T-02, T-19", expectedContacts, "17/11/2026",
    "Sem acesso ao faturamento, Fat s/ Contrato",
  ];
}

async function executeCopy(filtered: OrganizationFixture[], showReceitaCol: boolean) {
  const fetch = vi.fn().mockResolvedValue(contactsMap);
  const writeText = vi.fn().mockResolvedValue(undefined);
  const setIsCopying = vi.fn();
  const toast = { success: vi.fn(), error: vi.fn() };
  const consoleMock = { error: vi.fn() };
  const copy = runInNewContext(handlerJs, {
    // No other endpoints are provided: new queries make the success assertions fail.
    trpcUtils: { contatos_crud: { externalContactsMap: { fetch } } },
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
    navigator: { clipboard: { writeText } },
    toast,
    console: consoleMock,
  }, { timeout: 1000 }) as () => Promise<void>;

  await copy();

  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith();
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
      "org-a", "tenant-7", "Outra Organização", "", "", "0", "0", "0",
      ...(showReceitaCol ? ["0"] : []), "0", "", "", "", "",
    ]);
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
