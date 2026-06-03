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
import { Pencil, Trash2, Package, Search, AlertTriangle, Plus } from "lucide-react";
import { toast } from "sonner";

export default function AdminPlanos() {
  const { data: planos, isLoading, refetch } = trpc.planos.list.useQuery();
  const updateMutation = trpc.planos.update.useMutation({
    onSuccess: () => {
      refetch();
      toast.success("Tipo contrato atualizado com sucesso");
      setEditingId(null);
      resetForm();
    },
    onError: (err) => toast.error(err.message),
  });
  const createMutation = trpc.planos.create.useMutation({
    onSuccess: () => {
      refetch();
      toast.success("Tipo contrato cadastrado com sucesso");
      setShowCreate(false);
      resetForm();
    },
    onError: (err) => toast.error(err.message),
  });
  const deleteMutation = trpc.planos.delete.useMutation({
    onSuccess: () => {
      refetch();
      toast.success("Tipo contrato excluído");
      setDeleteId(null);
    },
    onError: (err) => toast.error(err.message),
  });

  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [searchFilter, setSearchFilter] = useState("");
  const [form, setForm] = useState({
    codigoProduto: "",
    descricaoProduto: "",
    tipoContrato: "",
    agrupador: "",
    produto: "",
    plano: "",
    tipoReceita: "",
  });

  const resetForm = () => {
    setForm({ codigoProduto: "", descricaoProduto: "", tipoContrato: "", agrupador: "", produto: "", plano: "", tipoReceita: "" });
  };

  const startEdit = (plano: any) => {
    setEditingId(plano.codigoProduto);
    setForm({
      codigoProduto: plano.codigoProduto,
      descricaoProduto: plano.descricaoProduto || "",
      tipoContrato: plano.tipoContrato || "",
      agrupador: plano.agrupador || "",
      produto: plano.produto || "",
      plano: plano.plano || "",
      tipoReceita: plano.tipoReceita || "",
    });
  };

  const handleUpdate = () => {
    if (!editingId) return;
    updateMutation.mutate({
      codigoProduto: editingId,
      descricaoProduto: form.descricaoProduto || undefined,
      tipoContrato: form.tipoContrato || undefined,
      agrupador: form.agrupador || undefined,
      produto: form.produto || undefined,
      plano: form.plano || undefined,
      tipoReceita: form.tipoReceita || undefined,
    });
  };

  const handleCreate = () => {
    if (!form.codigoProduto.trim()) {
      toast.error("Código do produto é obrigatório");
      return;
    }
    createMutation.mutate({
      codigoProduto: form.codigoProduto.trim(),
      descricaoProduto: form.descricaoProduto || undefined,
      tipoContrato: form.tipoContrato || undefined,
      agrupador: form.agrupador || undefined,
      produto: form.produto || undefined,
      plano: form.plano || undefined,
      tipoReceita: form.tipoReceita || undefined,
    });
  };

  const filteredPlanos = planos?.filter((p: any) => {
    if (!searchFilter) return true;
    const q = searchFilter.toLowerCase();
    return (
      (p.codigoProduto || "").toLowerCase().includes(q) ||
      (p.descricaoProduto || "").toLowerCase().includes(q) ||
      (p.produto || "").toLowerCase().includes(q) ||
      (p.agrupador || "").toLowerCase().includes(q) ||
      (p.plano || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Gestão de Tipo Contrato</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Visualize, edite e cadastre os tipos de contrato no sistema
          </p>
        </div>
        <div className="flex items-center gap-2">
          {planos && (
            <Badge variant="secondary" className="text-xs font-normal">
              {planos.length} {planos.length === 1 ? "registro" : "registros"}
            </Badge>
          )}
          <Button size="sm" onClick={() => { resetForm(); setShowCreate(true); }}>
            <Plus className="h-4 w-4 mr-1" />
            Novo
          </Button>
        </div>
      </div>

      {/* Search */}
      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Buscar por código, descrição, produto, plano..."
          value={searchFilter}
          onChange={(e) => setSearchFilter(e.target.value)}
          className="pl-9 h-9"
        />
      </div>

      <div className="border rounded-lg bg-card overflow-hidden">
        {isLoading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="text-xs font-medium">Código Produto</TableHead>
                  <TableHead className="text-xs font-medium">Descrição</TableHead>
                  <TableHead className="text-xs font-medium">Tipo Contrato</TableHead>
                  <TableHead className="text-xs font-medium">Agrupador</TableHead>
                  <TableHead className="text-xs font-medium">Produto</TableHead>
                  <TableHead className="text-xs font-medium">Plano</TableHead>
                  <TableHead className="text-xs font-medium">Tipo Receita</TableHead>
                  <TableHead className="text-xs font-medium text-center">Contrato Pai</TableHead>
                  <TableHead className="text-xs font-medium text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredPlanos?.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={9} className="text-center py-12 text-muted-foreground">
                      <Package className="h-8 w-8 mx-auto mb-2 opacity-40" />
                      Nenhum tipo contrato encontrado
                    </TableCell>
                  </TableRow>
                )}
                {filteredPlanos?.map((plano: any) => (
                  <TableRow key={plano.codigoProduto} className="hover:bg-accent/30">
                    <TableCell className="font-mono text-xs text-muted-foreground max-w-[160px] truncate">
                      {plano.codigoProduto}
                    </TableCell>
                    <TableCell className="text-sm max-w-[200px] truncate">
                      {plano.descricaoProduto || "—"}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {plano.tipoContrato || "—"}
                    </TableCell>
                    <TableCell className="text-xs">
                      {plano.agrupador ? (
                        <Badge variant="secondary" className="text-[10px] font-normal">
                          {plano.agrupador}
                        </Badge>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="text-xs">
                      {plano.produto ? (
                        <Badge variant="outline" className="text-[10px] font-normal">
                          {plano.produto}
                        </Badge>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="text-xs">
                      {plano.plano ? (
                        <Badge variant="outline" className="text-[10px] font-normal bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800">
                          {plano.plano}
                        </Badge>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="text-xs">
                      {plano.tipoReceita ? (
                        <Badge variant="outline" className={`text-[10px] font-normal ${
                          plano.tipoReceita === 'Transacional' ? 'bg-orange-50 dark:bg-orange-950/30 border-orange-200 dark:border-orange-800' : 'bg-green-50 dark:bg-green-950/30 border-green-200 dark:border-green-800'
                        }`}>
                          {plano.tipoReceita}
                        </Badge>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="text-center">
                      {plano.contratoPai ? (
                        <Badge variant="secondary" className="text-[10px] font-normal bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800">
                          Pai
                        </Badge>
                      ) : (
                        "\u2014"
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          onClick={() => startEdit(plano)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-destructive hover:text-destructive"
                          onClick={() => setDeleteId(plano.codigoProduto)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      {/* Unregistered Products Section */}
      <UnregisteredProductsSection />

      {/* Create Dialog */}
      <Dialog open={showCreate} onOpenChange={() => { setShowCreate(false); resetForm(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Novo Tipo Contrato</DialogTitle>
            <DialogDescription>
              Cadastre um novo tipo de contrato no sistema
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Código do Produto *</Label>
              <Input
                value={form.codigoProduto}
                onChange={(e) => setForm({ ...form, codigoProduto: e.target.value })}
                placeholder="Ex: PROD-001"
              />
            </div>
            <div className="space-y-2">
              <Label>Descrição do Produto</Label>
              <Input
                value={form.descricaoProduto}
                onChange={(e) => setForm({ ...form, descricaoProduto: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Tipo de Contrato</Label>
              <Input
                value={form.tipoContrato}
                onChange={(e) => setForm({ ...form, tipoContrato: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Agrupador</Label>
                <Input
                  value={form.agrupador}
                  onChange={(e) => setForm({ ...form, agrupador: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Produto</Label>
                <Input
                  value={form.produto}
                  onChange={(e) => setForm({ ...form, produto: e.target.value })}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Plano</Label>
                <Input
                  value={form.plano}
                  onChange={(e) => setForm({ ...form, plano: e.target.value })}
                  placeholder="Ex: Business"
                />
              </div>
              <div className="space-y-2">
                <Label>Tipo Receita</Label>
                <Input
                  value={form.tipoReceita}
                  onChange={(e) => setForm({ ...form, tipoReceita: e.target.value })}
                  placeholder="Transacional ou Recorrente"
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setShowCreate(false); resetForm(); }}>
              Cancelar
            </Button>
            <Button onClick={handleCreate} disabled={createMutation.isPending}>
              Cadastrar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog open={!!editingId} onOpenChange={() => { setEditingId(null); resetForm(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar Tipo Contrato</DialogTitle>
            <DialogDescription>
              Atualize os dados. Código do produto: <span className="font-mono">{editingId}</span>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Descrição do Produto</Label>
              <Input
                value={form.descricaoProduto}
                onChange={(e) => setForm({ ...form, descricaoProduto: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Tipo de Contrato</Label>
              <Input
                value={form.tipoContrato}
                onChange={(e) => setForm({ ...form, tipoContrato: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Agrupador</Label>
                <Input
                  value={form.agrupador}
                  onChange={(e) => setForm({ ...form, agrupador: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Produto</Label>
                <Input
                  value={form.produto}
                  onChange={(e) => setForm({ ...form, produto: e.target.value })}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Plano</Label>
                <Input
                  value={form.plano}
                  onChange={(e) => setForm({ ...form, plano: e.target.value })}
                  placeholder="Ex: Business"
                />
              </div>
              <div className="space-y-2">
                <Label>Tipo Receita</Label>
                <Input
                  value={form.tipoReceita}
                  onChange={(e) => setForm({ ...form, tipoReceita: e.target.value })}
                  placeholder="Transacional ou Recorrente"
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setEditingId(null); resetForm(); }}>
              Cancelar
            </Button>
            <Button onClick={handleUpdate} disabled={updateMutation.isPending}>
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
              Tem certeza que deseja excluir este tipo contrato? Esta ação não pode ser desfeita.
              Tipos contrato vinculados a contratos não podem ser excluídos.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteId(null)}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteId && deleteMutation.mutate({ codigoProduto: deleteId })}
            >
              Excluir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function UnregisteredProductsSection() {
  const { data: unregistered, isLoading } = trpc.planos.unregistered.useQuery();

  if (isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-[200px] w-full" />
      </div>
    );
  }

  if (!unregistered || unregistered.length === 0) {
    return null;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <AlertTriangle className="h-5 w-5 text-amber-500" />
        <div>
          <h2 className="text-lg font-semibold">Produtos Não Cadastrados</h2>
          <p className="text-sm text-muted-foreground">
            Produtos referenciados em contratos que não possuem tipo contrato cadastrado
          </p>
        </div>
        <Badge variant="secondary" className="ml-auto text-xs font-normal">
          {unregistered.length} {unregistered.length === 1 ? "produto" : "produtos"}
        </Badge>
      </div>

      <div className="border rounded-lg bg-card overflow-hidden border-amber-200 dark:border-amber-900">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent bg-amber-50/50 dark:bg-amber-950/20">
                <TableHead className="text-xs font-medium">Código Produto</TableHead>
                <TableHead className="text-xs font-medium">Descrição</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {unregistered.map((item) => (
                <TableRow key={item.codigoProduto} className="hover:bg-accent/30">
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {item.codigoProduto}
                  </TableCell>
                  <TableCell className="text-sm">
                    {item.descricaoProduto || "—"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
}
