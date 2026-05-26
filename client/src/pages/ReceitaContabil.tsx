import { useState, useMemo } from "react";
import { trpc } from "@/lib/trpc";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Search, Receipt } from "lucide-react";

export default function ReceitaContabil() {
  const [filter, setFilter] = useState("");
  const [debouncedFilter, setDebouncedFilter] = useState("");

  // Debounce the filter
  const debounceRef = useMemo(() => ({ timer: null as any }), []);
  const handleFilterChange = (value: string) => {
    setFilter(value);
    if (debounceRef.timer) clearTimeout(debounceRef.timer);
    debounceRef.timer = setTimeout(() => {
      setDebouncedFilter(value);
    }, 400);
  };

  const { data, isLoading } = trpc.receitaContabil.useQuery(
    { filter: debouncedFilter || undefined },
    { placeholderData: (prev) => prev }
  );

  const formatCurrency = (value: number | null | undefined) => {
    if (value === null || value === undefined) return "—";
    return value.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Receipt className="h-6 w-6 text-primary" />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Receita Contábil</h1>
            <p className="text-sm text-muted-foreground">
              Visualização da receita contábil por cliente e mês
            </p>
          </div>
        </div>
        {data && (
          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="text-xs">
              {data.clientes.length} clientes
            </Badge>
            <Badge variant="secondary" className="text-xs">
              {data.meses.length} meses
            </Badge>
          </div>
        )}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-4">
            <div className="relative flex-1 max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Filtrar por nome ou código..."
                value={filter}
                onChange={(e) => handleFilterChange(e.target.value)}
                className="pl-9 h-9"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-6 space-y-3">
              {Array.from({ length: 10 }).map((_, i) => (
                <Skeleton key={i} className="h-8 w-full" />
              ))}
            </div>
          ) : !data || data.clientes.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
              <Receipt className="h-10 w-10 mb-3 opacity-30" />
              <p className="text-sm">
                {debouncedFilter
                  ? "Nenhum cliente encontrado com esse filtro"
                  : "Nenhuma receita contábil importada"}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="text-xs font-semibold sticky left-0 bg-background z-10 min-w-[80px]">
                      Código
                    </TableHead>
                    <TableHead className="text-xs font-semibold sticky left-[80px] bg-background z-10 min-w-[200px]">
                      Cliente
                    </TableHead>
                    {data.meses.map((m) => (
                      <TableHead
                        key={`${m.mes}/${m.ano}`}
                        className="text-xs font-semibold text-right min-w-[90px]"
                      >
                        {m.label}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.clientes.map((cliente) => (
                    <TableRow key={cliente.codigoT} className="hover:bg-muted/50">
                      <TableCell className="text-xs font-mono sticky left-0 bg-background z-10">
                        {cliente.codigoT}
                      </TableCell>
                      <TableCell className="text-xs sticky left-[80px] bg-background z-10 truncate max-w-[250px]" title={cliente.nome || ""}>
                        {cliente.nome || "—"}
                      </TableCell>
                      {data.meses.map((m) => {
                        const mesKey = `${m.mes}/${m.ano}`;
                        const valor = cliente.valores[mesKey];
                        return (
                          <TableCell
                            key={mesKey}
                            className={`text-xs text-right tabular-nums ${
                              valor === null || valor === undefined
                                ? "text-muted-foreground"
                                : "text-foreground"
                            }`}
                          >
                            {formatCurrency(valor)}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
