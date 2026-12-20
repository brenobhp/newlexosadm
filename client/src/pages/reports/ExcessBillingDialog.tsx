import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useCanExport } from "@/hooks/useCanExport";
import { trpc } from "@/lib/trpc";
import { billingZipName, type ExcessBilling } from "@shared/excessBilling";

const numberFormat = new Intl.NumberFormat("pt-BR");
const quantity = (value: number | null) =>
  value === null ? "não informado" : numberFormat.format(value);

/** Last month whose import may still count an order once per category. */
const LAST_INFLATED_MONTH = "2026-12";

function downloadZip(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(
    new Blob([bytes as BlobPart], { type: "application/zip" })
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Section({
  title,
  description,
  items,
  open,
}: {
  title: string;
  description: string;
  items: string[];
  open?: boolean;
}) {
  if (!items.length) return null;
  return (
    <details open={open} className="rounded-md border p-3">
      <summary className="cursor-pointer font-medium">
        {title} ({numberFormat.format(items.length)})
      </summary>
      <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-xs">
        {items.map((item, index) => (
          <li key={index} className="break-words">
            {item}
          </li>
        ))}
      </ul>
    </details>
  );
}

const who = (item: { organizationName: string; codes: string[] }) =>
  `${item.organizationName} (${item.codes.join(", ") || "sem código T"})`;

export function ExcessBillingSummary({ data }: { data: ExcessBilling }) {
  const total = (pick: (file: ExcessBilling["files"][number]) => number) =>
    data.files.reduce((sum, file) => sum + pick(file), 0);
  const withoutItem = data.files.flatMap(file =>
    file.lines
      .filter(line => line.missingContractItem)
      .map(
        line =>
          `${line.clientName} (${line.code}): ${quantity(line.quantity)} em ${file.fileName}`
      )
  );
  const fullInCollection = data.files.flatMap(file =>
    file.lines
      .filter(line => line.fullIncluded > 0)
      .map(
        line =>
          `${line.clientName} (${line.code}): ${quantity(line.fullIncluded)} de Full em ${quantity(line.quantity)} no total, em ${file.fileName}`
      )
  );
  return (
    <div className="space-y-3 text-sm">
      {data.conflicts.length > 0 && (
        <div
          role="alert"
          className="rounded-md border border-destructive p-3 text-destructive"
        >
          <p className="font-medium">
            Geração bloqueada. Corrija os contratos ou vínculos destes clientes:
          </p>
          <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-xs">
            {data.conflicts.map((item, index) => (
              <li key={index}>
                {who(item)}: {item.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      {data.month <= LAST_INFLATED_MONTH && (
        <p className="rounded-md border border-orange-200 bg-orange-50 p-3 text-xs text-orange-950 dark:border-orange-900 dark:bg-orange-950 dark:text-orange-100">
          Vendas Diárias importadas antes de 18/12/2026 podem contar o mesmo
          pedido em mais de uma categoria. Reimporte os meses do período antes
          de faturar.
        </p>
      )}
      <table className="w-full tabular-nums">
        <thead>
          <tr className="border-b text-left [&>th]:py-2">
            <th scope="col">Plano</th>
            <th scope="col">Tipo</th>
            <th scope="col" className="text-right">
              Clientes
            </th>
            <th scope="col" className="text-right">
              Excedente
            </th>
          </tr>
        </thead>
        <tbody>
          {data.files.map(file => (
            <tr key={file.fileName} className="border-b [&>td]:py-1.5">
              <td>{file.plan}</td>
              <td>{file.type}</td>
              {file.lines.length ? (
                <>
                  <td className="text-right">{quantity(file.lines.length)}</td>
                  <td className="text-right">{quantity(file.total)}</td>
                </>
              ) : (
                <td colSpan={2} className="text-right text-muted-foreground">
                  Sem excedente, arquivo não gerado
                </td>
              )}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold [&>td]:py-2">
            <td colSpan={2}>Total de linhas e pedidos</td>
            <td className="text-right">
              {quantity(total(file => file.lines.length))}
            </td>
            <td className="text-right">
              {quantity(total(file => file.total))}
            </td>
          </tr>
        </tfoot>
      </table>
      <Section
        open
        title="Pendências com excedente"
        description="Têm excedente, mas ficaram fora dos arquivos."
        items={data.pending.map(
          item =>
            `${who(item)}: ${quantity(item.quantity)} de ${item.type}. ${item.reason}`
        )}
      />
      <Section
        title="Excedente não calculado"
        description="Clientes HUB sem pacote cadastrado ou sem consumo confirmado. Se houver excedente, ele não está completo nos arquivos."
        items={data.notCalculated.map(
          item =>
            `${who(item)}: consumo Coleta ${quantity(item.collectionOrders)}, Full ${quantity(item.fullOrders)}. ${item.reason}`
        )}
      />
      <Section
        title="Full somado na Coleta"
        description="O contrato ativo não tem item de excedente Full, então o excedente de Full entra no arquivo de COLETA."
        items={fullInCollection}
      />
      <Section
        title="Sem item de excedente do tipo no contrato"
        description="Estão nos arquivos, mas o contrato ativo não tem o item de excedente correspondente. Confira antes de importar."
        items={withoutItem}
      />
    </div>
  );
}

export function ExcessBillingDialog({
  month,
  monthLabel,
}: {
  month: string;
  monthLabel: string;
}) {
  const canExport = useCanExport();
  const [open, setOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const query = trpc.excessOrders.billing.useQuery(
    { month },
    { enabled: open && canExport, staleTime: 0, refetchOnWindowFocus: false }
  );
  if (!canExport) return null;
  // Never bill from another month or from data still being refreshed.
  const data =
    !query.isFetching && !query.isError && query.data?.month === month
      ? query.data
      : null;
  const hasLines = data?.files.some(file => file.lines.length > 0) ?? false;

  async function generate() {
    if (!data) return;
    setGenerating(true);
    try {
      const { buildBillingZip } = await import("@shared/excessBillingZip");
      downloadZip(buildBillingZip(data), billingZipName(month));
      toast.success("Arquivos de cobrança gerados");
      setOpen(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Falha ao gerar os arquivos"
      );
    } finally {
      setGenerating(false);
    }
  }

  return (
    <>
      <Button type="button" size="sm" onClick={() => setOpen(true)}>
        <Download className="size-4" />
        Gerar arquivos de cobrança
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Arquivos de cobrança de {monthLabel}</DialogTitle>
            <DialogDescription>
              O período de cada cliente segue o ciclo configurado na
              organização. Os filtros da tela não afetam os arquivos.
            </DialogDescription>
          </DialogHeader>
          {query.isError ? (
            <div role="alert" className="space-y-3 text-sm text-destructive">
              <p>Não foi possível montar o resumo.</p>
              <Button variant="outline" onClick={() => void query.refetch()}>
                Tentar novamente
              </Button>
            </div>
          ) : data ? (
            <ExcessBillingSummary data={data} />
          ) : (
            <p role="status" className="text-sm text-muted-foreground">
              Montando resumo…
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button
              disabled={
                !data || !hasLines || data.conflicts.length > 0 || generating
              }
              onClick={() => void generate()}
            >
              {generating && <Loader2 className="size-4 animate-spin" />}
              Baixar {billingZipName(month)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
