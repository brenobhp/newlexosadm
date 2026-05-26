import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Percent } from "lucide-react";

export default function Impostos() {
  const utils = trpc.useUtils();
  const { data: impostos, isLoading } = trpc.admin.impostos.list.useQuery();
  const createMutation = trpc.admin.impostos.create.useMutation({
    onSuccess: () => {
      utils.admin.impostos.list.invalidate();
      toast.success("Imposto criado com sucesso");
      setShowCreate(false);
      setNewNome("");
      setNewAliquota("");
    },
    onError: (err) => toast.error(err.message),
  });
  const updateMutation = trpc.admin.impostos.update.useMutation({
    onSuccess: () => {
      utils.admin.impostos.list.invalidate();
      toast.success("Imposto atualizado");
      setEditId(null);
    },
    onError: (err) => toast.error(err.message),
  });
  const deleteMutation = trpc.admin.impostos.delete.useMutation({
    onSuccess: () => {
      utils.admin.impostos.list.invalidate();
      toast.success("Imposto excluído");
    },
    onError: (err) => toast.error(err.message),
  });

  const [showCreate, setShowCreate] = useState(false);
  const [newNome, setNewNome] = useState("");
  const [newAliquota, setNewAliquota] = useState("");
  const [editId, setEditId] = useState<number | null>(null);
  const [editNome, setEditNome] = useState("");
  const [editAliquota, setEditAliquota] = useState("");

  const somaAliquotas = (impostos || [])
    .filter((i: any) => i.ativo === 1)
    .reduce((acc: number, i: any) => acc + Number(i.aliquota), 0);

  const handleCreate = () => {
    const aliq = parseFloat(newAliquota.replace(",", "."));
    if (!newNome.trim() || isNaN(aliq)) {
      toast.error("Preencha nome e alíquota válida");
      return;
    }
    createMutation.mutate({ nome: newNome.trim(), aliquota: aliq });
  };

  const handleUpdate = () => {
    if (!editId) return;
    const aliq = parseFloat(editAliquota.replace(",", "."));
    if (!editNome.trim() || isNaN(aliq)) {
      toast.error("Preencha nome e alíquota válida");
      return;
    }
    updateMutation.mutate({ id: editId, nome: editNome.trim(), aliquota: aliq });
  };

  const handleToggleAtivo = (id: number, currentAtivo: number) => {
    updateMutation.mutate({ id, ativo: currentAtivo !== 1 });
  };

  const handleDelete = (id: number, nome: string) => {
    if (confirm(`Excluir imposto "${nome}"?`)) {
      deleteMutation.mutate({ id });
    }
  };

  const openEdit = (imposto: any) => {
    setEditId(imposto.id);
    setEditNome(imposto.nome);
    setEditAliquota(String(imposto.aliquota).replace(".", ","));
  };

  return (
    <div className="container max-w-3xl py-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Impostos</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Parametrização de alíquotas para cálculo do faturamento líquido
          </p>
        </div>
        <Button onClick={() => setShowCreate(true)} size="sm">
          <Plus className="w-4 h-4 mr-1" /> Novo Imposto
        </Button>
      </div>

      <Card className="mb-6">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-base">Fórmula de Cálculo</CardTitle>
              <CardDescription className="mt-1">
                Faturamento Líquido = Faturamento Bruto × (1 − soma das alíquotas / 100)
              </CardDescription>
            </div>
            <Badge variant="secondary" className="text-base px-3 py-1">
              <Percent className="w-4 h-4 mr-1" />
              {somaAliquotas.toFixed(2).replace(".", ",")}%
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Fator multiplicador: <strong>{(1 - somaAliquotas / 100).toFixed(4).replace(".", ",")}</strong>
            {" "}— aplicado sobre o <code>val_total</code> de cada registro de faturamento.
          </p>
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="text-center py-8 text-muted-foreground">Carregando...</div>
      ) : (
        <div className="space-y-3">
          {(impostos || []).map((imposto: any) => (
            <Card key={imposto.id} className={imposto.ativo !== 1 ? "opacity-50" : ""}>
              <CardContent className="flex items-center justify-between py-4 px-5">
                <div className="flex items-center gap-4">
                  <Switch
                    checked={imposto.ativo === 1}
                    onCheckedChange={() => handleToggleAtivo(imposto.id, imposto.ativo)}
                  />
                  <div>
                    <p className="font-medium">{imposto.nome}</p>
                    <p className="text-sm text-muted-foreground">
                      Alíquota: {Number(imposto.aliquota).toFixed(2).replace(".", ",")}%
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="ghost" size="icon" onClick={() => openEdit(imposto)}>
                    <Pencil className="w-4 h-4" />
                  </Button>
                  <Button variant="ghost" size="icon" onClick={() => handleDelete(imposto.id, imposto.nome)}>
                    <Trash2 className="w-4 h-4 text-destructive" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Dialog Criar */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Novo Imposto</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <Label>Nome</Label>
              <Input
                value={newNome}
                onChange={(e) => setNewNome(e.target.value)}
                placeholder="Ex: PIS, COFINS..."
              />
            </div>
            <div>
              <Label>Alíquota (%)</Label>
              <Input
                value={newAliquota}
                onChange={(e) => setNewAliquota(e.target.value)}
                placeholder="Ex: 0,65"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreate(false)}>Cancelar</Button>
            <Button onClick={handleCreate} disabled={createMutation.isPending}>
              {createMutation.isPending ? "Criando..." : "Criar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Editar */}
      <Dialog open={editId !== null} onOpenChange={(open) => !open && setEditId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar Imposto</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <Label>Nome</Label>
              <Input
                value={editNome}
                onChange={(e) => setEditNome(e.target.value)}
              />
            </div>
            <div>
              <Label>Alíquota (%)</Label>
              <Input
                value={editAliquota}
                onChange={(e) => setEditAliquota(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditId(null)}>Cancelar</Button>
            <Button onClick={handleUpdate} disabled={updateMutation.isPending}>
              {updateMutation.isPending ? "Salvando..." : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
