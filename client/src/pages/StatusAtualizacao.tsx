import { useState } from "react";
import { trpc } from "@/lib/trpc";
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
import { ClipboardCopy, AlertTriangle, ChevronRight } from "lucide-react";
import { toast } from "sonner";

function copyTableToClipboard(headers: string[], rows: string[][]) {
  const tsv = [headers.join('\t'), ...rows.map(r => r.join('\t'))].join('\n');
  navigator.clipboard.writeText(tsv).then(() => {
    toast.success('Dados copiados para a área de transferência');
  }).catch(() => {
    toast.error('Erro ao copiar dados');
  });
}

export default function StatusAtualizacao() {
  const [showTenantsSemOrg, setShowTenantsSemOrg] = useState(false);

  const { data: counts, isLoading: loadingCounts } = trpc.admin.statusAtualizacao.counts.useQuery();
  const { data: tenantsSemOrg, isLoading: loadingTenants } = trpc.admin.statusAtualizacao.tenantsSemOrganizacao.useQuery(
    undefined,
    { enabled: showTenantsSemOrg }
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Status de Atualização</h1>
        <p className="text-muted-foreground mt-1">
          Indicadores de dados que precisam de atenção ou atualização
        </p>
      </div>

      {/* Indicadores */}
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
      </div>

      {/* Dialog: Tenants sem Organização */}
      <Dialog open={showTenantsSemOrg} onOpenChange={setShowTenantsSemOrg}>
        <DialogContent className="max-w-4xl sm:max-w-none w-[85vw] max-h-[85vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-500" />
              Tenants sem Organização Cadastrada
              {tenantsSemOrg && (
                <Badge variant="secondary" className="ml-2">{tenantsSemOrg.length} tenants</Badge>
              )}
            </DialogTitle>
          </DialogHeader>
          {tenantsSemOrg && tenantsSemOrg.length > 0 && (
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
          <div className="flex-1 min-h-0 overflow-y-auto">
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
    </div>
  );
}
