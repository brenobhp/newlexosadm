import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buildEmailsByClientCode, formatClientEmails } from "../shared/clientEmailExport";

describe("e-mails no copiar de Clientes", () => {
  it("agrupa por Código T, ignora vazios e repetidos e ordena", () => {
    const map = buildEmailsByClientCode([
      { codigo_t: "T1", email: "b@loja.com" },
      { codigo_t: "T1", email: " A@loja.com " },
      { codigo_t: "T1", email: "a@LOJA.com" },
      { codigo_t: "T1", email: "" },
      { codigo_t: "T2", email: null },
      { codigo_t: " T3 ", email: "x@y.com\t" },
      { codigo_t: "", email: "sem@codigo.com" },
    ]);
    expect(map).toEqual({ T1: ["A@loja.com", "b@loja.com"], T3: ["x@y.com"] });
    expect(formatClientEmails(map.T1)).toBe("A@loja.com; b@loja.com");
    expect(formatClientEmails(map.T2)).toBe("");
  });

  it("só perfis que podem exportar recebem os e-mails", () => {
    const routers = readFileSync(new URL("./routers.ts", import.meta.url), "utf8");
    expect(routers).toMatch(/emailsByCodigoTMap:\s*exportProcedure/);
    const page = readFileSync(new URL("../client/src/pages/Home.tsx", import.meta.url), "utf8");
    expect(page).toContain("contatos_crud.emailsByCodigoTMap.fetch");
    expect(page).toContain("'E-mails'");
  });
});
