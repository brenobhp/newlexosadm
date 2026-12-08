import { useMemo, useState } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import {
  canManageOrderPackages,
  formatOrderPackageOrders,
  getOrderPackageCoverage,
  parseOptionalOrderPackageOrders,
} from "@/lib/orderPackages";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { History, Loader2, Pencil, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";

export default function OrganizationOrderPackages({
  organizacaoId,
}: {
  organizacaoId: string;
}) {
  const { user } = useAuth();
  const canManage = canManageOrderPackages(user?.role);
  const utils = trpc.useUtils();
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState<number | undefined>();
  const [previousCursors, setPreviousCursors] = useState<
    Array<number | undefined>
  >([]);
  const [editing, setEditing] = useState<{
    text: string;
    fullText: string;
    expectedRevisionId: number | null;
  } | null>(null);
  const currentInput = useMemo(() => ({ organizacaoId }), [organizacaoId]);
  const historyInput = useMemo(
    () => ({ organizacaoId, cursor, limit: 20 }),
    [organizacaoId, cursor]
  );
  const current = trpc.orderPackages.current.useQuery(currentInput, {
    enabled: !!organizacaoId,
  });
  const history = trpc.orderPackages.history.useQuery(historyInput, {
    enabled: open && !!organizacaoId,
  });

  function resetPagination() {
    setCursor(undefined);
    setPreviousCursors([]);
  }

  const append = trpc.orderPackages.append.useMutation({
    onSuccess: result => {
      utils.orderPackages.current.setData(currentInput, result.current);
      void utils.orderPackages.current.invalidate(currentInput);
      void utils.orderPackages.history.invalidate({ organizacaoId });
      setEditing(null);
      resetPagination();
      toast.success(
        result.changed
          ? "Nova versão do pacote registrada."
          : "Mesmo valor: nenhuma nova versão foi criada."
      );
    },
    onError: () => {
      void utils.orderPackages.current.invalidate(currentInput);
      void utils.orderPackages.history.invalidate({ organizacaoId });
    },
  });
  const parsed = parseOptionalOrderPackageOrders(editing?.text ?? "");
  const parsedFull = parseOptionalOrderPackageOrders(editing?.fullText ?? "");
  const validationMessage = !parsed.valid
    ? `Coleta: ${parsed.message}`
    : !parsedFull.valid
      ? `Full: ${parsedFull.message}`
      : parsed.orders === null && parsedFull.orders === null
        ? "Informe ao menos um pacote: Coleta ou Full. Zero é um valor válido."
        : null;
  const currentOrders = current.data?.orders ?? null;
  const currentFullOrders = current.data?.fullOrders ?? null;
  const helpId = `order-package-help-${organizacaoId}`;

  function changeOpen(next: boolean) {
    if (append.isPending) return;
    setOpen(next);
    setEditing(null);
    append.reset();
    resetPagination();
  }

  function startEditing() {
    if (!canManage || current.isPending || current.isError) return;
    setEditing({
      text: currentOrders === null ? "" : String(currentOrders),
      fullText: currentFullOrders === null ? "" : String(currentFullOrders),
      expectedRevisionId: current.data?.id ?? null,
    });
    append.reset();
  }

  return (
    <div>
      <p className="text-[9px] text-muted-foreground uppercase tracking-wider">
        Pedidos inclusos no plano
      </p>
      {current.isPending ? (
        <Skeleton className="mt-1 h-4 w-28" />
      ) : current.isError ? (
        <div className="mt-1 space-y-1" role="alert">
          <p className="text-xs text-destructive">
            Não foi possível carregar o pacote.
          </p>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-1 text-xs"
            onClick={() => void current.refetch()}
            disabled={current.isFetching}
          >
            <RefreshCw
              className={`mr-1 h-3 w-3 ${current.isFetching ? "animate-spin" : ""}`}
            />{" "}
            Tentar novamente
          </Button>
        </div>
      ) : (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <button
              type="button"
              onClick={() => changeOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-sm text-xs font-medium tabular-nums text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Ver histórico de pacotes de pedidos"
            >
              Coleta: {formatOrderPackageOrders(currentOrders)}
              <History className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => changeOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-sm text-xs font-medium tabular-nums text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Ver histórico de pacotes de pedidos Full"
            >
              Full: {formatOrderPackageOrders(currentFullOrders)}
              <History className="h-3 w-3" />
            </button>
          </div>
          <p className="text-[10px] text-muted-foreground">
            {getOrderPackageCoverage(currentOrders, currentFullOrders)}
          </p>
        </div>
      )}

      <Dialog open={open} onOpenChange={changeOpen}>
        <DialogContent className="sm:max-w-4xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Pacotes de pedidos</DialogTitle>
            <DialogDescription>
              Histórico por organização, somente com adição de versões.
              Alterações preservam os registros anteriores; não definem vigência
              retroativa.
            </DialogDescription>
          </DialogHeader>
          <p className="text-xs text-muted-foreground break-all">
            Organização ID: <span className="font-mono">{organizacaoId}</span>
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/30 p-3">
            <div className="text-sm">
              <p>
                Coleta:{" "}
                <strong className="tabular-nums">
                  {formatOrderPackageOrders(currentOrders)}
                </strong>
                {" · "}Full:{" "}
                <strong className="tabular-nums">
                  {formatOrderPackageOrders(currentFullOrders)}
                </strong>
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {getOrderPackageCoverage(currentOrders, currentFullOrders)}
              </p>
            </div>
            {canManage && !editing && (
              <Button
                variant="outline"
                size="sm"
                onClick={startEditing}
                disabled={
                  current.isPending || current.isError || current.isFetching
                }
              >
                {current.data ? (
                  <Pencil className="mr-1.5 h-3.5 w-3.5" />
                ) : (
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                )}
                {current.data ? "Editar pacote" : "Adicionar pacote"}
              </Button>
            )}
          </div>
          {current.isError && (
            <div
              className="flex flex-wrap items-center gap-2 text-xs text-destructive"
              role="alert"
            >
              Não foi possível atualizar o pacote atual.
              <Button
                variant="outline"
                size="sm"
                onClick={() => void current.refetch()}
                disabled={current.isFetching}
              >
                Tentar novamente
              </Button>
            </div>
          )}
          {canManage && editing && (
            <form
              className="space-y-2 rounded-md border p-3"
              onSubmit={event => {
                event.preventDefault();
                if (
                  !canManage ||
                  !parsed.valid ||
                  !parsedFull.valid ||
                  validationMessage ||
                  append.isPending ||
                  append.isError
                )
                  return;
                append.mutate({
                  organizacaoId,
                  orders: parsed.orders,
                  fullOrders: parsedFull.orders,
                  expectedRevisionId: editing.expectedRevisionId,
                });
              }}
            >
              <div className="flex flex-wrap items-start gap-2">
                <div className="space-y-1">
                  <Label
                    htmlFor={`order-package-${organizacaoId}`}
                    className="text-xs"
                  >
                    Pacote de pedidos Coleta
                  </Label>
                  <Input
                    id={`order-package-${organizacaoId}`}
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={editing.text}
                    onChange={event =>
                      setEditing({ ...editing, text: event.target.value })
                    }
                    className="h-8 w-44 text-xs"
                    placeholder="Vazio = sem pacote"
                    disabled={append.isPending}
                    aria-invalid={!parsed.valid}
                    aria-describedby={helpId}
                  />
                </div>
                <div className="space-y-1">
                  <Label
                    htmlFor={`order-package-full-${organizacaoId}`}
                    className="text-xs"
                  >
                    Pacote de pedidos Full
                  </Label>
                  <Input
                    id={`order-package-full-${organizacaoId}`}
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={editing.fullText}
                    onChange={event =>
                      setEditing({ ...editing, fullText: event.target.value })
                    }
                    className="h-8 w-44 text-xs"
                    placeholder="Vazio = sem pacote"
                    disabled={append.isPending}
                    aria-invalid={!parsedFull.valid}
                    aria-describedby={helpId}
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  size="sm"
                  disabled={
                    !!validationMessage || append.isPending || append.isError
                  }
                >
                  {append.isPending && (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  )}
                  Adicionar versão
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={append.isPending}
                  onClick={() => {
                    setEditing(null);
                    append.reset();
                  }}
                >
                  Cancelar
                </Button>
              </div>
              <p
                id={helpId}
                className={`text-xs ${validationMessage ? "text-destructive" : "text-muted-foreground"}`}
              >
                {validationMessage ??
                  "Cada campo aceita vazio ou inteiro de 0 a 2147483647. Milhar como 1.000 é aceito. Informe ao menos um pacote; repetir ambos os valores não cria histórico."}
              </p>
              {parsed.valid && parsedFull.valid && !validationMessage && (
                <p className="text-xs text-muted-foreground">
                  {getOrderPackageCoverage(parsed.orders, parsedFull.orders)}
                </p>
              )}
              {append.isError && (
                <div className="space-y-2 text-xs" role="alert">
                  <p className="text-destructive">
                    {append.error.message ||
                      "Não foi possível adicionar a versão."}
                  </p>
                  <p className="text-muted-foreground">
                    Recarregue e revise o pacote atual antes de tentar
                    novamente. Outra pessoa pode ter registrado uma versão.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={current.isFetching}
                    onClick={async () => {
                      const refreshed = await current.refetch();
                      if (!refreshed.isError) {
                        setEditing(null);
                        append.reset();
                        resetPagination();
                        void history.refetch();
                      }
                    }}
                  >
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Recarregar
                    pacote
                  </Button>
                </div>
              )}
            </form>
          )}
          <div className="space-y-2">
            <h3 className="text-sm font-medium">Histórico de versões</h3>
            {history.isPending ? (
              <div
                role="status"
                className="flex items-center gap-2 py-6 text-xs text-muted-foreground"
              >
                <Loader2 className="h-4 w-4 animate-spin" /> Carregando
                histórico...
              </div>
            ) : history.isError ? (
              <div
                role="alert"
                className="space-y-2 rounded-md border p-3 text-xs"
              >
                <p className="text-destructive">
                  {history.error.message ||
                    "Não foi possível carregar o histórico."}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void history.refetch()}
                  disabled={history.isFetching}
                >
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Tentar novamente
                </Button>
              </div>
            ) : !history.data?.items.length ? (
              <p className="rounded-md border p-4 text-xs text-muted-foreground">
                Nenhuma versão cadastrada.
              </p>
            ) : (
              <div className="rounded-md border overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs">
                        Data e hora (local)
                      </TableHead>
                      <TableHead className="text-xs">Usuário</TableHead>
                      <TableHead className="text-xs">
                        Coleta: antes → depois
                      </TableHead>
                      <TableHead className="text-xs">
                        Full: antes → depois
                      </TableHead>
                      <TableHead className="text-xs">Origem</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {history.data.items.map(record => (
                      <TableRow key={record.id}>
                        <TableCell className="text-xs tabular-nums">
                          {new Date(record.createdAt).toLocaleString("pt-BR")}
                        </TableCell>
                        <TableCell className="text-xs">
                          <p>
                            {record.actorName ||
                              `Usuário #${record.actorUserId}`}
                          </p>
                          {record.actorEmail && (
                            <p className="text-[10px] text-muted-foreground">
                              {record.actorEmail}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="text-xs tabular-nums">
                          {formatOrderPackageOrders(record.previousOrders)} →{" "}
                          <strong>
                            {formatOrderPackageOrders(record.orders)}
                          </strong>
                        </TableCell>
                        <TableCell className="text-xs tabular-nums">
                          {formatOrderPackageOrders(record.previousFullOrders)}{" "}
                          →{" "}
                          <strong>
                            {formatOrderPackageOrders(record.fullOrders)}
                          </strong>
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary" className="text-[10px]">
                            {record.source === "import"
                              ? "Importação"
                              : "Manual"}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>Página {previousCursors.length + 1} · até 20 versões</span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={
                    !previousCursors.length ||
                    history.isFetching ||
                    append.isPending
                  }
                  onClick={() => {
                    setCursor(previousCursors[previousCursors.length - 1]);
                    setPreviousCursors(previousCursors.slice(0, -1));
                  }}
                >
                  Anterior
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={
                    history.data?.nextCursor == null ||
                    history.isError ||
                    history.isFetching ||
                    append.isPending
                  }
                  onClick={() => {
                    if (history.data?.nextCursor == null) return;
                    setPreviousCursors([...previousCursors, cursor]);
                    setCursor(history.data.nextCursor);
                  }}
                >
                  Próxima
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
