import { trpc } from "@/lib/trpc";
import { formatCurrency, MONTH_ORDER } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ChevronDown,
  ChevronRight,
  Search,
  Building2,
  Users,
} from "lucide-react";
import { useState, useMemo, useRef, useEffect } from "react";

export default function OrganizacoesHub() {
  const [search, setSearch] = useState("");
  const [expandedRow, setExpandedRow] = useState<string | null>(null);

  const { data: orgs, isLoading } = trpc.organizacoesHub.list.useQuery();

  // Filter organizations by search
  const filtered = useMemo(() => {
    if (!orgs) return [];
    if (!search.trim()) return orgs;
    const s = search.toLowerCase();
    return orgs.filter(
      (o: any) =>
        (o.nome || "").toLowerCase().includes(s) ||
        String(o.tenant_id || "").includes(s) ||
        (o.organizacao_id || "").toLowerCase().includes(s)
    );
  }, [orgs, search]);

  // Totals
  const totalMRR = useMemo(() => {
    return filtered.reduce((sum: number, o: any) => sum + Number(o.mrr || 0), 0);
  }, [filtered]);

  if (isLoading) {
    return (
      <div className="p-6 space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <Building2 className="h-5 w-5 text-primary" />
            Organizações Hub
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {filtered.length} organizações com Tenant ID
            {totalMRR > 0 && (
              <span className="ml-3 font-medium text-foreground">
                MRR Total: {formatCurrency(totalMRR)}
              </span>
            )}
          </p>
        </div>

        {/* Search */}
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Buscar por nome, tenant ID..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-9"
          />
        </div>
      </div>

      {/* Table */}
      <div className="border rounded-lg overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/30">
              <TableHead className="w-8"></TableHead>
              <TableHead className="font-medium text-xs">Organização</TableHead>
              <TableHead className="font-medium text-xs">Tenant ID</TableHead>
              <TableHead className="font-medium text-xs">Plano</TableHead>
              <TableHead className="font-medium text-xs text-right">MRR</TableHead>
              <TableHead className="font-medium text-xs text-center">Clientes</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                  Nenhuma organização encontrada.
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((org: any) => (
                <OrgRow
                  key={org.organizacao_id}
                  org={org}
                  isExpanded={expandedRow === org.organizacao_id}
                  onToggle={() =>
                    setExpandedRow(
                      expandedRow === org.organizacao_id ? null : org.organizacao_id
                    )
                  }
                />
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function OrgRow({
  org,
  isExpanded,
  onToggle,
}: {
  org: any;
  isExpanded: boolean;
  onToggle: () => void;
}) {
  return (
    <>
      <TableRow
        className="cursor-pointer hover:bg-muted/40 transition-colors"
        onClick={onToggle}
      >
        <TableCell className="w-8 px-2">
          {isExpanded ? (
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          )}
        </TableCell>
        <TableCell className="font-medium text-sm">
          {org.nome || "—"}
        </TableCell>
        <TableCell className="text-sm tabular-nums text-muted-foreground">
          {org.tenant_id || "—"}
        </TableCell>
        <TableCell>
          {org.plano ? (
            <Badge variant="secondary" className="text-xs font-normal">
              {org.plano}
            </Badge>
          ) : (
            <span className="text-xs text-muted-foreground">—</span>
          )}
        </TableCell>
        <TableCell className="text-right text-sm tabular-nums font-medium">
          {Number(org.mrr) > 0 ? formatCurrency(org.mrr) : "—"}
        </TableCell>
        <TableCell className="text-center">
          <Badge variant="outline" className="text-xs">
            <Users className="h-3 w-3 mr-1" />
            {org.total_clientes || 0}
          </Badge>
        </TableCell>
      </TableRow>
      {isExpanded && (
        <TableRow>
          <TableCell colSpan={6} className="p-0 bg-muted/10">
            <OrgDetail organizacaoId={org.organizacao_id} />
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

function OrgDetail({ organizacaoId }: { organizacaoId: string }) {
  const { data, isLoading } = trpc.organizacoesHub.detail.useQuery(
    { organizacaoId },
    { enabled: !!organizacaoId }
  );
  const scrollRef = useRef<HTMLDivElement>(null);

  // Scroll to the right on mount (show recent months)
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollLeft = scrollRef.current.scrollWidth;
    }
  }, [data]);

  if (isLoading) {
    return (
      <div className="p-4 space-y-3">
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-20 w-full" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-4 text-sm text-muted-foreground">
        Dados não encontrados.
      </div>
    );
  }

  return (
    <div className="p-4 space-y-4">
      {/* Tenant ID */}
      <div className="flex items-center gap-4 text-sm">
        <span className="text-muted-foreground">Tenant ID:</span>
        <span className="font-mono font-medium">{data.tenantId}</span>
      </div>

      {/* Linked clients */}
      {data.clientes && data.clientes.length > 0 && (
        <div>
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">
            Clientes vinculados ({data.clientes.length})
          </p>
          <div className="flex flex-wrap gap-2">
            {data.clientes.map((c: any) => (
              <Badge
                key={c.codigo_t}
                variant="outline"
                className="text-xs font-normal py-1 px-2"
              >
                <span className="font-mono mr-1.5">{c.codigo_t}</span>
                {c.nome && (
                  <span className="text-muted-foreground">
                    — {c.nome}
                  </span>
                )}
              </Badge>
            ))}
          </div>
        </div>
      )}

      {/* Pedidos & GMV table */}
      {(data.pedidos?.length > 0 || data.gmv?.length > 0) && (
        <div>
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">
            Pedidos e GMV
          </p>
          <div className="relative overflow-x-auto" ref={scrollRef}>
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b">
                  <th className="text-left text-[9px] text-muted-foreground uppercase tracking-wider py-1 pr-3 whitespace-nowrap sticky left-0 z-10 bg-muted/10">
                    Mês
                  </th>
                  {getMonthColumns(data.pedidos, data.gmv).map((key) => (
                    <th
                      key={key}
                      className="text-center text-[9px] text-muted-foreground uppercase py-1 px-1.5 whitespace-nowrap min-w-[60px]"
                    >
                      {key}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {/* Pedidos row */}
                {data.pedidos?.length > 0 && (
                  <tr className="border-b border-border/30">
                    <td className="py-1.5 pr-3 font-medium text-muted-foreground whitespace-nowrap sticky left-0 z-10 bg-muted/10">
                      Pedidos
                    </td>
                    {(() => {
                      const cols = getMonthColumns(data.pedidos, data.gmv);
                      const pedMap = new Map<string, number>();
                      data.pedidos.forEach((p: any) =>
                        pedMap.set(normalizeKey(p.mes, p.ano), Number(p.quantidade))
                      );
                      return cols.map((key) => (
                        <td
                          key={key}
                          className="text-center py-1.5 px-1.5 tabular-nums whitespace-nowrap"
                        >
                          {pedMap.has(key) ? (
                            pedMap.get(key)!.toLocaleString("pt-BR")
                          ) : (
                            <span className="text-muted-foreground/40">—</span>
                          )}
                        </td>
                      ));
                    })()}
                  </tr>
                )}
                {/* GMV row */}
                {data.gmv?.length > 0 && (
                  <tr>
                    <td className="py-1.5 pr-3 font-medium text-muted-foreground whitespace-nowrap sticky left-0 z-10 bg-muted/10">
                      GMV
                    </td>
                    {(() => {
                      const cols = getMonthColumns(data.pedidos, data.gmv);
                      const gmvMap = new Map<string, number>();
                      data.gmv.forEach((g: any) =>
                        gmvMap.set(normalizeKey(g.mes, g.ano), Number(g.valor))
                      );
                      return cols.map((key) => (
                        <td
                          key={key}
                          className="text-center py-1.5 px-1.5 tabular-nums whitespace-nowrap"
                        >
                          {gmvMap.has(key) ? (
                            formatCurrency(gmvMap.get(key)!)
                          ) : (
                            <span className="text-muted-foreground/40">—</span>
                          )}
                        </td>
                      ));
                    })()}
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// Helper: normalize month key
function normalizeKey(mes: string, ano: number): string {
  return `${mes.substring(0, 3).toUpperCase()}/${ano}`;
}

// Helper: get sorted month columns from pedidos and gmv arrays
function getMonthColumns(pedidos: any[], gmv: any[]): string[] {
  const monthSet = new Map<string, number>();

  pedidos?.forEach((p: any) => {
    const key = normalizeKey(p.mes, p.ano);
    if (!monthSet.has(key)) {
      const idx = MONTH_ORDER[p.mes.substring(0, 3).toUpperCase()] || 0;
      monthSet.set(key, p.ano * 100 + idx);
    }
  });

  gmv?.forEach((g: any) => {
    const key = normalizeKey(g.mes, g.ano);
    if (!monthSet.has(key)) {
      const idx = MONTH_ORDER[g.mes.substring(0, 3).toUpperCase()] || 0;
      monthSet.set(key, g.ano * 100 + idx);
    }
  });

  return Array.from(monthSet.entries())
    .sort((a, b) => a[1] - b[1])
    .map(([key]) => key);
}
