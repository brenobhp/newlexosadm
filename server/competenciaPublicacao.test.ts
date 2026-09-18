import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  competenciaBrToKey,
  competenciaKey,
  competenciaKeyToBr,
  competenciaMesAnoToKey,
  filterCompetenciasLiberadas,
  isCompetenciaLiberada,
} from "../shared/competenciaPublicacao";

describe("competência publicada", () => {
  const released = new Set(["2026-06", "2026-07"]);

  it("normaliza formatos usados por faturamento e receita contábil", () => {
    expect(competenciaBrToKey("07/2026")).toBe("2026-07");
    expect(competenciaKeyToBr("2026-07")).toBe("07/2026");
    expect(competenciaMesAnoToKey("JUL", 2026)).toBe("2026-07");
    expect(competenciaMesAnoToKey("AGO", 2026)).toBe("2026-08");
    expect(competenciaKey(2026, 8)).toBe("2026-08");
  });

  it("mantém agosto bloqueado quando somente junho e julho foram liberados", () => {
    expect(isCompetenciaLiberada("2026-07", released)).toBe(true);
    expect(isCompetenciaLiberada("2026-08", released)).toBe(false);
    expect(isCompetenciaLiberada(null, released)).toBe(false);
  });

  it("remove competências bloqueadas de séries mensais", () => {
    const rows = [
      { mes: "2026-06", valor: 10 },
      { mes: "2026-07", valor: 20 },
      { mes: "2026-08", valor: 5 },
    ];
    expect(filterCompetenciasLiberadas(rows, released, (row) => row.mes)).toEqual(rows.slice(0, 2));
  });

  it("mantém os detalhes de inconsistências de Clientes vinculados à competência liberada", () => {
    const dbPath = fileURLToPath(new URL("./db.ts", import.meta.url));
    const source = readFileSync(dbPath, "utf8");
    const detailFunction = source.slice(
      source.indexOf("export async function getClientesWithInconsistency"),
      source.indexOf("// ========== IMPORTAÇÃO HELPERS"),
    );

    expect(detailFunction).toContain("getLatestReleasedCompetence()");
    expect(detailFunction).toContain("SELECT ${latestMesAbrev} AS mes, ${latestAno} AS ano");
    expect(detailFunction).toContain("AND tf.compet = ${latestCompet}");
    expect(detailFunction).not.toContain("SELECT mes, ano FROM receita_contabil");
  });
});
