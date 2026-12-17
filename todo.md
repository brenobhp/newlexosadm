# Base Ativa 360 — TODO

## Relatórios — submenus e apuração de pedidos excedentes — 17/12/2026
- [x] Restabelecer preview após migração Webdev: `web` gerenciado via `pnpm dev`, porta 3000, HTTP200 local/público e manifesto JSON com 18 rotas; preservar repositório/stack/arquivos
- [x] Criar submenus Clientes cancelados e Pedidos excedentes, com rotas próprias; `/relatorios` mantém relatório antigo, lógica/filtros/contatos/cópia e guard viewer preservados; navegação recolhida/mobile e por teclado
- [x] Relatório por organização lógica, com nomes de clientes, todos Códigos T, plano HUB corrente, limites Coleta/Full, consumo diário no ciclo, excedentes por tipo, tarifas contratuais e valor apurado
- [x] Regras expressamente aprovadas pelo usuário: competência pelo encerramento; Inbound padrão 21 anterior–20 atual e AR/TOTVS 1–último dia real; pacote compartilhado abate Coleta primeiro, saldo cobre Full
- [x] Configuração persistente por organização em tabela própria, defaults em leitura sem backfill; editor no detalhe HUB admin/contract_admin, sessão obrigatória, revisão UUID/CAS e locks, reset do override restaura canal atual; integrações externas negadas
- [x] Criar/testar migração 0040 em TiDB efêmero; aplicar ao banco real SOMENTE CREATE TABLE de `organization_consumption_settings` (zero registros reais). Não usar migrate geral: histórico real só registra migração inicial; anteriores já aplicadas manualmente. Nenhum INSERT/UPDATE/DELETE em dados reais
- [x] Preservar null distinto de zero, pacotes separados/compartilhados/Full-only; Full sem tarifa usa Coleta mas coluna permanece vazia; Full conflitante não recebe fallback e tarifas distintas não são somadas/escolhidas
- [x] Deduplicar tenant/organização/Código T antes do consumo; tenant com várias organizações, sem vínculo, sem fatos diários ou ciclo sem base/liberação completa fica pendente, sem consumo zero/cobrança inferidos. Excluir tenants teste
- [x] Filtros combináveis busca/plano/pendências/excedentes, meses em abas horizontais e último disponível liberado por padrão; linhas laranja, cabeçalho/rodapé fixos e scroll bidirecional; totais somente filtrados e rótulos de parcial quando faltam valores
- [x] Explicitar limitação da fonte: vendas diárias agregam COUNT(DISTINCT PedidoId) por categoria; soma pode repetir pedidos multicategoria, impossível deduplicar sem IDs ou fonte adicional. Relatório para conferência, sem gerar cobrança. Pacotes/tarifas/plano/ciclo atuais aplicados ao período, sem vigência histórica inferida
- [x] Verificar SQL real e fluxo de configuração em isolamento com script versionado `scripts/verifyExcessOrdersIsolated.ts` (guard de ambiente efêmero + DB loopback), cobrindo pacote atual, tarifas, ciclos, liberação, dedup, ambiguidade, CAS/reset; concorrência de primeiros escritores validada em teste isolado adicional
- [x] Revisão independente: corrigir ausência de fatos por tenant virando zero, precedência de override sobre canal divergente e Full-only sem necessidade de tarifa Coleta; regressões persistentes cobrindo cada caso
- [x] Leitura real de novembro: 1.553 organizações únicas, 195 sem pendências e 80 com excedentes conhecidos; nenhum valor monetário inválido. Esses números reproduzem a fonte atual e não são autorização de faturamento
- [x] Endpoints novos HTTP401 sem sessão; viewer somente leitura sem exportação; integração negada GET/POST; testes SSR/VM reais da tabela/navegação/editor sem login pessoal
- [x] Validação final: 1.061/1.061 testes em 61 arquivos, TypeScript/build/diff OK. `server/routers.test.ts` legado expressamente excluído por conter DML real; não declarar suíte integral. Build apenas com aviso existente de chunk grande. Entrega pronta para checkpoint/espelho GitHub; publicação não acionada (`auto_publish:false`)
- Sem alteração de fontes protegidas: extensão TOTVS 5.9.14, download, runner/parser/protocolo, financeiro/MRR/churn, liberação mensal, histórico/persistência de pacotes, job `job_1796238896529_m76323oe` ou falhas. Nenhuma importação real, mudança de perfil/vínculo, cancelamento/retomada ou credenciais pessoais. Verificação interativa autenticada continua dispensada pelo usuário; UI validada com componentes reais e mocks, não com login/bypass.

## Organizações HUB — limites Coleta / Full no Copiar tudo — 08/12/2026
- [x] Incluir colunas Limite de pedidos Coleta e Limite de pedidos Full após Plano, usando pacotes atuais por Organização ID; sem copiar Coleta para Full ou somar franquias
- [x] Copiar inteiros sem separador de milhar, preservar zero como 0 e ausência como célula vazia; manter todas as colunas antigas, contatos externos, categoria e receita opcional
- [x] Implementar leitura em lote de até 1.000 IDs por consulta, reutilizando maior revisão do repositório; devolver somente duas quantidades, sem autoria/histórico; IDs normalizados/deduplicados
- [x] Proteger novo endpoint de exportação no backend: viewer negado, sessão obrigatória e API de integração continua sem acesso; nenhum INSERT, UPDATE ou DELETE
- [x] Garantir todas as organizações filtradas e ordenadas, não só página visível, dados atuais ao clicar com staleTime zero e nenhuma cópia parcial se consulta falhar
- [x] Testes focados: 41/41 do handler real AST/VM e 253/253 de pacotes/permissões em 9 arquivos, incluindo 13 da leitura para exportação e bloqueios GET/POST da integração; sem banco nos novos testes
- [x] Consulta exclusiva de metadados confirmou collation utf8mb4_unicode_ci dos IDs em vínculos/histórico, compatível com normalização lower; nenhum dado real alterado
- [x] Validação final: 885/885 testes em 53 arquivos, TypeScript/build/diff OK; routers.test.ts legado expressamente excluído por conter DML real, sem declarar suíte integral; endpoint novo HTTP401 sem sessão
- Sem migração, importações reais, credenciais pessoais, alterações financeiras, competências, extensão v5.9.14, histórico de pacotes, job ativo ou 368 erros. Publicação desta alteração segue UI/configuração WebDev após checkpoint; notificação anterior não é desta demanda.

## Importação de pacotes — cabeçalhos COD TOTVS / Limite Full / Limite Coleta — 08/12/2026
- [x] Reproduzir causa: cabeçalhos não reconhecidos faziam Full ser lido como Organização ID no layout legado; TDCLMI virava ID 7000, TDCL1C virava ID 1000, embora os vínculos existam
- [x] Reconhecer COD TOTVS/Código TOTVS, Limite Coleta e Limite Full/Fulfillment, mantendo reordenação, layout legado, zeros e ausência distinta de zero; nenhum ajuste em resolução de vínculos ou concorrência
- [x] Elevar limite compartilhado de 500 para 1.000 linhas de dados, sem aumentar 100.000 caracteres; helper da UI mostra limite e layout real de três colunas, sem exigir Organização ID
- [x] Prévia do arquivo completo somente leitura: 506 dados, 485 prontos, 5 duplicados idênticos, 16 linhas bloqueadas; nenhuma quantidade real importada
- [x] Confirmar TDCLMI como Full 7000/Coleta 3000 e TDCL1C como Full 1000/Coleta 500, com suas organizações corretas; nenhum Código T do arquivo ficou sem vínculo
- [x] Manter bloqueio de 10 linhas com pares conflitantes: TEZOOM, TDCLKB, TFEEBI, TFEORX e TFEGF7; não escolher último valor automaticamente
- [x] Manter bloqueio de 6 códigos com múltiplas organizações: TDCLL8, TDCLO7, TFEOR7, TFEOPJ, TDCLXY e TFEFLM; precisam de Organização ID explícito, sem alteração cadastral
- [x] Testes focados iniciais 198/198 em 7 arquivos, incluindo arquivo real e regressões de cabeçalho/quantidades/limite; acrescentar interação real da UI preservando snapshot e revisões
- [x] Revisão independente: sem bloqueador no layout exato; endurecer recusa de cabeçalhos Limite desconhecidos para não descartar coluna de quantidade silenciosamente, mantendo colunas extras de observação
- [x] Tornar regressões versionadas independentes do upload privado; fixtures sintéticas cobrem aliases/duplicidades, BOM/CRLF, linhas vazias físicas e tabs finais; arquivo real validado separadamente por diagnóstico de leitura
- [x] Validação final: 207/207 testes focados em 7 arquivos e 840/840 na regressão em 52 arquivos; TypeScript/build/diff OK. `server/routers.test.ts` expressamente excluído porque contém DML de teste real; não declarar suíte integral
- [x] Confirmar HTTP401 sem sessão; reconciliação determinística de 506/506 pares e linhas físicas do anexo, sem converter vazio em zero ou inverter pacotes; preparar checkpoint de entrega
- Sem migração, INSERT de pacote, promoção de usuário ou alterações em financeiro, competências, extensão v5.9.14, API de integração, job ativo ou 368 erros. Prévia usa serviço/repositório existente somente leitura, sem credenciais pessoais ou login interativo.
- Publicação desta correção segue UI/configuração WebDev após checkpoint. Notificação de deploy anterior recebida antes do patch não é desta correção.

## Pacotes separados Coleta / Fulfillment (Full) — 08/12/2026
- [x] Manter `orders` e `previous_orders` como Coleta, incluindo valores e auditoria das versões antigas; acrescentar Full e Full anterior sem reescrever histórico
- [x] Permitir Coleta-only, ambos e Full-only; cada campo nullable, zero válido e distinto de ausência; exigir ao menos um pacote para registrar versão
- [x] Sinalizar Coleta-only como pacote compartilhado entre Coleta e Full, sem copiar quantidade para Full ou somar duas franquias; ambos indicam pacotes separados
- [x] Exibir dois valores clicáveis no detalhe da organização, dois inputs de edição e duas colunas antes/depois no histórico, preservando usuário/data/origem e paginação
- [x] Ampliar importação para Código do cliente / Organização ID / Pacote de pedidos Coleta / Pacote de pedidos Full; manter uma identidade suficiente, formatos com cabeçalho/reordenados e legado de três colunas
- [x] Diferenciar célula vazia de coluna omitida: coluna presente vazia remove aquele pacote no novo snapshot; coluna ausente preserva pacote atual, inclusive importação antiga sem Full; prévia mostra par efetivo
- [x] Comparar/deduplicar/conflitar pelo par Coleta/Full; mudança somente em Full cria versão, mesmo par não cria; manter revisões esperadas, transação e autoria exclusiva do contexto
- [x] Reforçar serialização por Organização ID lógico: resolver sem lock, bloquear todos os vínculos das organizações canônicas, reler identificadores com lock, rejeitar nova organização surgida entre consultas e usar current read de revisões `FOR UPDATE` (sem subquery de snapshot)
- [x] Gerar/revisar/aplicar migração `0039_sad_darkstar.sql`: Coleta nullable + duas colunas Full nullable; nenhum UPDATE/DELETE/INSERT de dados reais; tabela permanece com zero versões
- [x] Validar 190 testes focados em 6 arquivos: 124 parser/service/auth, 10 SQL fake, 8 concorrência/snapshot/vínculos, 16 SSR, 22 interação e 10 perfis; sem banco real nos novos testes
- [x] Regressão final: 823/823 testes em 51 arquivos, TypeScript/build/diff OK. `server/routers.test.ts` excluído por conter DML real legado; não declarar suíte integral
- Sem mudanças na extensão v5.9.14, financeiro, competências, API de integração, job `job_1796238896529_m76323oe` ou 368 erros. Nenhuma importação real, promoção de usuário, cancelamento ou retomada.
- HTTP401 sem sessão confirmado. UI validada isoladamente com mocks; login pessoal e teste administrativo autenticado continuam dispensados. Publicação desta separação segue UI/configuração WebDev após checkpoint; não acionada nesta demanda.

## Histórico de pacotes de pedidos por organização — 08/12/2026
- [x] Criar tabela append-only `organization_order_package_history`, vinculada ao Organização ID lógico (não ao Código T ou PK do vínculo); último registro é pacote atual
- [x] Preservar versões anteriores, quantidade antes/depois, usuário ID/nome/email em snapshot, origem manual/importação e data UTC em milissegundos; nenhuma rota de update/delete de versões
- [x] Criar perfil `contract_admin` / Administrador de Contratos, selecionável por admin em Usuários; edição/importação somente admin/contract_admin, demais perfis leem
- [x] Mostrar pacote atual na organização HUB expandida; clique abre histórico paginado e edição adiciona nova versão
- [x] Criar aba Pacotes de pedidos na Importação, com prévia, identificação por Código T ou Organização ID, confirmação e resultado por linha
- [x] Rejeitar vínculos ausentes/ambíguos, ambos identificadores conflitantes e pacotes diferentes para a mesma organização no lote; não escolher organização arbitrariamente
- [x] Deduplicar Códigos T da mesma organização, ignorar valores iguais ao pacote atual; zero válido, vazio não é zero, somente inteiros não negativos
- [x] Revalidar vínculos/revisões em transação com lock de organizações antes de inserir; preview desatualizado não sobrescreve versão recente
- [x] Aplicar migração aditiva 0038 (tabela/índice novos + enum com valores antigos preservados); nenhum pacote real importado, nenhum usuário real promovido
- [x] Restringir contract_admin somente à aba de pacotes na Importação, sem administração geral; guards backend antigos e viewer/Analytics/export preservados; integração API não recebe acesso aos pacotes
- [x] Validar parser/vínculos/histórico/perfis/interface/integração e 7 testes SQL com driver simulado; TypeScript/build e diff aprovados
- [x] Regressão final: 737/737 testes em 50 arquivos; `routers.test.ts` excluído porque contém mutações reais de teste (planos/agrupadores/exceções), evitando DML no banco
- [x] Concluir 8 testes de interação dos componentes reais com mocks: edição/revisão, troca de perfil, paginação, prévia obsoleta e commit somente de linhas prontas
- Sem vigência retroativa inferida. Alteração manual/importação acrescenta versão na data do registro; organização sem versões mostra Não cadastrado.
- Consulta estrutural confirmou tabela/índice/enum e zero versões reais. Endpoint de pacote sem sessão retorna HTTP401. Extensão e arquivos de faturamento protegidos sem diff. Checkpoint de entrega preparado após validação final.
- Sem mudança na extensão v5.9.14, fluxo de faturamento, regras financeiras, competências, job ativo ou 368 erros. Validação visual autenticada indisponível sem login pessoal; componentes renderizados/testados isoladamente com mocks. Publicação externa segue UI/configuração WebDev após checkpoint.

## Extensão TOTVS — incorporar pacote fornecido v5.9.14
- [x] Incorporar exatamente os11 arquivos do ZIP enviado, incluindo README/ícones, sem reescrever lógica
- [x] Publicar ZIP original no storage, sem reempacotar; chave `adm-lexos-extension-v5.9.14_c05c0ce3.zip`,61.367 bytes,SHA256 `3289ce10b28f76c057d382f63ccd84cccb66bf7de0b12110a61e52b40da4d237`
- [x] Atualizar somente chave/nome do endpoint e cinco links/nomes de download para5.9.14; mínimo compatível5.9.12 preservado
- [x] Adaptar fixtures/teste de sem ficha para resposta definitiva imediata e adicionar testes de caminho único/query original, sem alterar fontes do pacote
- [x] Validar suíte completa, TypeScript/build/sintaxe, byte a byte do endpoint e preparar checkpoint de entrega
- [x] Avaliar proposta de plataforma antes de implementar; nenhuma alteração nova no servidor/UI de diagnóstico, contratos, telemetria ou regras financeiras
- Restrição: job `job_1796238896529_m76323oe` e368 erros existentes intocados; nenhuma consulta operacional, DML, migração, cancelamento, retomada ou coleta real nesta demanda. Testes existentes de leitura usam suas fixtures/consultas anteriores. Reprocessamento continua conforme execução já instalada pelo usuário.
- Pacote fornecido altera comportamento somente em background.js (caminho matriz único e sem ficha definitivo na primeira chamada); runner/demais JS só versão, README atualizado. Três hashes financeiros/parser/cliente não localizado da5.9.12 continuam fixos; retry sem ficha anterior expressamente revogado pelo pedido atual.
- ZIP/arquivos idênticos ao anexo. Whitespace final em LEIA-ME.md:5 pertence ao original e será preservado; diff de arquivos fora do pacote deve permanecer sem erros.
- Proposta (não implementada): derivar indicação por diagnóstico sanitizado de TypeError/Failed to fetch, etapa download+headers,0≤elapsedMs<20 e sem statusHTTP. Exibir "Possível bloqueio local do Chrome", preservando erro/status/contagens/pausa/retomada. Sem nova coluna, enum, protocolo, migração ou DML; não usar diagnóstico antigo como causa atual. Duração isolada não prova causa; testes de0/19/20ms,body/HTTPstatus/camposausentes/diagnósticoantigocomêxito devem cobrir falsos positivos. Fontes públicas primárias Chromium confirmam mecanismo, não cada falha individual.
- Validação final07/12/2026:734/734 testes em46 arquivos, TypeScript/build/sintaxe JS OK. Diff fora do pacote sem whitespace inválido; única ocorrência dentro do pacote é a linha5 original do LEIA-ME, mantida para igualdade exata. Download preview HTTP200/application/zip/nome5.9.14/CRC/61.367bytes/SHA256 iguais ao ZIP original; todos11 arquivos da pasta também idênticos.
- Publicação externa pendente: consulta pública ao endpoint de download de produção em07/12 às11:12BRT confirmou5.9.13. Nesta sessão não existe ferramenta direta de deploy; distribuição5.9.14 está preparada no projeto/storage e seguirá publicação pela UI/configuração WebDev após checkpoint. Não atribuir notificação anterior ao novo pacote.

## Faturamento — retomada prioritária e telemetria v5.9.13
- [x] Priorizar pendentes, depois falhas de rede/timeout/desconhecidas e erros definitivos por último, no plano do servidor e reconcile da extensão
- [x] Usar ACK autoritativo para contadores, inclusive erro reprocessado como erro; preservar payload aguardando confirmação
- [x] Mostrar cliente/nome, fase, fila, ciclo, falhas reprocessadas, atividade real separada de heartbeat, diagnóstico por cliente e histórico de pausas
- [x] Reagendar falha de transporte no final da fila, sem erro confirmado na primeira tentativa; três downloads por cliente/execução e cooldown de 30s após cinco falhas consecutivas, até três retomadas automáticas
- [x] Preservar bytes dos blocos XLSX/líquido/cliente não localizado/período sem ficha da v5.9.12; manter fallback opcional, perfis, fences e cache/prazo de detalhes
- [x] Aplicar migração 0037 exclusivamente com CREATE TABLE/INDEX de telemetria, sem alterar o job ativo nem dados financeiros
- [x] Finalizar regressões de restart/orçamento/outbox, suíte completa, TypeScript/build/sintaxe/diff
- [x] Reempacotar/uploadar ZIP completo e validar endpoint final por bytes/SHA-256; preparar checkpoint final
- [x] Preparar entrega para publicação via UI/configuração WebDev, sem acionar deploy durante execução existente
- Publicação externa pendente: produção ainda não atualizada para5.9.13. Usuário escolhe momento de publicar e recarregar extensão; não faz parte da validação concluída. Checkpoint funcional `ca32846c` salvo após testes e pacote final.
- Restrição: nenhuma ação de cancelamento/retomada/importação real ou DML no job `job_1796238896529_m76323oe`. Consulta somente leitura em 02/12 às20:13 BRT: running, 3.665 clientes, 920 processados, 559 sucessos, 361 falhas, 7.939 registros; motivo atual NULL.
- Pausa das ~19:20 BRT: motivo exato não recuperável, pois a retomada antiga apagou paused_reason. Logs locais não são logs de produção e não trazem esse job. Não atribuir a totvs_session/totvs_connection sem evidência. Nova instrumentação preserva pausas futuras, inclusive parada pelo ADM e eventos offline.
- Compatibilidade: versão mínima permanece5.9.12 para não bloquear execução existente; pacote/links novos5.9.13. Recarregar extensão interrompe worker local, portanto usuário escolhe momento da atualização. Sem login pessoal nem teste Chrome autenticado nesta validação.
- Revisão final: tentativa reservada e persistida antes do dispatch; reinício durante terceira chamada não permite quarta. Cooldown mantém source/pauseId e orçamento quando heartbeat de reabertura falha. Outbox durável de diagnósticos (até100, sem descarte; aplica backpressure) drena com ID/cliente originais e envelope do runId atual; não conclui job antes do ACK, pois heartbeat terminal é bloqueado. Pausas offline preservam ID/run/horário originais ao trocar plano. UI acompanha cooldown automático, não chama stopJob/ABORT nessa resposta e usa atividade real para aviso de travamento.
- Validação final 02/12/2026: 732/732 testes em46 arquivos, TypeScript/build/sintaxe JS/diff aprovados. Blocos protegidos da v5.9.12 conferidos por hash/bytes, quatro testes de invariantes. Casos de rede/Chrome/servidor simulados em VM; nenhuma coleta no portal real.
- ZIP final: 60.403 bytes,11 arquivos, SHA-256 `ef5ab0fce24a1a8cce4381d2902d70ccfbbc3e03f6f2eb95e8311b101db91cfc`, storage `adm-lexos-extension-v5.9.13_0aea2862.zip`. Upload verificado; endpoint do preview HTTP200/application/zip/nome5.9.13/CRC e bytes idênticos ao ZIP e storage. A notificação de deploy anterior refere-se à v5.9.12, não esta versão.

## Extensão TOTVS — instalar pacote fornecido v5.9.12
- [x] Substituir pelos 11 arquivos do ZIP enviado pelo usuário, exatamente como estão, incluindo ícones e LEIA-ME
- [x] Publicar o ZIP original no storage e apontar `/api/totvs-extension/download` para v5.9.12, sem reempacotar
- [x] Atualizar nomes dos cinco links de download e versão mínima dos avisos para 5.9.12, sem alterar handlers
- [x] Adaptar somente fixtures de versão e mocks binários dos testes existentes; preservar testes de versão legada
- [x] Finalizar suíte completa/TypeScript/build e conferir escopo para checkpoint
- [x] Publicação5.9.12 confirmada pela notificação de deploy em02/12/2026, anterior à implementação5.9.13
- Usuário informou que já corrigiu e testou a extensão. Não investigar novamente a falha nem solicitar ficha manual do TFDVI7. Nenhuma lógica do pacote reescrita; nenhum ajuste adicional de faturamento, regras financeiras, autenticação, schema, competências ou dados.
- Pacote original: 53.258 bytes, 11 arquivos, SHA-256 `fd090028e03662846ef9ec6427b61df7b6190d497a9fb837c45eae65152ea373`. Storage `adm-lexos-extension-v5.9.12_7407b281.zip`; upload e download conferidos byte a byte. Endpoint local retornou HTTP 200, `application/zip`, nome `adm-lexos-extension-v5.9.12.zip` e exatamente os mesmos bytes.
- Fontes do projeto continuam idênticas a cada arquivo do ZIP. Sintaxe JS, build, TypeScript final, diff e 118/118 testes focados aprovados; suíte completa final 651/651 em 43 arquivos. Testes da extensão usam rede/Chrome simulados, sem login pessoal ou importação real. Publicação de produção ainda não confirmada; ferramenta direta de deploy indisponível nesta sessão, publicação segue UI/configuração WebDev após checkpoint.

## Faturamento — detalhes antigos carregando ao abrir a tela
- [x] Não montar painel de detalhes para seleção persistida inativa; abrir por Ver detalhes ou execução em acompanhamento
- [x] Parar polling de histórico concluído/pausado/erro e desativar retries automáticos de importOverview
- [x] Limitar primeira consulta a 20s, cancelar consulta pendente, apresentar erro/Tentar novamente/Fechar detalhes sem exclusões
- [x] Preservar dados cacheados com aviso, bloquear retomada até revalidar e ignorar dados/timers de outro jobId
- [x] Impedir toast de nova conclusão ao apenas consultar histórico; preservar seleção e progresso em execução
- [x] Proteger leitura de errorsJson legado contra JSON null/objeto/escalar e códigos não textuais, sem escrita ou inferência de seleção
- [x] Finalizar suíte completa/TypeScript/build/diff; extensão permanece v5.9.10 sem novo ZIP
- Diagnóstico: ID de histórico era restaurado independentemente de execução ativa; importOverview repetia a cada 5s mesmo sem dados/erro. QueryClient padrão repetia falhas e retornava ao estado loading, ocultando NOT_FOUND/erro de servidor. Não foi confirmado qual jobId/erro retornou no Chrome do usuário; screenshot não prova coleta em execução nem falha de sessão TOTVS. Revisão read-only independente reproduziu também falha de JSON legado válido não-array; corrigida somente na leitura. Sem login pessoal, consulta SQL real, importação, migração, alteração financeira ou exclusão de histórico nesta demanda.
- Validação final em 02/12/2026: 651/651 testes, 43 arquivos; TypeScript/build/diff aprovados após último ajuste. 26 testes do componente real de recuperação em VM cobrem prazo/cancel/retry/troca de jobId/cache/unmount/retomada/fechamento; 3 novas regressões da página e 8 da leitura legada. Retomada bloqueada durante revalidação, histórico inativo fechado por padrão e sem polling em concluídos/erros. Código de extensão, autenticação e importação financeira não alterados; não precisa reinstalar plugin. Teste manual autenticado no Chrome do usuário não realizado; nova versão ainda precisa ser publicada via checkpoint.

## Faturamento — sessão real e parada durante conexão
- [x] Separar extensão instalada/configurada de sessão validada no suporte.totvs.com; não exigir Empodera para fichas
- [x] Rejeitar cookies de analytics, páginas públicas e redirects de login como sessão ativa; checagem com prazo
- [x] Validar sessão antes de iniciar/retomar, limitar retentativas e pausar autenticação sem loop automático
- [x] Parar desde preparação sem depender de jobId; cancelar rede/esperas e persistir parada manual contra alarmes/reinício
- [x] Preservar payload pendente, ACKs/ledger e retomada seletiva; permitir retomar ou iniciar outra importação
- [x] Cobrir regressões UI/worker/runner, rodar suíte completa, TypeScript e build; empacotar extensão completa v5.9.10
- Sem credenciais pessoais, importações reais, alteração de regras financeiras ou exclusões de histórico.
- Causa: instalação/token e cookies eram tratados como sessão ativa, enquanto tentativas de rede/retomada e preparação não compartilhavam cancelamento efetivo. Nova checagem usa GET `/api/public/2.0/users/getCurrent`, exige `content.id` positivo e `content.login` autenticado, rejeita HTML/SSO/401/403 e cobre transporte/corpo com prazo de 8s. Shape confirmado na documentação Fluig UserRest/UserVO: https://api.fluig.com/old/resource_UserRest.html e https://api.fluig.com/old/sdk/com/fluig/sdk/user/UserVO.html. Consulta pública sem login retornou TOTVS Identity e foi rejeitada; execução autenticada no portal ainda depende do Chrome do usuário, sem pedir credenciais aqui.
- UI exige extensão >=5.9.10 e validação recente (45s), verifica a cada 30s e distingue instalação, token ADM, versão e sessão TOTVS. RequestId impede callbacks de outra tentativa; preparação/retomada podem ser paradas. Worker/runner cancelam transporte e backoff, persistem parada manual, limitam download a 3 tentativas e auto-resume de rede a 3 ciclos. Erros conhecidos de cliente inexistente são individuais somente após revalidar sessão, não acionam fallback nem pausam toda a seleção.
- Revisão independente concluída; corrigidos contrato de ABORT sem status e erro de negócio pausando lista inteira. ABORT aguarda ACK de criação pendente, retorna status paused/serverPaused e UI usa stopJob via tRPC se faltar confirmação do servidor (prazo de 40s). Payload já baixado e ACK concorrente são preservados; heartbeat antigo não cancela execução nova. Fences de servidor testados, sem modificar código financeiro/ledger.
- Validação final em 02/12/2026: 614/614 testes, 42 arquivos, TypeScript/build/sintaxe JS/diff aprovados. Inclui 39 testes worker, 18 UI (3 ligando fontes reais worker→ponte→handlers de UI em VM com rede/Chrome simulados), 12 ponte, 12 cancelamento runner, retomada anterior e regressões Empodera. Testes integrados cobrem parada sem jobId, create ACK pendente e worker reiniciado; não representam teste manual Chrome autenticado.
- ZIP completo v5.9.10 reempacotado após última correção: 11 arquivos, 48.540 bytes, manifest/importScripts/ícones/fontes conferidos. Storage `adm-lexos-extension-v5.9.10_8f73858b.zip`; SHA-256 `c020c07b3218d5080e8357c8b24b91c371ddeb7090b498d94f98786e36d44a19`. Endpoint preview retornou HTTP 200, application/zip e nome correto, com bytes idênticos ao pacote/storage. Atualizar mesma pasta e Recarregar preserva progresso local; F5 ADM, login no suporte, Verificar conexão e Retomar pendentes/falhos. Nenhuma publicação de produção feita nesta validação.

## Organizações HUB — categoria principal no Copiar tudo
- [x] Incluir coluna Categoria principal com o mesmo campo utilizado pelo filtro da listagem
- [x] Manter célula vazia sem categoria e proteger TSV contra tabulações/quebras de linha nesse campo
- [x] Preservar filtros, ordenação, contatos externos, receita opcional e restrição de exportação do perfil viewer
- [x] Validar cópia com e sem receita contábil, TypeScript e build
- Coluna após Organização, antes de Plano, usando `categoria_principal` já retornada pela consulta existente. Sem novas chamadas, migração ou alteração de cadastros/regras financeiras.
- 11 regressões novas executam o handler real de cópia, extraído por AST e isolado com mocks: categoria com vírgulas/acentos, ausente, tabulações/quebras, alinhamento com receita opcional, contatos, ordem/conjunto filtrado e guard de exportação. Suíte completa: 530/530 testes aprovados; TypeScript, build e diff aprovados. Validação técnica sem login pessoal nem teste manual de clipboard autenticado, conforme preferência do usuário.

## MRR — filtro Canal AR / Inbound
- [x] Acrescentar Canal: Todos / AR / Inbound às matrizes e ao botão Limpar
- [x] HUB reutiliza classificação das organizações aplicada no Analytics; ERP mantém canal Inbound conforme regra existente
- [x] Combinar canal com busca, ativo, NMRR, churn, início do aviso e MRR sem faturamento; totais acompanham linhas filtradas
- [x] Preservar valores, sinalizações, liberação mensal, perfis e população sem filtros
- [x] Validar regressões, TypeScript, build e paridade de canais; seguir sem login pessoal
- Metadados de canal no endpoint tRPC existente, reutilizando `getHubChannelRowFilter`; organização multicódigo recebe classificação única. Campo opcional mantém compatibilidade de fixtures e canal ausente segue fallback Inbound do Analytics. ERP continua integralmente Inbound; escolha AR retorna vazio, com explicação na tela. Filtro local imediato, padrão Todos, composição AND, contador/totais filtrados e Limpar inclui canal; nenhuma migração ou alteração financeira/cadastral.
- Conciliação somente leitura em 16/11/2026: 969 linhas HUB (266 AR + 703 Inbound) e 456 ERP Inbound. Zero divergências nos 10 meses liberados em relação ao MRR dos canais no Analytics. Outubro: total R$ 1.342.484,64 = AR R$ 792.756,65 + Inbound R$ 549.727,99.
- 15 regressões novas de canais, combinações, ERP, fallback e não mutação; suíte completa 519/519 aprovada, TypeScript/build/diff aprovados. Layout do seletor inspecionado nas duas abas por screenshot do preview (ERP com dados carregados, HUB em carregamento). Interação manual autenticada não realizada, conforme preferência do usuário; sem solicitar/usar credenciais pessoais.

## Analytics — GMV do mês selecionado e churn de abertura
- [x] GMV e faixas operacionais usam os próprios meses selecionados, incluindo outubro sem liberar novembro
- [x] Base, churn, percentuais e faixa financeira preservam mês anterior e regras consolidadas
- [x] Conciliar GMV com gráfico HUB sem filtros, contando cada tenant uma vez e sinalizando testes/vínculos ausentes ou ambíguos
- [x] Preservar filtros de plano/canal/ERP, valores bruto/líquido, deduplicação no período e liberação mensal
- [x] Esclarecer competências e populações nas colunas e tooltips; validar regressões, dados reais, TypeScript e build
- Autorização 16/11/2026 22:15: GMV respeita mês selecionado; base anterior apenas no churn. Não alterar cadastros, fontes importadas, gráfico HUB ou identificação de churn. GMV operacional e financeiro são dimensões independentes por faixa: GMV/pessoas usam competência selecionada; base/churn classificam faixa anterior, evitando mover perdas para zero GMV após cancelamento. Regra “Em projeto” preservada em cada competência correspondente.
- Agregação operacional por tenant/mês e depois organização, sem exigir MRR; ativos correntes sem vendas ficam com GMV zero. “Sem vínculo com organização”, “Vínculo ambíguo” e “Tenants de teste” somam GMV uma única vez e contam tenants, não organizações arbitrárias. IDs de teste numéricos normalizados para tratar zeros à esquerda/espaços. ERP usa EXISTS parametrizado; plano corrente filtra GMV e plano de abertura continua no churn. Meses novos não liberados permanecem ocultos; nenhuma migração ou gravação de dados.
- Conciliação real somente leitura em 16/11/2026: setembro GMV R$ 368.860.308,18, outubro R$ 245.312.565,57; ambos iguais ao gráfico HUB até precisão de centavo. Acumulado set–out R$ 614.172.873,75. Outubro isolado usa base setembro e preserva MRR de abertura R$ 1.580.668,61 e churn R$ 71.042,56; base/churn conciliados com gráfico por plano nos dois meses. Faixas somam 100% do GMV acumulado, com deduplicação global de organizações/tenants.
- 50 regressões novas (35 agregação operacional + 15 carregamento/endpoint/IDs), suíte completa 504/504 aprovada; TypeScript, build e diff aprovados. Revisão independente confirmou que os helpers financeiros e “Em projeto” permanecem idênticos ao checkpoint anterior. Screenshot do preview inspecionado somente no estado de carregamento; teste manual autenticado não realizado, conforme preferência do usuário de seguir sem credenciais pessoais. Não afirmar validação interativa de filtros/tooltips.

## Analytics HUB — solicitações de cancelamento por mês
- [x] Reutilizar `noticeStartedMonths` da matriz HUB para contar entrada em aviso, em paridade com filtro MRR
- [x] Mostrar MRR das organizações que solicitaram cancelamento, percentual sobre MRR de abertura e quantidade no tooltip
- [x] Seguir gráfico de churn HUB, com canal compartilhado AR/Inbound e seleção bruto/líquido
- [x] Preservar churn efetivo, liberação mensal, bonificações, continuidade de planos e permissões
- [x] Validar regressões, TypeScript, build e layout; seguir sem login pessoal conforme preferência do usuário
- Critério: uma organização por mês de entrada, mesmo com vários Códigos T/contratos-pai; permanência em aviso não conta novamente. Valor = MRR no mês de entrada, ou MRR do mês anterior se já houver churn/residual nessa competência. Valor associado às solicitações, não perda efetivada; sem MRR identificável, mantém quantidade sem inventar valor. Percentual sem base anterior é indisponível, nunca porcentagem fabricada.
- Componente logo abaixo de MRR/Churn HUB e antes de churn por plano, com tooltip, carregamento, estado vazio, erro e retentativa própria. Novo endpoint `analytics.hubCancellationRequests` protegido por sessão e bloqueado para viewer; não adiciona exportações. Reutiliza matriz/cache financeiro, o filtro compartilhado de MRR e o mesmo mapeamento de canal do gráfico MRR/Churn. Sem migração ou gravação de dados.
- Conciliação somente leitura da base real em 16/11/2026: janeiro a outubro (10 competências liberadas), zero divergências com o filtro MRR e com AR + Inbound; quantidades mensais 30, 25, 26, 25, 26, 22, 38, 29, 19 e 24. Sem MRR identificado: 1 em janeiro, 1 em março e 1 em maio, sinalizados no tooltip sem excluir da quantidade.
- Validação: 27 regressões novas (19 série/mapeamento + 8 endpoint), 454/454 testes da suíte completa aprovados; TypeScript, build e diff aprovados. Screenshot do preview confirmou layout, posição e textos no estado de carregamento; não houve teste interativo de tooltip/canal usando credenciais pessoais, conforme preferência explícita do usuário.

## MRR — filtro Aviso prévio em
- [x] Expor meses de entrada em aviso prévio derivados dos contratos-pai e do motor central
- [x] Adicionar seletor mensal nas abas HUB/ERP, combinável com busca e filtros existentes
- [x] Preservar MRR, churn, bonificação, continuidade de planos e liberação mensal
- [x] Validar regressões, TypeScript, build e integridade do diff antes do checkpoint
- Validação interativa autenticada não realizada e dispensada pelo usuário em 16/11/2026 às 20:03: pediu seguir sem login nem uso das credenciais pessoais. Somente layout estático foi capturado pelo preview; não declarar teste manual de seleção/limpeza nas duas abas. Autenticação e permissões permaneceram intactas.
- `noticeStartedMonths` deriva de `contractNoticeRange` nos contratos com cancelamento efetivo/programado; considera início explícito ou fallback já consolidado, deduplica meses e ignora substituições contínuas e solicitações desfeitas. Não usa primeira célula de aviso nem mês de solicitação como substituto de início conhecido; aviso bonificado permanece elegível. Fallback sem contrato-pai segue motor existente. Seletor usa somente meses liberados retornados pela matriz, filtro AND e botão Limpar preservados.
- 30 regressões novas sem banco aprovadas; 57 testes focados de MRR/contratos aprovados. Suíte inicial existente: 397/397. Suíte final incluindo novas regressões: 426/427, com um timeout no teste legado de inconsistências por agrupador; reexecução isolada desse mesmo teste aprovou em 5 segundos, sem alterar timeout ou produção. TypeScript, build e diff aprovados. Layout do filtro verificado por screenshot do preview; interação no navegador comum bloqueada por sessão OAuth ausente. Nenhuma migração, gravação de dados, alteração de valores de MRR ou regra financeira.

## Reimportação de vendas diárias — agosto a outubro/2026
- [x] Validar os CSVs originais, precisão de GMV e chaves, preservando registros sem GMV informado
- [x] Fazer backup e corrigir somente registros afetados pela leitura incorreta de vírgulas em categorias
- [x] Reimportar agosto, setembro e outubro e conciliar valores/quantidades registro a registro
- [x] Corrigir parser CSV da aba Vendas Diárias para respeitar aspas e vírgulas internas
- [x] Validar 38 regressões do parser, TypeScript e build; preservar demais competências e regras de liberação
- Originais: selects4.csv = 153.078 linhas (set/out); breno1111.csv = 83.846 linhas (ago). CSVs UTF-8 BOM válidos, sem cabeçalho, categorias com vírgulas corretamente entre aspas. Causa: split simples do parser antigo deslocava colunas; 28.363 registros indevidos comprovados foram substituídos com backup privado de 207.373 linhas e transações por arquivo. 178.305 linhas já corretas não foram regravadas; 58.619 correções/inclusões confirmadas.
- Históricos 210001 e 210002 concluídos com zero erros. Conferência individual dos 236.924 registros: zero ausências, extras ou divergências. GMV escala6 e unidades escala3 preservados, incluindo negativos/frações. 110 linhas com GMV literal NULL normalizadas para zero conforme contrato já existente, mantendo pedidos/unidades, sem estimativa financeira.
- Totais GMV na base: ago/2026 = 470657321.044470; set/2026 = 368860308.184590; out/2026 = 245312565.565460. Totais e quantidades dos 19 meses anteriores e todos os estados de liberação mantidos. Uma conexão caiu apenas na conferência pós-commit; consultas menores concluíram a validação sem repetir importações.
- Suíte completa executada: 386 testes passaram, 11 testes de integração existentes tiveram timeout em consultas de banco (routers/totvs); não declarar aprovação integral. Regressões específicas 38/38, teste com os dois arquivos reais, TypeScript, build e diff aprovados. Screenshot da tela administrativa realizado sem iniciar importações adicionais.

## Resiliência e retomada das fichas de faturamento
- [x] Persistir seleção, período, fallback e estado confirmado por cliente no servidor
- [x] Garantir confirmação idempotente e não avançar em envios não confirmados
- [x] Retomar somente pendentes/falhos após rede, reinício, pausa ou renovação do token
- [x] Mostrar resumo e lista atual de clientes com erro/pendentes, com repetição seletiva
- [x] Preservar fichas já gravadas, regras financeiras, APIs de integração e importações legadas
- [x] Validar 359 testes, TypeScript, build, extensão completa v5.9.9 e download HTTP 200 com bytes idênticos
- Migrações 0035 e 0036 aplicadas sem dados de teste: 90 históricos antigos preservados, zero linhas novas de faturamento/progresso durante validação. Status ampliado para suportar completed_with_errors; resumo legado limitado sem truncar erros individuais. APIs novas negam acesso sem autenticação (401).
- Retomada completa aplica-se às novas importações com seleção/ACK persistidos. Históricos antigos não permitem inferir todos os pendentes com segurança. Computador desligado pausa coleta; não há execução com Chrome/computador desligado.
- Inspeção visual administrativa bloqueada por sessão OAuth indisponível; não houve contorno de autenticação. Cenários de perda de conexão, ACK perdido, token expirado, reinício e repetição seletiva cobertos por testes simulados.

## Credencial exclusiva para integração externa
- [x] Criar chaves sem expiração automática, armazenadas somente como hash e revogáveis
- [x] Permitir seleção de escopos Clientes, Contratos, Faturamento e Contatos/Unidades nas APIs REST existentes
- [x] Gerenciar criação, visualização única e revogação em Configurações via tRPC administrativo
- [x] Manter JWT temporário da extensão, negar acesso da chave ao restante do sistema e não alterar publicação mensal
- [x] Validar autorização, revogação, isolamento de importações, TypeScript, 324 testes e build
- Migração 0034 aplicada somente com novas tabelas/índices; nenhuma credencial real gerada nos testes. Banco guarda SHA-256, não o segredo. Autenticação revalida revogação e perfil do administrador emissor a cada chamada; gestão exige sessão administrativa e segredo é exibido apenas na criação.
- Allowlist limitada às quatro famílias REST existentes e status/auxiliares seguros; sem acesso tRPC, leitura sync, receita, GMV, organizações ou liberação mensal. Mutação de inconsistências globais foi negada após revisão de segurança. Cada chave modifica somente jobs que criou; jobId único com até 50 caracteres.
- Validação HTTP real: credencial inexistente retorna 401, escrita sem token retorna 401 e nenhuma resposta revela credenciais. Tabelas e consulta de metadados verificadas no banco. Testes de criação/revogação/aceitação usam somente mocks, sem inserir dados de teste em produção. Inspeção visual administrativa bloqueada por ausência de sessão OAuth no navegador de teste; nenhuma autenticação foi contornada.

## Extensão: contratos com Authorization e proteção de Código T v5.9.8
- [x] Usar Authorization + Token na API de contratos, preservando clientes token-only
- [x] Excluir códigos vazios/placeholder da seleção e bloquear chamadas/importações inválidas
- [x] Impedir novos cadastros/contratos com Código T inválido, sem apagar registros existentes
- [x] Diferenciar parada por autenticação de importação concluída
- [x] Validar 284 testes, TypeScript, build, ZIP completo e download HTTP 200 com bytes idênticos
- Evidência em 19/10/2026: /services/api/v1/contracts/T75282 retorna HTTP 401 com Token e HTTP 200/objeto total+data com Authorization + Token. Cadastro '(vazio)' está persistido e entra sem filtro em Todos os clientes (base com 3.648 registros).
- Smoke test real: 3.647 Códigos T válidos selecionáveis; registro legado '(vazio)' continua preservado. Revisão levantou risco de variantes legadas de caixa/espaços; auditoria somente leitura encontrou zero variantes em clientes e contratos na base atual.

## Extensão: autenticação via empoderaToken v5.9.7
- [x] Ler empoderaToken da sessão local sem exigir Authorization
- [x] Atualizar token antes de checagem e consulta, sem expor valores nos eventos de diagnóstico
- [x] Preservar endpoint de clientes validado com HTTP 200 e sinalizar versão/origem da autenticação
- [x] Validar 265 testes (26 específicos de autenticação), TypeScript, build, ZIP completo e download HTTP 200 com bytes idênticos; revisão independente sem problemas materiais
- Evidência em 19/10/2026: tokenArmazenado true, formato string; GET de clientes retorna HTTP 200/lista tanto com header Token quanto Authorization + Token. Cookie-only retornou 401. Endpoint permanece correto.

## Extensão: recuperação de autenticação Empodera v5.9.6
- [x] Capturar autenticação desde document_start e headers de fetch(Request)
- [x] Recuperar headers da aba Empodera antes da checagem e importação
- [x] Adicionar verificação manual na configuração de clientes
- [x] Validar 255 testes, TypeScript, build, pacote ZIP completo e download HTTP 200 com bytes idênticos
- Diagnóstico GMV em 16/10/2026: o gráfico de maturidade usa vendas_diarias; agosto/2026 não tem registros nessa fonte e permanece bloqueado em competencias_publicacao. Nenhum dado ou status mensal foi alterado.

## Ajustes exportação HUB e importação de ERPs
- [x] Remover coluna E-mails do Copiar tudo das Organizações HUB
- [x] Adicionar SQL Helper copiável na aba ERPs da Importação
- [x] Validar TypeScript, 239 testes e build

## Exportação de contatos nas Organizações HUB
- [x] Incluir contatos externos no botão Copiar tudo, ignorando contatos internos
- [x] Consolidar múltiplos contatos em uma célula legível e segura para Google Sheets
- [x] Validar permissões, TypeScript, 238 testes, smoke test real e build

## Controle de liberação mensal
- [x] Persistir status de liberação por competência, com meses novos bloqueados por padrão
- [x] Adicionar controle administrativo na página Status de Atualização
- [x] Ocultar competências bloqueadas em Clientes, Organizações HUB, Analytics, Unidades TOTVS, MRR e Relatórios
- [x] Inicializar janeiro a julho/2026 liberados e agosto/2026 bloqueado
- [x] Validar regras financeiras, 233 testes, build de produção e TypeScript

## Banco de Dados
- [x] Schema: tabela clientes (codigo_t PK, nome, nome_fantasia, unidade, cnpj, ativo, mrr_real)
- [x] Schema: tabela planos (codigo_produto PK, descricao_produto, tipo_contrato, agrupador, produto)
- [x] Schema: tabela contratos (id PK, codigo_t FK, numero_contrato, codigo_agrupador, agrupador, data_assinatura_item, centro_custo, codigo_produto FK, descricao_produto, descricao_grupo_produto, numero_proposta, quantidade_item, valor_unitario, valor_total_bruto, valor_total_contrato, status_contrato, data_situacao)
- [x] Schema: tabela receita_contabil (id PK, codigo_t FK, cliente_nome, mes, ano, valor)
- [x] Schema: tabela organizacoes (organizacao_id UUID PK, organizacao, tenant_id, codigo_t FK)
- [x] Schema: tabela agrupadores (id PK, nome UNIQUE, protegido BOOLEAN)
- [x] Schema: tabela usuarios (via Manus OAuth - users table com role admin/user)
- [x] Seed: agrupadores protegidos (Pedido Coleta, Pedido Full) e agrupadores padrão

## Backend - Autenticação
- [x] Integração com Manus OAuth
- [x] Perfis: administrador e usuario
- [x] Bootstrap do primeiro admin (owner do projeto)
- [x] Middleware de proteção por perfil (adminProcedure)

## Backend - API de Clientes
- [x] Listagem de clientes com colunas calculadas (Status, Produto, Valor Contrato)
- [x] Detalhes expandidos do cliente (receita contábil, TenantId HUB, Pedido Coleta/Full, Link Empodera)
- [x] Busca/filtro por nome, nome_fantasia, codigo_t
- [x] Paginação (50 por página)
- [x] Ordenação por colunas

## Backend - API de Importação
- [x] Endpoint importação de Clientes (upsert por codigo_t)
- [x] Endpoint importação de Planos (upsert por codigo_produto)
- [x] Endpoint importação de Contratos (upsert por numero_contrato + codigo_produto + codigo_t)
- [x] Endpoint importação de Receita Contábil (upsert por codigo_t + mes + ano)
- [x] Endpoint importação de Organizações (upsert por organizacao_id)
- [x] Feedback detalhado: inseridos, atualizados, erros linha a linha

## Backend - API Admin
- [x] CRUD de Agrupadores (proteger Pedido Coleta e Pedido Full)
- [x] CRUD de Organizações
- [x] Gestão de Usuários (listar, alterar perfil)

## Frontend - Tema e Layout
- [x] Design elegante e sofisticado com tipografia refinada (Inter font, navy/slate palette)
- [x] DashboardLayout com sidebar de navegação
- [x] Tema light com paleta profissional
- [x] Indicador visual claro na área administrativa (amber banner + badge)
- [x] Formatação monetária brasileira (R$ 1.234,56)
- [x] Formatação de datas (dd/mm/aaaa)

## Frontend - Tela de Clientes (Home)
- [x] Tabela com colunas: Código, Nome, Agrupador, Tipo Contrato, Produto, MRR, Valor Contrato, Status
- [x] Linha expansível com detalhes do cliente (receita contábil, contratos, dados complementares)
- [x] Busca por código, nome, nome fantasia
- [x] Paginação
- [x] Ordenação por colunas

## Frontend - Área Administrativa
- [x] Importação de dados (5 abas com textarea, pré-visualização e confirmação)
- [x] Gestão de Usuários (listar, alterar perfil admin/user)
- [x] Gestão de Agrupadores (CRUD com proteção dos fixos)
- [x] Gestão de Organizações (CRUD completo)

## Testes
- [x] Testes vitest para routers principais (13 testes passando)

## Bugs
- [x] Fix: MRR Real e campos monetários com vírgula brasileira causam erro na importação (normalizar vírgula para ponto)
- [x] Fix: Importação de receita contábil com muitos registros (3331) falha com erro de payload/timeout - implementar batching
- [x] Fix: normalizeDecimal interpreta ponto de milhar como decimal quando não há vírgula (ex: 3.182 deve ser 3182, não 3.18)
- [x] Listagem de Planos na área admin com edição via dialog (clicar para abrir e editar)
- [x] Listagem de Organizações na área admin com edição via dialog (clicar para abrir e editar)
- [x] Filtro "Clientes Lexos" / "Todos Clientes" na tela principal (padrão: Clientes Lexos)
- [x] Clientes Lexos = clientes com receita contábil OU organização vinculada OU contratos (qualquer status)
- [x] Fix: Importação de contratos falha porque datas dd/mm/yyyy não são convertidas para formato SQL DATE (yyyy-mm-dd)
- [x] Fix: Importação de organizações não salva Código T - header "Código T" não reconhecido (mapeado como "CodigoT") e tabela precisa suportar múltiplos códigos T por organização
- [x] Remover colunas "Agrupador" e "Tipo Contrato" da linha principal da tabela de clientes
- [x] Adicionar coluna "Tipo Contrato" na tabela de contratos ativos (linha expansível)
- [x] Mostrar valor total por agrupador na linha expansível (soma contratos por agrupador = composição do MRR)
- [x] Corrigir ordenação da receita contábil para ordem cronológica (JAN, FEV, MAR...)
- [x] Filtro de inconsistências com contagem: (1) Contrato ativo sem receita contábil, (2) Contrato ativo sem plano principal (Lexos RP ou Lexos Hub Principal), (3) Contrato Hub sem Tenant ID na organização
- [x] Fix: Composição MRR por agrupador deve usar o campo agrupador da tabela PLANOS (via join codigo_produto), não o campo agrupador do contrato
- [x] Fix: Pedido Coleta e Pedido Full devem buscar valor do contrato cujo plano tem agrupador "Pedido Coleta" e "Pedido Full" respectivamente
- [x] Nova inconsistência: clientes do produto HUB que não têm contrato com agrupador "Pedido Coleta" cadastrado
- [x] Filtro "Ativos" / "Todos" na listagem de clientes (padrão: Ativos)
- [x] Melhorar visualização mobile da tela de clientes (layout compacto, legível)
- [x] Contratos ocultos por padrão na linha expandida - mostrar apenas com botão "Ver contratos"
- [x] Remover agrupadores "Pedido Coleta" e "Pedido Full" da composição MRR (já exibidos separadamente)
- [x] Fix: Não acusar inconsistência (sem plano principal / sem pedido coleta) quando cliente só tem contrato de CNPJ Adicional
- [x] Exibir nome da organização na linha expandida, clicável para filtrar clientes da mesma organização
- [x] Fix: Filtro de inconsistências mostra contagem diferente do resultado filtrado - movido para server-side (aplica como WHERE na query principal, respeitando paginação e todos os filtros)
- [x] Fix: Inconsistência "sem plano principal" deve considerar "Lexos ERP" como plano principal válido
- [x] Remover colunas "Contrato" (código) e "Agrupador" da lista de contratos expandida, adicionar coluna "Tipo Plano"
- [x] Filtro por produto na listagem de clientes: dinâmico (lê valores distintos da tabela planos) + "Não identificado"
- [x] Filtro multi-select por Tipo Plano na listagem de clientes (lê valores distintos de tipo_contrato da tabela planos)
- [x] Filtro multi-select por Agrupador na listagem de clientes (lê valores distintos de agrupador da tabela planos)
- [x] MRR na lista deve desconsiderar contratos cujo codigo_produto não existe na tabela planos cadastrada
- [x] Filtro "Clientes Lexos": critério de contrato ativo só vale se o contrato estiver vinculado a um plano cadastrado na tabela planos
- [x] Exibir total de MRR para os registros filtrados na tela
- [x] Corrigir exibição duplicada do Tenant ID (mostrar apenas uma vez)
- [x] Nova inconsistência: clientes com receita contábil mas sem contrato ativo vinculado a plano cadastrado
- [x] Criar página Analytics no menu lateral
- [x] Gráfico de MRR por Produto
- [x] Gráfico de MRR por Agrupador do plano
- [x] Exibir lista de produtos não cadastrados na tela de planos (código + descrição, sem repetição)
- [x] Totalizar receita contábil no header da listagem de clientes (ao lado do MRR total)
- [x] Total receita contábil no header deve considerar apenas o último mês disponível
- [x] Gráfico de receita contábil ao longo dos meses na página Analytics
- [x] Gráfico de MRR por mês (a partir de Jan/2026) usando data_assinatura e data_cancelamento dos contratos
- [x] Gráfico de NMRR, Churn e Expansion por mês
- [x] Drill-down no gráfico de New MRR/Churn/Expansion: clicar na barra mostra detalhes dos clientes por categoria e mês
- [x] Adicionar coluna "plano" na tabela de tipo contrato (Business, Corporate, etc.)
- [x] Renomear "Planos" para "Tipo Contrato" em todo o sistema (menu, títulos, filtros, gráficos)
- [x] Filtro por Plano na listagem de clientes (multi-select com valores distintos da coluna plano)
- [x] Gráfico de MRR por Plano no Analytics (MRR total do cliente, identificado pelo contrato vinculado ao tipo contrato com coluna plano preenchida)
- [x] Permitir cadastro de novos registros na tela de Tipo Contrato
- [x] Criar opção para cadastrar novos usuários na área administrativa
- [x] Lista de contratos expandida: mostrar apenas contratos com tipo contrato vinculado (codigo_produto na tabela planos)
- [x] Inconsistência "Receita sem contrato ativo": considerar temporalidade (cruzar com último mês de receita e verificar se contrato estava ativo naquele mês)
- [x] Modal drill-down Analytics: tela mais larga para mais colunas visíveis
- [x] Modal drill-down Analytics: barra de rolagem horizontal visível sem precisar rolar até o final
- [x] Modal drill-down Analytics: linha única por cliente com MRR total (não dividir por contrato)
- [x] Modal drill-down Analytics: coluna Plano (contrato vinculado a tipo contrato com plano preenchido)
- [x] Modal drill-down Analytics: data assinatura, data situação e status do contrato que identifica o plano (ou "Plano não Identificado")
- [x] Lista de clientes: filtro por data de contratação (data_assinatura mais antiga dos contratos com tipo contrato vinculado e plano preenchido)
- [x] Lista de clientes: substituir coluna Pedido Coleta pela Data Contratação
- [x] Fix: Modal drill-down Analytics aparecendo estreito e sem colunas visíveis (Plano, MRR, Data Assinatura, etc.)
- [x] Fix: Data de contratação - considerar data_assinatura mais antiga de contratos com tipo contrato vinculado (sem exigir plano preenchido)
- [x] Fix: Modal drill-down sem barra de rolagem vertical
- [x] Modal drill-down: nome do cliente como link que abre nova janela na lista de clientes com o cliente filtrado e expandido
- [x] Lista de clientes: adicionar coluna Plano na tabela principal
- [x] Fix: Importação de organizações não reconhecia colunas CodigoTotvs e tenantId (adicionadas variações de nomes)
- [x] Importação: indicação visual de colunas mapeadas (verde) vs não mapeadas (vermelho/laranja) na pré-visualização
- [x] Importação: opção de match manual de colunas não mapeadas via dropdown na pré-visualização
- [x] Organizações: remover duplicatas (mesmo organizacaoId + codigoT), preferindo excluir registros menos preenchidos (verificado: 0 duplicatas existentes)
- [x] Organizações: criar constraint UNIQUE em (organizacao_id, codigo_t) para prevenir futuras duplicatas (já existia uq_org_codigo)
- [x] Organizações: ajustar lógica de upsert para usar chave composta (organizacaoId + codigoT) corretamente
- [x] Organizações: garantir que importação sem codigoT/tenantId/nome não sobrescreva valores já preenchidos
- [x] Organizações: botão exportar que copia registros em formato tab-separated para área de transferência (compatível Google Sheets)
- [x] Lista clientes: mostrar CNPJ ao expandir linha do cliente
- [x] Lista clientes: indicador de organização com contagem de outros clientes (+N)
- [x] Lista clientes: botão exportar para clipboard (tab-separated) com colunas: OrganizacaoId, Nome Org, Código, Nome, CNPJ, Produto, Plano, MRR, Contratação, Status, meses receita contábil (últimos 13), receita por agrupador, Pedido Full, Pedido Coleta
- [x] Exportação clientes: remover colunas duplicadas Receita Pedido Coleta e Receita Pedido Full dos agrupadores
- [x] Exportação clientes: adicionar coluna TenantId da organização
- [x] Criar tabela gmv_hub (tenant_id, mes, ano, valor decimal) no banco
- [x] Criar tabela pedidos_hub (tenant_id, mes, ano, quantidade inteiro) no banco
- [x] Backend: função de upsert GMV com opção sobrescrever ou apenas adicionar novos
- [x] Backend: função de upsert Pedidos com opção sobrescrever ou apenas adicionar novos
- [x] Frontend: tela de importação GMV Hub no admin
- [x] Frontend: tela de importação Pedidos Hub no admin
- [x] Navegação: adicionar links para as novas telas no sidebar
- [x] Fix: Importação GMV/Pedidos Hub com muitos registros causava timeout/erro JSON - otimizado com batch INSERT (500 por lote)
- [x] Expansão cliente HUB: mostrar pedidos e GMV ao longo dos meses (quando tem tenantId vinculado)
- [x] Renomear inconsistência "Ativo sem receita contábil" para "Contrato ativo sem receita contábil"
- [x] Nova inconsistência: "Pedidos sem receita contábil" - clientes com pedidos a partir do último mês de receita disponível, mas sem receita, excluindo novos contratos posteriores ao último mês
- [x] UI: Reorganizar seção expandida do cliente - juntar Pedidos e GMV em tabela única, reduzir poluição visual
- [x] Fix: Meses duplicados na tabela expandida (normalizar formato de mês)
- [x] Fix: Scroll horizontal da tabela deve iniciar à direita (meses recentes visíveis)
- [x] Fix: Header "Mês" da tabela ficando por baixo das células ao scrolar (z-index)

## Módulo TOTVS Ficha de Faturamento
- [x] Schema: tabela totvs_clientes (id, user_id, customer_code, created_at) para lista de clientes TOTVS por usuário
- [x] Schema: tabela totvs_sessions (id, user_id, cookies_json encrypted, status, expires_at, created_at) para armazenar cookies de sessão TOTVS
- [x] Backend: rota proxy para autenticação TOTVS via popup (abrir popup, capturar cookies no backend)
- [x] Backend: rota proxy createCustomerSession (POST com cookies armazenados)
- [x] Backend: rota proxy generateBillingReportPlatDig (GET com cookies, retorna XML parsed)
- [x] Backend: parser SpreadsheetML (XML) com suporte a ss:Index para células esparsas
- [x] Backend: CRUD de clientes TOTVS (salvar lista, listar, remover)
- [x] Backend: rota de geração em batch com rate limiting (800ms entre requests)
- [x] Frontend: tela FichaFaturamento visível apenas para breno.pinheiro@totvs.com.br
- [x] Frontend: popup de login TOTVS com detecção de redirecionamento pós-login
- [x] Frontend: gestão de clientes (colar lista, selecionar/desselecionar, remover)
- [x] Frontend: seleção de período com atalhos (mês atual, anterior, últimos 3, este ano)
- [x] Frontend: geração com progresso em tempo real (barra, contador, estimativa, log)
- [x] Frontend: tabela de resultados com filtros e totalizadores
- [x] Frontend: exportação (copiar TSV, CSV, Excel)
- [x] Navegação: link no sidebar visível apenas para o usuário autorizado
- [x] Frontend: adicionar filtro por período de vencimento na tabela de resultados TOTVS
- [x] Frontend: implementar exportação Excel (.xlsx) da consolidação TOTVS
- [x] UX: Melhorar fluxo de conexão TOTVS - eliminar prompt de colagem manual de cookies, usar página intermediária com instruções claras e campo de input
- [x] Extensão Chrome: manifest.json, content script para suporte.totvs.com, captura cookies com chrome.cookies API
- [x] Extensão Chrome: botão flutuante no portal TOTVS para enviar cookies com 1 clique
- [x] Backend: endpoint REST para receber cookies da extensão com token de autenticação
- [x] Frontend: atualizar dialog de conexão para mostrar instrução de instalar extensão + fallback manual
- [x] Empacotar extensão como .zip para instalação local (chrome://extensions modo desenvolvedor)
- [x] Redesign: Extensão faz fetch com credentials:include (como a versão funcional do usuário)
- [x] Redesign: Extensão envia resultados parseados para o Base Ativa via API (não mais cookies)
- [x] Redesign: Backend recebe resultados da extensão via endpoint REST
- [x] Redesign: Frontend comunica com extensão via window.postMessage para disparar geração
- [x] Redesign: Remover lógica de proxy TOTVS do backend (não funciona sem cookies do browser)
- [x] Schema: tabela totvs_faturamento para persistir registros de ficha de faturamento no banco
- [x] Backend: salvar resultados da extensão na tabela totvs_faturamento (não mais em memória)
- [x] Backend: limpar ".00" do código do cliente (CLIEN_FATU) antes de salvar
- [x] Backend: endpoint de progresso que retorna current/total/estimativa durante geração
- [x] Frontend: polling de progresso em tempo real mostrando "10/1000" com estimativa de tempo
- [x] Frontend: remover exportação para Sheets (dados ficam no banco)
- [x] Frontend: exibir resultados salvos no banco (não mais transientes em memória)

## Tela Organizações Hub
- [x] Backend: procedure listagem organizações com tenant_id preenchido (nome, MRR agregado, plano)
- [x] Backend: procedure detalhes expandidos (tenant_id, clientes vinculados, pedidos, GMV)
- [x] Frontend: página OrganizacoesHub com tabela e linha expansível
- [x] Frontend: mostrar tenant_id, códigos de cliente, tabela pedidos/GMV na expansão
- [x] Navegação: link no sidebar abaixo de Clientes

## Melhorias Organizações Hub
- [x] Linha de faturamento na tabela expandida (totvs_faturamento vinculado por código cliente + tipo contrato cadastrado)
- [x] Tooltip no hover da célula faturamento mostrando totais por agrupador do tipo contrato
- [x] Coluna "Último GMV" na listagem principal (último mês disponível na base)
- [x] Coluna "Contrato Ativo" indicando se algum cliente da org tem contrato ativo vinculado a tipo contrato cadastrado
- [x] Ordenação: maior GMV primeiro, MRR como desempate
- [x] Filtro busca Organizações Hub: pesquisar por nome org, nome clientes, código clientes, tenant ID, CNPJ clientes (server-side)
- [x] Tela Clientes: filtro texto pesquisa por nome cliente, nome organização, código cliente, CNPJ (normalizado)
- [x] Ambas telas (Clientes e Org Hub): CNPJ normalizado na busca (ignorar pontos, traços, barras)
- [x] Org Hub expansão: totais por agrupador do tipo contrato (soma contratos dos clientes)
- [x] Org Hub expansão: lista de contratos dos clientes (expansível, como na listagem de clientes)
- [x] Org Hub expansão: valores de Pedido Full e Pedido Coleta separados
- [x] Listagem Clientes: corrigir para mostrar Pedido Full E Pedido Coleta (atualmente só mostra Full)
- [x] Fix Org Hub: listagem principal não mostra todas as colunas em tela de notebook (scroll horizontal ou compactar)
- [x] Fix Org Hub: primeiro mês da tabela pedidos/GMV/faturamento fica por baixo do header sticky left
- [x] Fix Org Hub: tabela de contratos vinculados não mostra todas as colunas (priorizar código, produto, tipo contrato, valor, status)
- [x] Performance Org Hub: reescrever query com JOINs pré-agregados em vez de subqueries correlacionadas
- [x] Performance Org Hub: adicionar índices (tenant_id, organizacao_id, contratos codigo_t+status, planos codigo_produto, gmv_hub tenant+mes+ano)
- [x] Performance Org Hub: paginação frontend (50 por página)

## Extensão TOTVS - Correções v3.2
- [x] Fix: GENERATE_BATCH não chega ao Service Worker (nested sendMessage causa SW death entre callbacks)
- [x] Fix: app-bridge.js reescrito com Promise wrapper e single sendMessage (GENERATE_BATCH_WITH_CONFIG)
- [x] Fix: background.js agora lê config internamente via chrome.storage (não depende de nested call)
- [x] Fix: Adicionado logging detalhado em app-bridge.js e background.js para debug
- [x] Fix: keepAlive iniciado ANTES de ler config para evitar SW death
- [x] Extensão v3.2.0 empacotada e upload atualizado
- [x] Fix: Parser SpreadsheetML tratava Row[0] como headers mas TOTVS usa Row[0]=título, Row[1]=headers, Row[2+]=dados
- [x] Fix: Regex de células reescrito para capturar ss:Index diretamente no <Cell> e suportar células sem <Data>
- [x] Limpeza dos 66 registros com campos NULL importados pelo parser bugado
- [x] Extensão v3.3.0 empacotada e upload atualizado
- [x] Upsert totvs_faturamento: usar chave composta (cliente_fatu + compet + contrato + produto) para atualizar registros existentes em vez de duplicar
- [x] Analytics: Tabela de distribuição de organizações Hub por faixa de GMV (último mês disponível)
- [x] Importação: Nova aba para importar ERPs integrados por tenant_id (tabela erp_integracoes)
- [x] Analytics: Filtro multi-select por ERP na tabela de distribuição de GMV
- [x] Analytics: Coluna % GMV na tabela de distribuição de GMV
- [x] Converter campos emissao e vencto de varchar para DATE no banco e ajustar código para salvar como data
- [x] Fix React error #31: emissao/vencto são Date objects do Drizzle, normalizar para string dd/mm/yyyy antes de renderizar no JSX
- [x] Fix faturamento Org Hub inflado: query SQL usava REPLACE que removia ponto decimal (1085.36 → 108536), corrigido para CAST direto
- [x] Fix parseDecimalBR no Totvs.tsx: detectar se valor já está em formato decimal (sem vírgula) antes de aplicar conversão BR

## Reestruturação Tela Faturamento
- [x] Renomear tela "Ficha de Faturamento TOTVS" para "Faturamento" (menu e título)
- [x] Mudar visibilidade: de apenas breno.pinheiro@totvs.com.br para todos os administradores (role=admin)
- [x] Remover aba "Clientes" (lista de seleção persistida não é mais necessária)
- [x] Renomear aba "Gerar Fichas" para "Importação"
- [x] Simplificar importação: ao colar códigos e clicar adicionar, não exibir lista, apenas mostrar "X códigos adicionados na seleção"
- [x] Adicionar opções de seleção de clientes na aba Importação: todos os clientes, contratos assinados últimos 30 dias, clientes de um produto específico, clientes com último registro anterior a data/hora X
- [x] Criar aba "Faturamento" como aba principal (abre por padrão) mostrando todos os registros importados com filtros
- [x] Adicionar coluna updated_at no banco (data de inserção/atualização do registro) e exibir na tabela
- [x] Permitir filtrar por data de inserção/atualização (incluindo horário)
- [x] Atualizar REST endpoints da extensão para aceitar admins (não só email específico)
- [x] UX: Aumentar duração dos toasts de erro para que não sumam tão rápido (pelo menos 10s para erros)
- [x] Faturamento: botão "Copiar para área de transferência" que exporta TODOS os registros filtrados (todas as páginas) em formato TSV para Google Sheets

## Filtros Faturamento v2
- [x] Remover filtro select de clientes (já tem campo texto)
- [x] Melhorar campo texto: filtrar por nome cliente, nome organização, código cliente, número NF
- [x] Filtro Produto: usar produto da tabela tipo_contrato (relacionar código produto faturamento com código produto tipo_contrato)
- [x] Filtro Tipo Contrato: coluna tipo_contrato da tabela tipo_contrato
- [x] Filtro Descrição: coluna descrição da tabela tipo_contrato
- [x] Filtro Lexos/Todos: Lexos = só registros cujo código produto existe na tabela tipo_contrato; Todos = sem filtro

## Resiliência da Importação
- [x] Auto-recuperação: persistência de estado no localStorage + reattach automático ao job ativo no servidor
- [x] Importação em background: extensão + backend continuam independente do frontend (navegar não para)
- [x] Ao voltar à tela de importação, detecta job ativo e mostra progresso em tempo real
- [x] Detecção de stale (sem progresso 2+ min): aviso com botões "Verificar" e "Parar"
- [x] Botão "Monitorar" no histórico para reatach manual a jobs running
- [x] Fix: Botão "Parar" deve atualizar status do job no banco para "stopped" (não apenas limpar localStorage)
- [x] Fix: Extensão v3.4 - retry agressivo (5 tentativas, backoff exponencial até 16s), handler ABORT, pausa após 5 falhas consecutivas, detecção de servidor indisponível

## Tela Contratos TOTVS
- [x] Adicionar coluna `item` na tabela contratos
- [x] Alterar unique key para incluir item e data_assinatura_item: (codigo_t, codigo_produto, numero_contrato, item, data_assinatura_item)
- [x] Criar backend: listagem de contratos com filtros e paginação, JOIN com planos para Tipo Contrato
- [x] Criar backend: endpoints de importação (createJob, receiveResults, completeJob) para contratos via extensão
- [x] Atualizar extensão: adicionar suporte a extração de contratos do Empodera (captura auth, fetch contratos)
- [x] Criar frontend: tela Contratos com aba principal (listagem) e aba Importação
- [x] Adicionar coluna updated_at visível na listagem de contratos
- [x] Menu lateral: adicionar "Contratos" no grupo TOTVS

## Tela Contratos (Menu TOTVS)
- [x] Rota /contratos registrada no App.tsx
- [x] Menu "Contratos" adicionado no DashboardLayout sob seção TOTVS
- [x] Aba Contratos: listagem paginada com filtros (produto, tipo contrato, status, busca, período atualização)
- [x] Aba Contratos: coluna "Tipo Contrato" via join com planos.tipo_contrato pelo codigo_produto
- [x] Aba Contratos: coluna "Atualizado" (data/hora última atualização via updated_at)
- [x] Aba Contratos: exportação (copiar para clipboard) com todos os filtros aplicados
- [x] Aba Importação: seleção de clientes (manual, todos, contratos recentes, por produto, desatualizados)
- [x] Aba Importação: comunicação com extensão via BA360_START_CONTRATOS / BA360_ABORT_CONTRATOS
- [x] Aba Importação: progresso em tempo real (processados/total, sucesso/erros, ETA)
- [x] Aba Importação: detecção de stale (2min sem progresso) com aviso
- [x] Aba Importação: histórico de jobs com opção de monitorar/deletar
- [x] Aba Importação: dialog de setup (extensão + Empodera auth)
- [x] Extensão: background.js com lógica de extração de contratos do Empodera (adaptive rate limiting)
- [x] Extensão: app-bridge.js com handlers para BA360_START_CONTRATOS, BA360_ABORT_CONTRATOS, BA360_CHECK_EMPODERA_AUTH
- [x] Extensão: upsert direto no banco (sem necessidade de copiar/colar) via API /api/contratos-extension/receive-results
- [x] Extensão: chave de upsert composta (codigo_t, codigo_produto, numero_contrato, item, data_assinatura_item)
- [x] Extensão: campo item incluído na extração e envio
- [x] Extensão reempacotada e URL de download atualizada
- [x] Testes vitest para contratosRouter (12 testes passando)

## Melhorias Importação Faturamento
- [x] Fix: Progresso da importação para de atualizar quando aba perde foco (backend continua, frontend não)
- [x] Performance: Processar múltiplos clientes simultaneamente (3-5 concorrentes) para acelerar importação

## Fix Service Worker restart perde estado
- [x] Persistir estado do job (jobId, clients, index, config) em chrome.storage.local
- [x] Auto-resume na inicialização do Service Worker quando há job pendente
- [x] Usar chrome.alarms para manter SW vivo (mais confiável que setInterval)

## Fix Faturamento campos faltando
- [x] Corrigir parseSpreadsheetML: adicionar todos os 21 campos (proposta, cond_pagto, descpro, quant, un, val_unit, per_rateio, qtd_rateio, rps, nf_eletr, parcela, mennota)

## Substituir Receita Contábil por Faturamento + Melhorias
- [x] Organizações Hub: adicionar coluna de faturamento na listagem
- [x] Organizações Hub: permitir ordenação nas colunas
- [x] Clientes: trocar totalizador de receita contábil por faturamento
- [x] Clientes: trocar tabela expandida de receita contábil por faturamento
- [x] Analytics: trocar gráfico de receita contábil por faturamento
- [x] Importação: remover aba receita contábil
- [x] Fix: data de atualização com fuso horário incorreto
- [x] Fix: registros de faturamento sem descrição, quantidade, valor total, valor líquido e NF (corrigido mapeamento snake_case no servidor)

## Ignorar contratos "trocado" no MRR
- [x] Filtrar contratos com status "trocado" no totalizador MRR da tela de clientes (topo)
- [x] Filtrar contratos com status "trocado" no MRR por linha de cliente
- [x] Filtrar contratos com status "trocado" no gráfico MRR do Analytics
- [x] TROCADO removido de todos os filtros de "contrato ativo" (inconsistências, filtros de produto/tipo/agrupador)
- [x] Expansion (NMRR) desativada (era baseada em TROCADO)

## Bug Faturamento Divergente
- [x] Fix: Faturamento exibido na tela de Clientes (expandido) difere do faturamento na Organizações Hub (expandido) para mesmos clientes (TFDRPM, TFDOY9)
- [x] Fix: Faturamento na tela de Clientes (expandido) deve fazer JOIN com planos (tipo contrato) para filtrar apenas produtos cadastrados
- [x] Renomear MRR para "Contrato Lexos" em todo o sistema (backend, frontend, gráficos, totalizadores)
- [x] Remover gráfico MRR Mensal do Analytics

## Bug Registros Duplicados Faturamento
- [x] Bug: Tabela de faturamento com registros duplicados (ex: nota 912 do TDCKF6 aparece 3x no mês 05/2026) - corrigir lógica de upsert na importação
- [x] Limpar registros duplicados existentes no banco

## Exportação Organizações Hub
- [x] Botão "Copiar tudo" na tela Organizações Hub que copia todos os registros (com filtros aplicados) em TSV
- [x] Colunas: Organização ID, Tenant ID, Nome Organização, Plano, Contrato Lexos, GMV (último mês), Faturamento (último mês), Qtd Clientes

## Usar Faturamento na Exportação de Clientes
- [x] Substituir colunas de receita contábil (meses) na exportação de Clientes por coluna de Faturamento (último mês disponível)

## Retry Automático na Importação de Faturamento
- [x] Implementar retry automático no backend para clientes que falharam com HTTP 500 (re-tentar automaticamente ao final do batch)
- [x] Bug: Contratos duplicados (TDCM0Q item 000002 aparece 2x) - mesmo problema de NULL na chave única
- [x] Fix: Limpar NULLs na chave única de contratos, deduplicar, recriar índice

## Extensão v5.3.0 - Resiliência contra Timeouts
- [x] Aumentar timeout do fetch de 30s para 60s (AbortController com 60s)
- [x] Backoff mais agressivo no retry (5s, 15s, 30s, 45s, 60s entre tentativas)
- [x] Máximo de 5 tentativas por cliente (era 3)
- [x] Aumentar delay entre clientes para evitar sobrecarga no TOTVS (1.5s entre batches, min 800ms, concorrência reduzida 2)
- [x] Logs detalhados de cada tentativa com tempo de backoff no console
- [x] Pausa de 500ms entre criação de sessão e download
- [x] Retry pass: espera 15s antes de começar, 3s entre clientes (era 5s/1s)
- [x] Ritmo reduzido automaticamente quando há erros de download (não só de envio)

## Coluna Faturamento na Tela de Clientes
- [x] Adicionar coluna Faturamento (último mês disponível) na tabela principal de Clientes
- [x] Garantir que a coluna Faturamento esteja na exportação de Clientes (já existia)

## Inconsistência: Faturamento sem Receita Contábil + Fix Exportação
- [x] Nova inconsistência: clientes com faturamento em MARÇO mas sem receita contábil em MARÇO
- [x] Fix exportação: coluna faturamento usa último mês disponível na base geral (ORDER BY SUBSTRING correto)

## Inconsistências na Tela de Organizações Hub
- [x] Adicionar dropdown de inconsistências na tela OrganizacoesHub
- [x] Inconsistência 1: Org Hub sem plano principal em nenhum dos clientes vinculados
- [x] Inconsistência 2: Org Hub com pedidos no último mês disponível mas sem faturamento na competência correspondente

## Fix: Duplicatas no Faturamento
- [x] Identificar causa: campo parcela NULL permitia duplicatas (NULL != NULL em unique index MySQL)
- [x] Remover 5.774 registros duplicados (mantendo o mais recente)
- [x] Alterar colunas parcela, compet, contrato, produto, nf_eletr para NOT NULL DEFAULT ''
- [x] Atualizar código de importação para nunca inserir NULL nesses campos
- [x] Atualizar schema Drizzle para refletir as mudanças

## Tags de Inconsistência nas Organizações Hub
- [x] Tag 1: "Pedidos s/ Fat" - Org tem pedidos mas não tem faturamento vinculado a plano principal em nenhum cliente
- [x] Tag 2: "Contrato s/ Fat" - Org tem contrato ativo (plano principal) mas não tem faturamento

## Extensão v5.4.0 - Fix HTTP 500 e Contador
- [x] Fix HTTP 500 com body válido: TOTVS retorna status 500 com Content-Length mismatch mas body contém XLS válido — extensão agora lê body em respostas 500 e trata como sucesso se >1000 chars com XML/Workbook
- [x] Fix contador "5/4": retry pass envia flag isRetry=true ao servidor, que não incrementa processed_clients novamente (evita ultrapassar totalClients)
- [x] Server: appendJobResults aceita isRetry param — não incrementa processed_clients no retry, ajusta success/error counts corretamente
- [x] Extensão v5.4.0 empacotada e URL de download atualizada

## Extensão v5.5.0 - Fallback NF Consulta
- [x] Implementar fallback automático: quando generateBillingReportPlatDig falhar, usar nextPayment + pendingInvoiceDetail
- [x] Adicionar função fetchNFConsulta (POST /api/rest/cst/header com filtro por período)
- [x] Adicionar função fetchInvoiceDetail (POST /api/rest/cst/pendingInvoiceDetail)
- [x] Mapear campos do pendingInvoiceDetail para formato totvs_faturamento
- [x] Integrar fallback no fluxo principal do startFaturamentoJob (após todas as tentativas falharem)
- [x] Atualizar manifest.json para v5.5.0
- [x] Empacotar e fazer upload da extensão
- [x] Atualizar URL de download no servidor

## Extensão v5.5.1 - Fix fallback + reduzir tentativas
- [x] Reduzir tentativas da Ficha de Faturamento de 5 para 2 (ir mais rápido para fallback)
- [x] Integrar fallback diretamente no loop principal (não esperar retry pass)
- [x] Remover recriação de sessão no fallback (já foi criada pelo downloadForClient)
- [x] Não tentar fallback quando sessão falha (sessionFailed flag) - cliente não existe no portal
- [x] Empacotar v5.5.1 e atualizar URL de download

## Extensão v5.5.2 - Fix Content-Type header
- [x] Fix Content-Type do endpoint /header (form-urlencoded, não JSON — causava 415)
- [x] Adicionar Accept e charset headers ao pendingInvoiceDetail
- [x] Adicionar debug logging para rastrear cabecalho e detail payload

## Extensão v5.5.3 - Fix cobertura de período no fallback
- [x] Fix: /header endpoint filtra por data de EMISSÃO, não VENCIMENTO — NFs emitidas antes do período mas com parcelas no período não eram encontradas
- [x] Solução: ampliar range de emissão para 2 anos antes do período solicitado (computeWideEmissaoDe)
- [x] filterParcelasByPeriod já filtra corretamente por vencimento (cpvencimento) dentro do período real
- [x] Empacotar v5.5.3 e atualizar URL de download

## Extensão v5.5.4 - Skip retry quando fallback teve sucesso
- [x] Não incluir cliente na retry pass quando fallback NF Consulta retornou success: true
- [x] Empacotar v5.5.4 e atualizar URL de download

## Extensão v5.6.0 - Enriquecer fallback com Guia de Atendimento
- [x] Implementar fetchGuiaAtendimento: GET /autoatendimento_document_visualizer?a=2&b={client}&c={rps}&d={empresa+filial}&e={store}
- [x] Parsear HTML da Guia para extrair tabela de itens (descrição, qtde, preço unitário, valor total)
- [x] Match descrição da Guia com descricao_produto da tabela de planos (via servidor)
- [x] Gerar registros individuais por produto (em vez de 1 registro genérico por parcela)
- [x] Empacotar v5.6.0 e atualizar URL de download

## Inconsistência: Cliente não localizado no TOTVS (v5.6.1)
- [x] Extensão: detectar createCustomerSession 500 / "Cliente não localizado" e enviar ao servidor
- [x] Servidor: endpoint para registrar inconsistência client_not_found vinculada ao cliente
- [x] Servidor: endpoint para resolver inconsistência (auto-resolve quando cliente é encontrado)
- [x] Frontend: tag de inconsistência na lista de organizações (badge laranja)
- [x] Frontend: filtro "Cliente não localizado no TOTVS" no filtro de inconsistências
- [x] Frontend: mostrar qual cliente tem a inconsistência na visualização expandida da organização
- [x] Exportação clipboard: incluir tag na coluna de inconsistências
- [x] Empacotar v5.6.1 e atualizar URL de download

## Tag "Importado RPS" na tela de Faturamento (v5.6.2)
- [x] Schema: adicionar coluna `source` na tabela totvs_faturamento (enum: 'ficha' | 'rps')
- [x] Extensão: enviar campo `source: 'rps'` nos registros gerados pelo fallback
- [x] Backend: persistir campo source ao salvar registros
- [x] Frontend: badge "RPS" (amber) na coluna NF para registros com source='rps'
- [x] Frontend: filtro por fonte (Todas / Ficha Faturamento / Importado RPS)
- [x] Empacotar v5.6.2 e atualizar URL de download

## Refatoração inconsistências Pedidos/Contrato s/ fat
- [x] Quebrar "Pedidos s/ fat" em 3 cenários: nenhum faturamento, sem Lexos, sem Lexos último mês
- [x] Quebrar "Contrato s/ fat" em 3 cenários: nenhum faturamento, sem Lexos, sem Lexos último mês
- [x] Manter filtros atuais (2 opções), mas tags visuais mostram cenário específico
- [x] Atualizar contagem de inconsistências para somar os 3 cenários de cada tipo

## Coluna Data de Assinatura nos Contratos Ativos
- [x] Coluna "Data de Assinatura" na lista de contratos ativos (expansão organização no Organizações Hub)
- [x] Coluna "Data de Assinatura" na lista de contratos ativos (expansão cliente)
- [x] Coluna oculta no mobile (hidden em telas pequenas)

## Nova inconsistência "Sem fat último mês" + simplificar cenários
- [x] Nova tag "Sem fat último mês": contrato ativo (plano principal) + pedido no último mês + sem faturamento Lexos no último mês
- [x] Novo filtro no dropdown de inconsistências para "Sem fat último mês"
- [x] Remover cenário "(último mês)" das tags "Pedidos s/ fat" e "Contrato s/ fat" (ficam apenas nenhum e s/ Lexos)

## Faturamento e Contratos acessíveis a usuários comuns
- [x] Tela de Faturamento acessível a usuários comuns (não apenas admin)
- [x] Tela de Contratos acessível a usuários comuns (não apenas admin)
- [x] Aba de importação em Faturamento visível apenas para admin
- [x] Aba de importação em Contratos visível apenas para admin

## Excluir contratos novos da inconsistência "Contrato s/ Fat"
- [x] Excluir da tag/filtro "Contrato s/ Fat" organizações cujo contrato principal foi assinado no mesmo mês do último faturamento disponível na base

## Remover inconsistências da tela de clientes e nova inconsistência no Hub
- [x] Remover "Contrato ativo sem receita contábil" da tela de clientes
- [x] Remover "Receita sem contrato ativo" da tela de clientes
- [x] Remover "Pedidos sem receita contábil" da tela de clientes
- [x] Remover "Faturamento [mês] sem receita contábil" da tela de clientes
- [x] Manter "Sem tipo contrato principal" apenas na tela Organizações Hub (remover da tela clientes)
- [x] Nova inconsistência no Organizações Hub: "Fat s/ Contrato" — organização com clientes que têm faturamento no último mês mas sem contrato ativo

## Novas inconsistências na tela de clientes
- [x] "Fat s/ Organização" — cliente com faturamento de planos Lexos (qualquer mês) sem vínculo com organização
- [x] "Contrato s/ Organização" — cliente com contrato ativo sem vínculo com organização

## Tooltip faturamento por agrupador na tela de clientes
- [x] Tooltip com total por agrupador ao passar mouse nas células de faturamento na expansão do cliente (tela Clientes)

## Tooltip faturamento + Inconsistência "Não encontrado TOTVS"
- [x] Tooltip com total por agrupador ao passar mouse nas células de faturamento na expansão do cliente (tela Clientes)
- [x] Nova inconsistência "Não encontrado TOTVS" na tela de clientes (tag + filtro)

## Badge "Não encontrado TOTVS" na linha do cliente
- [x] Badge visual "Não encontrado TOTVS" na linha do cliente na tela de Clientes quando tem inconsistência client_not_found ativa

## Campos última sincronização no cliente
- [x] Adicionar campo ultima_sync_faturamento (datetime) na tabela clientes
- [x] Adicionar campo ultima_sync_contratos (datetime) na tabela clientes
- [x] Atualizar importação de faturamento para gravar ultima_sync_faturamento nos clientes importados com sucesso
- [x] Atualizar importação de contratos para gravar ultima_sync_contratos nos clientes importados com sucesso
- [x] Incluir ultima_sync_faturamento e ultima_sync_contratos como colunas na exportação (clipboard/TSV) dos clientes

## Seletor faturamento total/líquido na tela de Analíticas
- [x] Adicionar seletor para escolher entre faturamento total (val_total) e líquido (val_liqd) nos gráficos da tela de Analíticas

## Filtro de inconsistências na tela de Faturamento
- [x] Adicionar dropdown de inconsistências na tela de Faturamento
- [x] Inconsistência "Faturamento sem competência" (compet nulo ou vazio)
- [x] Inconsistência "Competência anterior a 2025" (compet antes de 01/2025)

## Ajuste filtros Ativos e Clientes Lexos na tela de clientes
- [x] Filtro "Ativos": considerar ativo se tem contrato ativo com plano cadastrado OU faturamento no último mês disponível OU receita contábil no último mês disponível
- [x] Filtro "Clientes Lexos": considerar Lexos se tem contrato com plano cadastrado OU faturamento de plano cadastrado (qualquer mês) OU receita contábil (qualquer mês)

## Gráfico Waterfall de decomposição MRR (Analytics)
- [x] Backend: procedure para calcular decomposição MRR entre dois meses (MRR inicial, Churn, Novas vendas, Retração, Expansão, MRR final)
- [x] Backend: quebra por tipo de contrato (via planos cadastrados) para cada componente
- [x] Backend: lista detalhada de clientes por componente (drill-down)
- [x] Frontend: seletores de mês inicial e mês final
- [x] Frontend: gráfico Waterfall Chart com barras de cada componente
- [x] Frontend: tooltips com valor total, quantidade de clientes e quebra por tipo de contrato
- [x] Frontend: drill-down ao clicar em componente (lista de clientes com valor inicial, final, diferença, tipo contrato)

## Waterfall MRR - Lógica por Organização
- [x] Backend: agrupar faturamento por organização (não por cliente individual)
- [x] Backend: Churn = organização inteira parou de faturar (nenhum cliente vinculado tem faturamento no mês final)
- [x] Backend: Novas Vendas = organização inteira começou a faturar (nenhum cliente vinculado tinha faturamento no mês inicial)
- [x] Backend: Clientes sem organização são tratados individualmente (como se fossem sua própria organização)
- [x] Backend: Expansão = novo cliente começou a faturar em organização que já tinha faturamento, ou aumento de valor
- [x] Backend: Retração = cliente parou de faturar em organização que continua faturando, ou redução de valor
- [x] Ajustar drill-down para refletir nova lógica por organização

## Waterfall Drill-Down - Agrupamento por Organização
- [x] Backend: retornar dados agrupados por organização no drill-down de Churn e Novas Vendas
- [x] Backend: incluir nome da organização, lista de tipos de contrato e valor total da org
- [x] Frontend: exibir drill-down de Churn/Novas Vendas agrupado por organização (não por cliente)
- [x] Frontend: mostrar todos os tipos de contrato da org (não apenas um)

## Importação de Receita Contábil - Tela de Paste
- [x] Frontend: tela de importação com textarea para colar dados tabulares (nome, código, meses variáveis)
- [x] Frontend: parser de dados tab-separated com detecção automática de colunas de meses
- [x] Frontend: preview dos dados parseados antes de confirmar importação
- [x] Backend: procedure para receber dados e fazer upsert na tabela receita_contabil
- [x] Integrar na navegação (menu Admin/Importação)

## Receita Contábil - Mapeamento de Colunas e Auto-Cadastro
- [x] Frontend: adicionar painel de mapeamento de colunas na aba Receita Contábil (código, nome, meses)
- [x] Backend: auto-cadastrar clientes inexistentes na tabela de clientes durante importação de receita

## Tela de Visualização da Receita Contábil
- [x] Backend: query para listar receita contábil pivotada (clientes x meses) com filtro por nome/código
- [x] Frontend: página ReceitaContabil com tabela de clientes e colunas de meses dinâmicas
- [x] Frontend: filtro por nome do cliente ou código
- [x] Navegação: adicionar no menu TOTVS abaixo de Contratos

## Inconsistências Receita Contábil x Faturamento
- [x] Backend: query para clientes com receita contábil no último mês mas sem faturamento no mesmo período
- [x] Backend: query para clientes com faturamento no último mês mas sem receita contábil no mesmo período
- [x] Frontend: adicionar os dois novos filtros de inconsistência na tela de clientes

## Seletor Faturamento Líquido/Bruto
- [x] Backend: suportar parâmetro tipoFaturamento (liquido/bruto) nas queries de clientes e organizações
- [x] Frontend Clientes: seletor de tipo de faturamento, coluna, tabela expandida e total no topo
- [x] Frontend Organizações: seletor de tipo de faturamento, coluna, tabela expandida e total no topo

## Receita Contábil - Comparação e Melhorias
- [x] Backend: incluir nome da organização na query de receita contábil (join com organizacoes)
- [x] Backend: buscar também por nome da organização no filtro de texto
- [x] Backend: nova query/modo comparação que retorna receita contábil + faturamento líquido para um mês específico
- [x] Frontend: coluna Organização na visualização padrão
- [x] Frontend: seletor de mês para ativar modo comparação
- [x] Frontend: no modo comparação, exibir apenas colunas Receita Contábil e Faturamento (líquido) do mês selecionado
- [x] Frontend: totais para ambas as colunas (receita e faturamento)
- [x] Frontend: botão exportar (clipboard tab-separated)

## Parametrização de Impostos e Cálculo de Faturamento Líquido
- [x] Backend: criar tabela `impostos` no banco (nome, aliquota_percentual)
- [x] Backend: seed com PIS 0,65%, COFINS 3%, INSS 2,7%, ISS 2%
- [x] Backend: CRUD de impostos (listar, criar, atualizar, excluir)
- [x] Frontend: tela de parametrização de impostos em Administração
- [x] Backend: substituir val_liqd por cálculo dinâmico (val_total * (1 - soma_impostos/100)) em todas as queries
- [x] Aplicar cálculo na tela de Clientes
- [x] Aplicar cálculo na tela de Organizações
- [x] Aplicar cálculo na tela de Receita Contábil (comparação)
- [x] Aplicar cálculo na tela de Analytics

## Seletor Total/Líquido no Waterfall
- [x] Backend: adicionar parâmetro tipoFaturamento nas procedures getMrrWaterfallData e getMrrWaterfallDrillDown
- [x] Frontend: adicionar seletor Total/Líquido no gráfico Waterfall (ao lado dos seletores de mês)

## Inconsistências na Receita Contábil (modo comparação)
- [x] Backend: adicionar parâmetro de filtro de inconsistência na query de receita contábil comparação
- [x] Inconsistência "Receita sem Faturamento": clientes com receita contábil no mês mas sem faturamento líquido
- [x] Inconsistência "Divergência": clientes com diferença significativa entre receita contábil e faturamento líquido (>10%)
- [x] Frontend: seletor de inconsistências na tela de Receita Contábil (visível apenas no modo comparação)

## Separar Analytics em Abas (Faturamento e Contratos)
- [x] Separar página Analytics em duas abas: Faturamento e Contratos
- [x] Aba Faturamento: gráfico de faturamento ao longo dos meses + seletor Total/Líquido + Waterfall MRR
- [x] Aba Faturamento: mover gráfico de clientes por faixa de GMV para esta aba
- [x] Gráfico GMV: adicionar coluna com valor de faturamento e coluna com %faturamento
- [x] Aba Contratos: gráficos relacionados a contratos (existentes)
- [x] Seletor Líquido/Bruto visível apenas na aba de Faturamento

## Gráfico Faturamento por Produto + Seletor Unificado
- [x] Schema: adicionar coluna tipo_receita (Transacional/Recorrente) na tabela planos
- [x] Backend: preencher tipo_receita para registros existentes (Pedido Coleta/Full = Transacional, demais = Recorrente)
- [x] Frontend: exibir e permitir edição da coluna tipo_receita na tela de Tipo Contrato
- [x] Backend: nova query de faturamento por produto ao longo dos meses com quebra por tipo_receita para HUB
- [x] Frontend: novo gráfico de faturamento por produto (com HUB dividido em Transacional/Recorrente) na aba Faturamento
- [x] Frontend: seletor único Total/Líquido no topo da aba Faturamento (remover seletores individuais dos gráficos)

## Tela de Configurações + Exceções de Competência
- [x] Frontend: criar tela Configurações na área admin com abas (Impostos + Exceções de Competências)
- [x] Frontend: mover conteúdo da tela Impostos para aba dentro de Configurações
- [x] Schema: criar tabela excecoes_competencia (id, mes, ano, descricao, created_at)
- [x] Backend: CRUD de exceções de competência (listar, criar, excluir)
- [x] Backend: seed com exceções para competências vazias + todos os meses de 2017 e 2018
- [x] Frontend: aba Exceções de Competências com listagem e formulário para adicionar/remover
- [x] Backend: atualizar todas as queries de faturamento para usar data_emissao quando competência vazia ou em mês de exceção
- [x] Aplicar lógica de exceção na tela de Clientes (faturamento expandido)
- [x] Aplicar lógica de exceção na tela de Organizações Hub
- [x] Aplicar lógica de exceção nos gráficos do Analytics (faturamento mensal, por produto, waterfall)
- [x] Aplicar lógica de exceção na tela de Receita Contábil (comparação)
- [x] Aplicar lógica de exceção na Ficha de Faturamento (filtro por competência - mantido filtro por compet original na listagem de registros individuais)
- [x] Atualizar navegação: substituir link Impostos por Configurações no sidebar admin

## Bug: Tela de clientes não retorna registros
- [x] Investigar e corrigir: tela de clientes vazia após mudanças de competência efetiva (whereClause sendo interpolado em sql.raw como [object Object])

## Drill-down Waterfall: rolagem e exportação
- [x] Adicionar barra de rolagem vertical no modal de drill-down do Waterfall (Churn, Novas Vendas, Retração, Expansão, MRR Inicial, MRR Final)
- [x] Adicionar botão de exportar para área de transferência (tab-separated, compatível Google Sheets) em todos os modais de drill-down

## Seletor de Mês e Reorganização Visual do Topo (Organizações + Clientes)
- [x] Backend: aceitar parâmetro de mês opcional na query de organizações (default: último mês)
- [x] Backend: aceitar parâmetro de mês opcional na query de clientes (default: último mês)
- [x] Frontend Organizações: seletor de competência para faturamento no grid
- [x] Frontend Clientes: seletor de competência para faturamento no grid
- [x] Frontend: reorganizar topo agrupando visualmente seletor de competência + líquido/bruto + total faturado (separado dos filtros de busca/inconsistência)
- [x] Aplicar mesma reorganização visual na tela de Clientes
- [x] Frontend Organizações: coluna opcional de receita contábil no grid (oculta por padrão, selecionável)
- [x] Frontend Clientes: coluna opcional de receita contábil no grid (oculta por padrão, selecionável)
- [x] Backend: retornar receita contábil por organização/cliente no mês selecionado

## Detecção de Duplicidades de Faturamento
- [x] Backend: identificar registros duplicados (mesma NF + mesmo val_liqd, competência vazia quando existe outro com competência preenchida)
- [x] Backend: excluir registros duplicados de todos os cálculos de faturamento (queries de soma/agrupamento)
- [x] Frontend: na tela de faturamento, exibir tag "Ignorado (duplicado)" nos registros ignorados
- [x] Backend: marcar registros duplicados na listagem da tela de faturamento para exibição da tag

## Filtro de Inconsistência: Divergência Faturamento x Receita Contábil
- [x] Backend Clientes: nova opção de inconsistência que filtra clientes com diferença entre faturamento e receita contábil no mês selecionado
- [x] Backend Organizações: nova opção de inconsistência que filtra organizações com diferença entre faturamento e receita contábil no mês selecionado
- [x] Frontend Clientes: adicionar opção no seletor de inconsistências
- [x] Frontend Organizações: adicionar opção no seletor de inconsistências

## Header de Colunas com Mês Selecionado
- [x] Frontend Clientes: exibir o mês selecionado no header da coluna Faturamento e Receita Contábil
- [x] Frontend Organizações: exibir o mês selecionado no header da coluna Faturamento e Receita Contábil

## Tenants de Teste/Homologação
- [x] Backend: criar tabela test_tenants para armazenar tenant_ids de teste/homologação
- [x] Backend: criar procedures CRUD para adicionar/remover tenants de teste
- [x] Backend: excluir tenants de teste da listagem de organizações
- [x] Frontend: criar aba "Teste/Homologação" em Configurações com formulário de adição e lista de tenants

## Registrar Faturamento a partir da Receita Contábil
- [x] Schema: adicionar coluna `contrato_pai` (boolean) na tabela planos
- [x] Backend: marcar como contrato_pai os planos com tipo_contrato "Lexos HUB Principal" ou "Lexos ERP"
- [x] Backend: criar procedure para registrar faturamento a partir da receita contábil (fonte "rec_contabil", calcula bruto via impostos, usa contrato pai ativo)
- [x] Frontend Receita Contábil: exibir tag "Sem acesso ao faturamento" nos clientes com essa inconsistência
- [x] Frontend Receita Contábil: botão "Registrar Faturamento" que chama a procedure

## Tag e Filtro de Origem Receita Contábil na Tela de Faturamento
- [x] Frontend Faturamento: exibir tag "Receita Contábil" nos registros com source = 'rec_contabil'
- [x] Frontend/Backend Faturamento: adicionar opção "Receita Contábil" no filtro de origem

## Importação de Produtos/Anúncios por Tenant
- [x] Schema: criar tabela tenant_usage_history para histórico mensal de produtos e anúncios por tenant
- [x] Backend: procedure de importação com lógica de histórico mensal (substitui no mesmo mês, mantém histórico de meses anteriores)
- [x] Backend: controle de atividade (não reimportar se última atividade < última importação e já importado antes)
- [x] Frontend: aba de importação dentro da tela de importações com paste de dados tabulados
- [x] Frontend: janela de help com a consulta SQL para copiar do Management Studio

## Dados de Usage e Inconsistência "Ativo sem Faturamento" em Organizações Hub
- [x] Backend: query para buscar dados mais recentes de tenant_usage_history (última atividade, anúncios, produtos) por tenant_id
- [x] Backend: query para buscar histórico mensal de anúncios/produtos por tenant_id
- [x] Backend: nova inconsistência "Ativo sem faturamento" (tenant com última atividade posterior ao início do último mês de faturamento disponível OU contrato ativo, mas sem faturamento nesse mês; excluir contratos novos do mesmo mês)
- [x] Frontend: exibir última atividade, anúncios e produtos na expansão da organização
- [x] Frontend: modal/dialog com histórico mensal ao clicar nos números de anúncios/produtos
- [x] Frontend: adicionar opção "Ativo sem faturamento" no filtro de inconsistências

## Aba HUB no Analytics + Melhorias Organizações
- [x] Backend: query de decil de produtos por faixa com contagem de clientes e percentual do total
- [x] Backend: query de decil de anúncios por faixa com contagem de clientes e percentual do total
- [x] Backend: filtro por período de contratação do contrato pai nas queries de decil
- [x] Frontend: criar aba "HUB" no Analytics com tabelas de decil e filtro de período
- [x] Frontend: exibir coluna "Contrato Pai" na tela de Tipo Contrato
- [x] Backend/Frontend: alterar inconsistência "Pedidos s/ cliente" para "Ativo sem cliente vinculado" (tenants com atividade recente mas sem cliente associado)
- [x] Frontend: adicionar coluna de última atividade no "Copiar tudo" de Organizações Hub

## Reestruturação Importação Pedidos e GMV (formato com Plataforma)
- [x] Schema: adicionar colunas plataforma, is_fulfillment, plataforma_label nas tabelas pedidos_hub e gmv_hub
- [x] Schema: alterar unique constraint para incluir plataforma+fulfillment
- [x] Backend: atualizar upsertPedidosHub para novo formato (TenantId, Ano, Mes, Plataforma, IsFulfillment, PlataformaLabel, Pedidos)
- [x] Backend: atualizar upsertGmvHub para novo formato (TenantId, Ano, Mes, Plataforma, IsFulfillment, PlataformaLabel, GMV)
- [x] Backend: manter retrocompatibilidade — getPedidosHubData e getGmvHubData devem agregar por tenant/mes/ano
- [x] Backend: manter retrocompatibilidade — getOrganizacoesHub e getOrganizacaoHubDetail devem continuar funcionando
- [x] Frontend: atualizar tela de importação de Pedidos para novo formato de colunas
- [x] Frontend: atualizar tela de importação de GMV para novo formato de colunas
- [x] Frontend: adicionar SQL help na importação de Pedidos
- [x] Frontend: adicionar SQL help na importação de GMV
- [x] Testes: garantir que testes existentes continuam passando

## Drill-down Pedidos por Plataforma (Organizações Hub)
- [x] Backend: endpoint para retornar pedidos por plataforma de um tenant em um mês específico
- [x] Frontend: modal drill-down ao clicar no número de pedidos na tabela expandida da organização

## Mapeamento de Colunas na Importação Pedidos/GMV
- [x] Frontend: adicionar etapa de mapeamento de colunas na importação de Pedidos Hub (preview + correção)
- [x] Frontend: adicionar etapa de mapeamento de colunas na importação de GMV Hub (preview + correção)

## Drill-down GMV por Canal
- [x] Backend: endpoint para retornar GMV por plataforma de um tenant em um mês específico
- [x] Frontend: modal drill-down ao clicar no valor de GMV na tabela expandida da organização

## Gráficos por Canal na Aba HUB (Analytics)
- [x] Backend: query GMV total por canal (agregado, sem separação fulfillment)
- [x] Backend: query GMV por canal ao longo do tempo (mensal, desde 2025)
- [x] Backend: query % de clientes ativos que vendem em cada canal
- [x] Frontend: gráfico pizza GMV por canal
- [x] Frontend: gráfico evolução GMV por canal ao longo do tempo
- [x] Frontend: gráfico % clientes ativos por canal (% + número)
- [x] Frontend: filtro para selecionar quais canais exibir nas visualizações

## Melhorias Gráficos por Canal (HUB Analytics)
- [x] Substituir gráfico pizza GMV por canal por visualização mais legível (barras horizontais ou tabela com barra)
- [x] Gráfico evolução GMV: tornar empilhado (stacked area) mostrando total por mês
- [x] Gráfico evolução GMV: MultiSelect para escolher quais canais visualizar
- [x] Tooltip do gráfico evolução: mostrar % de representatividade de cada canal além do valor

## Correções Gráficos HUB + Definição Cliente Ativo
- [x] Mover MultiSelect para junto do gráfico "Evolução do GMV por Canal (Empilhado)" e filtrar apenas ele
- [x] Tabela "GMV por Canal": considerar apenas o último mês disponível
- [x] Tabela "Clientes Ativos por Canal": usar definição padronizada de cliente ativo
- [x] Padronizar definição de cliente ativo em toda a aplicação
- [x] Atualizar skill com regras de cliente ativo (hoje e por mês)

## Gráfico Clientes Ativos Hub por Mês
- [x] Backend: query de clientes ativos Hub por mês (Jan/2026+), usando definição padronizada (pedidos no mês OU faturamento no mês/subsequentes OU contrato pai ativo no mês)
- [x] Frontend: gráfico de linha/barras na aba HUB do Analytics mostrando evolução de clientes ativos por mês

## Correção: Contar Organizações Hub (tenants) em vez de Clientes
- [x] Backend: corrigir getClientesAtivosHubPorMes para contar tenants diretamente (não via codigo_t)
- [x] Backend: corrigir getClientesAtivosByCanal para contar tenants em vez de clientes
- [x] Backend: verificar se Distribuição por Anúncios (decil) conta tenants ou clientes e corrigir se necessário (já contava tenants)
- [x] Frontend: renomear "Clientes Ativos Hub por Mês" → "Organizações Hub Ativas por Mês"
- [x] Frontend: renomear "Clientes Ativos por Canal" → "Organizações Ativas por Canal"

## Filtro de Ativos na Tela de Organizações Hub
- [x] Backend: adicionar campo calculado 'is_ativo' na query de getOrganizacoesHub (3 critérios: última atividade 30 dias, faturamento contrato pai última competência, contrato pai ativo)
- [x] Frontend: adicionar filtro "Ativos" / "Inativos" / "Todos" na tela de Organizações Hub (implementado client-side usando campos já disponíveis: ultima_atividade, fat_principal, tem_contrato_principal)

## Padronização contrato_pai = 1 e competência efetiva
- [x] Organizações Hub (filtro): trocar tipo_contrato LIKE '%Lexos RP%'... por p.contrato_pai = 1 nos campos tem_contrato_principal e fat_principal
- [x] Gráfico por Mês (critério 2): adicionar AND p.contrato_pai = 1 no JOIN de faturamento
- [x] Gráfico por Mês (critério 2): usar competência efetiva em vez de tf.compet direto
- [x] Tabela por Canal: usar competência efetiva em vez de MAX(tf.compet)

## Validação critério 2 - evitar contagem retroativa
- [x] Gráfico por Mês (critério 2): exigir que tenant já tenha faturamento em mês <= referência OU contrato pai (data_assinatura_item) anterior ao mês de referência
- [x] Tabela por Canal (critério 2): não necessário (já usa igualdade com última competência, não >=)
- [x] Filtro Organizações Hub (fat_principal): não necessário (já usa igualdade com última competência, não >=)

## Drill-down variação mensal no gráfico Organizações Hub Ativas
- [x] Backend: endpoint para listar tenants que entraram e saíram entre dois meses consecutivos (com nome da organização, tenant_id)
- [x] Frontend: ao clicar em um mês no gráfico, abrir modal mostrando lista de "Entraram" e "Saíram" com detalhes

## Página Admin - Status de Atualização de Dados
- [x] Backend: query para listar tenant_ids que existem em pedidos_hub/gmv_hub mas não têm organização cadastrada
- [x] Backend: endpoint tRPC para retornar contagem e lista detalhada dos tenants sem organização
- [x] Frontend: criar página StatusAtualizacao.tsx com lista de indicadores (cards clicáveis)
- [x] Frontend: drill-down ao clicar mostrando tabela com tenant_id e fontes onde aparece
- [x] Registrar rota /admin/status-atualizacao no App.tsx e adicionar link na sidebar

## Status Atualização - Datas de última importação
- [x] Backend: query para buscar MAX(created_at/imported_at/updated_at) de cada tabela de importação
- [x] Frontend: exibir seção com cards mostrando data da última importação de cada tipo de dado

## Status Atualização - Último mês disponível
- [x] Backend: adicionar último mês/ano disponível na query de ultimasImportacoes para tabelas que têm campo mês/ano (pedidos_hub, gmv_hub, receita_contabil, totvs_faturamento, tenant_usage_history)
- [x] Frontend: exibir "Último mês na base: Mai/2026" nos cards correspondentes

## Modal Variação Organizações Ativas - UX
- [x] Adicionar barra de rolagem (scroll) no modal de variação de organizações ativas
- [x] Ao clicar em uma organização na tabela, abrir nova guia com a organização expandida na tela de Organizações Hub

## Token inválido - auto-abrir dialog de configuração
- [x] Totvs.tsx: quando erro contém "token" ou "inválido" ou "401", abrir automaticamente o dialog de configuração da extensão
- [x] Contratos.tsx: mesma lógica aplicada

## Status Atualização - Novos cards de pendência
- [x] Backend: função getClientesHubSemOrganizacao() - clientes com produto Hub sem organização vinculada
- [x] Backend: função getProdutosNaoCadastradosLexosMkpt() - produtos Lexos/mkpt importados sem cadastro na tabela planos
- [x] Backend: contagem de clientesHubSemOrganizacao e produtosNaoCadastradosLexosMkpt em getStatusAtualizacaoCounts()
- [x] Backend: endpoints tRPC clientesHubSemOrganizacao e produtosNaoCadastradosLexosMkpt no sub-router statusAtualizacao
- [x] Frontend: card "Clientes Hub sem Organização" com modal detalhado (código T, nome, contrato/faturamento/receita)
- [x] Frontend: card "Produtos Não Cadastrados (Lexos/mkpt)" com modal detalhado (código produto, descrição, fontes)

## Fix: Scroll no modal de variação de organizações ativas
- [x] Corrigido: usar style inline (display:flex, flexDirection:column, maxHeight:85vh) em vez de classes Tailwind para sobrescrever o display:grid do DialogContent do shadcn
- [x] Aplicado mesmo padrão nos modais de drill-down do Waterfall e MRR Movements

## Importação de Clientes via Extensão Empodera
- [x] Backend: criar tabela clientes_jobs (job_id, status, total_clients, processed_clients, success_count, error_count, total_records, errors_json, started_at, completed_at, user_id)
- [x] Backend: endpoints REST /api/clientes-extension/create-job, /receive-results, /complete-job
- [x] Backend: endpoints tRPC clientesJobProgress, listClientesJobs, deleteClientesJob, stopClientesJob, getActiveClientesJob
- [x] Backend: upsertClientes reutilizado para gravar clientes vindos do Empodera
- [x] Extensão Chrome v5.7.0: suporte a BA360_START_CLIENTES com paginação automática da API do Empodera
- [x] Extensão Chrome: envio incremental por página via /api/clientes-extension/receive-results
- [x] Frontend: nova aba "Importação Clientes" na página de Contratos
- [x] Frontend: importação automática de todos os clientes (paginação completa)
- [x] Frontend: barra de progresso com ETA e contagem de processados/erros
- [x] Frontend: histórico de jobs de importação de clientes

## Fix: "Todos os clientes" na importação de contratos
- [x] Corrigido: query getAllClientCodes agora busca da tabela `clientes` (3281) em vez de `contratos` (1474 distintos)

## Importação de Categorias de Produtos por Organização
- [x] Backend: criar tabela categorias_organizacao (tenant_id, categoria_raiz, vendas, percentual_vendas, posicao)
- [x] Backend: função upsertCategoriasOrganizacao para importação em lote
- [x] Backend: endpoint tRPC para importar categorias (match de colunas + processamento em lote)
- [x] Backend: endpoint tRPC para buscar categorias top 3 por organização
- [x] Backend: endpoint tRPC para distribuição de categorias principais (Analytics Hub)
- [x] Frontend: nova aba "Importação Categorias" na tela de Contratos com match de colunas
- [x] Frontend: exibir categoria top 1 ao expandir organização na tela Organizações Hub
- [x] Frontend: ao clicar na categoria, mostrar top 3 com % de representatividade
- [x] Frontend: tabela de distribuição de categorias no Analytics Hub
- [x] Salvar consulta SQL como helper/referência

## Filtro por Categoria na Tela Organizações Hub
- [x] Adicionar filtro/select por categoria principal na tela de Organizações Hub

## Refatoração: Importação Unificada de Vendas Diárias
- [x] Criar tabela vendas_diarias (tenant_id, dia, categoria_raiz, plataforma, is_fulfillment, plataforma_label, itens, pedidos, unidades, gmv_total_rateado)
- [x] Criar endpoint de upload de arquivo CSV com processamento em lote (88k+ linhas)
- [x] Criar nova aba "Importação Vendas" com upload de arquivo, progresso e SQL helper
- [x] Refatorar queries de Analytics (GMV, pedidos, categorias) para usar vendas_diarias (fallback para tabelas antigas)
- [x] Refatorar queries de Organizações Hub (GMV, pedidos) para usar vendas_diarias (fallback)
- [x] Remover telas antigas de importação (GMV Hub, Pedidos Hub, Pedidos por Categoria) - removidos do sidebar e rotas (arquivos mantidos por segurança)
- [x] Importar 5 CSVs (jan-mai 2026): 421.808 registros importados com sucesso
- [x] Atualizar skill com informações sobre regras de agregação

## Migração Completa: gmv_hub/pedidos_hub → vendas_diarias
- [x] Migrar getOrganizacoesHub (último GMV, pedidos) para usar vendas_diarias
- [x] Migrar getOrganizacaoDetail (pedidos/GMV por mês expandido) para usar vendas_diarias
- [x] Migrar inconsistência "Pedidos sem receita contábil" para usar vendas_diarias
- [x] Migrar "Clientes ativos Hub por mês" para usar vendas_diarias
- [x] Migrar queries de canais (getGmvTotalByCanal, getGmvByCanalTimeline, getClientesAtivosByCanal) - já com fallback
- [x] Migrar getPedidosByPlataforma e getGmvByPlataforma para usar vendas_diarias
- [x] Migrar tenantsSemOrganizacao para usar vendas_diarias
- [x] Migrar getStatusAtualizacaoCounts para incluir vendas_diarias
- [x] Remover funções antigas de upsertGmvHub e upsertPedidosHub (manter tabelas por segurança)
- [x] Limpar registros das tabelas pedidos_hub e gmv_hub após migração completa

## Bug: Gráfico Organizações Hub Ativas por Mês parou de funcionar
- [x] Investigar e corrigir gráfico de Organizações Hub Ativas por Mês após migração para vendas_diarias (removido ph.tenant_id residual + adicionado SELECT COUNT(*) wrapper)

## Bug: Status Atualização - "Nenhuma importação encontrada"
- [x] Corrigido: tabela vendas_diarias não tem updated_at (só created_at), causava erro SQL na query getUltimasImportacoes

## Mover aba Importação Vendas para tela de Importação
- [x] Mover aba "Importação Vendas" da tela Contratos para a tela Admin > Importação (agora é a aba "Vendas Diárias" na tela de Importação)

## Feature: Link de convite na tela de Usuários
- [x] Adicionar botão "Copiar link de convite" na tela de Usuários para usuários pendentes

## Bug: Parser de GMV não lida com formato brasileiro (ponto como separador de milhar)
- [x] Corrigir parser de GMV e Unidades na importação de vendas diárias para lidar com formato brasileiro (5.091.990.000 = 5091.990000)
- [x] Deletar dados do tenant 14189 em maio/2026 (reimportar via tela de importação)

## Bug: Query de pedidos usava MAX ao invés de SUM (subestimava pedidos)
- [x] Corrigir todas as queries que usavam MAX(pedidos) GROUP BY dia/plataforma/fulfillment para usar SUM(pedidos) direto - cada linha em vendas_diarias tem pedidos distintos por categoria

## Feature: Auto-detecção de colunas na importação de vendas diárias (CSV sem header)
- [x] Detectar automaticamente se o CSV tem ou não header
- [x] Quando não tem header, validar formato dos campos (numérico, data, texto) e fazer match por posição/formato

## Feature: Gráfico GMV por Mês com Maturidade + YoY SSS
- [x] Query backend: GMV por mês agrupado por faixa de maturidade de contrato (<3m, 3-11m, 12+m)
- [x] Query backend: YoY Same Store Sales (crescimento % dos tenants que faturaram no mesmo mês do ano anterior)
- [x] Gráfico frontend: barras empilhadas (3 faixas) + linha YoY SSS no eixo secundário

## Bug: Filtro de categorias na tela Organizações Hub
- [x] Filtro de categoria só mostra "Sem categoria (1057)" - corrigido: query agora calcula categoria principal diretamente de vendas_diarias (ROW_NUMBER por GMV)
- [x] Exibir categoria principal da organização ao expandir a linha (adicionado campo no OrgDetail)

## Feature: Persistir estado de importação de Vendas Diárias ao navegar
- [x] Salvar progresso da importação no sessionStorage para que ao voltar à tela o usuário veja o status atual
- [x] Mostrar indicador visual de importação em andamento mesmo ao navegar para outra tela e voltar

## Feature: Importação de Vendas Diárias server-side (background)
- [x] Criar tabela import_jobs para rastrear progresso de importações
- [x] Criar endpoint de upload que inicia o job no servidor (importacao.vendasDiariasJob)
- [x] Implementar worker em memória que processa batches em background (importWorker.ts)
- [x] Criar endpoint de polling para consultar progresso do job (importJobs.status, importJobs.active)
- [x] Refatorar frontend para enviar dados ao servidor e fazer polling
- [x] Endpoint de cancelamento (importJobs.abort)
- [x] Auto-reattach ao job ativo ao navegar de volta para a tela

## Bug: Importação server-side falha com payload grande (176k linhas)
- [x] Erro "Unexpected token '<'" ao enviar 176k rows de uma vez (payload too large / timeout do proxy)
- [x] Implementar chunked upload: dividir dados em partes menores (10k linhas) e enviar sequencialmente ao servidor

## Bug: Importação vendas diárias ainda falha em produção (chunked upload não funciona)
- [x] Investigar: erro era que chunks de 10k linhas excediam limite do proxy/Cloud Run
- [x] Corrigir: reduzir chunk size para 2.000 linhas + feedback de progresso ("Enviando lote X/Y")

## Feature: CNPJ no card "Clientes sem organização" (tela Status)
- [x] Mostrar CNPJ do cliente na tabela do dialog (coluna com font-mono)
- [x] Botão para copiar CNPJ individual para área de transferência (icone ClipboardCopy)
- [x] Incluir CNPJ no export geral "Copiar para área de transferência"

## Feature: Card "Clientes ERP sem Organização" na tela Status
- [x] Criar query getClientesErpSemOrganizacao no db.ts (clientes com produto ERP sem org vinculada)
- [x] Adicionar contagem clientesErpSemOrganizacao no getStatusAtualizacaoCounts
- [x] Criar endpoint clientesErpSemOrganizacao no router statusAtualizacao
- [x] Criar card na seção Pendências de Dados (ícone Database, contagem, descrição)
- [x] Dialog com tabela (Código T, Nome, CNPJ com copiar, Contrato ERP, Faturamento ERP)
- [x] Botão "Copiar para área de transferência" no dialog

## Fix: Importação de organizações sem codigo_t deve atualizar tenant_id em todos os registros da org
- [x] Quando importação traz tenant_id sem codigo_t, atualizar tenant_id em TODOS os registros com o mesmo organizacao_id (não criar duplicata)

## Fix: Gráfico GMV por Mês (Maturidade) - usar primeira venda no Hub como data de início
- [x] Alterar query getGmvMensalSegmentado para usar MIN(dia) de vendas_diarias como primeiro_contrato
- [x] Remover dependência de data_assinatura_item dos contratos (dados inválidos com ano 1900)
- [x] Otimizar query com JOIN ao invés de subquery correlacionada (5s → 1.7s)

## Fix: Ignorar meses de implantação/teste na maturidade do tenant
- [x] Nos primeiros 3 meses, verificar se GMV do mês é muito menor que o mês seguinte (< 30%)
- [x] Se for mês de teste, ignorar e usar o próximo mês como "primeira venda real"
- [x] Evitar crescimento YoY absurdo causado por meses de implantação com pedidos de teste
- [x] 146 tenants (de 793) identificados com meses de teste

## Feature: Aba "GMV Organizações" em Analytics
- [x] Endpoint backend: GMV e pedidos por organização/mês (Jan/25 até mês atual)
- [x] Tabela interativa com organizações nas linhas e meses nas colunas
- [x] Mostrar setinha de crescimento MoM em cada célula
- [x] Mostrar crescimento YoY para clientes com 12+ meses de dados
- [x] Toggle entre visão GMV e visão Pedidos
- [x] Filtros multi-coluna: por nome, faixa de valor, crescimento MoM/YoY
- [x] Ordenação por qualquer coluna
- [x] Botão copiar dados para área de transferência (formato Google Sheets)

## Fix: Aba GMV Organizações - Correções
- [x] Fix valores incorretos (eShop deveria ter ~R$ 73M em Mai/26, não R$ 739.5k)
- [x] Remover coluna Total da tabela
- [x] Adicionar filtro por crescimento YoY (igual ao MoM)
- [x] Ordenação por coluna com opções: valor, crescimento MoM, crescimento YoY
- [x] Layout visual conforme referência: MoM em verde/vermelho abaixo do valor, YoY separado

## Endpoint API Sincronização Clientes Ativos
- [x] Criar endpoint REST /api/sync/clientes protegido por API Key
- [x] Retornar todos os dados dos clientes ativos (nome, último faturamento, status, tenantId, organizacaoId, etc)
- [x] Configurar secret SYNC_API_KEY
- [x] Documentar exemplo de uso (curl)

## Melhoria: Ordenação por MRR Exposto na Análise de Backlog
- [x] CANCELADO - pertence ao projeto ops.lexos.com.br (outro projeto)

## Feature: Contatos de Clientes
- [x] Tabela de contatos no banco (codigo_t, nome, email, telefone)
- [x] Procedures tRPC: CRUD de contatos + importação em lote
- [x] Aba de importação de contatos na tela de Importação (colagem de dados)
- [x] Link "Contatos" ao expandir organização na tela Organizações Hub
- [x] Modal mostrando contatos cadastrados da organização
- [x] Coluna de e-mails no "Copiar tudo" (separados por ;)
- [x] Endpoint sync retornando e-mails dos contatos

## Importação de Contatos e Unidades de Venda do Empodera
- [x] Tabela unidades_venda (code PK, name) no banco
- [x] Tabela contatos_internos (id PK, email, nome, telefone, tipo, cargo, unidade_venda_code FK) no banco
- [x] Tabela contatos_internos_clientes (id PK, contato_interno_id FK, codigo_t) no banco
- [x] Coluna unidade_venda_code na tabela organizacoes/clientes
- [x] Endpoints servidor: receive-contacts-job (para plugin enviar contatos + unidade de venda)
- [x] Lógica upsert: contatos INTERNO → contatos_internos; não-INTERNO → tabela contatos (upsert por email)
- [x] Plugin: novo job "Importação de Contatos" que busca customer individual + unified contacts
- [x] Plugin: extrair serviceUnit/saleUnit → enviar para servidor
- [x] Plugin: extrair executives/dsn/gsn/gesn → enviar como contatos internos
- [x] Plugin: extrair contatos unified com category != INTERNO → enviar para tabela contatos
- [x] UI: exibir unidade de venda na linha expandida do cliente
- [x] UI: exibir contatos internos (ESN/DSN/GSN) na linha expandida do cliente

## Bugs - Importação de Contatos
- [x] Fix: URL do endpoint unified usava literal "undefined" no path em vez do codT (corrigido para /contact/${codT}/unified)
- [x] Fix: Fallback para buscar customerId via /verify/{codT} quando _id não está na lista de clientes
- [x] Reempacotar extensão v3 com correções
- [x] Fix: Extração de saleUnit corrigida - endpoint retorna sales_unit_name (string) e não saleUnit (object)
- [x] Fix: Endpoint customer info usa /api/area/vtex/customers/{customerId} com MongoDB ID como primário
- [x] Fix: Hierarquia (esn_name, dsn_name, gsn_name, gesn_name) extraída como strings quando não são arrays
- [x] Fix: Campo code em unidades_venda ampliado de varchar(50) para varchar(200) para suportar nomes longos
- [x] Fix: Textos com unicode escapado (\u00e3o etc) corrigidos para caracteres reais no Contratos.tsx
- [x] Reempacotar extensão v5 com todas as correções
- [x] Botão de reimportação individual de contatos para um cliente específico (Organizações Hub)
- [x] Procedure byCodigosT para buscar contatos internos de todos os códigos T de uma organização
- [x] Extensão v6 com handler BA360_REIMPORT_SINGLE no background + app-bridge
- [x] Fix: receive-batch com try/catch individual por contato para evitar que um erro derrube o batch inteiro
- [x] Tela Unidades TOTVS: lista com nome da unidade, número de clientes e faturamento total do último mês
- [x] Tela Unidades TOTVS: filtro por email ou nome de contato da unidade
- [x] Tela Unidades TOTVS: expansão com número de clientes ativos ao longo do tempo
- [x] Tela Unidades TOTVS: expansão com contatos internos da unidade e número de clientes associados a cada contato
- [x] Organizações Hub: filtro por unidade de venda
- [x] Unidades TOTVS: cards menores (reduzir padding/espaçamento)
- [x] Unidades TOTVS: corrigir mês do faturamento (usar último mês real disponível, não março)
- [x] Unidades TOTVS: mostrar número de organizações além de clientes
- [x] Unidades TOTVS: expandir com organizações ativas por mês (não clientes)
- [x] Unidades TOTVS: clicar no número de orgs ativas em um mês mostra lista das organizações
- [x] Unidades TOTVS: contatos - mostrar só clientes/orgs com contrato ou faturamento ou GMV na Lexos
- [x] Unidades TOTVS: não mostrar contatos sem nenhuma organização ativa
- [x] Unidades TOTVS: mesma regra de orgs ativas para os números nos cards (clientes, orgs, faturamento)
- [x] Unidades TOTVS: mostrar telefone nos contatos
- [x] Unidades TOTVS: dialog de orgs ativas por mês - mostrar Faturamento, GMV e ESN para cada organização
- [x] Fix: paginação da lista de clientes no job de contatos (não dependia de totalEstimate, agora pagina até página vazia com maxPages=50)
- [x] Fix: Progresso da importação de contatos não atualiza (processed_clients/total_records ficam em 0) — extensão usa endpoint errado (clientes-extension em vez de contatos-extension) para create-job/complete-job e não envia jobId no receive-batch
- [x] Analytics aba HUB: novo gráfico "Organizações Ativas por Mês" (orgs vinculadas a clientes com receita contábil ou faturamento no período)
- [x] Analytics nova aba ERP: gráfico "ERPs Ativos por Mês" (clientes distintos com receita contábil ou faturamento no período, independente de organização)
- [x] Organizações Hub: incluir coluna Receita Contábil nos dados copiados quando "Exibir Receita Contábil" estiver marcada
- [x] Analytics: gráfico Orgs Ativas (aba HUB) deve considerar apenas clientes com produto "HUB" (via planos); gráfico ERPs Ativos (aba ERP) deve considerar apenas clientes com produto "ERP"
- [x] Analytics aba HUB: Orgs Ativas por Mês agora também considera GMV > 0 no mês como critério de org ativa
- [x] Fix: Gráfico Orgs Ativas usava tabela gmv_hub (vazia) para critério GMV; corrigido para usar vendas_diarias.gmv_total_rateado (mesma fonte da tela Org Hub)
- [x] Organizações Hub: coluna Plano deve exibir o plano mais recente de cada produto (ERP e HUB) concatenados com " + "
- [x] Analytics aba HUB: remover gráfico antigo "Organizações Hub Ativas por Mês" e mover o novo gráfico "Organizações Ativas por Mês (Receita/Faturamento/GMV)" para o topo da aba com funcionalidade de clique para ver variação
- [x] Analytics aba GMV Organizações: nova visão "GMV por Marketplace" com tabela pivotada (org por linha, marketplace por coluna)
- [x] GMV por Marketplace: toggle entre visão Histórico e Marketplace
- [x] GMV por Marketplace: seletor de mês (padrão: último disponível)
- [x] GMV por Marketplace: toggle entre GMV e Pedidos
- [x] GMV por Marketplace: ordenação por colunas
- [x] GMV por Marketplace: filtro por faixa de valor
- [x] GMV por Marketplace: filtro por nome da organização
- [x] GMV por Marketplace: botão copiar para área de transferência (formato planilha)
- [x] Analytics aba HUB: gráfico de Pedidos por Mês abaixo do gráfico de GMV, com indicadores MoM e YoY
- [x] Importação Organizações: novo layout com 5 colunas (OrganizacaoId, Organizacao, TenantAplicativoId, ClienteOrganizacao_CNPJ, ClienteERP_CNPJ)
- [x] Importação Organizações: buscar codigo_t por CNPJ na tabela de clientes (Empodera)
- [x] Importação Organizações: lógica de upsert (criar múltiplas linhas por org se múltiplos código T, atualizar se existia sem código T, criar novo se outro código T, ignorar se já existe igual)
- [x] Importação Organizações: helper SQL na tela com a consulta de referência
- [x] Criar novo role "viewer" no schema do banco (enum: admin, user, viewer)
- [x] Ocultar botões de exportação/cópia para perfil viewer em todas as telas
- [x] Ocultar página de Analytics para perfil viewer (remover do menu e bloquear rota)
- [x] Importação Faturamento: opção para desabilitar método de fallback (rodar mais rápido para muitos clientes)
- [x] Renomear aplicação exibida de "Base Ativa 360" para "ADM Lexos"
- [x] Investigar divergência entre a ficha de faturamento do cliente TDCLRT e os registros importados de julho
- [x] Corrigir a chave de deduplicação do faturamento para preservar linhas legítimas com campos atualmente ignorados
- [x] Validar reimportação idempotente: manter registros distintos e ignorar apenas reenvios realmente idênticos
- [x] Gerar relatório das 490 organizações HUB de julho/2026 com Códigos T relacionados separados por ponto e vírgula
- [x] Gerar relatório dos clientes ERP distintos com faturamento ou receita contábil em julho/2026, sem agrupamento por organização
- [x] Analytics HUB: adicionar checkbox "Considerar GMV" no gráfico de Organizações Ativas por Mês
- [x] Analytics HUB: desmarcado deve recalcular gráfico usando somente receita contábil e faturamento HUB
- [x] Gerar planilha Jan-Jul/2026 com atividade mensal de organizações HUB por faturamento ou receita contábil
- [x] Gerar aba Jan-Jul/2026 com atividade mensal de clientes ERP por faturamento ou receita contábil
- [x] Gerar aba Resumo Churn de fev-jul, tratando retorno em até 3 meses como isenção e períodos finais inconclusivos como observação
- [x] Auditar contratos de TDCLXQ e TDCLYP comparando Empodera, banco e Organização Hub
- [x] Verificar se importação atual exclui contratos cancelados e quais campos de cancelamento não são persistidos
- [x] Corrigir deduplicação de contratos para preservar registros distintos e manter reimportação idempotente
- [x] Exibir contratos ativos e cancelados na Organização Hub com status e data de cancelamento claros
- [x] Validar contratos, contagens e ausência de duplicidades nos casos TDCLXQ e TDCLYP
- [x] Importar e persistir data final do aviso prévio dos contratos cancelados
- [x] Organização Hub: ocultar contratos com status TROCADO e mostrar somente última versão de cada item
- [x] Organização Hub: exibir fim do aviso prévio ao lado da data de cancelamento
- [x] Faturamento: criar aba "Organizações HUB" com uma linha por organização e meses em colunas
- [x] Faturamento: criar aba "Clientes ERP" com uma linha por Código T e meses em colunas
- [x] Matrizes mensais: exibir somente valor de faturamento nas células; usar receita contábil apenas para identificar atividade
- [x] Matrizes mensais: classificar e sinalizar visualmente isenção, aviso prévio, churn e faturamento residual pós-churn
- [x] Regra churn: tolerar até 3 meses sem atividade, exceto quando contrato-pai cancelado e aviso prévio encerrado
- [x] Regra contratos: usar somente contratos-pai para determinar atividade/churn quando faturamento estiver ausente
- [x] Faturamento residual: sinalizar receita/faturamento após churn, mantendo entidade classificada como churn
- [x] Matrizes mensais: busca por organização, cliente ou Código T
- [x] Matrizes mensais: linha final com valor faturado total e quantidade de entidades ativas por mês
- [x] Fix: link "Baixar extensão (.zip)" na tela Contratos não inicia download da extensão v5.9.0
- [x] Validar endpoint, arquivo ZIP, cabeçalhos HTTP e download no domínio adm.lexos.com.br
- [x] Auditar TDCL1M/TDCL37: contrato-pai cancelado sem data de cancelamento e fim do aviso prévio
- [x] Corrigir importação para capturar datas de cancelamento/aviso disponíveis no Empodera nesses contratos
- [x] Matriz mensal: evitar "Em observação" quando contrato-pai está cancelado e término pode ser determinado com segurança
- [x] Validar exibição das datas e classificação mensal da organização BOLD PACK
- [x] Fix definitivo: endpoint deve entregar ZIP diretamente com Content-Disposition, sem redirect para storage
- [x] Validar download completo da extensão v5.9.0 no Chrome após remover redirect
- [x] Fix extensão v5.9.0: ZIP não contém content.js referenciado no manifest.json
- [x] Validar automaticamente que todos scripts do manifest existem, têm sintaxe válida e estão no ZIP
- [x] Reempacotar, reenviar e atualizar endpoint para extensão instalável no Chrome
- [x] Investigar job interrompido de contratos com 3.520 selecionados, 2.722 processados e erro TFEHY8
- [x] Identificar lista de Códigos T processados, pendentes e com erro na importação interrompida
- [x] Entregar lista pendente pronta para colar e retomar importação sem repetir clientes desnecessariamente
- [x] Auditar TFELXW: aplicação usa primeira assinatura 30/11/2023 em vez da assinatura dos itens 24/06/2026
- [x] Corrigir extensão/importação para priorizar Data de Assinatura do Item do Empodera
- [x] Identificar contratos existentes afetados e corrigir dados sem criar duplicatas
- [x] Validar TFELXW após reimportação e confirmar quatro itens com assinatura 24/06/2026
- [x] Contratos: importar início/fim da bonificação e data de vencimento do item no faturamento
- [x] Matrizes HUB/ERP: classificar mês sem faturamento dentro da bonificação como isenção programada, não observação/churn
- [x] Matrizes HUB/ERP: exibir estilo/legenda específica para bonificação contratual
- [x] Validar TFELXW: bonificação 02/06/2026–02/09/2026 e vencimento 14/10/2026
- [x] Incidente v5.9.2: importação de contratos retorna erro ou zero registros para todos os clientes
- [x] Comparar extração v5.9.2 com versão anterior e remover regressão no filtro/mapeamento
- [x] Publicar extensão emergencial corrigida e validar importação real de contratos
- [x] Auditar TFEQR9: cancelamento programado, aviso até 12/2026 e bonificação parcial dos contratos-pai
- [x] Matrizes HUB/ERP: distinguir cancelamento programado de cancelamento concluído
- [x] Matrizes HUB/ERP: sinalizar todos os meses do aviso prévio programado
- [x] Matrizes HUB/ERP: indicar bonificação parcial quando apenas parte dos contratos-pai está bonificada
- [x] Tooltip mensal: explicar faturamento, bonificação, cancelamento programado e aviso prévio aplicáveis
- [x] Matrizes HUB/ERP: substituir traço por "Ainda não contratado" nos meses anteriores à assinatura do contrato-pai
- [x] Matrizes HUB/ERP: mostrar "Contratado sem faturamento" quando contrato-pai já vigora, mas não há faturamento nem receita
- [x] Validar distinção em clientes com aviso iniciado antes de 2026 e clientes recém-contratados
- [x] Matrizes HUB/ERP: identificar na célula do mês mais recente quando a cobrança começará em mês futuro, distinguindo bonificação de contratação recente
- [x] Tooltip de cobrança futura: informar o primeiro mês de cobrança e o valor total mensal previsto dos contratos da organização ou cliente ERP
- [x] Transferir o Código T TFEFLM de CVL MODA FITNESS - TOTVS para CVL - SOULTEX TECIDOS LTDA sem duplicidade
- [x] Transferir os Códigos T TB4084 e TFDR29 de BIOPAPER COMERCIO DE DESCARTAVEIS para SIMM SUPRIMENTOS sem duplicidade
- [x] Extensão: corrigir falha de reinjeção quando o ID persistido da aba do Empodera não existe mais (`No tab with id`)
- [x] Extensão: localizar automaticamente uma aba aberta válida do Empodera e atualizar o ID persistido antes de reinjetar scripts
- [x] Extensão: validar pacote completo, importação de contratos e endpoint de download após a correção
- [x] Matrizes HUB/ERP: disponibilizar barra de rolagem horizontal visível para acessar todos os meses, inclusive julho
- [x] Matrizes HUB/ERP: manter o cabeçalho mensal fixo durante a rolagem vertical da tabela
- [x] Matrizes HUB/ERP: substituir o rótulo "Contratado sem faturamento" por "Faturamento não iniciado"
- [x] Matrizes HUB/ERP: não marcar bonificação em meses que possuem faturamento
- [x] Matrizes HUB/ERP: destacar e identificar o primeiro mês com faturamento de cada organização ou cliente ERP
- [x] Matrizes HUB/ERP: adicionar filtro de situação com cobrança residual, aviso prévio vigente no último mês exibido e clientes ativos incluindo aviso prévio
- [x] Matrizes HUB/ERP: adicionar filtro "Cancelados em" por mês de cancelamento
- [x] Matrizes HUB/ERP: adicionar filtro "Contratados em" por mês de assinatura do contrato-pai
- [x] Matrizes HUB/ERP: adicionar filtro "Início Faturamento em" por primeiro mês faturado
- [x] Matrizes HUB/ERP: fazer "Cancelados em" filtrar somente churn efetivo, excluindo aviso prévio
- [x] Matrizes HUB/ERP: adicionar filtro "Solicitação Cancelamento em" pela data do pedido/programação de cancelamento
- [x] Matrizes HUB/ERP: corrigir "Contratados em" para excluir organizações que já faturavam antes da data contratual informada
- [x] Matrizes HUB/ERP: excluir faturamento residual do cálculo e da marcação de início do faturamento
- [x] Matrizes HUB/ERP: classificar como churn o último mês do aviso prévio quando já não houver faturamento nem receita
- [x] Matrizes HUB/ERP: considerar início da bonificação anterior à assinatura ao filtrar o mês de contratação
- [x] Organização HUB: corrigir exibição contraditória de status CANCELADO junto com badge "CANCELAMENTO CANCELADO"
- [x] Organização HUB: esclarecer visualmente quando uma solicitação de cancelamento foi desfeita
- [x] Analytics: corrigir Decomposição MRR para preservar isenção/bonificação, excluir residual pós-churn e incluir bonificação inicial
- [x] Analytics HUB: corrigir Organizações Ativas por Mês com as mesmas regras contratuais das matrizes
- [x] Analytics ERP: corrigir ERPs Ativos por Mês com as mesmas regras contratuais das matrizes
- [x] Analytics: adicionar regressões para bonificação inicial, isenção temporária, aviso prévio e faturamento residual
- [x] Analytics: auditar e corrigir eventual inflação dos totais de janeiro em Organizações HUB Ativas e ERPs Ativos
- [x] Contratos: tratar cancelamento de contrato-pai seguido por novo contrato-pai no mês seguinte como troca de plano, sem churn
- [x] Organização HUB: ocultar contratos-pai cancelados que foram substituídos com continuidade por novo contrato-pai
- [x] Analytics e matrizes: impedir que troca contínua de plano apareça como cancelamento, churn ou nova venda
- [x] Matrizes HUB/ERP: adicionar filtro mensal “Ativo em”
- [x] Matriz HUB: fazer “Ativo em” retornar exatamente as organizações contabilizadas no gráfico Organizações Ativas por Mês, incluindo GMV quando aplicável
- [x] Matriz ERP: fazer “Ativo em” retornar exatamente os clientes contabilizados no gráfico ERPs Ativos por Mês
- [x] Adicionar testes de paridade entre as contagens do filtro “Ativo em” e os gráficos Analytics
- [x] Matrizes HUB/ERP: remover GMV da população do filtro “Ativo em” e eliminar indicação “Ativo via GMV”
- [x] Analytics HUB: deixar “Considerar GMV” desmarcado por padrão
- [x] Validar paridade entre filtro “Ativo em” HUB e gráfico HUB com GMV desmarcado
- [x] Organizações: adicionar parâmetro Canal com opções Inbound e AR no cadastro e edição
- [x] Organizações: classificar base existente usando “- TOTVS” no nome como AR e contatos internos Breno Henrique Pinheiro ou Maria Cecilia Parente Carvalho Medeiros Silva como Inbound
- [x] Organizações: auditar conflitos entre evidências de nome e contato interno antes de concluir classificação
- [x] Analytics HUB: criar gráfico mensal de MRR com seletor Canal AR, Inbound ou ambos
- [x] Analytics ERP: criar gráfico mensal de MRR considerando canal Inbound
- [x] Analytics HUB/ERP: criar gráfico mensal de churn com valor e percentual
- [x] Analytics MRR/churn: preservar MRR em isenção, bonificação e cobrança futura e excluir faturamento residual pós-churn
- [x] Analytics MRR: priorizar faturamento do mês, usar último faturamento anterior em isenção intermediária e recorrer ao contrato somente sem base faturada
- [x] Adicionar testes para classificação de canal, MRR contratual, churn em valor/percentual e filtro HUB por canal
- [x] Criar nova tela MRR com abas HUB e ERP e matriz mensal por organização/cliente
- [x] Matriz MRR: exibir valor mensal de MRR com faturamento prioritário, histórico anterior em isenção e fallback contratual
- [x] Matriz MRR: sinalizar isenção, bonificação, aviso prévio, reativação, NMRR, churn e residual sem exibir valor residual
- [x] Matriz MRR: sinalizar toda célula com MRR positivo e sem faturamento no mês
- [x] Matriz MRR: adicionar filtro mensal “Ativo em”
- [x] Matriz MRR: adicionar filtro mensal “NMRR em”
- [x] Matriz MRR: adicionar filtro mensal “Churn em”
- [x] Matriz MRR: adicionar filtro mensal “MRR sem faturamento em”
- [x] Matriz MRR: adicionar busca por organização, cliente e Código T
- [x] Adicionar rota e navegação da tela MRR respeitando perfis de acesso
- [x] Adicionar testes de cálculo, estados, filtros e endpoint da matriz MRR
- [x] Investigar e corrigir divergência de quantidade entre a tabela MRR HUB e o gráfico Organizações Ativas por Mês
- [x] Organizações HUB: auditar filtro atual “Ativos” e adicionar opção “Em uso do HUB” baseada em GMV, faturamento, receita, contrato vigente ou última atividade
- [x] Criar nova tela Relatórios com primeiro relatório “Clientes cancelados”
- [x] Relatório cancelados: listar churns HUB/ERP desde fevereiro de 2026 usando mesma classificação das matrizes de Faturamento
- [x] Relatório cancelados: mostrar organização, segmento, Códigos T, data, valor de churn e período de aviso prévio cumprido
- [x] Relatório cancelados: associar contatos dos clientes com nome, telefone e e-mail quando disponíveis
- [x] Relatório cancelados: adicionar filtros por mês, organização, nome e Código T
- [x] Relatório cancelados: totalizar valor de churn das linhas exibidas
- [x] Relatório cancelados: adicionar cópia TSV para Google Sheets respeitando perfil sem exportação
- [x] Adicionar rota, navegação e testes do relatório de clientes cancelados
- [x] Analytics HUB: criar gráfico mensal de linhas de churn por plano usando mesma classificação da matriz Organizações HUB
- [x] Analytics HUB: permitir alternar entre churn de receita (R$ e %) e logo churn (quantidade e %)
- [x] Analytics HUB: permitir ocultar e reexibir planos individualmente no gráfico de churn
- [x] Churn por plano: calcular percentual de receita sobre faturamento da base HUB de cada plano
- [x] Churn por plano: calcular logo churn sobre quantidade de organizações HUB da base de cada plano
- [x] Analytics Faturamento: adicionar percentual de churn de faturamento à tabela Distribuição de Organizações HUB por Faixa de GMV
- [x] Adicionar testes de atribuição de plano, denominadores e paridade com churn da matriz HUB
- [x] Analytics HUB: fazer seleção AR/Inbound do MRR também filtrar churn mensal por plano
- [x] Analytics HUB: melhorar UX para apresentar AR/Inbound como controle compartilhado dos gráficos relacionados
- [x] Analytics HUB: criar gráfico de churn médio acumulado por plano com período selecionável
- [x] Churn acumulado: abrir de janeiro ao último mês disponível e mostrar médias mensais de receita (%) e logo churn (%)
- [x] Churn acumulado: respeitar seleção compartilhada AR/Inbound
- [x] Auditar por que o churn de faturamento por faixa de GMV aparece somente em duas faixas e totaliza 0,92% em jul/2026
- [x] Garantir paridade entre churn HUB total e soma das faixas de GMV, incluindo organizações sem faixa atribuída
- [x] Corrigir denominador, competência ou atribuição de faixa caso a auditoria confirme inconsistência
- [x] Adicionar testes de cobertura e paridade do churn de faturamento por faixa de GMV
- [x] Auditar e explicar diferença entre churn bruto de R$ 26.947 e churn líquido de R$ 24.697 em jul/2026
- [x] Distribuição por faixa de GMV: indicar e alinhar claramente seleção bruto/líquido com o gráfico Churn HUB
- [x] Distribuição por faixa de GMV: adicionar seleção de mês inicial e final, com último mês como padrão
- [x] Distribuição por faixa de GMV: calcular médias mensais de organizações, GMV, faturamento, %GMV, %faturamento e %churn no período
- [x] Adicionar testes de conversão bruto/líquido, competências e médias multi-mês por faixa de GMV
- [x] Distribuição por faixa de GMV: substituir médias mensais por valores totais somados no período
- [x] Distribuição por faixa de GMV: calcular %GMV, %faturamento e %churn sobre os totais acumulados do período
- [x] Distribuição por faixa de GMV: adicionar filtro multi-plano usando a mesma atribuição mensal do churn por plano
- [x] Distribuição por faixa de GMV: adicionar filtro de canal Todos, Inbound e TOTVS (AR), combinável com período, plano e ERP
- [x] Atualizar rótulos, explicações e testes para a visualização acumulada e filtrada por plano
- [x] Distribuição por faixa de GMV: substituir médias mensais por valores totais somados no período
- [x] Distribuição por faixa de GMV: calcular %GMV, %faturamento e %churn sobre os totais acumulados do período
- [x] Atualizar rótulos, explicações e testes para a visualização acumulada
- [x] Distribuição por faixa de GMV: substituir organizações-mês por organizações únicas em cada faixa no período filtrado
- [x] Distribuição por faixa de GMV: deduplicar organizações entre faixas na linha Total
- [x] Atualizar rótulos, explicações e testes para contagem única por faixa e total geral
- [x] Gerar Excel com todos os contatos externos das organizações listadas em TenantscomMelisemautenticação.xlsx
- [x] Relacionar tenant, organização e clientes vinculados sem usar contatos internos
- [x] Validar tenants sem organização, organizações sem contato e duplicidades de contatos
- [x] Verificar quais tenants de TenantscomMelisemautenticação.xlsx estão em churn, cancelados, em aviso prévio ou ativos
- [x] Validar mês e valor de churn dos casos encontrados pelas regras consolidadas das matrizes HUB/ERP
- [x] Auditar churns da faixa “Sem GMV / abaixo de 1K” por idade contratual e histórico mensal de pedidos
- [x] Criar faixa “Em projeto” antes de “Sem GMV / abaixo de 1K” usando contrato-pai HUB e pedidos
- [x] Evitar classificar como implantação clientes pequenos com volume baixo estável por mais de um mês
- [x] Explicar critérios de “Em projeto” na tabela e adicionar testes de regressão
- [x] Investigar lotes 12–15 da importação de receita contábil que retornaram HTML em vez de JSON
- [x] Identificar exatamente quais linhas não foram processadas e garantir retomada idempotente
- [x] Melhorar resiliência e mensagem de erro para timeout, proxy ou resposta não JSON durante importação em lotes
- [x] Adicionar testes de regressão para falha parcial e retomada da receita contábil
