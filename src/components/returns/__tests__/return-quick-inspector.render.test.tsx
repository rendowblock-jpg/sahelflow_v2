/**
 * @vitest-environment happy-dom
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import enLocale from "@/lib/i18n/locales/en.json";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

vi.mock("@/hooks/use-i18n", () => ({
  useI18n: () => {
    const dict = enLocale as Record<string, string>;
    return {
      locale: "en" as const,
      dir: "ltr" as const,
      t: (key: string) => dict[key] ?? key,
    };
  },
}));

vi.mock("@/components/orders/offline-write-gate", () => ({
  useOfflineWrites: () => ({ offline: false, reason: undefined }),
}));

vi.mock("@/lib/swr/mutate", () => ({
  mutatePrefix: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

import { ReturnQuickInspector } from "@/components/returns/return-quick-inspector";

afterEach(cleanup);

describe("ReturnQuickInspector (Wave 2 Phase 2D)", () => {
  it("renders reason, customer/order summary, and inline ReturnDetailActions", () => {
    render(
      <ReturnQuickInspector
        open
        onOpenChange={() => undefined}
        locale="en"
        access={{ contact: true, financials: true, manage: true }}
        entry={{
          id: "ret-1",
          orderId: "ord-55",
          reason: "Wrong size delivered",
          status: "requested",
          type: "exchange",
          notes: "Customer requested size L",
          createdAt: "2027-01-01T12:00:00.000Z",
          order: {
            id: "ord-55",
            orderNumber: "ORD-0055",
            status: "delivered",
            customer: { name: "Nadia Mansouri" },
          },
        }}
      />,
    );

    expect(screen.getAllByText("ORD-0055").length).toBeGreaterThan(0);
    expect(screen.getByText("Nadia Mansouri")).toBeTruthy();
    expect(screen.getByText("Wrong size delivered")).toBeTruthy();
    expect(screen.getByText("Customer requested size L")).toBeTruthy();
    expect(screen.getByTestId("return-detail-actions")).toBeTruthy();
    expect(screen.getByTestId("inspector-open-full-page").getAttribute("href")).toBe(
      "/returns/ret-1",
    );
  });
});
