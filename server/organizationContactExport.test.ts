import { describe, expect, it } from "vitest";
import {
  buildOrganizationExternalContactsMap,
  formatOrganizationExternalContactEmails,
  formatOrganizationExternalContacts,
} from "../shared/organizationContactExport";

describe("exportação de contatos externos por organização", () => {
  it("agrupa, higieniza, ordena e remove contatos repetidos entre Códigos T", () => {
    const map = buildOrganizationExternalContactsMap([
      { organizacaoId: "ORG-1", nome: " Maria\nSilva ", telefone: " (11) 99999-0000 ", email: "MARIA@EXAMPLE.COM" },
      { organizacaoId: "ORG-1", nome: "Maria Silva", telefone: "(11) 99999-0000", email: "maria@example.com" },
      { organizacaoId: "ORG-1", nome: "Ana Souza", telefone: "", email: "ana@example.com" },
      { organizacaoId: "ORG-2", nome: "Carlos", telefone: "11988887777", email: "" },
      { organizacaoId: "", nome: "Ignorado", telefone: "1", email: "ignorado@example.com" },
      { organizacaoId: "ORG-1", nome: "", telefone: "", email: "" },
    ]);

    expect(map["ORG-1"]).toEqual([
      { nome: "Ana Souza", telefone: "", email: "ana@example.com" },
      { nome: "Maria Silva", telefone: "(11) 99999-0000", email: "maria@example.com" },
    ]);
    expect(map["ORG-2"]).toEqual([
      { nome: "Carlos", telefone: "11988887777", email: "" },
    ]);
  });

  it("formata vários contatos em uma célula TSV legível e sem quebras de linha", () => {
    const contacts = [
      { nome: "Ana Souza", telefone: "", email: "ana@example.com" },
      { nome: "Maria Silva", telefone: "(11) 99999-0000", email: "maria@example.com" },
      { nome: "", telefone: "(11) 3333-4444", email: "" },
    ];

    expect(formatOrganizationExternalContacts(contacts)).toBe(
      "1) Ana Souza | E-mail: ana@example.com • 2) Maria Silva | Tel: (11) 99999-0000 | E-mail: maria@example.com • 3) Sem nome | Tel: (11) 3333-4444",
    );
    expect(formatOrganizationExternalContacts(contacts)).not.toMatch(/[\t\r\n]/);
    expect(formatOrganizationExternalContactEmails(contacts)).toBe("ana@example.com;maria@example.com");
  });

  it("retorna célula vazia quando não há contato externo", () => {
    expect(formatOrganizationExternalContacts(undefined)).toBe("");
    expect(formatOrganizationExternalContactEmails([])).toBe("");
  });
});
