/**
 * @vitest-environment happy-dom
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import arLocale from "@/lib/i18n/locales/ar.json";
import enLocale from "@/lib/i18n/locales/en.json";

let mockLocale: "en" | "ar" = "en";

vi.mock("@/hooks/use-i18n", () => ({
  useI18n: () => {
    const dict = (mockLocale === "ar" ? arLocale : enLocale) as Record<string, string>;
    return {
      locale: mockLocale,
      dir: mockLocale === "ar" ? "rtl" : "ltr",
      t: (key: string) => dict[key] ?? key,
    };
  },
}));

import { EntityInspector } from "@/components/entities/entity-context";

afterEach(() => {
  mockLocale = "en";
  cleanup();
});

const ROOT = resolve(process.cwd());
const read = (rel: string) =>
  readFileSync(resolve(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

describe("EntityInspector 480px Quick-Action Drawer (Wave 2 Phase 2D)", () => {
  it("renders a 480px end-edge slide-over drawer with J/K stepping and full-page link", () => {
    const onPrev = vi.fn();
    const onNext = vi.fn();

    render(
      <EntityInspector
        open
        onOpenChange={() => undefined}
        title="ORD-2027-0142"
        description="Algiers"
        fullHref="/orders/ord-142"
        stepping={{
          currentIndex: 1,
          total: 5,
          onPrevious: onPrev,
          onNext: onNext,
        }}
      >
        <div>
          <input aria-label="Search note" />
        </div>
      </EntityInspector>,
    );

    const drawer = screen.getByTestId("entity-inspector-drawer");
    expect(drawer.getAttribute("data-sheet-side")).toBe("end");
    expect(drawer.getAttribute("data-sheet-physical-side")).toBe("right");
    expect(drawer.className).toContain("sm:max-w-[30rem]");

    const fullLink = screen.getByTestId("inspector-open-full-page");
    expect(fullLink.getAttribute("href")).toBe("/orders/ord-142");
    expect(fullLink.textContent).toContain("Open full page");

    // Header stepping buttons + keyboard J/K shortcuts
    fireEvent.click(screen.getByTestId("inspector-step-next"));
    expect(onNext).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("inspector-step-prev"));
    expect(onPrev).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: "j" });
    expect(onNext).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(window, { key: "k" });
    expect(onPrev).toHaveBeenCalledTimes(2);

    // Must ignore J/K while typing inside an editable input
    const input = screen.getByLabelText("Search note");
    fireEvent.keyDown(input, { key: "j" });
    fireEvent.keyDown(input, { key: "k" });
    expect(onNext).toHaveBeenCalledTimes(2);
    expect(onPrev).toHaveBeenCalledTimes(2);
  });

  it("opens on the logical end edge (left) with Arabic full-page label in RTL", () => {
    mockLocale = "ar";

    render(
      <EntityInspector
        open
        onOpenChange={() => undefined}
        title="ORD-2027-0142"
        fullHref="/orders/ord-142"
      >
        <p>تفاصيل الطلب</p>
      </EntityInspector>,
    );

    const drawer = screen.getByTestId("entity-inspector-drawer");
    expect(drawer.getAttribute("data-sheet-side")).toBe("end");
    expect(drawer.getAttribute("data-sheet-physical-side")).toBe("left");

    const fullLink = screen.getByTestId("inspector-open-full-page");
    expect(fullLink.textContent).toContain("فتح الصفحة الكاملة");
  });

  it("wires Quick-Inspector Drawers across all 4 COD workbenches while preserving Phase 5 DataTable rules", () => {
    const dataTable = read("src/components/data-table/data-table.tsx");
    expect(dataTable).not.toContain("tabIndex={onRowClick");
    expect(dataTable).not.toContain('event.key === "Enter"');

    expect(read("src/components/orders/orders-data-table.tsx")).toContain("OrderQuickInspector");
    expect(read("src/components/orders/confirmation-queue-table.tsx")).toContain("OrderQuickInspector");
    expect(read("src/components/deliveries/deliveries-data-table.tsx")).toContain("DeliveryQuickInspector");
    expect(read("src/components/returns/returns-data-table.tsx")).toContain("ReturnQuickInspector");
  });
});
