import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb } from "./db";
import { integrationApiKeys, integrationImportJobs, users } from "../drizzle/schema";
import { INTEGRATION_SCOPES, type IntegrationKeyMetadata, type IntegrationScope } from "../shared/integrationScopes";

export const INTEGRATION_TOKEN_PREFIX = "alx_live_";
export type IntegrationJobType = "clientes" | "contratos" | "faturamento" | "contatos";
export interface IntegrationPrincipal {
  keyId: number;
  name: string;
  scopes: IntegrationScope[];
  userId: number;
  email: string;
}

export function hashIntegrationToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function generateIntegrationCredential() {
  const token = `${INTEGRATION_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return {
    token,
    tokenHash: hashIntegrationToken(token),
    tokenHint: `${token.slice(0, 17)}…${token.slice(-4)}`,
  };
}

export function parseIntegrationScopes(value: string): IntegrationScope[] {
  try {
    const scopes = JSON.parse(value);
    if (!Array.isArray(scopes) || !scopes.length || scopes.some(scope => !INTEGRATION_SCOPES.includes(scope))) return [];
    return [...new Set(scopes)] as IntegrationScope[];
  } catch { return []; }
}

async function database() {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db;
}

export async function listIntegrationKeys(): Promise<IntegrationKeyMetadata[]> {
  const db = await database();
  const rows = await db.select({
    id: integrationApiKeys.id, name: integrationApiKeys.name, tokenHint: integrationApiKeys.tokenHint,
    scopesJson: integrationApiKeys.scopesJson, createdAt: integrationApiKeys.createdAt,
    lastUsedAt: integrationApiKeys.lastUsedAt, revokedAt: integrationApiKeys.revokedAt,
    createdByName: users.name,
  }).from(integrationApiKeys).leftJoin(users, eq(integrationApiKeys.createdBy, users.id))
    .orderBy(desc(integrationApiKeys.createdAt));
  return rows.map(({ scopesJson, ...row }) => ({ ...row, scopes: parseIntegrationScopes(scopesJson) }));
}

export async function createIntegrationKey(name: string, scopes: IntegrationScope[], createdBy: number) {
  const db = await database();
  const credential = generateIntegrationCredential();
  const createdAt = Date.now();
  const selectedScopes = [...new Set(scopes)];
  const [{ id }] = await db.insert(integrationApiKeys).values({
    name, tokenHash: credential.tokenHash, tokenHint: credential.tokenHint,
    scopesJson: JSON.stringify(selectedScopes), createdBy, createdAt,
  }).$returningId();
  // Only this response carries plaintext. Lists, storage and validation never return it.
  return { id, name, token: credential.token, tokenHint: credential.tokenHint, scopes: selectedScopes, createdAt };
}

export async function revokeIntegrationKey(id: number, revokedBy: number) {
  const db = await database();
  await db.update(integrationApiKeys).set({ revokedAt: Date.now(), revokedBy })
    .where(and(eq(integrationApiKeys.id, id), isNull(integrationApiKeys.revokedAt)));
  return { success: true as const };
}

export async function findIntegrationPrincipal(token: string): Promise<IntegrationPrincipal | null> {
  if (!/^alx_live_[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const db = await database();
  const digest = hashIntegrationToken(token);
  const [key] = await db.select({
    id: integrationApiKeys.id, name: integrationApiKeys.name, tokenHash: integrationApiKeys.tokenHash,
    scopesJson: integrationApiKeys.scopesJson, revokedAt: integrationApiKeys.revokedAt,
    userId: users.id, role: users.role, email: users.email,
  }).from(integrationApiKeys).innerJoin(users, eq(integrationApiKeys.createdBy, users.id))
    .where(eq(integrationApiKeys.tokenHash, digest)).limit(1);
  if (!key || key.revokedAt !== null || key.role !== "admin") return null;
  const storedHash = Buffer.from(key.tokenHash, "hex");
  const actualHash = Buffer.from(digest, "hex");
  if (storedHash.length !== actualHash.length || !timingSafeEqual(storedHash, actualHash)) return null;
  const scopes = parseIntegrationScopes(key.scopesJson);
  if (!scopes.length) return null;
  return { keyId: key.id, name: key.name, scopes, userId: key.userId, email: key.email || "" };
}

export async function touchIntegrationKey(keyId: number) {
  const db = await database();
  await db.update(integrationApiKeys).set({ lastUsedAt: Date.now() })
    .where(and(eq(integrationApiKeys.id, keyId), isNull(integrationApiKeys.revokedAt)));
}

export async function integrationOwnsJob(keyId: number, jobType: IntegrationJobType, jobId: string) {
  const db = await database();
  const [job] = await db.select({ id: integrationImportJobs.id }).from(integrationImportJobs)
    .where(and(eq(integrationImportJobs.keyId, keyId), eq(integrationImportJobs.jobType, jobType), eq(integrationImportJobs.jobId, jobId))).limit(1);
  return !!job;
}

export async function bindIntegrationJob(keyId: number, jobType: IntegrationJobType, jobId: string) {
  const db = await database();
  await db.insert(integrationImportJobs).values({ keyId, jobType, jobId, createdAt: Date.now() });
}
