import { useRef, useState } from "react";
import { MAX_PACKAGE_IMPORT_ROWS } from "@shared/orderPackages";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import {
  canManageOrderPackages,
  formatOrderPackageOrders,
  getOrderPackageCoverage,
  getOrderPackagesImportTextError,
} from "@/lib/orderPackages";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Loader2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";

const STATUS_LABELS = {
  ready: "Pronta",
  error: "Erro — ignorada",
  unchanged: "Sem alteração",
  duplicate: "Duplicada — ignorada",
} as const;
const PAGE_SIZE = 50;

export default function OrderPackagesImportTab() {
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const previewMutation = trpc.orderPackages.previewImport.useMutation();
  const commitMutation = trpc.orderPackages.commitImport.useMutation();
  const [text, setText] = useState("");
  const textRef = useRef(text);
  const previewRequest = useRef(0);
  const [snapshot, setSnapshot] = useState<{
    text: string;
    data: NonNullable<typeof previewMutation.data>;
  } | null>(null);
  const [result, setResult] = useState<NonNullable<
    typeof commitMutation.data
  > | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const canManage = canManageOrderPackages(user?.role);
  const textError = getOrderPackagesImportTextError(text);
  const preview = snapshot?.text === text ? snapshot.data : null;
  const totalPages = Math.max(
    1,
    Math.ceil((preview?.rows.length ?? 0) / PAGE_SIZE)
  );

  function changeText(value: string) {
    if (commitMutation.isPending) return;
    textRef.current = value;
    previewRequest.current += 1;
    setText(value);
    setSnapshot(null);
    setResult(null);
    setError(null);
    setPage(0);
    previewMutation.reset();
    commitMutation.reset();
  }

  async function loadPreview() {
    if (
      !canManage ||
      textError ||
      previewMutation.isPending ||
      commitMutation.isPending
    )
      return;
    const submittedText = text;
    const request = ++previewRequest.current;
    setSnapshot(null);
    setResult(null);
    setError(null);
    setPage(0);
    try {
      const data = await previewMutation.mutateAsync({ text: submittedText });
      if (
        request === previewRequest.current &&
        submittedText === textRef.current
      ) {
        setSnapshot({ text: submittedText, data });
      }
    } catch (cause) {
      if (request === previewRequest.current)
        setError(
          cause instanceof Error
            ? cause.message
            : "Não foi possível pré-visualizar os pacotes."
        );
    }
  }

  async function commit() {
    if (
      !canManage ||
      !snapshot ||
      snapshot.text !== text ||
      !preview?.readyCount ||
      result ||
      commitMutation.isPending ||
      previewMutation.isPending
    )
      return;
    const expectedRevisions = preview.rows.flatMap(row =>
      row.status === "ready" && row.organizacaoId
        ? [
            {
              organizacaoId: row.organizacaoId,
              revisionId: row.expectedRevisionId,
            },
          ]
        : []
    );
    setError(null);
    try {
      const output = await commitMutation.mutateAsync({
        text: snapshot.text,
        expectedRevisions,
      });
      setResult(output);
      void utils.orderPackages.current.invalidate();
      void utils.orderPackages.history.invalidate();
      previewMutation.reset();
      toast.success(`${output.inserted} nova(s) versão(ões) registrada(s).`);
    } catch (cause) {
      setSnapshot(null);
      setError(
        `${cause instanceof Error ? cause.message : "Não foi possível confirmar a importação."} Gere uma nova prévia e confira os valores atuais antes de tentar novamente.`
      );
    }
  }

  if (!canManage)
    return (
      <p className="text-sm text-muted-foreground">
        Seu perfil não permite importar pacotes de pedidos.
      </p>
    );

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-sm font-semibold">Pacotes de pedidos</h2>
        <p className="text-xs text-muted-foreground">
          Cada alteração adiciona uma versão ao histórico da organização, com
          usuário, data e origem. Registros anteriores são preservados, sem
          vigência retroativa. Valores repetidos não criam nova versão.
        </p>
      </div>
      <div className="rounded-md border bg-muted/30 p-3 space-y-2 text-xs">
        <p className="font-medium">Layout (colunas separadas por tabulação)</p>
        <pre className="overflow-x-auto font-mono text-[11px]">
          {
            "Código do cliente\tOrganização ID\tPacote de pedidos Coleta\tPacote de pedidos Full"
          }
        </pre>
        <p className="text-muted-foreground">
          Código do cliente ou Organização ID pode ficar vazio, mas não ambos.
          Com cabeçalho, informe uma ou ambas as colunas de pacotes, Coleta e
          Full. Sem cabeçalho, use as 4 colunas; o layout antigo de 3 colunas
          continua aceito, com Pacote de pedidos representando Coleta.
        </p>
        <p className="text-muted-foreground">
          Também aceito com cabeçalho: COD TOTVS / Limite Full / Limite Coleta,
          nessa ordem. Não é necessário incluir Organização ID nesse layout.
        </p>
        <p className="text-muted-foreground">
          Coluna de pacote omitida preserva o valor atual; célula vazia em
          coluna presente indica sem pacote.
        </p>
        <p className="text-muted-foreground">
          Coluna Full vazia = sem pacote Full separado. Layout antigo sem coluna
          Full não altera o pacote Full já registrado. Apenas Coleta cadastrada
          = pacote compartilhado entre Coleta e Full; ambos cadastrados =
          pacotes separados. Só Full é permitido, sem criar pacote de Coleta.
        </p>
        <p className="text-muted-foreground">
          Inteiros de 0 a 2147483647. Milhar como 1.000 é aceito; decimais não.
          Zero é válido; vazio não é zero. Informe ao menos um pacote. Limite:{" "}
          {MAX_PACKAGE_IMPORT_ROWS.toLocaleString("pt-BR")} linhas de dados e
          100000 caracteres por importação.
        </p>
        <p className="text-muted-foreground">
          A prévia resolve nome e ID no servidor. Vínculos ambíguos são erros:
          informe a organização explicitamente, sem seleção automática.
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="order-packages-import-text" className="text-xs">
          Dados de pacotes de pedidos
        </Label>
        <Textarea
          id="order-packages-import-text"
          value={text}
          onChange={event => changeText(event.target.value)}
          disabled={commitMutation.isPending}
          className="min-h-[160px] font-mono text-xs"
          placeholder={
            "Código do cliente\tOrganização ID\tPacote de pedidos Coleta\tPacote de pedidos Full\nCOD-exemplo\t\t1000\t\n\tID-da-organização\t\t0"
          }
          aria-describedby="order-packages-import-limit"
          aria-invalid={!!text.trim() && !!textError}
        />
        <p
          id="order-packages-import-limit"
          className={`text-[11px] ${text.trim() && textError ? "text-destructive" : "text-muted-foreground"}`}
        >
          {text.trim() && textError
            ? textError
            : `${text.length.toLocaleString("pt-BR")} / 100000 caracteres. Alterar o texto invalida a prévia.`}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant={preview ? "outline" : "default"}
            onClick={() => void loadPreview()}
            disabled={
              !!textError ||
              previewMutation.isPending ||
              commitMutation.isPending
            }
          >
            {previewMutation.isPending ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Eye className="mr-1.5 h-3.5 w-3.5" />
            )}
            {previewMutation.isPending
              ? "Validando..."
              : preview || result
                ? "Atualizar prévia"
                : "Pré-visualizar"}
          </Button>
          {text && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => changeText("")}
              disabled={commitMutation.isPending}
            >
              Limpar
            </Button>
          )}
        </div>
      </div>
      {error && (
        <div
          role="alert"
          className="space-y-2 rounded-md border border-destructive/30 p-3 text-xs"
        >
          <p className="text-destructive">{error}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadPreview()}
            disabled={
              !!textError ||
              previewMutation.isPending ||
              commitMutation.isPending
            }
          >
            Tentar prévia novamente
          </Button>
        </div>
      )}
      {preview && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2" aria-live="polite">
            <Badge variant="secondary" className="text-xs">
              {preview.readyCount} prontas
            </Badge>
            <Badge variant="outline" className="text-xs">
              {preview.unchangedCount} sem alteração
            </Badge>
            <Badge variant="outline" className="text-xs">
              {preview.duplicateCount} duplicadas
            </Badge>
            <Badge variant="outline" className="text-xs text-destructive">
              {preview.errorCount} com erro
            </Badge>
          </div>
          {preview.errorCount > 0 && (
            <p className="flex items-start gap-1.5 text-xs text-amber-700">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Linhas com erro serão ignoradas. Somente linhas prontas de
              organizações únicas serão importadas após confirmação.
            </p>
          )}
          <div className="rounded-md border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-[10px]">Linha</TableHead>
                  <TableHead className="text-[10px]">
                    Código do cliente
                  </TableHead>
                  <TableHead className="text-[10px]">
                    Organização resolvida
                  </TableHead>
                  <TableHead className="text-[10px]">
                    Coleta: antes → depois
                  </TableHead>
                  <TableHead className="text-[10px]">
                    Full: antes → depois
                  </TableHead>
                  <TableHead className="text-[10px]">
                    Situação / mensagem
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {preview.rows
                  .slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
                  .map(row => (
                    <TableRow key={row.line}>
                      <TableCell className="text-xs font-mono">
                        {row.line}
                      </TableCell>
                      <TableCell className="text-xs">
                        {row.codigoT ?? "—"}
                      </TableCell>
                      <TableCell className="text-xs">
                        <p>{row.organizationName ?? "Não resolvida"}</p>
                        <p className="text-[10px] font-mono text-muted-foreground">
                          {row.organizacaoId ?? "—"}
                        </p>
                      </TableCell>
                      <TableCell className="text-xs tabular-nums">
                        {formatOrderPackageOrders(row.previousOrders)} →{" "}
                        {row.status === "error"
                          ? "Não validado"
                          : formatOrderPackageOrders(
                              row.ordersProvided
                                ? row.orders
                                : row.previousOrders
                            )}
                        {row.status !== "error" && !row.ordersProvided && (
                          <p className="text-[10px] text-muted-foreground">
                            Coluna omitida; Coleta preservado.
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="text-xs tabular-nums">
                        {formatOrderPackageOrders(row.previousFullOrders)} →{" "}
                        {row.status === "error"
                          ? "Não validado"
                          : formatOrderPackageOrders(
                              row.fullOrdersProvided
                                ? row.fullOrders
                                : row.previousFullOrders
                            )}
                        {row.status !== "error" && !row.fullOrdersProvided && (
                          <p className="text-[10px] text-muted-foreground">
                            Coluna omitida; Full preservado.
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="text-xs whitespace-normal min-w-48">
                        <p
                          className={
                            row.status === "error"
                              ? "text-destructive font-medium"
                              : "font-medium"
                          }
                        >
                          {STATUS_LABELS[row.status]}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {row.message}
                        </p>
                        {row.status !== "error" && (
                          <p className="text-[11px] text-muted-foreground">
                            {getOrderPackageCoverage(
                              row.ordersProvided
                                ? row.orders
                                : row.previousOrders,
                              row.fullOrdersProvided
                                ? row.fullOrders
                                : row.previousFullOrders
                            )}
                          </p>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                {!preview.rows.length && (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="py-6 text-center text-xs text-muted-foreground"
                    >
                      Nenhuma linha de dados encontrada.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          {totalPages > 1 && (
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                Página {page + 1} de {totalPages} · {preview.rows.length} linhas
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage(page - 1)}
                  disabled={page === 0}
                >
                  Anterior
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage(page + 1)}
                  disabled={page + 1 >= totalPages}
                >
                  Próxima
                </Button>
              </div>
            </div>
          )}
          {!result && (
            <div className="space-y-2 rounded-md border bg-muted/20 p-3">
              <p className="text-xs text-muted-foreground">
                Confirme os nomes, IDs e valores acima. Erros, duplicadas e
                valores sem alteração não geram versões.
              </p>
              <Button
                size="sm"
                onClick={() => void commit()}
                disabled={
                  !preview.readyCount ||
                  commitMutation.isPending ||
                  previewMutation.isPending
                }
              >
                {commitMutation.isPending ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="mr-1.5 h-3.5 w-3.5" />
                )}
                {commitMutation.isPending
                  ? "Registrando versões..."
                  : `Confirmar importação de ${preview.readyCount} pacote(s)`}
              </Button>
              {!preview.readyCount && (
                <p className="text-xs text-muted-foreground">
                  Nenhuma linha pronta para importar. Corrija os erros ou
                  informe valores diferentes.
                </p>
              )}
            </div>
          )}
        </div>
      )}
      {result && (
        <div className="space-y-3 rounded-md border p-3" role="status">
          <p className="flex items-center gap-1.5 text-sm font-medium">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            Resultado da importação
          </p>
          <p className="text-xs">
            {result.inserted} versões adicionadas · {result.unchanged} sem
            alteração · {result.duplicates} duplicadas · {result.errors.length}{" "}
            linhas com erro · {result.total} linhas processadas
          </p>
          <p className="text-xs text-muted-foreground">
            A tabela acima mantém a prévia utilizada. Linhas não prontas foram
            ignoradas. Para nova tentativa, atualize a prévia.
          </p>
          {!!result.errors.length && (
            <div className="rounded-md border overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-[10px]">
                      Linha ignorada
                    </TableHead>
                    <TableHead className="text-[10px]">Erro</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.errors.map((item, index) => (
                    <TableRow key={`${item.line}-${index}`}>
                      <TableCell className="text-xs font-mono">
                        {item.line}
                      </TableCell>
                      <TableCell className="text-xs text-destructive whitespace-normal">
                        {item.message}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
