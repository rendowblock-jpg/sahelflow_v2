import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { renderStudioPreviewHtml } from "@/lib/storefront/preview-renderer";
import { createDefaultStorefrontTheme } from "@/lib/storefront/theme-default";
import type { StorefrontStudioDraft } from "@/lib/storefront/studio-draft";
import type { StorefrontStudioProduct } from "@/components/storefront/studio/studio-types";

const SAMPLE_PRODUCTS: StorefrontStudioProduct[] = [
  {
    id: "prod_alpha",
    name: "ساعة أوبسيديان الفاخرة",
    price: 8900,
    sku: "OBS-01",
    stock: 14,
    images: JSON.stringify(["/uploads/showcase-58/watch.svg"]),
  },
  {
    id: "prod_beta",
    name: "عطر عود الصحراء",
    price: 6200,
    sku: "OUD-02",
    stock: 9,
    images: JSON.stringify(["https://cdn.example.com/oud.webp"]),
  },
];

function makeDraft(
  template: StorefrontStudioDraft["theme"]["template"],
  mode?: "landing" | "store",
): StorefrontStudioDraft {
  const theme = createDefaultStorefrontTheme(template);
  if (mode) theme.mode = mode;
  return {
    name: "دار أوراس",
    slug: "dar-aures",
    description: "توصيل سريع إلى 58 ولاية مع الدفع عند الاستلام.",
    theme,
    selectedProductIds: SAMPLE_PRODUCTS.map((p) => p.id),
    isActive: true,
  };
}

describe("renderStudioPreviewHtml (Unified Store Studio Engine)", () => {
  it.each(["noir", "lumen", "atelier", "pulse", "bloom", "atlas"] as const)(
    "renders the real edge skin and studio bridge for %s",
    (template) => {
      const { html } = renderStudioPreviewHtml({
        draft: makeDraft(template),
        products: SAMPLE_PRODUCTS,
        locale: "ar",
        page: "home",
      });

      expect(html).toContain(`data-voice="${template}"`);
      expect(html).toContain('lang="ar" dir="rtl"');
      expect(html).toContain("/api/storefront/preview-assets/studio-bridge.js");
      expect(html).toContain("/uploads/showcase-58/watch.svg");
      expect(html).not.toContain("sf-local-preview.invalid");
    },
  );

  it("switches cleanly between landing mode and multi-product store mode for styles", () => {
    const landing = renderStudioPreviewHtml({
      draft: makeDraft("noir", "landing"),
      products: SAMPLE_PRODUCTS,
      locale: "fr",
      page: "home",
    });
    expect(landing.html).toContain('data-page="product"');
    expect(landing.html).toContain('data-mode="landing"');

    const store = renderStudioPreviewHtml({
      draft: makeDraft("noir", "store"),
      products: SAMPLE_PRODUCTS,
      locale: "fr",
      page: "home",
    });
    expect(store.html).toContain('data-page="home"');
    expect(store.html).toContain('data-mode="store"');
  });

  it("renders dedicated product, legal, and COD landing-page image stack previews", () => {
    const legal = renderStudioPreviewHtml({
      draft: makeDraft("atelier", "store"),
      products: SAMPLE_PRODUCTS,
      locale: "en",
      page: "legal",
      legalKind: "returns",
    });
    expect(legal.html).toContain('data-page="legal"');

    const lp = renderStudioPreviewHtml({
      draft: makeDraft("pulse", "landing"),
      products: SAMPLE_PRODUCTS,
      locale: "ar",
      page: "landing-page",
      productId: "prod_alpha",
      landingImages: [
        { url: "/uploads/showcase-58/funnel-1.svg", altText: "Offer hero" },
        { url: "/uploads/showcase-58/funnel-2.svg", altText: "Guarantee" },
      ],
      landingImageGap: 8,
    });
    expect(lp.html).toContain('class="sf-lp-stack" style="gap:8px"');
    expect(lp.html).toContain("/uploads/showcase-58/funnel-1.svg");
    expect(lp.html).toContain('id="order"');
  });

  it("renders media sections on single-product / COD landing pages", () => {
    const draft = makeDraft("atlas");
    draft.selectedProductIds = ["prod_alpha"];
    draft.theme.builder.composition.sections = [
      ...draft.theme.builder.composition.sections,
      {
        id: "media-story-1",
        type: "media",
        enabled: true,
        settings: {
          title: "Why Algerian buyers choose us",
          body: "Tested quality with open-before-pay inspection.",
        },
        blocks: [],
      },
    ];

    const result = renderStudioPreviewHtml({
      draft,
      products: SAMPLE_PRODUCTS,
      locale: "en",
      page: "home",
    });
    expect(result.html).toContain("Why Algerian buyers choose us");
  });
});
