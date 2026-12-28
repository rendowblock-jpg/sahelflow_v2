import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BrandLogo } from "@/components/brand/brand-icons";
import { deliveryStatusBadgeVariant } from "@/lib/shared/status-colors";

const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));

function readRepoFile(relativePath: string): string {
  return readFileSync(join(repoRoot, relativePath), "utf8");
}

describe("Slice 1 foundation contracts: brand SVGs, RTL flip, currency hygiene & status badges", () => {
  it("normalizes every SVG in public/integrations/ to a single clean root with explicit viewBox, width, height, and zero <style> tags (UX-P0-01)", () => {
    const integrationsDir = join(repoRoot, "public", "integrations");
    const svgFiles = readdirSync(integrationsDir).filter((name) => name.endsWith(".svg"));
    expect(svgFiles.length).toBeGreaterThanOrEqual(10);
    expect(svgFiles).toContain("youcan.svg");
    expect(svgFiles).toContain("meta.svg");

    for (const file of svgFiles) {
      const content = readFileSync(join(integrationsDir, file), "utf8");
      const svgOpenTags = content.match(/<svg[\s>]/gi) ?? [];
      const rootTag = content.match(/<svg[^>]*>/i)?.[0] ?? "";

      expect(svgOpenTags.length, `${file} must have exactly one <svg> root (no nested <svg>)`).toBe(1);
      expect(/<style[\s>]/i.test(content), `${file} must not contain <style> tags`).toBe(false);
      expect(/\bviewBox\s*=\s*"[^"]+"/i.test(rootTag), `${file} must define viewBox`).toBe(true);
      expect(/\bwidth\s*=\s*"\d+"/i.test(rootTag), `${file} must define explicit width`).toBe(true);
      expect(/\bheight\s*=\s*"\d+"/i.test(rootTag), `${file} must define explicit height`).toBe(true);
    }
  });

  it("renders BrandLogo <img> with explicit dimensions and size-full object-contain (UX-P0-01)", () => {
    for (const id of ["youcan", "meta", "shopify", "woocommerce", "whatsapp", "gemini", "yalidine", "maystro", "zrexpress", "ecotrack", "google_sheets"]) {
      const html = renderToStaticMarkup(createElement(BrandLogo, { id }));
      expect(html, `BrandLogo("${id}") renders an <img>`).toContain("<img");
      expect(html, `BrandLogo("${id}") sets size-full object-contain`).toContain("size-full object-contain");
      expect(html, `BrandLogo("${id}") sets explicit width`).toContain(`width="48"`);
      expect(html, `BrandLogo("${id}") sets explicit height`).toContain(`height="48"`);
    }
  });

  it("keeps .icon-rtl-flip direction-aware via :dir(rtl)/:dir(ltr) so back arrows point right in RTL and LTR islands never mis-flip (UX-P0-03)", () => {
    const globalsCss = readRepoFile("src/app/globals.css");
    const arabicCss = readRepoFile("src/app/arabic-system.css");

    expect(globalsCss).toContain(".icon-rtl-flip:dir(rtl)");
    expect(globalsCss).toContain(".icon-rtl-flip:dir(ltr)");
    expect(arabicCss).toContain(":is(.icon-rtl-flip):dir(rtl)");
    expect(arabicCss).toContain(":is(.icon-rtl-flip):dir(ltr)");
    expect(arabicCss).toContain("transform: scaleX(-1);");
    expect(arabicCss).toContain("transform: none;");
    expect(arabicCss).not.toMatch(/^html\[dir="rtl"\]\s+\.icon-rtl-flip/m);
  });

  it("retires DollarSign ($) icons from Algerian Dinar (دج) navigation and KPI surfaces", () => {
    for (const file of [
      "src/components/layout/navigation.ts",
      "src/app/(dashboard)/products/page.tsx",
      "src/components/accounting/canonical-cod-dashboard.tsx",
      "src/components/analytics/analytics-view.tsx",
    ]) {
      const content = readRepoFile(file);
      expect(content, `${file} must not import or render DollarSign/CircleDollarSign`).not.toMatch(/\b(Circle)?DollarSign\b/);
    }
  });

  it("maps courier delivery statuses to canonical semantic badge variants matching DeliveryStatusBadge (UX-P1-02)", () => {
    expect(deliveryStatusBadgeVariant("pending")).toBe("warning");
    expect(deliveryStatusBadgeVariant("delivered")).toBe("success");
    expect(deliveryStatusBadgeVariant("returned")).toBe("danger");
    expect(deliveryStatusBadgeVariant("refused")).toBe("danger");
    expect(deliveryStatusBadgeVariant("failed")).toBe("danger");
    for (const inFlight of ["created", "picked_up", "in_transit", "at_hub", "out_for_delivery"]) {
      expect(deliveryStatusBadgeVariant(inFlight)).toBe("primary");
    }
  });
});
