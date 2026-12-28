import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BdiValue } from "@/components/ui/bdi-value";
import { BdiValue as SystemBdiValue } from "@/components/system";

describe("BdiValue LTR-isolated bidi primitive (UX-P0-02)", () => {
  it("renders a <bdi dir=\"ltr\"> element with bidi-data and tabular-nums by default", () => {
    const html = renderToStaticMarkup(createElement(BdiValue, null, "-143 000 دج"));
    expect(html).toContain("<bdi");
    expect(html).toContain(`dir="ltr"`);
    expect(html).toContain(`data-slot="bdi-value"`);
    expect(html).toContain("bidi-data");
    expect(html).toContain("tabular-nums");
    expect(html).toContain("-143 000 دج");
  });

  it("supports percentages, ranges, phone numbers, SKUs, and ROAS multipliers", () => {
    for (const sample of ["-100,0%", "25–35%", "+213 791 99 91 57", "BEAU-002", "16.32×"]) {
      const html = renderToStaticMarkup(createElement(BdiValue, null, sample));
      expect(html).toContain(`<bdi dir="ltr" data-slot="bdi-value"`);
      expect(html).toContain(sample);
    }
  });

  it("omits tabular-nums when tabular={false} and merges custom className", () => {
    const html = renderToStaticMarkup(
      createElement(BdiValue, { tabular: false, className: "font-mono text-xs" }, "ORD-0001"),
    );
    expect(html).toContain("bidi-data");
    expect(html).toContain("font-mono");
    expect(html).not.toContain("tabular-nums");
  });

  it("is re-exported from the canonical @/components/system barrel", () => {
    expect(SystemBdiValue).toBe(BdiValue);
  });
});
