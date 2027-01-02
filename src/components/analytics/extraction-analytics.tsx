"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  Clock,
  Cpu,
  Loader2,
  Zap,
} from "lucide-react";
import { StateSurface } from "@/components/shared/state-surface";
import { StatCard } from "@/components/shared/stat-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useI18n } from "@/hooks/use-i18n";
import { intlLocale, numberFormatter } from "@/lib/utils";
import { localizeServerMessage } from "@/lib/i18n/localize-server-message";
import { confidenceDisplay } from "@/lib/ai/extraction/confidence-display";

const METHOD_KEY_MAP: Record<string, string> = {
  regex: "analytics.extraction.method.rules",
  gemini: "analytics.extraction.method.gemini",
  groq: "analytics.extraction.method.groq",
  openai: "analytics.extraction.method.openai",
  hybrid: "analytics.extraction.method.hybrid",
  manual: "analytics.extraction.method.manual",
  fallback: "analytics.extraction.method.fallback",
  none: "analytics.extraction.method.none",
};

/** Average seller minutes saved per auto-extracted COD order vs manual entry. */
const MINUTES_SAVED_PER_ORDER = 1.5;

/** A confidence number is shown only when it was measured; a model's own claim is labelled. */
function ConfidenceText({
  value,
  basis,
  format,
  notMeasured,
  selfReported,
}: {
  value: number | null | undefined;
  basis?: string;
  format: (n: number) => string;
  notMeasured: string;
  selfReported: string;
}) {
  const shown = confidenceDisplay(value, basis);
  if (shown.kind === "none") {
    return <span className="text-muted-foreground">{notMeasured}</span>;
  }
  return (
    <span>
      {format(shown.value)}
      {shown.selfReported ? (
        <span className="ms-1 text-xs text-muted-foreground">
          ({selfReported})
        </span>
      ) : null}
    </span>
  );
}

interface ExtractionData {
  total: number;
  completionRate: number;
  byMethod: Array<{
    method: string;
    count: number;
    avgConfidence: number | null;
    confidenceBasis?: string;
    avgLatencyMs: number;
  }>;
  trend: Array<{
    date: string;
    count: number;
    avgConfidence: number | null;
    completeRate: number;
  }>;
}

export function ExtractionAnalytics() {
  const { t, locale } = useI18n();
  const localeTag = intlLocale(locale);
  const percentFormatter = numberFormatter(localeTag, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const percentCompactFormatter = numberFormatter(localeTag, {
    style: "percent",
    maximumFractionDigits: 0,
  });
  const integerFormatter = numberFormatter(localeTag, {
    maximumFractionDigits: 0,
  });

  const [data, setData] = useState<ExtractionData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/analytics/extraction", {
      headers: { "x-requested-with": "sahelflow" },
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.error ?? t("error.requestFailed"));
        }
        return response.json() as Promise<ExtractionData>;
      })
      .then((result) => {
        setError(null);
        setData(result);
      })
      .catch((caught) => {
        if (caught instanceof DOMException && caught.name === "AbortError") {
          return;
        }
        setError(
          caught instanceof Error
            ? localizeServerMessage(caught.message)
            : t("error.requestFailed"),
        );
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [t]);

  if (loading) {
    return (
      <div
        className="flex items-center gap-2 rounded-control border p-4 text-sm text-muted-foreground"
        role="status"
      >
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        {t("common.loading")}
      </div>
    );
  }

  if (error) {
    return (
      <StateSurface
        icon={AlertTriangle}
        title={t("error.requestFailed")}
        description={error}
        tone="danger"
        size="inline"
        role="alert"
      />
    );
  }

  if (
    !data ||
    !Array.isArray(data.byMethod) ||
    !Array.isArray(data.trend) ||
    data.total === 0
  ) {
    return (
      <StateSurface
        icon={BarChart3}
        title={t("analytics.extraction.empty")}
        tone="neutral"
        size="panel"
      />
    );
  }

  const estimatedMinutesSaved = Math.max(
    1,
    Math.round(data.total * MINUTES_SAVED_PER_ORDER),
  );
  const timeSavedDisplay =
    estimatedMinutesSaved >= 60
      ? t("analytics.extraction.timeSavedHours", {
          hours: integerFormatter.format(Math.floor(estimatedMinutesSaved / 60)),
          minutes: integerFormatter.format(estimatedMinutesSaved % 60),
        })
      : t("analytics.extraction.timeSavedMinutes", {
          minutes: integerFormatter.format(estimatedMinutesSaved),
        });

  const totalMethodWeight = data.byMethod.reduce(
    (sum, item) => sum + Math.max(item.count, 0),
    0,
  );
  const avgLatencyMs =
    totalMethodWeight > 0
      ? Math.round(
          data.byMethod.reduce(
            (sum, item) => sum + item.avgLatencyMs * Math.max(item.count, 0),
            0,
          ) / totalMethodWeight,
        )
      : 0;

  function formatMethodLabel(method: string): string {
    const mapped = METHOD_KEY_MAP[method.trim().toLowerCase()];
    return mapped ? t(mapped) : method;
  }

  return (
    <div className="space-y-6" data-extraction-analytics="merchant-first">
      {/* Merchant-first impact summary */}
      <div className="card-grid-3" data-extraction-merchant-summary="true">
        <StatCard
          label={t("analytics.extraction.completionRate")}
          value={percentFormatter.format(data.completionRate)}
          subtitle={t("analytics.extraction.successRateSubtitle")}
          icon={<CheckCircle2 />}
        />
        <StatCard
          label={t("analytics.extraction.total")}
          value={integerFormatter.format(data.total)}
          subtitle={t("analytics.extraction.totalSubtitle")}
          icon={<Zap />}
        />
        <StatCard
          label={t("analytics.extraction.timeSaved")}
          value={timeSavedDisplay}
          subtitle={t("analytics.extraction.timeSavedSubtitle")}
          icon={<Clock />}
        />
      </div>

      {/* Engineer 1 click deeper: technical provider/method latency & daily diagnostics */}
      <details
        data-extraction-technical-disclosure="true"
        className="group rounded-surface border border-border/75 bg-card"
      >
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-sm font-medium text-foreground transition-colors hover:bg-muted/35 [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-2">
            <Cpu className="size-4 text-muted-foreground" aria-hidden="true" />
            <span>{t("analytics.extraction.technicalDetails")}</span>
          </span>
          <span className="flex items-center gap-2.5 text-xs text-muted-foreground">
            <span className="tabular-nums">
              {t("analytics.extraction.technicalSummary", {
                methods: integerFormatter.format(data.byMethod.length),
                latency: integerFormatter.format(avgLatencyMs),
              })}
            </span>
            <ChevronDown
              className="size-4 shrink-0 transition-transform duration-150 group-open:rotate-180"
              aria-hidden="true"
            />
          </span>
        </summary>

        <div className="space-y-4 border-t border-border/60 p-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("analytics.extraction.byMethod")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Table scrollLabel={t("analytics.extraction.byMethod")}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("analytics.extraction.methods")}</TableHead>
                    <TableHead className="text-end">
                      {t("analytics.extraction.total")}
                    </TableHead>
                    <TableHead className="text-end">
                      {t("analytics.extraction.avgConfidence")}
                    </TableHead>
                    <TableHead className="text-end">
                      {t("analytics.extraction.latencyMs")}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.byMethod.map((method) => (
                    <TableRow key={method.method}>
                      <TableCell className="font-medium">
                        {formatMethodLabel(method.method)}
                      </TableCell>
                      <TableCell className="text-end tabular-nums">
                        {method.count}
                      </TableCell>
                      <TableCell className="text-end tabular-nums">
                        <ConfidenceText
                          value={method.avgConfidence}
                          basis={method.confidenceBasis}
                          format={(n) => percentCompactFormatter.format(n)}
                          notMeasured={t("analytics.extraction.notMeasured")}
                          selfReported={t("analytics.extraction.selfReported")}
                        />
                      </TableCell>
                      <TableCell className="text-end tabular-nums">
                        {integerFormatter.format(method.avgLatencyMs)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("analytics.extraction.trend")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Table scrollLabel={t("analytics.extraction.trend")}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("common.date")}</TableHead>
                    <TableHead className="text-end">
                      {t("analytics.extraction.total")}
                    </TableHead>
                    <TableHead className="text-end">
                      {t("analytics.extraction.avgConfidence")}
                    </TableHead>
                    <TableHead className="text-end">
                      {t("analytics.extraction.completionRate")}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.trend.map((day) => (
                    <TableRow key={day.date}>
                      <TableCell className="font-mono text-muted-foreground">
                        {day.date}
                      </TableCell>
                      <TableCell className="text-end tabular-nums">
                        {day.count}
                      </TableCell>
                      <TableCell className="text-end tabular-nums">
                        <ConfidenceText
                          value={day.avgConfidence}
                          format={(n) => percentCompactFormatter.format(n)}
                          notMeasured={t("analytics.extraction.notMeasured")}
                          selfReported={t("analytics.extraction.selfReported")}
                        />
                      </TableCell>
                      <TableCell className="text-end tabular-nums">
                        {percentCompactFormatter.format(day.completeRate)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      </details>
    </div>
  );
}
