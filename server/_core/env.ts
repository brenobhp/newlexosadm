export const ENV = {
  // Identificador gravado no payload da sessão. Fora do Manus não há appId de
  // plataforma, então um valor fixo mantém o formato da sessão existente.
  appId: process.env.VITE_APP_ID || process.env.APP_ID || "adm-lexos",
  cookieSecret: process.env.JWT_SECRET ?? "",
  databaseUrl: process.env.DATABASE_URL ?? "",
  ownerOpenId: process.env.OWNER_OPEN_ID ?? "",
  isProduction: process.env.NODE_ENV === "production",
  syncApiKey: process.env.SYNC_API_KEY ?? "",
  // Login com Google (OpenID Connect).
  googleClientId: process.env.GOOGLE_CLIENT_ID ?? "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
  // Endpoints do provedor de identidade. O padrão é o Google; só precisam ser
  // definidos para usar outro provedor OpenID Connect ou em testes.
  oidcAuthUrl: process.env.OIDC_AUTH_URL || "https://accounts.google.com/o/oauth2/v2/auth",
  oidcTokenUrl: process.env.OIDC_TOKEN_URL || "https://oauth2.googleapis.com/token",
  oidcJwksUrl: process.env.OIDC_JWKS_URL || "https://www.googleapis.com/oauth2/v3/certs",
  oidcIssuers: (process.env.OIDC_ISSUER || "https://accounts.google.com,accounts.google.com")
    .split(",")
    .map(v => v.trim())
    .filter(Boolean),
  // URL pública da aplicação (ex.: https://adm.lexos.com.br). Opcional: quando
  // vazia, é derivada do cabeçalho Host da requisição.
  appBaseUrl: (process.env.APP_BASE_URL ?? "").replace(/\/+$/, ""),
  // Pasta com os arquivos que antes ficavam no storage do Manus.
  storageDir: process.env.STORAGE_DIR ?? "storage-objects",
  // APIs internas do Manus (LLM, imagem, voz, mapas, notificação). Não existem
  // fora do Manus; ficam vazias e os helpers que dependem delas falham com erro claro.
  forgeApiUrl: process.env.BUILT_IN_FORGE_API_URL ?? "",
  forgeApiKey: process.env.BUILT_IN_FORGE_API_KEY ?? "",
  oAuthServerUrl: "",
};
