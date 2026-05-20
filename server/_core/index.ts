
import express from "express";
import { createServer } from "http";
import net from "net";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { registerStorageProxy } from "./storageProxy";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { serveStatic, setupVite } from "./vite";

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.listen(port, () => {
      server.close(() => resolve(true));
    });
    server.on("error", () => resolve(false));
  });
}

async function findAvailablePort(startPort: number = 3000): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found starting from ${startPort}`);
}

async function startServer() {
  const app = express();
  const server = createServer(app);
  // Configure body parser with larger size limit for file uploads
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  registerStorageProxy(app);
  registerOAuthRoutes(app);

  // TOTVS Extension - download the extension zip
  app.get("/api/totvs-extension/download", (req, res) => {
    res.redirect("/manus-storage/totvs-extension_7678ea7b.zip");
  });

  // TOTVS Extension - generate a short-lived JWT token for the extension
  app.get("/api/totvs-extension/token", async (req, res) => {
    try {
      const { sdk } = await import("./sdk");
      const { SignJWT } = await import("jose");
      const { ENV } = await import("./env");
      const user = await sdk.authenticateRequest(req);
      if (!user || user.email !== "breno.pinheiro@totvs.com.br") {
        return res.status(403).json({ error: "Acesso restrito" });
      }
      // Create a short-lived JWT (24h) for the extension to use
      const secret = new TextEncoder().encode(ENV.cookieSecret);
      const token = await new SignJWT({ userId: user.id, email: user.email, purpose: "totvs-extension" })
        .setProtectedHeader({ alg: "HS256" })
        .setIssuedAt()
        .setExpirationTime("24h")
        .sign(secret);
      return res.json({ token, userId: user.id, email: user.email });
    } catch (err: any) {
      return res.status(401).json({ error: "Não autenticado" });
    }
  });

  // TOTVS Extension - receive parsed billing results from the extension
  // The extension makes TOTVS API calls directly (with credentials:include)
  // and sends the parsed results here for storage/display
  app.post("/api/totvs-extension/receive-results", async (req, res) => {
    try {
      const { jwtVerify } = await import("jose");
      const { ENV } = await import("./env");
      // Validate Bearer token
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({ error: "Token ausente" });
      }
      const token = authHeader.slice(7);
      const secret = new TextEncoder().encode(ENV.cookieSecret);
      let payload: any;
      try {
        const result = await jwtVerify(token, secret);
        payload = result.payload;
      } catch {
        return res.status(401).json({ error: "Token inválido ou expirado" });
      }
      if (payload.purpose !== "totvs-extension" || payload.email !== "breno.pinheiro@totvs.com.br") {
        return res.status(403).json({ error: "Acesso restrito" });
      }

      const { clientCode, records, error, dateFrom, dateTo } = req.body;
      if (!clientCode || typeof clientCode !== "string") {
        return res.status(400).json({ error: "clientCode é obrigatório" });
      }

      const { appendExtensionResults } = await import("../totvs");
      const userId = payload.userId as number;

      appendExtensionResults(
        userId,
        clientCode,
        records || [],
        error || null,
        dateFrom || "",
        dateTo || ""
      );

      return res.json({ success: true, message: `Resultados recebidos para ${clientCode}` });
    } catch (err: any) {
      console.error("[TOTVS Extension receive-results]", err);
      return res.status(500).json({ error: "Erro interno" });
    }
  });

  // TOTVS Extension - clear stored results (called before starting a new batch)
  app.post("/api/totvs-extension/clear-results", async (req, res) => {
    try {
      const { jwtVerify } = await import("jose");
      const { ENV } = await import("./env");
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({ error: "Token ausente" });
      }
      const token = authHeader.slice(7);
      const secret = new TextEncoder().encode(ENV.cookieSecret);
      let payload: any;
      try {
        const result = await jwtVerify(token, secret);
        payload = result.payload;
      } catch {
        return res.status(401).json({ error: "Token inválido ou expirado" });
      }
      if (payload.purpose !== "totvs-extension" || payload.email !== "breno.pinheiro@totvs.com.br") {
        return res.status(403).json({ error: "Acesso restrito" });
      }

      const { clearExtensionResults } = await import("../totvs");
      clearExtensionResults(payload.userId as number);
      return res.json({ success: true });
    } catch (err: any) {
      console.error("[TOTVS Extension clear-results]", err);
      return res.status(500).json({ error: "Erro interno" });
    }
  });

  // TOTVS Extension - check session status (extension pings this to confirm token is valid)
  app.get("/api/totvs-extension/session-status", async (req, res) => {
    try {
      const { jwtVerify } = await import("jose");
      const { ENV } = await import("./env");
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({ valid: false });
      }
      const token = authHeader.slice(7);
      const secret = new TextEncoder().encode(ENV.cookieSecret);
      try {
        const result = await jwtVerify(token, secret);
        const payload = result.payload as any;
        if (payload.purpose !== "totvs-extension") {
          return res.status(403).json({ valid: false });
        }
        return res.json({ valid: true, email: payload.email, userId: payload.userId });
      } catch {
        return res.status(401).json({ valid: false });
      }
    } catch {
      return res.status(500).json({ valid: false });
    }
  });

  // tRPC API
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );
  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const preferredPort = parseInt(process.env.PORT || "3000");
  const port = await findAvailablePort(preferredPort);

  if (port !== preferredPort) {
    console.log(`Port ${preferredPort} is busy, using port ${port} instead`);
  }

  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
  });
}

startServer().catch(console.error);
