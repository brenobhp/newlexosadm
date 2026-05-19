import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Upload,
  Eye,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";

type ImportResult = {
  inserted: number;
  updated: number;
  errors: { line: number; error: string }[];
};

// Column mappings for each entity
const COLUMN_MAPS: Record<string, Record<string, string>> = {
  clientes: {
    "Código": "codigo_t",
    "Nome": "nome",
    "Nome Fantasia": "nome_fantasia",
    "Unidade": "unidade",
    "CNPJ": "cnpj",
    "Ativo": "ativo",
    "MRR Real": "mrr_real",
  },
  planos: {
    "Código do Produto": "codigo_produto",
    "Descrição do Produto": "descricao_produto",
    "Tipo Contrato": "tipo_contrato",
    "Agrupador": "agrupador",
    "Produto": "produto",
    "Plano": "plano",
  },
  contratos: {
    "Código do Cadastro do Cliente": "codigo_t",
    "Número do Contrato": "numero_contrato",
    "Código do Agrupador": "codigo_agrupador",
    "Agrupador": "agrupador",
    "Data de Assinatura do Item": "data_assinatura_item",
    "Centro de Custo": "centro_custo",
    "Código do Produto": "codigo_produto",
    "Descrição do Produto": "descricao_produto",
    "Descrição do Grupo de Produto": "descricao_grupo_produto",
    "Número da Proposta": "numero_proposta",
    "Quantidade do Item": "quantidade_item",
    "Valor Unitário": "valor_unitario",
    "Valor Total Bruto do Contrato": "valor_total_bruto",
    "Valor total do Contrato": "valor_total_contrato",
    "Status do Contrato": "status_contrato",
    "Data de Situação": "data_situacao",
  },
  organizacoes: {
    "OrganizacaoId": "organizacao_id",
    "organizacaoId": "organizacao_id",
    "organizacao_id": "organizacao_id",
    "Organizacao": "organizacao",
    "Organizacão": "organizacao",
    "Organização": "organizacao",
    "organizacao": "organizacao",
    "TenantId": "tenant_id",
    "tenantId": "tenant_id",
    "tenant_id": "tenant_id",
    "Tenant Id": "tenant_id",
    "CodigoT": "codigo_t",
    "CodigoTotvs": "codigo_t",
    "codigoTotvs": "codigo_t",
    "Codigo Totvs": "codigo_t",
    "Código Totvs": "codigo_t",
    "Código T": "codigo_t",
    "Codigo T": "codigo_t",
    "codigo_t": "codigo_t",
  },
};

// Months detection for receita contabil
const MONTH_PATTERNS: Record<string, string> = {
  "jan": "JAN", "fev": "FEV", "mar": "MAR", "abr": "ABR",
  "mai": "MAI", "jun": "JUN", "jul": "JUL", "ago": "AGO",
  "set": "SET", "out": "OUT", "nov": "NOV", "dez": "DEZ",
};

function parseTabSeparated(text: string): { headers: string[]; rows: string[][] } {
  const lines = text.trim().split("\n").filter((l) => l.trim());
  if (lines.length === 0) return { headers: [], rows: [] };
  const headers = lines[0].split("\t").map((h) => h.trim());
  const rows = lines.slice(1).map((line) => line.split("\t").map((c) => c.trim()));
  return { headers, rows };
}

function mapRows(headers: string[], rows: string[][], columnMap: Record<string, string>): any[] {
  return rows.map((row) => {
    const obj: any = {};
    headers.forEach((header, idx) => {
      const mappedKey = columnMap[header];
      if (mappedKey && row[idx] !== undefined) {
        obj[mappedKey] = row[idx] || null;
      }
    });
    return obj;
  });
}

function parseReceitaContabil(headers: string[], rows: string[][]): any[] {
  const result: any[] = [];
  const codigoTIdx = headers.findIndex((h) => h.toLowerCase().includes("código t") || h.toLowerCase() === "codigo t" || h.toLowerCase() === "código t");
  const clienteIdx = headers.findIndex((h) => h.toLowerCase() === "cliente");

  // Detect month columns
  const monthColumns: { idx: number; mes: string; ano: number }[] = [];
  headers.forEach((header, idx) => {
    if (idx === codigoTIdx || idx === clienteIdx) return;
    const headerLower = header.toLowerCase().trim();
    if (headerLower.includes("total")) return; // Ignore Total Geral

    for (const [pattern, mesCode] of Object.entries(MONTH_PATTERNS)) {
      if (headerLower.startsWith(pattern)) {
        // Try to extract year from header like "jan./26" or "JAN"
        const yearMatch = header.match(/[./](\d{2,4})/);
        let ano = new Date().getFullYear();
        if (yearMatch) {
          const yearStr = yearMatch[1];
          ano = yearStr.length === 2 ? 2000 + parseInt(yearStr) : parseInt(yearStr);
        }
        monthColumns.push({ idx, mes: mesCode, ano });
        break;
      }
    }
  });

  rows.forEach((row) => {
    const codigoT = codigoTIdx >= 0 ? row[codigoTIdx]?.trim() : null;
    const clienteNome = clienteIdx >= 0 ? row[clienteIdx]?.trim() : null;
    if (!codigoT) return;

    monthColumns.forEach(({ idx, mes, ano }) => {
      const rawValue = row[idx]?.trim();
      if (!rawValue || rawValue === "" || rawValue === "0") return;
      // Clean non-numeric chars except dots, commas, minus
      let cleaned = rawValue.replace(/[^\d.,\-]/g, "");
      if (!cleaned) return;
      // Brazilian format: dots are thousand separators, comma is decimal
      // e.g. "3.182" = 3182, "14.700" = 14700, "1.234,56" = 1234.56
      if (cleaned.includes(",")) {
        // Has comma: dots are thousand separators, comma is decimal
        cleaned = cleaned.replace(/\./g, "").replace(",", ".");
      } else if (cleaned.includes(".")) {
        // No comma but has dot: check if it's a thousand separator
        // Brazilian thousand separator pattern: digits.3digits (e.g. 3.182, 14.700, 1.234.567)
        const dotParts = cleaned.split(".");
        const allGroupsOf3 = dotParts.slice(1).every(part => part.length === 3);
        if (allGroupsOf3) {
          // It's a thousand separator, remove dots
          cleaned = cleaned.replace(/\./g, "");
        }
        // Otherwise keep as-is (actual decimal like 3.5)
      }
      if (!cleaned || isNaN(parseFloat(cleaned))) return;
      result.push({
        codigo_t: codigoT,
        cliente_nome: clienteNome,
        mes,
        ano,
        valor: cleaned,
      });
    });
  });

  return result;
}

function ImportTab({
  entity,
  label,
  description,
}: {
  entity: string;
  label: string;
  description: string;
}) {
  const [rawText, setRawText] = useState("");
  const [preview, setPreview] = useState<{ headers: string[]; rows: string[][] } | null>(null);
  const [mappedRows, setMappedRows] = useState<any[]>([]);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  const importClientes = trpc.importacao.clientes.useMutation();
  const importPlanos = trpc.importacao.planos.useMutation();
  const importContratos = trpc.importacao.contratos.useMutation();
  const importReceita = trpc.importacao.receitaContabil.useMutation();
  const importOrgs = trpc.importacao.organizacoes.useMutation();

  const handlePreview = () => {
    const { headers, rows } = parseTabSeparated(rawText);
    if (headers.length === 0) {
      toast.error("Nenhum dado encontrado. Verifique se copiou corretamente do Google Sheets.");
      return;
    }
    setPreview({ headers, rows });

    if (entity === "receitaContabil") {
      const mapped = parseReceitaContabil(headers, rows);
      setMappedRows(mapped);
    } else {
      const columnMap = COLUMN_MAPS[entity];
      const mapped = mapRows(headers, rows, columnMap);
      setMappedRows(mapped);
    }
    setResult(null);
  };

  const handleImport = async () => {
    if (mappedRows.length === 0) return;
    setIsImporting(true);
    try {
      const BATCH_SIZE = 500;
      const totalResult: ImportResult = { inserted: 0, updated: 0, errors: [] };

      const getMutation = () => {
        switch (entity) {
          case "clientes": return importClientes;
          case "planos": return importPlanos;
          case "contratos": return importContratos;
          case "receitaContabil": return importReceita;
          case "organizacoes": return importOrgs;
          default: throw new Error("Entidade desconhecida");
        }
      };

      const mutation = getMutation();
      const totalBatches = Math.ceil(mappedRows.length / BATCH_SIZE);

      for (let i = 0; i < totalBatches; i++) {
        const batch = mappedRows.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE);
        const batchOffset = i * BATCH_SIZE;
        try {
          const res = await mutation.mutateAsync({ rows: batch });
          totalResult.inserted += res.inserted;
          totalResult.updated += res.updated;
          // Adjust error line numbers to reflect original position
          res.errors.forEach((err) => {
            totalResult.errors.push({ line: err.line + batchOffset, error: err.error });
          });
        } catch (e: any) {
          // If entire batch fails, record it
          totalResult.errors.push({ line: batchOffset + 1, error: `Lote ${i + 1} falhou: ${e.message}` });
        }
        // Show progress
        if (totalBatches > 1) {
          toast.info(`Processando lote ${i + 1} de ${totalBatches}...`);
        }
      }

      setResult(totalResult);
      if (totalResult.errors.length === 0) {
        toast.success(`Importação concluída: ${totalResult.inserted} inseridos, ${totalResult.updated} atualizados`);
      } else {
        toast.warning(`Importação com erros: ${totalResult.errors.length} erros encontrados`);
      }
    } catch (e: any) {
      toast.error(e.message || "Erro ao importar dados");
    } finally {
      setIsImporting(false);
    }
  };

  const handleReset = () => {
    setRawText("");
    setPreview(null);
    setMappedRows([]);
    setResult(null);
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{description}</p>

      {!preview && !result && (
        <div className="space-y-3">
          <Textarea
            placeholder="Cole aqui os dados copiados do Google Sheets (Ctrl+C → Ctrl+V)"
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            className="min-h-[200px] font-mono text-xs"
          />
          <div className="flex gap-2">
            <Button onClick={handlePreview} disabled={!rawText.trim()}>
              <Eye className="h-4 w-4 mr-2" />
              Pré-visualizar
            </Button>
          </div>
        </div>
      )}

      {preview && !result && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="text-xs">
                {preview.rows.length} linhas detectadas
              </Badge>
              <Badge variant="secondary" className="text-xs">
                {preview.headers.length} colunas
              </Badge>
              {entity === "receitaContabil" && (
                <Badge variant="secondary" className="text-xs">
                  {mappedRows.length} registros de receita
                </Badge>
              )}
            </div>
            <Button variant="ghost" size="sm" onClick={handleReset}>
              Voltar
            </Button>
          </div>

          <div className="border rounded-md overflow-hidden max-h-[400px] overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="text-[10px] w-12">#</TableHead>
                  {preview.headers.slice(0, 8).map((h) => (
                    <TableHead key={h} className="text-[10px]">
                      {h}
                    </TableHead>
                  ))}
                  {preview.headers.length > 8 && (
                    <TableHead className="text-[10px]">...</TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {preview.rows.slice(0, 20).map((row, i) => (
                  <TableRow key={i} className="hover:bg-transparent">
                    <TableCell className="text-[10px] text-muted-foreground">
                      {i + 1}
                    </TableCell>
                    {row.slice(0, 8).map((cell, j) => (
                      <TableCell key={j} className="text-xs max-w-[150px] truncate">
                        {cell || "—"}
                      </TableCell>
                    ))}
                    {row.length > 8 && (
                      <TableCell className="text-xs text-muted-foreground">...</TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {preview.rows.length > 20 && (
            <p className="text-xs text-muted-foreground">
              Exibindo 20 de {preview.rows.length} linhas
            </p>
          )}

          <div className="flex gap-2">
            <Button onClick={handleImport} disabled={isImporting || mappedRows.length === 0}>
              {isImporting ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Upload className="h-4 w-4 mr-2" />
              )}
              Importar {mappedRows.length} registros
            </Button>
            <Button variant="outline" onClick={handleReset}>
              Cancelar
            </Button>
          </div>
        </div>
      )}

      {result && (
        <div className="space-y-4">
          <div className="border rounded-lg p-4 space-y-3">
            <div className="flex items-center gap-2">
              {result.errors.length === 0 ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-500" />
              ) : (
                <AlertCircle className="h-5 w-5 text-amber-500" />
              )}
              <span className="font-medium text-sm">Resultado da Importação</span>
            </div>
            <div className="grid grid-cols-3 gap-4">
              <div className="text-center p-3 bg-emerald-50 rounded-md">
                <p className="text-2xl font-semibold text-emerald-700">{result.inserted}</p>
                <p className="text-[10px] text-emerald-600 uppercase tracking-wider">Inseridos</p>
              </div>
              <div className="text-center p-3 bg-blue-50 rounded-md">
                <p className="text-2xl font-semibold text-blue-700">{result.updated}</p>
                <p className="text-[10px] text-blue-600 uppercase tracking-wider">Atualizados</p>
              </div>
              <div className="text-center p-3 bg-red-50 rounded-md">
                <p className="text-2xl font-semibold text-red-700">{result.errors.length}</p>
                <p className="text-[10px] text-red-600 uppercase tracking-wider">Erros</p>
              </div>
            </div>

            {result.errors.length > 0 && (
              <div className="border rounded-md overflow-hidden mt-3">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="text-[10px]">Linha</TableHead>
                      <TableHead className="text-[10px]">Erro</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {result.errors.map((err, i) => (
                      <TableRow key={i} className="hover:bg-transparent">
                        <TableCell className="text-xs font-mono">{err.line}</TableCell>
                        <TableCell className="text-xs text-destructive">{err.error}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>

          <Button variant="outline" onClick={handleReset}>
            Nova Importação
          </Button>
        </div>
      )}
    </div>
  );
}

export default function AdminImportacao() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Importação de Dados</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Cole dados copiados do Google Sheets para importar
        </p>
      </div>

      <Tabs defaultValue="clientes" className="space-y-4">
        <TabsList className="grid w-full grid-cols-5">
          <TabsTrigger value="clientes" className="text-xs">Clientes</TabsTrigger>
          <TabsTrigger value="planos" className="text-xs">Tipo Contrato</TabsTrigger>
          <TabsTrigger value="contratos" className="text-xs">Contratos</TabsTrigger>
          <TabsTrigger value="receitaContabil" className="text-xs">Receita Contábil</TabsTrigger>
          <TabsTrigger value="organizacoes" className="text-xs">Organizações</TabsTrigger>
        </TabsList>

        <TabsContent value="clientes">
          <ImportTab
            entity="clientes"
            label="Clientes"
            description="Importe dados de clientes. Colunas esperadas: Código, Nome, Nome Fantasia, Unidade, CNPJ, Ativo, MRR Real"
          />
        </TabsContent>

        <TabsContent value="planos">
          <ImportTab
            entity="planos"
            label="Tipo Contrato"
            description="Importe dados de tipo contrato. Colunas esperadas: Código do Produto, Descrição do Produto, Tipo Contrato, Agrupador, Produto, Plano"
          />
        </TabsContent>

        <TabsContent value="contratos">
          <ImportTab
            entity="contratos"
            label="Contratos"
            description="Importe dados de contratos. Colunas esperadas: Código do Cadastro do Cliente, Número do Contrato, Agrupador, Código do Produto, Status do Contrato, Valor total do Contrato, etc."
          />
        </TabsContent>

        <TabsContent value="receitaContabil">
          <ImportTab
            entity="receitaContabil"
            label="Receita Contábil"
            description="Importe receita contábil. Colunas esperadas: Código T, Cliente, e colunas de meses (JAN, FEV, MAR...). O sistema detecta automaticamente os meses e anos."
          />
        </TabsContent>

        <TabsContent value="organizacoes">
          <ImportTab
            entity="organizacoes"
            label="Organizações"
            description="Importe dados de organizações. Colunas esperadas: OrganizacaoId, Organizacao, TenantId, CodigoT"
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
