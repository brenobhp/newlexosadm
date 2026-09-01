import { useMemo, useState } from "react";
import { ClipboardCopy, FileBarChart2, Search, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCanExport } from "@/hooks/useCanExport";
import { trpc } from "@/lib/trpc";
import {
  buildCancelledReportTsv,
  matchesCancelledReportFilters,
  type CancelledReportFilterRow,
} from "@shared/cancelledClientsReport";

type ReportRow = CancelledReportFilterRow & {
  id: string;
};

function formatCurrency(value: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value || 0);
}

export default function Relatorios() {
  const canExport = useCanExport();
  const { data, isLoading, isError } = trpc.totvs.cancelledClientsReport.useQuery();
  const [month, setMonth] = useState("all");
  const [segment, setSegment] = useState("all");
  const [search, setSearch] = useState("");

  const filteredRows = useMemo(() => {
    return (data?.rows || []).filter((row) => matchesCancelledReportFilters(row, { month, segment, search }));
  }, [data?.rows, month, search, segment]);

  const totalChurn = useMemo(
    () => filteredRows.reduce((total, row) => total + Number(row.churnValue || 0), 0),
    [filteredRows],
  );

  const clearFilters = () => {
    setMonth("all");
    setSegment("all");
    setSearch("");
  };

  const copyToSheets = async () => {
    try {
      await navigator.clipboard.writeText(buildCancelledReportTsv(filteredRows));
      toast.success(`${filteredRows.length} registros copiados para o Google Sheets`);
    } catch {
      toast.error("Não foi possível copiar o relatório");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <FileBarChart2 className="h-6 w-6 text-primary" />
          <h1 className="text-2xl font-semibold tracking-tight">Relatórios</h1>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">Relatórios operacionais e financeiros do ADM Lexos.</p>
      </div>

      <Card className="overflow-hidden">
        <CardHeader className="gap-4 border-b bg-muted/20">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <CardTitle className="text-lg">Clientes cancelados</CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">
                Churns HUB e ERP desde fevereiro de 2026, conforme a classificação das matrizes de Faturamento.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="secondary">{filteredRows.length} registros</Badge>
              <Badge className="bg-rose-100 text-rose-800 hover:bg-rose-100">{formatCurrency(totalChurn)}</Badge>
              {canExport && (
                <Button size="sm" onClick={copyToSheets} disabled={isLoading || filteredRows.length === 0}>
                  <ClipboardCopy className="mr-2 h-4 w-4" />
                  Copiar para Google Sheets
                </Button>
              )}
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(260px,1fr)_190px_160px_auto]">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar organização, cliente ou Código T"
                className="pl-9"
              />
            </div>
            <Select value={month} onValueChange={setMonth}>
              <SelectTrigger><SelectValue placeholder="Mês do churn" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os meses</SelectItem>
                {(data?.months || []).map((item) => <SelectItem key={item.key} value={item.key}>{item.label}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={segment} onValueChange={setSegment}>
              <SelectTrigger><SelectValue placeholder="Segmento" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">HUB e ERP</SelectItem>
                <SelectItem value="HUB">HUB</SelectItem>
                <SelectItem value="ERP">ERP</SelectItem>
              </SelectContent>
            </Select>
            <Button variant="outline" onClick={clearFilters} disabled={month === "all" && segment === "all" && !search}>
              <X className="mr-2 h-4 w-4" /> Limpar
            </Button>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {isLoading ? (
            <div className="space-y-3 p-5">
              {Array.from({ length: 8 }, (_, index) => <Skeleton key={index} className="h-14 w-full" />)}
            </div>
          ) : isError ? (
            <div className="p-10 text-center text-sm text-destructive">Não foi possível carregar o relatório.</div>
          ) : filteredRows.length === 0 ? (
            <div className="p-10 text-center text-sm text-muted-foreground">Nenhum cancelamento encontrado para os filtros selecionados.</div>
          ) : (
            <div className="max-h-[calc(100vh-330px)] overflow-auto">
              <Table className="min-w-[1500px]">
                <TableHeader className="sticky top-0 z-20 bg-background shadow-sm">
                  <TableRow>
                    <TableHead className="w-[90px]">Segmento</TableHead>
                    <TableHead className="min-w-[250px]">Organização / cliente</TableHead>
                    <TableHead className="min-w-[180px]">Códigos T</TableHead>
                    <TableHead className="min-w-[130px]">Churn em</TableHead>
                    <TableHead className="min-w-[155px]">Cancelamento</TableHead>
                    <TableHead className="min-w-[250px]">Aviso prévio cumprido</TableHead>
                    <TableHead className="min-w-[150px] text-right">Valor do churn</TableHead>
                    <TableHead className="min-w-[360px]">Contatos</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredRows.map((row) => (
                    <TableRow key={row.id} className="align-top">
                      <TableCell><Badge variant={row.segment === "HUB" ? "default" : "secondary"}>{row.segment}</Badge></TableCell>
                      <TableCell>
                        <p className="font-medium">{row.organizationName}</p>
                        <p className="mt-1 text-xs text-muted-foreground">{row.clientNames.join("; ")}</p>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{row.codes.join("; ")}</TableCell>
                      <TableCell>
                        <Badge className="bg-rose-100 text-rose-800 hover:bg-rose-100">{row.churnMonthLabel}</Badge>
                        <p className="mt-1 text-xs text-muted-foreground">Efetivo: {row.cancellationDate}</p>
                      </TableCell>
                      <TableCell>
                        <p className="text-sm">{row.cancellationRequestedAt || "Não informado"}</p>
                      </TableCell>
                      <TableCell className="text-sm">{row.noticePeriod}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{formatCurrency(row.churnValue)}</TableCell>
                      <TableCell>
                        {row.contacts.length === 0 ? (
                          <span className="text-sm text-muted-foreground">Sem contato cadastrado</span>
                        ) : (
                          <div className="space-y-2">
                            {row.contacts.map((contact, index) => (
                              <div key={`${contact.code}-${contact.email}-${contact.phone}-${index}`} className="text-xs">
                                <span className="font-medium">{contact.name || "Contato sem nome"}</span>
                                <span className="text-muted-foreground"> · {contact.code}</span>
                                {(contact.phone || contact.email) && (
                                  <div className="text-muted-foreground">{[contact.phone, contact.email].filter(Boolean).join(" · ")}</div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter className="sticky bottom-0 z-10 bg-slate-950 text-white">
                  <TableRow className="hover:bg-slate-950">
                    <TableCell colSpan={6} className="font-semibold text-white">Total exibido · {filteredRows.length} cancelamentos</TableCell>
                    <TableCell className="text-right text-base font-bold text-white">{formatCurrency(totalChurn)}</TableCell>
                    <TableCell />
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
