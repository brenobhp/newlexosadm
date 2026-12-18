import type { Express } from "express";
import fs from "node:fs";
import { resolveStoragePath } from "../storage";

// Serve os arquivos do storage local no mesmo caminho usado antes
// (/manus-storage/{chave}), para não quebrar links existentes.
export function registerStorageProxy(app: Express) {
  app.get("/manus-storage/*", (req, res) => {
    const key = (req.params as Record<string, string>)[0];
    if (!key) {
      res.status(400).send("Missing storage key");
      return;
    }

    const filePath = resolveStoragePath(key);
    if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      res.status(404).send("Arquivo não encontrado");
      return;
    }

    res.set("Cache-Control", "no-store");
    res.sendFile(filePath);
  });
}
