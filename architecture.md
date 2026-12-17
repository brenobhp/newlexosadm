# ADM Lexos — arquitetura

## Aplicação existente

React 19, Wouter, Tailwind 4 e componentes shadcn no cliente. Express/tRPC 11 no servidor. Drizzle/MySQL/TiDB para dados persistentes. Vite em desenvolvimento (`pnpm dev`, porta 3000), build Vite + esbuild, produção em `dist/index.js`. Desenvolvimento gerenciado via Webdev `web`. Não reinicializar projeto nem trocar framework/dependências/Dockerfile.

Sessão e perfis existentes preservados. APIs de integração externas possuem allowlist independente. Banco gerenciado é compartilhado com produção: somente leituras reais; testes de escrita/DDL em ambiente isolado antes de aplicar migração aditiva autorizada.

## Organização do relatório de excedentes

Domínio puro compartilhado para datas, cálculo, filtros e totais. Repositório/serviço específico de leitura por organização, consumo diário e contratos; router tRPC dedicado com validação de entrada e autorização. Configuração de ciclo vinculada à organização lógica, em tabela separada para não replicar configurações nos vínculos por Código T. Novos componentes independentes na página Relatórios e no detalhe expandido de Organizações HUB.

Reusar pacotes append-only atuais e classificação de canal existentes; não modificar seus serviços/transações. Valores unitários dos contratos precisam ser selecionados sem somar tarifas e com conflitos sinalizados. Pedidos diários agregados uma vez por tenant/dia/tipo. Ambiguidade tenant→organização é pendência, não duplicação de pedidos.

## Estilo preservado

Dashboard operacional existente: fundo claro, cards com bordas discretas, tipografia e cores atuais, tabelas densas e números tabulares. Relatórios ganham submenus e links por rota, sem redesign geral. Laranja identifica pendências; rótulos e tooltips explicam pacote compartilhado, fallback Full→Coleta e totais incompletos. Foco de teclado, labels e estados de carregamento/erro/vazio explícitos. Sem imagens decorativas em relatório interno.

## Limites

Não tocar extensão TOTVS 5.9.14, runner/parser/importação de faturamento, regras financeiras existentes, MRR/churn, liberação de meses, job ativo ou relações organização/cliente. Relatório somente apura: não lança cobrança. Manter null distinto de zero e nunca apresentar falta de dados como cobrança definitiva.
