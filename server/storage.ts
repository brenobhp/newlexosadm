// Storage local: os arquivos que ficavam no storage do Manus agora são
// distribuídos junto com a aplicação, na pasta definida por STORAGE_DIR
// (padrão: storage-objects/), com o mesmo nome de chave de antes.
// Leitura continua disponível em /manus-storage/{chave}.
// Escrita não é suportada: o filesystem do container é efêmero. Se um recurso
// futuro precisar gravar arquivos, trocar por um bucket (GCS/S3).

import fs from "node:fs/promises";
import path from "node:path";
import { ENV } from "./_core/env";

function normalizeKey(relKey: string): string {
  return relKey.replace(/^\/+/, "");
}

export function getStorageRoot(): string {
  return path.resolve(process.cwd(), ENV.storageDir);
}

/** Resolve a chave para um caminho dentro da pasta de storage, ou null se a chave for inválida. */
export function resolveStoragePath(relKey: string): string | null {
  const key = normalizeKey(relKey);
  if (!key || key.includes("\0")) return null;
  const root = getStorageRoot();
  const resolved = path.resolve(root, key);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) return null;
  return resolved;
}

export async function storageRead(relKey: string): Promise<Buffer> {
  const filePath = resolveStoragePath(relKey);
  if (!filePath) throw new Error("Chave de storage inválida");
  return fs.readFile(filePath);
}

export async function storagePut(
  _relKey: string,
  _data: Buffer | Uint8Array | string,
  _contentType = "application/octet-stream",
): Promise<{ key: string; url: string }> {
  throw new Error(
    "Upload de arquivos não está configurado nesta infraestrutura (storage somente leitura)",
  );
}

export async function storageGet(relKey: string): Promise<{ key: string; url: string }> {
  const key = normalizeKey(relKey);
  return { key, url: `/manus-storage/${key}` };
}

export async function storageGetSignedUrl(relKey: string): Promise<string> {
  const key = normalizeKey(relKey);
  return `/manus-storage/${key}`;
}
