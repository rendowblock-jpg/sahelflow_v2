/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enLocale from "@/lib/i18n/locales/en.json";

const mockRefresh = vi.fn();
const mockOpenBatchA6 = vi.fn();
const mockMutatePrefix = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh, push: vi.fn() }),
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

vi.mock("@/lib/delivery/print-batch-labels-client", () => ({
  openBatchA6PrintSheet: (...args: unknown[]) => mockOpenBatchA6(...args),
}));

vi.mock("@/lib/swr/mutate", () => ({
  mutatePrefix: (...args: unknown[]) => mockMutatePrefix(...args),
}));

vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

import { DeliveryQuickInspector } from "@/components/deliveries/delivery-quick-inspector";

beforeEach(() => {
  mockRefresh.mockReset();
  mockOpenBatchA6.mockReset().mockResolvedValue({ ok: true });
  mockMutatePrefix.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

describe("DeliveryQuickInspector (Wave 2 Phase 2D)", () => {
  it("renders tracking timeline, parent order link, sync button, and 1-click Reprint A6", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const onSynced = vi.fn();

    render(
      <DeliveryQuickInspector
        open
        onOpenChange={() => undefined}
        locale="en"
        access={{ contact: true, financials: true, manage: true }}
        onSynced={onSynced}
        delivery={{
          id: "del-1",
          orderId: "ord-1",
          provider: "yalidine",
          trackingNumber: "YAL-998877",
          cost: 600,
          status: "in_transit",
          estimatedDelivery: null,
          createdAt: "2027-01-01T10:00:00.000Z",
          updatedAt: "2027-01-01T10:05:00.000Z",
          order: {
            id: "ord-1",
            orderNumber: "ORD-1001",
            wilaya: "16",
            customer: { name: "Karim Benali", phone: "0550123456" },
          },
        }}
      />,
    );

    expect(screen.getByText("YAL-998877")).toBeTruthy();
    expect(screen.getByText("ORD-1001")).toBeTruthy();
    expect(screen.getByText("Karim Benali")).toBeTruthy();
    expect(screen.getByTestId("inspector-open-full-page").getAttribute("href")).toBe(
      "/deliveries/del-1",
    );

    fireEvent.click(screen.getByTestId("delivery-inspector-reprint-a6"));
    await waitFor(() => {
      expect(mockOpenBatchA6).toHaveBeenCalledWith(["del-1"]);
    });

    fireEvent.click(screen.getByTestId("delivery-inspector-sync"));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/delivery/sync",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ deliveryId: "del-1" }),
        }),
      );
      expect(onSynced).toHaveBeenCalledTimes(1);
    });
  });
});
