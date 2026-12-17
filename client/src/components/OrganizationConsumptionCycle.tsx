import { useId, useMemo, useState } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { canManageOrderPackages } from "@shared/orderPackages";
import { type Cycle } from "@shared/orderConsumptionCycle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Loader2, Pencil, RefreshCw } from "lucide-react";
import { toast } from "sonner";

type Draft = {
  organizacaoId: string;
  mode: "default" | "custom";
  startDay: string;
  endDay: string;
  expectedRevision: string | null;
};

function describe(cycle: Cycle): string {
  return `Dia ${cycle.startDay} a dia ${cycle.endDay}`;
}

export default function OrganizationConsumptionCycle({
  organizacaoId,
}: {
  organizacaoId: string;
}) {
  const { user } = useAuth();
  const canManage = canManageOrderPackages(user?.role);
  const id = useId();
  const normalizedId = organizacaoId.trim().toLowerCase();
  const input = useMemo(
    () => ({ organizacaoId: normalizedId }),
    [normalizedId]
  );
  const utils = trpc.useUtils();
  const current = trpc.orderConsumptionSettings.current.useQuery(input, {
    enabled: !!normalizedId,
    staleTime: 0,
  });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const editing = draft?.organizacaoId === normalizedId ? draft : null;
  const save = trpc.orderConsumptionSettings.save.useMutation({
    onSuccess: (result, variables) => {
      const savedInput = { organizacaoId: variables.organizacaoId };
      utils.orderConsumptionSettings.current.setData(savedInput, result);
      void utils.orderConsumptionSettings.current.invalidate(savedInput);
      void utils.excessOrders.report.invalidate();
      setDraft(previous =>
        previous?.organizacaoId === variables.organizacaoId ? null : previous
      );
      toast.success(
        result.isCustom
          ? "Ciclo personalizado salvo."
          : "Padrão do canal restaurado."
      );
    },
    onError: (_error, variables) => {
      void utils.orderConsumptionSettings.current.invalidate({
        organizacaoId: variables.organizacaoId,
      });
    },
  });
  const startDay = Number(editing?.startDay);
  const endDay = Number(editing?.endDay);
  const valid =
    !!editing &&
    (editing.mode === "default" ||
      (/^\d{1,2}$/.test(editing.startDay) &&
        /^\d{1,2}$/.test(editing.endDay) &&
        startDay >= 1 &&
        startDay <= 31 &&
        endDay >= 1 &&
        endDay <= 31));

  async function editCurrent() {
    if (!canManage || save.isPending || refreshing) return;
    const requestedId = normalizedId;
    setRefreshing(true);
    try {
      // Reread before editing as defaults can change when the canonical channel changes.
      const refreshed = await current.refetch();
      if (refreshed.isError || !refreshed.data) return;
      const data = refreshed.data;
      setDraft({
        organizacaoId: requestedId,
        mode: data.isCustom ? "custom" : "default",
        startDay: String(data.cycle.startDay),
        endDay: String(data.cycle.endDay),
        expectedRevision: data.expectedRevision,
      });
      save.reset();
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <section className="space-y-2" aria-label="Ciclo de consumo de pedidos">
      <p className="text-[9px] uppercase tracking-wider text-muted-foreground">
        Ciclo de consumo de pedidos
      </p>
      {current.isPending ? (
        <Skeleton className="h-4 w-36" />
      ) : current.isError || !current.data ? (
        <div className="space-y-1 text-xs" role="alert">
          <p className="text-destructive">
            {current.error?.message || "Não foi possível carregar o ciclo."}
          </p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 px-1 text-xs"
            disabled={current.isFetching}
            onClick={() => void current.refetch()}
          >
            <RefreshCw className="mr-1 h-3 w-3" /> Tentar novamente
          </Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <strong className="tabular-nums">
              {describe(current.data.cycle)}
            </strong>
            <Badge variant="secondary" className="text-[10px]">
              {current.data.isCustom
                ? "Personalizado"
                : `Padrão ${current.data.channel === "AR" ? "AR/TOTVS" : "Inbound"}`}
            </Badge>
            {canManage && !editing && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-1 text-xs"
                disabled={save.isPending || refreshing || current.isFetching}
                onClick={() => void editCurrent()}
              >
                {refreshing ? (
                  <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                ) : (
                  <Pencil className="mr-1 h-3 w-3" />
                )}
                Editar ciclo
              </Button>
            )}
          </div>
          <p className="text-[10px] text-muted-foreground">
            Uma configuração para todos os Códigos T desta organização. Dias 29,
            30 e 31 são limitados ao último dia real do mês.
          </p>
          {canManage && editing && (
            <form
              className="space-y-3 rounded-md border bg-muted/20 p-3"
              onSubmit={event => {
                event.preventDefault();
                if (
                  !valid ||
                  save.isPending ||
                  save.isError ||
                  refreshing ||
                  current.isFetching
                )
                  return;
                save.mutate({
                  organizacaoId: normalizedId,
                  expectedRevision: editing.expectedRevision,
                  cycle:
                    editing.mode === "default" ? null : { startDay, endDay },
                });
              }}
            >
              <fieldset
                className="space-y-2"
                disabled={save.isPending || refreshing || save.isError}
              >
                <legend className="mb-2 text-xs font-medium">
                  Configuração do ciclo
                </legend>
                <div className="flex flex-wrap gap-3 text-xs">
                  <label
                    className="flex cursor-pointer items-center gap-1.5"
                    htmlFor={`${id}-default`}
                  >
                    <input
                      id={`${id}-default`}
                      name={`${id}-mode`}
                      type="radio"
                      value="default"
                      checked={editing.mode === "default"}
                      onChange={() => setDraft({ ...editing, mode: "default" })}
                    />
                    Padrão do canal ({describe(current.data.defaultCycle)})
                  </label>
                  <label
                    className="flex cursor-pointer items-center gap-1.5"
                    htmlFor={`${id}-custom`}
                  >
                    <input
                      id={`${id}-custom`}
                      name={`${id}-mode`}
                      type="radio"
                      value="custom"
                      checked={editing.mode === "custom"}
                      onChange={() => setDraft({ ...editing, mode: "custom" })}
                    />
                    Personalizado
                  </label>
                </div>
                {editing.mode === "custom" && (
                  <div className="flex flex-wrap gap-3">
                    <div className="space-y-1">
                      <Label htmlFor={`${id}-start`} className="text-xs">
                        Dia inicial
                      </Label>
                      <Input
                        id={`${id}-start`}
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={31}
                        step={1}
                        required
                        value={editing.startDay}
                        className="h-8 w-24 text-xs"
                        aria-describedby={`${id}-help`}
                        aria-invalid={!valid}
                        onChange={event =>
                          setDraft({ ...editing, startDay: event.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`${id}-end`} className="text-xs">
                        Dia final
                      </Label>
                      <Input
                        id={`${id}-end`}
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={31}
                        step={1}
                        required
                        value={editing.endDay}
                        className="h-8 w-24 text-xs"
                        aria-describedby={`${id}-help`}
                        aria-invalid={!valid}
                        onChange={event =>
                          setDraft({ ...editing, endDay: event.target.value })
                        }
                      />
                    </div>
                  </div>
                )}
              </fieldset>
              <p
                id={`${id}-help`}
                className={`text-xs ${!valid ? "text-destructive" : "text-muted-foreground"}`}
              >
                {!valid
                  ? "Informe dias inteiros de 1 a 31."
                  : editing.mode === "default"
                    ? "Ao salvar, o ciclo seguirá o canal atual, inclusive se ele mudar. Você pode personalizá-lo novamente."
                    : "O ciclo personalizado prevalece sobre o padrão do canal. A alteração não gera cobrança."}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  size="sm"
                  disabled={
                    !valid ||
                    save.isPending ||
                    save.isError ||
                    refreshing ||
                    current.isFetching
                  }
                >
                  {save.isPending && (
                    <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                  )}
                  Salvar ciclo
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={save.isPending || refreshing}
                  onClick={() => {
                    setDraft(null);
                    save.reset();
                  }}
                >
                  Cancelar
                </Button>
              </div>
              {save.isError && (
                <div className="space-y-2 text-xs" role="alert">
                  <p className="text-destructive">
                    {save.error.message || "Não foi possível salvar o ciclo."}
                  </p>
                  <p className="text-muted-foreground">
                    Recarregue e revise o ciclo atual antes de tentar novamente.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={refreshing || current.isFetching}
                    onClick={() => void editCurrent()}
                  >
                    <RefreshCw className="mr-1 h-3 w-3" /> Recarregar ciclo
                  </Button>
                </div>
              )}
            </form>
          )}
        </>
      )}
    </section>
  );
}
