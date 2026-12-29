/**
 * @vitest-environment happy-dom
 */
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StatCard } from "@/components/shared/stat-card";
import { TooltipProvider } from "@/components/ui/tooltip";

const state = vi.hoisted(() => ({ locale: "ar" as "ar" | "en" | "fr" }));

vi.mock("@/hooks/use-i18n", () => ({
  useI18n: () => ({
    locale: state.locale,
    t: (key: string) => key,
    dir: state.locale === "ar" ? "rtl" : "ltr",
  }),
}));

afterEach(cleanup);

describe("StatCard RTL hygiene (UX-P0-02)", () => {
  it("strips hidden RTL marks from negative percentage trend badges so minus stays on the left", () => {
    state.locale = "ar";
    const { container } = render(
      <TooltipProvider>
        <StatCard label="الإيرادات" value="0 دج" icon={<span aria-hidden="true" />} trend={-100} />
      </TooltipProvider>,
    );
    const bdi = container.querySelector('[data-stat-trend-row="true"] bdi[dir="ltr"]');
    expect(bdi).not.toBeNull();
    expect(bdi?.textContent).not.toMatch(/[\u200E\u200F\u061C]/);
    expect(bdi?.textContent).toMatch(/^-/);
  });

  it("renders Arabic sparkline date range right-to-left with ← and without outer dir=ltr", () => {
    state.locale = "ar";
    const { container } = render(
      <TooltipProvider>
        <StatCard
          label="الطلبات"
          value={12}
          icon={<span aria-hidden="true" />}
          spark={[
            { value: 4, date: "2026-12-22" },
            { value: 12, date: "2026-12-29" },
          ]}
          sparkContext="آخر 7 أيام"
        />
      </TooltipProvider>,
    );
    const axis = container.querySelector('[data-stat-sparkline-direction="oldest-to-latest"]');
    expect(axis).not.toBeNull();
    expect(axis?.getAttribute("dir")).toBeNull();
    expect(axis?.textContent).toContain("←");
    expect(axis?.textContent).not.toContain("→");
  });

  it("keeps LTR dir and → arrow in French/English sparklines", () => {
    state.locale = "fr";
    const { container } = render(
      <TooltipProvider>
        <StatCard
          label="Commandes"
          value={12}
          icon={<span aria-hidden="true" />}
          spark={[
            { value: 4, date: "2026-12-22" },
            { value: 12, date: "2026-12-29" },
          ]}
          sparkContext="7 derniers jours"
        />
      </TooltipProvider>,
    );
    const axis = container.querySelector('[data-stat-sparkline-direction="oldest-to-latest"]');
    expect(axis?.getAttribute("dir")).toBe("ltr");
    expect(axis?.textContent).toContain("→");
  });
});
