import { useState, useMemo } from "react";
import { trpc } from "@/lib/trpc";
import { useCanExport } from "@/hooks/useCanExport";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableFooter } from "@/components/ui/table";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Search, Receipt, Copy, X, PlusCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";

export default function ReceitaContabil() {
  const canExport = useCanExport();
  const [filter, setFilter] = useState("");
  const [debouncedFilter, setDebouncedFilter] = useState("");
  const [mesComparacao, setMesComparacao] = useState<string | undefined>(undefined);
  const [inconsistencia, setInconsistencia] = useState<'receitaSemFaturamento' | 'divergencia' | undefined>(undefined);
  const [registeringClients, setRegisteringClients] = useState<Set<string>>(new Set());

  // Debounce the filter
  const debounceRef = useMemo(() => ({ timer: null as any }), []);
  const handleFilterChange = (value: string) => {
    setFilter(value);
    if (debounceRef.timer) clearTimeout(debounceRef.timer);
    debounceRef.timer = setTimeout(() => {
      setDebouncedFilter(value);
    }, 400);
  };

  const utils = trpc.useUtils();
  const { data, isLoading } = trpc.receitaContabil.useQuery(
    { filter: debouncedFilter || undefined, mesComparacao, inconsistencia: mesComparacao ? inconsistencia : undefined },
    { placeholderData: (prev) => prev }
  );

  const registerMut = trpc.registerFatFromReceita.useMutation({
    onSuccess: (result, variables) => {
      toast.success(result.message);
      setRegisteringClients(prev => {
        const next = new Set(prev);
        next.delete(variables.codigoT);
        return next;
      });
      utils.receitaContabil.invalidate();
    },
    onError: (error, variables) => {
      toast.error(error.message);
      setRegisteringClients(prev => {
        const next = new Set(prev);
        next.delete(variables.codigoT);
        return next;
      });
    },
  });

  const handleRegisterFaturamento = (codigoT: string) => {
    if (!mesComparacao) return;
    setRegisteringClients(prev => new Set(prev).add(codigoT));
    registerMut.mutate({ codigoT, mesComparacao });
  };

  const formatCurrency = (value: number | null | undefined) => {
    if (value === null || value === undefined) return "—";
    return value.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  };

  // Totals for comparison mode
  const totals = useMemo(() => {
    if (!data || !mesComparacao) return { receita: 0, faturamento: 0 };
    const mesKey = mesComparacao;
    let receita = 0;
    let faturamento = 0;
    for (const c of data.clientes) {
      const val = c.valores[mesKey];
      if (val) receita += val;
      if (c.faturamento) faturamento += c.faturamento;
    }
    return { receita, faturamento };
  }, [data, mesComparacao]);

  // Totals for normal mode (per month)
  const totalsPorMes = useMemo(() => {
    if (!data || mesComparacao) return {};
    const totals: Record<string, number> = {};
    for (const m of data.meses) {
      const mesKey = `${m.mes}/${m.ano}`;
      let sum = 0;
      for (const c of data.clientes) {
        const val = c.valores[mesKey];
        if (val) sum += val;
      }
      totals[mesKey] = sum;
    }
    return totals;
  }, [data, mesComparacao]);

  const handleExport = async () => {
    if (!data) return;
    try {
      let lines: string[] = [];
      if (mesComparacao) {
        // Comparison mode export
        const headers = ['Organização', 'Código', 'Cliente', 'Receita Contábil', 'Faturamento Líquido'];
        lines.push(headers.join('\t'));
        for (const c of data.clientes) {
          const mesKey = mesComparacao;
          const receita = c.valores[mesKey];
          const fat = c.faturamento;
          lines.push([
            c.organizacao || '',
            c.codigoT,
            c.nome || '',
            receita ? String(receita).replace('.', ',') : '',
            fat ? String(fat).replace('.', ',') : '',
          ].join('\t'));
        }
        // Add totals row
        lines.push([
          '', '', 'TOTAL',
          String(totals.receita.toFixed(2)).replace('.', ','),
          String(totals.faturamento.toFixed(2)).replace('.', ','),
        ].join('\t'));
      } else {
        // Normal mode export
        const headers = ['Organização', 'Código', 'Cliente', ...data.meses.map(m => m.label)];
        lines.push(headers.join('\t'));
        for (const c of data.clientes) {
          const cells = [
            c.organizacao || '',
            c.codigoT,
            c.nome || '',
            ...data.meses.map(m => {
              const val = c.valores[`${m.mes}/${m.ano}`];
              return val ? String(val).replace('.', ',') : '';
            }),
          ];
          lines.push(cells.join('\t'));
        }
      }
      await navigator.clipboard.writeText(lines.join('\n'));
      toast.success(`${data.clientes.length} registros copiados para a área de transferência`);
    } catch {
      toast.error("Erro ao copiar dados");
    }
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
            {!mesComparacao && (
              <Badge variant="secondary" className="text-xs">
                {data.meses.length} meses
              </Badge>
            )}
            {mesComparacao && (
              <>
                <Badge variant="outline" className="text-xs">
                  Receita: {formatCurrency(totals.receita)}
                </Badge>
                <Badge variant="outline" className="text-xs">
                  Faturamento: {formatCurrency(totals.faturamento)}
                </Badge>
              </>
            )}
          </div>
        )}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-4 flex-wrap">
            <div className="relative flex-1 min-w-[180px] max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Filtrar por nome, código ou organização..."
                value={filter}
                onChange={(e) => handleFilterChange(e.target.value)}
                className="pl-9 h-9"
              />
            </div>

            {/* Month comparison selector */}
            <div className="flex items-center gap-2">
              <Select
                value={mesComparacao || "__none__"}
                onValueChange={(val) => setMesComparacao(val === "__none__" ? undefined : val)}
              >
                <SelectTrigger size="sm" className="w-[180px]">
                  <SelectValue placeholder="Comparar mês..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Visualização padrão</SelectItem>
                  {data?.meses.map((m) => (
                    <SelectItem key={`${m.mes}/${m.ano}`} value={`${m.mes}/${m.ano}`}>
                      Comparar {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {mesComparacao && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  onClick={() => { setMesComparacao(undefined); setInconsistencia(undefined); }}
                  title="Voltar à visualização padrão"
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>

            {/* Inconsistency filter (only in comparison mode) */}
            {mesComparacao && (
              <Select
                value={inconsistencia || "__none__"}
                onValueChange={(val) => setInconsistencia(val === "__none__" ? undefined : val as any)}
              >
                <SelectTrigger size="sm" className="w-[220px]">
                  <SelectValue placeholder="Filtrar inconsistências..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Todas</SelectItem>
                  <SelectItem value="receitaSemFaturamento">Receita sem Faturamento</SelectItem>
                  <SelectItem value="divergencia">Divergência Receita x Fat.</SelectItem>
                </SelectContent>
              </Select>
            )}

            {/* Export button */}
{canExport && (
            <Button
              variant="outline"
              size="sm"
              className="h-9 gap-1.5"
              onClick={handleExport}
              disabled={!data || data.clientes.length === 0}
            >
              <Copy className="h-3.5 w-3.5" />
              Exportar
            </Button>
            )}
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
          ) : mesComparacao ? (
            /* Comparison mode */
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="text-xs font-semibold min-w-[150px]">
                      Organização
                    </TableHead>
                    <TableHead className="text-xs font-semibold min-w-[80px]">
                      Código
                    </TableHead>
                    <TableHead className="text-xs font-semibold min-w-[200px]">
                      Cliente
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-right min-w-[120px]">
                      Receita Contábil
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-right min-w-[120px]">
                      Faturamento Líquido
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-center min-w-[140px]">
                      Ações
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.clientes.map((cliente) => {
                    const receita = cliente.valores[mesComparacao];
                    const fat = cliente.faturamento;
                    const isRegistering = registeringClients.has(cliente.codigoT);
                    const canRegister = receita && receita > 0 && (!fat || fat === 0);
                    return (
                      <TableRow key={cliente.codigoT} className="hover:bg-muted/50">
                        <TableCell className="text-xs truncate max-w-[200px]" title={cliente.organizacao || ""}>
                          {cliente.organizacao || <span className="text-muted-foreground italic">—</span>}
                        </TableCell>
                        <TableCell className="text-xs font-mono">
                          {cliente.codigoT}
                        </TableCell>
                        <TableCell className="text-xs">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate max-w-[200px]" title={cliente.nome || ""}>
                              {cliente.nome || "—"}
                            </span>
                            {cliente.semAcessoFaturamento && (
                              <Badge variant="outline" className="text-[9px] px-1 py-0 border-orange-400 text-orange-600 bg-orange-50 whitespace-nowrap shrink-0">
                                Sem acesso ao faturamento
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className={`text-xs text-right tabular-nums ${receita ? 'text-foreground' : 'text-muted-foreground'}`}>
                          {formatCurrency(receita)}
                        </TableCell>
                        <TableCell className={`text-xs text-right tabular-nums ${fat ? 'text-foreground' : 'text-muted-foreground'}`}>
                          {formatCurrency(fat)}
                        </TableCell>
                        <TableCell className="text-center">
                          {canRegister && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-6 text-[10px] px-2 gap-1"
                              onClick={() => handleRegisterFaturamento(cliente.codigoT)}
                              disabled={isRegistering}
                              title="Registrar faturamento usando valor da receita contábil"
                            >
                              {isRegistering ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <PlusCircle className="h-3 w-3" />
                              )}
                              Registrar Fat.
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
                <TableFooter>
                  <TableRow className="bg-muted/50 font-semibold">
                    <TableCell colSpan={3} className="text-xs">
                      TOTAL
                    </TableCell>
                    <TableCell className="text-xs text-right tabular-nums">
                      {formatCurrency(totals.receita)}
                    </TableCell>
                    <TableCell className="text-xs text-right tabular-nums">
                      {formatCurrency(totals.faturamento)}
                    </TableCell>
                    <TableCell />
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          ) : (
            /* Normal mode */
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="text-xs font-semibold sticky left-0 bg-background z-10 min-w-[150px]">
                      Organização
                    </TableHead>
                    <TableHead className="text-xs font-semibold sticky left-[150px] bg-background z-10 min-w-[80px]">
                      Código
                    </TableHead>
                    <TableHead className="text-xs font-semibold sticky left-[230px] bg-background z-10 min-w-[200px]">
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
                      <TableCell className="text-xs sticky left-0 bg-background z-10 truncate max-w-[200px]" title={cliente.organizacao || ""}>
                        {cliente.organizacao || <span className="text-muted-foreground italic">—</span>}
                      </TableCell>
                      <TableCell className="text-xs font-mono sticky left-[150px] bg-background z-10">
                        {cliente.codigoT}
                      </TableCell>
                      <TableCell className="text-xs sticky left-[230px] bg-background z-10">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate max-w-[200px]" title={cliente.nome || ""}>
                            {cliente.nome || "—"}
                          </span>
                          {cliente.semAcessoFaturamento && (
                            <Badge variant="outline" className="text-[9px] px-1 py-0 border-orange-400 text-orange-600 bg-orange-50 whitespace-nowrap shrink-0">
                              Sem acesso
                            </Badge>
                          )}
                        </div>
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
                <TableFooter>
                  <TableRow className="bg-muted/50 font-semibold">
                    <TableCell colSpan={3} className="text-xs sticky left-0 bg-muted/50 z-10">
                      TOTAL
                    </TableCell>
                    {data.meses.map((m) => {
                      const mesKey = `${m.mes}/${m.ano}`;
                      return (
                        <TableCell key={mesKey} className="text-xs text-right tabular-nums">
                          {formatCurrency(totalsPorMes[mesKey] || 0)}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
