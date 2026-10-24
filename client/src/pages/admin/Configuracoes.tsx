import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Trash2, Plus, Settings, CalendarOff, Percent, FlaskConical } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import IntegrationKeysSettings from "@/components/IntegrationKeysSettings";
import { toast } from "sonner";

export default function AdminConfiguracoes() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Settings className="h-6 w-6 text-muted-foreground" />
        <div>
          <h1 className="text-2xl font-bold">Configurações</h1>
          <p className="text-muted-foreground text-sm">Parâmetros gerais do sistema</p>
        </div>
      </div>

      <Tabs defaultValue="impostos" className="w-full">
        <TabsList>
          <TabsTrigger value="impostos" className="gap-2">
            <Percent className="h-4 w-4" />
            Impostos
          </TabsTrigger>
          <TabsTrigger value="excecoes" className="gap-2">
            <CalendarOff className="h-4 w-4" />
            Exceções de Competência
          </TabsTrigger>
          <TabsTrigger value="test-tenants" className="gap-2">
            <FlaskConical className="h-4 w-4" />
            Teste/Homologação
          </TabsTrigger>
          {isAdmin && (
            <TabsTrigger value="integracoes-api" className="gap-2">
              <Settings className="h-4 w-4" />
              Integrações API
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="impostos" className="mt-4">
          <ImpostosTab />
        </TabsContent>

        <TabsContent value="excecoes" className="mt-4">
          <ExcecoesCompetenciaTab />
        </TabsContent>

        <TabsContent value="test-tenants" className="mt-4">
          <TestTenantsTab />
        </TabsContent>

        {isAdmin && (
          <TabsContent value="integracoes-api" className="mt-4">
            <IntegrationKeysSettings />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}

// ===== IMPOSTOS TAB =====
function ImpostosTab() {
  const utils = trpc.useUtils();
  const { data: impostos, isLoading } = trpc.admin.impostos.list.useQuery();
  const createMut = trpc.admin.impostos.create.useMutation({
    onSuccess: () => { utils.admin.impostos.list.invalidate(); toast.success("Imposto criado"); setShowCreate(false); },
    onError: (e) => toast.error(e.message),
  });
  const updateMut = trpc.admin.impostos.update.useMutation({
    onSuccess: () => { utils.admin.impostos.list.invalidate(); toast.success("Imposto atualizado"); setShowEdit(false); },
    onError: (e) => toast.error(e.message),
  });
  const deleteMut = trpc.admin.impostos.delete.useMutation({
    onSuccess: () => { utils.admin.impostos.list.invalidate(); toast.success("Imposto excluído"); },
    onError: (e) => toast.error(e.message),
  });

  const [showCreate, setShowCreate] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [editItem, setEditItem] = useState<any>(null);
  const [form, setForm] = useState({ nome: "", aliquota: "", ativo: true });

  const somaAtivos = (impostos || []).filter((i: any) => i.ativo).reduce((s: number, i: any) => s + Number(i.aliquota), 0);
  const fatorLiquido = (1 - somaAtivos / 100).toFixed(4);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-lg">Impostos Parametrizados</CardTitle>
            <CardDescription>
              Fator líquido atual: <strong>{fatorLiquido}</strong> (soma alíquotas ativas: {somaAtivos.toFixed(2)}%)
            </CardDescription>
          </div>
          <Button size="sm" onClick={() => { setForm({ nome: "", aliquota: "", ativo: true }); setShowCreate(true); }}>
            <Plus className="h-4 w-4 mr-1" /> Novo Imposto
          </Button>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="text-muted-foreground text-sm">Carregando...</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead>Alíquota (%)</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-[100px]">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(impostos || []).map((imp: any) => (
                  <TableRow key={imp.id}>
                    <TableCell className="font-medium">{imp.nome}</TableCell>
                    <TableCell>{Number(imp.aliquota).toFixed(2)}%</TableCell>
                    <TableCell>
                      <Switch
                        checked={imp.ativo}
                        onCheckedChange={(checked) => updateMut.mutate({ id: imp.id, ativo: checked })}
                      />
                    </TableCell>
                    <TableCell>
                      <div className="flex gap-1">
                        <Button variant="ghost" size="sm" onClick={() => { setEditItem(imp); setForm({ nome: imp.nome, aliquota: String(imp.aliquota), ativo: imp.ativo }); setShowEdit(true); }}>
                          Editar
                        </Button>
                        <Button variant="ghost" size="sm" className="text-destructive" onClick={() => { if (confirm("Excluir?")) deleteMut.mutate({ id: imp.id }); }}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Create Dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent>
          <DialogHeader><DialogTitle>Novo Imposto</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div><Label>Nome</Label><Input value={form.nome} onChange={e => setForm(f => ({ ...f, nome: e.target.value }))} placeholder="Ex: PIS" /></div>
            <div><Label>Alíquota (%)</Label><Input type="number" step="0.01" value={form.aliquota} onChange={e => setForm(f => ({ ...f, aliquota: e.target.value }))} placeholder="Ex: 0.65" /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreate(false)}>Cancelar</Button>
            <Button onClick={() => createMut.mutate({ nome: form.nome, aliquota: parseFloat(form.aliquota) })} disabled={!form.nome || !form.aliquota}>Criar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog open={showEdit} onOpenChange={setShowEdit}>
        <DialogContent>
          <DialogHeader><DialogTitle>Editar Imposto</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div><Label>Nome</Label><Input value={form.nome} onChange={e => setForm(f => ({ ...f, nome: e.target.value }))} /></div>
            <div><Label>Alíquota (%)</Label><Input type="number" step="0.01" value={form.aliquota} onChange={e => setForm(f => ({ ...f, aliquota: e.target.value }))} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowEdit(false)}>Cancelar</Button>
            <Button onClick={() => editItem && updateMut.mutate({ id: editItem.id, nome: form.nome, aliquota: parseFloat(form.aliquota), ativo: form.ativo })} disabled={!form.nome || !form.aliquota}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ===== TENANTS DE TESTE/HOMOLOGAÇÃO TAB =====
function TestTenantsTab() {
  const utils = trpc.useUtils();
  const { data: tenants, isLoading } = trpc.testTenants.list.useQuery();
  const addMut = trpc.testTenants.add.useMutation({
    onSuccess: () => { utils.testTenants.list.invalidate(); toast.success("Tenant adicionado"); setNewTenantId(""); setNewNota(""); },
    onError: (e) => toast.error(e.message),
  });
  const removeMut = trpc.testTenants.remove.useMutation({
    onSuccess: () => { utils.testTenants.list.invalidate(); toast.success("Tenant removido"); },
    onError: (e) => toast.error(e.message),
  });

  const [newTenantId, setNewTenantId] = useState("");
  const [newNota, setNewNota] = useState("");

  const handleAdd = () => {
    if (!newTenantId.trim()) return;
    addMut.mutate({ tenantId: newTenantId.trim(), nota: newNota.trim() || undefined });
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Tenants de Teste/Homologação</CardTitle>
          <CardDescription>
            Tenants cadastrados aqui são excluídos da listagem de Organizações e não são considerados nos cálculos.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Add form */}
          <div className="flex items-end gap-3">
            <div className="flex-1">
              <Label>Tenant ID</Label>
              <Input
                value={newTenantId}
                onChange={e => setNewTenantId(e.target.value)}
                placeholder="Ex: 12345"
                onKeyDown={e => e.key === 'Enter' && handleAdd()}
              />
            </div>
            <div className="flex-1">
              <Label>Nota (opcional)</Label>
              <Input
                value={newNota}
                onChange={e => setNewNota(e.target.value)}
                placeholder="Ex: Ambiente de testes"
                onKeyDown={e => e.key === 'Enter' && handleAdd()}
              />
            </div>
            <Button onClick={handleAdd} disabled={!newTenantId.trim() || addMut.isPending}>
              <Plus className="h-4 w-4 mr-1" /> Adicionar
            </Button>
          </div>

          {/* List */}
          {isLoading ? (
            <p className="text-muted-foreground text-sm">Carregando...</p>
          ) : !tenants || tenants.length === 0 ? (
            <p className="text-muted-foreground text-sm">Nenhum tenant de teste cadastrado.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tenant ID</TableHead>
                  <TableHead>Organização</TableHead>
                  <TableHead>Nota</TableHead>
                  <TableHead>Adicionado em</TableHead>
                  <TableHead className="w-[80px]">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tenants.map((t: any) => (
                  <TableRow key={t.id}>
                    <TableCell className="font-mono text-sm">{t.tenant_id}</TableCell>
                    <TableCell>{t.org_nome || <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell className="text-muted-foreground text-sm">{t.nota || '—'}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {t.created_at ? new Date(t.created_at).toLocaleDateString('pt-BR') : '—'}
                    </TableCell>
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={() => { if (confirm(`Remover tenant ${t.tenant_id}?`)) removeMut.mutate({ id: t.id }); }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ===== EXCEÇÕES DE COMPETÊNCIA TAB =====
function ExcecoesCompetenciaTab() {
  const utils = trpc.useUtils();
  const { data: excecoes, isLoading } = trpc.admin.excecoesCompetencia.list.useQuery();
  const createMut = trpc.admin.excecoesCompetencia.create.useMutation({
    onSuccess: () => { utils.admin.excecoesCompetencia.list.invalidate(); toast.success("Exceção adicionada"); },
    onError: (e) => toast.error(e.message),
  });
  const deleteMut = trpc.admin.excecoesCompetencia.delete.useMutation({
    onSuccess: () => { utils.admin.excecoesCompetencia.list.invalidate(); toast.success("Exceção removida"); },
    onError: (e) => toast.error(e.message),
  });

  const [showAdd, setShowAdd] = useState(false);
  const [addMode, setAddMode] = useState<"single" | "year">("single");
  const [addMes, setAddMes] = useState("");
  const [addAno, setAddAno] = useState("");
  const [addMotivo, setAddMotivo] = useState("");

  const handleAddSingle = () => {
    if (!addMes || !addAno) return;
    createMut.mutate({ mes: addMes, ano: parseInt(addAno), descricao: addMotivo || undefined });
    setAddMes(""); setAddAno(""); setAddMotivo("");
  };

  const handleAddYear = () => {
    if (!addAno) return;
    const meses = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"];
    for (const m of meses) {
      createMut.mutate({ mes: m, ano: parseInt(addAno), descricao: addMotivo || `Exceção ano ${addAno}` });
    }
    setAddAno(""); setAddMotivo("");
    setShowAdd(false);
  };

  // Group by year for display
  const grouped = (excecoes || []).reduce((acc: Record<string, any[]>, exc: any) => {
    const year = String(exc.ano);
    if (!acc[year]) acc[year] = [];
    acc[year].push(exc);
    return acc;
  }, {} as Record<string, any[]>);

  // Sort years descending
  const sortedYears = Object.keys(grouped).sort((a, b) => Number(b) - Number(a));

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-lg">Exceções de Competência</CardTitle>
            <CardDescription>
              Meses onde a data de emissão da nota é usada no lugar da competência para contabilização do faturamento.
              Também se aplica a registros com competência vazia.
            </CardDescription>
          </div>
          <Button size="sm" onClick={() => setShowAdd(true)}>
            <Plus className="h-4 w-4 mr-1" /> Adicionar
          </Button>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="text-muted-foreground text-sm">Carregando...</p>
          ) : sortedYears.length === 0 ? (
            <p className="text-muted-foreground text-sm">Nenhuma exceção cadastrada.</p>
          ) : (
            <div className="space-y-4">
              {sortedYears.map(year => (
                <div key={year}>
                  <h3 className="font-semibold text-sm text-muted-foreground mb-2">{year}</h3>
                  <div className="flex flex-wrap gap-2">
                    {grouped[year]
                      .sort((a: any, b: any) => a.mes.localeCompare(b.mes))
                      .map((exc: any) => (
                        <Badge key={exc.id} variant="secondary" className="gap-1 pr-1">
                          {exc.mes}/{exc.ano}
                          {exc.descricao && <span className="text-xs opacity-60 ml-1">({exc.descricao})</span>}
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-4 w-4 p-0 ml-1 text-destructive hover:text-destructive"
                            onClick={() => deleteMut.mutate({ id: exc.id })}
                          >
                            ×
                          </Button>
                        </Badge>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Add Dialog */}
      <Dialog open={showAdd} onOpenChange={setShowAdd}>
        <DialogContent>
          <DialogHeader><DialogTitle>Adicionar Exceção de Competência</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Modo</Label>
              <Select value={addMode} onValueChange={(v) => setAddMode(v as "single" | "year")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="single">Mês individual</SelectItem>
                  <SelectItem value="year">Ano inteiro</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {addMode === "single" && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label>Mês (01-12)</Label>
                  <Select value={addMes} onValueChange={setAddMes}>
                    <SelectTrigger><SelectValue placeholder="Mês" /></SelectTrigger>
                    <SelectContent>
                      {["01","02","03","04","05","06","07","08","09","10","11","12"].map(m => (
                        <SelectItem key={m} value={m}>{m}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Ano</Label>
                  <Input value={addAno} onChange={e => setAddAno(e.target.value)} placeholder="Ex: 2017" />
                </div>
              </div>
            )}

            {addMode === "year" && (
              <div>
                <Label>Ano (todos os 12 meses)</Label>
                <Input value={addAno} onChange={e => setAddAno(e.target.value)} placeholder="Ex: 2017" />
              </div>
            )}

            <div>
              <Label>Motivo (opcional)</Label>
              <Input value={addMotivo} onChange={e => setAddMotivo(e.target.value)} placeholder="Ex: Competência não confiável" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAdd(false)}>Cancelar</Button>
            {addMode === "single" ? (
              <Button onClick={handleAddSingle} disabled={!addMes || !addAno}>Adicionar</Button>
            ) : (
              <Button onClick={handleAddYear} disabled={!addAno}>Adicionar Ano Inteiro</Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
