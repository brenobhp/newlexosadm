import { useState, useMemo } from "react";
import { trpc } from "@/lib/trpc";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ChevronDown, ChevronRight, Search, Building2, Users, DollarSign, TrendingUp, Phone } from "lucide-react";

function formatCurrency(value: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
}

function OrgsListDialog({ open, onClose, unidadeCode, ano, mes }: { open: boolean; onClose: () => void; unidadeCode: string; ano: number; mes: string }) {
  const { data: orgs, isLoading } = trpc.unidadesVenda.orgsByMonth.useQuery(
    { unidadeCode, ano, mes },
    { enabled: open }
  );

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Organizações Ativas — {mes}/{ano}</DialogTitle>
        </DialogHeader>
        {isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-8 w-full" />)}
          </div>
        ) : orgs && orgs.length > 0 ? (
          <div className="max-h-[400px] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-background border-b">
                <tr className="text-left text-muted-foreground">
                  <th className="py-2 px-2 font-medium">Organização</th>
                  <th className="py-2 px-2 font-medium text-right">Faturamento</th>
                  <th className="py-2 px-2 font-medium text-right">GMV</th>
                  <th className="py-2 px-2 font-medium">ESN</th>
                </tr>
              </thead>
              <tbody>
                {orgs.map((org: any) => (
                  <tr key={org.organizacaoId} className="border-b last:border-0 hover:bg-muted/50">
                    <td className="py-2 px-2">
                      <div className="flex items-center gap-2">
                        <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        <span className="truncate max-w-[200px]">{org.nome || org.organizacaoId}</span>
                      </div>
                    </td>
                    <td className="py-2 px-2 text-right whitespace-nowrap">{formatCurrency(org.faturamento)}</td>
                    <td className="py-2 px-2 text-right whitespace-nowrap">{formatCurrency(org.gmv)}</td>
                    <td className="py-2 px-2 text-muted-foreground truncate max-w-[150px]">{org.esnNome || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground py-4 text-center">Nenhuma organização encontrada.</p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function UnidadeExpandedContent({ unidadeCode }: { unidadeCode: string }) {
  const { data: orgsAtivas, isLoading: loadingOrgs } = trpc.unidadesVenda.orgsAtivasPorMes.useQuery({ unidadeCode });
  const { data: contatos, isLoading: loadingContatos } = trpc.unidadesVenda.contatosComClientes.useQuery({ unidadeCode });
  const [dialogData, setDialogData] = useState<{ ano: number; mes: string } | null>(null);

  return (
    <div className="space-y-5 pt-3 border-t">
      {/* Organizações ativas ao longo do tempo */}
      <div>
        <h4 className="text-xs font-medium text-muted-foreground mb-2 flex items-center gap-1.5">
          <TrendingUp className="h-3.5 w-3.5" />
          Organizações Ativas por Mês
        </h4>
        {loadingOrgs ? (
          <div className="flex gap-1">
            {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12 w-14" />)}
          </div>
        ) : orgsAtivas && orgsAtivas.length > 0 ? (
          <div className="overflow-x-auto">
            <div className="flex gap-0.5 min-w-max">
              {orgsAtivas.map((item: any, idx: number) => (
                <button
                  key={idx}
                  onClick={() => setDialogData({ ano: item.ano, mes: item.mes })}
                  className="flex flex-col items-center px-2 py-1 rounded bg-muted/50 hover:bg-primary/10 transition-colors min-w-[52px] cursor-pointer"
                >
                  <span className="text-[10px] text-muted-foreground">{item.mes}/{String(item.ano).slice(2)}</span>
                  <span className="text-sm font-semibold text-primary">{item.numOrgs}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Nenhum dado encontrado.</p>
        )}
      </div>

      {/* Contatos internos */}
      <div>
        <h4 className="text-xs font-medium text-muted-foreground mb-2 flex items-center gap-1.5">
          <Users className="h-3.5 w-3.5" />
          Contatos Internos ({contatos?.length || 0})
        </h4>
        {loadingContatos ? (
          <div className="space-y-1">
            {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-8 w-full" />)}
          </div>
        ) : contatos && contatos.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-left">
                  <th className="pb-1.5 font-medium text-muted-foreground">Nome</th>
                  <th className="pb-1.5 font-medium text-muted-foreground">E-mail</th>
                  <th className="pb-1.5 font-medium text-muted-foreground">Telefone</th>
                  <th className="pb-1.5 font-medium text-muted-foreground">Tipo</th>
                  <th className="pb-1.5 font-medium text-muted-foreground text-right">Clientes</th>
                  <th className="pb-1.5 font-medium text-muted-foreground text-right">Orgs</th>
                </tr>
              </thead>
              <tbody>
                {contatos.map((c: any) => (
                  <tr key={c.id} className="border-b last:border-0 hover:bg-muted/30 transition-colors">
                    <td className="py-1.5 pr-2 font-medium">{c.nome || "—"}</td>
                    <td className="py-1.5 pr-2 text-muted-foreground">{c.email}</td>
                    <td className="py-1.5 pr-2 text-muted-foreground">
                      {c.telefone ? (
                        <span className="flex items-center gap-1">
                          <Phone className="h-3 w-3" />
                          {c.telefone}
                        </span>
                      ) : "—"}
                    </td>
                    <td className="py-1.5 pr-2">
                      {c.tipo && <Badge variant="outline" className="text-[10px] px-1.5 py-0">{c.tipo}</Badge>}
                    </td>
                    <td className="py-1.5 text-right font-semibold">{c.numClientes}</td>
                    <td className="py-1.5 text-right font-semibold">{c.numOrganizacoes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Nenhum contato com organizações ativas nesta unidade.</p>
        )}
      </div>

      {/* Dialog for orgs list */}
      {dialogData && (
        <OrgsListDialog
          open={!!dialogData}
          onClose={() => setDialogData(null)}
          unidadeCode={unidadeCode}
          ano={dialogData.ano}
          mes={dialogData.mes}
        />
      )}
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

  const unidades = (data && 'unidades' in data) ? data.unidades as Array<{code: string; name: string; numClientes: number; numOrganizacoes: number; faturamentoUltimoMes: number}> : [];
  const ultimoMes = (data && 'ultimoMes' in data) ? data.ultimoMes as {ano: number; mes: string} | null : null;

  const filteredUnidades = useMemo(() => {
    if (!unidades.length) return [];
    if (!searchQuery || searchQuery.length < 2) return unidades;
    if (!searchResults) return unidades;
    const matchedCodes = new Set(searchResults.map((r: any) => r.code));
    return unidades.filter((u) => matchedCodes.has(u.code));
  }, [unidades, searchQuery, searchResults]);

  const totalClientes = useMemo(() => filteredUnidades.reduce((acc, u) => acc + u.numClientes, 0), [filteredUnidades]);
  const totalOrgs = useMemo(() => filteredUnidades.reduce((acc, u) => acc + u.numOrganizacoes, 0), [filteredUnidades]);
  const totalFaturamento = useMemo(() => filteredUnidades.reduce((acc, u) => acc + u.faturamentoUltimoMes, 0), [filteredUnidades]);

  return (
    <div className="p-4 md:p-6 space-y-4">
      {/* Header */}
      <div>
        <h1 className="text-xl font-bold">Unidades TOTVS</h1>
        <p className="text-muted-foreground text-xs mt-0.5">
          Unidades de venda com organizações ativas (contrato, faturamento ou GMV)
        </p>
      </div>

      {/* Search */}
      <div className="relative max-w-sm">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
        <Input
          placeholder="Buscar por unidade, nome ou e-mail do contato..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="pl-8 h-8 text-sm"
        />
      </div>

      {/* Summary cards - compact */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <div className="flex items-center gap-2 p-2.5 rounded-lg border bg-card">
          <Building2 className="h-4 w-4 text-blue-600 shrink-0" />
          <div>
            <p className="text-[10px] text-muted-foreground leading-tight">Unidades</p>
            <p className="text-base font-bold leading-tight">{filteredUnidades.length}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 p-2.5 rounded-lg border bg-card">
          <Users className="h-4 w-4 text-green-600 shrink-0" />
          <div>
            <p className="text-[10px] text-muted-foreground leading-tight">Clientes</p>
            <p className="text-base font-bold leading-tight">{totalClientes}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 p-2.5 rounded-lg border bg-card">
          <Building2 className="h-4 w-4 text-purple-600 shrink-0" />
          <div>
            <p className="text-[10px] text-muted-foreground leading-tight">Organizações</p>
            <p className="text-base font-bold leading-tight">{totalOrgs}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 p-2.5 rounded-lg border bg-card">
          <DollarSign className="h-4 w-4 text-amber-600 shrink-0" />
          <div>
            <p className="text-[10px] text-muted-foreground leading-tight">
              Fat. {ultimoMes ? `${ultimoMes.mes}/${ultimoMes.ano}` : ""}
            </p>
            <p className="text-base font-bold leading-tight">{formatCurrency(totalFaturamento)}</p>
          </div>
        </div>
      </div>

      {/* List */}
      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-12 w-full rounded-lg" />)}
        </div>
      ) : filteredUnidades.length === 0 ? (
        <div className="text-center py-8 text-muted-foreground">
          <Building2 className="h-10 w-10 mx-auto mb-2 opacity-30" />
          <p className="text-sm">Nenhuma unidade encontrada.</p>
        </div>
      ) : (
        <div className="space-y-1">
          {filteredUnidades.map((unidade) => {
            const isExpanded = expandedUnidade === unidade.code;
            return (
              <Card key={unidade.code} className="overflow-hidden">
                <CardContent className="p-0">
                  <button
                    className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/30 transition-colors"
                    onClick={() => setExpandedUnidade(isExpanded ? null : unidade.code)}
                  >
                    <div className="text-muted-foreground">
                      {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium truncate">{unidade.name}</span>
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 shrink-0">{unidade.code}</Badge>
                      </div>
                    </div>
                    <div className="flex items-center gap-4 shrink-0 text-xs">
                      <div className="text-right">
                        <p className="text-[10px] text-muted-foreground">Clientes</p>
                        <p className="font-semibold">{unidade.numClientes}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] text-muted-foreground">Orgs</p>
                        <p className="font-semibold">{unidade.numOrganizacoes}</p>
                      </div>
                      <div className="text-right min-w-[90px]">
                        <p className="text-[10px] text-muted-foreground">Faturamento</p>
                        <p className="font-semibold">{formatCurrency(unidade.faturamentoUltimoMes)}</p>
                      </div>
                    </div>
                  </button>
                  {isExpanded && (
                    <div className="px-3 pb-3">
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
