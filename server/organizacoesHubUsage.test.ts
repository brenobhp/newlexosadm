import { describe, expect, it } from "vitest";
import { getOrganizacaoHubUsageReasons, isOrganizacaoEmUsoHub } from "../shared/organizacoesHubUsage";

const maxActivity = new Date("2026-07-31T00:00:00Z");

describe("Organizações em uso do HUB", () => {
  it.each([
    ["gmv", { ultimo_gmv: 1 }],
    ["faturamento", { faturamento_hub: 1 }],
    ["receita", { receita_hub: 1 }],
    ["contrato", { tem_contrato_hub_principal: 1 }],
    ["atividade", { ultima_atividade: "2026-07-15T00:00:00Z" }],
  ])("inclui organização por %s", (reason, organization) => {
    expect(isOrganizacaoEmUsoHub(organization, maxActivity)).toBe(true);
    expect(getOrganizacaoHubUsageReasons(organization, maxActivity)).toContain(reason);
  });

  it("exclui organização sem evidência HUB e com atividade antiga", () => {
    expect(isOrganizacaoEmUsoHub({
      ultimo_gmv: 0,
      faturamento_hub: 0,
      receita_hub: 0,
      tem_contrato_hub_principal: 0,
      ultima_atividade: "2026-05-01T00:00:00Z",
    }, maxActivity)).toBe(false);
  });

  it("combina razões sem duplicar a decisão de inclusão", () => {
    expect(getOrganizacaoHubUsageReasons({
      ultimo_gmv: 100,
      faturamento_hub: 50,
      receita_hub: 25,
      tem_contrato_hub_principal: 1,
      ultima_atividade: "2026-07-30T00:00:00Z",
    }, maxActivity)).toEqual(["gmv", "faturamento", "receita", "contrato", "atividade"]);
  });
});
