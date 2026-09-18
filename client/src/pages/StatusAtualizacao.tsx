import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { useCanExport } from "@/hooks/useCanExport";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ClipboardCopy, AlertTriangle, ChevronRight, Clock, Database, Package, Users, LockKeyhole, LockKeyholeOpen, Loader2 } from "lucide-react";
import { toast } from "sonner";

function copyTableToClipboard(headers: string[], rows: string[][]) {
  const tsv = [headers.join('\t'), ...rows.map(r => r.join('\t'))].join('\n');
  navigator.clipboard.writeText(tsv).then(() => {
    toast.success('Dados copiados para a área de transferência');
  }).catch(() => {
    toast.error('Erro ao copiar dados');
  });
}

function formatRelativeDate(dateStr: string | null): string {
  if (!dateStr) return 'Nunca';
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMin < 1) return 'Agora mesmo';
  if (diffMin < 60) return `${diffMin} min atrás`;
  if (diffHours < 24) return `${diffHours}h atrás`;
  if (diffDays === 1) return 'Ontem';
  if (diffDays < 7) return `${diffDays} dias atrás`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)} semanas atrás`;
  return `${Math.floor(diffDays / 30)} meses atrás`;
}

function getStatusColor(dateStr: string | null): string {
  if (!dateStr) return 'text-red-500';
  const date = new Date(dateStr);
  const now = new Date();
  const diffDays = Math.floor((now.getTime() - date.getTime()) / 86400000);
  if (diffDays <= 1) return 'text-green-500';
  if (diffDays <= 7) return 'text-amber-500';
  return 'text-red-500';
}

function getStatusBadge(dateStr: string | null) {
  if (!dateStr) return <Badge variant="destructive">Nunca importado</Badge>;
  const date = new Date(dateStr);
  const now = new Date();
  const diffDays = Math.floor((now.getTime() - date.getTime()) / 86400000);
  if (diffDays <= 1) return <Badge className="bg-green-100 text-green-800 hover:bg-green-100">Atualizado</Badge>;
  if (diffDays <= 7) return <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">Recente</Badge>;
  if (diffDays <= 30) return <Badge className="bg-orange-100 text-orange-800 hover:bg-orange-100">Desatualizado</Badge>;
  return <Badge variant="destructive">Muito desatualizado</Badge>;
}

export default function StatusAtualizacao() {
  const canExport = useCanExport();
  const utils = trpc.useUtils();
  const [showTenantsSemOrg, setShowTenantsSemOrg] = useState(false);
  const [showClientesHubSemOrg, setShowClientesHubSemOrg] = useState(false);
  const [showClientesErpSemOrg, setShowClientesErpSemOrg] = useState(false);
  const [showProdutosNaoCadastrados, setShowProdutosNaoCadastrados] = useState(false);

  const { data: counts, isLoading: loadingCounts } = trpc.admin.statusAtualizacao.counts.useQuery();
  const { data: tenantsSemOrg, isLoading: loadingTenants } = trpc.admin.statusAtualizacao.tenantsSemOrganizacao.useQuery(
    undefined,
    { enabled: showTenantsSemOrg }
  );
  const { data: clientesHubSemOrg, isLoading: loadingClientesHub } = trpc.admin.statusAtualizacao.clientesHubSemOrganizacao.useQuery(
    undefined,
    { enabled: showClientesHubSemOrg }
  );
  const { data: clientesErpSemOrg, isLoading: loadingClientesErp } = trpc.admin.statusAtualizacao.clientesErpSemOrganizacao.useQuery(
    undefined,
    { enabled: showClientesErpSemOrg }
  );
  const { data: produtosNaoCadastrados, isLoading: loadingProdutos } = trpc.admin.statusAtualizacao.produtosNaoCadastradosLexosMkpt.useQuery(
    undefined,
    { enabled: showProdutosNaoCadastrados }
  );
  const { data: importacoes, isLoading: loadingImportacoes } = trpc.admin.statusAtualizacao.ultimasImportacoes.useQuery();
  const { data: competencias, isLoading: loadingCompetencias } = trpc.admin.statusAtualizacao.competencias.useQuery();
  const setCompetencia = trpc.admin.statusAtualizacao.setCompetenciaLiberada.useMutation({
    onSuccess: async (result) => {
      await Promise.all([
        utils.admin.statusAtualizacao.competencias.invalidate(),
        utils.analytics.invalidate(),
        utils.clientes.invalidate(),
        utils.organizacoesHub.invalidate(),
        utils.unidadesVenda.invalidate(),
        utils.totvs.monthlyActivityMatrix.invalidate(),
        utils.totvs.monthlyMrrMatrix.invalidate(),
        utils.totvs.cancelledClientsReport.invalidate(),
      ]);
      toast.success(result.liberado ? "Competência liberada" : "Competência bloqueada");
    },
    onError: () => toast.error("Não foi possível atualizar a competência"),
  });

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold">Status de Atualização</h1>
        <p className="text-muted-foreground mt-1">
          Indicadores de dados que precisam de atenção ou atualização
        </p>
      </div>

      <Card className="overflow-hidden border-primary/20">
        <CardHeader className="border-b bg-muted/20">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-primary/10 p-2 text-primary">
              <LockKeyhole className="h-5 w-5" />
            </div>
            <div>
              <CardTitle className="text-lg">Liberação de competências</CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">
                Meses bloqueados não aparecem em Clientes, Organizações HUB, Analytics, Unidades TOTVS, MRR ou Relatórios. Novas competências ficam bloqueadas por padrão. Ao liberar um mês, os anteriores também são liberados; ao bloquear, os posteriores também são bloqueados.
              </p>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loadingCompetencias ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-14 w-full" />)}
            </div>
          ) : !competencias?.length ? (
            <p className="p-6 text-center text-sm text-muted-foreground">Nenhuma competência encontrada.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Competência</TableHead>
                    <TableHead className="text-right">Faturamento</TableHead>
                    <TableHead className="text-right">Receita contábil</TableHead>
                    <TableHead className="text-right">Vendas</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Ação</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {competencias.map((competencia) => {
                    const changing = setCompetencia.isPending && setCompetencia.variables?.ano === competencia.ano && setCompetencia.variables?.mes === competencia.mes;
                    return (
                      <TableRow key={competencia.key}>
                        <TableCell className="font-medium">{competencia.label}</TableCell>
                        <TableCell className="text-right tabular-nums">{competencia.faturamentoRegistros.toLocaleString("pt-BR")}</TableCell>
                        <TableCell className="text-right tabular-nums">{competencia.receitaRegistros.toLocaleString("pt-BR")}</TableCell>
                        <TableCell className="text-right tabular-nums">{competencia.vendasRegistros.toLocaleString("pt-BR")}</TableCell>
                        <TableCell>
                          {competencia.liberado ? (
                            <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100"><LockKeyholeOpen className="mr-1 h-3 w-3" />Liberado</Badge>
                          ) : (
                            <Badge variant="secondary"><LockKeyhole className="mr-1 h-3 w-3" />Bloqueado</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant={competencia.liberado ? "outline" : "default"}
                            disabled={setCompetencia.isPending}
                            onClick={() => setCompetencia.mutate({ ano: competencia.ano, mes: competencia.mes, liberado: !competencia.liberado })}
                          >
                            {changing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                            {competencia.liberado ? "Bloquear" : "Liberar mês"}
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Seção: Última Atualização das Importações */}
      <div>
        <div className="flex items-center gap-2 mb-4">
          <Clock className="w-5 h-5 text-muted-foreground" />
          <h2 className="text-lg font-semibold">Última Atualização por Tipo de Dado</h2>
        </div>
        {loadingImportacoes ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-24 w-full" />
            ))}
          </div>
        ) : importacoes && importacoes.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {importacoes.map((item: any) => (
              <Card key={item.tipo} className="transition-all hover:shadow-sm">
                <CardContent className="pt-4 pb-3 px-4">
                  <div className="flex items-start justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <Database className="w-4 h-4 text-muted-foreground" />
                      <span className="text-sm font-medium">{item.tipo}</span>
                    </div>
                    {getStatusBadge(item.ultima_atualizacao)}
                  </div>
                  <div className="flex items-baseline justify-between mt-3">
                    <span className={`text-sm font-semibold ${getStatusColor(item.ultima_atualizacao)}`}>
                      {formatRelativeDate(item.ultima_atualizacao)}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {item.total_registros.toLocaleString('pt-BR')} registros
                    </span>
                  </div>
                  {item.ultimo_mes && (
                    <p className="text-xs font-medium text-primary mt-2">
                      Último mês na base: {item.ultimo_mes}
                    </p>
                  )}
                  {item.ultima_atualizacao && (
                    <p className="text-xs text-muted-foreground mt-1">
                      {new Date(item.ultima_atualizacao).toLocaleString('pt-BR', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground text-center py-4">Nenhuma importação encontrada.</p>
        )}
      </div>

      {/* Seção: Indicadores de Pendências */}
      <div>
        <div className="flex items-center gap-2 mb-4">
          <AlertTriangle className="w-5 h-5 text-muted-foreground" />
          <h2 className="text-lg font-semibold">Pendências de Dados</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* Card: Tenants sem Organização */}
          <Card
            className="cursor-pointer transition-all hover:shadow-md hover:border-primary/50 active:scale-[0.98]"
            onClick={() => setShowTenantsSemOrg(true)}
          >
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Tenants sem Organização
                </CardTitle>
                <AlertTriangle className="w-4 h-4 text-amber-500" />
              </div>
            </CardHeader>
            <CardContent>
              {loadingCounts ? (
                <Skeleton className="h-10 w-20" />
              ) : (
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-3xl font-bold">{counts?.tenantsSemOrganizacao || 0}</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Tenant IDs em pedidos/GMV/anúncios sem organização cadastrada
                    </p>
                  </div>
                  <ChevronRight className="w-5 h-5 text-muted-foreground" />
                </div>
              )}
            </CardContent>
          </Card>

          {/* Card: Clientes Hub sem Organização */}
          <Card
            className="cursor-pointer transition-all hover:shadow-md hover:border-primary/50 active:scale-[0.98]"
            onClick={() => setShowClientesHubSemOrg(true)}
          >
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Clientes Hub sem Organização
                </CardTitle>
                <Users className="w-4 h-4 text-amber-500" />
              </div>
            </CardHeader>
            <CardContent>
              {loadingCounts ? (
                <Skeleton className="h-10 w-20" />
              ) : (
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-3xl font-bold">{counts?.clientesHubSemOrganizacao || 0}</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Clientes com produto Hub sem organização vinculada
                    </p>
                  </div>
                  <ChevronRight className="w-5 h-5 text-muted-foreground" />
                </div>
              )}
            </CardContent>
          </Card>

          {/* Card: Clientes ERP sem Organização */}
          <Card
            className="cursor-pointer transition-all hover:shadow-md hover:border-primary/50 active:scale-[0.98]"
            onClick={() => setShowClientesErpSemOrg(true)}
          >
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Clientes ERP sem Organização
                </CardTitle>
                <Database className="w-4 h-4 text-amber-500" />
              </div>
            </CardHeader>
            <CardContent>
              {loadingCounts ? (
                <Skeleton className="h-10 w-20" />
              ) : (
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-3xl font-bold">{counts?.clientesErpSemOrganizacao || 0}</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Clientes com produto ERP sem organização vinculada
                    </p>
                  </div>
                  <ChevronRight className="w-5 h-5 text-muted-foreground" />
                </div>
              )}
            </CardContent>
          </Card>

          {/* Card: Produtos Não Cadastrados */}
          <Card
            className="cursor-pointer transition-all hover:shadow-md hover:border-primary/50 active:scale-[0.98]"
            onClick={() => setShowProdutosNaoCadastrados(true)}
          >
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Produtos Não Cadastrados (Lexos/mkpt)
                </CardTitle>
                <Package className="w-4 h-4 text-amber-500" />
              </div>
            </CardHeader>
            <CardContent>
              {loadingCounts ? (
                <Skeleton className="h-10 w-20" />
              ) : (
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-3xl font-bold">{counts?.produtosNaoCadastradosLexosMkpt || 0}</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Produtos Lexos/mkpt importados sem cadastro em Tipo Contrato
                    </p>
                  </div>
                  <ChevronRight className="w-5 h-5 text-muted-foreground" />
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Dialog: Tenants sem Organização */}
      <Dialog open={showTenantsSemOrg} onOpenChange={setShowTenantsSemOrg}>
        <DialogContent className="max-w-4xl sm:max-w-none w-[85vw]" style={{ maxHeight: '85vh', display: 'flex', flexDirection: 'column' }}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-500" />
              Tenants sem Organização Cadastrada
              {tenantsSemOrg && (
                <Badge variant="secondary" className="ml-2">{tenantsSemOrg.length} tenants</Badge>
              )}
            </DialogTitle>
          </DialogHeader>
          {canExport && tenantsSemOrg && tenantsSemOrg.length > 0 && (
            <div className="flex justify-end px-4 pb-2">
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs"
                onClick={() => {
                  const headers = ['Tenant ID', 'Pedidos', 'GMV', 'Anúncios/Produtos', 'Último Registro'];
                  const rows = tenantsSemOrg.map((item: any) => [
                    String(item.tenant_id),
                    item.tem_pedidos ? 'Sim' : 'Não',
                    item.tem_gmv ? 'Sim' : 'Não',
                    item.tem_usage ? 'Sim' : 'Não',
                    item.ultimo_registro,
                  ]);
                  copyTableToClipboard(headers, rows);
                }}
              >
                <ClipboardCopy className="w-3.5 h-3.5" />
                Copiar para área de transferência
              </Button>
            </div>
          )}
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
            {loadingTenants ? (
              <div className="space-y-2 p-4">
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
              </div>
            ) : tenantsSemOrg && tenantsSemOrg.length > 0 ? (
              <div className="border rounded-lg overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[120px]">Tenant ID</TableHead>
                      <TableHead className="text-center w-[100px]">Pedidos</TableHead>
                      <TableHead className="text-center w-[100px]">GMV</TableHead>
                      <TableHead className="text-center w-[140px]">Anúncios/Produtos</TableHead>
                      <TableHead className="w-[140px]">Último Registro</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {tenantsSemOrg.map((item: any) => (
                      <TableRow key={item.tenant_id}>
                        <TableCell className="font-mono font-medium">{item.tenant_id}</TableCell>
                        <TableCell className="text-center">
                          {item.tem_pedidos ? (
                            <Badge variant="default" className="bg-blue-100 text-blue-800 hover:bg-blue-100">Sim</Badge>
                          ) : (
                            <span className="text-muted-foreground text-xs">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          {item.tem_gmv ? (
                            <Badge variant="default" className="bg-green-100 text-green-800 hover:bg-green-100">Sim</Badge>
                          ) : (
                            <span className="text-muted-foreground text-xs">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          {item.tem_usage ? (
                            <Badge variant="default" className="bg-purple-100 text-purple-800 hover:bg-purple-100">Sim</Badge>
                          ) : (
                            <span className="text-muted-foreground text-xs">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {item.ultimo_registro ? new Date(item.ultimo_registro).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' }) : '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <p className="text-muted-foreground text-center py-8">
                Nenhum tenant sem organização encontrado. Todos os dados estão consistentes.
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog: Clientes Hub sem Organização */}
      <Dialog open={showClientesHubSemOrg} onOpenChange={setShowClientesHubSemOrg}>
        <DialogContent className="max-w-4xl sm:max-w-none w-[85vw]" style={{ maxHeight: '85vh', display: 'flex', flexDirection: 'column' }}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="w-5 h-5 text-amber-500" />
              Clientes Hub sem Organização
              {clientesHubSemOrg && (
                <Badge variant="secondary" className="ml-2">{clientesHubSemOrg.length} clientes</Badge>
              )}
            </DialogTitle>
          </DialogHeader>
          {canExport && clientesHubSemOrg && clientesHubSemOrg.length > 0 && (
            <div className="flex justify-end px-4 pb-2">
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs"
                onClick={() => {
                  const headers = ['Código T', 'Nome', 'Nome Fantasia', 'CNPJ', 'Contrato Hub', 'Faturamento Hub', 'Receita Hub'];
                  const rows = clientesHubSemOrg.map((item: any) => [
                    item.codigo_t,
                    item.nome,
                    item.nome_fantasia || '',
                    item.cnpj || '',
                    item.tem_contrato_hub ? 'Sim' : 'Não',
                    item.tem_faturamento_hub ? 'Sim' : 'Não',
                    item.tem_receita_hub ? 'Sim' : 'Não',
                  ]);
                  copyTableToClipboard(headers, rows);
                }}
              >
                <ClipboardCopy className="w-3.5 h-3.5" />
                Copiar para área de transferência
              </Button>
            </div>
          )}
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
            {loadingClientesHub ? (
              <div className="space-y-2 p-4">
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
              </div>
            ) : clientesHubSemOrg && clientesHubSemOrg.length > 0 ? (
              <div className="border rounded-lg overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[100px]">Código T</TableHead>
                      <TableHead>Nome</TableHead>
                      <TableHead className="w-[160px]">CNPJ</TableHead>
                      <TableHead className="text-center w-[100px]">Contrato</TableHead>
                      <TableHead className="text-center w-[110px]">Faturamento</TableHead>
                      <TableHead className="text-center w-[100px]">Receita</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {clientesHubSemOrg.map((item: any) => (
                      <TableRow key={item.codigo_t}>
                        <TableCell className="font-mono font-medium">{item.codigo_t}</TableCell>
                        <TableCell>
                          <div>
                            <p className="font-medium">{item.nome}</p>
                            {item.nome_fantasia && item.nome_fantasia !== item.nome && (
                              <p className="text-xs text-muted-foreground">{item.nome_fantasia}</p>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          {item.cnpj ? (
                            <div className="flex items-center gap-1">
                              <span className="font-mono text-xs">{item.cnpj}</span>
                              <button
                                className="p-0.5 rounded hover:bg-muted transition-colors"
                                title="Copiar CNPJ"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigator.clipboard.writeText(item.cnpj);
                                  toast.success(`CNPJ ${item.cnpj} copiado!`);
                                }}
                              >
                                <ClipboardCopy className="w-3 h-3 text-muted-foreground" />
                              </button>
                            </div>
                          ) : (
                            <span className="text-muted-foreground text-xs italic">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          {item.tem_contrato_hub ? (
                            <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100">Sim</Badge>
                          ) : (
                            <span className="text-muted-foreground text-xs">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          {item.tem_faturamento_hub ? (
                            <Badge className="bg-green-100 text-green-800 hover:bg-green-100">Sim</Badge>
                          ) : (
                            <span className="text-muted-foreground text-xs">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          {item.tem_receita_hub ? (
                            <Badge className="bg-purple-100 text-purple-800 hover:bg-purple-100">Sim</Badge>
                          ) : (
                            <span className="text-muted-foreground text-xs">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <p className="text-muted-foreground text-center py-8">
                Nenhum cliente Hub sem organização encontrado. Todos os dados estão consistentes.
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog: Clientes ERP sem Organização */}
      <Dialog open={showClientesErpSemOrg} onOpenChange={setShowClientesErpSemOrg}>
        <DialogContent className="max-w-4xl sm:max-w-none w-[85vw]" style={{ maxHeight: '85vh', display: 'flex', flexDirection: 'column' }}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Database className="w-5 h-5 text-amber-500" />
              Clientes ERP sem Organização
              {clientesErpSemOrg && (
                <Badge variant="secondary" className="ml-2">{clientesErpSemOrg.length} clientes</Badge>
              )}
            </DialogTitle>
          </DialogHeader>
          {canExport && clientesErpSemOrg && clientesErpSemOrg.length > 0 && (
            <div className="flex justify-end px-4 pb-2">
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs"
                onClick={() => {
                  const headers = ['Código T', 'Nome', 'Nome Fantasia', 'CNPJ', 'Contrato ERP', 'Faturamento ERP'];
                  const rows = clientesErpSemOrg.map((item: any) => [
                    item.codigo_t,
                    item.nome,
                    item.nome_fantasia || '',
                    item.cnpj || '',
                    item.tem_contrato_erp ? 'Sim' : 'Não',
                    item.tem_faturamento_erp ? 'Sim' : 'Não',
                  ]);
                  copyTableToClipboard(headers, rows);
                }}
              >
                <ClipboardCopy className="w-3.5 h-3.5" />
                Copiar para área de transferência
              </Button>
            </div>
          )}
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
            {loadingClientesErp ? (
              <div className="space-y-2 p-4">
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
              </div>
            ) : clientesErpSemOrg && clientesErpSemOrg.length > 0 ? (
              <div className="border rounded-lg overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[100px]">Código T</TableHead>
                      <TableHead>Nome</TableHead>
                      <TableHead className="w-[160px]">CNPJ</TableHead>
                      <TableHead className="text-center w-[100px]">Contrato</TableHead>
                      <TableHead className="text-center w-[110px]">Faturamento</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {clientesErpSemOrg.map((item: any) => (
                      <TableRow key={item.codigo_t}>
                        <TableCell className="font-mono font-medium">{item.codigo_t}</TableCell>
                        <TableCell>
                          <div>
                            <p className="font-medium">{item.nome}</p>
                            {item.nome_fantasia && item.nome_fantasia !== item.nome && (
                              <p className="text-xs text-muted-foreground">{item.nome_fantasia}</p>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          {item.cnpj ? (
                            <div className="flex items-center gap-1">
                              <span className="font-mono text-xs">{item.cnpj}</span>
                              <button
                                className="p-0.5 rounded hover:bg-muted transition-colors"
                                title="Copiar CNPJ"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigator.clipboard.writeText(item.cnpj);
                                  toast.success(`CNPJ ${item.cnpj} copiado!`);
                                }}
                              >
                                <ClipboardCopy className="w-3 h-3 text-muted-foreground" />
                              </button>
                            </div>
                          ) : (
                            <span className="text-muted-foreground text-xs italic">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          {item.tem_contrato_erp ? (
                            <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100">Sim</Badge>
                          ) : (
                            <span className="text-muted-foreground text-xs">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          {item.tem_faturamento_erp ? (
                            <Badge className="bg-green-100 text-green-800 hover:bg-green-100">Sim</Badge>
                          ) : (
                            <span className="text-muted-foreground text-xs">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <p className="text-muted-foreground text-center py-8">
                Nenhum cliente ERP sem organização encontrado. Todos os dados estão consistentes.
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog: Produtos Não Cadastrados */}
      <Dialog open={showProdutosNaoCadastrados} onOpenChange={setShowProdutosNaoCadastrados}>
        <DialogContent className="max-w-3xl sm:max-w-none w-[75vw]" style={{ maxHeight: '85vh', display: 'flex', flexDirection: 'column' }}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Package className="w-5 h-5 text-amber-500" />
              Produtos Não Cadastrados (Lexos/mkpt)
              {produtosNaoCadastrados && (
                <Badge variant="secondary" className="ml-2">{produtosNaoCadastrados.length} produtos</Badge>
              )}
            </DialogTitle>
          </DialogHeader>
          {canExport && produtosNaoCadastrados && produtosNaoCadastrados.length > 0 && (
            <div className="flex justify-end px-4 pb-2">
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs"
                onClick={() => {
                  const headers = ['Código Produto', 'Descrição', 'Fontes'];
                  const rows = produtosNaoCadastrados.map((item: any) => [
                    item.codigoProduto,
                    item.descricao,
                    item.fontes,
                  ]);
                  copyTableToClipboard(headers, rows);
                }}
              >
                <ClipboardCopy className="w-3.5 h-3.5" />
                Copiar para área de transferência
              </Button>
            </div>
          )}
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
            {loadingProdutos ? (
              <div className="space-y-2 p-4">
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
              </div>
            ) : produtosNaoCadastrados && produtosNaoCadastrados.length > 0 ? (
              <div className="border rounded-lg overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[140px]">Código Produto</TableHead>
                      <TableHead>Descrição</TableHead>
                      <TableHead className="w-[140px]">Fontes</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {produtosNaoCadastrados.map((item: any) => (
                      <TableRow key={item.codigoProduto}>
                        <TableCell className="font-mono font-medium">{item.codigoProduto}</TableCell>
                        <TableCell>{item.descricao}</TableCell>
                        <TableCell>
                          <div className="flex gap-1 flex-wrap">
                            {item.fontes.split(',').map((fonte: string) => (
                              <Badge key={fonte} variant="outline" className="text-xs">
                                {fonte.trim()}
                              </Badge>
                            ))}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <p className="text-muted-foreground text-center py-8">
                Nenhum produto Lexos/mkpt não cadastrado encontrado. Monitoramento ativo para futuras importações.
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
