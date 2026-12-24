"use client";

import * as React from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn, formatDZD, formatDZDShort, intlLocale, type SupportedLocale, numberFormatter } from "@/lib/utils";
import type { ChartConfig } from "./chart-types";

export type ChartFormatter =
  | "currency"
  | "currencyShort"
  | "number"
  | "percent"
  | "identity";

export type ChartHeight = React.CSSProperties["height"];
export const DEFAULT_CHART_HEIGHT: ChartHeight =
  "var(--sf-chart-card-height, var(--sf-chart-height, clamp(14rem, 25vw, 18rem)))";
export const DEFAULT_CHART_EMPTY_HEIGHT: ChartHeight =
  "var(--sf-chart-empty-height, clamp(12rem, 22vw, 17.5rem))";

/**
 * Compatibility bridge for analytical callers that still pass 300/320px
 * numeric canvases. Large numeric heights converge to the governed fluid
 * desktop range; deliberately compact visuals and explicit CSS lengths remain
 * exact.
 */
export function normalizeChartHeight(
  height: ChartHeight = DEFAULT_CHART_HEIGHT,
): ChartHeight {
  return typeof height === "number" && height >= 260
    ? DEFAULT_CHART_HEIGHT
    : height;
}

export function resolveFormatter(
  formatter: ChartFormatter = "identity",
  locale: SupportedLocale = "fr",
): (value: number) => string {
  switch (formatter) {
    case "currency":
      return (value) => formatDZD(value, locale);
    case "currencyShort":
      return (value) => formatDZDShort(value, locale);
    case "number":
      return (value) =>
        numberFormatter(
          intlLocale(locale),
          { maximumFractionDigits: 2 },
        ).format(value);
    case "percent":
      return (value) =>
        numberFormatter(
          intlLocale(locale),
          { style: "percent", maximumFractionDigits: 0 },
        ).format(value / 100);
    default:
      return (value) => String(value);
  }
}

export const chartFormatters: Record<ChartFormatter, (value: number) => string> = {
  currency: resolveFormatter("currency"),
  currencyShort: resolveFormatter("currencyShort"),
  number: resolveFormatter("number"),
  percent: resolveFormatter("percent"),
  identity: resolveFormatter("identity"),
};

export const CHART_COLORS = {
  chart1: "var(--color-chart-1)",
  chart2: "var(--color-chart-2)",
  chart3: "var(--color-chart-3)",
  chart4: "var(--color-chart-4)",
  chart5: "var(--color-chart-5)",
} as const;

export const CHART_COLOR_ARRAY = [
  CHART_COLORS.chart1,
  CHART_COLORS.chart2,
  CHART_COLORS.chart3,
  CHART_COLORS.chart4,
  CHART_COLORS.chart5,
] as const;

export function buildChartConfig(
  series: Array<{ key: string; label: React.ReactNode }>,
  palette: readonly string[] = CHART_COLOR_ARRAY,
): ChartConfig {
  const config: ChartConfig = {};
  series.forEach((entry, index) => {
    config[entry.key] = {
      label: entry.label,
      color: palette[index % palette.length],
    };
  });
  return config;
}

/**
 * Text alternative of a chart: `label` is one sentence with the headline
 * number (the accessible name of the plot); the same numbers are available as
 * a real table behind a toggle. Texts are passed in, so the card stays free of
 * any i18n hook.
 */
export interface ChartDataTable {
  label: string;
  caption: string;
  columns: readonly string[];
  rows: ReadonlyArray<ReadonlyArray<string | number>>;
  showLabel: string;
  hideLabel: string;
}

interface ChartCardProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Concise decision context or key comparison shown above the plot. */
  summary?: React.ReactNode;
  icon?: React.ReactNode;
  accent?: string;
  action?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  /** Analytical-series metadata used for color/label authority. */
  config: ChartConfig;
  height?: ChartHeight;
  /** Optional text alternative: role="img" label plus a "show as table" toggle. */
  dataTable?: ChartDataTable;
  children: React.ReactNode;
}

/**
 * Governed SahelFlow analytical frame.
 *
 * A chart is not a decorative rectangle: it carries a readable title, optional
 * business context, visible summary, plot, and optional footer/action. ChartCard
 * deliberately does not create a rendering engine; each visual primitive owns
 * exactly one plot authority.
 */
export function ChartCard({
  title,
  description,
  summary,
  icon,
  accent,
  action,
  footer,
  className,
  config,
  height = DEFAULT_CHART_HEIGHT,
  dataTable,
  children,
}: ChartCardProps) {
  const plotId = React.useId();
  const [asTable, setAsTable] = React.useState(false);
  const titleId = React.useId();
  const descriptionId = React.useId();
  const summaryId = React.useId();
  const accessibleSummary = summary ?? description ?? title;
  const normalizedHeight = normalizeChartHeight(height);
  const plotStyle =
    normalizedHeight === DEFAULT_CHART_HEIGHT
      ? undefined
      : ({
          "--sf-chart-card-height":
            typeof normalizedHeight === "number"
              ? `${normalizedHeight}px`
              : normalizedHeight,
        } as React.CSSProperties);

  return (
    <Card
      className={cn("overflow-hidden border shadow-none", className)}
      data-chart-card="true"
      data-chart-series-count={Object.keys(config).length}
    >
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0 px-5 pb-3 pt-4">
        <div className="min-w-0 space-y-2">
          <div
            className="flex min-w-0 items-center gap-2.5"
            data-chart-header-row="true"
          >
            {icon ? (
              <span
                className={cn(
                  "flex size-8 shrink-0 items-center justify-center rounded-surface border border-border/70 bg-muted/45 text-muted-foreground",
                  accent,
                )}
                data-chart-header-icon="true"
              >
                {icon}
              </span>
            ) : null}
            <div className="min-w-0" data-chart-header-copy="true">
              <CardTitle id={titleId} className="text-base font-semibold leading-6">
                {title}
              </CardTitle>
              {description ? (
                <CardDescription id={descriptionId} className="mt-0.5 text-sm leading-5">
                  {description}
                </CardDescription>
              ) : null}
            </div>
          </div>
          {summary ? (
            <div
              className="text-sm leading-5 text-muted-foreground"
              aria-hidden="true"
            >
              {summary}
            </div>
          ) : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </CardHeader>
      <CardContent className="px-4 pb-4 pt-0">
        <div
          role="group"
          aria-labelledby={titleId}
          aria-describedby={summaryId}
          id={plotId}
          data-chart-plot="true"
          className="w-full min-w-0"
          style={plotStyle}
        >
          <div id={summaryId} className="sr-only">
            {accessibleSummary}
          </div>
          {dataTable ? (
            asTable ? (
              <Table scrollLabel={dataTable.caption} data-chart-table="true">
                <TableCaption className="sr-only">{dataTable.caption}</TableCaption>
                <TableHeader>
                  <TableRow>
                    {dataTable.columns.map((column) => (
                      <TableHead key={column}>{column}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {dataTable.rows.map((row, rowIndex) => (
                    <TableRow key={rowIndex}>
                      {row.map((cell, cellIndex) => (
                        <TableCell
                          key={cellIndex}
                          className={cellIndex === 0 ? "font-medium" : "text-end tabular-nums"}
                        >
                          {cell}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <div role="img" aria-label={dataTable.label} className="w-full min-w-0">
                {children}
              </div>
            )
          ) : (
            children
          )}
        </div>
        {dataTable ? (
          <div className="mt-2 flex justify-end">
            <button
              type="button"
              aria-pressed={asTable}
              aria-controls={plotId}
              onClick={() => setAsTable((value) => !value)}
              className="inline-flex min-h-8 max-sm:min-h-10 max-sm:min-w-10 items-center rounded-control px-2 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(pointer:coarse)]:min-h-11"
            >
              {asTable ? dataTable.hideLabel : dataTable.showLabel}
            </button>
          </div>
        ) : null}
        {footer ? (
          <div className="mt-3 border-t border-border/70 pt-3 text-sm leading-5 text-muted-foreground">
            {footer}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function ChartEmpty({
  message,
  height = DEFAULT_CHART_EMPTY_HEIGHT,
}: {
  message: string;
  height?: ChartHeight;
}) {
  return (
    <div
      className="flex w-full items-center justify-center rounded-control border border-dashed border-border/70 bg-muted/20 px-4 text-center text-sm text-muted-foreground"
      style={{ height: normalizeChartHeight(height) }}
      role="status"
    >
      {message}
    </div>
  );
}

export function useGradientId(prefix: string) {
  const id = React.useId().replace(/:/g, "");
  return `${prefix}-${id}`;
}
