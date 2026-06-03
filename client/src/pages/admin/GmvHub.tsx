import { useState, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { Copy, Upload, HelpCircle, Eye, Check, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface ParsedRow {
  tenantId: number;
  ano: number;
  mes: number;
  plataforma: string;
  isFulfillment: boolean;
  plataformaLabel: string;
  valor: number;
}

const SQL_HELP = `SELECT
    p.TenantId,
    YEAR(p.DataAprovacao)                                              AS Ano,
    MONTH(p.DataAprovacao)                                             AS Mes,
    pl.Nome                                                            AS Plataforma,
    i.IsFulfillment,
    pl.Nome + CASE WHEN i.IsFulfillment = 1 THEN ' Full' ELSE '' END  AS PlataformaLabel,
    SUM(p.Total)                                                       AS GMV
FROM Pedido p WITH (NOLOCK)
INNER JOIN Integracao i  WITH (NOLOCK) ON p.IntegracaoId = i.IntegracaoId
INNER JOIN Plataforma pl WITH (NOLOCK) ON i.PlataformaId = pl.PlataformaId
WHERE p.DataAprovacao >= '20250101 00:00:00'
  AND p.DataAprovacao <  DATEADD(MONTH, DATEDIFF(MONTH, 0, GETDATE()), 0)
  AND EXISTS (
      SELECT 1
      FROM Entrega e WITH (NOLOCK)
      WHERE e.PedidoId = p.PedidoId
  )
GROUP BY
    p.TenantId,
    YEAR(p.DataAprovacao),
    MONTH(p.DataAprovacao),
    pl.Nome,
    i.IsFulfillment
ORDER BY
    p.TenantId,
    Ano,
    Mes,
    PlataformaLabel`;

// Target fields the backend expects
const TARGET_FIELDS = [
  { key: "tenantId", label: "TenantId", required: true },
  { key: "ano", label: "Ano", required: true },
  { key: "mes", label: "Mês", required: true },
  { key: "plataforma", label: "Plataforma", required: false },
  { key: "isFulfillment", label: "IsFulfillment", required: false },
  { key: "plataformaLabel", label: "PlataformaLabel", required: false },
  { key: "valor", label: "GMV", required: true },
];

// Auto-mapping: header text (lowercase) → target field key
const COLUMN_MAP: Record<string, string> = {
  "tenantid": "tenantId",
  "tenant_id": "tenantId",
  "tenant id": "tenantId",
  "ano": "ano",
  "mes": "mes",
  "mês": "mes",
  "plataforma": "plataforma",
  "isfulfillment": "isFulfillment",
  "is_fulfillment": "isFulfillment",
  "plataformalabel": "plataformaLabel",
  "plataforma_label": "plataformaLabel",
  "plataforma label": "plataformaLabel",
  "gmv": "valor",
  "valor": "valor",
  "total": "valor",
};

function parseTabSeparated(text: string): { headers: string[]; rows: string[][] } {
  const lines = text.trim().split("\n").filter((l) => l.trim());
  if (lines.length === 0) return { headers: [], rows: [] };
  const headers = lines[0].split("\t").map((h) => h.trim());
  const rows = lines.slice(1).map((line) => line.split("\t").map((c) => c.trim()));
  return { headers, rows };
}

export default function AdminGmvHub() {
  const [pastedText, setPastedText] = useState("");
  const [preview, setPreview] = useState<{ headers: string[]; rows: string[][] } | null>(null);
  const [columnOverrides, setColumnOverrides] = useState<Record<number, string>>({});
  const [parsedData, setParsedData] = useState<ParsedRow[] | null>(null);
  const [mode, setMode] = useState<"overwrite" | "addNew">("overwrite");
  const [importing, setImporting] = useState(false);

  const importMutation = trpc.importacao.gmvHub.useMutation();
  const { data: existingData, refetch } = trpc.gmvHub.data.useQuery();

  // Compute mapping status for each header
  const headerMappings = useMemo(() => {
    if (!preview) return [];
    return preview.headers.map((header, idx) => {
      const override = columnOverrides[idx];
      const autoMatch = COLUMN_MAP[header.toLowerCase()];
      const mappedTo = override || autoMatch || null;
      const targetLabel = mappedTo ? TARGET_FIELDS.find(f => f.key === mappedTo)?.label || mappedTo : null;
      return { header, idx, mappedTo, targetLabel, isAutoMapped: !!autoMatch && !override, isManualMapped: !!override, isUnmapped: !mappedTo };
    });
  }, [preview, columnOverrides]);

  // Fields already mapped (to prevent duplicates)
  const usedFields = useMemo(() => {
    const used = new Set<string>();
    headerMappings.forEach(m => { if (m.mappedTo) used.add(m.mappedTo); });
    return used;
  }, [headerMappings]);

  const mappedCount = headerMappings.filter(m => !m.isUnmapped).length;
  const unmappedCount = headerMappings.filter(m => m.isUnmapped).length;

  // Check if all required fields are mapped
  const missingRequired = TARGET_FIELDS.filter(f => f.required && !usedFields.has(f.key));

  function handlePreview() {
    const { headers, rows } = parseTabSeparated(pastedText);
    if (headers.length === 0) {
      toast.error("Nenhum dado encontrado. Verifique se copiou corretamente.");
      return;
    }
    setPreview({ headers, rows });
    setColumnOverrides({});
    setParsedData(null);
  }

  function handleOverrideChange(headerIdx: number, targetKey: string) {
    const newOverrides = { ...columnOverrides };
    if (targetKey === "__none__") {
      delete newOverrides[headerIdx];
    } else {
      newOverrides[headerIdx] = targetKey;
    }
    setColumnOverrides(newOverrides);
    setParsedData(null);
  }

  function handleConfirmMapping() {
    if (!preview) return;
    if (missingRequired.length > 0) {
      toast.error(`Campos obrigatórios não mapeados: ${missingRequired.map(f => f.label).join(", ")}`);
      return;
    }

    // Build final column index mapping
    const finalMap: Record<string, number> = {};
    headerMappings.forEach(m => {
      if (m.mappedTo) finalMap[m.mappedTo] = m.idx;
    });

    const rows: ParsedRow[] = [];
    for (const row of preview.rows) {
      const tenantId = parseInt(row[finalMap["tenantId"]] || "", 10);
      const ano = parseInt(row[finalMap["ano"]] || "", 10);
      const mes = parseInt(row[finalMap["mes"]] || "", 10);
      if (isNaN(tenantId) || isNaN(ano) || isNaN(mes)) continue;

      const plataforma = finalMap["plataforma"] !== undefined ? (row[finalMap["plataforma"]] || "").trim() : "";
      const isFulfillment = finalMap["isFulfillment"] !== undefined
        ? (row[finalMap["isFulfillment"]]?.trim() === "1" || row[finalMap["isFulfillment"]]?.trim().toLowerCase() === "true")
        : false;
      const plataformaLabel = finalMap["plataformaLabel"] !== undefined
        ? (row[finalMap["plataformaLabel"]] || "").trim()
        : (plataforma + (isFulfillment ? " Full" : ""));
      
      // Parse GMV value - handle Brazilian number format
      let rawVal = row[finalMap["valor"]] || "0";
      if (rawVal.includes(",")) {
        rawVal = rawVal.replace(/\./g, "").replace(",", ".");
      } else if (rawVal.includes(".")) {
        const dotParts = rawVal.split(".");
        const allGroupsOf3 = dotParts.slice(1).every(part => part.length === 3);
        if (allGroupsOf3) {
          rawVal = rawVal.replace(/\./g, "");
        }
      }
      const valor = parseFloat(rawVal.replace(/\s/g, ""));

      if (isNaN(valor)) continue;
      rows.push({ tenantId, ano, mes, plataforma, isFulfillment, plataformaLabel, valor });
    }

    if (rows.length === 0) {
      toast.error("Nenhuma linha válida encontrada após o mapeamento");
      return;
    }

    setParsedData(rows);
    toast.success(`${rows.length} registros de ${new Set(rows.map(r => r.tenantId)).size} tenants identificados`);
  }

  async function handleImport() {
    if (!parsedData) return;
    setImporting(true);
    try {
      const BATCH_SIZE = 2000;
      const totalBatches = Math.ceil(parsedData.length / BATCH_SIZE);
      let totalInserted = 0;
      let totalSkipped = 0;
      let totalUpdated = 0;

      for (let i = 0; i < totalBatches; i++) {
        const batch = parsedData.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE);
        if (totalBatches > 1) {
          toast.info(`Processando lote ${i + 1} de ${totalBatches}...`);
        }
        const result = await importMutation.mutateAsync({ rows: batch, mode });
        totalInserted += result.inserted || 0;
        totalSkipped += result.skipped || 0;
        totalUpdated += result.updated || 0;
      }

      if (mode === "overwrite") {
        toast.success(`Importação concluída: ${totalInserted + totalUpdated} registros importados`);
      } else {
        toast.success(`Importação concluída: ${totalInserted} inseridos, ${totalSkipped} já existentes`);
      }
      setParsedData(null);
      setPreview(null);
      setPastedText("");
      refetch();
    } catch (err: any) {
      toast.error(`Erro: ${err.message}`);
    } finally {
      setImporting(false);
    }
  }

  function handleReset() {
    setPastedText("");
    setPreview(null);
    setParsedData(null);
    setColumnOverrides({});
  }

  return (
    <div className="container py-6 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">GMV Hub</h1>
        <div className="flex items-center gap-2">
          {existingData && existingData.rows.length > 0 && (
            <Badge variant="secondary">{existingData.rows.length} tenants • {existingData.months.length} meses</Badge>
          )}
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline" size="sm">
                <HelpCircle className="w-4 h-4 mr-1" /> SQL
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-3xl max-h-[80vh] overflow-auto">
              <DialogHeader>
                <DialogTitle>Consulta SQL — GMV Hub</DialogTitle>
              </DialogHeader>
              <div className="relative">
                <pre className="bg-muted p-4 rounded-md text-xs font-mono whitespace-pre-wrap overflow-auto max-h-[60vh]">{SQL_HELP}</pre>
                <Button
                  variant="outline"
                  size="sm"
                  className="absolute top-2 right-2"
                  onClick={() => {
                    navigator.clipboard.writeText(SQL_HELP);
                    toast.success("SQL copiado!");
                  }}
                >
                  <Copy className="w-3 h-3 mr-1" /> Copiar
                </Button>
              </div>
              <p className="text-xs text-muted-foreground mt-2">
                Execute esta consulta no Management Studio e copie o resultado com header (Ctrl+Shift+C).
              </p>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Importar GMV</CardTitle>
          <p className="text-sm text-muted-foreground">
            Cole os dados do Management Studio (Copiar com Header). Colunas esperadas: TenantId, Ano, Mes, Plataforma, IsFulfillment, PlataformaLabel, GMV.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Step 1: Paste data */}
          {!preview && (
            <div className="space-y-3">
              <textarea
                className="w-full h-40 p-3 border rounded-md font-mono text-xs bg-muted/30 resize-y"
                placeholder="Cole aqui os dados (tab-separated com header)..."
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
              />
              <Button onClick={handlePreview} disabled={!pastedText.trim()}>
                <Eye className="h-4 w-4 mr-2" />
                Pré-visualizar
              </Button>
            </div>
          )}

          {/* Step 2: Column mapping */}
          {preview && !parsedData && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Badge variant="secondary" className="text-xs">
                    {preview.rows.length} linhas detectadas
                  </Badge>
                  <Badge variant="secondary" className="text-xs">
                    {preview.headers.length} colunas
                  </Badge>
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
                </div>
                <Button variant="ghost" size="sm" onClick={handleReset}>
                  Voltar
                </Button>
              </div>

              {/* Column Mapping Panel */}
              <div className="border rounded-lg p-4 space-y-3 bg-muted/30">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">Mapeamento de Colunas</span>
                  {missingRequired.length === 0 ? (
                    <Badge className="text-[10px] bg-emerald-100 text-emerald-700">
                      <Check className="h-3 w-3 mr-0.5" /> Pronto para importar
                    </Badge>
                  ) : (
                    <Badge className="text-[10px] bg-orange-100 text-orange-700">
                      Faltam: {missingRequired.map(f => f.label).join(", ")}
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
                          {TARGET_FIELDS.map((field) => (
                            <SelectItem
                              key={field.key}
                              value={field.key}
                              disabled={usedFields.has(field.key) && mapping.mappedTo !== field.key}
                            >
                              {field.label} {field.required ? "*" : ""}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ))}
                </div>
              </div>

              {/* Preview table */}
              <div className="max-h-48 overflow-auto border rounded">
                <table className="w-full text-xs">
                  <thead className="bg-muted sticky top-0">
                    <tr>
                      {preview.headers.map((h, i) => {
                        const m = headerMappings[i];
                        return (
                          <th key={i} className={`px-2 py-1 text-left ${m?.isUnmapped ? 'text-muted-foreground/50' : ''}`}>
                            {m?.targetLabel || h}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.slice(0, 5).map((row, idx) => (
                      <tr key={idx} className="border-t">
                        {row.map((cell, ci) => {
                          const m = headerMappings[ci];
                          return (
                            <td key={ci} className={`px-2 py-1 font-mono ${m?.isUnmapped ? 'text-muted-foreground/40' : ''}`}>
                              {cell}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center gap-4">
                <Button onClick={handleConfirmMapping} disabled={missingRequired.length > 0}>
                  <Check className="w-4 h-4 mr-2" />
                  Confirmar Mapeamento
                </Button>
                <div className="flex items-center gap-2">
                  <label className="text-sm font-medium">Modo:</label>
                  <select
                    className="border rounded px-2 py-1 text-sm"
                    value={mode}
                    onChange={(e) => setMode(e.target.value as "overwrite" | "addNew")}
                  >
                    <option value="overwrite">Sobrescrever existentes</option>
                    <option value="addNew">Apenas adicionar novos</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* Step 3: Confirm and import */}
          {parsedData && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Badge variant="default">{parsedData.length} registros</Badge>
                  <Badge variant="secondary">{new Set(parsedData.map(r => r.tenantId)).size} tenants</Badge>
                  <Badge variant="secondary">{new Set(parsedData.map(r => r.plataformaLabel)).size} plataformas</Badge>
                </div>
                <Button variant="ghost" size="sm" onClick={() => setParsedData(null)}>
                  Voltar ao mapeamento
                </Button>
              </div>

              <div className="max-h-60 overflow-auto border rounded">
                <table className="w-full text-xs">
                  <thead className="bg-muted sticky top-0">
                    <tr>
                      <th className="px-2 py-1 text-left">TenantId</th>
                      <th className="px-2 py-1 text-left">Ano</th>
                      <th className="px-2 py-1 text-left">Mes</th>
                      <th className="px-2 py-1 text-left">Plataforma</th>
                      <th className="px-2 py-1 text-center">Full?</th>
                      <th className="px-2 py-1 text-right">GMV</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsedData.slice(0, 15).map((row, idx) => (
                      <tr key={idx} className="border-t">
                        <td className="px-2 py-1 font-mono">{row.tenantId}</td>
                        <td className="px-2 py-1">{row.ano}</td>
                        <td className="px-2 py-1">{row.mes}</td>
                        <td className="px-2 py-1">{row.plataformaLabel}</td>
                        <td className="px-2 py-1 text-center">{row.isFulfillment ? "Sim" : "Não"}</td>
                        <td className="px-2 py-1 text-right">{row.valor.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</td>
                      </tr>
                    ))}
                    {parsedData.length > 15 && (
                      <tr className="border-t">
                        <td colSpan={6} className="px-2 py-1 text-center text-muted-foreground">
                          ... +{parsedData.length - 15} registros
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <Button onClick={handleImport} disabled={importing}>
                <Upload className="w-4 h-4 mr-2" />
                {importing ? "Importando..." : `Importar ${parsedData.length} registros`}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {existingData && existingData.rows.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Dados Atuais (Agregado por Tenant/Mês)</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="max-h-80 overflow-auto border rounded">
              <table className="w-full text-xs">
                <thead className="bg-muted sticky top-0">
                  <tr>
                    <th className="px-2 py-1 text-left">TenantId</th>
                    {existingData.months.map((m) => (
                      <th key={`${m.mes}/${m.ano}`} className="px-2 py-1 text-right">{m.mes}/{m.ano}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {existingData.rows.slice(0, 20).map((row) => (
                    <tr key={row.tenantId} className="border-t">
                      <td className="px-2 py-1 font-mono">{row.tenantId}</td>
                      {existingData.months.map((m) => {
                        const key = `${m.mes}/${m.ano}`;
                        return (
                          <td key={key} className="px-2 py-1 text-right">
                            {(row.values[key] || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  {existingData.rows.length > 20 && (
                    <tr className="border-t">
                      <td colSpan={existingData.months.length + 1} className="px-2 py-1 text-center text-muted-foreground">
                        ... +{existingData.rows.length - 20} tenants
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
