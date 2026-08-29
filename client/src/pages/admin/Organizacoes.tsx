import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Pencil, Trash2, Building2, Copy } from "lucide-react";
import { toast } from "sonner";

type OrganizationChannel = "INBOUND" | "AR";

export default function AdminOrganizacoes() {
  const { data: organizacoes, isLoading, refetch } = trpc.organizacoes.list.useQuery();
  const createMutation = trpc.organizacoes.create.useMutation({
    onSuccess: () => {
      refetch();
      toast.success("Organização criada com sucesso");
      setShowCreate(false);
      resetForm();
    },
    onError: (err) => toast.error(err.message),
  });
  const updateMutation = trpc.organizacoes.update.useMutation({
    onSuccess: () => {
      refetch();
      toast.success("Organização atualizada");
      setEditingId(null);
      resetForm();
    },
    onError: (err) => toast.error(err.message),
  });
  const deleteMutation = trpc.organizacoes.delete.useMutation({
    onSuccess: () => {
      refetch();
      toast.success("Organização excluída");
      setDeleteId(null);
    },
    onError: (err) => toast.error(err.message),
  });

  const [showCreate, setShowCreate] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [form, setForm] = useState({
    organizacaoId: "",
    organizacao: "",
    tenantId: "",
    codigoT: "",
    canal: "INBOUND" as OrganizationChannel,
  });

  const resetForm = () => {
    setForm({ organizacaoId: "", organizacao: "", tenantId: "", codigoT: "", canal: "INBOUND" });
  };

  const handleCreate = () => {
    if (!form.organizacaoId.trim() || !form.organizacao.trim()) return;
    createMutation.mutate({
      organizacaoId: form.organizacaoId.trim(),
      organizacao: form.organizacao.trim(),
      tenantId: form.tenantId ? parseInt(form.tenantId) : undefined,
      codigoT: form.codigoT || undefined,
      canal: form.canal,
    });
  };

  const handleUpdate = () => {
    if (!editingId) return;
    updateMutation.mutate({
      id: editingId,
      organizacaoId: form.organizacaoId || undefined,
      organizacao: form.organizacao || undefined,
      tenantId: form.tenantId ? parseInt(form.tenantId) : undefined,
      codigoT: form.codigoT || undefined,
      canal: form.canal,
    });
  };

  const startEdit = (org: any) => {
    setEditingId(org.id);
    setForm({
      organizacaoId: org.organizacaoId,
      organizacao: org.organizacao || "",
      tenantId: org.tenantId?.toString() || "",
      codigoT: org.codigoT || "",
      canal: org.canal === "AR" ? "AR" : "INBOUND",
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Gestão de Organizações</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Gerencie as organizações vinculadas aos clientes
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (!organizacoes?.length) {
                toast.error("Nenhum registro para exportar");
                return;
              }
              const header = "OrganizacaoId\tOrganizacao\tTenantId\tCodigoT\tCanal";
              const rows = organizacoes.map((org: any) =>
                `${org.organizacaoId || ""}\t${org.organizacao || ""}\t${org.tenantId ?? ""}\t${org.codigoT || ""}\t${org.canal || ""}`
              );
              const tsv = [header, ...rows].join("\n");
              navigator.clipboard.writeText(tsv).then(() => {
                toast.success(`${organizacoes.length} registros copiados para a área de transferência`);
              }).catch(() => {
                toast.error("Erro ao copiar para a área de transferência");
              });
            }}
            disabled={isLoading || !organizacoes?.length}
          >
            <Copy className="h-4 w-4 mr-2" />
            Exportar
          </Button>
          <Button onClick={() => setShowCreate(true)} size="sm">
            <Plus className="h-4 w-4 mr-2" />
            Nova Organização
          </Button>
        </div>
      </div>

      <div className="border rounded-lg bg-card overflow-hidden">
        {isLoading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="text-xs font-medium">Organização ID</TableHead>
                <TableHead className="text-xs font-medium">Nome</TableHead>
                <TableHead className="text-xs font-medium">Tenant ID</TableHead>
                <TableHead className="text-xs font-medium">Código T</TableHead>
                <TableHead className="text-xs font-medium">Canal</TableHead>
                <TableHead className="text-xs font-medium text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {organizacoes?.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-12 text-muted-foreground">
                    <Building2 className="h-8 w-8 mx-auto mb-2 opacity-40" />
                    Nenhuma organização cadastrada
                  </TableCell>
                </TableRow>
              )}
              {organizacoes?.map((org: any) => (
                <TableRow key={org.id} className="hover:bg-accent/30">
                  <TableCell className="font-mono text-xs text-muted-foreground max-w-[200px] truncate">
                    {org.organizacaoId}
                  </TableCell>
                  <TableCell className="font-medium text-sm">
                    {org.organizacao || "—"}
                  </TableCell>
                  <TableCell className="text-sm tabular-nums">
                    {org.tenantId || "—"}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {org.codigoT || "—"}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={org.canal === "AR" ? "border-amber-300 bg-amber-50 text-amber-800" : "border-blue-300 bg-blue-50 text-blue-800"}>
                      {org.canal === "AR" ? "AR" : "Inbound"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7"
                        onClick={() => startEdit(org)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-destructive hover:text-destructive"
                        onClick={() => setDeleteId(org.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      {/* Create Dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nova Organização</DialogTitle>
            <DialogDescription>
              Preencha os dados da nova organização.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Organização ID (UUID)</Label>
              <Input
                placeholder="550e8400-e29b-41d4-a716-446655440000"
                value={form.organizacaoId}
                onChange={(e) => setForm({ ...form, organizacaoId: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Nome da Organização</Label>
              <Input
                placeholder="Empresa ABC"
                value={form.organizacao}
                onChange={(e) => setForm({ ...form, organizacao: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Tenant ID</Label>
                <Input
                  placeholder="1023"
                  value={form.tenantId}
                  onChange={(e) => setForm({ ...form, tenantId: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Código T</Label>
                <Input
                  placeholder="T00912"
                  value={form.codigoT}
                  onChange={(e) => setForm({ ...form, codigoT: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Canal</Label>
              <Select value={form.canal} onValueChange={(value: OrganizationChannel) => setForm({ ...form, canal: value })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="INBOUND">Inbound</SelectItem>
                  <SelectItem value="AR">AR</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setShowCreate(false); resetForm(); }}>
              Cancelar
            </Button>
            <Button
              onClick={handleCreate}
              disabled={!form.organizacaoId.trim() || !form.organizacao.trim()}
            >
              Criar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog open={!!editingId} onOpenChange={() => { setEditingId(null); resetForm(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar Organização</DialogTitle>
            <DialogDescription>
              Atualize os dados da organização.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Organização ID</Label>
              <Input value={form.organizacaoId} disabled className="bg-muted" />
            </div>
            <div className="space-y-2">
              <Label>Nome da Organização</Label>
              <Input
                value={form.organizacao}
                onChange={(e) => setForm({ ...form, organizacao: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Tenant ID</Label>
                <Input
                  value={form.tenantId}
                  onChange={(e) => setForm({ ...form, tenantId: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Código T</Label>
                <Input
                  value={form.codigoT}
                  onChange={(e) => setForm({ ...form, codigoT: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Canal</Label>
              <Select value={form.canal} onValueChange={(value: OrganizationChannel) => setForm({ ...form, canal: value })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="INBOUND">Inbound</SelectItem>
                  <SelectItem value="AR">AR</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setEditingId(null); resetForm(); }}>
              Cancelar
            </Button>
            <Button onClick={handleUpdate}>
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirmar Exclusão</DialogTitle>
            <DialogDescription>
              Tem certeza que deseja excluir esta organização? Esta ação não pode ser desfeita.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteId(null)}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteId && deleteMutation.mutate({ id: deleteId })}
            >
              Excluir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
