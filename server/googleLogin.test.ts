import http from "node:http";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, jwtVerify, SignJWT } from "jose";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Login com Google: fluxo completo contra um provedor OIDC local de teste,
// com assinatura real do ID token. Banco totalmente simulado.

const mocks = vi.hoisted(() => ({
  getUserByEmailForLogin: vi.fn(),
  activatePendingUser: vi.fn(),
  upsertUser: vi.fn(),
  getDb: vi.fn(() => {
    throw new Error("Real DB forbidden");
  }),
}));
vi.mock("./db", () => ({
  getUserByEmailForLogin: mocks.getUserByEmailForLogin,
  activatePendingUser: mocks.activatePendingUser,
  upsertUser: mocks.upsertUser,
  getDb: mocks.getDb,
}));

const SESSION_SECRET = "segredo-sintetico-de-teste-0123456789";
const CLIENT_ID = "cliente-sintetico";

type IdpConfig = {
  email: string;
  emailVerified: boolean;
  nonceOverride?: string;
  audienceOverride?: string;
  issuerOverride?: string;
};
const idp: IdpConfig = { email: "", emailVerified: true };

let server: http.Server;
let issuer = "";
let login: (req: any, res: any) => Promise<void>;
let callback: (req: any, res: any) => Promise<void>;

beforeAll(async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "teste", alg: "RS256", use: "sig" };
  const pendingNonce = new Map<string, string>();

  server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", issuer);
    if (url.pathname === "/jwks") {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ keys: [jwk] }));
      return;
    }
    if (url.pathname === "/token") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const params = new URLSearchParams(body);
      const nonce = pendingNonce.get(params.get("code") ?? "") ?? "";
      const idToken = await new SignJWT({
        email: idp.email,
        email_verified: idp.emailVerified,
        name: "Pessoa Sintética",
        nonce: idp.nonceOverride ?? nonce,
      })
        .setProtectedHeader({ alg: "RS256", kid: "teste" })
        .setIssuer(idp.issuerOverride ?? issuer)
        .setAudience(idp.audienceOverride ?? CLIENT_ID)
        .setSubject("1234567890")
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(privateKey);
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ id_token: idToken }));
      return;
    }
    res.statusCode = 404;
    res.end();
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  (globalThis as any).__registerNonce = (code: string, nonce: string) => pendingNonce.set(code, nonce);

  process.env.JWT_SECRET = SESSION_SECRET;
  process.env.GOOGLE_CLIENT_ID = CLIENT_ID;
  process.env.GOOGLE_CLIENT_SECRET = "segredo-do-cliente-sintetico";
  process.env.OIDC_AUTH_URL = `${issuer}/auth`;
  process.env.OIDC_TOKEN_URL = `${issuer}/token`;
  process.env.OIDC_JWKS_URL = `${issuer}/jwks`;
  process.env.OIDC_ISSUER = issuer;
  process.env.APP_BASE_URL = "https://app.example.test";

  vi.resetModules();
  const { registerOAuthRoutes } = await import("./_core/oauth");
  const routes = new Map<string, any>();
  registerOAuthRoutes({ get: (path: string, fn: any) => routes.set(path, fn) } as any);
  login = routes.get("/api/auth/google/login");
  callback = routes.get("/api/oauth/callback");
});

afterAll(async () => {
  await new Promise(resolve => server.close(resolve));
});

beforeEach(() => {
  vi.clearAllMocks();
  idp.email = "pessoa@example.test";
  idp.emailVerified = true;
  idp.nonceOverride = undefined;
  idp.audienceOverride = undefined;
  idp.issuerOverride = undefined;
  mocks.upsertUser.mockResolvedValue(undefined);
  mocks.activatePendingUser.mockResolvedValue(undefined);
});

function makeRes() {
  const res: any = {
    statusCode: 200,
    cookies: new Map<string, { value: string; options: any }>(),
    redirectedTo: undefined as string | undefined,
    body: "",
    cookie: vi.fn((name: string, value: string, options: any) => {
      res.cookies.set(name, { value, options });
      return res;
    }),
    clearCookie: vi.fn(() => res),
    redirect: vi.fn((_status: number, location: string) => {
      res.redirectedTo = location;
    }),
    status: vi.fn((code: number) => {
      res.statusCode = code;
      return res;
    }),
    set: vi.fn(() => res),
    type: vi.fn(() => res),
    send: vi.fn((body: string) => {
      res.body = body;
      return res;
    }),
  };
  return res;
}

/** Executa login + callback e devolve a resposta do callback. */
async function runFlow(options: { tamperState?: boolean; dropTxCookie?: boolean } = {}) {
  const loginRes = makeRes();
  await login({ protocol: "https", headers: { host: "app.example.test" }, query: {} }, loginRes);
  const authUrl = new URL(loginRes.redirectedTo);
  const state = authUrl.searchParams.get("state")!;
  const nonce = authUrl.searchParams.get("nonce")!;
  const tx = loginRes.cookies.get("oauth_tx")!;
  const code = `codigo-${Math.random().toString(36).slice(2)}`;
  (globalThis as any).__registerNonce(code, nonce);

  const res = makeRes();
  await callback(
    {
      protocol: "https",
      headers: {
        host: "app.example.test",
        cookie: options.dropTxCookie ? "" : `oauth_tx=${tx.value}`,
      },
      query: { code, state: options.tamperState ? "estado-forjado" : state },
    },
    res
  );
  return { res, authUrl, tx };
}

function existingUser(overrides: Record<string, unknown> = {}) {
  return {
    id: 41,
    openId: "identidade-legada-41",
    name: "Pessoa Existente",
    email: "pessoa@example.test",
    loginMethod: "google",
    role: "user",
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
    ...overrides,
  };
}

describe("início do login", () => {
  it("redireciona ao provedor com state, nonce e callback da aplicação", async () => {
    mocks.getUserByEmailForLogin.mockResolvedValue(existingUser());
    const { authUrl, tx } = await runFlow();
    expect(authUrl.origin + authUrl.pathname).toBe(`${issuer}/auth`);
    expect(authUrl.searchParams.get("client_id")).toBe(CLIENT_ID);
    expect(authUrl.searchParams.get("redirect_uri")).toBe("https://app.example.test/api/oauth/callback");
    expect(authUrl.searchParams.get("scope")).toBe("openid email profile");
    expect(authUrl.searchParams.get("state")).toBeTruthy();
    expect(authUrl.searchParams.get("nonce")).toBeTruthy();
    expect(tx.options).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax" });
  });
});

describe("usuário existente", () => {
  it.each(["contract_admin", "viewer", "user", "admin"] as const)(
    "entra como %s mantendo identidade e perfil, sem promoção",
    async role => {
      mocks.getUserByEmailForLogin.mockResolvedValue(existingUser({ role }));
      const { res } = await runFlow();

      expect(res.redirectedTo).toBe("/");
      expect(mocks.getUserByEmailForLogin).toHaveBeenCalledWith("pessoa@example.test");
      expect(mocks.activatePendingUser).not.toHaveBeenCalled();
      expect(mocks.upsertUser).toHaveBeenCalledTimes(1);
      const upsert = mocks.upsertUser.mock.calls[0][0];
      expect(upsert.openId).toBe("identidade-legada-41");
      expect(upsert).not.toHaveProperty("role");
      expect(upsert).not.toHaveProperty("email");

      const session = res.cookies.get("app_session_id");
      expect(session.options).toMatchObject({ httpOnly: true, secure: true });
      const { payload } = await jwtVerify(session.value, new TextEncoder().encode(SESSION_SECRET));
      expect(payload.openId).toBe("identidade-legada-41");
      expect(mocks.getDb).not.toHaveBeenCalled();
    }
  );

  it("normaliza o e-mail informado pelo provedor", async () => {
    idp.email = "  Pessoa@Example.TEST ";
    mocks.getUserByEmailForLogin.mockResolvedValue(existingUser());
    const { res } = await runFlow();
    expect(mocks.getUserByEmailForLogin).toHaveBeenCalledWith("pessoa@example.test");
    expect(res.redirectedTo).toBe("/");
  });
});

describe("usuário pré-cadastrado", () => {
  it.each(["contract_admin", "viewer", "user", "admin"] as const)(
    "ativa o mesmo registro como %s no primeiro login",
    async role => {
      mocks.getUserByEmailForLogin.mockResolvedValue(
        existingUser({ id: 77, openId: "pending_pessoa_example_test", name: null, role })
      );
      const { res } = await runFlow();

      expect(res.redirectedTo).toBe("/");
      expect(mocks.activatePendingUser).toHaveBeenCalledWith(77, "google_1234567890");
      const upsert = mocks.upsertUser.mock.calls[0][0];
      expect(upsert.openId).toBe("google_1234567890");
      expect(upsert.name).toBe("Pessoa Sintética");
      expect(upsert).not.toHaveProperty("role");
      const { payload } = await jwtVerify(
        res.cookies.get("app_session_id").value,
        new TextEncoder().encode(SESSION_SECRET)
      );
      expect(payload.openId).toBe("google_1234567890");
    }
  );
});

describe("acessos negados", () => {
  async function expectDenied(status: number, run: () => Promise<{ res: any }>) {
    const { res } = await run();
    expect(res.statusCode).toBe(status);
    expect(res.redirectedTo).toBeUndefined();
    expect(res.cookies.has("app_session_id")).toBe(false);
    expect(mocks.upsertUser).not.toHaveBeenCalled();
    expect(mocks.activatePendingUser).not.toHaveBeenCalled();
    return res;
  }

  it("e-mail não cadastrado não entra nem é criado", async () => {
    mocks.getUserByEmailForLogin.mockResolvedValue(undefined);
    const res = await expectDenied(403, () => runFlow());
    expect(res.body).toContain("Acesso não autorizado");
  });

  it("e-mail não verificado pelo provedor não entra", async () => {
    idp.emailVerified = false;
    mocks.getUserByEmailForLogin.mockResolvedValue(existingUser());
    await expectDenied(403, () => runFlow());
    expect(mocks.getUserByEmailForLogin).not.toHaveBeenCalled();
  });

  it("nonce diferente do emitido é recusado", async () => {
    idp.nonceOverride = "nonce-de-outra-sessao";
    mocks.getUserByEmailForLogin.mockResolvedValue(existingUser());
    await expectDenied(400, () => runFlow());
  });

  it("ID token emitido para outro cliente é recusado", async () => {
    idp.audienceOverride = "outro-cliente";
    mocks.getUserByEmailForLogin.mockResolvedValue(existingUser());
    await expectDenied(400, () => runFlow());
  });

  it("ID token de outro emissor é recusado", async () => {
    idp.issuerOverride = "https://emissor-falso.example.test";
    mocks.getUserByEmailForLogin.mockResolvedValue(existingUser());
    await expectDenied(400, () => runFlow());
  });

  it("state adulterado é recusado", async () => {
    mocks.getUserByEmailForLogin.mockResolvedValue(existingUser());
    await expectDenied(400, () => runFlow({ tamperState: true }));
  });

  it("callback sem o cookie da transação é recusado", async () => {
    mocks.getUserByEmailForLogin.mockResolvedValue(existingUser());
    await expectDenied(400, () => runFlow({ dropTxCookie: true }));
  });

  it("página de erro não reflete HTML vindo do e-mail", async () => {
    idp.email = '"><script>x</script>@example.test';
    mocks.getUserByEmailForLogin.mockResolvedValue(undefined);
    const res = await expectDenied(403, () => runFlow());
    expect(res.body).not.toContain("<script>x</script>");
  });
});
