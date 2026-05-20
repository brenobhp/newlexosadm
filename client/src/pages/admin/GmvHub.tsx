import { useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { Copy, Upload, Trash2 } from "lucide-react";

function parseMonthHeader(header: string): { mes: string; ano: number } | null {
  const match = header.trim().match(/^([A-Za-z]{3})\/?(\d{4})$/);
  if (!match) return null;
  const mesMap: Record<string, string> = {
    jan: "Jan", fev: "Fev", mar: "Mar", abr: "Abr", mai: "Mai", jun: "Jun",
    jul: "Jul", ago: "Ago", set: "Set", out: "Out", nov: "Nov", dez: "Dez",
  };
  const mes = mesMap[match[1].toLowerCase()];
  if (!mes) return null;
  return { mes, ano: parseInt(match[2], 10) };
}

export default function AdminGmvHub() {
  const [pastedText, setPastedText] = useState("");
  const [parsedData, setParsedData] = useState<{ tenantId: number; values: Record<string, number> }[] | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [mode, setMode] = useState<"overwrite" | "addNew">("addNew");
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

    const headerLine = lines[0].split("\t");
    // First column is TenantId, rest are month columns
    const monthHeaders = headerLine.slice(1).filter((h) => parseMonthHeader(h) !== null);
    setHeaders(monthHeaders);

    const rows: { tenantId: number; values: Record<string, number> }[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split("\t");
      const tenantId = parseInt(cols[0], 10);
      if (isNaN(tenantId)) continue;

      const values: Record<string, number> = {};
      for (let j = 1; j < headerLine.length; j++) {
        const header = headerLine[j];
        if (!parseMonthHeader(header)) continue;
        const rawVal = (cols[j] || "0").replace(",", ".");
        const val = parseFloat(rawVal);
        if (!isNaN(val)) {
          values[header.trim()] = val;
        }
      }
      rows.push({ tenantId, values });
    }

    if (rows.length === 0) {
      toast.error("Nenhuma linha válida encontrada");
      return;
    }

    setParsedData(rows);
    toast.success(`${rows.length} tenants e ${monthHeaders.length} meses identificados`);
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
        {existingData && existingData.rows.length > 0 && (
          <Badge variant="secondary">{existingData.rows.length} tenants • {existingData.months.length} meses</Badge>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Importar GMV</CardTitle>
          <p className="text-sm text-muted-foreground">
            Cole os dados do Management Studio (Copiar com Header). Primeira coluna: TenantId, demais: meses (ex: Jan/2025, Fev/2025).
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
                <option value="addNew">Apenas adicionar novos</option>
                <option value="overwrite">Sobrescrever tudo</option>
              </select>
            </div>
          </div>

          {parsedData && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Badge variant="default">{parsedData.length} tenants</Badge>
                <Badge variant="secondary">{headers.length} meses</Badge>
                <span className="text-xs text-muted-foreground">
                  Meses: {headers.slice(0, 5).join(", ")}{headers.length > 5 ? `, ... +${headers.length - 5}` : ""}
                </span>
              </div>

              <div className="max-h-60 overflow-auto border rounded">
                <table className="w-full text-xs">
                  <thead className="bg-muted sticky top-0">
                    <tr>
                      <th className="px-2 py-1 text-left">TenantId</th>
                      {headers.slice(0, 6).map((h) => (
                        <th key={h} className="px-2 py-1 text-right">{h}</th>
                      ))}
                      {headers.length > 6 && <th className="px-2 py-1 text-right">...</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {parsedData.slice(0, 10).map((row) => (
                      <tr key={row.tenantId} className="border-t">
                        <td className="px-2 py-1 font-mono">{row.tenantId}</td>
                        {headers.slice(0, 6).map((h) => (
                          <td key={h} className="px-2 py-1 text-right">
                            {(row.values[h] || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                          </td>
                        ))}
                        {headers.length > 6 && <td className="px-2 py-1 text-right text-muted-foreground">...</td>}
                      </tr>
                    ))}
                    {parsedData.length > 10 && (
                      <tr className="border-t">
                        <td colSpan={Math.min(headers.length, 6) + 2} className="px-2 py-1 text-center text-muted-foreground">
                          ... +{parsedData.length - 10} tenants
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <Button onClick={handleImport} disabled={importing}>
                <Upload className="w-4 h-4 mr-2" />
                {importing ? "Importando..." : `Importar ${parsedData.length} tenants`}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {existingData && existingData.rows.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Dados Atuais</CardTitle>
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
