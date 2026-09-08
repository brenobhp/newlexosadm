export type HubPlanChurnMetricPoint = {
  key: string;
  plan: string;
  churnRevenue: number;
  revenuePercent: number;
  churnLogos: number;
  logoPercent: number;
};

export type HubPlanChurnAverage = {
  plan: string;
  months: number;
  averageRevenuePercent: number;
  averageLogoPercent: number;
  averageRevenue: number;
  averageLogos: number;
};

function monthIndex(key: string) {
  const [month, year] = key.split("/").map(Number);
  return year * 12 + month - 1;
}

export function summarizeHubPlanChurnAverages(
  points: HubPlanChurnMetricPoint[],
  startKey: string,
  endKey: string,
): HubPlanChurnAverage[] {
  const start = monthIndex(startKey);
  const end = monthIndex(endKey);
  const filtered = points.filter((point) => {
    const current = monthIndex(point.key);
    return current >= Math.min(start, end) && current <= Math.max(start, end);
  });
  const byPlan = new Map<string, HubPlanChurnMetricPoint[]>();
  for (const point of filtered) {
    if (!byPlan.has(point.plan)) byPlan.set(point.plan, []);
    byPlan.get(point.plan)!.push(point);
  }
  return Array.from(byPlan.entries()).map(([plan, values]) => ({
    plan,
    months: values.length,
    averageRevenuePercent: values.reduce((sum, value) => sum + value.revenuePercent, 0) / values.length,
    averageLogoPercent: values.reduce((sum, value) => sum + value.logoPercent, 0) / values.length,
    averageRevenue: values.reduce((sum, value) => sum + value.churnRevenue, 0) / values.length,
    averageLogos: values.reduce((sum, value) => sum + value.churnLogos, 0) / values.length,
  })).sort((left, right) => right.averageRevenuePercent - left.averageRevenuePercent || left.plan.localeCompare(right.plan, "pt-BR"));
}
