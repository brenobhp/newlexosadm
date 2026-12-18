#!/usr/bin/env bash
# ADM Lexos: importa o banco no TiDB Cloud, cria os segredos e publica no Cloud Run.
# Feito para rodar no Google Cloud Shell, a partir da raiz do repositório.
#
# Uso:
#   TIDB_HOST=... TIDB_USER=... GOOGLE_CLIENT_ID=... SQL_DUMP=caminho/completo.sql \
#     bash scripts/gcp/publicar.sh
#
# As senhas são pedidas no terminal, sem eco, e não ficam em arquivo nem no histórico.
# Pode ser executado de novo: etapas já concluídas são puladas.
set -euo pipefail

# Sem isto o gcloud pode ficar esperando uma confirmação (s/N) que não aparece
# na tela quando a saída do comando está redirecionada.
export CLOUDSDK_CORE_DISABLE_PROMPTS=1

PROJECT="${PROJECT:-adm-lexos}"
REGION="${REGION:-southamerica-east1}"
SERVICE="${SERVICE:-adm-lexos}"
DB_NAME="${DB_NAME:-admlexos}"
: "${TIDB_HOST:?defina TIDB_HOST}"
: "${TIDB_USER:?defina TIDB_USER}"
: "${GOOGLE_CLIENT_ID:?defina GOOGLE_CLIENT_ID}"
SQL_DUMP="${SQL_DUMP:-}"
CONTAGENS="${CONTAGENS:-}"

passo() { printf '\n\033[1m== %s ==\033[0m\n' "$*"; }

[ -f Dockerfile ] || { echo "Execute a partir da raiz do repositório (onde está o Dockerfile)."; exit 1; }

gcloud config set project "$PROJECT" >/dev/null 2>&1 || true

# Todas as senhas são pedidas no início, para o restante rodar sem interrupção.
read -r -s -p "Senha do usuário do TiDB: " TIDB_PASSWORD; echo
[ -n "$TIDB_PASSWORD" ] || { echo "Senha vazia."; exit 1; }
GOOGLE_CLIENT_SECRET=""
if ! gcloud secrets describe adm-lexos-google-secret >/dev/null 2>&1 || [ "${TROCAR_GOOGLE_SECRET:-0}" = "1" ]; then
  read -r -s -p "Chave secreta do cliente OAuth do Google: " GOOGLE_CLIENT_SECRET; echo
  [ -n "$GOOGLE_CLIENT_SECRET" ] || { echo "Chave vazia."; exit 1; }
fi

# Credenciais do cliente mysql em arquivo temporário, apagado ao sair.
CNF="$(mktemp)"; chmod 600 "$CNF"
trap 'rm -f "$CNF"' EXIT
printf '[client]\nhost=%s\nport=4000\nuser=%s\npassword="%s"\ndefault-character-set=utf8mb4\n' \
  "$TIDB_HOST" "$TIDB_USER" "$TIDB_PASSWORD" > "$CNF"
if mysql --version | grep -qi mariadb; then
  SSL_ARGS=(--ssl --ssl-verify-server-cert --ssl-ca=/etc/ssl/certs/ca-certificates.crt)
else
  SSL_ARGS=(--ssl-mode=VERIFY_IDENTITY --ssl-ca=/etc/ssl/certs/ca-certificates.crt)
fi
sql() { mysql --defaults-extra-file="$CNF" "${SSL_ARGS[@]}" "$@"; }

passo "1/5 Conexão com o TiDB"
sql -N -e "select version()"

passo "2/5 Banco de dados"
sql -e "CREATE DATABASE IF NOT EXISTS \`$DB_NAME\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
TABELAS="$(sql -N -e "select count(*) from information_schema.tables where table_schema='$DB_NAME'")"
if [ "$TABELAS" = "0" ]; then
  [ -n "$SQL_DUMP" ] && [ -f "$SQL_DUMP" ] || { echo "Banco vazio: defina SQL_DUMP com o caminho do completo.sql."; exit 1; }
  echo "Importando $SQL_DUMP (leva alguns minutos)..."
  if command -v pv >/dev/null; then
    pv "$SQL_DUMP" | sql --binary-mode --max-allowed-packet=256M --database="$DB_NAME"
  else
    sql --binary-mode --max-allowed-packet=256M --database="$DB_NAME" < "$SQL_DUMP"
  fi
else
  echo "O banco já tem $TABELAS tabelas: importação pulada."
fi

if [ -n "$CONTAGENS" ] && [ -f "$CONTAGENS" ]; then
  echo "Conferindo contagens com $CONTAGENS..."
  DIVERGENTES=0; TOTAL=0
  while IFS=, read -r tabela linhas _resto; do
    [ "$tabela" = "tabela" ] && continue
    obtido="$(sql -N --database="$DB_NAME" -e "select count(*) from \`$tabela\`")"
    TOTAL=$((TOTAL + obtido))
    if [ "$obtido" != "$linhas" ]; then echo "  DIFERENTE: $tabela esperado=$linhas obtido=$obtido"; DIVERGENTES=$((DIVERGENTES + 1)); fi
  done < "$CONTAGENS"
  echo "Total de registros: $TOTAL. Tabelas divergentes: $DIVERGENTES."
  [ "$DIVERGENTES" = "0" ] || { echo "Contagens não conferem; publicação interrompida."; exit 1; }
fi

passo "3/5 Projeto e APIs do Google Cloud"
gcloud config set project "$PROJECT" >/dev/null
gcloud services enable run.googleapis.com cloudbuild.googleapis.com \
  secretmanager.googleapis.com artifactregistry.googleapis.com
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"
RUNTIME_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"

passo "4/5 Segredos"
segredo_existe() { gcloud secrets describe "$1" >/dev/null 2>&1; }
gravar_segredo() { # nome ; valor pela entrada padrão
  if segredo_existe "$1"; then gcloud secrets versions add "$1" --data-file=- >/dev/null
  else gcloud secrets create "$1" --replication-policy=automatic --data-file=- >/dev/null; fi
  gcloud secrets add-iam-policy-binding "$1" --member="serviceAccount:${RUNTIME_SA}" \
    --role=roles/secretmanager.secretAccessor >/dev/null
  echo "  $1: ok"
}
SENHA_URL="$(printf '%s' "$TIDB_PASSWORD" | python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.stdin.read(),safe=""),end="")')"
USUARIO_URL="$(printf '%s' "$TIDB_USER" | python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.stdin.read(),safe=""),end="")')"
printf 'mysql://%s:%s@%s:4000/%s?ssl={"rejectUnauthorized":true}' \
  "$USUARIO_URL" "$SENHA_URL" "$TIDB_HOST" "$DB_NAME" | gravar_segredo adm-lexos-database-url

# Segredos gerados aqui mesmo, uma única vez (regerar derrubaria as sessões).
if segredo_existe adm-lexos-jwt-secret; then echo "  adm-lexos-jwt-secret: já existe"; else
  openssl rand -base64 48 | tr -d '\n' | gravar_segredo adm-lexos-jwt-secret; fi
if segredo_existe adm-lexos-sync-key; then echo "  adm-lexos-sync-key: já existe"; else
  openssl rand -hex 32 | tr -d '\n' | gravar_segredo adm-lexos-sync-key; fi

if [ -n "$GOOGLE_CLIENT_SECRET" ]; then
  printf '%s' "$GOOGLE_CLIENT_SECRET" | gravar_segredo adm-lexos-google-secret
  unset GOOGLE_CLIENT_SECRET
else
  echo "  adm-lexos-google-secret: já existe (use TROCAR_GOOGLE_SECRET=1 para substituir)"
fi

passo "5/5 Publicação no Cloud Run"
# Permissões para o build a partir do código-fonte.
gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:${RUNTIME_SA}" \
  --role=roles/run.builder --condition=None >/dev/null
gcloud run deploy "$SERVICE" \
  --source . \
  --region "$REGION" \
  --allow-unauthenticated \
  --memory 1Gi \
  --cpu 1 \
  --min-instances 0 \
  --max-instances 1 \
  --timeout 900 \
  --set-env-vars "GOOGLE_CLIENT_ID=${GOOGLE_CLIENT_ID}" \
  --set-secrets "DATABASE_URL=adm-lexos-database-url:latest,JWT_SECRET=adm-lexos-jwt-secret:latest,GOOGLE_CLIENT_SECRET=adm-lexos-google-secret:latest,SYNC_API_KEY=adm-lexos-sync-key:latest" \
  --quiet

echo
echo "Publicado em: $(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)')"
echo "URL estável:  https://${SERVICE}-${PROJECT_NUMBER}.${REGION}.run.app"
