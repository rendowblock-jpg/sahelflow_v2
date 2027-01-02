/**
 * @vitest-environment happy-dom
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import enLocale from "@/lib/i18n/locales/en.json";
import { aiReviewHasPendingApproval, aiReviewHasWork } from "@/components/ai/ai-review-evidence";
import { ExtractionAnalytics } from "@/components/analytics/extraction-analytics";
import {
  CustomerRiskCard,
  type CustomerRiskCardLabels,
} from "@/components/customers/customer-risk-card";

vi.mock("@/hooks/use-i18n", () => ({
  useI18n: () => {
    const dict = enLocale as Record<string, string>;
    return {
      locale: "en" as const,
      dir: "ltr" as const,
      t: (key: string, params?: Record<string, string | number>) => {
        let out = dict[key] ?? key;
        for (const [k, v] of Object.entries(params ?? {})) {
          out = out.replaceAll(`{{${k}}}`, String(v));
        }
        return out;
      },
    };
  },
}));

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

const LABELS: CustomerRiskCardLabels = {
  title: "Customer Risk",
  engineLabel: "Order risk engine (0-100)",
  engineScaleHint: "Low <= 30",
  engineLatestOrder: "Latest order",
  engineNoOrders: "No orders yet",
  engineUnavailable: "Unavailable",
  engineActionCaption: "Recommended action",
  engineMeterAria: (score) => `Engine score ${score}`,
  engineLevelLabel: (level) => level,
  engineActionLabel: (action) => action,
  signalsLabel: "Customer signals (0-10)",
  signalsDisclosureLabel: "Customer signal details",
  signalsScaleHint: "Fixed 0-10 scale",
  signalsNoScore: "No score",
  signalsMeterAria: (score) => `Signals ${score}`,
  signalsLevelLabel: (level) => level,
  disagreeNote: "Scales differ",
};

describe("Phase 2E Progressive Disclosure", () => {
  it("CustomerRiskCard shows authoritative 0-100 verdict upfront and tucks 0-10 signals into a collapsible disclosure", () => {
    const { container } = render(
      <CustomerRiskCard
        labels={LABELS}
        showEngine
        engineAssessment={{
          score: 72,
          level: "high",
          action: "call_first",
          confidence: 0.85,
          factors: [],
          ruleOverride: false,
          triggeredRules: [],
          assessedAt: "2027-01-01T10:00:00.000Z",
        }}
        engineOrder={{ id: "ord-1", orderNumber: "ORD-1001" }}
        engineThresholds={{ low: 30, medium: 60, high: 80 }}
        signalsScore={4}
      />,
    );

    expect(container.querySelector('[data-customer-risk-engine="0-100"]')).not.toBeNull();
    const disclosure = container.querySelector(
      'details[data-customer-risk-signals-disclosure="true"]',
    ) as HTMLDetailsElement | null;
    expect(disclosure).not.toBeNull();
    expect(disclosure?.open).toBe(false);
    expect(screen.getByText("Customer signal details")).toBeTruthy();
    expect(container.querySelector('[data-customer-risk-signals="0-10"]')).not.toBeNull();
  });

  it("CustomerRiskCard shows 0-10 signals directly when no engine verdict is available", () => {
    const { container } = render(
      <CustomerRiskCard
        labels={LABELS}
        showEngine={false}
        engineAssessment={null}
        engineOrder={null}
        engineThresholds={null}
        signalsScore={6}
      />,
    );

    expect(
      container.querySelector('details[data-customer-risk-signals-disclosure="true"]'),
    ).toBeNull();
    expect(container.querySelector('[data-customer-risk-signals="0-10"]')).not.toBeNull();
  });

  it("aiReviewHasPendingApproval stays false when no approvals are pending and turns true only for active approvals", () => {
    expect(
      aiReviewHasPendingApproval({ proposals: [], inbox: [] }),
    ).toBe(false);
    expect(
      aiReviewHasWork({
        proposals: [],
        inbox: [],
        inboxDecisions: [{} as never],
      } as never),
    ).toBe(false);
    expect(
      aiReviewHasPendingApproval({
        proposals: [{} as never],
        inbox: [],
      }),
    ).toBe(true);
    expect(
      aiReviewHasPendingApproval({
        proposals: [],
        inbox: [{} as never],
      }),
    ).toBe(true);
  });

  it("ExtractionAnalytics leads with merchant impact summary and tucks technical method/latency tables into a collapsible disclosure", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          total: 40,
          completionRate: 0.925,
          byMethod: [
            { method: "gemini", count: 30, avgConfidence: 0.94, avgLatencyMs: 620 },
            { method: "regex", count: 10, avgConfidence: 0.88, avgLatencyMs: 14 },
          ],
          trend: [
            { date: "2027-01-01", count: 40, avgConfidence: 0.92, completeRate: 0.925 },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const { container } = render(<ExtractionAnalytics />);

    await waitFor(() => {
      expect(
        container.querySelector('[data-extraction-merchant-summary="true"]'),
      ).not.toBeNull();
    });

    expect(screen.getByText("Estimated time saved")).toBeTruthy();
    const techDisclosure = container.querySelector(
      'details[data-extraction-technical-disclosure="true"]',
    ) as HTMLDetailsElement | null;
    expect(techDisclosure).not.toBeNull();
    expect(techDisclosure?.open).toBe(false);
    expect(screen.getByText("Technical performance details")).toBeTruthy();
  });
});
