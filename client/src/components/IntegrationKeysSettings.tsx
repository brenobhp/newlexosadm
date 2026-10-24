import { useCallback, useMemo, useState } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { trpc } from "@/lib/trpc";
import {
  INTEGRATION_SCOPES,
  INTEGRATION_SCOPE_LABELS,
  type IntegrationKeyMetadata,
  type IntegrationScope,
} from "@shared/integrationScopes";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";

type CreatedIntegrationKey = {
  id: number;
  name: string;
  token: string;
  tokenHint: string;
  scopes: IntegrationScope[];
  createdAt: number;
};

function formatDate(value: number | null) {
  if (!value) return "Nunca";

  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}

function KeyStatus({
  integrationKey,
}: {
  integrationKey: IntegrationKeyMetadata;
}) {
  if (integrationKey.revokedAt) {
    return (
      <div className="space-y-1">
        <Badge variant="secondary">Revogada</Badge>
        <p className="text-xs text-muted-foreground">
          {formatDate(integrationKey.revokedAt)}
        </p>
      </div>
    );
  }

  return <Badge className="bg-emerald-600 hover:bg-emerald-600">Ativa</Badge>;
}

export default function IntegrationKeysSettings() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const utils = trpc.useUtils();

  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [name, setName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<IntegrationScope[]>([]);
  const [createdKey, setCreatedKey] = useState<CreatedIntegrationKey | null>(
    null
  );
  const [revokeTarget, setRevokeTarget] =
    useState<IntegrationKeyMetadata | null>(null);

  const listQuery = trpc.integrationKeys.list.useQuery(undefined, {
    enabled: isAdmin,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const revokeMutation = trpc.integrationKeys.revoke.useMutation({
    retry: false,
    onSuccess: async () => {
      setRevokeTarget(null);
      await utils.integrationKeys.list.invalidate();
    },
    onError: () => {
      // A mensagem do backend não é mostrada para evitar qualquer exposição acidental de credenciais.
    },
  });

  const createMutation = trpc.integrationKeys.create.useMutation({
    retry: false,
    gcTime: 0,
    onSuccess: async result => {
      setCreatedKey(result);
      setName("");
      setSelectedScopes([]);
      await utils.integrationKeys.list.invalidate();
    },
    onError: () => {
      // Erros são apresentados de forma genérica; nunca renderizar payloads da mutation.
    },
  });

  const apiBase = useMemo(() => `${window.location.origin}/api`, []);
  const curlExample = useMemo(
    () => `export BASE_API="${apiBase}"
export INTEGRATION_KEY="SUA_CHAVE"
curl --fail-with-body \\
  -H "Authorization: Bearer $INTEGRATION_KEY" \\
  "$BASE_API/totvs-extension/session-status"`,
    [apiBase]
  );

  const hasValidName = name.trim().length >= 1 && name.trim().length <= 80;
  const canCreate =
    hasValidName && selectedScopes.length > 0 && !createMutation.isPending;

  const closeCreateDialog = useCallback(() => {
    setIsCreateDialogOpen(false);
    setName("");
    setSelectedScopes([]);
    setCreatedKey(null);
    createMutation.reset();
  }, [createMutation]);

  const handleCreateDialogOpenChange = (open: boolean) => {
    if (open) {
      setIsCreateDialogOpen(true);
      return;
    }

    if (createMutation.isPending) return;
    closeCreateDialog();
  };

  const toggleScope = (scope: IntegrationScope, checked: boolean) => {
    setSelectedScopes(current => {
      if (checked)
        return current.includes(scope) ? current : [...current, scope];
      return current.filter(currentScope => currentScope !== scope);
    });
  };

  const handleCreate = () => {
    const normalizedName = name.trim();
    if (!normalizedName || selectedScopes.length === 0) return;

    createMutation.mutate({ name: normalizedName, scopes: selectedScopes });
  };

  const copyCreatedToken = async () => {
    if (!createdKey) return;

    try {
      await navigator.clipboard.writeText(createdKey.token);
      toast.success("Chave copiada. Guarde-a no backend da integração.");
    } catch {
      toast.error(
        "Não foi possível copiar. Copie a chave manualmente antes de fechar."
      );
    }
  };

  // Defense in depth: tab is also hidden by its parent, and no API query runs for non-admins.
  if (!isAdmin) return null;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-lg">
              <KeyRound className="size-5" />
              Chaves de integração
            </CardTitle>
            <CardDescription>
              Crie uma chave com somente permissões necessárias para uma
              integração de importação.
            </CardDescription>
          </div>
          <Button onClick={() => setIsCreateDialogOpen(true)}>
            <Plus className="mr-2 size-4" />
            Criar chave
          </Button>
        </CardHeader>
        <CardContent>
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-100">
            <div className="flex gap-3">
              <ShieldAlert
                className="mt-0.5 size-5 shrink-0"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <p className="font-medium">
                  Escopo limitado e sem expiração automática
                </p>
                <p>
                  Esta credencial não expira automaticamente. Revogue-a quando
                  não for mais utilizada. Ela só permite APIs de importação de
                  Clientes, Contratos, Faturamento e Contatos/unidades.
                </p>
                <p>
                  Não habilita Receita, GMV ou Organizações via API, nem libera
                  meses. Ter perfil administrativo para gerar a chave não amplia
                  as permissões dela.
                </p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Chaves criadas</CardTitle>
          <CardDescription>
            O segredo completo não é exibido nesta lista.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {listQuery.isLoading ? (
            <div
              className="flex items-center gap-2 py-8 text-sm text-muted-foreground"
              role="status"
            >
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Carregando chaves…
            </div>
          ) : listQuery.isError ? (
            <div
              className="flex flex-col items-start gap-3 rounded-md border border-destructive/30 bg-destructive/5 p-4"
              role="alert"
            >
              <p className="text-sm text-destructive">
                Não foi possível carregar as chaves de integração.
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => listQuery.refetch()}
                disabled={listQuery.isFetching}
              >
                {listQuery.isFetching ? (
                  <Loader2 className="mr-2 size-4 animate-spin" />
                ) : (
                  <RefreshCw className="mr-2 size-4" />
                )}
                Tentar novamente
              </Button>
            </div>
          ) : !listQuery.data?.length ? (
            <div className="rounded-md border border-dashed p-8 text-center">
              <KeyRound
                className="mx-auto mb-3 size-7 text-muted-foreground"
                aria-hidden="true"
              />
              <p className="font-medium">Nenhuma chave criada</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Crie uma chave somente quando houver uma integração a
                configurar.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table className="min-w-[900px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Nome / prefixo</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Escopos</TableHead>
                    <TableHead>Criada</TableHead>
                    <TableHead>Último uso</TableHead>
                    <TableHead className="w-[112px] text-right">
                      Ações
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {listQuery.data.map(integrationKey => (
                    <TableRow key={integrationKey.id}>
                      <TableCell>
                        <p className="font-medium">{integrationKey.name}</p>
                        <p className="font-mono text-xs text-muted-foreground">
                          {integrationKey.tokenHint}
                        </p>
                      </TableCell>
                      <TableCell>
                        <KeyStatus integrationKey={integrationKey} />
                      </TableCell>
                      <TableCell>
                        <div className="flex max-w-[250px] flex-wrap gap-1">
                          {integrationKey.scopes.map(scope => (
                            <Badge
                              key={scope}
                              variant="outline"
                              className="font-normal"
                            >
                              {INTEGRATION_SCOPE_LABELS[scope]}
                            </Badge>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell>
                        <p className="text-sm">
                          {formatDate(integrationKey.createdAt)}
                        </p>
                        {integrationKey.createdByName && (
                          <p className="text-xs text-muted-foreground">
                            {integrationKey.createdByName}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {formatDate(integrationKey.lastUsedAt)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          disabled={
                            Boolean(integrationKey.revokedAt) ||
                            revokeMutation.isPending
                          }
                          onClick={() => setRevokeTarget(integrationKey)}
                        >
                          Revogar
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Referência de uso</CardTitle>
          <CardDescription>
            Valide a credencial com uma consulta que não grava dados.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>
            Base da API:{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono">
              {apiBase}
            </code>
          </p>
          <p>
            Cabeçalho esperado:{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono">
              Authorization: Bearer SUA_CHAVE
            </code>
          </p>
          <p className="text-muted-foreground">
            Guarde a chave apenas no backend da integração. O teste abaixo
            verifica autenticação e permissões sem iniciar uma importação.
          </p>
          <p className="text-muted-foreground">
            Para importar, use <code className="font-mono">create-job</code>,
            depois <code className="font-mono">receive-results</code> (ou{" "}
            <code className="font-mono">receive-batch</code> para contatos) e{" "}
            <code className="font-mono">complete-job</code>, sempre com o mesmo{" "}
            <code className="font-mono">jobId</code>. Cada chave acessa somente
            as importações que criou. Os formatos dos dados continuam os mesmos.
          </p>
          <p className="text-muted-foreground">
            Use um <code className="font-mono">jobId</code> único por importação,
            com até 50 caracteres (letras, números, hífen ou sublinhado). A chave
            não é um token do Empodera. O endpoint de geração de token da extensão
            continua emitindo credenciais temporárias de 24 horas.
          </p>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow><TableHead>Dados</TableHead><TableHead>Prefixo após /api</TableHead><TableHead>Envio</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {[
                  ["Clientes", "clientes-extension", "receive-results"],
                  ["Contratos", "contratos-extension", "receive-results"],
                  ["Faturamento", "totvs-extension", "receive-results"],
                  ["Contatos / unidades TOTVS", "contatos-extension", "receive-batch"],
                ].map(([label, prefix, receiver]) => (
                  <TableRow key={prefix}>
                    <TableCell>{label}</TableCell>
                    <TableCell className="font-mono text-xs">/{prefix}</TableCell>
                    <TableCell className="font-mono text-xs">POST /{receiver}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <pre className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs leading-5">
            <code>{curlExample}</code>
          </pre>
        </CardContent>
      </Card>

      <Dialog
        open={isCreateDialogOpen}
        onOpenChange={handleCreateDialogOpenChange}
      >
        <DialogContent
          className="sm:max-w-xl"
          showCloseButton={!createMutation.isPending}
        >
          {createdKey ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <CheckCircle2 className="size-5 text-emerald-600" /> Chave
                  criada
                </DialogTitle>
                <DialogDescription>
                  Copie e guarde esta chave agora. Por segurança, ela não será
                  exibida novamente.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                <Label htmlFor="created-integration-token">Chave secreta</Label>
                <div className="flex gap-2">
                  <Input
                    id="created-integration-token"
                    value={createdKey.token}
                    readOnly
                    className="font-mono text-xs"
                    aria-describedby="created-token-help"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={copyCreatedToken}
                  >
                    <Copy className="mr-2 size-4" />
                    Copiar
                  </Button>
                </div>
                <p
                  id="created-token-help"
                  className="text-sm text-muted-foreground"
                >
                  Salve-a no backend da integração. Fechar esta janela remove o
                  segredo desta sessão.
                </p>
              </div>
              <DialogFooter>
                <Button onClick={closeCreateDialog}>
                  Concluir e remover segredo
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>Criar chave de integração</DialogTitle>
                <DialogDescription>
                  Selecione somente os escopos que a integração precisa.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="integration-key-name">Nome da chave</Label>
                  <Input
                    id="integration-key-name"
                    value={name}
                    maxLength={80}
                    onChange={event => setName(event.target.value)}
                    placeholder="Ex.: Importador TOTVS produção"
                    aria-describedby="integration-key-name-help"
                    autoFocus
                  />
                  <p
                    id="integration-key-name-help"
                    className="text-xs text-muted-foreground"
                  >
                    De 1 a 80 caracteres.
                  </p>
                </div>
                <fieldset className="space-y-3">
                  <legend className="text-sm font-medium">
                    Permissões de importação
                  </legend>
                  <p className="text-xs text-muted-foreground">
                    Nenhuma permissão vem selecionada por padrão.
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {INTEGRATION_SCOPES.map(scope => {
                      const checkboxId = `integration-scope-${scope}`;
                      return (
                        <label
                          key={scope}
                          htmlFor={checkboxId}
                          className="flex cursor-pointer items-center gap-3 rounded-md border p-3 text-sm hover:bg-muted/50"
                        >
                          <Checkbox
                            id={checkboxId}
                            checked={selectedScopes.includes(scope)}
                            onCheckedChange={checked =>
                              toggleScope(scope, checked === true)
                            }
                          />
                          {INTEGRATION_SCOPE_LABELS[scope]}
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
                {createMutation.isError && (
                  <p
                    className="flex items-center gap-2 text-sm text-destructive"
                    role="alert"
                  >
                    <AlertTriangle className="size-4" />
                    Não foi possível criar a chave. Revise os dados e tente
                    novamente.
                  </p>
                )}
              </div>
              <DialogFooter>
                <Button
                  variant="outline"
                  onClick={closeCreateDialog}
                  disabled={createMutation.isPending}
                >
                  Cancelar
                </Button>
                <Button onClick={handleCreate} disabled={!canCreate}>
                  {createMutation.isPending && (
                    <Loader2 className="mr-2 size-4 animate-spin" />
                  )}
                  Criar chave
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(revokeTarget)}
        onOpenChange={open => {
          if (!open && !revokeMutation.isPending) setRevokeTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revogar chave de integração?</AlertDialogTitle>
            <AlertDialogDescription>
              A chave{" "}
              <strong className="text-foreground">{revokeTarget?.name}</strong>{" "}
              será revogada imediatamente. Isso bloqueia próximas chamadas da
              API, sem apagar dados já importados. Não é possível reativar esta
              chave; se necessário, crie outra.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {revokeMutation.isError && (
            <p className="text-sm text-destructive" role="alert">
              Não foi possível revogar a chave. Tente novamente.
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revokeMutation.isPending}>
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={revokeMutation.isPending}
              onClick={event => {
                event.preventDefault();
                if (revokeTarget)
                  revokeMutation.mutate({ id: revokeTarget.id });
              }}
            >
              {revokeMutation.isPending && (
                <Loader2 className="mr-2 size-4 animate-spin" />
              )}
              Revogar chave
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
