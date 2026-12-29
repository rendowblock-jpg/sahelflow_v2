/**
 * @vitest-environment happy-dom
 */

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KpiDrillDownLink } from "@/components/analytics/kpi-drill-down-link";
import { ConversationStatusBadge } from "@/components/inbox/conversation-status-badge";

vi.mock("@/hooks/use-i18n", () => ({
  useI18n: () => ({
    locale: "ar",
    dir: "rtl",
    t: (key: string) => (key === "inbox.convStatus.open" ? "مفتوح" : key),
  }),
}));

afterEach(cleanup);

describe("Slice 4 UX Polish regression contracts", () => {
  it("renders the inbox status chevron inside the status pill border (UX-P0-03)", () => {
    const { container } = render(
      <ConversationStatusBadge
        status="open"
        trailing={<span data-testid="status-chevron" aria-hidden="true">v</span>}
      />,
    );
    const badge = container.querySelector('[data-slot="badge"]');
    expect(badge).not.toBeNull();
    expect(badge?.textContent).toContain("مفتوح");
    expect(badge?.querySelector('[data-testid="status-chevron"]')).not.toBeNull();
  });

  it("renders KpiDrillDownLink with visible label text instead of an orphaned arrow (UX-P0-13)", () => {
    render(<KpiDrillDownLink href="/orders?status=returned" label="عرض المرتجعات" />);
    const link = screen.getByRole("link", { name: "عرض المرتجعات" });
    expect(link.getAttribute("href")).toBe("/orders?status=returned");
    expect(link.textContent).toContain("عرض المرتجعات");
  });
});
