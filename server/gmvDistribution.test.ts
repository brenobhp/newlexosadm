import { describe, it, expect, vi } from "vitest";

// Test the range classification logic in isolation
function classifyGmvRanges(values: number[]) {
  const rangesDef = [
    { faixa: "1K - 100K", min: 1000, max: 100000 },
    { faixa: "100K - 200K", min: 100000, max: 200000 },
    { faixa: "200K - 300K", min: 200000, max: 300000 },
    { faixa: "300K - 500K", min: 300000, max: 500000 },
    { faixa: "500K - 700K", min: 500000, max: 700000 },
    { faixa: "700K - 1M", min: 700000, max: 1000000 },
    { faixa: "1M - 3M", min: 1000000, max: 3000000 },
    { faixa: "3M - 5M", min: 3000000, max: 5000000 },
    { faixa: "5M - 10M", min: 5000000, max: 10000000 },
    { faixa: "10M+", min: 10000000, max: Infinity },
  ];

  const ranges = rangesDef.map(r => ({ ...r, quantidade: 0, gmvTotal: 0 }));

  for (const valor of values) {
    if (valor < 1000) continue;
    for (const range of ranges) {
      if (valor >= range.min && valor < range.max) {
        range.quantidade++;
        range.gmvTotal += valor;
        break;
      }
    }
  }

  return ranges;
}

describe("GMV Distribution by Range", () => {
  it("should classify values into correct ranges", () => {
    const values = [
      5000,      // 1K - 100K
      50000,     // 1K - 100K
      150000,    // 100K - 200K
      250000,    // 200K - 300K
      400000,    // 300K - 500K
      600000,    // 500K - 700K
      800000,    // 700K - 1M
      1500000,   // 1M - 3M
      4000000,   // 3M - 5M
      7000000,   // 5M - 10M
      15000000,  // 10M+
    ];

    const ranges = classifyGmvRanges(values);

    expect(ranges[0].quantidade).toBe(2);  // 1K - 100K
    expect(ranges[0].gmvTotal).toBe(55000);
    expect(ranges[1].quantidade).toBe(1);  // 100K - 200K
    expect(ranges[2].quantidade).toBe(1);  // 200K - 300K
    expect(ranges[3].quantidade).toBe(1);  // 300K - 500K
    expect(ranges[4].quantidade).toBe(1);  // 500K - 700K
    expect(ranges[5].quantidade).toBe(1);  // 700K - 1M
    expect(ranges[6].quantidade).toBe(1);  // 1M - 3M
    expect(ranges[7].quantidade).toBe(1);  // 3M - 5M
    expect(ranges[8].quantidade).toBe(1);  // 5M - 10M
    expect(ranges[9].quantidade).toBe(1);  // 10M+
  });

  it("should ignore values below 1000", () => {
    const values = [500, 999, 0, -100];
    const ranges = classifyGmvRanges(values);
    const total = ranges.reduce((s, r) => s + r.quantidade, 0);
    expect(total).toBe(0);
  });

  it("should handle boundary values correctly", () => {
    const values = [
      1000,       // exactly at 1K boundary -> 1K - 100K
      100000,     // exactly at 100K boundary -> 100K - 200K
      1000000,    // exactly at 1M boundary -> 1M - 3M
      10000000,   // exactly at 10M boundary -> 10M+
    ];

    const ranges = classifyGmvRanges(values);
    expect(ranges[0].quantidade).toBe(1);  // 1K - 100K (1000)
    expect(ranges[1].quantidade).toBe(1);  // 100K - 200K (100000)
    expect(ranges[6].quantidade).toBe(1);  // 1M - 3M (1000000)
    expect(ranges[9].quantidade).toBe(1);  // 10M+ (10000000)
  });

  it("should accumulate gmvTotal correctly", () => {
    const values = [200000, 250000, 280000]; // all in 200K - 300K
    const ranges = classifyGmvRanges(values);
    expect(ranges[2].quantidade).toBe(3);
    expect(ranges[2].gmvTotal).toBe(730000);
  });

  it("should verify the router exports gmvDistribution", async () => {
    const { appRouter } = await import("./routers");
    expect(appRouter._def.procedures).toHaveProperty("analytics.gmvDistribution");
  });
});
