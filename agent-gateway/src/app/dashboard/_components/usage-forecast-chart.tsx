import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

import type { UsageForecastForDashboard } from "@/lib/dashboard-queries";

// =============================================================
// Phase 15 — Usage forecast chart (SVG).
//
// Renders the last 30 days of `usage_logs.totalTokens` aggregated
// by date (bars) + a 7-day linear projection (dashed line).
// Clamping is applied upstream in `getUsageForecast` so negative
// projections are 0 and outliers don't blow up the chart.
//
// Why SVG, not recharts: a single 150-line SVG component avoids
// ~100KB of transitive deps for one chart. The chart is small
// enough that hand-rolled SVG is more maintainable than a
// library wrapper.
// =============================================================

const CHART_WIDTH = 800;
const CHART_HEIGHT = 200;
const PADDING = { top: 16, right: 16, bottom: 32, left: 56 };
const PLOT_WIDTH = CHART_WIDTH - PADDING.left - PADDING.right;
const PLOT_HEIGHT = CHART_HEIGHT - PADDING.top - PADDING.bottom;

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toLocaleString("en-US");
}

function formatDateShort(iso: string): string {
  // "YYYY-MM-DD" → "M/D"
  const [, m, d] = iso.split("-").map((s) => Number(s));
  return `${m}/${d}`;
}

export function UsageForecastChart({
  forecast,
}: {
  forecast: UsageForecastForDashboard;
}) {
  const { points, slope, rSquared, rangeDays, projectDays } = forecast;
  if (points.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            Usage forecast
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Not enough usage data to compute a forecast.
          </p>
        </CardContent>
      </Card>
    );
  }

  // Compute scales. Max token value across both actuals and
  // projections (clamping is upstream; we just need a sensible
  // y-axis max).
  const maxTokens = Math.max(
    1,
    ...points.map((p) =>
      Math.max(p.actualTokens ?? 0, p.projectedTokens ?? 0),
    ),
  );
  const yMax = maxTokens * 1.1; // headroom
  const n = points.length;
  const barWidth = Math.max(2, PLOT_WIDTH / n - 1);

  const xOf = (i: number) => PADDING.left + (i + 0.5) * (PLOT_WIDTH / n);
  const yOf = (v: number) =>
    PADDING.top + PLOT_HEIGHT - (v / yMax) * PLOT_HEIGHT;

  // Y-axis ticks: 4 evenly-spaced labels.
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(yMax * f));

  // X-axis labels: every 5th point gets a date label.
  const xLabelStride = Math.max(1, Math.floor(n / 6));

  // Build the projection line path (M ... L ...).
  const lastActualIndex = points.findIndex(
    (p) => p.actualTokens === null && p.projectedTokens !== null,
  );
  const projectionStart = lastActualIndex > 0 ? lastActualIndex : n; // if no projection, skip
  let projPath = "";
  if (projectionStart < n) {
    // Anchor the line at the last actual point if available, so
    // the line is continuous.
    const anchor = projectionStart - 1;
    if (anchor >= 0 && points[anchor].actualTokens !== null) {
      projPath = `M ${xOf(anchor)} ${yOf(points[anchor].actualTokens ?? 0)}`;
    } else {
      projPath = `M ${xOf(projectionStart)} ${yOf(0)}`;
    }
    for (let i = projectionStart; i < n; i++) {
      const v = points[i].projectedTokens ?? 0;
      projPath += ` L ${xOf(i)} ${yOf(v)}`;
    }
  }

  // Slope label
  const slopePerDay = Math.round(slope);
  const slopeLabel =
    slopePerDay >= 0
      ? `+${slopePerDay.toLocaleString("en-US")} tokens/day`
      : `${slopePerDay.toLocaleString("en-US")} tokens/day`;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          Usage forecast
        </CardTitle>
        <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
          <span>
            last {rangeDays}d + {projectDays}d projection
          </span>
          <span>·</span>
          <span className="font-mono">{slopeLabel}</span>
          <span>·</span>
          <span className="font-mono">R² {rSquared.toFixed(2)}</span>
        </div>
      </CardHeader>
      <CardContent>
        <svg
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          className="h-48 w-full"
          role="img"
          aria-label={`Usage chart: last ${rangeDays} days plus ${projectDays}-day projection`}
        >
          {/* Y-axis grid lines + labels */}
          {yTicks.map((v) => (
            <g key={`y-${v}`}>
              <line
                x1={PADDING.left}
                x2={CHART_WIDTH - PADDING.right}
                y1={yOf(v)}
                y2={yOf(v)}
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeWidth={1}
                strokeDasharray={v === 0 ? "" : "2 4"}
              />
              <text
                x={PADDING.left - 8}
                y={yOf(v)}
                textAnchor="end"
                dominantBaseline="middle"
                className="fill-slate-500 dark:fill-slate-400"
                fontSize={10}
              >
                {formatTokens(v)}
              </text>
            </g>
          ))}

          {/* Actuals: bars */}
          {points.map((p, i) => {
            if (p.actualTokens === null) return null;
            const v = p.actualTokens;
            const x = xOf(i) - barWidth / 2;
            const y = yOf(v);
            const h = PLOT_HEIGHT - (y - PADDING.top);
            return (
              <rect
                key={`bar-${i}`}
                x={x}
                y={y}
                width={barWidth}
                height={h}
                className="fill-sky-500 dark:fill-sky-400"
                opacity={0.85}
              />
            );
          })}

          {/* Projection: dashed line */}
          {projPath ? (
            <path
              d={projPath}
              fill="none"
              className="stroke-amber-500 dark:stroke-amber-400"
              strokeWidth={2}
              strokeDasharray="6 4"
            />
          ) : null}

          {/* X-axis labels */}
          {points.map((p, i) => {
            if (i % xLabelStride !== 0) return null;
            return (
              <text
                key={`x-${i}`}
                x={xOf(i)}
                y={CHART_HEIGHT - 8}
                textAnchor="middle"
                className="fill-slate-500 dark:fill-slate-400"
                fontSize={10}
              >
                {formatDateShort(p.date)}
              </text>
            );
          })}

          {/* Projection region background (subtle highlight) */}
          {projectionStart < n ? (
            <rect
              x={xOf(projectionStart) - barWidth / 2}
              y={PADDING.top}
              width={PLOT_WIDTH - (xOf(projectionStart) - PADDING.left)}
              height={PLOT_HEIGHT}
              className="fill-amber-100 dark:fill-amber-950/30"
              opacity={0.3}
            />
          ) : null}
        </svg>
        <div className="mt-2 flex items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-sm bg-sky-500 dark:bg-sky-400" />
            actual
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-0.5 w-3 bg-amber-500 dark:bg-amber-400" />
            projection (clamped at 2× historical max)
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
