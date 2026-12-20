import { useId, useMemo, useState, type KeyboardEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import { ExcessBillingDialog } from "./ExcessBillingDialog";
import {
  matchesExcessOrdersFilters,
  sumExcessOrders,
  type ExcessOrdersFilters,
  type ExcessOrdersRow,
} from "@shared/excessOrders";

const numberFormat = new Intl.NumberFormat("pt-BR");
const currencyFormat = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
const emptyRows: ExcessOrdersRow[] = [];
const initialFilters: ExcessOrdersFilters = {
  search: "",
  plan: "all",
  pendingOnly: false,
  excessOnly: false,
};

function quantity(value: number | null) {
  return value === null ? "Não informado" : numberFormat.format(value);
}

function money(cents: number) {
  return currencyFormat.format(cents / 100);
}

function dateLabel(value: string) {
  return value.split("-").reverse().join("/");
}

function monthLabel(value: string) {
  const [year, month] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, 1)));
}

function PartialNote({ count }: { count: number }) {
  return count > 0 ? (
    <span className="mt-1 block text-xs font-normal text-orange-200">
      parcial · {count}{" "}
      {count === 1 ? "organização pendente" : "organizações pendentes"}
    </span>
  ) : null;
}

export default function ExcessOrdersReport() {
  const id = useId();
  const [requestedMonth, setRequestedMonth] = useState<string | null>(null);
  const [filters, setFilters] = useState<ExcessOrdersFilters>(initialFilters);
  const monthsQuery = trpc.excessOrders.months.useQuery();
  const months = monthsQuery.data?.months ?? [];
  const month =
    requestedMonth && months.includes(requestedMonth)
      ? requestedMonth
      : monthsQuery.data?.latestMonth &&
          months.includes(monthsQuery.data.latestMonth)
        ? monthsQuery.data.latestMonth
        : (months[0] ?? null);
  const calendarReady =
    !monthsQuery.isLoading && !monthsQuery.isPending && !monthsQuery.isError;
  const reportQuery = trpc.excessOrders.report.useQuery(
    { month: month ?? "", allocation: "coleta-first" },
    { enabled: calendarReady && month !== null, placeholderData: undefined }
  );
  // Never render placeholder/cached rows for a different month, including on errors.
  const reportReady =
    calendarReady &&
    month !== null &&
    !reportQuery.isLoading &&
    !reportQuery.isPending &&
    !reportQuery.isError &&
    reportQuery.data?.month === month;
  const rows = reportReady ? reportQuery.data!.rows : emptyRows;
  const plans = useMemo(
    () =>
      [...new Set(rows.flatMap(row => (row.plan ? [row.plan] : [])))].sort(
        (left, right) => left.localeCompare(right, "pt-BR")
      ),
    [rows]
  );
  const filteredRows = useMemo(
    () => rows.filter(row => matchesExcessOrdersFilters(row, filters)),
    [rows, filters]
  );
  const totals = useMemo(() => sumExcessOrders(filteredRows), [filteredRows]);
  const hasFilters =
    filters.search !== "" ||
    filters.plan !== "all" ||
    filters.pendingOnly ||
    filters.excessOnly;
  const knownConsumption = totals.collectionOrders + totals.fullOrders;
  const knownExcess = totals.collectionExcess + totals.fullExcess;
  const excessCount = filteredRows.filter(row => row.hasExcess).length;
  const partial =
    totals.unpriced > 0 ||
    totals.unknownConsumption > 0 ||
    totals.unknownExcess > 0;

  function changeMonthWithKeyboard(
    event: KeyboardEvent<HTMLButtonElement>,
    current: string
  ) {
    const index = months.indexOf(current);
    let next: string | undefined;
    if (event.key === "ArrowRight") next = months[(index + 1) % months.length];
    else if (event.key === "ArrowLeft")
      next = months[(index - 1 + months.length) % months.length];
    else if (event.key === "Home") next = months[0];
    else if (event.key === "End") next = months.at(-1);
    if (!next) return;
    event.preventDefault();
    setRequestedMonth(next);
    const button =
      event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(
        `button[data-month="${next}"]`
      );
    button?.focus();
    button?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }

  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader className="gap-4 border-b bg-muted/20">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-lg">Pedidos excedentes</CardTitle>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge className="bg-orange-100 text-orange-900 hover:bg-orange-100">
                Apuração para conferência
              </Badge>
              <span className="text-xs text-muted-foreground">
                Sem lançamento automático de cobrança.
              </span>
            </div>
          </div>
          {reportReady && (
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="flex flex-wrap gap-2 text-xs"
                aria-live="polite"
                aria-atomic="true"
              >
                <Badge variant="secondary">
                  {totals.organizations} de {rows.length} organizações
                </Badge>
                <Badge variant="outline">{totals.pending} com pendências</Badge>
                <Badge variant="outline">{excessCount} com excedentes</Badge>
                {partial && (
                  <Badge className="bg-orange-100 text-orange-900 hover:bg-orange-100">
                    Totais parciais
                  </Badge>
                )}
              </div>
              <ExcessBillingDialog
                month={month!}
                monthLabel={monthLabel(month!)}
              />
            </div>
          )}
        </div>
        <div className="space-y-2 text-xs text-muted-foreground">
          <p>
            Ciclo identificado pelo mês de encerramento. Franquia compartilhada
            prioriza Coleta, saldo cobre Full. Com pacotes separados, a sobra de
            Coleta abate o excedente de Full.
          </p>
          <p>
            Parâmetros atuais aplicados ao período selecionado. Os arquivos de
            cobrança são apenas baixados, nada é lançado automaticamente.
          </p>
          <p className="rounded-md border border-orange-200 bg-orange-50 p-3 text-orange-950 dark:border-orange-900 dark:bg-orange-950 dark:text-orange-100">
            Pedidos reproduzem a base diária importada. Pedidos presentes em
            várias categorias podem estar repetidos; conferir antes de faturar.
          </p>
        </div>

        {calendarReady && months.length > 0 && (
          <nav
            aria-label="Mês de encerramento do ciclo"
            className="flex max-w-full gap-1 overflow-x-auto pb-1"
          >
            {months.map(item => (
              <button
                key={item}
                type="button"
                data-month={item}
                aria-current={item === month ? "date" : undefined}
                aria-controls={`${id}-results`}
                onClick={() => setRequestedMonth(item)}
                onKeyDown={event => changeMonthWithKeyboard(event, item)}
                className={`shrink-0 rounded-md border px-3 py-2 text-sm capitalize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${item === month ? "border-primary bg-primary text-primary-foreground" : "border-transparent bg-background hover:bg-muted"}`}
              >
                {monthLabel(item)}
              </button>
            ))}
          </nav>
        )}

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(240px,1fr)_180px_auto]">
          <div className="space-y-1">
            <label htmlFor={`${id}-search`} className="text-xs font-medium">
              Buscar organização, cliente ou Código T
            </label>
            <Input
              id={`${id}-search`}
              type="search"
              value={filters.search}
              onChange={event =>
                setFilters(current => ({
                  ...current,
                  search: event.target.value,
                }))
              }
              placeholder="Nome, organização ou Código T"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={`${id}-plan`} className="text-xs font-medium">
              Plano HUB
            </label>
            <select
              id={`${id}-plan`}
              value={filters.plan}
              onChange={event =>
                setFilters(current => ({
                  ...current,
                  plan: event.target.value,
                }))
              }
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="all">Todos os planos</option>
              <option value="__none__">Não informado</option>
              {filters.plan !== "all" &&
                filters.plan !== "__none__" &&
                !plans.includes(filters.plan) && (
                  <option value={filters.plan}>{filters.plan}</option>
                )}
              {plans.map(plan => (
                <option key={plan} value={plan}>
                  {plan}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:col-span-2 xl:col-span-1 xl:pt-5">
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={filters.pendingOnly}
                onChange={event =>
                  setFilters(current => ({
                    ...current,
                    pendingOnly: event.target.checked,
                  }))
                }
                className="size-4 accent-orange-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              Com pendências
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={filters.excessOnly}
                onChange={event =>
                  setFilters(current => ({
                    ...current,
                    excessOnly: event.target.checked,
                  }))
                }
                className="size-4 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              Somente excedentes
            </label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!hasFilters}
              onClick={() => setFilters(initialFilters)}
            >
              Limpar filtros
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent
        id={`${id}-results`}
        className="min-w-0 p-0"
        aria-busy={
          (!calendarReady && !monthsQuery.isError) ||
          (calendarReady &&
            month !== null &&
            !reportReady &&
            !reportQuery.isError)
        }
      >
        {monthsQuery.isError ? (
          <div role="alert" className="space-y-3 p-8 text-center text-sm">
            <p className="text-destructive">
              Não foi possível carregar os meses disponíveis.
            </p>
            <Button
              variant="outline"
              onClick={() => void monthsQuery.refetch()}
            >
              Tentar novamente
            </Button>
          </div>
        ) : !calendarReady ? (
          <p
            role="status"
            className="p-8 text-center text-sm text-muted-foreground"
          >
            Carregando meses disponíveis…
          </p>
        ) : month === null ? (
          <p
            role="status"
            className="p-8 text-center text-sm text-muted-foreground"
          >
            Nenhum mês com base diária disponível e liberada para apuração.
          </p>
        ) : reportQuery.isError ? (
          <div role="alert" className="space-y-3 p-8 text-center text-sm">
            <p className="text-destructive">
              Não foi possível carregar a prévia de {monthLabel(month)}.
            </p>
            <Button
              variant="outline"
              onClick={() => void reportQuery.refetch()}
            >
              Tentar novamente
            </Button>
          </div>
        ) : !reportReady ? (
          <p
            role="status"
            className="p-8 text-center text-sm text-muted-foreground"
          >
            Carregando prévia de {monthLabel(month)}…
          </p>
        ) : (
          <div
            className="max-h-[65vh] overflow-auto overscroll-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            role="region"
            aria-label={`Prévia de pedidos excedentes de ${monthLabel(month)}`}
            tabIndex={0}
          >
            <table className="w-full min-w-[1900px] border-separate border-spacing-0 text-sm tabular-nums">
              <caption className="sr-only">
                Prévia de apuração por organização. Tarifas em reais por pedido.
                Totais consideram somente linhas filtradas e valores conhecidos.
              </caption>
              <thead className="sticky top-0 z-20 bg-muted shadow-sm">
                <tr className="[&>th]:border-b [&>th]:bg-muted [&>th]:px-3 [&>th]:py-3 [&>th]:font-medium">
                  <th scope="col" className="min-w-[300px] text-left">
                    Organização / clientes
                  </th>
                  <th scope="col" className="min-w-[160px] text-left">
                    Códigos T
                  </th>
                  <th scope="col" className="min-w-[120px] text-left">
                    Plano HUB
                  </th>
                  <th scope="col" className="min-w-[110px] text-left">
                    Início do ciclo
                  </th>
                  <th scope="col" className="min-w-[110px] text-left">
                    Fim do ciclo
                  </th>
                  <th scope="col" className="min-w-[130px] text-right">
                    Limite Coleta
                  </th>
                  <th scope="col" className="min-w-[160px] text-right">
                    Limite Full
                  </th>
                  <th scope="col" className="min-w-[130px] text-right">
                    Consumo Coleta
                  </th>
                  <th scope="col" className="min-w-[130px] text-right">
                    Consumo Full
                  </th>
                  <th scope="col" className="min-w-[130px] text-right">
                    Excedente Coleta
                  </th>
                  <th scope="col" className="min-w-[130px] text-right">
                    Excedente Full
                  </th>
                  <th scope="col" className="min-w-[130px] text-right">
                    Tarifa Coleta
                  </th>
                  <th scope="col" className="min-w-[130px] text-right">
                    Tarifa Full
                  </th>
                  <th scope="col" className="min-w-[160px] text-right">
                    Valor apurado
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={14}
                      className="p-8 text-center text-muted-foreground"
                    >
                      {rows.length === 0
                        ? "Nenhuma organização disponível para este mês."
                        : "Nenhuma organização encontrada para os filtros selecionados."}
                    </td>
                  </tr>
                ) : (
                  filteredRows.map(row => (
                    <tr
                      key={row.organizationId}
                      className={`align-top [&>td]:border-b [&>td]:px-3 [&>td]:py-3 ${row.issues.length > 0 ? "bg-orange-50 dark:bg-orange-950/40" : "hover:bg-muted/30"}`}
                    >
                      <td className="max-w-[380px] break-words">
                        <p className="font-medium">{row.organizationName}</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {row.clientNames.join("; ")}
                        </p>
                        {row.issues.length > 0 && (
                          <p
                            className="mt-2 text-xs text-orange-900 dark:text-orange-200"
                            title={row.issues.join("; ")}
                          >
                            Pendências: {row.issues.join("; ")}
                          </p>
                        )}
                      </td>
                      <td className="max-w-[240px] break-words font-mono text-xs">
                        {row.codes.join("; ")}
                      </td>
                      <td>{row.plan ?? "Não informado"}</td>
                      <td className="whitespace-nowrap">
                        {dateLabel(row.periodStart)}
                      </td>
                      <td className="whitespace-nowrap">
                        {dateLabel(row.periodEnd)}
                      </td>
                      <td className="text-right">
                        {quantity(row.collectionPackage)}
                      </td>
                      <td className="text-right">
                        {row.fullPackage === null && row.sharedPackage ? (
                          <span
                            className="block text-xs text-muted-foreground"
                            title="Franquia única, sem duplicar o limite Coleta"
                          >
                            Compartilhado com Coleta
                          </span>
                        ) : (
                          quantity(row.fullPackage)
                        )}
                      </td>
                      <td className="text-right">
                        {quantity(row.collectionOrders)}
                      </td>
                      <td className="text-right">{quantity(row.fullOrders)}</td>
                      <td className="text-right">
                        {row.collectionExcess === null
                          ? "Pendente"
                          : quantity(row.collectionExcess)}
                      </td>
                      <td className="text-right">
                        {row.fullExcess === null
                          ? "Pendente"
                          : quantity(row.fullExcess)}
                        {row.fullCoveredByCollection > 0 && (
                          <span className="block text-xs text-muted-foreground">
                            {quantity(row.fullCoveredByCollection)} abatidos
                            pela sobra de Coleta
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap text-right">
                        {row.collectionPriceCents === null
                          ? "Não informado"
                          : money(row.collectionPriceCents)}
                      </td>
                      <td
                        className="whitespace-nowrap text-right"
                        title={
                          row.fullPriceCents === null &&
                          row.usesCollectionPriceForFull
                            ? "Usa tarifa Coleta"
                            : undefined
                        }
                        aria-label={
                          row.fullPriceCents === null
                            ? row.usesCollectionPriceForFull
                              ? "Usa tarifa Coleta"
                              : "Tarifa Full não informada"
                            : undefined
                        }
                      >
                        {row.fullPriceCents === null
                          ? null
                          : money(row.fullPriceCents)}
                      </td>
                      <td className="whitespace-nowrap text-right font-semibold">
                        {row.totalAmountCents === null ? (
                          <span className="text-orange-900 dark:text-orange-200">
                            Pendente
                          </span>
                        ) : (
                          money(row.totalAmountCents)
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot className="sticky bottom-0 z-10 bg-slate-950 text-white shadow-sm">
                <tr className="align-top [&>td]:bg-slate-950 [&>td]:px-3 [&>td]:py-3">
                  <td colSpan={7}>
                    <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
                      <span className="font-semibold">
                        Total exibido · {totals.organizations} organizações
                      </span>
                      <span>
                        Consumo total: {quantity(knownConsumption)}
                        <PartialNote count={totals.unknownConsumption} />
                      </span>
                      <span>
                        Excedente total: {quantity(knownExcess)}
                        <PartialNote count={totals.unknownExcess} />
                      </span>
                    </div>
                  </td>
                  <td className="text-right" aria-label="Total consumo Coleta">
                    {quantity(totals.collectionOrders)}
                    <PartialNote count={totals.unknownConsumption} />
                  </td>
                  <td className="text-right" aria-label="Total consumo Full">
                    {quantity(totals.fullOrders)}
                    <PartialNote count={totals.unknownConsumption} />
                  </td>
                  <td
                    className="text-right"
                    aria-label="Total excedente Coleta"
                  >
                    {quantity(totals.collectionExcess)}
                    <PartialNote count={totals.unknownExcess} />
                  </td>
                  <td className="text-right" aria-label="Total excedente Full">
                    {quantity(totals.fullExcess)}
                    <PartialNote count={totals.unknownExcess} />
                  </td>
                  <td colSpan={2} className="text-right text-xs text-slate-300">
                    Somente valores conhecidos
                  </td>
                  <td
                    className="whitespace-nowrap text-right font-semibold"
                    aria-label="Total valor conhecido"
                  >
                    {money(totals.amountCents)}
                    <PartialNote count={totals.unpriced} />
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
