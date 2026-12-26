import { NextRequest, NextResponse } from "next/server";

import { withErrorHandler } from "@/lib/api/with-error-handler";
import { requireTrustedAction } from "@/lib/identity/authorization";
import {
  renderStudioPreviewHtml,
  type StudioPreviewLocale,
  type StudioPreviewPageKind,
  type StudioPreviewRequest,
} from "@/lib/storefront/preview-renderer";

export const dynamic = "force-dynamic";

const ALLOWED_LOCALES = new Set<StudioPreviewLocale>(["ar", "fr", "en"]);
const ALLOWED_PAGES = new Set<StudioPreviewPageKind>([
  "home",
  "product",
  "legal",
  "landing-page",
]);

/**
 * POST /api/storefront/preview — renders the exact production edge storefront
 * HTML for the current unsaved Store Studio draft (Home, Product, Legal, or
 * dedicated COD Landing Page) so the Studio iframe is 100% pixel-for-pixel WYSIWYG.
 */
export const POST = withErrorHandler(async (request: NextRequest) => {
  await requireTrustedAction("storefront.read");
  const body = (await request.json()) as Partial<StudioPreviewRequest>;

  if (!body || !body.draft || !body.draft.theme) {
    return NextResponse.json({ error: "Draft is required" }, { status: 400 });
  }

  const locale: StudioPreviewLocale = ALLOWED_LOCALES.has(body.locale as StudioPreviewLocale)
    ? (body.locale as StudioPreviewLocale)
    : "ar";
  const page: StudioPreviewPageKind = ALLOWED_PAGES.has(body.page as StudioPreviewPageKind)
    ? (body.page as StudioPreviewPageKind)
    : "home";

  const result = renderStudioPreviewHtml({
    draft: body.draft,
    products: Array.isArray(body.products) ? body.products : [],
    locale,
    page,
    productId: body.productId ?? null,
    legalKind: body.legalKind ?? null,
    selectedSectionId: body.selectedSectionId ?? null,
    selectedSectionType: body.selectedSectionType ?? null,
    sectionLabels: body.sectionLabels,
    restoreScrollY: typeof body.restoreScrollY === "number" ? body.restoreScrollY : 0,
    landingImages: Array.isArray(body.landingImages) ? body.landingImages : undefined,
    landingImageGap: typeof body.landingImageGap === "number" ? body.landingImageGap : undefined,
  });

  return NextResponse.json(result, {
    headers: { "Cache-Control": "no-store" },
  });
}, "POST /api/storefront/preview");
