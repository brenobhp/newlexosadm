import { useState, useMemo } from "react";
import { trpc } from "@/lib/trpc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ArrowUpDown, ArrowUp, ArrowDown, ClipboardCopy, TrendingUp, TrendingDown, Minus } from "lucide-react";
import { toast } from "sonner";

type ViewMode = "gmv" | "pedidos";
type SortDir = "asc" | "desc";
type SortField = "nome" | "total" | string; // string for month columns

interface ColumnFilter {
  column: string;
  type: "text" | "range" | "growth";
  value: string;
  min?: number;
  max?: number;
}

function formatCurrency(val: number): string {
  if (val >= 1_000_000) return `R$ ${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `R$ ${(val / 1_000).toFixed(1)}k`;
  return `R$ ${val.toFixed(0)}`;
}

function formatNumber(val: number): string {
  return val.toLocaleString("pt-BR");
}

function formatMesLabel(mes: string): string {
  const [ano, m] = mes.split("-");
  const meses = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  return `${meses[parseInt(m) - 1]}/${ano.slice(2)}`;
}

function calcMoM(current: number, previous: number): number | null {
  if (previous === 0) return current > 0 ? 100 : null;
  return ((current - previous) / previous) * 100;
}

function calcYoY(current: number, yearAgo: number): number | null {
  if (yearAgo === 0) return current > 0 ? 100 : null;
  return ((current - yearAgo) / yearAgo) * 100;
}

function GrowthArrow({ pct }: { pct: number | null }) {
  if (pct === null) return null;
  const color = pct > 0 ? "text-green-600" : pct < 0 ? "text-red-600" : "text-muted-foreground";
  const Icon = pct > 0 ? TrendingUp : pct < 0 ? TrendingDown : Minus;
  return (
    <span className={`inline-flex items-center gap-0.5 text-[10px] font-medium ${color}`}>
      <Icon className="w-2.5 h-2.5" />
      {Math.abs(pct).toFixed(0)}%
    </span>
  );
}

export default function GmvOrganizacoes() {
  const { data, isLoading } = trpc.analytics.gmvOrganizacoesMensal.useQuery();
  const [viewMode, setViewMode] = useState<ViewMode>("gmv");
  const [sortField, setSortField] = useState<SortField>("total");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [nameFilter, setNameFilter] = useState("");
  const [filters, setFilters] = useState<ColumnFilter[]>([]);
  const [activeFilterCol, setActiveFilterCol] = useState<string | null>(null);
  const [filterMin, setFilterMin] = useState("");
  const [filterMax, setFilterMax] = useState("");
  const [growthFilter, setGrowthFilter] = useState<"all" | "positive" | "negative">("all");
  const [growthFilterCol, setGrowthFilterCol] = useState<string | null>(null);

  const meses = useMemo(() => data?.mesesDisponiveis || [], [data]);

  const processedData = useMemo(() => {
    if (!data) return [];

    let rows = data.organizacoes.map((org) => {
      const totalGmv = Object.values(org.meses).reduce((s, m) => s + m.gmv, 0);
      const totalPedidos = Object.values(org.meses).reduce((s, m) => s + m.pedidos, 0);
      return { ...org, totalGmv, totalPedidos };
    });

    // Filtro por nome
    if (nameFilter) {
      const lower = nameFilter.toLowerCase();
      rows = rows.filter((r) => r.nome.toLowerCase().includes(lower));
    }

    // Filtros por coluna (faixa de valor)
    for (const f of filters) {
      if (f.type === "range" && f.min !== undefined && f.max !== undefined) {
        rows = rows.filter((r) => {
          const mesData = r.meses[f.column];
          const val = viewMode === "gmv" ? (mesData?.gmv || 0) : (mesData?.pedidos || 0);
          return val >= (f.min || 0) && val <= (f.max || Infinity);
        });
      }
      if (f.type === "growth" && f.value !== "all") {
        rows = rows.filter((r) => {
          const mesIdx = meses.indexOf(f.column);
          if (mesIdx < 1) return true;
          const curr = viewMode === "gmv" ? (r.meses[f.column]?.gmv || 0) : (r.meses[f.column]?.pedidos || 0);
          const prev = viewMode === "gmv" ? (r.meses[meses[mesIdx - 1]]?.gmv || 0) : (r.meses[meses[mesIdx - 1]]?.pedidos || 0);
          const mom = calcMoM(curr, prev);
          if (f.value === "positive") return mom !== null && mom > 0;
          if (f.value === "negative") return mom !== null && mom < 0;
          return true;
        });
      }
    }

    // Ordenação
    rows.sort((a, b) => {
      let valA: number | string = 0;
      let valB: number | string = 0;

      if (sortField === "nome") {
        valA = a.nome.toLowerCase();
        valB = b.nome.toLowerCase();
        return sortDir === "asc" ? (valA < valB ? -1 : 1) : (valA > valB ? -1 : 1);
      } else if (sortField === "total") {
        valA = viewMode === "gmv" ? a.totalGmv : a.totalPedidos;
        valB = viewMode === "gmv" ? b.totalGmv : b.totalPedidos;
      } else {
        // Mês específico
        valA = viewMode === "gmv" ? (a.meses[sortField]?.gmv || 0) : (a.meses[sortField]?.pedidos || 0);
        valB = viewMode === "gmv" ? (b.meses[sortField]?.gmv || 0) : (b.meses[sortField]?.pedidos || 0);
      }

      return sortDir === "asc" ? (valA as number) - (valB as number) : (valB as number) - (valA as number);
    });

    return rows;
  }, [data, viewMode, sortField, sortDir, nameFilter, filters, meses]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir(sortDir === "asc" ? "desc" : "asc");
    } else {
      setSortField(field);
      setSortDir("desc");
    }
  };

  const addRangeFilter = (col: string) => {
    const min = filterMin ? parseFloat(filterMin) : 0;
    const max = filterMax ? parseFloat(filterMax) : Infinity;
    setFilters((prev) => [...prev.filter((f) => f.column !== col), { column: col, type: "range", value: `${min}-${max}`, min, max }]);
    setActiveFilterCol(null);
    setFilterMin("");
    setFilterMax("");
  };

  const addGrowthFilter = (col: string, value: "all" | "positive" | "negative") => {
    if (value === "all") {
      setFilters((prev) => prev.filter((f) => !(f.column === col && f.type === "growth")));
    } else {
      setFilters((prev) => [...prev.filter((f) => f.column !== col || f.type !== "growth"), { column: col, type: "growth", value }]);
    }
    setGrowthFilterCol(null);
    setGrowthFilter("all");
  };

  const removeFilter = (col: string) => {
    setFilters((prev) => prev.filter((f) => f.column !== col));
  };

  const copyToClipboard = () => {
    if (!processedData.length || !meses.length) return;
    const headers = ["Organização", "Total", ...meses.map(formatMesLabel)];
    const rows = processedData.map((org) => {
      const total = viewMode === "gmv" ? org.totalGmv.toFixed(2) : org.totalPedidos.toString();
      const mesCols = meses.map((m) => {
        const val = viewMode === "gmv" ? (org.meses[m]?.gmv || 0) : (org.meses[m]?.pedidos || 0);
        return viewMode === "gmv" ? val.toFixed(2) : val.toString();
      });
      return [org.nome, total, ...mesCols];
    });
    const tsv = [headers.join("\t"), ...rows.map((r) => r.join("\t"))].join("\n");
    navigator.clipboard.writeText(tsv).then(() => {
      toast.success("Dados copiados para a área de transferência");
    });
  };

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <Skeleton className="h-6 w-48" />
        </CardHeader>
        <CardContent>
          <Skeleton className="h-[500px] w-full" />
        </CardContent>
      </Card>
    );
  }

  if (!data || data.organizacoes.length === 0) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-muted-foreground">
          Nenhum dado disponível
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <CardTitle className="text-base">GMV por Organização</CardTitle>
            <p className="text-xs text-muted-foreground mt-1">
              {processedData.length} organizações | {meses.length} meses ({formatMesLabel(meses[0])} a {formatMesLabel(meses[meses.length - 1])})
            </p>
          </div>
          <div className="flex items-center gap-2">
            {/* Toggle GMV / Pedidos */}
            <div className="flex items-center gap-1 bg-muted rounded-lg p-0.5">
              <button
                onClick={() => setViewMode("gmv")}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-all ${viewMode === "gmv" ? "bg-background shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"}`}
              >
                GMV
              </button>
              <button
                onClick={() => setViewMode("pedidos")}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-all ${viewMode === "pedidos" ? "bg-background shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"}`}
              >
                Pedidos
              </button>
            </div>
            <Button variant="outline" size="sm" className="gap-1.5 text-xs" onClick={copyToClipboard}>
              <ClipboardCopy className="w-3.5 h-3.5" />
              Copiar
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {/* Filtros ativos */}
        <div className="flex items-center gap-2 mb-3 flex-wrap">
          <Input
            placeholder="Filtrar por nome..."
            value={nameFilter}
            onChange={(e) => setNameFilter(e.target.value)}
            className="w-64 h-8 text-xs"
          />
          {filters.map((f) => (
            <span
              key={`${f.column}-${f.type}`}
              className="inline-flex items-center gap-1 px-2 py-1 bg-primary/10 text-primary text-xs rounded-md"
            >
              {formatMesLabel(f.column)}: {f.type === "range" ? `${f.min?.toLocaleString()} - ${f.max === Infinity ? "∞" : f.max?.toLocaleString()}` : f.value === "positive" ? "↑ Cresceu" : "↓ Caiu"}
              <button onClick={() => removeFilter(f.column)} className="ml-1 hover:text-destructive">×</button>
            </span>
          ))}
        </div>

        {/* Tabela */}
        <div className="overflow-auto max-h-[70vh] border rounded-lg">
          <table className="w-full text-xs border-collapse">
            <thead className="sticky top-0 bg-background z-10 border-b">
              <tr>
                {/* Nome */}
                <th className="text-left py-2 px-3 font-medium min-w-[200px] sticky left-0 bg-background z-20 border-r">
                  <button onClick={() => handleSort("nome")} className="flex items-center gap-1 hover:text-primary">
                    Organização
                    {sortField === "nome" ? (sortDir === "asc" ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <ArrowUpDown className="w-3 h-3 opacity-40" />}
                  </button>
                </th>
                {/* Total */}
                <th className="text-right py-2 px-2 font-medium min-w-[90px] border-r">
                  <button onClick={() => handleSort("total")} className="flex items-center gap-1 justify-end hover:text-primary w-full">
                    Total
                    {sortField === "total" ? (sortDir === "asc" ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <ArrowUpDown className="w-3 h-3 opacity-40" />}
                  </button>
                </th>
                {/* Meses */}
                {meses.map((mes, idx) => (
                  <th key={mes} className="text-right py-2 px-2 font-medium min-w-[100px] relative group">
                    <div className="flex flex-col items-end">
                      <button onClick={() => handleSort(mes)} className="flex items-center gap-1 justify-end hover:text-primary">
                        {formatMesLabel(mes)}
                        {sortField === mes ? (sortDir === "asc" ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <ArrowUpDown className="w-3 h-3 opacity-40" />}
                      </button>
                      {/* Filter dropdown trigger */}
                      <div className="flex gap-0.5 mt-0.5">
                        <button
                          onClick={() => setActiveFilterCol(activeFilterCol === mes ? null : mes)}
                          className="text-[9px] text-muted-foreground hover:text-primary px-1 rounded hover:bg-muted"
                          title="Filtrar por faixa"
                        >
                          ⊞
                        </button>
                        {idx > 0 && (
                          <button
                            onClick={() => setGrowthFilterCol(growthFilterCol === mes ? null : mes)}
                            className="text-[9px] text-muted-foreground hover:text-primary px-1 rounded hover:bg-muted"
                            title="Filtrar por crescimento"
                          >
                            ↕
                          </button>
                        )}
                      </div>
                    </div>
                    {/* Range filter popup */}
                    {activeFilterCol === mes && (
                      <div className="absolute top-full right-0 mt-1 bg-background border rounded-lg shadow-lg p-3 z-30 w-48">
                        <p className="text-[10px] font-medium mb-2">Filtrar por faixa de valor</p>
                        <div className="flex gap-1 mb-2">
                          <Input placeholder="Min" value={filterMin} onChange={(e) => setFilterMin(e.target.value)} className="h-6 text-[10px]" />
                          <Input placeholder="Max" value={filterMax} onChange={(e) => setFilterMax(e.target.value)} className="h-6 text-[10px]" />
                        </div>
                        <div className="flex gap-1">
                          <Button size="sm" className="h-6 text-[10px] flex-1" onClick={() => addRangeFilter(mes)}>Aplicar</Button>
                          <Button size="sm" variant="ghost" className="h-6 text-[10px]" onClick={() => setActiveFilterCol(null)}>×</Button>
                        </div>
                      </div>
                    )}
                    {/* Growth filter popup */}
                    {growthFilterCol === mes && (
                      <div className="absolute top-full right-0 mt-1 bg-background border rounded-lg shadow-lg p-3 z-30 w-40">
                        <p className="text-[10px] font-medium mb-2">Filtrar por MoM</p>
                        <Select value={growthFilter} onValueChange={(v) => { addGrowthFilter(mes, v as any); }}>
                          <SelectTrigger className="h-6 text-[10px]">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">Todos</SelectItem>
                            <SelectItem value="positive">Cresceu ↑</SelectItem>
                            <SelectItem value="negative">Caiu ↓</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {processedData.map((org) => (
                <tr key={org.organizacaoId} className="border-b border-border/30 hover:bg-accent/20 transition-colors">
                  {/* Nome */}
                  <td className="py-1.5 px-3 font-medium sticky left-0 bg-background z-10 border-r truncate max-w-[250px]" title={org.nome}>
                    {org.nome}
                  </td>
                  {/* Total */}
                  <td className="text-right py-1.5 px-2 font-mono font-semibold border-r">
                    {viewMode === "gmv" ? formatCurrency(org.totalGmv) : formatNumber(org.totalPedidos)}
                  </td>
                  {/* Meses */}
                  {meses.map((mes, idx) => {
                    const val = viewMode === "gmv" ? (org.meses[mes]?.gmv || 0) : (org.meses[mes]?.pedidos || 0);
                    const prevMes = idx > 0 ? meses[idx - 1] : null;
                    const prevVal = prevMes ? (viewMode === "gmv" ? (org.meses[prevMes]?.gmv || 0) : (org.meses[prevMes]?.pedidos || 0)) : 0;
                    const mom = idx > 0 ? calcMoM(val, prevVal) : null;

                    // YoY: buscar mês de 12 meses atrás
                    const [ano, m] = mes.split("-");
                    const yoyMes = `${parseInt(ano) - 1}-${m}`;
                    const yoyVal = org.meses[yoyMes] ? (viewMode === "gmv" ? org.meses[yoyMes].gmv : org.meses[yoyMes].pedidos) : null;
                    const yoy = yoyVal !== null ? calcYoY(val, yoyVal) : null;

                    return (
                      <td key={mes} className="text-right py-1.5 px-2 font-mono">
                        {val > 0 ? (
                          <div className="flex flex-col items-end gap-0">
                            <span className="text-xs">{viewMode === "gmv" ? formatCurrency(val) : formatNumber(val)}</span>
                            <div className="flex items-center gap-1">
                              {mom !== null && <GrowthArrow pct={mom} />}
                              {yoy !== null && (
                                <span className={`text-[9px] ${yoy > 0 ? "text-blue-600" : yoy < 0 ? "text-orange-600" : "text-muted-foreground"}`}>
                                  YoY {yoy > 0 ? "+" : ""}{yoy.toFixed(0)}%
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className="text-muted-foreground/40">-</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
