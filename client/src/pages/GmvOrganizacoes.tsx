import { useState, useMemo } from "react";
import { trpc } from "@/lib/trpc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ArrowUpDown, ArrowUp, ArrowDown, ClipboardCopy, Filter } from "lucide-react";
import { toast } from "sonner";

type ViewMode = "gmv" | "pedidos";
type SortDir = "asc" | "desc";
type SortMode = "valor" | "mom" | "yoy";

interface ColumnSort {
  column: string;
  mode: SortMode;
  dir: SortDir;
}

interface ColumnFilter {
  column: string;
  type: "range" | "mom" | "yoy";
  min?: number;
  max?: number;
  growth?: "positive" | "negative";
}

function formatCurrency(val: number): string {
  if (val >= 1_000_000_000) return `R$ ${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `R$ ${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `R$ ${(val / 1_000).toFixed(1)}k`;
  if (val > 0) return `R$ ${val.toFixed(0)}`;
  return "-";
}

function formatNumber(val: number): string {
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(1)}k`;
  return val.toLocaleString("pt-BR");
}

function formatMesLabel(mes: string): string {
  const [ano, m] = mes.split("-");
  const meses = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  return `${meses[parseInt(m) - 1]}/${ano.slice(2)}`;
}

function calcGrowth(current: number, previous: number): number | null {
  if (previous === 0 && current === 0) return null;
  if (previous === 0) return 100;
  return ((current - previous) / previous) * 100;
}

function getVal(org: any, mes: string, viewMode: ViewMode): number {
  return viewMode === "gmv" ? (org.meses[mes]?.gmv || 0) : (org.meses[mes]?.pedidos || 0);
}

function getMoM(org: any, mes: string, meses: string[], viewMode: ViewMode): number | null {
  const idx = meses.indexOf(mes);
  if (idx < 1) return null;
  const curr = getVal(org, mes, viewMode);
  const prev = getVal(org, meses[idx - 1], viewMode);
  if (curr === 0 && prev === 0) return null;
  return calcGrowth(curr, prev);
}

function getYoY(org: any, mes: string, meses: string[], viewMode: ViewMode): number | null {
  const [ano, m] = mes.split("-");
  const yoyMes = `${parseInt(ano) - 1}-${m}`;
  if (!meses.includes(yoyMes)) return null;
  const curr = getVal(org, mes, viewMode);
  const prev = viewMode === "gmv" ? (org.meses[yoyMes]?.gmv || 0) : (org.meses[yoyMes]?.pedidos || 0);
  if (!org.meses[yoyMes]) return null;
  return calcGrowth(curr, prev);
}

export default function GmvOrganizacoes() {
  const { data, isLoading } = trpc.analytics.gmvOrganizacoesMensal.useQuery();
  const [viewMode, setViewMode] = useState<ViewMode>("gmv");
  const [sort, setSort] = useState<ColumnSort>({ column: "2026-05", mode: "valor", dir: "desc" });
  const [nameFilter, setNameFilter] = useState("");
  const [filters, setFilters] = useState<ColumnFilter[]>([]);

  const meses = useMemo(() => data?.mesesDisponiveis || [], [data]);

  // Set initial sort to last month when data loads
  useMemo(() => {
    if (meses.length > 0 && sort.column === "2026-05" && !meses.includes("2026-05")) {
      setSort({ column: meses[meses.length - 1], mode: "valor", dir: "desc" });
    }
  }, [meses]);

  const processedData = useMemo(() => {
    if (!data) return [];

    let rows = [...data.organizacoes];

    // Filtro por nome
    if (nameFilter) {
      const lower = nameFilter.toLowerCase();
      rows = rows.filter((r) => r.nome.toLowerCase().includes(lower));
    }

    // Aplicar filtros de coluna
    for (const f of filters) {
      if (f.type === "range") {
        rows = rows.filter((r) => {
          const val = getVal(r, f.column, viewMode);
          if (f.min !== undefined && val < f.min) return false;
          if (f.max !== undefined && val > f.max) return false;
          return true;
        });
      }
      if (f.type === "mom" && f.growth) {
        rows = rows.filter((r) => {
          const mom = getMoM(r, f.column, meses, viewMode);
          if (mom === null) return false;
          return f.growth === "positive" ? mom > 0 : mom < 0;
        });
      }
      if (f.type === "yoy" && f.growth) {
        rows = rows.filter((r) => {
          const yoy = getYoY(r, f.column, meses, viewMode);
          if (yoy === null) return false;
          return f.growth === "positive" ? yoy > 0 : yoy < 0;
        });
      }
    }

    // Ordenação
    rows.sort((a, b) => {
      const { column, mode, dir } = sort;

      if (column === "nome") {
        const cmp = a.nome.toLowerCase().localeCompare(b.nome.toLowerCase());
        return dir === "asc" ? cmp : -cmp;
      }

      let valA = 0, valB = 0;
      if (mode === "valor") {
        valA = getVal(a, column, viewMode);
        valB = getVal(b, column, viewMode);
      } else if (mode === "mom") {
        valA = getMoM(a, column, meses, viewMode) ?? -9999;
        valB = getMoM(b, column, meses, viewMode) ?? -9999;
      } else if (mode === "yoy") {
        valA = getYoY(a, column, meses, viewMode) ?? -9999;
        valB = getYoY(b, column, meses, viewMode) ?? -9999;
      }

      return dir === "asc" ? valA - valB : valB - valA;
    });

    return rows;
  }, [data, viewMode, sort, nameFilter, filters, meses]);

  const handleSort = (column: string, mode: SortMode) => {
    if (sort.column === column && sort.mode === mode) {
      setSort({ ...sort, dir: sort.dir === "asc" ? "desc" : "asc" });
    } else {
      setSort({ column, mode, dir: "desc" });
    }
  };

  const addFilter = (f: ColumnFilter) => {
    setFilters((prev) => [...prev.filter((x) => !(x.column === f.column && x.type === f.type)), f]);
  };

  const removeFilter = (column: string, type: string) => {
    setFilters((prev) => prev.filter((x) => !(x.column === column && x.type === type)));
  };

  const copyToClipboard = () => {
    if (!processedData.length || !meses.length) return;
    const headers = ["Organização", ...meses.map(formatMesLabel)];
    const rows = processedData.map((org) => {
      const mesCols = meses.map((m) => {
        const val = getVal(org, m, viewMode);
        return viewMode === "gmv" ? val.toFixed(2) : val.toString();
      });
      return [org.nome, ...mesCols];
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
              {processedData.length} organizações | {formatMesLabel(meses[0])} a {formatMesLabel(meses[meses.length - 1])}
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
              {formatMesLabel(f.column)}{" "}
              {f.type === "range"
                ? `${f.min !== undefined ? (viewMode === "gmv" ? formatCurrency(f.min) : f.min) : "0"} – ${f.max !== undefined ? (viewMode === "gmv" ? formatCurrency(f.max) : f.max) : "∞"}`
                : f.type === "mom"
                ? `MoM ${f.growth === "positive" ? "↑" : "↓"}`
                : `YoY ${f.growth === "positive" ? "↑" : "↓"}`}
              <button onClick={() => removeFilter(f.column, f.type)} className="ml-1 hover:text-destructive font-bold">×</button>
            </span>
          ))}
          {filters.length > 0 && (
            <button onClick={() => setFilters([])} className="text-xs text-muted-foreground hover:text-destructive underline">
              Limpar filtros
            </button>
          )}
        </div>

        {/* Tabela */}
        <div className="overflow-auto max-h-[70vh] border rounded-lg">
          <table className="w-full text-xs border-collapse">
            <thead className="sticky top-0 bg-background z-10 border-b">
              <tr>
                {/* Nome */}
                <th className="text-left py-2 px-3 font-medium min-w-[200px] sticky left-0 bg-background z-20 border-r">
                  <button onClick={() => handleSort("nome", "valor")} className="flex items-center gap-1 hover:text-primary">
                    Organização
                    {sort.column === "nome" ? (sort.dir === "asc" ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <ArrowUpDown className="w-3 h-3 opacity-40" />}
                  </button>
                </th>
                {/* Meses */}
                {meses.map((mes, idx) => (
                  <th key={mes} className="text-right py-2 px-2 font-medium min-w-[110px]">
                    <ColumnHeader
                      mes={mes}
                      mesIdx={idx}
                      meses={meses}
                      sort={sort}
                      onSort={handleSort}
                      onFilter={addFilter}
                      viewMode={viewMode}
                    />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {processedData.map((org) => (
                <tr key={org.organizacaoId} className="border-b border-border/30 hover:bg-accent/20 transition-colors">
                  {/* Nome */}
                  <td className="py-2 px-3 font-medium sticky left-0 bg-background z-10 border-r truncate max-w-[250px]" title={org.nome}>
                    {org.nome}
                  </td>
                  {/* Meses */}
                  {meses.map((mes) => {
                    const val = getVal(org, mes, viewMode);
                    const mom = getMoM(org, mes, meses, viewMode);
                    const yoy = getYoY(org, mes, meses, viewMode);

                    return (
                      <td key={mes} className="text-right py-2 px-2 font-mono">
                        {val > 0 ? (
                          <div className="flex flex-col items-end gap-0">
                            <span className="text-xs font-semibold">
                              {viewMode === "gmv" ? formatCurrency(val) : formatNumber(val)}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {mom !== null && (
                                <span className={`text-[10px] font-medium ${mom > 0 ? "text-green-600" : mom < 0 ? "text-red-600" : "text-muted-foreground"}`}>
                                  {mom > 0 ? "↑" : mom < 0 ? "↓" : ""}{Math.abs(mom).toFixed(0)}%
                                </span>
                              )}
                              {yoy !== null && (
                                <span className={`text-[9px] ${yoy > 0 ? "text-blue-600" : yoy < 0 ? "text-orange-600" : "text-muted-foreground"}`}>
                                  YoY {yoy > 0 ? "+" : ""}{yoy.toFixed(0)}%
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className="text-muted-foreground/40">—</span>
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

// ===== Column Header Component =====
function ColumnHeader({
  mes,
  mesIdx,
  meses,
  sort,
  onSort,
  onFilter,
  viewMode,
}: {
  mes: string;
  mesIdx: number;
  meses: string[];
  sort: ColumnSort;
  onSort: (col: string, mode: SortMode) => void;
  onFilter: (f: ColumnFilter) => void;
  viewMode: ViewMode;
}) {
  const [filterMin, setFilterMin] = useState("");
  const [filterMax, setFilterMax] = useState("");
  const isActive = sort.column === mes;
  const hasMoM = mesIdx > 0;
  const [ano, m] = mes.split("-");
  const hasYoY = meses.includes(`${parseInt(ano) - 1}-${m}`);

  return (
    <div className="flex flex-col items-end gap-0.5">
      {/* Nome do mês + sort por valor */}
      <button
        onClick={() => onSort(mes, "valor")}
        className="flex items-center gap-1 hover:text-primary"
      >
        {formatMesLabel(mes)}
        {isActive && sort.mode === "valor" ? (
          sort.dir === "asc" ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />
        ) : (
          <ArrowUpDown className="w-3 h-3 opacity-30" />
        )}
      </button>
      {/* Botões de sort MoM/YoY e filtro */}
      <div className="flex items-center gap-0.5">
        {hasMoM && (
          <button
            onClick={() => onSort(mes, "mom")}
            className={`text-[9px] px-1 rounded hover:bg-muted ${isActive && sort.mode === "mom" ? "bg-primary/10 text-primary font-bold" : "text-muted-foreground"}`}
            title="Ordenar por MoM"
          >
            MoM{isActive && sort.mode === "mom" ? (sort.dir === "asc" ? "↑" : "↓") : ""}
          </button>
        )}
        {hasYoY && (
          <button
            onClick={() => onSort(mes, "yoy")}
            className={`text-[9px] px-1 rounded hover:bg-muted ${isActive && sort.mode === "yoy" ? "bg-primary/10 text-primary font-bold" : "text-muted-foreground"}`}
            title="Ordenar por YoY"
          >
            YoY{isActive && sort.mode === "yoy" ? (sort.dir === "asc" ? "↑" : "↓") : ""}
          </button>
        )}
        {/* Filter popover */}
        <Popover>
          <PopoverTrigger asChild>
            <button className="text-[9px] text-muted-foreground hover:text-primary px-0.5 rounded hover:bg-muted" title="Filtros">
              <Filter className="w-2.5 h-2.5" />
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-52 p-3" align="end">
            <div className="space-y-3">
              <p className="text-[11px] font-semibold">{formatMesLabel(mes)} — Filtros</p>

              {/* Faixa de valor */}
              <div>
                <p className="text-[10px] text-muted-foreground mb-1">Faixa de valor</p>
                <div className="flex gap-1 mb-1">
                  <Input placeholder="Min" value={filterMin} onChange={(e) => setFilterMin(e.target.value)} className="h-6 text-[10px]" />
                  <Input placeholder="Max" value={filterMax} onChange={(e) => setFilterMax(e.target.value)} className="h-6 text-[10px]" />
                </div>
                <Button
                  size="sm"
                  className="h-6 text-[10px] w-full"
                  onClick={() => {
                    const min = filterMin ? parseFloat(filterMin) : undefined;
                    const max = filterMax ? parseFloat(filterMax) : undefined;
                    if (min !== undefined || max !== undefined) {
                      onFilter({ column: mes, type: "range", min, max });
                    }
                    setFilterMin("");
                    setFilterMax("");
                  }}
                >
                  Aplicar faixa
                </Button>
              </div>

              {/* Filtro MoM */}
              {hasMoM && (
                <div>
                  <p className="text-[10px] text-muted-foreground mb-1">Crescimento MoM</p>
                  <div className="flex gap-1">
                    <Button size="sm" variant="outline" className="h-6 text-[10px] flex-1 text-green-600" onClick={() => onFilter({ column: mes, type: "mom", growth: "positive" })}>
                      ↑ Cresceu
                    </Button>
                    <Button size="sm" variant="outline" className="h-6 text-[10px] flex-1 text-red-600" onClick={() => onFilter({ column: mes, type: "mom", growth: "negative" })}>
                      ↓ Caiu
                    </Button>
                  </div>
                </div>
              )}

              {/* Filtro YoY */}
              {hasYoY && (
                <div>
                  <p className="text-[10px] text-muted-foreground mb-1">Crescimento YoY</p>
                  <div className="flex gap-1">
                    <Button size="sm" variant="outline" className="h-6 text-[10px] flex-1 text-blue-600" onClick={() => onFilter({ column: mes, type: "yoy", growth: "positive" })}>
                      ↑ Cresceu
                    </Button>
                    <Button size="sm" variant="outline" className="h-6 text-[10px] flex-1 text-orange-600" onClick={() => onFilter({ column: mes, type: "yoy", growth: "negative" })}>
                      ↓ Caiu
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
}
