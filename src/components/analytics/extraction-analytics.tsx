"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Loader2,
  TrendingUp,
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

function formatExtractionMethod(method: string, locale: string): string {
  const key = method.trim().toLowerCase();
  const labels: Record<string, { ar: string; fr: string; en: string }> = {
    regex: { ar: "قواعد ذكية (Regex)", fr: "Règles (Regex)", en: "Pattern rules (Regex)" },
    gemini: { ar: "Gemini", fr: "Gemini", en: "Gemini" },
    groq: { ar: "Groq", fr: "Groq", en: "Groq" },
    openai: { ar: "ChatGPT", fr: "ChatGPT", en: "ChatGPT" },
    hybrid: { ar: "هجين (قواعد + ذكاء اصطناعي)", fr: "Hybride", en: "Hybrid" },
    manual: { ar: "يدوي", fr: "Manuel", en: "Manual" },
    fallback: { ar: "احتياطي", fr: "Secours", en: "Fallback" },
    none: { ar: "بدون استخراج", fr: "Aucune", en: "None" },
  };
  const entry = labels[key];
  if (!entry) return method;
  return locale === "ar" ? entry.ar : locale === "fr" ? entry.fr : entry.en;
}

/** A confidence number is shown only when it was measured; a model's own claim is labelled. */
function ConfidenceText({ value, basis, format, notMeasured, selfReported }: {
  value: number | null | undefined;
  basis?: string;
  format: (n: number) => string;
  notMeasured: string;
  selfReported: string;
}) {
  const shown = confidenceDisplay(value, basis);
  if (shown.kind === "none") return <span className="text-muted-foreground">{notMeasured}</span>;
  return (
    <span>
      {format(shown.value)}
      {shown.selfReported ? <span className="ms-1 text-xs text-muted-foreground">({selfReported})</span> : null}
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
  // Locale-owned number formatting (Intl, never .toFixed — the locale decimal
  // separator and Eastern Arabic digits must follow the active language).
  const localeTag =
    intlLocale(locale);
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
        if (caught instanceof DOMException && caught.name === "AbortError") return;
        setError(caught instanceof Error ? localizeServerMessage(caught.message) : t("error.requestFailed"));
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

  return (
    <div className="space-y-6">
      <div className="card-grid-3">
        <StatCard
          label={t("analytics.extraction.total")}
          value={integerFormatter.format(data.total)}
          icon={<Zap />}
        />
        <StatCard
          label={t("analytics.extraction.completionRate")}
          value={percentFormatter.format(data.completionRate)}
          icon={<CheckCircle2 />}
        />
        <StatCard
          label={t("analytics.extraction.methods")}
          value={integerFormatter.format(data.byMethod.length)}
          icon={<TrendingUp />}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("analytics.extraction.byMethod")}</CardTitle>
        </CardHeader>
        <CardContent>
          <Table scrollLabel={t("analytics.extraction.byMethod")}>
            <TableHeader>
              <TableRow>
                <TableHead>{t("analytics.extraction.methods")}</TableHead>
                <TableHead className="text-end">{t("analytics.extraction.total")}</TableHead>
                <TableHead className="text-end">{t("analytics.extraction.avgConfidence")}</TableHead>
                <TableHead className="text-end">
                  {locale === "ar" ? "المدة (مللي ثانية)" : locale === "fr" ? "Latence (ms)" : "Latency (ms)"}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.byMethod.map((method) => (
                <TableRow key={method.method}>
                  <TableCell className="font-medium">
                    {formatExtractionMethod(method.method, locale)}
                  </TableCell>
                  <TableCell className="text-end tabular-nums">{method.count}</TableCell>
                  <TableCell className="text-end tabular-nums">
                    <ConfidenceText value={method.avgConfidence} basis={method.confidenceBasis} format={(n) => percentCompactFormatter.format(n)} notMeasured={t("analytics.extraction.notMeasured")} selfReported={t("analytics.extraction.selfReported")} />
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
          <CardTitle className="text-base">{t("analytics.extraction.trend")}</CardTitle>
        </CardHeader>
        <CardContent>
          <Table scrollLabel={t("analytics.extraction.trend")}>
            <TableHeader>
              <TableRow>
                <TableHead>{t("common.date")}</TableHead>
                <TableHead className="text-end">{t("analytics.extraction.total")}</TableHead>
                <TableHead className="text-end">{t("analytics.extraction.avgConfidence")}</TableHead>
                <TableHead className="text-end">{t("analytics.extraction.completionRate")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.trend.map((day) => (
                <TableRow key={day.date}>
                  <TableCell className="font-mono text-muted-foreground">{day.date}</TableCell>
                  <TableCell className="text-end tabular-nums">{day.count}</TableCell>
                  <TableCell className="text-end tabular-nums">
                    <ConfidenceText value={day.avgConfidence} format={(n) => percentCompactFormatter.format(n)} notMeasured={t("analytics.extraction.notMeasured")} selfReported={t("analytics.extraction.selfReported")} />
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
  );
}
