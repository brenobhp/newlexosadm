import "dotenv/config";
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
    res.redirect("/manus-storage/totvs-extension_f8aefa7a.zip");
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
      return res.status(401).json({ error: "N\u00e3o autenticado" });
    }
  });

  // TOTVS Extension endpoint - receives cookies from Chrome extension (authenticated via Bearer JWT)
  app.post("/api/totvs-extension/save-cookies", async (req, res) => {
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
        return res.status(401).json({ error: "Token inv\u00e1lido ou expirado" });
      }
      if (payload.purpose !== "totvs-extension" || payload.email !== "breno.pinheiro@totvs.com.br") {
        return res.status(403).json({ error: "Acesso restrito" });
      }
      const { cookies } = req.body;
      if (!cookies || typeof cookies !== "string") {
        return res.status(400).json({ error: "Cookies inv\u00e1lidos" });
      }
      // Save cookies to DB
      const { getDb } = await import("../db");
      const { totvsSessions } = await import("../../drizzle/schema");
      const { eq, and } = await import("drizzle-orm");
      const db = await getDb();
      if (!db) return res.status(500).json({ error: "DB unavailable" });
      const userId = payload.userId as number;
      // Expire existing sessions
      await db.update(totvsSessions).set({ status: "expired" }).where(and(eq(totvsSessions.userId, userId), eq(totvsSessions.status, "active")));
      // Insert new
      await db.insert(totvsSessions).values({ userId, cookiesJson: cookies, status: "active" });
      return res.json({ success: true, message: "Cookies salvos com sucesso!" });
    } catch (err: any) {
      console.error("[TOTVS Extension]", err);
      return res.status(500).json({ error: "Erro interno" });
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
