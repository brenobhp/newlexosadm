import { trpc } from "@/lib/trpc";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Users, Shield, User, Plus, Trash2, Link2, Copy } from "lucide-react";
import { toast } from "sonner";
import { useState } from "react";

type UserRole = "admin" | "contract_admin" | "user" | "viewer";

export default function AdminUsuarios() {
  const utils = trpc.useUtils();
  const { data: users, isLoading, refetch } = trpc.admin.users.list.useQuery();
  const [showCreate, setShowCreate] = useState(false);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [form, setForm] = useState({ name: "", email: "", role: "user" as UserRole });

  const updateRole = trpc.admin.users.updateRole.useMutation({
    onSuccess: () => {
      refetch();
      void utils.auth.me.invalidate();
      toast.success("Perfil atualizado com sucesso");
    },
    onError: (err) => {
      toast.error(err.message || "Erro ao atualizar perfil");
    },
  });

  const createMutation = trpc.admin.users.create.useMutation({
    onSuccess: () => {
      refetch();
      setShowCreate(false);
      setForm({ name: "", email: "", role: "user" });
      toast.success("Usuário cadastrado com sucesso");
    },
    onError: (err) => {
      toast.error(err.message || "Erro ao cadastrar usuário");
    },
  });

  const deleteMutation = trpc.admin.users.delete.useMutation({
    onSuccess: () => {
      refetch();
      setDeleteId(null);
      toast.success("Usuário removido com sucesso");
    },
    onError: (err) => {
      toast.error(err.message || "Erro ao remover usuário");
    },
  });

  const handleRoleChange = (userId: number, role: UserRole) => {
    updateRole.mutate({ userId, role });
  };

  const handleCreate = () => {
    if (!form.name.trim() || !form.email.trim()) {
      toast.error("Nome e email são obrigatórios");
      return;
    }
    createMutation.mutate(form);
  };

  const handleDelete = () => {
    if (deleteId) {
      deleteMutation.mutate({ userId: deleteId });
    }
  };

  const userToDelete = users?.find((u: any) => u.id === deleteId);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Gestão de Usuários</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Gerencie os usuários e seus perfis de acesso
          </p>
        </div>
        <div className="flex items-center gap-3">
          {users && (
            <Badge variant="secondary" className="text-xs font-normal">
              {users.length} {users.length === 1 ? "usuário" : "usuários"}
            </Badge>
          )}
          <Button size="sm" onClick={() => setShowCreate(true)}>
            <Plus className="h-4 w-4 mr-1" />
            Novo Usuário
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
                <TableHead className="text-xs font-medium">Nome</TableHead>
                <TableHead className="text-xs font-medium">E-mail</TableHead>
                <TableHead className="text-xs font-medium">Perfil</TableHead>
                <TableHead className="text-xs font-medium">Status</TableHead>
                <TableHead className="text-xs font-medium">Último acesso</TableHead>
                <TableHead className="text-xs font-medium text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users?.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-12 text-muted-foreground">
                    Nenhum usuário cadastrado
                  </TableCell>
                </TableRow>
              )}
              {users?.map((user: any) => {
                const isPending = user.openId?.startsWith("pending_");
                return (
                  <TableRow key={user.id} className="hover:bg-accent/30">
                    <TableCell className="font-medium text-sm">
                      <div className="flex items-center gap-2">
                        {user.role === "admin" ? (
                          <Shield className="h-4 w-4 text-amber-500" />
                        ) : user.role === "contract_admin" ? (
                          <Shield className="h-4 w-4 text-teal-500" />
                        ) : user.role === "viewer" ? (
                          <User className="h-4 w-4 text-blue-400" />
                        ) : (
                          <User className="h-4 w-4 text-muted-foreground" />
                        )}
                        {user.name || "—"}
                      </div>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {user.email || "—"}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={user.role === "admin" ? "default" : "secondary"}
                        className={`text-[10px] ${
                          user.role === "admin"
                            ? "bg-amber-100 text-amber-700 hover:bg-amber-100"
                            : user.role === "contract_admin"
                            ? "bg-teal-100 text-teal-700 hover:bg-teal-100"
                            : user.role === "viewer"
                            ? "bg-blue-100 text-blue-700 hover:bg-blue-100"
                            : ""
                        }`}
                      >
                        {user.role === "admin" ? "Administrador" : user.role === "contract_admin" ? "Administrador de Contratos" : user.role === "viewer" ? "Visualizador" : "Usuário"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {isPending ? (
                        <Badge variant="outline" className="text-[10px] text-orange-600 border-orange-300">
                          Aguardando login
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] text-green-600 border-green-300">
                          Ativo
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {isPending
                        ? "—"
                        : user.lastSignedIn
                        ? new Date(user.lastSignedIn).toLocaleDateString("pt-BR", {
                            day: "2-digit",
                            month: "2-digit",
                            year: "numeric",
                          })
                        : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Select
                          value={user.role}
                          onValueChange={(value) =>
                            handleRoleChange(user.id, value as UserRole)
                          }
                        >
                          <SelectTrigger className="w-[220px] h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="admin">Administrador</SelectItem>
                            <SelectItem value="contract_admin">Administrador de Contratos</SelectItem>
                            <SelectItem value="user">Usuário</SelectItem>
                            <SelectItem value="viewer">Visualizador</SelectItem>
                          </SelectContent>
                        </Select>
                        {isPending && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-blue-600 hover:text-blue-700"
                            title="Copiar link de convite"
                            onClick={() => {
                              const oauthPortalUrl = import.meta.env.VITE_OAUTH_PORTAL_URL;
                              const appId = import.meta.env.VITE_APP_ID;
                              const redirectUri = `${window.location.origin}/api/oauth/callback`;
                              const state = btoa(redirectUri);
                              const url = new URL(`${oauthPortalUrl}/app-auth`);
                              url.searchParams.set("appId", appId);
                              url.searchParams.set("redirectUri", redirectUri);
                              url.searchParams.set("state", state);
                              url.searchParams.set("type", "signIn");
                              navigator.clipboard.writeText(url.toString());
                              toast.success("Link de convite copiado! Envie ao usuário para que ele faça login.");
                            }}
                          >
                            <Link2 className="h-4 w-4" />
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-destructive hover:text-destructive"
                          onClick={() => setDeleteId(user.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>

      {/* Dialog: Criar Usuário */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Novo Usuário</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="name">Nome</Label>
              <Input
                id="name"
                placeholder="Nome completo"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">E-mail</Label>
              <Input
                id="email"
                type="email"
                placeholder="email@exemplo.com"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="role">Perfil</Label>
              <Select
                value={form.role}
                onValueChange={(value) => setForm({ ...form, role: value as UserRole })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="user">Usuário</SelectItem>
                  <SelectItem value="admin">Administrador</SelectItem>
                  <SelectItem value="contract_admin">Administrador de Contratos</SelectItem>
                  <SelectItem value="viewer">Visualizador</SelectItem>
                </SelectContent>
              </Select>
              {form.role === "contract_admin" && <p className="text-xs text-muted-foreground">Acessos usuais de usuário, com edição e importação de pacotes de pedidos. Não permite administração geral nem outras importações.</p>}
            </div>
            <p className="text-xs text-muted-foreground">
              O usuário será pré-cadastrado. Após cadastrar, copie o link de convite (botão <Link2 className="inline h-3 w-3" />) e envie ao usuário.
              Quando ele fizer login com este email, o perfil já estará configurado automaticamente.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreate(false)}>
              Cancelar
            </Button>
            <Button onClick={handleCreate} disabled={createMutation.isPending}>
              {createMutation.isPending ? "Cadastrando..." : "Cadastrar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Confirmar Exclusão */}
      <Dialog open={deleteId !== null} onOpenChange={() => setDeleteId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirmar Exclusão</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground py-2">
            Tem certeza que deseja remover o usuário <strong>{userToDelete?.name || userToDelete?.email}</strong>?
            Esta ação não pode ser desfeita.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteId(null)}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deleteMutation.isPending}>
              {deleteMutation.isPending ? "Removendo..." : "Remover"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
