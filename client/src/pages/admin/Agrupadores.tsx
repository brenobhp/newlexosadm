import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { Lock, Pencil, Trash2, Plus } from "lucide-react";
import { toast } from "sonner";

export default function AdminAgrupadores() {
  const { data: agrupadores, isLoading, refetch } = trpc.agrupadores.list.useQuery();
  const createMutation = trpc.agrupadores.create.useMutation({
    onSuccess: () => {
      refetch();
      toast.success("Agrupador criado com sucesso");
      setShowCreate(false);
      setNewName("");
    },
    onError: (err) => toast.error(err.message),
  });
  const updateMutation = trpc.agrupadores.update.useMutation({
    onSuccess: () => {
      refetch();
      toast.success("Agrupador atualizado");
      setEditingId(null);
      setEditName("");
    },
    onError: (err) => toast.error(err.message),
  });
  const deleteMutation = trpc.agrupadores.delete.useMutation({
    onSuccess: () => {
      refetch();
      toast.success("Agrupador excluído");
      setDeleteId(null);
    },
    onError: (err) => toast.error(err.message),
  });

  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const handleCreate = () => {
    if (!newName.trim()) return;
    createMutation.mutate({ nome: newName.trim() });
  };

  const handleUpdate = () => {
    if (!editingId || !editName.trim()) return;
    updateMutation.mutate({ id: editingId, nome: editName.trim() });
  };

  const handleDelete = () => {
    if (!deleteId) return;
    deleteMutation.mutate({ id: deleteId });
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Gestão de Agrupadores</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Gerencie os agrupadores de produtos e contratos
          </p>
        </div>
        <Button onClick={() => setShowCreate(true)} size="sm">
          <Plus className="h-4 w-4 mr-2" />
          Novo Agrupador
        </Button>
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
                <TableHead className="text-xs font-medium">Nome</TableHead>
                <TableHead className="text-xs font-medium">Tipo</TableHead>
                <TableHead className="text-xs font-medium text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {agrupadores?.map((ag: any) => (
                <TableRow key={ag.id} className="hover:bg-accent/30">
                  <TableCell className="font-medium text-sm">
                    <div className="flex items-center gap-2">
                      {ag.protegido && <Lock className="h-3.5 w-3.5 text-amber-500" />}
                      {editingId === ag.id ? (
                        <Input
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="h-8 w-60"
                          onKeyDown={(e) => e.key === "Enter" && handleUpdate()}
                        />
                      ) : (
                        ag.nome
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    {ag.protegido ? (
                      <Badge
                        variant="outline"
                        className="text-[10px] border-amber-300 text-amber-600"
                      >
                        Protegido
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="text-[10px]">
                        Editável
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {!ag.protegido && (
                      <div className="flex items-center justify-end gap-1">
                        {editingId === ag.id ? (
                          <>
                            <Button size="sm" variant="default" onClick={handleUpdate} className="h-7 text-xs">
                              Salvar
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setEditingId(null)}
                              className="h-7 text-xs"
                            >
                              Cancelar
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              onClick={() => {
                                setEditingId(ag.id);
                                setEditName(ag.nome);
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 text-destructive hover:text-destructive"
                              onClick={() => setDeleteId(ag.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    )}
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
            <DialogTitle>Novo Agrupador</DialogTitle>
            <DialogDescription>
              Informe o nome do novo agrupador. O nome deve ser único.
            </DialogDescription>
          </DialogHeader>
          <Input
            placeholder="Nome do agrupador"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleCreate()}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreate(false)}>
              Cancelar
            </Button>
            <Button onClick={handleCreate} disabled={!newName.trim()}>
              Criar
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
              Tem certeza que deseja excluir este agrupador? Esta ação não pode ser desfeita.
              Agrupadores vinculados a tipos contrato ativos não podem ser excluídos.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteId(null)}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={handleDelete}>
              Excluir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
