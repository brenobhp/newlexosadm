import { describe, it, expect } from "vitest";

const BASE_URL = "http://localhost:3000";

describe("Sync API /api/sync/clientes", () => {
  it("rejects request without API key", async () => {
    const res = await fetch(`${BASE_URL}/api/sync/clientes`);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toContain("API Key");
  });

  it("rejects request with invalid API key", async () => {
    const res = await fetch(`${BASE_URL}/api/sync/clientes`, {
      headers: { "x-api-key": "[REMOVIDO:CREDENCIAL]" },
    });
    expect(res.status).toBe(401);
  });

  it("returns active clients with valid API key", async () => {
    const apiKey = process.env.SYNC_API_KEY;
    expect(apiKey).toBeTruthy();

    const res = await fetch(`${BASE_URL}/api/sync/clientes`, {
      headers: { "x-api-key": apiKey! },
    });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body).toHaveProperty("total");
    expect(body).toHaveProperty("exportedAt");
    expect(body).toHaveProperty("clientes");
    expect(Array.isArray(body.clientes)).toBe(true);
    expect(body.total).toBeGreaterThan(0);

    // Verify structure of first client
    const first = body.clientes[0];
    expect(first).toHaveProperty("codigo_t");
    expect(first).toHaveProperty("nome");
    expect(first).toHaveProperty("ativo");
    expect(first.ativo).toBe("Sim");
  });

  it("also accepts api_key as query parameter", async () => {
    const apiKey = process.env.SYNC_API_KEY;
    expect(apiKey).toBeTruthy();

    const res = await fetch(`${BASE_URL}/api/sync/clientes?api_key=${apiKey}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.total).toBeGreaterThan(0);
  });
});
