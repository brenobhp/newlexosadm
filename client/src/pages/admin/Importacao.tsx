import { useState, useMemo, useEffect } from "react";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Upload,
  Eye,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Loader2,
  Check,
  X,
  HelpCircle,
  FileText,
  Copy,
  Package,
  Trash2,
  Play,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { runImportBatches, type ImportBatchError, type ImportEntry } from "@shared/importBatchRunner";
import { ERP_INTEGRACOES_SQL } from "@shared/importSqlHelpers";

type ImportResult = {
  inserted: number;
  updated: number;
  clientesCriados?: number;
  errors: ImportBatchError[];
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
    "Contrato Lexos Real": "mrr_real",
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
  erpIntegracoes: {
    "TenantId": "tenant_id",
    "tenantId": "tenant_id",
    "tenant_id": "tenant_id",
    "Tenant Id": "tenant_id",
    "Nome": "nome",
    "nome": "nome",
    "ERP": "nome",
    "erp": "nome",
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
    "TenantAplicativoId": "tenant_id",
    "tenantAplicativoId": "tenant_id",
    "CodigoT": "codigo_t",
    "CodigoTotvs": "codigo_t",
    "codigoTotvs": "codigo_t",
    "Codigo Totvs": "codigo_t",
    "Código Totvs": "codigo_t",
    "Código T": "codigo_t",
    "Codigo T": "codigo_t",
    "codigo_t": "codigo_t",
    "ClienteOrganizacao_CNPJ": "cliente_organizacao_cnpj",
    "ClienteOrganizacaoCNPJ": "cliente_organizacao_cnpj",
    "cliente_organizacao_cnpj": "cliente_organizacao_cnpj",
    "CNPJ Organizacao": "cliente_organizacao_cnpj",
    "CNPJ Organização": "cliente_organizacao_cnpj",
    "ClienteERP_CNPJ": "cliente_erp_cnpj",
    "ClienteERPCNPJ": "cliente_erp_cnpj",
    "cliente_erp_cnpj": "cliente_erp_cnpj",
    "CNPJ ERP": "cliente_erp_cnpj",
  },
};

// Target fields per entity (what the backend expects)
const TARGET_FIELDS: Record<string, { key: string; label: string }[]> = {
  clientes: [
    { key: "codigo_t", label: "Código T" },
    { key: "nome", label: "Nome" },
    { key: "nome_fantasia", label: "Nome Fantasia" },
    { key: "unidade", label: "Unidade" },
    { key: "cnpj", label: "CNPJ" },
    { key: "ativo", label: "Ativo" },
    { key: "mrr_real", label: "Contrato Lexos Real" },
  ],
  planos: [
    { key: "codigo_produto", label: "Código do Produto" },
    { key: "descricao_produto", label: "Descrição do Produto" },
    { key: "tipo_contrato", label: "Tipo Contrato" },
    { key: "agrupador", label: "Agrupador" },
    { key: "produto", label: "Produto" },
    { key: "plano", label: "Plano" },
  ],
  contratos: [
    { key: "codigo_t", label: "Código do Cliente" },
    { key: "numero_contrato", label: "Nº Contrato" },
    { key: "codigo_agrupador", label: "Cód. Agrupador" },
    { key: "agrupador", label: "Agrupador" },
    { key: "data_assinatura_item", label: "Data Assinatura" },
    { key: "centro_custo", label: "Centro de Custo" },
    { key: "codigo_produto", label: "Código do Produto" },
    { key: "descricao_produto", label: "Descrição do Produto" },
    { key: "descricao_grupo_produto", label: "Grupo de Produto" },
    { key: "numero_proposta", label: "Nº Proposta" },
    { key: "quantidade_item", label: "Quantidade" },
    { key: "valor_unitario", label: "Valor Unitário" },
    { key: "valor_total_bruto", label: "Valor Total Bruto" },
    { key: "valor_total_contrato", label: "Valor Total Contrato" },
    { key: "status_contrato", label: "Status do Contrato" },
    { key: "data_situacao", label: "Data Situação" },
  ],
  organizacoes: [
    { key: "organizacao_id", label: "Organização ID" },
    { key: "organizacao", label: "Organização" },
    { key: "tenant_id", label: "Tenant ID" },
    { key: "cliente_organizacao_cnpj", label: "CNPJ Organização" },
    { key: "cliente_erp_cnpj", label: "CNPJ ERP" },
    { key: "codigo_t", label: "Código T (opcional)" },
  ],
  erpIntegracoes: [
    { key: "tenant_id", label: "Tenant ID" },
    { key: "nome", label: "Nome do ERP" },
  ],
};

// Months detection for receita contabil
const MONTH_PATTERNS: Record<string, string> = {
  "jan": "JAN", "fev": "FEV", "mar": "MAR", "abr": "ABR",
  "mai": "MAI", "jun": "JUN", "jul": "JUL", "ago": "AGO",
  "set": "SET", "out": "OUT", "nov": "NOV", "dez": "DEZ",
};

// Year detection: current year as default
const CURRENT_YEAR = new Date().getFullYear();

function parseTabSeparated(text: string): { headers: string[]; rows: string[][] } {
  const lines = text.trim().split("\n").filter((l) => l.trim());
  if (lines.length === 0) return { headers: [], rows: [] };
  const headers = lines[0].split("\t").map((h) => h.trim());
  const rows = lines.slice(1).map((line) => line.split("\t").map((c) => c.trim()));
  return { headers, rows };
}

function mapRowsWithOverrides(headers: string[], rows: string[][], columnMap: Record<string, string>, overrides: Record<number, string>): any[] {
  return rows.map((row) => {
    const obj: any = {};
    headers.forEach((header, idx) => {
      // Check overrides first, then fallback to columnMap
      const mappedKey = overrides[idx] || columnMap[header];
      if (mappedKey && row[idx] !== undefined) {
        obj[mappedKey] = row[idx] || null;
      }
    });
    return obj;
  });
}

function parseReceitaContabil(headers: string[], rows: string[][], overrides?: Record<number, string>): any[] {
  const result: any[] = [];
  // If overrides provided, use them to find codigo and nome columns
  let codigoTIdx = -1;
  let clienteIdx = -1;
  if (overrides) {
    for (const [idxStr, key] of Object.entries(overrides)) {
      if (key === "codigo_t") codigoTIdx = parseInt(idxStr);
      if (key === "cliente_nome") clienteIdx = parseInt(idxStr);
    }
  }
  // Fallback to auto-detection if not overridden
  if (codigoTIdx === -1) {
    codigoTIdx = headers.findIndex((h) => {
      const hl = h.toLowerCase().trim();
      return (hl.includes("código") || hl.includes("codigo"));
    });
  }
  if (clienteIdx === -1) {
    clienteIdx = headers.findIndex((h, idx) => {
      if (idx === codigoTIdx) return false;
      const hl = h.toLowerCase().trim();
      return hl.includes("nome") || hl === "cliente" || (hl.includes("fornecedor") && !hl.includes("código") && !hl.includes("codigo"));
    });
  }

  // Detect month columns (also check overrides for "mes_*" pattern)
  const monthColumns: { idx: number; mes: string; ano: number }[] = [];
  headers.forEach((header, idx) => {
    if (idx === codigoTIdx || idx === clienteIdx) return;
    // Check if this column is explicitly marked as "ignorar" in overrides
    if (overrides && overrides[idx] === "__ignorar__") return;
    const headerLower = header.toLowerCase().trim();
    if (headerLower.includes("total")) return; // Ignore Total Geral
    if (headerLower === "soma de valor" || headerLower === "mês" || headerLower === "mes") return;

    for (const [pattern, mesCode] of Object.entries(MONTH_PATTERNS)) {
      if (headerLower.startsWith(pattern) || headerLower === pattern) {
        // Extract year from header (e.g., "Jan/25" → 2025, "JAN" alone → current year)
        const yearMatch = header.match(/(\d{2,4})/);
        let year = CURRENT_YEAR;
        if (yearMatch) {
          year = parseInt(yearMatch[1]);
          if (year < 100) year += 2000;
        }
        monthColumns.push({ idx, mes: mesCode, ano: year });
        break;
      }
    }
  });

  rows.forEach((row) => {
    const codigoT = row[codigoTIdx]?.trim();
    const clienteNome = row[clienteIdx]?.trim() || null;
    if (!codigoT) return;

    monthColumns.forEach(({ idx, mes, ano }) => {
      let cleaned = row[idx]?.trim() || "";
      // Handle Brazilian number format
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
  sqlHelper,
}: {
  entity: string;
  label: string;
  description: string;
  sqlHelper?: string;
}) {
  const [rawText, setRawText] = useState("");
  const [preview, setPreview] = useState<{ headers: string[]; rows: string[][] } | null>(null);
  const [mappedRows, setMappedRows] = useState<any[]>([]);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [failedImportEntries, setFailedImportEntries] = useState<ImportEntry<any>[]>([]);
  const [importProgress, setImportProgress] = useState<{ completed: number; total: number } | null>(null);
  // Manual column overrides: header index → target field key
  const [columnOverrides, setColumnOverrides] = useState<Record<number, string>>({});

  const importClientes = trpc.importacao.clientes.useMutation();
  const importPlanos = trpc.importacao.planos.useMutation();
  const importContratos = trpc.importacao.contratos.useMutation();
  const importReceita = trpc.importacao.receitaContabil.useMutation();
  const importOrgs = trpc.importacao.organizacoes.useMutation();
  const importErp = trpc.importacao.erpIntegracoes.useMutation();

  const columnMap = COLUMN_MAPS[entity] || {};
  const targetFields = TARGET_FIELDS[entity] || [];

  // Compute mapping status for each header
  const headerMappings = useMemo(() => {
    if (!preview) return [];
    return preview.headers.map((header, idx) => {
      const override = columnOverrides[idx];
      const autoMatch = columnMap[header];
      const mappedTo = override || autoMatch || null;
      const targetLabel = mappedTo ? targetFields.find(f => f.key === mappedTo)?.label || mappedTo : null;
      return {
        header,
        idx,
        mappedTo,
        targetLabel,
        isAutoMapped: !!autoMatch && !override,
        isManualMapped: !!override,
        isUnmapped: !mappedTo,
      };
    });
  }, [preview, columnOverrides, columnMap, targetFields]);

  // Fields already mapped (to prevent duplicates)
  const usedFields = useMemo(() => {
    const used = new Set<string>();
    headerMappings.forEach(m => {
      if (m.mappedTo) used.add(m.mappedTo);
    });
    return used;
  }, [headerMappings]);

  const unmappedCount = headerMappings.filter(m => m.isUnmapped).length;
  const mappedCount = headerMappings.filter(m => !m.isUnmapped).length;

  const handlePreview = () => {
    const { headers, rows } = parseTabSeparated(rawText);
    if (headers.length === 0) {
      toast.error("Nenhum dado encontrado. Verifique se copiou corretamente do Google Sheets.");
      return;
    }
    setPreview({ headers, rows });
    setColumnOverrides({});

    if (entity === "receitaContabil") {
      const mapped = parseReceitaContabil(headers, rows, {});
      setMappedRows(mapped);
    } else {
      const mapped = mapRowsWithOverrides(headers, rows, columnMap, {});
      setMappedRows(mapped);
    }
    setResult(null);
  };

  const handleOverrideChange = (headerIdx: number, targetKey: string) => {
    const newOverrides = { ...columnOverrides };
    if (targetKey === "__none__") {
      delete newOverrides[headerIdx];
    } else {
      newOverrides[headerIdx] = targetKey;
    }
    setColumnOverrides(newOverrides);

    // Re-map rows with new overrides
    if (preview) {
      if (entity === "receitaContabil") {
        const mapped = parseReceitaContabil(preview.headers, preview.rows, newOverrides);
        setMappedRows(mapped);
      } else {
        const mapped = mapRowsWithOverrides(preview.headers, preview.rows, columnMap, newOverrides);
        setMappedRows(mapped);
      }
    }
  };

  const executeImport = async (entries: ImportEntry<any>[], mergePrevious = false) => {
    if (entries.length === 0) return;
    setIsImporting(true);
    setImportProgress({ completed: 0, total: Math.ceil(entries.length / (entity === "receitaContabil" ? 250 : 500)) });
    try {
      const getMutation = () => {
        switch (entity) {
          case "clientes": return importClientes;
          case "planos": return importPlanos;
          case "contratos": return importContratos;
          case "receitaContabil": return importReceita;
          case "organizacoes": return importOrgs;
          case "erpIntegracoes": return importErp;
          default: throw new Error("Entidade desconhecida");
        }
      };

      const mutation = getMutation();
      const output = await runImportBatches({
        entries,
        batchSize: entity === "receitaContabil" ? 250 : 500,
        importBatch: async (rows) => mutation.mutateAsync({ rows }) as any,
        onProgress: (completed, total) => setImportProgress({ completed, total }),
      });
      const previousNonRetriableErrors = mergePrevious ? (result?.errors || []).filter((error) => !error.retriable) : [];
      const totalResult: ImportResult = {
        inserted: (mergePrevious ? result?.inserted || 0 : 0) + output.result.inserted,
        updated: (mergePrevious ? result?.updated || 0 : 0) + output.result.updated,
        clientesCriados: (mergePrevious ? result?.clientesCriados || 0 : 0) + output.result.clientesCriados,
        errors: [...previousNonRetriableErrors, ...output.result.errors],
      };
      setFailedImportEntries(output.failedEntries);
      setResult(totalResult);
      if (output.failedEntries.length === 0 && totalResult.errors.length === 0) {
        toast.success(`Importação concluída: ${totalResult.inserted} inseridos, ${totalResult.updated} atualizados`);
      } else {
        toast.warning(`${output.failedEntries.length} registros aguardam retentativa; ${totalResult.errors.length} erro(s) exibido(s)`);
      }
    } catch (e: any) {
      toast.error(e.message || "Erro ao importar dados");
    } finally {
      setIsImporting(false);
      setImportProgress(null);
    }
  };

  const handleImport = async () => {
    let processedRows = mappedRows;
    if (entity === "erpIntegracoes") {
      processedRows = mappedRows
        .filter((r: any) => r.tenant_id && r.nome)
        .map((r: any) => ({ tenantId: parseInt(r.tenant_id, 10), nome: r.nome.trim() }))
        .filter((r: any) => !isNaN(r.tenantId));
    }
    setFailedImportEntries([]);
    await executeImport(processedRows.map((row, index) => ({ row, line: index + 1 })), false);
  };

  const handleReset = () => {
    setRawText("");
    setPreview(null);
    setMappedRows([]);
    setResult(null);
    setFailedImportEntries([]);
    setImportProgress(null);
    setColumnOverrides({});
  };

  const handleCopySql = async () => {
    if (!sqlHelper) return;
    try {
      await navigator.clipboard.writeText(sqlHelper);
      toast.success("SQL copiado!");
    } catch {
      toast.error("Não foi possível copiar o SQL", { duration: 10000 });
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{description}</p>

      {sqlHelper && (
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="outline" size="sm">
              <FileText className="h-4 w-4 mr-2" />
              SQL Helper
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle>Consulta SQL - {label}</DialogTitle>
              <DialogDescription>
                Execute no Management Studio e copie o resultado com cabeçalho para esta aba.
              </DialogDescription>
            </DialogHeader>
            <pre className="max-h-[55vh] overflow-auto rounded-md border bg-muted/40 p-4 text-xs font-mono whitespace-pre-wrap break-words">
              {sqlHelper}
            </pre>
            <DialogFooter>
              <Button onClick={handleCopySql}>
                <Copy className="h-4 w-4 mr-2" />
                Copiar SQL
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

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
                <Badge className="text-xs bg-emerald-100 text-emerald-700 border-emerald-300">
                  {mappedRows.length} registros de receita detectados
                </Badge>
              )}
              {entity !== "receitaContabil" && (
                <>
                  <Badge className="text-xs bg-emerald-100 text-emerald-700 border-emerald-300">
                    <Check className="h-3 w-3 mr-1" />
                    {mappedCount} mapeadas
                  </Badge>
                  {unmappedCount > 0 && (
                    <Badge className="text-xs bg-orange-100 text-orange-700 border-orange-300">
                      <X className="h-3 w-3 mr-1" />
                      {unmappedCount} sem mapeamento
                    </Badge>
                  )}
                </>
              )}
            </div>
            <Button variant="ghost" size="sm" onClick={handleReset}>
              Voltar
            </Button>
          </div>

          {/* Column Mapping Panel */}
          {entity !== "receitaContabil" && (
            <div className="border rounded-lg p-4 space-y-3 bg-muted/30">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium">Mapeamento de Colunas</span>
                {unmappedCount === 0 ? (
                  <Badge className="text-[10px] bg-emerald-100 text-emerald-700">
                    <Check className="h-3 w-3 mr-0.5" /> Todas mapeadas
                  </Badge>
                ) : (
                  <Badge className="text-[10px] bg-orange-100 text-orange-700">
                    Ajuste as colunas não reconhecidas abaixo
                  </Badge>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {headerMappings.map((mapping) => (
                  <div
                    key={mapping.idx}
                    className={`flex items-center gap-2 p-2 rounded-md border text-xs ${
                      mapping.isUnmapped
                        ? "border-orange-300 bg-orange-50"
                        : mapping.isManualMapped
                        ? "border-blue-300 bg-blue-50"
                        : "border-emerald-300 bg-emerald-50"
                    }`}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="font-mono truncate text-[11px]" title={mapping.header}>
                        {mapping.header}
                      </div>
                    </div>
                    <div className="shrink-0">
                      {mapping.isUnmapped ? (
                        <X className="h-3.5 w-3.5 text-orange-500" />
                      ) : (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      )}
                    </div>
                    <Select
                      value={mapping.mappedTo || "__none__"}
                      onValueChange={(val) => handleOverrideChange(mapping.idx, val)}
                    >
                      <SelectTrigger className="w-[140px] h-7 text-[11px]">
                        <SelectValue placeholder="Selecionar..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">
                          <span className="text-muted-foreground">— Ignorar —</span>
                        </SelectItem>
                        {targetFields.map((field) => (
                          <SelectItem
                            key={field.key}
                            value={field.key}
                            disabled={usedFields.has(field.key) && mapping.mappedTo !== field.key}
                          >
                            {field.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Column Mapping Panel for Receita Contábil */}
          {entity === "receitaContabil" && preview && (
            <div className="border rounded-lg p-4 space-y-3 bg-muted/30">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium">Mapeamento de Colunas</span>
                <Badge className="text-[10px] bg-blue-100 text-blue-700">
                  Ajuste se necessário
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Defina qual coluna é o Código e qual é o Nome. As demais colunas com nome de mês (JAN, FEV, etc.) serão detectadas automaticamente como valores.
                Marque como "Ignorar" colunas que não devem ser importadas.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {preview.headers.map((header, idx) => {
                  const override = columnOverrides[idx];
                  // Auto-detect what this column is
                  const headerLower = header.toLowerCase().trim();
                  let autoRole: string | null = null;
                  if (headerLower.includes("código") || headerLower.includes("codigo")) autoRole = "codigo_t";
                  else if (headerLower.includes("nome") || headerLower === "cliente") autoRole = "cliente_nome";
                  else {
                    for (const pattern of Object.keys(MONTH_PATTERNS)) {
                      if (headerLower.startsWith(pattern) || headerLower === pattern) {
                        autoRole = "mes";
                        break;
                      }
                    }
                  }
                  const currentRole = override || autoRole;
                  const roleLabel = currentRole === "codigo_t" ? "Código" :
                    currentRole === "cliente_nome" ? "Nome" :
                    currentRole === "mes" ? "Mês (valor)" :
                    currentRole === "__ignorar__" ? "Ignorar" : null;

                  return (
                    <div
                      key={idx}
                      className={`flex items-center gap-2 p-2 rounded-md border text-xs ${
                        currentRole === "codigo_t" ? "border-emerald-300 bg-emerald-50" :
                        currentRole === "cliente_nome" ? "border-blue-300 bg-blue-50" :
                        currentRole === "mes" ? "border-purple-300 bg-purple-50" :
                        currentRole === "__ignorar__" ? "border-gray-300 bg-gray-50" :
                        "border-orange-300 bg-orange-50"
                      }`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="font-mono truncate text-[11px]" title={header}>
                          {header}
                        </div>
                        {roleLabel && (
                          <div className="text-[9px] opacity-70">→ {roleLabel}</div>
                        )}
                      </div>
                      <Select
                        value={override || "__auto__"}
                        onValueChange={(val) => {
                          if (val === "__auto__") {
                            handleOverrideChange(idx, "__none__");
                          } else {
                            handleOverrideChange(idx, val);
                          }
                        }}
                      >
                        <SelectTrigger className="w-[120px] h-7 text-[11px]">
                          <SelectValue placeholder="Auto" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__auto__">
                            <span className="text-muted-foreground">Auto</span>
                          </SelectItem>
                          <SelectItem value="codigo_t">Código</SelectItem>
                          <SelectItem value="cliente_nome">Nome</SelectItem>
                          <SelectItem value="__ignorar__">Ignorar</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="border rounded-md overflow-hidden max-h-[300px] overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="text-[10px] w-12">#</TableHead>
                  {preview.headers.slice(0, 8).map((h, idx) => {
                    const mapping = headerMappings[idx];
                    return (
                      <TableHead
                        key={`${h}-${idx}`}
                        className={`text-[10px] ${
                          entity !== "receitaContabil"
                            ? mapping?.isUnmapped
                              ? "bg-orange-50 text-orange-700"
                              : "bg-emerald-50 text-emerald-700"
                            : ""
                        }`}
                      >
                        <div>{h}</div>
                        {entity !== "receitaContabil" && mapping?.targetLabel && (
                          <div className="text-[9px] font-normal opacity-70">
                            → {mapping.targetLabel}
                          </div>
                        )}
                      </TableHead>
                    );
                  })}
                  {preview.headers.length > 8 && (
                    <TableHead className="text-[10px]">...</TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {preview.rows.slice(0, 10).map((row, i) => (
                  <TableRow key={i} className="hover:bg-transparent">
                    <TableCell className="text-[10px] text-muted-foreground">
                      {i + 1}
                    </TableCell>
                    {row.slice(0, 8).map((cell, j) => {
                      const mapping = headerMappings[j];
                      return (
                        <TableCell
                          key={j}
                          className={`text-xs max-w-[150px] truncate ${
                            entity !== "receitaContabil" && mapping?.isUnmapped
                              ? "text-muted-foreground/50"
                              : ""
                          }`}
                        >
                          {cell || "—"}
                        </TableCell>
                      );
                    })}
                    {row.length > 8 && (
                      <TableCell className="text-xs text-muted-foreground">...</TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {preview.rows.length > 10 && (
            <p className="text-xs text-muted-foreground">
              Exibindo 10 de {preview.rows.length} linhas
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
          {importProgress && (
            <div className="space-y-1">
              <Progress value={(importProgress.completed / Math.max(importProgress.total, 1)) * 100} />
              <p className="text-xs text-muted-foreground">Lote {importProgress.completed} de {importProgress.total}</p>
            </div>
          )}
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
            <div className={`grid gap-4 ${result.clientesCriados ? 'grid-cols-4' : 'grid-cols-3'}`}>
              <div className="text-center p-3 bg-emerald-50 rounded-md">
                <p className="text-2xl font-semibold text-emerald-700">{result.inserted}</p>
                <p className="text-[10px] text-emerald-600 uppercase tracking-wider">Inseridos</p>
              </div>
              <div className="text-center p-3 bg-blue-50 rounded-md">
                <p className="text-2xl font-semibold text-blue-700">{result.updated}</p>
                <p className="text-[10px] text-blue-600 uppercase tracking-wider">Atualizados</p>
              </div>
              {result.clientesCriados !== undefined && result.clientesCriados > 0 && (
                <div className="text-center p-3 bg-purple-50 rounded-md">
                  <p className="text-2xl font-semibold text-purple-700">{result.clientesCriados}</p>
                  <p className="text-[10px] text-purple-600 uppercase tracking-wider">Clientes Criados</p>
                </div>
              )}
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
                        <TableCell className="text-xs font-mono">
                          {err.endLine && err.endLine !== err.line ? `${err.line}–${err.endLine}` : err.line}
                        </TableCell>
                        <TableCell className="text-xs text-destructive">{err.error}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            {failedImportEntries.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-300 bg-amber-50 p-3">
                <p className="text-xs text-amber-900">
                  {failedImportEntries.length} registros não confirmados. Retentativa reaplica somente eles; upsert evita duplicidades.
                </p>
                <Button size="sm" onClick={() => executeImport(failedImportEntries, true)} disabled={isImporting}>
                  {isImporting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Play className="mr-2 h-4 w-4" />}
                  Repetir registros com falha
                </Button>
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
        <TabsList className="grid w-full grid-cols-9">
          <TabsTrigger value="clientes" className="text-xs">Clientes</TabsTrigger>
          <TabsTrigger value="planos" className="text-xs">Tipo Contrato</TabsTrigger>
          <TabsTrigger value="contratos" className="text-xs">Contratos</TabsTrigger>
          <TabsTrigger value="receitaContabil" className="text-xs">Receita Contábil</TabsTrigger>
          <TabsTrigger value="organizacoes" className="text-xs">Organizações</TabsTrigger>
          <TabsTrigger value="erpIntegracoes" className="text-xs">ERPs</TabsTrigger>
          <TabsTrigger value="tenantUsage" className="text-xs">Prod/Anúncios</TabsTrigger>
          <TabsTrigger value="vendasDiarias" className="text-xs">Vendas Diárias</TabsTrigger>
          <TabsTrigger value="contatos" className="text-xs">Contatos</TabsTrigger>
        </TabsList>

        <TabsContent value="clientes">
          <ImportTab
            entity="clientes"
            label="Clientes"
            description="Importe dados de clientes. Colunas esperadas: Código, Nome, Nome Fantasia, Unidade, CNPJ, Ativo, Contrato Lexos Real"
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
            description="Cole dados de receita contábil. Formato esperado: colunas de Nome/Fornecedor, Código e meses (JAN, FEV, MAR, ABR, etc.). Os meses são detectados automaticamente. Se não houver ano no cabeçalho, será considerado o ano atual."
          />
        </TabsContent>

        <TabsContent value="organizacoes">
          <ImportTab
            entity="organizacoes"
            label="Organizações"
            description="Importe dados de organizações. Colunas: OrganizacaoId, Organizacao, TenantAplicativoId, ClienteOrganizacao_CNPJ, ClienteERP_CNPJ. Os CNPJs são usados para buscar o Código T automaticamente na base de clientes. Se encontrar múltiplos códigos T, cria uma linha para cada."
            sqlHelper={`select Organizacao.OrganizacaoId, Organizacao.Nome as Organizacao, OrganizacaoAplicativoServer.TenantAplicativoId,\nClienteNovo.CPF_CNPJ as ClienteOrganizacao_CNPJ,\nreplace(replace(replace(Clt_cadCliente.CPF,'.',''),'-',''),'/','') as ClienteERP_CNPJ\nfrom OrganizacaoAplicativoServer\ninner join OrganizacaoAplicativo on OrganizacaoAplicativoServer.OrganizacaoAplicativoId = OrganizacaoAplicativo.OrganizacaoAplicativoId\ninner join Organizacao on OrganizacaoAplicativo.OrganizacaoId = Organizacao.OrganizacaoId\ninner join ClienteNovo on ClienteNovo.OrganizacaoId = Organizacao.OrganizacaoId\nleft join LexManager_Lexos.dbo.Clt_cadCliente on Clt_cadCliente.IdCliente = ClienteNovo.ClienteLexosERPId\nwhere organizacao.CreatedOn >= '20260501 00:00:00'\nand OrganizacaoAplicativoServer.TenantAplicativoId > 0`}
          />
        </TabsContent>

        <TabsContent value="erpIntegracoes">
          <ImportTab
            entity="erpIntegracoes"
            label="ERPs Integrados"
            description="Importe ERPs integrados por tenant. Colunas esperadas: TenantId, Nome. Um tenant pode ter múltiplos ERPs. Cole direto do Management Studio com header."
            sqlHelper={ERP_INTEGRACOES_SQL}
          />
        </TabsContent>

        <TabsContent value="tenantUsage">
          <TenantUsageTab />
        </TabsContent>

        <TabsContent value="vendasDiarias">
          <ImportacaoVendasTab />
        </TabsContent>

        <TabsContent value="contatos">
          <ContatosImportTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}

const TENANT_USAGE_SQL = `DECLARE @DataCorte DATETIME = DATEADD(month, -6, GETDATE());

WITH Atividade AS (
    SELECT TenantId, Data AS EventDate
    FROM Pedido WITH (NOLOCK)
    WHERE Data >= @DataCorte

    UNION ALL

    SELECT TenantId, CreatedOn
    FROM Produto WITH (NOLOCK)
    WHERE CreatedOn >= @DataCorte

    UNION ALL

    SELECT pr.TenantId, a.CreatedOn
    FROM Produto pr WITH (NOLOCK)
    INNER JOIN Anuncio a WITH (NOLOCK) ON a.ProdutoId = pr.ProdutoId
    WHERE a.CreatedOn >= @DataCorte
),
TenantsAtivos AS (
    SELECT TenantId, MAX(EventDate) AS UltimaAtividade
    FROM Atividade
    GROUP BY TenantId
)
SELECT 
    pr.TenantId,
    ta.UltimaAtividade,
    COUNT(a.AnuncioId)           AS Anuncios,
    COUNT(DISTINCT pr.ProdutoId) AS Produtos
FROM Produto pr WITH (NOLOCK)
INNER JOIN Anuncio a WITH (NOLOCK) ON a.ProdutoId = pr.ProdutoId
INNER JOIN TenantsAtivos ta ON ta.TenantId = pr.TenantId
WHERE 
    a.Deleted          = 'false'
    AND a.Pausado      = 'false'
    AND a.PausadoPlataforma = 'false'
    AND a.Situacao IN (1, 2, 3, 7, 8)
GROUP BY pr.TenantId, ta.UltimaAtividade;`;

function TenantUsageTab() {
  const [rawText, setRawText] = useState("");
  const [preview, setPreview] = useState<{ headers: string[]; rows: string[][] } | null>(null);
  const [parsedRows, setParsedRows] = useState<any[]>([]);
  const [result, setResult] = useState<{ inserted: number; updated: number; skipped: number; errors: { line: number; error: string }[] } | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  const importUsage = trpc.importacao.tenantUsage.useMutation();

  const handlePreview = () => {
    const lines = rawText.trim().split("\n").filter(l => l.trim());
    if (lines.length < 2) {
      toast.error("Nenhum dado encontrado. Cole os dados com cabeçalhos do Management Studio.");
      return;
    }

    const headers = lines[0].split("\t").map(h => h.trim());
    const rows = lines.slice(1).map(l => l.split("\t").map(c => c.trim()));

    // Find column indices
    const tenantIdx = headers.findIndex(h => /tenantid/i.test(h));
    const atividadeIdx = headers.findIndex(h => /ultimaatividade/i.test(h));
    const anunciosIdx = headers.findIndex(h => /anuncios/i.test(h));
    const produtosIdx = headers.findIndex(h => /produtos/i.test(h));

    if (tenantIdx === -1) {
      toast.error("Coluna 'TenantId' não encontrada nos cabeçalhos.");
      return;
    }
    if (anunciosIdx === -1 && produtosIdx === -1) {
      toast.error("Colunas 'Anuncios' e/ou 'Produtos' não encontradas nos cabeçalhos.");
      return;
    }

    setPreview({ headers, rows });

    const parsed = rows
      .filter(r => r[tenantIdx] && !isNaN(parseInt(r[tenantIdx])))
      .map(r => ({
        tenantId: parseInt(r[tenantIdx]),
        ultimaAtividade: atividadeIdx >= 0 ? r[atividadeIdx] || "" : "",
        anuncios: anunciosIdx >= 0 ? parseInt(r[anunciosIdx]) || 0 : 0,
        produtos: produtosIdx >= 0 ? parseInt(r[produtosIdx]) || 0 : 0,
      }));

    setParsedRows(parsed);
    setResult(null);
  };

  const handleImport = async () => {
    if (parsedRows.length === 0) return;
    setIsImporting(true);
    try {
      const BATCH_SIZE = 200;
      const totalResult = { inserted: 0, updated: 0, skipped: 0, errors: [] as { line: number; error: string }[] };

      for (let i = 0; i < parsedRows.length; i += BATCH_SIZE) {
        const batch = parsedRows.slice(i, i + BATCH_SIZE);
        const res = await importUsage.mutateAsync({ rows: batch });
        totalResult.inserted += res.inserted;
        totalResult.updated += res.updated;
        totalResult.skipped += res.skipped;
        if (res.errors) {
          res.errors.forEach((err: any) => {
            totalResult.errors.push({ line: err.line + i, error: err.error });
          });
        }
      }

      setResult(totalResult);
      if (totalResult.errors.length === 0) {
        toast.success(`Importação concluída: ${totalResult.inserted} inseridos, ${totalResult.updated} atualizados, ${totalResult.skipped} ignorados`);
      } else {
        toast.warning(`Importação com ${totalResult.errors.length} erros`);
      }
    } catch (e: any) {
      toast.error(e.message || "Erro ao importar");
    } finally {
      setIsImporting(false);
    }
  };

  const handleReset = () => {
    setRawText("");
    setPreview(null);
    setParsedRows([]);
    setResult(null);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-medium">Produtos & Anúncios por Tenant</h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Cole dados do Management Studio com cabeçalhos. Colunas: TenantId, UltimaAtividade, Anuncios, Produtos.
            Mantém histórico mensal. Reimportação no mesmo mês substitui. Clientes inativos são ignorados.
          </p>
        </div>
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="outline" size="sm" className="gap-1.5">
              <HelpCircle className="h-3.5 w-3.5" />
              Consulta SQL
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Consulta SQL - Produtos & Anúncios</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Execute esta consulta no Management Studio e copie o resultado com cabeçalhos (Ctrl+Shift+C ou botão direito → "Copy with Headers"):
              </p>
              <pre className="bg-muted p-4 rounded-md text-xs overflow-x-auto whitespace-pre font-mono">
                {TENANT_USAGE_SQL}
              </pre>
              <div className="text-xs text-muted-foreground space-y-1">
                <p><strong>Regras de importação:</strong></p>
                <p>• Mantém histórico mensal por tenant (um registro por mês)</p>
                <p>• Reimportação no mesmo mês substitui os dados anteriores</p>
                <p>• Se a última atividade for anterior à última importação e o tenant já foi importado antes, o registro é ignorado (cliente inativo)</p>
                <p>• Primeira importação de um tenant sempre é aceita</p>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {!preview && !result && (
        <div className="space-y-3">
          <Textarea
            placeholder="Cole aqui os dados copiados do Management Studio (com cabeçalhos)..."
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            className="min-h-[200px] font-mono text-xs"
          />
          <Button onClick={handlePreview} disabled={!rawText.trim()}>
            <Eye className="h-4 w-4 mr-2" />
            Visualizar
          </Button>
        </div>
      )}

      {preview && !result && (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <Badge variant="secondary">{parsedRows.length} registros válidos</Badge>
            <Badge variant="outline">{preview.rows.length} linhas totais</Badge>
          </div>

          <div className="border rounded-md overflow-hidden max-h-[300px] overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="text-[10px]">TenantId</TableHead>
                  <TableHead className="text-[10px]">Última Atividade</TableHead>
                  <TableHead className="text-[10px] text-right">Anúncios</TableHead>
                  <TableHead className="text-[10px] text-right">Produtos</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {parsedRows.slice(0, 15).map((row, i) => (
                  <TableRow key={i} className="hover:bg-transparent">
                    <TableCell className="text-xs font-mono">{row.tenantId}</TableCell>
                    <TableCell className="text-xs">{row.ultimaAtividade || "—"}</TableCell>
                    <TableCell className="text-xs text-right tabular-nums">{row.anuncios.toLocaleString("pt-BR")}</TableCell>
                    <TableCell className="text-xs text-right tabular-nums">{row.produtos.toLocaleString("pt-BR")}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {parsedRows.length > 15 && (
            <p className="text-xs text-muted-foreground">
              Exibindo 15 de {parsedRows.length} registros
            </p>
          )}

          <div className="flex gap-2">
            <Button onClick={handleImport} disabled={isImporting || parsedRows.length === 0}>
              {isImporting ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Upload className="h-4 w-4 mr-2" />
              )}
              Importar {parsedRows.length} registros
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
            <div className="grid grid-cols-4 gap-4">
              <div className="text-center p-3 bg-emerald-50 rounded-md">
                <p className="text-2xl font-semibold text-emerald-700">{result.inserted}</p>
                <p className="text-[10px] text-emerald-600 uppercase tracking-wider">Inseridos</p>
              </div>
              <div className="text-center p-3 bg-blue-50 rounded-md">
                <p className="text-2xl font-semibold text-blue-700">{result.updated}</p>
                <p className="text-[10px] text-blue-600 uppercase tracking-wider">Atualizados</p>
              </div>
              <div className="text-center p-3 bg-amber-50 rounded-md">
                <p className="text-2xl font-semibold text-amber-700">{result.skipped}</p>
                <p className="text-[10px] text-amber-600 uppercase tracking-wider">Ignorados</p>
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

// ========== Vendas Diárias Import ==========

const SQL_HELPER_VENDAS = `DECLARE @Inicio DATETIME2(7) = '20260301';
DECLARE @Fim    DATETIME2(7) = '20260401';

SELECT
    p.TenantId,
    CAST(p.DataAprovacao AS DATE)                                   AS Dia,
    CASE
        WHEN pr.CategoriaMercadoLivre IS NULL THEN 'Sem categoria'
        WHEN CHARINDEX(' > ', pr.CategoriaMercadoLivre) > 0
            THEN LEFT(pr.CategoriaMercadoLivre, CHARINDEX(' > ', pr.CategoriaMercadoLivre) - 1)
        ELSE pr.CategoriaMercadoLivre
    END                                                             AS CategoriaRaiz,
    pl.Nome                                                         AS Plataforma,
    i.IsFulfillment,
    pl.Nome + CASE WHEN i.IsFulfillment = 1 THEN ' Full' ELSE '' END AS PlataformaLabel,
    COUNT(*)                                       AS Itens,
    COUNT(DISTINCT p.PedidoId)                     AS Pedidos,
    SUM(pi.Qtde)                                   AS Unidades,
    SUM(
        (pi.Qtde * pi.Valor - pi.Desconto)
        + (ISNULL(p.Frete,0) + ISNULL(p.Acrescimo,0) - ISNULL(p.Desconto,0))
          * (pi.Qtde * pi.Valor) / NULLIF(p.SubTotal, 0)
    )                                              AS GMVTotalRateado
FROM Pedido p WITH (NOLOCK)
INNER JOIN PedidoItem pi WITH (NOLOCK) ON pi.PedidoId     = p.PedidoId
LEFT  JOIN Produto    pr WITH (NOLOCK) ON pr.ProdutoId    = pi.ProdutoId
INNER JOIN Integracao i  WITH (NOLOCK) ON i.IntegracaoId  = p.IntegracaoId
INNER JOIN Plataforma pl WITH (NOLOCK) ON pl.PlataformaId = i.PlataformaId
WHERE p.DataAprovacao >= @Inicio
  AND p.DataAprovacao <  @Fim
  AND EXISTS (SELECT 1 FROM Entrega e WITH (NOLOCK) WHERE e.PedidoId = p.PedidoId)
GROUP BY
    p.TenantId,
    CAST(p.DataAprovacao AS DATE),
    CASE
        WHEN pr.CategoriaMercadoLivre IS NULL THEN 'Sem categoria'
        WHEN CHARINDEX(' > ', pr.CategoriaMercadoLivre) > 0
            THEN LEFT(pr.CategoriaMercadoLivre, CHARINDEX(' > ', pr.CategoriaMercadoLivre) - 1)
        ELSE pr.CategoriaMercadoLivre END,
    pl.Nome,
    i.IsFulfillment;`;

const EXPECTED_COLUMNS_VENDAS = [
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

function formatDuration(ms: number): string {
  if (ms <= 0) return "";
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  if (minutes > 0) return `~${minutes}min ${seconds}s`;
  return `~${seconds}s`;
}

/**
 * Parse números no formato brasileiro do Management Studio.
 * Formato: pontos como separador de milhar, sem separador decimal explícito.
 * O campo decimal(14,N) é exportado como inteiro formatado com pontos.
 * Ex: 5.091.990.000 com precision=6 -> 5091990000 / 10^6 = 5091.99
 * Ex: 12.000 com precision=3 -> 12000 / 10^3 = 12.0
 * Também suporta formato com vírgula como decimal: 5091,99 -> 5091.99
 */
function parseDecimalBR(raw: string, precision: number): number {
  if (!raw || raw.trim() === "") return 0;
  const trimmed = raw.trim();
  
  // Se contém vírgula, é formato BR com vírgula como decimal (ex: 5.091,99)
  if (trimmed.includes(",")) {
    const cleaned = trimmed.replace(/\./g, "").replace(",", ".");
    return parseFloat(cleaned) || 0;
  }
  
  // Contar pontos: se tem mais de 1 ponto, são separadores de milhar
  const dotCount = (trimmed.match(/\./g) || []).length;
  if (dotCount > 1) {
    // Todos os pontos são separadores de milhar (formato Management Studio)
    // O número inteiro dividido pela precisão dá o valor real
    const asInt = trimmed.replace(/\./g, "");
    return parseInt(asInt) / Math.pow(10, precision);
  }
  
  // Se tem exatamente 1 ponto, pode ser decimal normal (ex: 5091.99)
  // Ou pode ser milhar de um número pequeno (ex: 1.430 = 1430 / 10^3 = 1.43)
  // Heurística: se o grupo após o ponto tem exatamente 3 dígitos e é a precisão, é milhar
  if (dotCount === 1) {
    const parts = trimmed.split(".");
    if (parts[1].length === 3 && precision === 3) {
      // Ambíguo: 12.000 pode ser 12.000 (decimal) ou 12000/1000=12
      // Para precision=3, tratar como milhar: 12.000 -> 12000 / 1000 = 12
      const asInt = trimmed.replace(/\./g, "");
      return parseInt(asInt) / Math.pow(10, precision);
    }
    // Para precision=6 com 1 ponto e 6 dígitos após: ex 5091.990000
    if (parts[1].length === precision) {
      return parseFloat(trimmed) || 0;
    }
    // Default: tratar como decimal normal
    return parseFloat(trimmed) || 0;
  }
  
  // Sem pontos: número inteiro, pode ser valor direto (ex: pedidos=11)
  return parseFloat(trimmed) || 0;
}

function ImportacaoVendasTab() {
  const [file, setFile] = useState<File | null>(null);
  const [rawText, setRawText] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [previewRows, setPreviewRows] = useState<string[][]>([]);
  const [totalRows, setTotalRows] = useState(0);
  const [columnMapping, setColumnMapping] = useState<Record<string, number>>({});
  const [step, setStep] = useState<"upload" | "mapping" | "uploading" | "importing" | "done">("upload");
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number } | null>(null);
  const [showSqlHelper, setShowSqlHelper] = useState(false);
  const [allParsedRows, setAllParsedRows] = useState<string[][]>([]);
  const [currentJobId, setCurrentJobId] = useState<number | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  const stats = trpc.vendasDiarias.stats.useQuery();
  const createJobMutation = trpc.importacao.vendasDiariasJobCreate.useMutation();
  const chunkMutation = trpc.importacao.vendasDiariasJobChunk.useMutation();
  const deleteMesMutation = trpc.importacao.deleteVendasMes.useMutation();
  const abortMutation = trpc.importJobs.abort.useMutation();
  const utils = trpc.useUtils();

  // Check for active job on mount (reattach)
  const activeJobQuery = trpc.importJobs.active.useQuery(
    { type: "vendas_diarias" },
    { enabled: !currentJobId, refetchOnWindowFocus: false }
  );

  // Reattach to active job
  useEffect(() => {
    if (activeJobQuery.data && !currentJobId) {
      if (activeJobQuery.data.status === "processing" || activeJobQuery.data.status === "pending") {
        setCurrentJobId(activeJobQuery.data.id);
        setIsImporting(true);
        setStep("importing");
      } else if (activeJobQuery.data.status === "completed" || activeJobQuery.data.status === "failed") {
        // Show last completed job result
        setCurrentJobId(activeJobQuery.data.id);
        setStep("done");
      }
    }
  }, [activeJobQuery.data]);

  // Job progress polling
  const jobProgress = trpc.importJobs.status.useQuery(
    { jobId: currentJobId || 0 },
    { enabled: !!currentJobId, refetchInterval: isImporting ? 2000 : false, refetchIntervalInBackground: true }
  );

  // React to job completion
  useEffect(() => {
    if (!jobProgress.data) return;
    if (jobProgress.data.status === "completed" && isImporting) {
      setIsImporting(false);
      setStep("done");
      toast.success(`Importação concluída! ${jobProgress.data.processedRows.toLocaleString("pt-BR")} registros processados.`);
      utils.vendasDiarias.stats.invalidate();
    }
    if (jobProgress.data.status === "failed" && isImporting) {
      setIsImporting(false);
      setStep("done");
      toast.error("Importação falhou.");
    }
  }, [jobProgress.data?.status]);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setFile(f);

    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target?.result as string;
      setRawText(text);
      parseCSV(text);
    };
    reader.readAsText(f);
  };

  const handlePaste = () => {
    if (!rawText.trim()) return;
    parseCSV(rawText);
  };

  const detectSeparator = (line: string): string => {
    if (line.includes("\t")) return "\t";
    if (line.split(";").length > line.split(",").length) return ";";
    return ",";
  };

  /**
   * Detecta se a primeira linha é header ou dados.
   * Validações:
   * - Se a primeira coluna parece um número inteiro (TenantId), provavelmente é dado
   * - Se a segunda coluna parece uma data (dd/mm/yyyy ou yyyy-mm-dd), provavelmente é dado
   * - Se a primeira linha contém palavras-chave de header, é header
   */
  const detectHasHeader = (firstRow: string[]): boolean => {
    // Se a primeira coluna é um número puro (TenantId), provavelmente não tem header
    const col0 = firstRow[0]?.trim() || "";
    const col1 = firstRow[1]?.trim() || "";
    
    const isCol0Numeric = /^\d+$/.test(col0.replace(/\./g, ""));
    const isCol1Date = /^\d{2}\/\d{2}\/\d{4}$/.test(col1) || /^\d{4}-\d{2}-\d{2}/.test(col1);
    
    // Se ambos parecem dados, não tem header
    if (isCol0Numeric && isCol1Date) return false;
    
    // Se algum campo da primeira linha bate com nomes esperados, tem header
    const headerKeywords = ["tenantid", "dia", "categoriaraiz", "plataforma", "isfulfillment", "plataformlabel", "itens", "pedidos", "unidades", "gmv"];
    const hasKeyword = firstRow.some(cell => 
      headerKeywords.some(kw => cell.toLowerCase().replace(/[_\s]/g, "").includes(kw))
    );
    if (hasKeyword) return true;
    
    // Default: se a primeira coluna não é numérica, assumir que é header
    return !isCol0Numeric;
  };

  /**
   * Tenta fazer match automático das colunas por formato dos dados quando não há header.
   * Ordem esperada: TenantId, Dia, CategoriaRaiz, Plataforma, IsFulfillment, PlataformaLabel, Itens, Pedidos, Unidades, GmvTotalRateado
   * Validação por tipo:
   * - TenantId: número inteiro positivo (ex: 14189)
   * - Dia: data no formato dd/mm/yyyy ou yyyy-mm-dd
   * - CategoriaRaiz: texto não-numérico
   * - Plataforma: texto não-numérico
   * - IsFulfillment: 0 ou 1
   * - PlataformaLabel: texto não-numérico
   * - Itens: número inteiro
   * - Pedidos: número inteiro
   * - Unidades: número (pode ter decimais)
   * - GmvTotalRateado: número (geralmente grande, com decimais)
   */
  const autoMatchColumns = (sampleRows: string[][]): Record<string, number> => {
    if (sampleRows.length === 0) return {};
    
    const numCols = sampleRows[0].length;
    if (numCols < 10) return {}; // Precisa de pelo menos 10 colunas
    
    // Analisar cada coluna com base em amostras
    const colAnalysis: Array<{ isInt: boolean; isDate: boolean; isBinary: boolean; isText: boolean; avgLength: number; maxVal: number }> = [];
    
    for (let col = 0; col < numCols; col++) {
      let intCount = 0, dateCount = 0, binaryCount = 0, textCount = 0;
      let totalLen = 0, maxVal = 0;
      const samples = sampleRows.slice(0, Math.min(10, sampleRows.length));
      
      for (const row of samples) {
        const val = (row[col] || "").trim();
        totalLen += val.length;
        const cleanNum = val.replace(/\./g, "");
        
        if (/^\d{2}\/\d{2}\/\d{4}$/.test(val) || /^\d{4}-\d{2}-\d{2}/.test(val)) {
          dateCount++;
        } else if (/^\d+$/.test(cleanNum)) {
          intCount++;
          maxVal = Math.max(maxVal, parseInt(cleanNum));
        } else if (val === "0" || val === "1") {
          binaryCount++;
          intCount++;
        } else {
          textCount++;
        }
        if (val === "0" || val === "1") binaryCount++;
      }
      
      colAnalysis.push({
        isInt: intCount >= samples.length * 0.8,
        isDate: dateCount >= samples.length * 0.8,
        isBinary: binaryCount >= samples.length * 0.9,
        isText: textCount >= samples.length * 0.5,
        avgLength: totalLen / samples.length,
        maxVal,
      });
    }
    
    const mapping: Record<string, number> = {};
    
    // Estratégia: se tem exatamente 10 colunas na ordem esperada, fazer match direto
    if (numCols === 10) {
      // Validar que a ordem faz sentido
      const a = colAnalysis;
      if (a[0].isInt && a[1].isDate && a[2].isText && a[3].isText && 
          (a[4].isBinary || a[4].isInt) && a[5].isText &&
          a[6].isInt && a[7].isInt && a[8].isInt && a[9].isInt) {
        mapping["tenantId"] = 0;
        mapping["dia"] = 1;
        mapping["categoriaRaiz"] = 2;
        mapping["plataforma"] = 3;
        mapping["isFulfillment"] = 4;
        mapping["plataformaLabel"] = 5;
        mapping["itens"] = 6;
        mapping["pedidos"] = 7;
        mapping["unidades"] = 8;
        mapping["gmvTotalRateado"] = 9;
        return mapping;
      }
    }
    
    // Estratégia genérica: encontrar por tipo
    const used = new Set<number>();
    
    // 1. Encontrar a coluna de data (Dia)
    const dateCol = colAnalysis.findIndex(a => a.isDate);
    if (dateCol >= 0) { mapping["dia"] = dateCol; used.add(dateCol); }
    
    // 2. Encontrar TenantId: inteiro antes da data, valores altos (>1000)
    for (let i = 0; i < numCols; i++) {
      if (used.has(i)) continue;
      if (colAnalysis[i].isInt && colAnalysis[i].maxVal > 1000 && i < (dateCol >= 0 ? dateCol : 2)) {
        mapping["tenantId"] = i; used.add(i); break;
      }
    }
    
    // 3. Encontrar IsFulfillment: coluna binária (só 0 e 1)
    for (let i = 0; i < numCols; i++) {
      if (used.has(i)) continue;
      if (colAnalysis[i].isBinary && colAnalysis[i].maxVal <= 1) {
        mapping["isFulfillment"] = i; used.add(i); break;
      }
    }
    
    // 4. Encontrar colunas de texto (CategoriaRaiz, Plataforma, PlataformaLabel)
    const textCols = colAnalysis.map((a, i) => ({ idx: i, ...a })).filter(a => a.isText && !used.has(a.idx));
    if (textCols.length >= 3) {
      mapping["categoriaRaiz"] = textCols[0].idx; used.add(textCols[0].idx);
      mapping["plataforma"] = textCols[1].idx; used.add(textCols[1].idx);
      mapping["plataformaLabel"] = textCols[2].idx; used.add(textCols[2].idx);
    } else if (textCols.length === 2) {
      mapping["categoriaRaiz"] = textCols[0].idx; used.add(textCols[0].idx);
      mapping["plataforma"] = textCols[1].idx; used.add(textCols[1].idx);
    }
    
    // 5. Encontrar colunas numéricas restantes (Itens, Pedidos, Unidades, GmvTotalRateado)
    const numCols2 = colAnalysis.map((a, i) => ({ idx: i, ...a })).filter(a => a.isInt && !used.has(a.idx));
    // Ordenar por índice para manter a ordem original
    numCols2.sort((a, b) => a.idx - b.idx);
    if (numCols2.length >= 4) {
      mapping["itens"] = numCols2[0].idx; used.add(numCols2[0].idx);
      mapping["pedidos"] = numCols2[1].idx; used.add(numCols2[1].idx);
      mapping["unidades"] = numCols2[2].idx; used.add(numCols2[2].idx);
      mapping["gmvTotalRateado"] = numCols2[3].idx; used.add(numCols2[3].idx);
    } else if (numCols2.length >= 2) {
      // Pelo menos pedidos e GMV
      mapping["pedidos"] = numCols2[0].idx; used.add(numCols2[0].idx);
      mapping["gmvTotalRateado"] = numCols2[numCols2.length - 1].idx;
    }
    
    return mapping;
  };

  const parseCSV = (text: string) => {
    const lines = text.trim().split(/\r?\n/);
    if (lines.length < 2) {
      toast.error("Arquivo deve ter pelo menos 2 linhas");
      return;
    }

    const firstLine = lines[0];
    const separator = detectSeparator(firstLine);

    const firstRow = firstLine.split(separator).map((h) => h.trim().replace(/^"|"$/g, ""));
    const hasHeader = detectHasHeader(firstRow);

    let headerRow: string[];
    let dataRows: string[][];

    if (hasHeader) {
      headerRow = firstRow;
      dataRows = lines.slice(1).map((line) =>
        line.split(separator).map((cell) => cell.trim().replace(/^"|"$/g, ""))
      );
    } else {
      // Sem header: gerar nomes genéricos e usar primeira linha como dado
      headerRow = firstRow.map((_, i) => `Coluna ${i + 1}`);
      dataRows = lines.map((line) =>
        line.split(separator).map((cell) => cell.trim().replace(/^"|"$/g, ""))
      );
      toast.info("Header não detectado. Colunas mapeadas automaticamente por formato dos dados.");
    }

    setHeaders(headerRow);
    setAllParsedRows(dataRows);
    setTotalRows(dataRows.length);
    setPreviewRows(dataRows.slice(0, 5));

    let mapping: Record<string, number> = {};

    if (hasHeader) {
      // Match por nome do header
      for (const col of EXPECTED_COLUMNS_VENDAS) {
        const idx = headerRow.findIndex(
          (h) => h.toLowerCase().replace(/[_\s]/g, "") === col.label.toLowerCase().replace(/[_\s]/g, "")
        );
        if (idx >= 0) mapping[col.key] = idx;
      }
    } else {
      // Match automático por formato dos dados
      mapping = autoMatchColumns(dataRows);
    }

    setColumnMapping(mapping);
    setStep("mapping");
  };

  const allMapped = EXPECTED_COLUMNS_VENDAS.every((col) => columnMapping[col.key] !== undefined);

  const handleImport = async () => {
    if (!allMapped) {
      toast.error("Mapeie todas as colunas antes de importar");
      return;
    }

    // Parse all rows on the client side
    const rows = allParsedRows.map((row) => {
      const tenantId = parseInt(row[columnMapping["tenantId"]] || "0");
      const diaRaw = row[columnMapping["dia"]] || "";
      let dia = diaRaw;
      if (/^\d{2}\/\d{2}\/\d{4}$/.test(diaRaw)) {
        const [d, m, y] = diaRaw.split("/");
        dia = `${y}-${m}-${d}`;
      } else if (/^\d{4}-\d{2}-\d{2}/.test(diaRaw)) {
        dia = diaRaw.substring(0, 10);
      }
      const categoriaRaiz = row[columnMapping["categoriaRaiz"]] || null;
      const plataforma = row[columnMapping["plataforma"]] || "";
      const isFulfillment = parseInt(row[columnMapping["isFulfillment"]] || "0") || 0;
      const plataformaLabel = row[columnMapping["plataformaLabel"]] || plataforma;
      const itens = parseInt((row[columnMapping["itens"]] || "0").replace(/\./g, "")) || 0;
      const pedidos = parseInt((row[columnMapping["pedidos"]] || "0").replace(/\./g, "")) || 0;
      const unidadesRaw = row[columnMapping["unidades"]] || "0";
      const unidades = parseDecimalBR(unidadesRaw, 3);
      const gmvRaw = row[columnMapping["gmvTotalRateado"]] || "0";
      const gmvTotalRateado = parseDecimalBR(gmvRaw, 6);

      return { tenantId, dia, categoriaRaiz, plataforma, isFulfillment, plataformaLabel, itens, pedidos, unidades, gmvTotalRateado };
    }).filter((r) => r.tenantId > 0 && r.dia);

    try {
      // Step 1: Create the job
      const { jobId } = await createJobMutation.mutateAsync({ totalRows: rows.length });
      setCurrentJobId(jobId);
      setStep("uploading");

      // Step 2: Send data in chunks of 2,000 rows (smaller to avoid proxy limits)
      const CHUNK_SIZE = 2000;
      const totalChunks = Math.ceil(rows.length / CHUNK_SIZE);
      for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
        const chunkIndex = Math.floor(i / CHUNK_SIZE) + 1;
        setUploadProgress({ current: chunkIndex, total: totalChunks });
        const chunk = rows.slice(i, i + CHUNK_SIZE);
        const isLast = i + CHUNK_SIZE >= rows.length;
        await chunkMutation.mutateAsync({ jobId, rows: chunk, isLast });
      }

      setStep("importing");
      setIsImporting(true);
      toast.success("Dados enviados! Processamento iniciado no servidor.", { id: "upload-progress" });
    } catch (err: any) {
      toast.error(err.message || "Erro ao iniciar importação", { id: "upload-progress" });
    }
  };

  const handleReset = () => {
    setFile(null);
    setRawText("");
    setHeaders([]);
    setPreviewRows([]);
    setTotalRows(0);
    setColumnMapping({});
    setStep("upload");
    setAllParsedRows([]);
    setCurrentJobId(null);
    setIsImporting(false);
  };

  const handleAbort = async () => {
    if (!currentJobId) return;
    if (!confirm("Deseja cancelar a importação em andamento?")) return;
    try {
      await abortMutation.mutateAsync({ jobId: currentJobId });
      setIsImporting(false);
      toast.info("Importação cancelada.");
    } catch (err: any) {
      toast.error(err.message || "Erro ao cancelar");
    }
  };

  const handleDeleteMes = async (mesAno: string) => {
    if (!confirm(`Deseja deletar todos os registros de ${mesAno}?`)) return;
    try {
      const result = await deleteMesMutation.mutateAsync({ mesAno });
      toast.success(`${result.deleted} registros deletados`);
      utils.vendasDiarias.stats.invalidate();
    } catch (err: any) {
      toast.error(err.message || "Erro ao deletar");
    }
  };

  // Derive progress from job polling data
  const jp = jobProgress.data;
  const progressPct = jp && jp.totalRows > 0 ? (jp.processedRows / jp.totalRows) * 100 : 0;
  const jobStartedAt = jp?.startedAt ? new Date(jp.startedAt).getTime() : null;
  const elapsed = jobStartedAt ? Date.now() - jobStartedAt : 0;
  const rate = jp && jp.processedRows > 0 ? elapsed / jp.processedRows : 0;
  const remaining = jp ? rate * (jp.totalRows - jp.processedRows) : 0;

  return (
    <div className="space-y-4">
      {/* SQL Helper */}
      <Card className="p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-muted-foreground" />
            <span className="font-medium">Importação de Vendas Diárias</span>
          </div>
          <div className="flex gap-2">
            <Dialog open={showSqlHelper} onOpenChange={setShowSqlHelper}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                  <FileText className="h-4 w-4 mr-1" /> SQL Helper
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-3xl max-h-[80vh] overflow-auto">
                <DialogHeader>
                  <DialogTitle>Consulta SQL - Vendas Diárias</DialogTitle>
                  <DialogDescription>Execute no Management Studio e cole/importe o resultado aqui</DialogDescription>
                </DialogHeader>
                <pre className="bg-muted p-4 rounded text-xs overflow-auto max-h-[50vh] whitespace-pre-wrap">{SQL_HELPER_VENDAS}</pre>
                <DialogFooter>
                  <Button onClick={() => { navigator.clipboard.writeText(SQL_HELPER_VENDAS); toast.success("SQL copiado!"); }}>
                    <Copy className="h-4 w-4 mr-1" /> Copiar SQL
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </div>
        <p className="text-sm text-muted-foreground mt-2">
          Importa dados de vendas por dia/tenant/categoria/plataforma. Suporta arquivos CSV, TSV ou dados colados do Management Studio.
          Colunas: TenantId, Dia, CategoriaRaiz, Plataforma, IsFulfillment, PlataformaLabel, Itens, Pedidos, Unidades, GmvTotalRateado.
        </p>
      </Card>

      {/* Stats */}
      {stats.data && stats.data.totalRegistros > 0 && (
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-2">
            <Package className="h-4 w-4 text-muted-foreground" />
            <span className="font-medium text-sm">Dados Importados</span>
          </div>
          <div className="grid grid-cols-3 gap-4 text-sm">
            <div>
              <span className="text-muted-foreground">Total registros:</span>{" "}
              <span className="font-medium">{stats.data.totalRegistros.toLocaleString("pt-BR")}</span>
            </div>
            <div>
              <span className="text-muted-foreground">Tenants:</span>{" "}
              <span className="font-medium">{stats.data.tenants}</span>
            </div>
            <div>
              <span className="text-muted-foreground">Meses:</span>{" "}
              <span className="font-medium">{stats.data.meses.length}</span>
            </div>
          </div>
          {stats.data.meses.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {stats.data.meses.map((m: string) => (
                <Badge key={m} variant="outline" className="flex items-center gap-1">
                  {m}
                  <button
                    onClick={() => handleDeleteMes(m)}
                    className="ml-1 text-destructive hover:text-destructive/80"
                    title="Deletar mês"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Upload Step */}
      {step === "upload" && (
        <Card className="p-6">
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-2">Upload de arquivo (CSV/TSV)</label>
              <Input type="file" accept=".csv,.tsv,.txt" onChange={handleFileSelect} />
            </div>
            <div className="relative">
              <div className="absolute inset-0 flex items-center"><span className="w-full border-t" /></div>
              <div className="relative flex justify-center text-xs uppercase"><span className="bg-background px-2 text-muted-foreground">ou cole os dados</span></div>
            </div>
            <div>
              <textarea
                className="w-full h-40 p-3 border rounded-md text-xs font-mono resize-none"
                placeholder="Cole aqui o resultado do Management Studio (com cabeçalho)..."
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
              />
              <Button onClick={handlePaste} className="mt-2" disabled={!rawText.trim()}>
                Processar dados colados
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Mapping Step */}
      {step === "mapping" && (
        <Card className="p-6">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-medium">Mapeamento de Colunas</h3>
              <Badge variant="outline">{totalRows.toLocaleString("pt-BR")} linhas detectadas</Badge>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {EXPECTED_COLUMNS_VENDAS.map((col) => (
                <div key={col.key} className="flex items-center gap-2">
                  <span className="text-sm min-w-[130px]">{col.label}:</span>
                  <Select
                    value={columnMapping[col.key]?.toString() ?? ""}
                    onValueChange={(v) => setColumnMapping((prev) => ({ ...prev, [col.key]: parseInt(v) }))}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="Selecione..." />
                    </SelectTrigger>
                    <SelectContent>
                      {headers.map((h, idx) => (
                        <SelectItem key={idx} value={idx.toString()}>
                          {h}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {columnMapping[col.key] !== undefined && (
                    <CheckCircle2 className="h-4 w-4 text-green-500 shrink-0" />
                  )}
                </div>
              ))}
            </div>

            {/* Preview */}
            {previewRows.length > 0 && (
              <div className="mt-4">
                <h4 className="text-sm font-medium mb-2">Preview (5 primeiras linhas)</h4>
                <div className="overflow-auto max-h-48 border rounded">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        {headers.map((h, i) => (
                          <TableHead key={i} className="text-xs whitespace-nowrap">{h}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {previewRows.map((row, ri) => (
                        <TableRow key={ri}>
                          {row.map((cell, ci) => (
                            <TableCell key={ci} className="text-xs whitespace-nowrap">{cell}</TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )}

            <div className="flex gap-2">
              <Button onClick={handleImport} disabled={!allMapped}>
                <Play className="h-4 w-4 mr-1" /> Importar {totalRows.toLocaleString("pt-BR")} linhas
              </Button>
              <Button variant="outline" onClick={handleReset}>Cancelar</Button>
            </div>
          </div>
        </Card>
      )}

      {/* Uploading Step - sending chunks to server */}
      {step === "uploading" && (
        <Card className="p-6">
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <Loader2 className="h-5 w-5 animate-spin text-primary" />
              <span className="font-medium">Enviando dados ao servidor...</span>
            </div>
            <div className="text-sm text-muted-foreground bg-amber-50 border border-amber-200 rounded p-2">
              Os dados estão sendo enviados ao servidor em lotes. Não feche esta página até o envio ser concluído.
            </div>
            <Progress value={uploadProgress ? (uploadProgress.current / uploadProgress.total) * 100 : 0} className="h-3" />
            <div className="flex justify-between text-sm text-muted-foreground">
              <span>Lote {uploadProgress?.current || 0} de {uploadProgress?.total || 0}</span>
              <span>{uploadProgress ? ((uploadProgress.current / uploadProgress.total) * 100).toFixed(0) : 0}%</span>
            </div>
          </div>
        </Card>
      )}

      {/* Importing Step - server processing */}
      {step === "importing" && (
        <Card className="p-6">
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <Loader2 className="h-5 w-5 animate-spin text-primary" />
              <span className="font-medium">Processando vendas no servidor...</span>
            </div>
            <div className="text-sm text-muted-foreground bg-blue-50 border border-blue-200 rounded p-2">
              Os dados já foram enviados e estão sendo processados no servidor. Você pode navegar para outras telas e voltar aqui a qualquer momento para acompanhar o progresso.
            </div>
            <Progress value={progressPct} className="h-3" />
            <div className="flex justify-between text-sm text-muted-foreground">
              <span>{(jp?.processedRows || 0).toLocaleString("pt-BR")} / {(jp?.totalRows || 0).toLocaleString("pt-BR")} linhas</span>
              <span>{progressPct.toFixed(1)}%</span>
            </div>
            <div className="flex justify-between text-sm">
              <span>Tempo decorrido: ~{formatDuration(elapsed)}</span>
              {remaining > 0 && <span>Estimativa restante: ~{formatDuration(remaining)}</span>}
            </div>
            {jp && jp.errorCount > 0 && (
              <div className="text-sm text-destructive">{jp.errorCount} erros encontrados</div>
            )}
            <Button variant="outline" size="sm" onClick={handleAbort}>
              Cancelar importação
            </Button>
          </div>
        </Card>
      )}

      {/* Done Step */}
      {step === "done" && (
        <Card className="p-6">
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              {jp?.status === "failed" ? (
                <><AlertTriangle className="h-5 w-5 text-destructive" /><span className="font-medium">Importação falhou</span></>
              ) : (
                <><CheckCircle2 className="h-5 w-5 text-green-500" /><span className="font-medium">Importação concluída!</span></>
              )}
            </div>
            <div className="grid grid-cols-3 gap-4 text-sm">
              <div>
                <span className="text-muted-foreground">Processados:</span>{" "}
                <span className="font-medium">{(jp?.processedRows || 0).toLocaleString("pt-BR")}</span>
              </div>
              <div>
                <span className="text-muted-foreground">Erros:</span>{" "}
                <span className={`font-medium ${(jp?.errorCount || 0) > 0 ? "text-destructive" : ""}`}>{jp?.errorCount || 0}</span>
              </div>
              <div>
                <span className="text-muted-foreground">Tempo total:</span>{" "}
                <span className="font-medium">{formatDuration(elapsed)}</span>
              </div>
            </div>
            {jp?.errors && Array.isArray(jp.errors) && jp.errors.length > 0 && (
              <div className="max-h-40 overflow-auto border rounded p-2">
                {(jp.errors as { line: number; error: string }[]).slice(0, 20).map((err: { line: number; error: string }, i: number) => (
                  <div key={i} className="text-xs text-destructive">Linha {err.line}: {err.error}</div>
                ))}
                {jp.errors.length > 20 && (
                  <div className="text-xs text-muted-foreground mt-1">...e mais {jp.errors.length - 20} erros</div>
                )}
              </div>
            )}
            <Button variant="outline" onClick={handleReset}>
              Nova importação
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}


// ========== CONTATOS IMPORT TAB ==========
function ContatosImportTab() {
  const [rawText, setRawText] = useState("");
  const [preview, setPreview] = useState<Array<{ codigoT: string; nome?: string; email?: string; telefone?: string }>>([]);
  const [imported, setImported] = useState(false);
  const [result, setResult] = useState<{ inserted: number; skipped: number } | null>(null);

  const importMutation = trpc.contatos_crud.importBatch.useMutation({
    onSuccess: (data) => {
      setResult(data);
      setImported(true);
      toast.success(`${data.inserted} contatos importados com sucesso`);
    },
    onError: (err) => {
      toast.error(`Erro: ${err.message}`);
    },
  });

  const handleParse = () => {
    const lines = rawText.trim().split("\n").filter((l) => l.trim());
    if (lines.length === 0) {
      toast.error("Cole dados com pelo menos uma linha");
      return;
    }

    // Detect separator (tab or ;)
    const separator = lines[0].includes("\t") ? "\t" : ";";
    const headers = lines[0].split(separator).map((h) => h.trim().toLowerCase());

    // Map headers to fields
    const fieldMap: Record<string, string> = {
      "codigo_t": "codigoT", "codigot": "codigoT", "código t": "codigoT", "codigo t": "codigoT",
      "código": "codigoT", "codigo": "codigoT", "code": "codigoT", "cod": "codigoT",
      "nome": "nome", "name": "nome", "contato": "nome",
      "email": "email", "e-mail": "email", "e_mail": "email",
      "telefone": "telefone", "phone": "telefone", "tel": "telefone", "celular": "telefone", "fone": "telefone",
    };

    const colMapping: (string | null)[] = headers.map((h) => fieldMap[h] || null);

    // Check if at least codigoT is mapped
    if (!colMapping.includes("codigoT")) {
      toast.error("Não foi possível identificar a coluna de Código T. Use headers: codigo_t, email, nome, telefone");
      return;
    }

    const parsed: Array<{ codigoT: string; nome?: string; email?: string; telefone?: string }> = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(separator).map((c) => c.trim());
      const row: any = {};
      colMapping.forEach((field, idx) => {
        if (field && cols[idx]) {
          row[field] = cols[idx];
        }
      });
      if (row.codigoT) {
        parsed.push(row);
      }
    }

    if (parsed.length === 0) {
      toast.error("Nenhuma linha válida encontrada");
      return;
    }

    setPreview(parsed);
    toast.success(`${parsed.length} linhas detectadas`);
  };

  const handleImport = () => {
    if (preview.length === 0) return;
    importMutation.mutate({ rows: preview });
  };

  const handleReset = () => {
    setRawText("");
    setPreview([]);
    setImported(false);
    setResult(null);
  };

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <h3 className="font-semibold text-sm mb-2">Importar Contatos</h3>
        <p className="text-xs text-muted-foreground mb-3">
          Cole dados do Google Sheets com colunas separadas por TAB ou ponto-e-vírgula.
          Colunas aceitas: <strong>codigo_t</strong> (obrigatório), <strong>nome</strong>, <strong>email</strong>, <strong>telefone</strong>.
          Pode importar apenas uma informação (ex: só codigo_t + email).
          Um cliente pode ter múltiplos contatos.
        </p>

        {!imported ? (
          <>
            <Textarea
              placeholder={"codigo_t\temail\tnome\nTDCLFL\tcontato@empresa.com\tJoão Silva\nTDCLM5\toutro@email.com\t"}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={8}
              className="font-mono text-xs mb-3"
            />
            <div className="flex gap-2">
              <Button onClick={handleParse} disabled={!rawText.trim()}>
                <Eye className="w-4 h-4 mr-1" /> Visualizar
              </Button>
              {preview.length > 0 && (
                <Button onClick={handleImport} disabled={importMutation.isPending} variant="default">
                  {importMutation.isPending ? (
                    <><Loader2 className="w-4 h-4 mr-1 animate-spin" /> Importando...</>
                  ) : (
                    <><Upload className="w-4 h-4 mr-1" /> Importar {preview.length} contatos</>
                  )}
                </Button>
              )}
            </div>

            {preview.length > 0 && (
              <div className="mt-4 max-h-64 overflow-auto border rounded">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs">Código T</TableHead>
                      <TableHead className="text-xs">Nome</TableHead>
                      <TableHead className="text-xs">E-mail</TableHead>
                      <TableHead className="text-xs">Telefone</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.slice(0, 20).map((row, i) => (
                      <TableRow key={i}>
                        <TableCell className="text-xs font-mono">{row.codigoT}</TableCell>
                        <TableCell className="text-xs">{row.nome || "—"}</TableCell>
                        <TableCell className="text-xs">{row.email || "—"}</TableCell>
                        <TableCell className="text-xs">{row.telefone || "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {preview.length > 20 && (
                  <p className="text-xs text-muted-foreground p-2">...e mais {preview.length - 20} linhas</p>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-green-500">
              <CheckCircle2 className="w-5 h-5" />
              <span className="font-medium">Importação concluída</span>
            </div>
            {result && (
              <div className="text-sm text-muted-foreground">
                <p>{result.inserted} contatos inseridos</p>
                {result.skipped > 0 && <p>{result.skipped} linhas ignoradas (sem dados)</p>}
              </div>
            )}
            <Button variant="outline" onClick={handleReset}>
              Nova importação
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
