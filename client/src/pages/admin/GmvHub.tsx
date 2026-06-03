import { useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { Copy, Upload, HelpCircle } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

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

export default function AdminGmvHub() {
  const [pastedText, setPastedText] = useState("");
  const [parsedData, setParsedData] = useState<ParsedRow[] | null>(null);
  const [mode, setMode] = useState<"overwrite" | "addNew">("overwrite");
  const [importing, setImporting] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const importMutation = trpc.importacao.gmvHub.useMutation();
  const { data: existingData, refetch } = trpc.gmvHub.data.useQuery();

  function handleParse() {
    if (!pastedText.trim()) {
      toast.error("Cole os dados primeiro");
      return;
    }

    const lines = pastedText.trim().split("\n");
    if (lines.length < 2) {
      toast.error("Dados insuficientes (precisa de header + pelo menos 1 linha)");
      return;
    }

    const headerLine = lines[0].split("\t").map(h => h.trim().toLowerCase());
    const colMap: Record<string, number> = {};
    headerLine.forEach((h, i) => { colMap[h] = i; });

    // Expected: TenantId, Ano, Mes, Plataforma, IsFulfillment, PlataformaLabel, GMV
    const tenantIdx = colMap['tenantid'] ?? colMap['tenant_id'] ?? -1;
    const anoIdx = colMap['ano'] ?? -1;
    const mesIdx = colMap['mes'] ?? -1;
    const platIdx = colMap['plataforma'] ?? -1;
    const fulIdx = colMap['isfulfillment'] ?? colMap['is_fulfillment'] ?? -1;
    const labelIdx = colMap['plataformalabel'] ?? colMap['plataforma_label'] ?? -1;
    const gmvIdx = colMap['gmv'] ?? colMap['valor'] ?? -1;

    if (tenantIdx === -1 || anoIdx === -1 || mesIdx === -1 || gmvIdx === -1) {
      toast.error("Colunas obrigatórias não encontradas: TenantId, Ano, Mes, GMV");
      return;
    }

    const rows: ParsedRow[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split("\t");
      const tenantId = parseInt(cols[tenantIdx], 10);
      const ano = parseInt(cols[anoIdx], 10);
      const mes = parseInt(cols[mesIdx], 10);
      if (isNaN(tenantId) || isNaN(ano) || isNaN(mes)) continue;

      const plataforma = platIdx >= 0 ? (cols[platIdx] || "").trim() : "";
      const isFulfillment = fulIdx >= 0 ? (cols[fulIdx]?.trim() === "1" || cols[fulIdx]?.trim().toLowerCase() === "true") : false;
      const plataformaLabel = labelIdx >= 0 ? (cols[labelIdx] || "").trim() : (plataforma + (isFulfillment ? " Full" : ""));
      const rawVal = (cols[gmvIdx] || "0").replace(",", ".").replace(/\s/g, "");
      const valor = parseFloat(rawVal);

      if (isNaN(valor)) continue;

      rows.push({ tenantId, ano, mes, plataforma, isFulfillment, plataformaLabel, valor });
    }

    if (rows.length === 0) {
      toast.error("Nenhuma linha válida encontrada");
      return;
    }

    setParsedData(rows);
    const uniqueTenants = new Set(rows.map(r => r.tenantId)).size;
    toast.success(`${rows.length} registros de ${uniqueTenants} tenants identificados`);
  }

  async function handleImport() {
    if (!parsedData) return;
    setImporting(true);
    try {
      const result = await importMutation.mutateAsync({ rows: parsedData, mode });
      if (mode === "overwrite") {
        toast.success(`Importação concluída: ${result.updated} registros atualizados`);
      } else {
        toast.success(`Importação concluída: ${result.inserted} inseridos, ${result.skipped} já existentes`);
      }
      setParsedData(null);
      setPastedText("");
      refetch();
    } catch (err: any) {
      toast.error(`Erro: ${err.message}`);
    } finally {
      setImporting(false);
    }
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
            Cole os dados do Management Studio (Copiar com Header). Colunas: TenantId, Ano, Mes, Plataforma, IsFulfillment, PlataformaLabel, GMV.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <textarea
            ref={textareaRef}
            className="w-full h-40 p-3 border rounded-md font-mono text-xs bg-muted/30 resize-y"
            placeholder="Cole aqui os dados (tab-separated com header)..."
            value={pastedText}
            onChange={(e) => setPastedText(e.target.value)}
          />

          <div className="flex items-center gap-4">
            <Button onClick={handleParse} variant="outline">
              <Copy className="w-4 h-4 mr-2" /> Pré-visualizar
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

          {parsedData && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Badge variant="default">{parsedData.length} registros</Badge>
                <Badge variant="secondary">{new Set(parsedData.map(r => r.tenantId)).size} tenants</Badge>
                <Badge variant="secondary">{new Set(parsedData.map(r => r.plataformaLabel)).size} plataformas</Badge>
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
