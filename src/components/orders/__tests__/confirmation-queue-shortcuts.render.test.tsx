/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ConfirmationQueueTable } from "@/components/orders/confirmation-queue-table";
import type { ConfirmationQueueItem, ConfirmationQueueResponse } from "@/types/workbench";
import { mountList, stubFetch } from "./list-state-harness";

const routerPush = vi.fn();

vi.mock("@/hooks/use-mobile", () => ({ useMobile: () => false }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPush, refresh: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/orders/confirmation-queue",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/toast", () => {
  const toast = { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn(), message: vi.fn(), dismiss: vi.fn() };
  return { toast, showToast: toast };
});
vi.mock("@/hooks/use-i18n", () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) => (params ? `${key}|${JSON.stringify(params)}` : key),
    locale: "en",
    dir: "ltr",
  }),
}));
vi.mock("@/hooks/use-online-status", () => ({ useOnlineStatus: () => true }));

const item = (id: string, number: string, name: string): ConfirmationQueueItem => ({
  id,
  orderNumber: number,
  version: 1,
  ageMinutes: 20,
  isStale: false,
  ageLabel: "20m",
  mutationAuthority: "legacy_compatibility",
  canUpdate: true,
  customerName: name,
  phone: "0555123456",
  wilaya: "16",
  totalPrice: 3500,
});

const fallback: ConfirmationQueueResponse = {
  queue: [item("ord-1", "ORD-0001", "Amine"), item("ord-2", "ORD-0002", "Yasmine")],
  fieldAccess: { contact: true, financials: true },
  total: 2,
  staleCount: 0,
  totalValue: 7000,
  hasNextPage: false,
  page: 1,
  pageSize: 25,
};

beforeEach(() => {
  routerPush.mockReset();
  stubFetch(() => ({ status: 200, body: fallback }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ConfirmationQueueTable keyboard triage shortcuts", () => {
  it("moves focused row with J/K, opens detail with Enter, and opens reject popover with R", async () => {
    const { container } = mountList(<ConfirmationQueueTable fallback={fallback} locale="en" />);
    expect(screen.getByTestId("confirmation-queue-shortcuts")).toBeInTheDocument();

    // First J focuses row 0 (ORD-0001)
    fireEvent.keyDown(window, { key: "j" });
    await waitFor(() => {
      const focused = container.querySelector('tr[data-keyboard-focused="true"]');
      expect(focused?.textContent).toContain("ORD-0001");
    });

    // Second J moves focus to row 1 (ORD-0002)
    fireEvent.keyDown(window, { key: "j" });
    await waitFor(() => {
      const focused = container.querySelector('tr[data-keyboard-focused="true"]');
      expect(focused?.textContent).toContain("ORD-0002");
    });

    // K moves focus back to row 0 (ORD-0001)
    fireEvent.keyDown(window, { key: "k" });
    await waitFor(() => {
      const focused = container.querySelector('tr[data-keyboard-focused="true"]');
      expect(focused?.textContent).toContain("ORD-0001");
    });

    // Enter navigates to focused order detail
    fireEvent.keyDown(window, { key: "Enter" });
    expect(routerPush).toHaveBeenCalledWith("/orders/ord-1");

    // R opens the reject popover for the focused row
    fireEvent.keyDown(window, { key: "r" });
    expect(await screen.findByTestId("queue-reject-form")).toBeInTheDocument();
  });

  it("ignores shortcuts when focus is inside an input element", () => {
    mountList(
      <div>
        <input data-testid="search-input" />
        <ConfirmationQueueTable fallback={fallback} locale="en" />
      </div>,
    );
    const input = screen.getByTestId("search-input");
    fireEvent.keyDown(input, { key: "j" });
    fireEvent.keyDown(input, { key: "r" });
    expect(screen.queryByTestId("queue-reject-form")).toBeNull();
  });
});
