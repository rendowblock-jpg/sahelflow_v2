/**
 * @vitest-environment happy-dom
 */
/**
 * Orders page KPI StatCards: consistent individual rounded-surface cards matching
 * Dashboard, Confirmation Queue, Storefronts, Products, and Delivery — passive
 * (tabs below own selection), clickable links, tabular digits, RTL-safe, visible focus ring.
 */
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { OrdersKpiItem, OrdersKpiStrip } from "@/components/orders/orders-kpi-strip";

afterEach(cleanup);

function mount(revenue: string = "184 000 DA") {
  return render(
    <OrdersKpiStrip label="Orders overview">
      <OrdersKpiItem label="Active orders" value={2379} href="/orders" />
      <OrdersKpiItem label="Delivered today" value={0} href="/orders?status=delivered" />
      <OrdersKpiItem label="Revenue delivered today" value={revenue} href="/analytics" />
    </OrdersKpiStrip>,
  );
}

describe("OrdersKpiStrip", () => {
  it("is one labelled region holding three StatCard links, each with its label and its figure", () => {
    const { container } = mount();
    const region = container.querySelector("section[data-orders-kpi-strip]");
    expect(region, "the strip").toBeTruthy();
    expect(region?.getAttribute("aria-label")).toBe("Orders overview");
    const items = [...container.querySelectorAll("a[data-orders-kpi-item]")];
    expect(items.map((item) => item.getAttribute("href"))).toEqual([
      "/orders",
      "/orders?status=delivered",
      "/analytics",
    ]);
    expect(items.map((item) => item.textContent)).toEqual([
      "Active orders2379",
      "Delivered today0",
      "Revenue delivered today184 000 DA",
    ]);
  });

  it("is passive: no selected tint and no accent colour (the tabs below carry the selection)", () => {
    const { container } = mount();
    const html = container.innerHTML;
    expect(html).not.toContain("data-selected");
    expect(html).not.toMatch(/(?:bg|border|text|ring)-primary/);
  });

  it("renders three consistent individual StatCard surfaces in a responsive 3-column grid", () => {
    const { container } = mount();
    const region = container.querySelector("section[data-orders-kpi-strip]") as HTMLElement;
    expect(region.className).toMatch(/\bgrid\b/);
    expect(region.className).toMatch(/\bsm:grid-cols-3\b/);
    for (const item of container.querySelectorAll("a[data-orders-kpi-item]")) {
      expect(item.className).toMatch(/\brounded-surface\b/);
      expect(item.className).toMatch(/\bborder\b/);
      expect(item.className).toMatch(/\bbg-card\b/);
      expect(item.getAttribute("data-slot")).toBe("operational-metric");
    }
  });

  it("makes the figure the largest text of its card (tabular digits), the label small and muted", () => {
    const { container } = mount();
    const item = container.querySelector("a[data-orders-kpi-item]") as HTMLElement;
    const figure = item.querySelector("[data-orders-kpi-figure]") as HTMLElement;
    const label = item.querySelector("[data-orders-kpi-label]") as HTMLElement;
    expect(figure.textContent).toBe("2379");
    expect(figure.className).toMatch(/\btabular-nums\b/);
    expect(figure.className).toMatch(/\btext-2xl\b/);
    expect(figure.className).toMatch(/\bfont-semibold\b/);
    expect(label.className).toMatch(/\btext-xs\b/);
    expect(label.className).toMatch(/\btext-muted-foreground\b/);
    expect(container.innerHTML).not.toMatch(/text-\[(?:[0-9]|1[01])px\]/);
  });

  it("shows a visible keyboard focus ring on each card", () => {
    const { container } = mount();
    for (const item of container.querySelectorAll("a[data-orders-kpi-item]")) {
      expect(item.className).toMatch(/\bfocus-visible:ring-2\b/);
      expect(item.className).toMatch(/\boutline-none\b/);
    }
  });

  it("a withheld figure is a dash, and its label stays", () => {
    const { container } = mount("—");
    const last = container.querySelectorAll("a[data-orders-kpi-item]")[2] as HTMLElement;
    expect(last.textContent).toBe("Revenue delivered today—");
  });
});
