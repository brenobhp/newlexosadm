# ADM Lexos — requisitos de manutenção

## Regras preservadas

Aplicação existente React/tRPC/MySQL, identidade ADM Lexos e dados preservados. `todo.md` registra requisitos e entregas anteriores. Esta manutenção não altera faturamento, MRR/churn, competências já liberadas, extensão TOTVS 5.9.14, job `job_1796238896529_m76323oe` ou suas falhas. Não usar login pessoal nem criar bypass de autenticação.

Pacotes são vinculados à Organização ID lógica, compartilhada entre seus Códigos T. `orders` representa Coleta e `full_orders` Full. Ausência é diferente de zero. A última revisão append-only é o pacote atual; não inferir vigência retroativa. Administração dos pacotes é restrita a `admin` e `contract_admin`. Viewer não pode copiar/exportar nem acessar Analytics. Credenciais de integração não recebem acesso às novas rotas.

## Relatórios e navegação

Criar submenus em Relatórios: Clientes cancelados (relatório existente preservado) e Pedidos excedentes. A URL antiga `/relatorios` continua funcionando. Cada relatório tem rota própria e navegação interna acessível, inclusive com sidebar recolhida/mobile.

## Pedidos excedentes

Uma linha por organização lógica. Exibir organização, nomes dos clientes associados, Códigos T, plano HUB, pacote Coleta, pacote Full, pedidos consumidos de cada tipo, início e fim do ciclo, excedentes de cada tipo, preço unitário Coleta, preço unitário Full cadastrado e valor total apurado dos excedentes. Não emitir cobrança nem alterar dados de faturamento.

Usar pedidos diários em `vendas_diarias`, sem transformar totais mensais em consumo diário estimado. Deduplicar tenants e vínculos de Códigos T. Não multiplicar consumo quando tenant está vinculado a várias organizações; sinalizar ambiguidade para revisão, sem escolha arbitrária. Excluir tenants de teste conforme aplicação. Respeitar liberação mensal no servidor e informar períodos sem base suficiente, sem transformar ausência de dados em zero confirmado.

Fonte existente conta pedidos distintos dentro de cada categoria, mas não armazena PedidoId. Somar categorias reproduz a aplicação e pode repetir pedidos multicategoria; não há deduplicação exata possível nessa base agregada. Mostrar aviso visível para conferência antes de faturar, sem corrigir por MAX ou alterar importações existentes. Tenant sem fatos no ciclo permanece com consumo não confirmado; fato observado com zero é diferente de ausência.

Ciclo configurável por organização, editável no detalhe expandido de Organizações HUB por admin/Administrador de Contratos. Padrão Inbound: dia 21 a dia 20. Padrão AR/TOTVS: dia 1 ao último dia do mês (31 limitado ao último dia real). Configuração explícita prevalece sobre padrão por canal. A organização lógica tem uma configuração, mesmo com múltiplos Códigos T.

Regras aprovadas pelo usuário em 17/12/2026: a aba identifica o mês de encerramento (novembro = 21/10–20/11 Inbound e 01/11–30/11 AR). No pacote compartilhado, abater Coleta primeiro; somente o saldo da franquia cobre Full. Exemplo: franquia 1.000, consumo 800 Coleta + 400 Full resulta em 0 excedente Coleta e 200 Full.

Sem pacote Full, usar uma única franquia Coleta para o consumo total Coleta + Full, sem duplicar franquia. Com os dois pacotes, apurar separadamente. Full-only continua representável e Coleta sem pacote deve ficar pendente, não assumir franquia zero.

Preços vêm dos contratos de pedidos existentes, sem soma indevida de tarifas de múltiplos Códigos T. Sem preço Full cadastrado, usar tarifa Coleta no cálculo e manter coluna Full vazia, explicitando fallback. Não converter preço ausente em zero; zero cadastrado é válido. Preços/vínculos conflitantes não podem gerar cobrança arbitrária.

Linha laranja quando faltam pacote ou preço necessário para apuração. Filtro para linhas com pendências e filtro independente somente organizações com excedentes. Filtros de busca textual por organização/cliente/Código T e por plano. Meses selecionáveis em abas com rolagem, último mês disponível e liberado selecionado por padrão. Filtros atualizam contagem e totais.

Rodapé: totais consumidos Coleta/Full, consumidos total, excedentes Coleta/Full, excedentes total e valor apurado. Valores pendentes não devem aparecer como total definitivo. Header e rodapé fixos, rolagem horizontal e vertical. Copiar/exportar só se implementado e somente perfis autorizados; nenhum requisito de exportação foi acrescentado nesta entrega.

## Verificação

Testes persistentes de ciclos/virada de ano/fevereiro, null versus zero, pools, fallback de tarifa, arredondamento monetário, deduplicação, filtros/totais, autorização e liberação. Testar SQL e migração em ambiente isolado. Nenhuma importação, cobrança ou DML de teste em produção. `server/routers.test.ts` legado excluído por conter DML real. TypeScript, build e diff aprovados antes do checkpoint.
