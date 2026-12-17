import { describe, expect, it } from "vitest";
import {
  getConsumptionPeriod,
  getDefaultCycle,
  isValidCycle,
} from "../shared/orderConsumptionCycle";

describe("ciclo de consumo: defaults sem backfill", () => {
  it("resolve AR/TOTVS calendário e Inbound 21–20", () => {
    expect(getDefaultCycle("AR")).toEqual({ startDay: 1, endDay: 31 });
    expect(getDefaultCycle(" ar ")).toEqual({ startDay: 1, endDay: 31 });
    expect(getDefaultCycle("INBOUND")).toEqual({ startDay: 21, endDay: 20 });
  });
  it("retorna objetos independentes sem permitir mutação global", () => {
    const cycle = getDefaultCycle("AR");
    cycle.startDay = 7;
    expect(getDefaultCycle("AR").startDay).toBe(1);
  });
});

describe("ciclo de consumo: mês de encerramento PROVISÓRIO", () => {
  it("Inbound novembro encerra em 20/11 e inicia em 21/10", () => {
    expect(getConsumptionPeriod("2026-11", getDefaultCycle("INBOUND"))).toEqual(
      {
        start: "2026-10-21",
        end: "2026-11-20",
        endExclusive: "2026-11-21",
      }
    );
  });
  it("atravessa a virada de ano sem depender de timezone", () => {
    expect(getConsumptionPeriod("2027-01", getDefaultCycle("INBOUND"))).toEqual(
      {
        start: "2026-12-21",
        end: "2027-01-20",
        endExclusive: "2027-01-21",
      }
    );
  });
  it.each([
    ["2026-02", "2026-02-28", "2026-03-01"],
    ["2028-02", "2028-02-29", "2028-03-01"],
    ["2100-02", "2100-02-28", "2100-03-01"],
    ["2000-02", "2000-02-29", "2000-03-01"],
    ["2026-04", "2026-04-30", "2026-05-01"],
    ["2026-12", "2026-12-31", "2027-01-01"],
  ])("limita fim AR ao último dia real em %s", (month, end, endExclusive) => {
    expect(getConsumptionPeriod(month, getDefaultCycle("AR"))).toEqual({
      start: `${month}-01`,
      end,
      endExclusive,
    });
  });
  it("limita dia inicial no mês anterior sem overflow de fevereiro", () => {
    expect(
      getConsumptionPeriod("2026-03", { startDay: 31, endDay: 15 })
    ).toEqual({
      start: "2026-02-28",
      end: "2026-03-15",
      endExclusive: "2026-03-16",
    });
    expect(
      getConsumptionPeriod("2028-03", { startDay: 30, endDay: 20 }).start
    ).toBe("2028-02-29");
  });
  it("configuração dentro do mês e dias iguais são intervalos inclusivos", () => {
    expect(
      getConsumptionPeriod("2026-05", { startDay: 3, endDay: 22 })
    ).toEqual({
      start: "2026-05-03",
      end: "2026-05-22",
      endExclusive: "2026-05-23",
    });
    expect(
      getConsumptionPeriod("2026-02", { startDay: 31, endDay: 31 })
    ).toEqual({
      start: "2026-02-28",
      end: "2026-02-28",
      endExclusive: "2026-03-01",
    });
  });
  it.each([
    "2026-00",
    "2026-13",
    "26-01",
    "2026-1",
    " 2026-01",
    "2026-01-01",
    "0000-01",
    "garbage",
  ])("rejeita mês inválido %s", month => {
    expect(() => getConsumptionPeriod(month, getDefaultCycle("AR"))).toThrow();
  });
  it.each([0, 32, -1, 1.5, NaN, Infinity])("rejeita dia inválido %s", day => {
    for (const cycle of [
      { startDay: day, endDay: 20 },
      { startDay: 21, endDay: day },
    ]) {
      expect(isValidCycle(cycle)).toBe(false);
      expect(() => getConsumptionPeriod("2026-11", cycle)).toThrow();
    }
  });
  it("não aceita início em ano zero", () => {
    expect(() =>
      getConsumptionPeriod("0001-01", { startDay: 21, endDay: 20 })
    ).toThrow();
  });
});
