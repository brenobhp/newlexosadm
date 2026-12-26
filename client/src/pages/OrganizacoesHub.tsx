import { trpc } from "@/lib/trpc";
import { formatCurrency, MONTH_ORDER } from "@/lib/format";
import { useCanExport } from "@/hooks/useCanExport";
import OrganizationOrderPackages from "@/components/OrganizationOrderPackages";
import OrganizationConsumptionCycle from "@/components/OrganizationConsumptionCycle";
import { isOrganizacaoEmUsoHub } from "@shared/organizacoesHubUsage";
import { formatOrganizationExternalContacts } from "@shared/organizationContactExport";
import { MAX_PACKAGE_EXPORT_BATCH_ROWS } from "@shared/orderPackages";
import { formatTenantErps } from "@shared/hubErpExport";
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
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card";
import {
  ChevronDown,
  ChevronRight,
  Search,
  Building2,
  Users,
  CheckCircle2,
  XCircle,
  FileText,
  Copy,
  Loader2,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  AlertTriangle,
  Tag,
  Mail,
  Phone,
  RefreshCw,
} from "lucide-react";
import { useState, useMemo, useRef, useEffect } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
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
} from "@/components/ui/dialog";

type SortKey = 'nome' | 'mrr' | 'ultimo_gmv' | 'faturamento' | 'total_clientes';
type SortDir = 'asc' | 'desc';

// Helper to determine the specific scenario for "sem faturamento"
// Returns: 'nenhum' | 'sem_lexos' | null (ultimo_mes removed — now a separate tag)
function getFatScenario(o: any): string | null {
  if (Number(o.tem_fat_qualquer) === 0) return 'nenhum';
  if (Number(o.tem_fat_lexos) === 0) return 'sem_lexos';
  return null;
}

// Helper: checks if org's principal contract was signed in the same month as the latest faturamento available
// latestFatCompet is in format "MM/YYYY"
function isContratoNovo(o: any, latestFatCompet: string): boolean {
  if (!o.max_assinatura_principal || !latestFatCompet) return false;
  const assinatura = String(o.max_assinatura_principal); // format: DD/MM/YYYY or YYYY-MM-DD
  let assinMM = '';
  let assinYYYY = '';
  if (assinatura.includes('/')) {
    // DD/MM/YYYY
    const parts = assinatura.split('/');
    assinMM = parts[1];
    assinYYYY = parts[2];
  } else if (assinatura.includes('-')) {
    // YYYY-MM-DD
    const parts = assinatura.split('-');
    assinMM = parts[1];
    assinYYYY = parts[0];
  }
  // latestFatCompet is MM/YYYY
  const fatParts = latestFatCompet.split('/');
  const fatMM = fatParts[0];
  const fatYYYY = fatParts[1];
  return assinMM === fatMM && assinYYYY === fatYYYY;
}

function formatContractDate(value: unknown): string {
  if (!value) return "—";
  if (value instanceof Date) {
    if (value.getFullYear() <= 1900) return "—";
    return value.toLocaleDateString("pt-BR", { timeZone: "UTC" });
  }
  const text = String(value).trim();
  if (!text || text.startsWith("1900-01-01")) return "—";
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  return text;
}

function contractStatusClass(status: unknown): string {
  const normalized = String(status || "").toUpperCase();
  if (normalized === "ATIVO") return "border-emerald-300 bg-emerald-50 text-emerald-700";
  if (normalized === "CANCELADO") return "border-red-300 bg-red-50 text-red-700";
  if (normalized === "SUSPENSO") return "border-amber-300 bg-amber-50 text-amber-700";
  if (normalized === "GRATUITO") return "border-blue-300 bg-blue-50 text-blue-700";
  return "border-slate-300 bg-slate-50 text-slate-700";
}

// Helper: checks if org qualifies for "Sem fat último mês" tag
// Criteria: has contrato ativo (plano principal) AND has pedidos in latest month AND already had Lexos faturamento before (tem_fat_lexos=1) AND no Lexos faturamento in latest month (fat_principal=0)
function isSemFatUltimoMes(o: any): boolean {
  return Number(o.tem_contrato_principal) === 1 && Number(o.tem_pedidos) === 1 && Number(o.tem_fat_lexos) === 1 && Number(o.fat_principal) === 0;
}

export default function OrganizacoesHub() {
  const canExport = useCanExport();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [expandedRow, setExpandedRow] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>('mrr');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [isCopying, setIsCopying] = useState(false);
  const [inconsistencia, setInconsistencia] = useState<string>("none");
  const [tipoFaturamento, setTipoFaturamento] = useState<'liquido' | 'bruto'>('bruto');
  const [fatCompet, setFatCompet] = useState<string | undefined>(undefined);
  const [showReceitaCol, setShowReceitaCol] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'ativos' | 'inativos' | 'em_uso_hub' | 'todos'>('todos');
  const [categoriaFilter, setCategoriaFilter] = useState<string>('todas');
  const [unidadeFilter, setUnidadeFilter] = useState<string>('todas');

  // Debounce search input (400ms)
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 400);
    return () => clearTimeout(timer);
  }, [search]);

  // Auto-expand organização via query param ?expand=tenant_id
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const expandTenantId = params.get('expand');
    if (expandTenantId) {
      setSearch(expandTenantId);
    }
  }, []);

  const { data: result, isLoading } = trpc.organizacoesHub.list.useQuery(
    { search: debouncedSearch || undefined, tipoFaturamento, fatCompet, unidadeCode: unidadeFilter !== 'todas' ? unidadeFilter : undefined },
  );

  const { data: unidadesVendaList } = trpc.unidadesVenda.list.useQuery();



  const orgs = useMemo(() => {
    if (!result || Array.isArray(result)) return [];
    return result.rows || [];
  }, [result]);

  const latestGmvLabel = useMemo(() => {
    if (!result || Array.isArray(result)) return "";
    if (result.latestGmvMes && result.latestGmvAno) {
      return `${result.latestGmvMes}/${result.latestGmvAno}`;
    }
    return "";
  }, [result]);

  const latestFatLabel = useMemo(() => {
    if (!result || Array.isArray(result)) return "";
    return (result as any).latestFatCompet || "";
  }, [result]);

  const availableFatMonths = useMemo(() => {
    if (!result || Array.isArray(result)) return [];
    return (result as any).availableFatMonths || [];
  }, [result]);



  // Extract unique categories for filter
  const availableCategorias = useMemo(() => {
    const cats = new Map<string, number>();
    for (const o of orgs as any[]) {
      const cat = o.categoria_principal;
      if (cat) {
        cats.set(cat, (cats.get(cat) || 0) + 1);
      }
    }
    return Array.from(cats.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count }));
  }, [orgs]);

  const orgsSemCategoria = useMemo(() => {
    return (orgs as any[]).filter(o => !o.categoria_principal).length;
  }, [orgs]);

  const inconsistencyCounts = useMemo(() => {
    let pedidosSemFat = 0;
    let contratoSemFat = 0;
    let ativoSemCliente = 0;
    let clienteNaoLocalizado = 0;
    let semFatUltimoMes = 0;
    let fatSemContrato = 0;
    let divergenciaFatReceita = 0;
    let ativoSemFaturamento = 0;
    // Compute start of latest fat month for activity comparison
    const fatStartDate = (() => {
      if (!latestFatLabel) return null;
      const parts = latestFatLabel.split('/');
      if (parts.length !== 2) return null;
      return new Date(`${parts[1]}-${parts[0]}-01T00:00:00`);
    })();
    for (const o of orgs as any[]) {
      if (Number(o.tem_pedidos) === 1 && getFatScenario(o) !== null) pedidosSemFat++;
      if (Number(o.tem_contrato_principal) === 1 && getFatScenario(o) !== null && !isContratoNovo(o, latestFatLabel)) contratoSemFat++;
      // Ativo sem cliente vinculado: tenant com atividade recente (ultima_atividade >= início do último mês fat) E sem cliente
      if (Number(o.total_clientes) === 0 && o.ultima_atividade && fatStartDate) {
        const ua = new Date(o.ultima_atividade);
        if (ua >= fatStartDate) ativoSemCliente++;
      }
      if (Number(o.cliente_nao_localizado) > 0) clienteNaoLocalizado++;
      if (isSemFatUltimoMes(o)) semFatUltimoMes++;
      if (Number(o.tem_fat_sem_contrato) === 1) fatSemContrato++;
      // Divergência: ambos > 0 e diferença > 10%
      const fat = Number(o.faturamento || 0);
      const rec = Number(o.receita_contabil || 0);
      if (fat > 0 && rec > 0 && Math.abs(fat - rec) > 0.10 * Math.max(fat, rec, 0.01)) divergenciaFatReceita++;
      // Ativo sem faturamento: tem atividade recente OU contrato ativo, mas sem faturamento no último mês
      if (Number(o.ativo_sem_faturamento) === 1) ativoSemFaturamento++;
    }
    return { pedidosSemFat, contratoSemFat, ativoSemCliente, clienteNaoLocalizado, semFatUltimoMes, fatSemContrato, divergenciaFatReceita, ativoSemFaturamento };
  }, [orgs, latestFatLabel]);

  // Determine max ultima_atividade across all orgs for the 30-day window
  const maxUltimaAtividade = useMemo(() => {
    let maxDate: Date | null = null;
    for (const o of orgs as any[]) {
      if (o.ultima_atividade) {
        const d = new Date(o.ultima_atividade);
        if (!maxDate || d > maxDate) maxDate = d;
      }
    }
    return maxDate;
  }, [orgs]);

  // Helper: is org active based on 3 standardized criteria
  const isOrgAtiva = (o: any): boolean => {
    // Critério 1: Última atividade nos últimos 30 dias (da data máxima)
    if (o.ultima_atividade && maxUltimaAtividade) {
      const ua = new Date(o.ultima_atividade);
      const threshold = new Date(maxUltimaAtividade.getTime() - 30 * 24 * 60 * 60 * 1000);
      if (ua >= threshold) return true;
    }
    // Critério 2: Faturamento de contrato pai na última competência
    if (Number(o.fat_principal || 0) > 0) return true;
    // Critério 3: Contrato pai ativo
    if (Number(o.tem_contrato_principal) === 1) return true;
    return false;
  };

  const orgsEmUsoHub = useMemo(
    () => (orgs as any[]).filter((o) => isOrganizacaoEmUsoHub(o, maxUltimaAtividade)),
    [maxUltimaAtividade, orgs],
  );

  const filtered = useMemo(() => {
    let data = [...orgs];
    // Apply status filter (ativos/inativos/todos)
    if (statusFilter === 'ativos') {
      data = data.filter((o: any) => isOrgAtiva(o));
    } else if (statusFilter === 'inativos') {
      data = data.filter((o: any) => !isOrgAtiva(o));
    } else if (statusFilter === 'em_uso_hub') {
      data = data.filter((o: any) => isOrganizacaoEmUsoHub(o, maxUltimaAtividade));
    }
    // Apply inconsistency filter based on tags
    if (inconsistencia === 'pedidosSemFat') {
      data = data.filter((o: any) => Number(o.tem_pedidos) === 1 && getFatScenario(o) !== null);
    } else if (inconsistencia === 'contratoSemFat') {
      data = data.filter((o: any) => Number(o.tem_contrato_principal) === 1 && getFatScenario(o) !== null && !isContratoNovo(o, latestFatLabel));
    } else if (inconsistencia === 'semFatUltimoMes') {
      data = data.filter((o: any) => isSemFatUltimoMes(o));
    } else if (inconsistencia === 'ativoSemCliente') {
      data = data.filter((o: any) => {
        if (Number(o.total_clientes) !== 0 || !o.ultima_atividade) return false;
        const fatParts = latestFatLabel.split('/');
        if (fatParts.length !== 2) return false;
        const fatStart = new Date(`${fatParts[1]}-${fatParts[0]}-01T00:00:00`);
        const ua = new Date(o.ultima_atividade);
        return ua >= fatStart;
      });
    } else if (inconsistencia === 'clienteNaoLocalizado') {
      data = data.filter((o: any) => Number(o.cliente_nao_localizado) > 0);
    } else if (inconsistencia === 'fatSemContrato') {
      data = data.filter((o: any) => Number(o.tem_fat_sem_contrato) === 1);
    } else if (inconsistencia === 'divergenciaFatReceita') {
      data = data.filter((o: any) => {
        const fat = Number(o.faturamento || 0);
        const rec = Number(o.receita_contabil || 0);
        return fat > 0 && rec > 0 && Math.abs(fat - rec) > 0.10 * Math.max(fat, rec, 0.01);
      });
    } else if (inconsistencia === 'ativoSemFaturamento') {
      data = data.filter((o: any) => Number(o.ativo_sem_faturamento) === 1);
    }
    // Apply category filter
    if (categoriaFilter !== 'todas') {
      if (categoriaFilter === '_sem_categoria') {
        data = data.filter((o: any) => !o.categoria_principal);
      } else {
        data = data.filter((o: any) => o.categoria_principal === categoriaFilter);
      }
    }
    // Sort
    data.sort((a: any, b: any) => {
      let aVal: any, bVal: any;
      switch (sortKey) {
        case 'nome': aVal = (a.nome || '').toLowerCase(); bVal = (b.nome || '').toLowerCase(); break;
        case 'mrr': aVal = Number(a.mrr || 0); bVal = Number(b.mrr || 0); break;
        case 'ultimo_gmv': aVal = Number(a.ultimo_gmv || 0); bVal = Number(b.ultimo_gmv || 0); break;
        case 'faturamento': aVal = Number(a.faturamento || 0); bVal = Number(b.faturamento || 0); break;
        case 'total_clientes': aVal = Number(a.total_clientes || 0); bVal = Number(b.total_clientes || 0); break;
        default: aVal = 0; bVal = 0;
      }
      if (aVal < bVal) return sortDir === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
    return data;
  }, [orgs, sortKey, sortDir, inconsistencia, statusFilter, categoriaFilter, maxUltimaAtividade]);

  // Pagination
  const PAGE_SIZE = 50;
  const [page, setPage] = useState(0);
  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const paginatedOrgs = useMemo(() => {
    const start = page * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, page]);

  // Reset page when search changes
  useEffect(() => {
    setPage(0);
  }, [debouncedSearch]);

  // Auto-expand first result when navigating via ?expand=tenant_id
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const expandTenantId = params.get('expand');
    if (expandTenantId && paginatedOrgs.length > 0 && !expandedRow) {
      const match = paginatedOrgs.find((o: any) => String(o.tenant_id) === expandTenantId);
      if (match) {
        setExpandedRow(match.organizacao_id);
      }
    }
  }, [paginatedOrgs]);

  // Totals
  const totalMRR = useMemo(() => {
    return filtered.reduce((sum: number, o: any) => sum + Number(o.mrr || 0), 0);
  }, [filtered]);

  const totalGMV = useMemo(() => {
    return filtered.reduce((sum: number, o: any) => sum + Number(o.ultimo_gmv || 0), 0);
  }, [filtered]);

  const totalFat = useMemo(() => {
    return filtered.reduce((sum: number, o: any) => sum + Number(o.faturamento || 0), 0);
  }, [filtered]);

  const trpcUtils = trpc.useUtils();

  const handleCopyToClipboard = async () => {
    setIsCopying(true);
    try {
      const contactsMap = await trpcUtils.contatos_crud.externalContactsMap.fetch();
      const erpsByTenant = await trpcUtils.organizacoesHub.erpsByTenantMap.fetch(undefined, { staleTime: 0 });
      const organizacaoIds = Array.from(new Set(
        filtered.map((org: any) => String(org.organizacao_id ?? '').trim().toLowerCase()).filter(Boolean),
      ));
      const packagesMap: Record<string, { orders: number | null; fullOrders: number | null }> = {};
      for (let start = 0; start < organizacaoIds.length; start += MAX_PACKAGE_EXPORT_BATCH_ROWS) {
        const batch = organizacaoIds.slice(start, start + MAX_PACKAGE_EXPORT_BATCH_ROWS);
        const currentPackages = await trpcUtils.orderPackages.currentForExport.fetch({ organizacaoIds: batch }, { staleTime: 0 });
        Object.assign(packagesMap, currentPackages);
      }

      const headers = ['Organização ID', 'Tenant ID', 'Organização', 'Categoria principal', 'Plano', 'ERP', 'Limite de pedidos Coleta', 'Limite de pedidos Full', 'Contrato Lexos', `GMV (${latestGmvLabel})`, `Faturamento (${latestFatLabel})`, ...(showReceitaCol ? [`Receita Contábil (${latestFatLabel})`] : []), 'Clientes', 'Códigos Clientes', 'Contatos do cliente', 'Última Atividade', 'Inconsistências'];
      const lines = [headers.join('\t')];
      for (const org of filtered as any[]) {
        const externalContacts = contactsMap[org.organizacao_id] || [];
        const orderPackage = packagesMap[String(org.organizacao_id ?? '').trim().toLowerCase()];
        const tags: string[] = [];
        const scenario = getFatScenario(org);
        const scenarioLabel = scenario === 'nenhum' ? '(nenhum)' : scenario === 'sem_lexos' ? '(s/ Lexos)' : '';
        if (Number(org.tem_pedidos) === 1 && scenario !== null) tags.push(`Pedidos s/ Fat ${scenarioLabel}`);
        if (Number(org.tem_contrato_principal) === 1 && scenario !== null && !isContratoNovo(org, latestFatLabel)) tags.push(`Contrato s/ Fat ${scenarioLabel}`);
        if (isSemFatUltimoMes(org)) tags.push('Sem fat último mês');
        // Ativo sem cliente vinculado: atividade recente + sem clientes
        if (Number(org.total_clientes) === 0 && org.ultima_atividade) {
          const fatParts2 = latestFatLabel.split('/');
          if (fatParts2.length === 2) {
            const fatStart2 = new Date(`${fatParts2[1]}-${fatParts2[0]}-01T00:00:00`);
            const ua2 = new Date(org.ultima_atividade);
            if (ua2 >= fatStart2) tags.push('Ativo sem cliente vinculado');
          }
        }
        if (Number(org.cliente_nao_localizado) > 0) tags.push('Sem acesso ao faturamento');
        if (Number(org.tem_fat_sem_contrato) === 1) tags.push('Fat s/ Contrato');
        const cells = [
          org.organizacao_id || '',
          org.tenant_id || '',
          org.nome || '',
          String(org.categoria_principal ?? '').replace(/[\t\r\n]+/g, ' ').trim(),
          org.plano || '',
          formatTenantErps(erpsByTenant, org.tenant_id),
          orderPackage?.orders == null ? '' : String(orderPackage.orders),
          orderPackage?.fullOrders == null ? '' : String(orderPackage.fullOrders),
          org.mrr ? String(Number(org.mrr).toFixed(2)).replace('.', ',') : '0',
          org.ultimo_gmv ? String(Number(org.ultimo_gmv).toFixed(2)).replace('.', ',') : '0',
          org.faturamento ? String(Number(org.faturamento).toFixed(2)).replace('.', ',') : '0',
          ...(showReceitaCol ? [org.receita_contabil ? String(Number(org.receita_contabil).toFixed(2)).replace('.', ',') : '0'] : []),
          String(org.total_clientes || 0),
          org.codigos_clientes || '',
          formatOrganizationExternalContacts(externalContacts),
          org.ultima_atividade ? new Date(org.ultima_atividade).toLocaleDateString('pt-BR') : '',
          tags.join(', '),
        ];
        lines.push(cells.join('\t'));
      }
      await navigator.clipboard.writeText(lines.join('\n'));
      toast.success(`${filtered.length} organizações copiadas para a área de transferência`);
    } catch (err) {
      toast.error('Erro ao copiar dados', { duration: 10000 });
      console.error(err);
    } finally {
      setIsCopying(false);
    }
  };

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  }

  function SortIcon({ col }: { col: SortKey }) {
    if (sortKey !== col) return <ArrowUpDown className="h-3 w-3 ml-1 opacity-40" />;
    return sortDir === 'asc' ? <ArrowUp className="h-3 w-3 ml-1" /> : <ArrowDown className="h-3 w-3 ml-1" />;
  }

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
            {filtered.length} organizações{debouncedSearch && " encontradas"}
            {totalMRR > 0 && (
              <span className="ml-3 font-medium text-foreground">
                Contrato Lexos: {formatCurrency(totalMRR)}
              </span>
            )}
            {totalGMV > 0 && (
              <span className="ml-3 font-medium text-foreground">
                GMV ({latestGmvLabel}): {formatCurrency(totalGMV)}
              </span>
            )}
          </p>
        </div>

        {/* Search + Copy */}
        <div className="flex items-center gap-2">
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Nome, código, CNPJ, tenant ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 h-9"
            />
          </div>
{canExport && (
          <Button variant="outline" size="sm" onClick={handleCopyToClipboard} disabled={isCopying || filtered.length === 0}>
            {isCopying ? (
              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
            ) : (
              <Copy className="h-3.5 w-3.5 mr-1.5" />
            )}
            {isCopying ? "Copiando..." : "Copiar tudo"}
          </Button>
          )}
        </div>
      </div>

      {/* Faturamento block - visually grouped */}
      <div className="flex items-center gap-3 flex-wrap bg-muted/30 border rounded-lg px-3 py-2">
        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Faturamento</span>
        <Select
          value={fatCompet || latestFatLabel || '_default'}
          onValueChange={(val: string) => {
            setFatCompet(val === '_default' ? undefined : val);
          }}
        >
          <SelectTrigger size="sm" className="w-[120px]">
            <SelectValue placeholder="Competência" />
          </SelectTrigger>
          <SelectContent>
            {availableFatMonths.map((m: string) => (
              <SelectItem key={m} value={m}>{m}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={tipoFaturamento}
          onValueChange={(val: 'liquido' | 'bruto') => {
            setTipoFaturamento(val);
          }}
        >
          <SelectTrigger size="sm" className="w-[120px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="bruto">Bruto</SelectItem>
            <SelectItem value="liquido">Líquido</SelectItem>
          </SelectContent>
        </Select>
        <span className="text-sm font-semibold text-foreground">
          {tipoFaturamento === 'liquido' ? 'Líquido' : 'Bruto'} ({latestFatLabel}): {formatCurrency(totalFat)}
        </span>
        <label className="flex items-center gap-1.5 ml-auto text-xs text-muted-foreground cursor-pointer">
          <input type="checkbox" checked={showReceitaCol} onChange={(e) => setShowReceitaCol(e.target.checked)} className="rounded border-border" />
          Exibir Receita Contábil
        </label>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-2 flex-wrap">
        {/* Status filter (Ativos/Inativos/Todos) */}
        <Select
          value={statusFilter}
          onValueChange={(val: 'ativos' | 'inativos' | 'em_uso_hub' | 'todos') => {
            setStatusFilter(val);
            setPage(0);
          }}
        >
          <SelectTrigger size="sm" className="w-[180px]">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos</SelectItem>
            <SelectItem value="ativos">Ativos</SelectItem>
            <SelectItem value="inativos">Inativos</SelectItem>
            <SelectItem value="em_uso_hub">Em uso do HUB ({orgsEmUsoHub.length})</SelectItem>
          </SelectContent>
        </Select>
        {statusFilter === 'em_uso_hub' && (
          <span className="text-xs text-muted-foreground">
            GMV, faturamento ou receita HUB na competência; contrato-pai HUB ativo; ou atividade nos últimos 30 dias
          </span>
        )}
        {/* Inconsistency filter */}
        <Select
          value={inconsistencia}
          onValueChange={(val: string) => {
            setInconsistencia(val);
            setPage(0);
          }}
        >
          <SelectTrigger size="sm" className="w-[200px] md:w-[360px]">
            <AlertTriangle className="h-3.5 w-3.5 mr-1.5 text-amber-500" />
            <SelectValue placeholder="Inconsistências" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Sem filtro de inconsistência</SelectItem>
            <SelectItem value="semFatUltimoMes">
              Sem fat último mês ({inconsistencyCounts.semFatUltimoMes})
            </SelectItem>
            <SelectItem value="pedidosSemFat">
              Pedidos s/ Fat ({inconsistencyCounts.pedidosSemFat})
            </SelectItem>
            <SelectItem value="contratoSemFat">
              Contrato s/ Fat ({inconsistencyCounts.contratoSemFat})
            </SelectItem>
            <SelectItem value="ativoSemCliente">
              Ativo sem cliente vinculado ({inconsistencyCounts.ativoSemCliente})
            </SelectItem>
            <SelectItem value="clienteNaoLocalizado">
              Sem acesso ao faturamento ({inconsistencyCounts.clienteNaoLocalizado})
            </SelectItem>
            <SelectItem value="fatSemContrato">
              Fat s/ Contrato ({inconsistencyCounts.fatSemContrato})
            </SelectItem>
            <SelectItem value="divergenciaFatReceita">
              Divergência Fat x Receita ({inconsistencyCounts.divergenciaFatReceita})
            </SelectItem>
            <SelectItem value="ativoSemFaturamento">
              Ativo sem faturamento ({inconsistencyCounts.ativoSemFaturamento})
            </SelectItem>
          </SelectContent>
        </Select>
        {inconsistencia !== 'none' && (
          <span className="text-xs text-muted-foreground">
            {filtered.length} organizações com inconsistência
          </span>
        )}
        {/* Category filter */}
        <Select
          value={categoriaFilter}
          onValueChange={(val: string) => {
            setCategoriaFilter(val);
            setPage(0);
          }}
        >
          <SelectTrigger size="sm" className="w-[200px] md:w-[280px]">
            <Tag className="h-3.5 w-3.5 mr-1.5 text-primary" />
            <SelectValue placeholder="Categoria" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todas as categorias</SelectItem>
            <SelectItem value="_sem_categoria">Sem categoria ({orgsSemCategoria})</SelectItem>
            {availableCategorias.map((cat) => (
              <SelectItem key={cat.name} value={cat.name}>
                {cat.name} ({cat.count})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {categoriaFilter !== 'todas' && (
          <span className="text-xs text-muted-foreground">
            {filtered.length} organizações
          </span>
        )}
        {/* Unidade filter */}
        <Select
          value={unidadeFilter}
          onValueChange={(val: string) => {
            setUnidadeFilter(val);
            setPage(0);
          }}
        >
          <SelectTrigger size="sm" className="w-[200px] md:w-[280px]">
            <Building2 className="h-3.5 w-3.5 mr-1.5 text-primary" />
            <SelectValue placeholder="Unidade TOTVS" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todas as unidades</SelectItem>
            {(unidadesVendaList || []).map((uv: any) => (
              <SelectItem key={uv.code} value={uv.code}>
                {uv.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {unidadeFilter !== 'todas' && (
          <span className="text-xs text-muted-foreground">
            Filtrado por unidade
          </span>
        )}
      </div>

      {/* Table */}
      <div className="border rounded-lg overflow-x-auto">
        <Table className="min-w-[700px]">
          <TableHeader>
            <TableRow className="bg-muted/30">
              <TableHead className="w-8"></TableHead>
              <TableHead className="font-medium text-xs cursor-pointer select-none" onClick={() => toggleSort('nome')}>
                <span className="flex items-center">Organização<SortIcon col="nome" /></span>
              </TableHead>
              <TableHead className="font-medium text-xs">Plano</TableHead>
              <TableHead className="font-medium text-xs text-right cursor-pointer select-none" onClick={() => toggleSort('mrr')}>
                <span className="flex items-center justify-end">Contrato Lexos<SortIcon col="mrr" /></span>
              </TableHead>
              <TableHead className="font-medium text-xs text-right cursor-pointer select-none" onClick={() => toggleSort('faturamento')}>
                <span className="flex items-center justify-end">
                  Faturamento {latestFatLabel && <span className="text-muted-foreground ml-1">({latestFatLabel})</span>}
                  <SortIcon col="faturamento" />
                </span>
              </TableHead>
              {showReceitaCol && (
                <TableHead className="font-medium text-xs text-right">
                  <span className="flex items-center justify-end">Receita Contábil {latestFatLabel && <span className="text-muted-foreground font-normal ml-1">({latestFatLabel})</span>}</span>
                </TableHead>
              )}
              <TableHead className="font-medium text-xs text-right cursor-pointer select-none" onClick={() => toggleSort('ultimo_gmv')}>
                <span className="flex items-center justify-end">
                  GMV {latestGmvLabel && <span className="text-muted-foreground ml-1">({latestGmvLabel})</span>}
                  <SortIcon col="ultimo_gmv" />
                </span>
              </TableHead>
              <TableHead className="font-medium text-xs text-center">Contrato</TableHead>
              <TableHead className="font-medium text-xs text-center cursor-pointer select-none" onClick={() => toggleSort('total_clientes')}>
                <span className="flex items-center justify-center">Clientes<SortIcon col="total_clientes" /></span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {paginatedOrgs.length === 0 ? (
              <TableRow>
                <TableCell colSpan={showReceitaCol ? 9 : 8} className="text-center py-8 text-muted-foreground">
                  Nenhuma organização encontrada.
                </TableCell>
              </TableRow>
            ) : (
              paginatedOrgs.map((org: any) => (
                <OrgRow
                  key={org.organizacao_id}
                  org={org}
                  isExpanded={expandedRow === org.organizacao_id}
                  onToggle={() =>
                    setExpandedRow(
                      expandedRow === org.organizacao_id ? null : org.organizacao_id
                    )
                  }
                  latestFatLabel={latestFatLabel}
                  tipoFaturamento={tipoFaturamento}
                  showReceitaCol={showReceitaCol}
                />
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            Mostrando {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, filtered.length)} de {filtered.length}
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
            >
              Anterior
            </Button>
            <span className="text-xs">
              Página {page + 1} de {totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={page >= totalPages - 1}
            >
              Próxima
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function OrgRow({
  org,
  isExpanded,
  onToggle,
  latestFatLabel,
  tipoFaturamento,
  showReceitaCol,
}: {
  org: any;
  isExpanded: boolean;
  onToggle: () => void;
  latestFatLabel: string;
  tipoFaturamento: 'liquido' | 'bruto';
  showReceitaCol: boolean;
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
          <div className="flex items-center gap-1.5 flex-wrap">
            {org.nome || "—"}
            {Number(org.tem_pedidos) === 1 && getFatScenario(org) === 'nenhum' && (
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-amber-400 text-amber-600 bg-amber-50">
                Pedidos s/ Fat (nenhum)
              </Badge>
            )}
            {Number(org.tem_pedidos) === 1 && getFatScenario(org) === 'sem_lexos' && (
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-amber-400 text-amber-600 bg-amber-50">
                Pedidos s/ Fat (s/ Lexos)
              </Badge>
            )}
            {Number(org.tem_contrato_principal) === 1 && getFatScenario(org) === 'nenhum' && !isContratoNovo(org, latestFatLabel) && (
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-red-400 text-red-600 bg-red-50">
                Contrato s/ Fat (nenhum)
              </Badge>
            )}
            {Number(org.tem_contrato_principal) === 1 && getFatScenario(org) === 'sem_lexos' && !isContratoNovo(org, latestFatLabel) && (
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-red-400 text-red-600 bg-red-50">
                Contrato s/ Fat (s/ Lexos)
              </Badge>
            )}
            {isSemFatUltimoMes(org) && (
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-rose-400 text-rose-600 bg-rose-50">
                Sem fat último mês
              </Badge>
            )}

            {Number(org.cliente_nao_localizado) > 0 && (
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-orange-400 text-orange-600 bg-orange-50">
                Sem acesso ao faturamento
              </Badge>
            )}
            {Number(org.tem_fat_sem_contrato) === 1 && (
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-teal-400 text-teal-600 bg-teal-50">
                Fat s/ Contrato
              </Badge>
            )}
          </div>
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
        <TableCell className="text-right text-sm tabular-nums font-medium">
          {Number(org.faturamento) > 0 ? formatCurrency(org.faturamento) : "—"}
        </TableCell>
        {showReceitaCol && (
          <TableCell className="text-right text-sm tabular-nums font-medium text-muted-foreground">
            {Number(org.receita_contabil) > 0 ? formatCurrency(org.receita_contabil) : "—"}
          </TableCell>
        )}
        <TableCell className="text-right text-sm tabular-nums font-medium">
          {Number(org.ultimo_gmv) > 0 ? formatCurrency(org.ultimo_gmv) : "—"}
        </TableCell>
        <TableCell className="text-center">
          {Number(org.tem_contrato_ativo) ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-500 mx-auto" />
          ) : (
            <XCircle className="h-4 w-4 text-red-400 mx-auto" />
          )}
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
          <TableCell colSpan={8} className="p-0 bg-muted/10">
            <OrgDetail organizacaoId={org.organizacao_id} tipoFaturamento={tipoFaturamento} />
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

function OrgDetail({ organizacaoId, tipoFaturamento }: { organizacaoId: string; tipoFaturamento: 'liquido' | 'bruto' }) {
  const { data, isLoading } = trpc.organizacoesHub.detail.useQuery(
    { organizacaoId, tipoFaturamento },
    { enabled: !!organizacaoId }
  );
  const scrollRef = useRef<HTMLDivElement>(null);
  const [showContratos, setShowContratos] = useState(false);
  const [showContatos, setShowContatos] = useState(false);

  const { data: contatos, isLoading: isLoadingContatos } = trpc.contatos_crud.byOrganizacao.useQuery(
    { organizacaoId },
    { enabled: showContatos }
  );
  const [showUsageHistory, setShowUsageHistory] = useState<'anuncios' | 'produtos' | null>(null);
  const [pedidosBreakdownMonth, setPedidosBreakdownMonth] = useState<{ mes: string; ano: number } | null>(null);
  
  const { data: usageHistory } = trpc.organizacoesHub.usageHistory.useQuery(
    { tenantId: data?.tenantId ? Number(data.tenantId) : 0 },
    { enabled: !!showUsageHistory && !!data?.tenantId }
  );

  const { data: pedidosBreakdown, isLoading: isLoadingBreakdown } = trpc.organizacoesHub.pedidosBreakdown.useQuery(
    { tenantId: data?.tenantId ? Number(data.tenantId) : 0, mes: pedidosBreakdownMonth?.mes || '', ano: pedidosBreakdownMonth?.ano || 0 },
    { enabled: !!pedidosBreakdownMonth && !!data?.tenantId }
  );

  const [gmvBreakdownMonth, setGmvBreakdownMonth] = useState<{ mes: string; ano: number } | null>(null);
  const { data: gmvBreakdown, isLoading: isLoadingGmvBreakdown } = trpc.organizacoesHub.gmvBreakdown.useQuery(
    { tenantId: data?.tenantId ? Number(data.tenantId) : 0, mes: gmvBreakdownMonth?.mes || '', ano: gmvBreakdownMonth?.ano || 0 },
    { enabled: !!gmvBreakdownMonth && !!data?.tenantId }
  );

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

  // Build faturamento maps
  const fatMap = new Map<string, number>();
  const fatByAgrupadorMap = new Map<string, { agrupador: string; total: number }[]>();

  data.faturamento?.forEach((f: any) => {
    const key = competToKey(f.compet);
    if (key) fatMap.set(key, (fatMap.get(key) || 0) + f.total);
  });

  data.faturamentoByAgrupador?.forEach((f: any) => {
    const key = competToKey(f.compet);
    if (!key) return;
    const list = fatByAgrupadorMap.get(key) || [];
    list.push({ agrupador: f.agrupador, total: f.total });
    fatByAgrupadorMap.set(key, list);
  });

  // Merge all month columns (pedidos, gmv, faturamento)
  const allColumns = getAllMonthColumns(data.pedidos, data.gmv, data.faturamento);

  return (
    <div className="p-4 space-y-4">
      {/* Top section: Tenant ID + Info rápida */}
      <div className="grid grid-cols-1 lg:grid-cols-[auto_1fr] gap-4">
        {/* Coluna esquerda: dados complementares */}
        <div className="space-y-2 min-w-[180px]">
          <div className="grid grid-cols-2 lg:grid-cols-1 gap-2">
            <div>
              <p className="text-[9px] text-muted-foreground uppercase tracking-wider">Tenant ID</p>
              <p className="text-xs font-medium font-mono">{data.tenantId || '—'}</p>
            </div>
            <OrganizationOrderPackages organizacaoId={organizacaoId} />
            <OrganizationConsumptionCycle organizacaoId={organizacaoId} />
            <div>
              <p className="text-[9px] text-muted-foreground uppercase tracking-wider">Categoria Principal</p>
              <p className="text-xs font-medium">{data.categoriaPrincipal || '—'}</p>
            </div>
            <div>
              <p className="text-[9px] text-muted-foreground uppercase tracking-wider">Pedido Full</p>
              <p className="text-xs font-medium tabular-nums">{data.pedidoFull > 0 ? formatCurrency(data.pedidoFull) : '—'}</p>
            </div>
            <div>
              <p className="text-[9px] text-muted-foreground uppercase tracking-wider">Pedido Coleta</p>
              <p className="text-xs font-medium tabular-nums">{data.pedidoColeta > 0 ? formatCurrency(data.pedidoColeta) : '—'}</p>
            </div>
          </div>
          {/* Dados de Usage (Anúncios/Produtos/Última Atividade) */}
          {data.usageData && (
            <div className="pt-1">
              <p className="text-[9px] text-muted-foreground uppercase tracking-wider mb-1">Uso da Plataforma</p>
              <div className="space-y-0.5">
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="text-muted-foreground">Anúncios</span>
                  <button
                    onClick={() => setShowUsageHistory('anuncios')}
                    className="font-medium tabular-nums text-primary hover:underline cursor-pointer"
                  >
                    {data.usageData.anuncios.toLocaleString('pt-BR')}
                  </button>
                </div>
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="text-muted-foreground">Produtos</span>
                  <button
                    onClick={() => setShowUsageHistory('produtos')}
                    className="font-medium tabular-nums text-primary hover:underline cursor-pointer"
                  >
                    {data.usageData.produtos.toLocaleString('pt-BR')}
                  </button>
                </div>
                {data.usageData.ultimaAtividade && (
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="text-muted-foreground">Últ. Atividade</span>
                    <span className="font-medium tabular-nums">
                      {new Date(data.usageData.ultimaAtividade).toLocaleDateString('pt-BR')}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
          {/* Composição Contrato Lexos por agrupador */}
          {data.agrupadorTotals && data.agrupadorTotals.length > 0 && (
            <div className="pt-1">
              <p className="text-[9px] text-muted-foreground uppercase tracking-wider mb-1">Composição Contrato Lexos</p>
              <div className="space-y-0.5">
                {data.agrupadorTotals.map((item: any) => (
                  <div key={item.agrupador} className="flex items-center justify-between text-xs gap-2">
                    <span className="text-muted-foreground truncate max-w-[130px]">{item.agrupador}</span>
                    <span className="font-medium tabular-nums">{formatCurrency(item.total)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {/* Categoria Principal de Produtos */}
          {data.tenantId && (
            <CategoriaPrincipalSection tenantId={Number(data.tenantId)} />
          )}
        </div>

        {/* Coluna direita: tabela de pedidos/GMV/faturamento */}
        {allColumns.length > 0 && (
          <div className="relative overflow-x-auto" ref={scrollRef}>
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b">
                  <th className="text-left text-[9px] text-muted-foreground uppercase tracking-wider py-1 pr-3 whitespace-nowrap sticky left-0 z-10 bg-background min-w-[80px]">
                    &nbsp;
                  </th>
                  {allColumns.map((key) => (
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
                    <td className="py-1.5 pr-3 font-medium text-muted-foreground whitespace-nowrap sticky left-0 z-10 bg-background min-w-[80px]">
                      Pedidos
                    </td>
                    {(() => {
                      const pedMap = new Map<string, { quantidade: number; mes: string; ano: number }>();
                      data.pedidos.forEach((p: any) =>
                        pedMap.set(normalizeKey(p.mes, p.ano), { quantidade: Number(p.quantidade), mes: p.mes, ano: p.ano })
                      );
                      return allColumns.map((key) => (
                        <td
                          key={key}
                          className="text-center py-1.5 px-1.5 tabular-nums whitespace-nowrap"
                        >
                          {pedMap.has(key) ? (
                            <button
                              className="text-primary hover:underline font-medium cursor-pointer"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPedidosBreakdownMonth({ mes: pedMap.get(key)!.mes, ano: pedMap.get(key)!.ano });
                              }}
                            >
                              {pedMap.get(key)!.quantidade.toLocaleString("pt-BR")}
                            </button>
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
                  <tr className="border-b border-border/30">
                    <td className="py-1.5 pr-3 font-medium text-muted-foreground whitespace-nowrap sticky left-0 z-10 bg-background min-w-[80px]">
                      GMV
                    </td>
                    {(() => {
                      const gmvMap = new Map<string, { valor: number; mes: string; ano: number }>();
                      data.gmv.forEach((g: any) =>
                        gmvMap.set(normalizeKey(g.mes, g.ano), { valor: Number(g.valor), mes: g.mes, ano: g.ano })
                      );
                      return allColumns.map((key) => (
                        <td
                          key={key}
                          className="text-center py-1.5 px-1.5 tabular-nums whitespace-nowrap"
                        >
                          {gmvMap.has(key) ? (
                            <button
                              className="text-primary hover:underline font-medium cursor-pointer"
                              onClick={(e) => {
                                e.stopPropagation();
                                setGmvBreakdownMonth({ mes: gmvMap.get(key)!.mes, ano: gmvMap.get(key)!.ano });
                              }}
                            >
                              {formatCurrency(gmvMap.get(key)!.valor)}
                            </button>
                          ) : (
                            <span className="text-muted-foreground/40">—</span>
                          )}
                        </td>
                      ));
                    })()}
                  </tr>
                )}
                {/* Faturamento row */}
                {fatMap.size > 0 && (
                  <tr>
                    <td className="py-1.5 pr-3 font-medium text-muted-foreground whitespace-nowrap sticky left-0 z-10 bg-background min-w-[80px]">
                      Faturamento
                    </td>
                    {allColumns.map((key) => {
                      const val = fatMap.get(key);
                      const breakdown = fatByAgrupadorMap.get(key);
                      if (!val) {
                        return (
                          <td
                            key={key}
                            className="text-center py-1.5 px-1.5 tabular-nums whitespace-nowrap"
                          >
                            <span className="text-muted-foreground/40">—</span>
                          </td>
                        );
                      }
                      return (
                        <td
                          key={key}
                          className="text-center py-1.5 px-1.5 tabular-nums whitespace-nowrap"
                        >
                          <HoverCard openDelay={200} closeDelay={100}>
                            <HoverCardTrigger asChild>
                              <span className="cursor-default underline decoration-dotted underline-offset-2 decoration-muted-foreground/50">
                                {formatCurrency(val)}
                              </span>
                            </HoverCardTrigger>
                            <HoverCardContent className="w-auto min-w-[180px] p-3" side="top">
                              <p className="text-xs font-medium mb-2 text-muted-foreground">
                                Faturamento {key}
                              </p>
                              {breakdown && breakdown.length > 0 ? (
                                <div className="space-y-1">
                                  {breakdown
                                    .sort((a, b) => b.total - a.total)
                                    .map((item, idx) => (
                                      <div
                                        key={idx}
                                        className="flex justify-between gap-4 text-xs"
                                      >
                                        <span className="text-foreground truncate max-w-[140px]">
                                          {item.agrupador}
                                        </span>
                                        <span className="font-medium tabular-nums whitespace-nowrap">
                                          {formatCurrency(item.total)}
                                        </span>
                                      </div>
                                    ))}
                                  <div className="border-t pt-1 mt-1 flex justify-between gap-4 text-xs font-medium">
                                    <span>Total</span>
                                    <span className="tabular-nums">{formatCurrency(val)}</span>
                                  </div>
                                </div>
                              ) : (
                                <p className="text-xs text-muted-foreground">
                                  {formatCurrency(val)}
                                </p>
                              )}
                            </HoverCardContent>
                          </HoverCard>
                        </td>
                      );
                    })}
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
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
                className={`text-xs font-normal py-1 px-2 ${c.inconsistency_type === 'client_not_found' ? 'border-orange-400 bg-orange-50' : ''}`}
              >
                <span className="font-mono mr-1.5">{c.codigo_t}</span>
                {c.nome && (
                  <span className="text-muted-foreground">
                    — {c.nome}
                  </span>
                )}
                {c.inconsistency_type === 'client_not_found' && (
                  <span className="ml-1.5 text-[10px] text-orange-600 font-medium">
                    (sem acesso ao faturamento)
                  </span>
                )}
              </Badge>
            ))}
          </div>
        </div>
      )}

      {/* Dialog de Histórico de Usage */}
      <Dialog open={!!showUsageHistory} onOpenChange={(open) => !open && setShowUsageHistory(null)}>
        <DialogContent className="max-w-lg" onClick={(e) => e.stopPropagation()}>
          <DialogHeader>
            <DialogTitle>
              Histórico de {showUsageHistory === 'anuncios' ? 'Anúncios' : 'Produtos'}
            </DialogTitle>
          </DialogHeader>
          <div className="max-h-[400px] overflow-y-auto">
            {usageHistory && usageHistory.length > 0 ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">Mês/Ano</TableHead>
                    <TableHead className="text-xs text-right">{showUsageHistory === 'anuncios' ? 'Anúncios' : 'Produtos'}</TableHead>
                    <TableHead className="text-xs text-right">Últ. Atividade</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {usageHistory.map((row: any, idx: number) => (
                    <TableRow key={idx}>
                      <TableCell className="text-xs tabular-nums">
                        {String(row.mes).padStart(2, '0')}/{row.ano}
                      </TableCell>
                      <TableCell className="text-xs text-right tabular-nums font-medium">
                        {(showUsageHistory === 'anuncios' ? row.anuncios : row.produtos).toLocaleString('pt-BR')}
                      </TableCell>
                      <TableCell className="text-xs text-right tabular-nums text-muted-foreground">
                        {row.ultimaAtividade ? new Date(row.ultimaAtividade).toLocaleDateString('pt-BR') : '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-4">Nenhum histórico disponível.</p>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog de Pedidos por Plataforma (drill-down) */}
      <Dialog open={!!pedidosBreakdownMonth} onOpenChange={(open) => !open && setPedidosBreakdownMonth(null)}>
        <DialogContent className="max-w-md" onClick={(e) => e.stopPropagation()}>
          <DialogHeader>
            <DialogTitle>
              Pedidos por Canal — {pedidosBreakdownMonth?.mes}/{pedidosBreakdownMonth?.ano}
            </DialogTitle>
          </DialogHeader>
          <div className="max-h-[400px] overflow-y-auto">
            {isLoadingBreakdown ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : pedidosBreakdown && pedidosBreakdown.length > 0 ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">Canal</TableHead>
                    <TableHead className="text-xs text-center">Tipo</TableHead>
                    <TableHead className="text-xs text-right">Pedidos</TableHead>
                    <TableHead className="text-xs text-right">%</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(() => {
                    const totalPedidos = pedidosBreakdown.reduce((sum: number, r: any) => sum + r.quantidade, 0);
                    return pedidosBreakdown.map((row: any, idx: number) => (
                      <TableRow key={idx}>
                        <TableCell className="text-xs font-medium">
                          {row.plataformaLabel || row.plataforma || '—'}
                        </TableCell>
                        <TableCell className="text-xs text-center">
                          <Badge variant={row.isFulfillment ? 'default' : 'outline'} className="text-[10px] px-1.5 py-0">
                            {row.isFulfillment ? 'Full' : 'Coleta'}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-right tabular-nums font-medium">
                          {row.quantidade.toLocaleString('pt-BR')}
                        </TableCell>
                        <TableCell className="text-xs text-right tabular-nums text-muted-foreground">
                          {totalPedidos > 0 ? ((row.quantidade / totalPedidos) * 100).toFixed(1) : '0.0'}%
                        </TableCell>
                      </TableRow>
                    ));
                  })()}
                  {/* Total row */}
                  <TableRow className="border-t-2">
                    <TableCell className="text-xs font-bold" colSpan={2}>Total</TableCell>
                    <TableCell className="text-xs text-right tabular-nums font-bold">
                      {pedidosBreakdown.reduce((sum: number, r: any) => sum + r.quantidade, 0).toLocaleString('pt-BR')}
                    </TableCell>
                    <TableCell className="text-xs text-right tabular-nums font-bold">100%</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-4">Nenhum detalhe por plataforma disponível para este mês.</p>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog de GMV por Plataforma (drill-down) */}
      <Dialog open={!!gmvBreakdownMonth} onOpenChange={(open) => !open && setGmvBreakdownMonth(null)}>
        <DialogContent className="max-w-md" onClick={(e) => e.stopPropagation()}>
          <DialogHeader>
            <DialogTitle>
              GMV por Canal — {gmvBreakdownMonth?.mes}/{gmvBreakdownMonth?.ano}
            </DialogTitle>
          </DialogHeader>
          <div className="max-h-[400px] overflow-y-auto">
            {isLoadingGmvBreakdown ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : gmvBreakdown && gmvBreakdown.length > 0 ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">Canal</TableHead>
                    <TableHead className="text-xs text-center">Tipo</TableHead>
                    <TableHead className="text-xs text-right">GMV</TableHead>
                    <TableHead className="text-xs text-right">%</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(() => {
                    const totalGmv = gmvBreakdown.reduce((sum: number, r: any) => sum + r.valor, 0);
                    return gmvBreakdown.map((row: any, idx: number) => (
                      <TableRow key={idx}>
                        <TableCell className="text-xs font-medium">
                          {row.plataformaLabel || row.plataforma || '—'}
                        </TableCell>
                        <TableCell className="text-xs text-center">
                          <Badge variant={row.isFulfillment ? 'default' : 'outline'} className="text-[10px] px-1.5 py-0">
                            {row.isFulfillment ? 'Full' : 'Coleta'}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-right tabular-nums font-medium">
                          {formatCurrency(row.valor)}
                        </TableCell>
                        <TableCell className="text-xs text-right tabular-nums text-muted-foreground">
                          {totalGmv > 0 ? ((row.valor / totalGmv) * 100).toFixed(1) : '0.0'}%
                        </TableCell>
                      </TableRow>
                    ));
                  })()}
                  {/* Total row */}
                  <TableRow className="border-t-2">
                    <TableCell className="text-xs font-bold" colSpan={2}>Total</TableCell>
                    <TableCell className="text-xs text-right tabular-nums font-bold">
                      {formatCurrency(gmvBreakdown.reduce((sum: number, r: any) => sum + r.valor, 0))}
                    </TableCell>
                    <TableCell className="text-xs text-right tabular-nums font-bold">100%</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-4">Nenhum detalhe por plataforma disponível para este mês.</p>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Contatos - Collapsible */}
      <div>
        <button
          className="flex items-center gap-2 text-xs font-medium text-muted-foreground uppercase tracking-wider hover:text-foreground transition-colors"
          onClick={(e) => {
            e.stopPropagation();
            setShowContatos(!showContatos);
          }}
        >
          <Mail className="h-3.5 w-3.5" />
          Contatos
          {showContatos ? (
            <ChevronDown className="h-3 w-3" />
          ) : (
            <ChevronRight className="h-3 w-3" />
          )}
        </button>
        {showContatos && (
          <div className="border rounded-md overflow-hidden mt-2">
            {isLoadingContatos ? (
              <div className="flex items-center justify-center py-4">
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              </div>
            ) : contatos && (contatos as any[]).length > 0 ? (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="text-[10px] whitespace-nowrap">Código T</TableHead>
                      <TableHead className="text-[10px] whitespace-nowrap">Nome</TableHead>
                      <TableHead className="text-[10px] whitespace-nowrap">E-mail</TableHead>
                      <TableHead className="text-[10px] whitespace-nowrap">Telefone</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(contatos as any[]).map((c: any) => (
                      <TableRow key={c.id} className="hover:bg-transparent">
                        <TableCell className="text-xs font-mono">{c.codigo_t}</TableCell>
                        <TableCell className="text-xs">{c.nome || '—'}</TableCell>
                        <TableCell className="text-xs">
                          {c.email ? (
                            <a href={`mailto:${c.email}`} className="text-primary hover:underline">{c.email}</a>
                          ) : '—'}
                        </TableCell>
                        <TableCell className="text-xs">{c.telefone || '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground text-center py-3">Nenhum contato cadastrado para esta organização.</p>
            )}
          </div>
        )}
      </div>

      {/* Contatos Internos - Collapsible */}
      <ContatosInternosSection clientes={data.clientes} />

      {/* Contratos vigentes/históricos - Collapsible */}
      {data.contratos && data.contratos.length > 0 && (
        <div>
          <button
            className="flex items-center gap-2 text-xs font-medium text-muted-foreground uppercase tracking-wider hover:text-foreground transition-colors"
            onClick={(e) => {
              e.stopPropagation();
              setShowContratos(!showContratos);
            }}
          >
            <FileText className="h-3.5 w-3.5" />
            Contratos ({data.contratos.length})
            {Number(data.contratosAtivosCount) > 0 && (
              <Badge variant="outline" className="text-[9px] normal-case tracking-normal border-emerald-300 bg-emerald-50 text-emerald-700">
                {data.contratosAtivosCount} ativos
              </Badge>
            )}
            {Number(data.contratosCanceladosCount) > 0 && (
              <Badge variant="outline" className="text-[9px] normal-case tracking-normal border-red-300 bg-red-50 text-red-700">
                {data.contratosCanceladosCount} cancelados
              </Badge>
            )}
            {showContratos ? (
              <ChevronDown className="h-3 w-3" />
            ) : (
              <ChevronRight className="h-3 w-3" />
            )}
          </button>
          {showContratos && (
            <div className="border rounded-md overflow-hidden mt-2">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="text-[10px] whitespace-nowrap">Cliente</TableHead>
                      <TableHead className="text-[10px] whitespace-nowrap">Produto</TableHead>
                      <TableHead className="text-[10px] whitespace-nowrap">Tipo Contrato</TableHead>
                      <TableHead className="text-[10px] whitespace-nowrap hidden md:table-cell">Assinatura</TableHead>
                      <TableHead className="text-[10px] whitespace-nowrap">Status</TableHead>
                      <TableHead className="text-[10px] whitespace-nowrap">Cancelamento</TableHead>
                      <TableHead className="text-[10px] whitespace-nowrap">Fim aviso prévio</TableHead>
                      <TableHead className="text-[10px] text-right whitespace-nowrap">Valor</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.contratos.map((c: any, idx: number) => (
                      <TableRow key={`${c.id}-${idx}`} className="hover:bg-transparent">
                        <TableCell className="text-xs font-mono">
                          {c.codigoT}
                        </TableCell>
                        <TableCell className="text-xs max-w-[200px] truncate">
                          {c.descricaoProduto || c.codigoProduto}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {c.tipoContrato || "—"}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground hidden md:table-cell whitespace-nowrap">
                          {formatContractDate(c.dataAssinaturaItem)}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col items-start gap-1">
                            <Badge variant="outline" className={`text-[10px] ${contractStatusClass(c.statusContrato)}`}>
                              {c.statusContrato || "SEM STATUS"}
                            </Badge>
                            {c.statusCancelamento && !(
                              String(c.statusContrato || "").toUpperCase() === "CANCELADO"
                              && String(c.statusCancelamento).toUpperCase() === "CANCELADO"
                            ) ? (
                              <Badge
                                variant="outline"
                                className={`text-[9px] ${String(c.statusCancelamento).toUpperCase() === "CANCELADO"
                                  ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                                  : "border-amber-300 bg-amber-50 text-amber-800"}`}
                              >
                                {String(c.statusCancelamento).toUpperCase() === "CANCELADO"
                                  ? "SOLICITAÇÃO DE CANCELAMENTO DESFEITA"
                                  : `CANCELAMENTO ${String(c.statusCancelamento).toUpperCase()}`}
                              </Badge>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                          {String(c.statusContrato || "").toUpperCase() === "CANCELADO" || (
                            Boolean(c.statusCancelamento)
                            && String(c.statusCancelamento).toUpperCase() !== "CANCELADO"
                          )
                            ? (
                              <div className="flex flex-col gap-0.5">
                                <span>{formatContractDate(c.dataCancelamento)}</span>
                                {Boolean(c.dataCancelamentoInferida) && c.dataCancelamento ? (
                                  <span className="text-[9px] text-amber-700" title="Data específica de cancelamento ausente; usando data da situação do contrato.">
                                    data da situação
                                  </span>
                                ) : null}
                              </div>
                            )
                            : "—"}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                          {String(c.statusContrato || "").toUpperCase() === "CANCELADO" || (
                            Boolean(c.statusCancelamento)
                            && String(c.statusCancelamento).toUpperCase() !== "CANCELADO"
                          )
                            ? formatContractDate(c.fimAvisoPrevio)
                            : "—"}
                        </TableCell>
                        <TableCell className="text-xs text-right tabular-nums whitespace-nowrap">
                          {formatCurrency(c.valorTotalContrato)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Contatos Internos Section ───
function ContatosInternosSection({ clientes }: { clientes: any[] }) {
  const [show, setShow] = useState(false);
  const [reimporting, setReimporting] = useState(false);
  const [extensionInstalled, setExtensionInstalled] = useState(false);
  // Collect all codigo_t from clientes
  const codigosT = useMemo(() => clientes?.map((c: any) => c.codigo_t).filter(Boolean) || [], [clientes]);
  const firstCodT = codigosT[0] || '';

  // Check if extension is installed
  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if (event.data?.type === 'BA360_EXTENSION_STATUS' && event.data?.installed) {
        setExtensionInstalled(true);
      }
    };
    window.addEventListener('message', handler);
    window.postMessage({ type: 'BA360_CHECK_EXTENSION' }, '*');
    // Timeout: if no response in 1s, extension is not installed
    const timeout = setTimeout(() => {
      window.removeEventListener('message', handler);
    }, 1000);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener('message', handler);
    };
  }, []);
  
  // Query contatos internos for ALL codigos_t of this org
  const { data: contatosInternos, isLoading, refetch } = trpc.contatosInternos.byCodigosT.useQuery(
    { codigosT },
    { enabled: show && codigosT.length > 0 }
  );

  const handleReimport = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setReimporting(true);
    let totalExt = 0, totalInt = 0, totalUv = 0;
    let errors: string[] = [];
    
    for (const codT of codigosT) {
      try {
        const result = await new Promise<any>((resolve) => {
          const handler = (event: MessageEvent) => {
            if (event.data?.type === 'BA360_REIMPORT_SINGLE_RESULT' && event.data?.codT === codT) {
              window.removeEventListener('message', handler);
              resolve(event.data);
            }
          };
          window.addEventListener('message', handler);
          window.postMessage({ type: 'BA360_REIMPORT_SINGLE', codT }, '*');
          // Timeout after 60s
          setTimeout(() => {
            window.removeEventListener('message', handler);
            resolve({ success: false, error: 'Timeout' });
          }, 60000);
        });
        if (result.success) {
          totalExt += result.contatosExternos || 0;
          totalInt += result.contatosInternos || 0;
          totalUv += result.unidadesVenda || 0;
        } else {
          errors.push(`${codT}: ${result.error}`);
        }
      } catch (err: any) {
        errors.push(`${codT}: ${err.message}`);
      }
    }
    
    setReimporting(false);
    if (errors.length > 0) {
      toast.error(`Erros: ${errors.join(', ')}`);
    }
    if (totalInt > 0 || totalExt > 0 || totalUv > 0) {
      toast.success(`Reimportado: ${totalInt} internos, ${totalExt} externos, ${totalUv} unidades`);
    } else if (errors.length === 0) {
      toast.info('Nenhum dado encontrado no Empodera para estes clientes.');
    }
    refetch();
  };

  if (!codigosT.length) return null;

  return (
    <div>
      <div className="flex items-center gap-2">
        <button
          className="flex items-center gap-2 text-xs font-medium text-muted-foreground uppercase tracking-wider hover:text-foreground transition-colors"
          onClick={(e) => {
            e.stopPropagation();
            setShow(!show);
          }}
        >
          <Users className="h-3.5 w-3.5" />
          Contatos Internos
          {show ? (
            <ChevronDown className="h-3 w-3" />
          ) : (
            <ChevronRight className="h-3 w-3" />
          )}
        </button>
        {extensionInstalled && (
          <button
            className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-primary transition-colors disabled:opacity-50"
            onClick={handleReimport}
            disabled={reimporting}
            title="Reimportar contatos deste cliente via extensão"
          >
            {reimporting ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <RefreshCw className="h-3 w-3" />
            )}
            {reimporting ? 'Importando...' : 'Reimportar'}
          </button>
        )}
      </div>
      {show && (
        <div className="border rounded-md overflow-hidden mt-2">
          {isLoading ? (
            <div className="flex items-center justify-center py-4">
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            </div>
          ) : contatosInternos && (contatosInternos as any[]).length > 0 ? (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="text-[10px] whitespace-nowrap">Tipo</TableHead>
                    <TableHead className="text-[10px] whitespace-nowrap">Nome</TableHead>
                    <TableHead className="text-[10px] whitespace-nowrap">E-mail</TableHead>
                    <TableHead className="text-[10px] whitespace-nowrap">Telefone</TableHead>
                    <TableHead className="text-[10px] whitespace-nowrap">Unidade</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(contatosInternos as any[]).map((ci: any) => (
                    <TableRow key={ci.id} className="hover:bg-transparent">
                      <TableCell className="text-xs">
                        <Badge variant="outline" className="text-[10px] font-normal">{ci.tipo || '—'}</Badge>
                      </TableCell>
                      <TableCell className="text-xs">{ci.nome || '—'}</TableCell>
                      <TableCell className="text-xs">
                        {ci.email ? (
                          <a href={`mailto:${ci.email}`} className="text-primary hover:underline">{ci.email}</a>
                        ) : '—'}
                      </TableCell>
                      <TableCell className="text-xs">{ci.telefone || '—'}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{ci.unidadeVendaCode || '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground text-center py-3">Nenhum contato interno vinculado.</p>
          )}
        </div>
      )}
    </div>
  );
}

// Helper: convert compet "MM/YYYY" to normalized key "MMM/YYYY" (e.g. "01/2025" -> "JAN/2025")
const MONTH_NAMES = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];

function competToKey(compet: string): string | null {
  if (!compet) return null;
  const parts = compet.split("/");
  if (parts.length !== 2) return null;
  const monthNum = parseInt(parts[0], 10);
  const year = parseInt(parts[1], 10);
  if (isNaN(monthNum) || isNaN(year) || monthNum < 1 || monthNum > 12) return null;
  return `${MONTH_NAMES[monthNum - 1]}/${year}`;
}

// Helper: normalize month key from mes/ano
function normalizeKey(mes: string, ano: number): string {
  return `${mes.substring(0, 3).toUpperCase()}/${ano}`;
}

// Helper: get all sorted month columns from pedidos, gmv, and faturamento arrays
function getAllMonthColumns(pedidos: any[], gmv: any[], faturamento: any[]): string[] {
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

  faturamento?.forEach((f: any) => {
    const key = competToKey(f.compet);
    if (key && !monthSet.has(key)) {
      const parts = f.compet.split("/");
      const monthNum = parseInt(parts[0], 10);
      const year = parseInt(parts[1], 10);
      monthSet.set(key, year * 100 + monthNum);
    }
  });

  return Array.from(monthSet.entries())
    .sort((a, b) => a[1] - b[1])
    .map(([key]) => key);
}

// ========== Categoria Principal Section ==========
function CategoriaPrincipalSection({ tenantId }: { tenantId: number }) {
  const { data: categorias, isLoading } = trpc.analytics.hubCategoriasTop.useQuery(
    { tenantId, limit: 3 },
    { enabled: !!tenantId }
  );

  if (isLoading) {
    return (
      <div className="pt-1">
        <p className="text-[9px] text-muted-foreground uppercase tracking-wider mb-1">Categoria Principal</p>
        <Skeleton className="h-4 w-24" />
      </div>
    );
  }

  if (!categorias || categorias.length === 0) {
    return null;
  }

  const top1 = categorias[0];

  return (
    <div className="pt-1">
      <p className="text-[9px] text-muted-foreground uppercase tracking-wider mb-1">Categoria Principal</p>
      <Popover>
        <PopoverTrigger asChild>
          <button className="flex items-center gap-1.5 text-xs text-primary hover:underline cursor-pointer">
            <Tag className="h-3 w-3" />
            <span className="truncate max-w-[140px]">{top1.categoria_raiz}</span>
            <span className="text-muted-foreground">({top1.percentual_vendas}%)</span>
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-72 p-3" align="start">
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Top 3 Categorias (últimos 30 dias)</p>
            <div className="space-y-2">
              {categorias.map((cat: any, idx: number) => (
                <div key={idx} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="truncate max-w-[160px] font-medium">{cat.categoria_raiz}</span>
                    <span className="text-muted-foreground tabular-nums">{cat.percentual_vendas}%</span>
                  </div>
                  <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary rounded-full transition-all"
                      style={{ width: `${Math.min(100, cat.percentual_vendas)}%` }}
                    />
                  </div>
                  <p className="text-[10px] text-muted-foreground">{cat.vendas} vendas</p>
                </div>
              ))}
            </div>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
