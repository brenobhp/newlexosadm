import { describe, expect, it } from "vitest";
import { ERP_INTEGRACOES_SQL } from "../shared/importSqlHelpers";

describe("SQL helpers de importação", () => {
  it("mantém consulta de ERPs habilitados e não excluídos", () => {
    expect(ERP_INTEGRACOES_SQL.replace(/\s+/g, " ").trim()).toBe(
      "select Integracao.TenantId, plataforma.Nome from Integracao inner join plataforma on Integracao.PlataformaId = plataforma.PlataformaId where iserp = 'true' and habilitado = 'true' and deleted = 'false'",
    );
  });
});
