/**
 * Offline-safe local demo product visual pack (Wave 2 — Phase 2E).
 *
 * Every asset lives under `public/demo-products/` as a lightweight static SVG
 * served same-origin (CSP `img-src 'self'`, zero external network requests).
 */
export const DEMO_PRODUCT_VISUAL_PATHS = [
  "/demo-products/earbuds.svg",
  "/demo-products/smartwatch.svg",
  "/demo-products/powerbank.svg",
  "/demo-products/thermal-printer.svg",
  "/demo-products/lamp.svg",
  "/demo-products/oud-perfume.svg",
  "/demo-products/beard-oil.svg",
  "/demo-products/prayer-rug.svg",
  "/demo-products/tea-set.svg",
  "/demo-products/sneakers.svg",
  "/demo-products/handbag.svg",
  "/demo-products/kitchen-chopper.svg",
] as const;

export type DemoProductVisualPath = (typeof DEMO_PRODUCT_VISUAL_PATHS)[number];

/** Canonical mapping for the 16 in-app Algerian demo products (`algerian-demo.ts`). */
export const DEMO_PRODUCT_IMAGE_BY_ID: Record<string, DemoProductVisualPath> = {
  "demo-product-01": "/demo-products/thermal-printer.svg",
  "demo-product-02": "/demo-products/lamp.svg",
  "demo-product-03": "/demo-products/earbuds.svg",
  "demo-product-04": "/demo-products/powerbank.svg",
  "demo-product-05": "/demo-products/kitchen-chopper.svg",
  "demo-product-06": "/demo-products/tea-set.svg",
  "demo-product-07": "/demo-products/kitchen-chopper.svg",
  "demo-product-08": "/demo-products/lamp.svg",
  "demo-product-09": "/demo-products/handbag.svg",
  "demo-product-10": "/demo-products/handbag.svg",
  "demo-product-11": "/demo-products/oud-perfume.svg",
  "demo-product-12": "/demo-products/beard-oil.svg",
  "demo-product-13": "/demo-products/lamp.svg",
  "demo-product-14": "/demo-products/handbag.svg",
  "demo-product-15": "/demo-products/oud-perfume.svg",
  "demo-product-16": "/demo-products/prayer-rug.svg",
};

/** Canonical mapping by SKU for both `algerian-demo.ts` and `scripts/seed-rich.ts`. */
export const DEMO_PRODUCT_IMAGE_BY_SKU: Record<string, DemoProductVisualPath> = {
  // algerian-demo.ts SKUs
  "DZ-ELEC-001": "/demo-products/thermal-printer.svg",
  "DZ-ELEC-002": "/demo-products/lamp.svg",
  "DZ-ELEC-003": "/demo-products/earbuds.svg",
  "DZ-ELEC-004": "/demo-products/powerbank.svg",
  "DZ-HOME-001": "/demo-products/kitchen-chopper.svg",
  "DZ-HOME-002": "/demo-products/tea-set.svg",
  "DZ-HOME-003": "/demo-products/kitchen-chopper.svg",
  "DZ-HOME-004": "/demo-products/lamp.svg",
  "DZ-MODE-001": "/demo-products/handbag.svg",
  "DZ-MODE-002": "/demo-products/handbag.svg",
  "DZ-BEAU-001": "/demo-products/oud-perfume.svg",
  "DZ-BEAU-002": "/demo-products/beard-oil.svg",
  "DZ-FAM-001": "/demo-products/lamp.svg",
  "DZ-FAM-002": "/demo-products/handbag.svg",
  "DZ-GIFT-001": "/demo-products/oud-perfume.svg",
  "DZ-GIFT-002": "/demo-products/prayer-rug.svg",
  // scripts/seed-rich.ts SKUs
  "ELEC-001": "/demo-products/earbuds.svg",
  "ELEC-002": "/demo-products/powerbank.svg",
  "ELEC-003": "/demo-products/smartwatch.svg",
  "ELEC-004": "/demo-products/powerbank.svg",
  "ELEC-005": "/demo-products/smartwatch.svg",
  "ELEC-006": "/demo-products/thermal-printer.svg",
  "ELEC-007": "/demo-products/earbuds.svg",
  "ELEC-008": "/demo-products/thermal-printer.svg",
  "MODE-001": "/demo-products/handbag.svg",
  "MODE-002": "/demo-products/sneakers.svg",
  "MODE-003": "/demo-products/sneakers.svg",
  "MODE-004": "/demo-products/handbag.svg",
  "MODE-005": "/demo-products/handbag.svg",
  "MAIS-001": "/demo-products/tea-set.svg",
  "MAIS-002": "/demo-products/prayer-rug.svg",
  "MAIS-003": "/demo-products/lamp.svg",
  "MAIS-004": "/demo-products/lamp.svg",
  "MAIS-005": "/demo-products/prayer-rug.svg",
  "BEAU-001": "/demo-products/oud-perfume.svg",
  "BEAU-002": "/demo-products/beard-oil.svg",
};

/** Resolve a deterministic local studio visual path for a demo product ID or SKU. */
export function resolveDemoProductImage(
  idOrSku: string,
  fallbackIndex = 0,
): DemoProductVisualPath {
  return (
    DEMO_PRODUCT_IMAGE_BY_ID[idOrSku] ??
    DEMO_PRODUCT_IMAGE_BY_SKU[idOrSku] ??
    DEMO_PRODUCT_VISUAL_PATHS[
      Math.abs(fallbackIndex) % DEMO_PRODUCT_VISUAL_PATHS.length
    ]!
  );
}

/** Serialize a single local demo product image into the DB JSON string column. */
export function serializeDemoProductImages(
  idOrSku: string,
  fallbackIndex = 0,
): string {
  return JSON.stringify([resolveDemoProductImage(idOrSku, fallbackIndex)]);
}
