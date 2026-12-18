import { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";
import type { Express, Request, Response } from "express";
import { parse as parseCookieHeader } from "cookie";
import { createRemoteJWKSet, jwtVerify, SignJWT, type JWTPayload } from "jose";
import { randomBytes } from "node:crypto";
import * as db from "../db";
import { getSessionCookieOptions } from "./cookies";
import { ENV } from "./env";
import { sdk } from "./sdk";

// Login com Google (OpenID Connect, Authorization Code).
//
// Fluxo:
//   1. GET /api/auth/google/login  -> redireciona para o Google
//   2. GET /api/oauth/callback     -> troca o código, valida o ID token e,
//      se o e-mail (verificado pelo Google) pertencer a um usuário já
//      cadastrado, cria a sessão local.
//
// Quem não está cadastrado em Administração > Usuários não entra. Os usuários
// e perfis existentes são preservados: o vínculo é feito pelo e-mail verificado.

const GOOGLE_AUTH_URL = ENV.oidcAuthUrl;
const GOOGLE_TOKEN_URL = ENV.oidcTokenUrl;
const GOOGLE_ISSUERS = ENV.oidcIssuers;
const GOOGLE_JWKS = createRemoteJWKSet(new URL(ENV.oidcJwksUrl));

const TX_COOKIE_NAME = "oauth_tx";
const TX_MAX_AGE_MS = 10 * 60 * 1000;
const CALLBACK_PATH = "/api/oauth/callback";

function getQueryParam(req: Request, key: string): string | undefined {
  const value = req.query[key];
  return typeof value === "string" ? value : undefined;
}

function isSecureRequest(req: Request): boolean {
  if (req.protocol === "https") return true;
  const forwarded = req.headers["x-forwarded-proto"];
  const first = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return (first ?? "").split(",")[0].trim().toLowerCase() === "https";
}

function getBaseUrl(req: Request): string {
  if (ENV.appBaseUrl) return ENV.appBaseUrl;
  const proto = isSecureRequest(req) ? "https" : "http";
  return `${proto}://${req.headers.host}`;
}

function getSecret(): Uint8Array {
  if (!ENV.cookieSecret) throw new Error("JWT_SECRET não configurado");
  return new TextEncoder().encode(ENV.cookieSecret);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function sendAuthPage(res: Response, status: number, title: string, message: string) {
  res
    .status(status)
    .set("Cache-Control", "no-store")
    .type("html")
    .send(`<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>ADM Lexos</title>
<style>
  body { font-family: Inter, system-ui, sans-serif; background: #f6f7f9; color: #1f2933; margin: 0;
         min-height: 100vh; display: flex; align-items: center; justify-content: center; }
  main { background: #fff; border: 1px solid #e3e6ea; border-radius: 12px; padding: 32px; max-width: 440px; margin: 16px; }
  h1 { font-size: 20px; margin: 0 0 12px; }
  p { line-height: 1.5; margin: 0 0 20px; color: #52606d; }
  a { display: inline-block; background: #1f2933; color: #fff; text-decoration: none; padding: 10px 16px; border-radius: 8px; }
</style>
</head>
<body>
<main>
  <h1>${escapeHtml(title)}</h1>
  <p>${escapeHtml(message)}</p>
  <a href="/api/auth/google/login">Entrar com outra conta Google</a>
</main>
</body>
</html>`);
}

export function registerOAuthRoutes(app: Express) {
  app.get("/api/auth/google/login", async (req: Request, res: Response) => {
    try {
      if (!ENV.googleClientId || !ENV.googleClientSecret) {
        sendAuthPage(res, 500, "Login indisponível", "O login com Google ainda não foi configurado neste ambiente.");
        return;
      }

      const state = randomBytes(24).toString("base64url");
      const nonce = randomBytes(24).toString("base64url");

      const tx = await new SignJWT({ state, nonce })
        .setProtectedHeader({ alg: "HS256", typ: "JWT" })
        .setExpirationTime(Math.floor((Date.now() + TX_MAX_AGE_MS) / 1000))
        .sign(getSecret());

      res.cookie(TX_COOKIE_NAME, tx, {
        httpOnly: true,
        path: "/api",
        sameSite: "lax",
        secure: isSecureRequest(req),
        maxAge: TX_MAX_AGE_MS,
      });

      const url = new URL(GOOGLE_AUTH_URL);
      url.searchParams.set("client_id", ENV.googleClientId);
      url.searchParams.set("redirect_uri", `${getBaseUrl(req)}${CALLBACK_PATH}`);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("scope", "openid email profile");
      url.searchParams.set("state", state);
      url.searchParams.set("nonce", nonce);
      url.searchParams.set("prompt", "select_account");

      res.redirect(302, url.toString());
    } catch (error) {
      console.error("[Auth] Falha ao iniciar login", error);
      sendAuthPage(res, 500, "Não foi possível iniciar o login", "Tente novamente em instantes.");
    }
  });

  app.get(CALLBACK_PATH, async (req: Request, res: Response) => {
    const code = getQueryParam(req, "code");
    const state = getQueryParam(req, "state");

    if (getQueryParam(req, "error")) {
      sendAuthPage(res, 400, "Login cancelado", "O login com Google não foi concluído.");
      return;
    }

    if (!code || !state) {
      sendAuthPage(res, 400, "Login inválido", "A resposta do Google veio incompleta. Tente novamente.");
      return;
    }

    try {
      // 1. Confere o state/nonce guardados no início do fluxo.
      const cookies = parseCookieHeader(req.headers.cookie ?? "");
      const txCookie = cookies[TX_COOKIE_NAME];
      res.clearCookie(TX_COOKIE_NAME, { path: "/api" });
      if (!txCookie) {
        sendAuthPage(res, 400, "Login expirado", "O tempo para concluir o login acabou. Tente novamente.");
        return;
      }

      let tx: { state?: unknown; nonce?: unknown };
      try {
        const verified = await jwtVerify(txCookie, getSecret(), { algorithms: ["HS256"] });
        tx = verified.payload as { state?: unknown; nonce?: unknown };
      } catch {
        sendAuthPage(res, 400, "Login expirado", "O tempo para concluir o login acabou. Tente novamente.");
        return;
      }

      if (typeof tx.state !== "string" || tx.state !== state || typeof tx.nonce !== "string") {
        sendAuthPage(res, 400, "Login inválido", "Não foi possível validar a origem do login. Tente novamente.");
        return;
      }

      // 2. Troca o código pelo ID token.
      const tokenResp = await fetch(GOOGLE_TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: ENV.googleClientId,
          client_secret: ENV.googleClientSecret,
          redirect_uri: `${getBaseUrl(req)}${CALLBACK_PATH}`,
          grant_type: "authorization_code",
        }),
      });

      if (!tokenResp.ok) {
        console.error("[Auth] Troca de código falhou", tokenResp.status, await tokenResp.text().catch(() => ""));
        sendAuthPage(res, 502, "Não foi possível concluir o login", "O Google recusou a troca do código. Tente novamente.");
        return;
      }

      const tokenJson = (await tokenResp.json()) as { id_token?: string };
      if (!tokenJson.id_token) {
        sendAuthPage(res, 502, "Não foi possível concluir o login", "O Google não retornou a identidade do usuário.");
        return;
      }

      // 3. Valida assinatura, emissor, público e nonce do ID token.
      let payload: JWTPayload;
      try {
        ({ payload } = await jwtVerify(tokenJson.id_token, GOOGLE_JWKS, {
          issuer: GOOGLE_ISSUERS,
          audience: ENV.googleClientId,
        }));
      } catch (error) {
        console.warn("[Auth] ID token rejeitado:", (error as Error)?.message ?? String(error));
        sendAuthPage(res, 400, "Login inválido", "Não foi possível validar a identidade retornada pelo Google. Tente novamente.");
        return;
      }

      if (payload.nonce !== tx.nonce) {
        sendAuthPage(res, 400, "Login inválido", "Não foi possível validar a origem do login. Tente novamente.");
        return;
      }

      const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
      const emailVerified = payload.email_verified === true || payload.email_verified === "true";
      const displayName = typeof payload.name === "string" ? payload.name : "";

      if (!email || !emailVerified) {
        sendAuthPage(res, 403, "Acesso não autorizado", "A conta Google usada não tem e-mail verificado.");
        return;
      }

      // 4. Só entra quem já está cadastrado (ou pré-cadastrado) com este e-mail.
      const user = await db.getUserByEmailForLogin(email);
      if (!user) {
        console.warn("[Auth] Login negado: e-mail não cadastrado");
        sendAuthPage(
          res,
          403,
          "Acesso não autorizado",
          `O e-mail ${email} não está cadastrado no ADM Lexos. Peça a um administrador para incluir seu acesso em Administração > Usuários.`
        );
        return;
      }

      // Pré-cadastro: no primeiro login passa a ter identidade própria,
      // mantendo o mesmo registro (id e perfil).
      let openId = user.openId;
      if (openId.startsWith("pending_")) {
        const sub = typeof payload.sub === "string" ? payload.sub : "";
        if (!sub) {
          sendAuthPage(res, 502, "Não foi possível concluir o login", "O Google não retornou a identidade do usuário.");
          return;
        }
        openId = `google_${sub}`;
        await db.activatePendingUser(user.id, openId);
      }

      await db.upsertUser({
        openId,
        // Preenche o nome apenas de quem foi pré-cadastrado sem nome.
        ...(user.name ? {} : { name: displayName || null }),
        loginMethod: "google",
        lastSignedIn: new Date(),
      });

      const sessionToken = await sdk.createSessionToken(openId, {
        name: user.name || displayName || email,
        expiresInMs: ONE_YEAR_MS,
      });

      const cookieOptions = getSessionCookieOptions(req);
      res.cookie(COOKIE_NAME, sessionToken, { ...cookieOptions, maxAge: ONE_YEAR_MS });

      res.redirect(302, "/");
    } catch (error) {
      console.error("[Auth] Callback falhou", error);
      sendAuthPage(res, 500, "Não foi possível concluir o login", "Ocorreu um erro inesperado. Tente novamente.");
    }
  });
}
