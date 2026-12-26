import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildErpsByTenantMap, formatTenantErps } from "../shared/hubErpExport";

describe("ERPs por tenant no Copiar tudo de Organizações Hub", () => {
  it("agrupa por tenant, ignora vazios e repetidos e ordena", () => {
    const map = buildErpsByTenantMap([
      { tenant_id: 42, nome: "Tiny" },
      { tenant_id: "42", nome: " Bling " },
      { tenant_id: 42, nome: "BLING" },
      { tenant_id: 42, nome: "" },
      { tenant_id: 7, nome: null },
      { tenant_id: " 9 ", nome: "Omie\t" },
      { tenant_id: "", nome: "Sem tenant" },
    ]);
    expect(map).toEqual({ "42": ["Bling", "Tiny"], "9": ["Omie"] });
    expect(formatTenantErps(map, 42)).toBe("Bling; Tiny");
    expect(formatTenantErps(map, "9")).toBe("Omie");
    expect(formatTenantErps(map, 7)).toBe("");
    expect(formatTenantErps(map, null)).toBe("");
    expect(formatTenantErps(undefined, 42)).toBe("");
  });

  it("só perfis que podem exportar recebem os ERPs", () => {
    const routers = readFileSync(new URL("./routers.ts", import.meta.url), "utf8");
    expect(routers).toMatch(/erpsByTenantMap:\s*exportProcedure/);
  });
});
