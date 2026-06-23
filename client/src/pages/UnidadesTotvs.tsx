import { useState, useMemo } from "react";
import { trpc } from "@/lib/trpc";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ChevronDown, ChevronRight, Search, Building2, Users, DollarSign, TrendingUp } from "lucide-react";

function formatCurrency(value: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
}

function UnidadeExpandedContent({ unidadeCode }: { unidadeCode: string }) {
  const { data: clientesAtivos, isLoading: loadingClientes } = trpc.unidadesVenda.clientesAtivosPorMes.useQuery({ unidadeCode });
  const { data: contatos, isLoading: loadingContatos } = trpc.unidadesVenda.contatosComClientes.useQuery({ unidadeCode });

  return (
    <div className="space-y-6 pt-4 border-t">
      {/* Clientes ativos ao longo do tempo */}
      <div>
        <h4 className="text-sm font-medium text-muted-foreground mb-3 flex items-center gap-2">
          <TrendingUp className="h-4 w-4" />
          Clientes Ativos por Mês
        </h4>
        {loadingClientes ? (
          <div className="flex gap-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-16 w-16" />
            ))}
          </div>
        ) : clientesAtivos && clientesAtivos.length > 0 ? (
          <div className="overflow-x-auto">
            <div className="flex gap-1 min-w-max">
              {clientesAtivos.map((item: any, idx: number) => (
                <div key={idx} className="flex flex-col items-center px-2 py-1 rounded bg-muted/50 min-w-[60px]">
                  <span className="text-xs text-muted-foreground">{item.mes}/{String(item.ano).slice(2)}</span>
                  <span className="text-sm font-semibold">{item.numClientes}</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhum dado de clientes ativos encontrado.</p>
        )}
      </div>

      {/* Contatos internos */}
      <div>
        <h4 className="text-sm font-medium text-muted-foreground mb-3 flex items-center gap-2">
          <Users className="h-4 w-4" />
          Contatos Internos ({contatos?.length || 0})
        </h4>
        {loadingContatos ? (
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : contatos && contatos.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th className="pb-2 font-medium text-muted-foreground">Nome</th>
                  <th className="pb-2 font-medium text-muted-foreground">E-mail</th>
                  <th className="pb-2 font-medium text-muted-foreground">Tipo</th>
                  <th className="pb-2 font-medium text-muted-foreground">Cargo</th>
                  <th className="pb-2 font-medium text-muted-foreground text-right">Clientes</th>
                </tr>
              </thead>
              <tbody>
                {contatos.map((c: any) => (
                  <tr key={c.id} className="border-b last:border-0 hover:bg-muted/30 transition-colors">
                    <td className="py-2 pr-3 font-medium">{c.nome || "—"}</td>
                    <td className="py-2 pr-3 text-muted-foreground">{c.email}</td>
                    <td className="py-2 pr-3">
                      {c.tipo && <Badge variant="outline" className="text-xs">{c.tipo}</Badge>}
                    </td>
                    <td className="py-2 pr-3 text-muted-foreground">{c.cargo || "—"}</td>
                    <td className="py-2 text-right font-semibold">{c.numClientes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhum contato interno vinculado a esta unidade.</p>
        )}
      </div>
    </div>
  );
}

export default function UnidadesTotvs() {
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedUnidade, setExpandedUnidade] = useState<string | null>(null);

  const { data, isLoading } = trpc.unidadesVenda.listWithStats.useQuery();
  const { data: searchResults } = trpc.unidadesVenda.search.useQuery(
    { query: searchQuery },
    { enabled: searchQuery.length >= 2 }
  );

  const unidades = (data && 'unidades' in data) ? data.unidades as Array<{code: string; name: string; numClientes: number; faturamentoUltimoMes: number}> : [];
  const ultimoMes = (data && 'ultimoMes' in data) ? data.ultimoMes as {ano: number; mes: string} | null : null;

  const filteredUnidades = useMemo(() => {
    if (!unidades.length) return [];
    if (!searchQuery || searchQuery.length < 2) return unidades;
    if (!searchResults) return unidades;
    const matchedCodes = new Set(searchResults.map((r: any) => r.code));
    return unidades.filter((u) => matchedCodes.has(u.code));
  }, [unidades, searchQuery, searchResults]);

  const totalClientes = useMemo(() => {
    return filteredUnidades.reduce((acc, u) => acc + u.numClientes, 0);
  }, [filteredUnidades]);

  const totalFaturamento = useMemo(() => {
    return filteredUnidades.reduce((acc, u) => acc + u.faturamentoUltimoMes, 0);
  }, [filteredUnidades]);

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold">Unidades TOTVS</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Unidades de venda com clientes vinculados a contratos TOTVS
        </p>
      </div>

      {/* Search */}
      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Buscar por nome da unidade, nome ou e-mail do contato..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="pl-9"
        />
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-blue-50 text-blue-600">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Unidades</p>
              <p className="text-xl font-bold">{filteredUnidades.length}</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-green-50 text-green-600">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Total Clientes</p>
              <p className="text-xl font-bold">{totalClientes}</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-amber-50 text-amber-600">
              <DollarSign className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">
                Faturamento {ultimoMes ? `${ultimoMes.mes}/${ultimoMes.ano}` : ""}
              </p>
              <p className="text-xl font-bold">{formatCurrency(totalFaturamento)}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* List */}
      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-16 w-full rounded-lg" />
          ))}
        </div>
      ) : filteredUnidades.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground">
          <Building2 className="h-12 w-12 mx-auto mb-3 opacity-30" />
          <p>Nenhuma unidade encontrada.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {filteredUnidades.map((unidade) => {
            const isExpanded = expandedUnidade === unidade.code;
            return (
              <Card key={unidade.code} className="overflow-hidden">
                <CardContent className="p-0">
                  <button
                    className="w-full flex items-center gap-4 p-4 text-left hover:bg-muted/30 transition-colors"
                    onClick={() => setExpandedUnidade(isExpanded ? null : unidade.code)}
                  >
                    <div className="text-muted-foreground">
                      {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium truncate">{unidade.name}</span>
                        <Badge variant="outline" className="text-xs shrink-0">{unidade.code}</Badge>
                      </div>
                    </div>
                    <div className="flex items-center gap-6 shrink-0">
                      <div className="text-right">
                        <p className="text-xs text-muted-foreground">Clientes</p>
                        <p className="font-semibold">{unidade.numClientes}</p>
                      </div>
                      <div className="text-right min-w-[120px]">
                        <p className="text-xs text-muted-foreground">Faturamento</p>
                        <p className="font-semibold">{formatCurrency(unidade.faturamentoUltimoMes)}</p>
                      </div>
                    </div>
                  </button>
                  {isExpanded && (
                    <div className="px-4 pb-4">
                      <UnidadeExpandedContent unidadeCode={unidade.code} />
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
