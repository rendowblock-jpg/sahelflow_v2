/**
 * @vitest-environment happy-dom
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  WorkbenchSummaryCurrencyValue,
  WorkbenchSummaryRibbon,
} from "@/components/system/workbench-summary-ribbon";

afterEach(cleanup);

const ROOT = resolve(process.cwd());
const read = (rel: string) =>
  readFileSync(resolve(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

describe("WorkbenchSummaryRibbon (Wave 2 Phase 2B)", () => {
  it("renders a labelled single-row summary ribbon with logical dividers and accessible figures", () => {
    const { container } = render(
      <WorkbenchSummaryRibbon
        label="Orders overview"
        items={[
          { id: "active", label: "Active Orders", value: 42, href: "/orders", active: true },
          { id: "pending", label: "Pending confirmation", value: 8, href: "/orders?status=pending", tone: "warning" },
          { id: "delivered", label: "Delivered Today", value: 14, href: "/orders?status=delivered", tone: "positive" },
          {
            id: "revenue",
            label: "Revenue delivered today",
            value: <WorkbenchSummaryCurrencyValue amount={184500} locale="en" />,
            href: "/analytics",
          },
        ]}
      />,
    );

    const region = container.querySelector("section[data-workbench-summary-ribbon=\"true\"]");
    expect(region).toBeTruthy();
    expect(region?.getAttribute("aria-label")).toBe("Orders overview");

    const items = [...container.querySelectorAll("[data-ribbon-item]")];
    expect(items).toHaveLength(4);
    expect(items[0]?.getAttribute("aria-current")).toBe("page");
    expect(items[0]?.getAttribute("data-active")).toBe("true");
    expect(items[1]?.getAttribute("href")).toBe("/orders?status=pending");
    expect(items[1]?.getAttribute("data-tone")).toBe("warning");
    expect(items[2]?.getAttribute("data-tone")).toBe("positive");

    // Logical RTL/LTR dividers only — never physical border-l/border-r or text-left/text-right.
    const html = container.innerHTML;
    expect(html).toContain("border-s");
    expect(html).not.toMatch(/\b(?:border-l|border-r|text-left|text-right|ml-|mr-|pl-|pr-)\b/);
    expect(html).not.toMatch(/text-\[(?:[0-9]|1[01])px\]/);
  });

  it("supports interactive client filter buttons with aria-pressed state", () => {
    const onToggle = vi.fn();
    render(
      <WorkbenchSummaryRibbon
        label="Products overview"
        items={[
          { id: "total", label: "Total", value: 120 },
          { id: "low-stock", label: "Low Stock", value: 3, tone: "warning", active: true, onClick: onToggle },
        ]}
      />,
    );

    const btn = screen.getByRole("button", { name: /Low Stock/i });
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("renders Arabic RTL currency with ONLY the number inside <bdi dir=\"ltr\"> and دج outside", () => {
    const { container } = render(
      <div dir="rtl">
        <WorkbenchSummaryRibbon
          label="نظرة عامة على الطلبات"
          items={[
            {
              id: "revenue",
              label: "إيرادات اليوم",
              value: <WorkbenchSummaryCurrencyValue amount={145100} locale="ar" />,
            },
            {
              id: "withheld",
              label: "إجمالي الإنفاق",
              value: <WorkbenchSummaryCurrencyValue amount={null} locale="ar" />,
            },
          ]}
        />
      </div>,
    );

    const bdi = container.querySelector("bdi[dir=\"ltr\"]");
    expect(bdi).toBeTruthy();
    expect(bdi?.textContent).toContain("145");
    expect(bdi?.textContent).not.toContain("دج");
    expect(container.textContent).toContain("دج");
    expect(container.textContent).toContain("—");
  });

  it("migrates all 5 operational workbenches to WorkbenchSummaryRibbon without removing decision-screen StatCards", () => {
    const operationalPages = [
      "src/app/(dashboard)/orders/page.tsx",
      "src/app/(dashboard)/deliveries/page.tsx",
      "src/app/(dashboard)/returns/page.tsx",
      "src/app/(dashboard)/products/page.tsx",
      "src/app/(dashboard)/customers/page.tsx",
    ];
    for (const rel of operationalPages) {
      const src = read(rel);
      expect(src, rel).toContain("WorkbenchSummaryRibbon");
      expect(src, rel).not.toContain("card-grid-4");
      expect(src, rel).not.toContain("<StatCard");
    }

    const systemIndex = read("src/components/system/index.ts");
    expect(systemIndex).toContain("WorkbenchSummaryRibbon");
  });
});
