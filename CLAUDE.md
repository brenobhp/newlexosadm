# ADM Lexos

Aplicação interna da Lexos (originalmente "Base Ativa 360") que consolida clientes, contratos, faturamento, MRR, GMV e pedidos do Lexos Hub. Foi criada no Manus e migrada para infraestrutura própria em dezembro de 2026. Tem dados reais de clientes e financeiros: trate o banco como produção.

Fale com o usuário em português do Brasil. Não use travessão em textos.

## Onde roda

| Item | Valor |
|---|---|
| Aplicação | Google Cloud Run, serviço `adm-lexos`, região `southamerica-east1`, projeto `adm-lexos` |
| URL | https://adm-lexos-997527893229.southamerica-east1.run.app |
| Banco | TiDB Cloud Starter (compatível com MySQL), banco `admlexos`, região AWS São Paulo |
| Segredos | Secret Manager: `adm-lexos-database-url`, `adm-lexos-jwt-secret`, `adm-lexos-google-secret`, `adm-lexos-sync-key` |
| Login | Google (OpenID Connect), cliente OAuth "ADM Lexos Web" |
| Versão antiga | `adm.lexos.com.br` ainda aponta para o Manus e recebe dados que este ambiente não tem |

O banco deste ambiente é uma foto de 18/12/2026 às 12:42 (BRT). Detalhes da migração em `docs/DEPLOY.md`.

## Stack e comandos

Express 4 + tRPC 11 + React 19 + Vite 7 + Tailwind 4, Drizzle ORM sobre `mysql2`, Node 22, pnpm 10.4.1.

```bash
corepack enable && corepack prepare pnpm@10.4.1 --activate
pnpm install --frozen-lockfile
pnpm dev                 # desenvolvimento (precisa de .env, veja .env.example)
pnpm check               # TypeScript
pnpm build               # frontend em dist/public e servidor em dist/index.js
pnpm exec vitest run --exclude server/routers.test.ts   # testes
```

Antes de concluir qualquer mudança: `pnpm check`, `pnpm build` e os testes acima.

## Mapa do código

- `server/_core/`: infraestrutura (servidor Express em `index.ts`, login em `oauth.ts`, sessão em `sdk.ts`, variáveis em `env.ts`, tRPC em `trpc.ts`).
- `server/routers.ts` e `server/*Router.ts`: procedures tRPC. `server/db.ts`: quase todas as consultas, a maioria em SQL direto com `db.execute(sql...)`.
- `server/*.ts` com par `*.test.ts`: regras de negócio (MRR, faturamento, pacotes de pedidos, relatório de excedentes, churn).
- `shared/`: regras e tipos usados pelo servidor e pelo cliente.
- `client/src/pages/`: telas. `client/src/pages/admin/Importacao.tsx`: importações e os "SQL Helper" que o usuário roda no SQL Server do Lexos Hub.
- `drizzle/schema.ts` e `drizzle/*.sql`: schema e migrações. Algumas tabelas, como `vendas_diarias`, não estão no `schema.ts` e só são acessadas por SQL direto.
- `storage-objects/`: arquivos que ficavam no storage do Manus (ZIP da extensão Chrome e logo), servidos em `/manus-storage/*`.
- `docs/DEPLOY.md`: o que mudou na saída do Manus e pendências da migração. `todo.md`, `requirements.md` e `architecture.md`: histórico de decisões da época do Manus.

## Regras que não podem ser quebradas

**Banco de dados**

- Nunca rode `pnpm db:push` contra o banco de produção. O banco foi restaurado de um dump e seu histórico de migrações só tem o registro inicial, então o comando tentaria reaplicar tudo.
- Mudança de schema: escreva o SQL, mostre ao usuário e só aplique com a confirmação dele. Prefira mudanças aditivas (tabela ou coluna nova).
- `server/routers.test.ts` grava no banco. Nunca rode com `DATABASE_URL` de produção.
- Não rode scripts soltos da raiz (`fix-*.mjs`, `check-*.mjs`, `query-*.mjs`) sem ler o que fazem: são utilitários antigos e alguns alteram dados.

**Segredos**

- Nenhum valor de senha, chave ou connection string em código, commit, log ou conversa. Só nomes de variáveis.
- O arquivo `.project-config.json` foi removido do histórico porque continha credenciais. Não recrie.

**Login e permissões**

- Só entra quem já está cadastrado em Administração > Usuários, com e-mail verificado pelo Google. Não crie usuários automaticamente nem promova perfis no login.
- Perfis: `admin`, `contract_admin`, `user`, `viewer`. `viewer` é somente leitura e sem exportação.

**Cloud Run**

- Mantenha no máximo 1 instância: a importação de Vendas Diárias guarda os blocos em memória e continua processando depois de responder.
- O disco do container é temporário e `storagePut` está desativado. Recurso novo que precise gravar arquivos deve usar um bucket.

**Extensão Chrome e integrações**

- O ZIP da extensão (v5.9.14) e o protocolo que ela usa com o servidor não devem ser alterados sem pedido explícito. A extensão publicada fala com `adm.lexos.com.br`.
- Os arquivos `llm.ts`, `imageGeneration.ts`, `voiceTranscription.ts`, `map.ts`, `notification.ts`, `heartbeat.ts` e `dataApi.ts` em `server/_core/` ainda apontam para APIs do Manus e nenhuma tela os usa. Se precisar de algum, troque por um provedor próprio.

## Testes

- Resultado esperado hoje: 1108 passam, 8 falham, 1 ignorado. As 8 falhas são conhecidas: 4 em `syncApi.test.ts` (exigem servidor rodando e `SYNC_API_KEY`), 3 em `empoderaExtensionAuth.test.ts` e 1 em `orderConsumptionSettings.test.ts` (valores de credencial removidos na exportação do Manus). Qualquer outra falha é regressão.
- Vários testes leem o código-fonte como texto (por exemplo, telas `.tsx` e os SQL Helpers). Mudar um texto ou uma consulta pode exigir atualizar o teste correspondente.

## Cuidados com os dados de pedidos

- `vendas_diarias` tem uma linha por tenant, dia, categoria raiz, plataforma e modalidade (Coleta ou Full). Todas as telas somam `pedidos` entre as categorias.
- Até 18/12/2026 o arquivo era gerado contando pedidos distintos por categoria, então um pedido com itens de duas categorias entrava duas vezes e os totais ficavam inflados. O SQL Helper atual conta cada pedido uma única vez, na categoria do item de maior valor. Meses importados antes dessa data continuam inflados até serem reimportados.
- O importador assume escala fixa nas colunas decimais do arquivo: 3 casas em Unidades e 6 em GMV. Não mude os tipos dessas colunas na consulta.
- Categoria principal e distribuição por categoria usam GMV, não pedidos.
- O relatório de Pedidos excedentes (`server/excessOrdersReport.ts`, `shared/excessOrders.ts`) segue regras aprovadas pelo usuário: ciclo identificado pelo mês de encerramento (Inbound de 21 a 20, TOTVS de 1 ao último dia), franquia compartilhada consumida primeiro por Coleta e depois por Full, em pacotes separados a sobra de Coleta abate o excedente de Full (nunca o contrário), e nenhuma cobrança presumida quando falta pacote ou tarifa.
- Arquivos de cobrança de excedentes (`server/excessOrdersBilling.ts`, `shared/excessBilling*.ts`): código T e plano vêm do item de excedente ativo no contrato, pela descrição do produto, porque a tabela `planos` junta Business e Business Plus. Sem item de excedente Full no contrato, o excedente de Full é somado no arquivo de COLETA. Cliente em dois planos bloqueia a geração; o que não puder ser resolvido vira pendência no resumo.
- Tela de MRR (`server/mrrMatrix.ts`, `keepMrrRowsActiveInPeriod`): só entra quem teve atividade nos meses carregados (MRR, faturamento, receita contábil, GMV, contrato vigente, aviso prévio, pedido de cancelamento ou churn). Contrato encerrado ou GMV de anos anteriores, sozinho, não coloca a linha. O filtro vale só para a tela de MRR; `getFaturamentoActivityMatrix` continua com todas as linhas, porque o Analytics e a matriz de Faturamento usam essa função.

## Publicação

Todo push na branch `main` publica sozinho: um gatilho do Cloud Build, criado pelo Cloud Run, constrói a imagem pelo `Dockerfile` da raiz e implanta uma nova revisão do serviço. Leva cerca de 5 minutos. Portanto, `main` é produção: só envie para ela o que passou em `pnpm check`, `pnpm build` e nos testes. Para trabalho em andamento, use outra branch.

- Acompanhar: console do Google Cloud > Cloud Build > Histórico, projeto `adm-lexos`. O GitHub também mostra o resultado em cada commit.
- As configurações do serviço (variáveis, segredos, memória, limite de instâncias) são mantidas entre revisões.
- Voltar atrás: no console do Cloud Run, em Histórico de revisões, direcione o tráfego para a revisão anterior. Depois reverta o commit na `main`, senão o próximo push publica o problema de novo.
- Publicação manual, se o gatilho falhar, a partir de uma cópia do repositório no Cloud Shell:

```bash
gcloud run deploy adm-lexos --source . --region southamerica-east1 --project adm-lexos
```
