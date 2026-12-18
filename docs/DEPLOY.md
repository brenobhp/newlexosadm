# ADM Lexos fora do Manus

Este branch (`infra-propria`) roda sem nenhum serviço do Manus. O que mudou em relação ao código exportado:

| Antes (Manus) | Agora |
|---|---|
| Login pelo portal OAuth do Manus | Login com Google (OpenID Connect) em `server/_core/oauth.ts` |
| Storage do Manus via proxy `/manus-storage/*` | Arquivos na pasta `storage-objects/`, servidos no mesmo caminho |
| Plugin de runtime e coletor de logs do Manus no Vite | Removidos |
| Script de telemetria Umami no `index.html` | Removido |
| Banco TiDB gerenciado pelo Manus | Qualquer MySQL/TiDB via `DATABASE_URL` |

Não mudaram: regras de negócio, rotas tRPC, API da extensão Chrome, formato do cookie de sessão, tabela `users`.

## Como o login funciona

1. `GET /api/auth/google/login` redireciona para o Google.
2. `GET /api/oauth/callback` valida a resposta (state, nonce, assinatura, emissor e público do ID token).
3. Só entra quem tem o e-mail, verificado pelo Google, cadastrado em Administração > Usuários. Ninguém é criado automaticamente e nenhum perfil é promovido.
4. Usuários que já existiam mantêm o mesmo registro, `id` e perfil. Pré-cadastros (`pending_...`) são ativados no primeiro login, no mesmo registro.

Como o segredo de sessão é novo, todos precisam entrar de novo uma vez.

## Variáveis de ambiente

Veja `.env.example`. Obrigatórias em produção: `DATABASE_URL`, `JWT_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`. Recomendada: `SYNC_API_KEY` (sem ela os endpoints `/api/sync` ficam inacessíveis).

## Banco (TiDB Cloud)

1. Criar um cluster Starter e um banco vazio com `utf8mb4` / `utf8mb4_unicode_ci`.
2. Restaurar `banco/completo.sql` do pacote de backup (já inclui schema e dados).
3. Conferir as contagens com `banco/contagem-linhas.csv` (37 tabelas, 2.203.585 registros).
4. Não rodar `pnpm db:push` no banco restaurado: o histórico de migrations do banco só tem o registro inicial e o comando tentaria reaplicar alterações que já existem.

A conexão do TiDB Cloud exige TLS:

```
DATABASE_URL=mysql://USUARIO:SENHA@HOST:4000/BANCO?ssl={"rejectUnauthorized":true}
```

## Google Cloud Run

Pré-requisitos no projeto do Google Cloud: faturamento ativo, APIs Cloud Run, Cloud Build e Secret Manager.

1. Criar o cliente OAuth (APIs e serviços > Credenciais > ID do cliente OAuth > Aplicativo da Web) com o URI de redirecionamento `https://URL_DO_SERVICO/api/oauth/callback`. Ao trocar de domínio, adicionar o novo URI.
2. Guardar `DATABASE_URL`, `JWT_SECRET`, `GOOGLE_CLIENT_SECRET` e `SYNC_API_KEY` no Secret Manager.
3. Publicar a partir do repositório (Cloud Run > Implantar continuamente de um repositório, usando o `Dockerfile` da raiz) ou pela linha de comando:

```bash
gcloud run deploy adm-lexos \
  --source . \
  --region us-east1 \
  --allow-unauthenticated \
  --memory 1Gi \
  --max-instances 1 \
  --timeout 900 \
  --set-env-vars GOOGLE_CLIENT_ID=SEU_CLIENT_ID \
  --set-secrets DATABASE_URL=adm-lexos-database-url:latest,JWT_SECRET=adm-lexos-jwt-secret:latest,GOOGLE_CLIENT_SECRET=adm-lexos-google-secret:latest,SYNC_API_KEY=adm-lexos-sync-key:latest
```

Pontos de atenção no Cloud Run:

- `--max-instances 1` é necessário: a importação de Vendas Diárias acumula os blocos enviados na memória do servidor, e duas instâncias dividiriam esses blocos.
- A mesma importação continua processando depois de responder à requisição. No modo padrão do Cloud Run a CPU é reduzida fora das requisições, então importações grandes podem ficar lentas. Se isso acontecer, ativar "CPU sempre alocada" (`--no-cpu-throttling`), que sai da faixa gratuita.
- O Cloud Run limita cada requisição HTTP/1 a 32 MB. A aplicação aceita até 50 MB; importações por colagem muito grandes precisam ser divididas.
- Escolher a região do Cloud Run perto da região do cluster TiDB.

## Rodar localmente

```bash
corepack enable && corepack prepare pnpm@10.4.1 --activate
pnpm install --frozen-lockfile
cp .env.example .env   # preencher
pnpm dev               # desenvolvimento
pnpm build && pnpm start   # produção
```

Testes: `pnpm exec vitest run --exclude server/routers.test.ts` (o arquivo excluído grava no banco). Oito testes falham por motivos que já vinham do pacote exportado: quatro de `syncApi.test.ts` exigem servidor e chave reais, e quatro em `empoderaExtensionAuth.test.ts` e `orderConsumptionSettings.test.ts` tiveram valores de credencial removidos na exportação e precisam de valores sintéticos novos.

## O que ainda depende de decisão ou trabalho

- **Domínio:** `adm.lexos.com.br` continua apontando para o Manus até o corte de DNS. A extensão Chrome v5.9.14 fala com esse domínio.
- **Dados novos:** o backup é de 18/12/2026 às 12:42 (BRT). O que entrar no Manus depois disso precisa de uma exportação final antes do corte.
- **Chaves de integração e sessões TOTVS:** foram removidas do backup. Reemitir as chaves em Administração e reconectar os portais.
- **Helpers sem uso:** `server/_core/llm.ts`, `imageGeneration.ts`, `voiceTranscription.ts`, `map.ts`, `notification.ts`, `heartbeat.ts` e `dataApi.ts` ainda apontam para APIs do Manus. Nenhuma tela os chama hoje; se forem usados no futuro, precisam de um provedor próprio.
- **Upload de arquivos:** `storagePut` está desativado (o disco do container é temporário). Se algum recurso novo precisar gravar arquivos, usar um bucket.
