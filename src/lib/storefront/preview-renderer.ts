import "server-only";

import manifest from "../../../control-plane/storefront/web/asset-manifest.generated.json";
import { renderStorePage } from "../../../control-plane/storefront/web/shop";
import type { PublicLocale } from "../../../control-plane/storefront/web/locale";
import type { ShippingRow } from "../../../control-plane/storefront/web/shop/ui";
import type { StockRow } from "../../../control-plane/storefront/web/types";
import type { PublicArtifact } from "../../../control-plane/storefront/shared";
import { parseOfferLadder } from "../../../control-plane/storefront/offer-ladder";
import { publicLegalOf } from "./studio-legal";
import { storefrontReleaseItemKey } from "./release-artifact";
import type { StorefrontStudioDraft } from "./studio-draft";
import type { StorefrontStudioProduct } from "@/components/storefront/studio/studio-types";

const LOCAL_UPLOAD_SENTINEL = "https://sf-local-preview.invalid";

export type StudioPreviewLocale = PublicLocale;

export type StudioPreviewPageKind = "home" | "product" | "legal" | "landing-page";

export interface StudioPreviewRequest {
  draft: StorefrontStudioDraft;
  products: readonly (StorefrontStudioProduct & {
    description?: string | null;
  })[];
  locale: StudioPreviewLocale;
  page?: StudioPreviewPageKind;
  productId?: string | null;
  legalKind?: "terms" | "returns" | "privacy" | null;
  selectedSectionId?: string | null;
  selectedSectionType?: string | null;
  sectionLabels?: Record<string, string>;
  restoreScrollY?: number;
  /** For unified Visual COD Landing Page preview inside the same engine. */
  landingImages?: readonly { url: string; altText?: string | null }[];
  landingImageGap?: number;
}

function normalizePreviewImageUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (/^https:\/\//i.test(value)) return value;
  if (value.startsWith("/uploads/")) return `${LOCAL_UPLOAD_SENTINEL}${value}`;
  return null;
}

function extractProductImageUrls(images: string | null): string[] {
  if (!images) return [];
  try {
    const parsed = JSON.parse(images) as unknown;
    if (Array.isArray(parsed)) {
      return parsed
        .filter((entry): entry is string => typeof entry === "string")
        .map(normalizePreviewImageUrl)
        .filter((url): url is string => Boolean(url))
        .slice(0, 8);
    }
  } catch {
    // Legacy comma-separated string
  }
  return images
    .split(",")
    .map(normalizePreviewImageUrl)
    .filter((url): url is string => Boolean(url))
    .slice(0, 8);
}

function rewriteMediaSettingsForPreview(draft: StorefrontStudioDraft): StorefrontStudioDraft["theme"] {
  const sections = draft.theme.builder.composition.sections.map((section) => {
    const urlKey =
      section.type === "media"
        ? "imageUrl"
        : section.type === "navbar"
          ? "logoUrl"
          : section.type === "hero"
            ? "bannerUrl"
            : null;
    if (urlKey && typeof section.settings[urlKey] === "string") {
      const normalized = normalizePreviewImageUrl(section.settings[urlKey]);
      if (normalized && normalized !== section.settings[urlKey]) {
        return {
          ...section,
          settings: { ...section.settings, [urlKey]: normalized },
        };
      }
    }
    return section;
  });
  return {
    ...draft.theme,
    builder: {
      ...draft.theme.builder,
      composition: {
        ...draft.theme.builder.composition,
        sections,
      },
    },
  };
}

function escapeAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

/**
 * Renders the EXACT production Cloudflare Worker storefront HTML for a live
 * desktop Studio draft, supporting Home, Product, Legal, and dedicated COD
 * Landing Page previews — 100% WYSIWYG with zero split-brain.
 */
export function renderStudioPreviewHtml(input: StudioPreviewRequest): {
  html: string;
  resolvedPage: StudioPreviewPageKind;
  activeProductId: string | null;
} {
  const { draft, locale } = input;
  const theme = rewriteMediaSettingsForPreview(draft);

  const selectedSet = new Set(draft.selectedProductIds);
  const pickedProducts = input.products.filter((product) => selectedSet.has(product.id));
  const effectiveProducts =
    pickedProducts.length > 0
      ? pickedProducts
      : input.products.length > 0
        ? input.products.slice(0, 4)
        : [
            {
              id: "preview-sample-product",
              name:
                locale === "ar"
                  ? "منتج العرض التوضيحي"
                  : locale === "fr"
                    ? "Produit de démonstration"
                    : "Sample Product",
              price: 4500,
              sku: "DEMO-01",
              stock: 15,
              images: null,
              description:
                locale === "ar"
                  ? "جودة عالية مع توصيل سريع لـ 58 ولاية والدفع عند الاستلام."
                  : locale === "fr"
                    ? "Haute qualité avec livraison rapide 58 wilayas et paiement à la livraison."
                    : "Premium quality with fast 58-wilaya delivery and cash on delivery.",
            },
          ];

  const publicProducts: PublicArtifact["products"] = [];
  const stock = new Map<string, StockRow>();

  for (const product of effectiveProducts) {
    const media = draft.theme.builder.productMedia[product.id];
    const imageUrls =
      media && media.items.length > 0
        ? media.items
            .map((item) => normalizePreviewImageUrl(item.url))
            .filter((url): url is string => Boolean(url))
        : extractProductImageUrls(product.images);

    const variants = product.productVariants?.filter((v) => v.isActive !== false) ?? [];
    const saleItems =
      variants.length > 0
        ? variants.map((v) => ({
            variantId: v.id,
            optionLabel: v.name,
            price: v.price ?? product.price,
            stock: v.stock,
          }))
        : [
            {
              variantId: null,
              optionLabel: undefined,
              price: product.price,
              stock: product.stock,
            },
          ];

    for (const saleItem of saleItems) {
      const itemKey = storefrontReleaseItemKey(product.id, saleItem.variantId);
      publicProducts.push({
        itemKey,
        productId: product.id,
        variantId: saleItem.variantId,
        name: product.name,
        ...(saleItem.optionLabel ? { optionLabel: saleItem.optionLabel } : {}),
        ...(product.sku ? { sku: product.sku } : {}),
        ...(product.description ? { description: product.description } : {}),
        ...(imageUrls.length > 0 ? { imageUrls } : {}),
      });

      const rawOffers = draft.offers?.[itemKey] ?? draft.theme.builder.offers?.[itemKey];
      const offers = parseOfferLadder(saleItem.price, rawOffers);
      stock.set(itemKey, {
        unitPriceDzd: Math.max(0, Math.round(saleItem.price)),
        remaining: Math.max(0, Math.round(saleItem.stock)),
        ...(offers && offers.length > 0 ? { offers } : {}),
      });
    }
  }

  const shipping: ShippingRow[] =
    theme.builder.shippingRules.length > 0
      ? theme.builder.shippingRules.map((rule) => ({
          wilayaCode: rule.wilayaCode,
          mode: rule.deliveryMode,
          feeDzd: rule.feeDzd,
        }))
      : [
          { wilayaCode: "16", mode: "home", feeDzd: 400 },
          { wilayaCode: "16", mode: "desk", feeDzd: 250 },
          { wilayaCode: "31", mode: "home", feeDzd: 600 },
          { wilayaCode: "31", mode: "desk", feeDzd: 400 },
          { wilayaCode: "25", mode: "home", feeDzd: 600 },
          { wilayaCode: "25", mode: "desk", feeDzd: 400 },
        ];

  const { domain: _d, shippingRules: _sr, legal: _l, offers: _o, ...publicBuilder } = theme.builder;
  const { tracking: _t, ...themeWithoutTracking } = theme;

  const legalBlock = draft.legal
    ? publicLegalOf(draft.legal)
    : {
        sellerName: draft.name || "SahelFlow",
        registerNumber: "",
        returnsDays: 7,
        returnShipping: "seller" as const,
        extraReturns: "",
        extraTerms: "",
      };

  const artifact: PublicArtifact = {
    schemaVersion: 2,
    storeName: draft.name || "SahelFlow",
    ...(draft.description ? { description: draft.description } : {}),
    theme: {
      ...themeWithoutTracking,
      builder: publicBuilder,
    } as unknown as PublicArtifact["theme"],
    products: publicProducts,
    legal: legalBlock,
  };

  const requestedPage = input.page ?? "home";
  let targetProductId: string | null = null;
  let targetLegalKind: "terms" | "returns" | "privacy" | null = null;

  if (requestedPage === "legal") {
    targetLegalKind = input.legalKind ?? "returns";
  } else if (requestedPage === "product" || requestedPage === "landing-page") {
    targetProductId =
      effectiveProducts.find((p) => p.id === input.productId)?.id ??
      effectiveProducts[0]?.id ??
      null;
  }

  let html =
    renderStorePage({
      origin: "https://preview.sahelflow.local",
      slug: draft.slug || "preview-store",
      locale,
      defaultLocale: locale,
      artifact,
      stock,
      assets: { ...manifest },
      storefrontId: "studio-preview",
      releaseId: "studio-draft",
      receiptKey: "",
      shipping,
      productId: targetProductId,
      legalKind: targetLegalKind,
    }) ?? "";

  // Restore local same-origin /uploads/... URLs for preview display
  html = html.replaceAll(`${LOCAL_UPLOAD_SENTINEL}/uploads/`, "/uploads/");

  // If previewing a dedicated COD Landing Page with an image funnel stack,
  // prepend the seamless image stack directly inside <main id="main">.
  if (requestedPage === "landing-page" && input.landingImages && input.landingImages.length > 0) {
    const gap = Math.max(0, Math.min(200, Math.round(input.landingImageGap ?? 0)));
    const safeLandingImages = input.landingImages
      .map((img) => {
        const normalized = normalizePreviewImageUrl(img.url);
        if (!normalized) return null;
        return {
          url: normalized.replace(`${LOCAL_UPLOAD_SENTINEL}/uploads/`, "/uploads/"),
          altText: img.altText,
        };
      })
      .filter((img): img is { url: string; altText: string | null | undefined } => img !== null);
    if (safeLandingImages.length > 0) {
      const stackMarkup = `<section class="sf-lp-stack" style="gap:${gap}px" data-sf-section="media">${safeLandingImages
        .map(
          (img) =>
            `<img src="${escapeAttr(img.url)}" alt="${escapeAttr(img.altText ?? draft.name)}" loading="eager">`,
        )
        .join("")}</section>`;
      html = html.replace('<main id="main">', () => `<main id="main">\n${stackMarkup}`);
    }
  }

  // Pass Studio inspector state via safe data-* attributes on <body> and load
  // the external same-origin bridge script (compatible with Tauri CSP `script-src 'self'`).
  const bodyDataAttrs = [
    input.selectedSectionId
      ? `data-sf-selected-id="${escapeAttr(input.selectedSectionId)}"`
      : "",
    input.selectedSectionType
      ? `data-sf-selected-type="${escapeAttr(input.selectedSectionType)}"`
      : "",
    input.sectionLabels
      ? `data-sf-section-labels="${escapeAttr(JSON.stringify(input.sectionLabels))}"`
      : "",
    typeof input.restoreScrollY === "number" && input.restoreScrollY > 0
      ? `data-sf-restore-scroll="${Math.round(input.restoreScrollY)}"`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  if (bodyDataAttrs) {
    html = html.replace("<body ", () => `<body ${bodyDataAttrs} `);
  }
  html = html.replace(
    "</body>",
    () => '<script src="/api/storefront/preview-assets/studio-bridge.js" defer></script>\n</body>',
  );

  return {
    html,
    resolvedPage: requestedPage,
    activeProductId: targetProductId,
  };
}
