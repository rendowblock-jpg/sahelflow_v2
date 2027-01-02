import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  DEMO_PRODUCT_IMAGE_BY_ID,
  DEMO_PRODUCT_IMAGE_BY_SKU,
  DEMO_PRODUCT_VISUAL_PATHS,
  resolveDemoProductImage,
  serializeDemoProductImages,
} from "@/lib/demo/demo-product-visuals";

const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));
const MAX_TOTAL_BYTES = 250 * 1024;

describe("Demo product visual pack contract (Wave 2 Phase 2E)", () => {
  it("ships 12 offline-safe local studio SVGs under public/demo-products/ totaling < 250 KB", () => {
    expect(DEMO_PRODUCT_VISUAL_PATHS.length).toBeGreaterThanOrEqual(8);
    expect(DEMO_PRODUCT_VISUAL_PATHS.length).toBeLessThanOrEqual(12);

    let totalBytes = 0;
    for (const webPath of DEMO_PRODUCT_VISUAL_PATHS) {
      expect(webPath.startsWith("/demo-products/")).toBe(true);
      expect(webPath.endsWith(".svg")).toBe(true);

      const diskPath = join(repoRoot, "public", webPath);
      expect(existsSync(diskPath), `Missing demo product asset: ${webPath}`).toBe(true);

      const size = statSync(diskPath).size;
      expect(size).toBeGreaterThan(200);
      totalBytes += size;

      const svg = readFileSync(diskPath, "utf8");
      const svgOpenTags = svg.match(/<svg[\s>]/gi) ?? [];
      const rootTag = svg.match(/<svg[^>]*>/i)?.[0] ?? "";
      expect(svgOpenTags.length, `${webPath} must have exactly one <svg> root`).toBe(1);
      expect(/<style[\s>]/i.test(svg), `${webPath} must not contain <style>`).toBe(false);
      expect(/https?:\/\//i.test(svg.replace("http://www.w3.org/2000/svg", "")), `${webPath} must have no external URLs`).toBe(false);
      expect(/\bviewBox\s*=\s*"[^"]+"/i.test(rootTag)).toBe(true);
      expect(/\bwidth\s*=\s*"\d+"/i.test(rootTag)).toBe(true);
      expect(/\bheight\s*=\s*"\d+"/i.test(rootTag)).toBe(true);
    }

    expect(totalBytes).toBeLessThan(MAX_TOTAL_BYTES);
  });

  it("maps every Algerian demo product ID (01..16) and seed SKU to a valid local studio visual", () => {
    for (let i = 1; i <= 16; i += 1) {
      const id = `demo-product-${String(i).padStart(2, "0")}`;
      const resolved = DEMO_PRODUCT_IMAGE_BY_ID[id];
      expect(resolved, `Missing mapping for ${id}`).toBeTruthy();
      expect(DEMO_PRODUCT_VISUAL_PATHS).toContain(resolved);
      expect(JSON.parse(serializeDemoProductImages(id))).toEqual([resolved]);
    }

    for (const [sku, asset] of Object.entries(DEMO_PRODUCT_IMAGE_BY_SKU)) {
      expect(DEMO_PRODUCT_VISUAL_PATHS, `Invalid asset for SKU ${sku}`).toContain(asset);
      expect(resolveDemoProductImage(sku)).toBe(asset);
    }
  });
});
