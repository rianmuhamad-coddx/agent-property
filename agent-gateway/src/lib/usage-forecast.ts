import { prisma } from "@/lib/db";

// =============================================================
// Phase 15 — Usage forecast.
//
// Reads the last `rangeDays` of `usage_logs` aggregated by date,
// computes a simple least-squares linear regression on
// `(dayIndex, totalTokens)`, and projects `projectDays` into the
// future. The result is a list of (date, actualTokens, projected?)
// rows that the SVG chart can render as bars + a dashed line.
//
// Clamping (per the thinker's critique):
//   - Negative projections are clamped to 0.
//   - Upper bound: 2x the historical max (prevents a "1M tokens
//     one day" outlier from creating an unbounded projection).
// =============================================================

export type ForecastPoint = {
  /** Date in YYYY-MM-DD form. */
  date: string;
  /** Actual total tokens on this day. null for projected days. */
  actualTokens: number | null;
  /** Projected total tokens on this day. null for actual days. */
  projectedTokens: number | null;
  /** True for days beyond the historical window. */
  isProjection: boolean;
};

export type ForecastResult = {
  points: ForecastPoint[];
  /** Slope of the linear regression (tokens/day). */
  slope: number;
  /** Y-intercept of the linear regression (tokens at day 0). */
  intercept: number;
  /** R² of the regression. 0 = no fit, 1 = perfect. */
  rSquared: number;
  rangeDays: number;
  projectDays: number;
};

export type ForecastOptions = {
  rangeDays?: number;
  projectDays?: number;
};

function dayOnly(d: Date): Date {
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
  );
}

function dateToIso(d: Date): string {
  return dayOnly(d).toISOString().slice(0, 10);
}



export async function getUsageForecast(
  opts: ForecastOptions = {},
): Promise<ForecastResult> {
  const rangeDays = Math.min(Math.max(opts.rangeDays ?? 30, 1), 365);
  const projectDays = Math.min(Math.max(opts.projectDays ?? 7, 0), 30);

  const to = dayOnly(new Date());
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - rangeDays + 1);

  // Aggregate totalTokens by date. We need all clients summed
  // because the forecast is a system-wide projection.
  const raw = await prisma.usageLog.groupBy({
    by: ["date"],
    where: { date: { gte: from, lte: to }, period: "daily" },
    _sum: { totalTokens: true },
  });

  // Build a dense date series (0 for days with no usage).
  const byDate = new Map<string, number>();
  for (const row of raw) {
    byDate.set(dateToIso(row.date), Number(row._sum.totalTokens ?? 0));
  }
  const series: { date: string; tokens: number }[] = [];
  for (let i = 0; i < rangeDays; i++) {
    const d = new Date(from);
    d.setUTCDate(d.getUTCDate() + i);
    const iso = dateToIso(d);
    series.push({ date: iso, tokens: byDate.get(iso) ?? 0 });
  }

  // Least-squares linear regression: y = slope * x + intercept
  // where x is the day index (0..rangeDays-1) and y is the tokens.
  const n = series.length;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let i = 0; i < n; i++) {
    const x = i;
    const y = series[i].tokens;
    sumX += x;
    sumY += y;
    sumXY += x * y;
    sumXX += x * x;
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  const denom = sumXX - n * meanX * meanX;
  const slope = denom === 0 ? 0 : (sumXY - n * meanX * meanY) / denom;
  const intercept = meanY - slope * meanX;

  // R² = 1 - SSres / SStot
  let ssRes = 0;
  let ssTot = 0;
  for (let i = 0; i < n; i++) {
    const y = series[i].tokens;
    const yHat = slope * i + intercept;
    ssRes += (y - yHat) ** 2;
    ssTot += (y - meanY) ** 2;
  }
  const rSquared = ssTot === 0 ? 0 : Math.max(0, 1 - ssRes / ssTot);

  // Build the points array: actuals first, then projections.
  const points: ForecastPoint[] = series.map((s) => ({
    date: s.date,
    actualTokens: s.tokens,
    projectedTokens: null,
    isProjection: false,
  }));

  // Historical max — for the upper-bound clamp on projections.
  const historicalMax = series.reduce(
    (m, s) => Math.max(m, s.tokens),
    0,
  );
  const upperBound = historicalMax * 2;

  // Append projection days (continuing the day sequence).
  for (let i = 0; i < projectDays; i++) {
    const dayIndex = n + i; // x value for the regression
    const projectedRaw = slope * dayIndex + intercept;
    const projectedClamped = Math.max(
      0,
      Math.min(upperBound, projectedRaw),
    );
    const d = new Date(to);
    d.setUTCDate(d.getUTCDate() + i + 1);
    points.push({
      date: dateToIso(d),
      actualTokens: null,
      projectedTokens: Math.round(projectedClamped),
      isProjection: true,
    });
  }

  return {
    points,
    slope,
    intercept,
    rSquared,
    rangeDays,
    projectDays,
  };
}
