import { directionOf } from "../locale";
import { createPublicTranslator } from "../translator";
import type { RenderStorePage } from "../types";
import { documentShell, renderTabBar } from "./layout";
import { buildShopModel } from "./model";
import { renderHome } from "./home";
import { isLegalKind, legalNav, legalOrderLine, renderLegalPage } from "./legal";
import { renderProduct } from "./product";
import { headExtra, isStoreMode, styleOf } from "./styles";
import { productHref, type Ctx } from "./ui";

/**
 * The full HTML document of a published store page, as a string. No framework runs
 * here: the page is plain string assembly, so a render costs well under a millisecond
 * of Worker CPU and the browser receives only the markup, one stylesheet and (on a
 * product page) one small script.
 *
 * Returns null when the page asks for a product the release does not contain.
 */
export const renderStorePage: RenderStorePage = (input) => {
  const model = buildShopModel(input.artifact, input.stock);
  const t = createPublicTranslator(input.locale);
  // A store with exactly one product is an ad landing page: its home IS the product page.
  const single = model.products.length === 1 ? model.products[0] : undefined;
  // A style set to "landing" is one page selling its first product; set to "store" its home is the catalogue, even for one product.
  const style = styleOf(model.theme);
  const store = isStoreMode(model.theme);
  const featured = style ? (store ? undefined : model.products[0]) : single;
  const product = input.productId
    ? model.products.find((candidate) => candidate.id === input.productId)
    : featured;
  if (input.productId && !product) return null;

  const path = input.legalKind ? `/${input.slug}/legal/${input.legalKind}` : input.productId && product ? productHref(input.slug, product.id) : `/${input.slug}`;
  // A one-product store has one address for that page: its home.
  const canonicalPath = featured && product && product.id === featured.id ? `/${input.slug}` : path;
  const ctx: Ctx = {
    t,
    locale: input.locale,
    dir: directionOf(input.locale),
    origin: input.origin,
    slug: input.slug,
    path,
    model,
    theme: model.theme,
    assets: input.assets,
    storefrontId: input.storefrontId,
    releaseId: input.releaseId,
    receiptKey: input.receiptKey,
    shipping: input.shipping,
    ...(input.turnstileSiteKey ? { turnstileSiteKey: input.turnstileSiteKey } : {}),
  };

  const seo = model.theme.builder.seo;
  const robots = seo.noIndex ? "noindex, nofollow" : "index, follow";
  const query = input.locale === input.defaultLocale ? "" : `?lang=${input.locale}`;
  const strip = (value: string) => value.replace(/[\u2066-\u2069]/g, "");

  const legal = input.artifact.legal;
  const legalLinks = legal ? legalNav(ctx, query) : "";
  const footerSec = model.theme.builder.composition.sections.find((s) => s.type === "footer" && s.enabled);
  const footerTagline = typeof footerSec?.settings.tagline === "string" ? footerSec.settings.tagline.trim() : "";
  if (input.legalKind && isLegalKind(input.legalKind)) {
    if (!legal) return null;
    const page = renderLegalPage(ctx, input.legalKind, legal);
    return documentShell(ctx, {
      title: `${page.title} — ${model.name}`,
      description: page.title,
      canonical: `${path}${query}`,
      robots,
      image: null,
      preload: null,
      jsonLd: { "@type": "WebPage", name: page.title },
      script: false,
      bodyAttrs: 'data-page="legal"',
      main: page.main,
      tagline: footerTagline,
      legalNav: legalLinks,
    });
  }
  if (product) {
    const page = renderProduct(ctx, product, legal ? legalOrderLine(ctx, query) : "");
    const title = featured && !input.productId
      ? seo.title.trim() || `${product.name} — ${model.name}`
      : `${product.name} — ${model.name}`;
    const description = product.description
      ? product.description.replace(/\s+/g, " ").slice(0, 160)
      : seo.description.trim() || model.description.trim() || strip(t("storefront.public.metaFallback", { name: model.name }));
    return documentShell(ctx, {
      title,
      description,
      canonical: `${canonicalPath}${query}`,
      robots,
      image: page.image,
      preload: page.preload,
      jsonLd: page.jsonLd,
      script: true,
      trackId: product.id,
      bodyAttrs: `data-page="product"${page.bar ? " data-sticky" : ""}${style ? ` data-mode="${store ? "store" : "landing"}"` : ""}`,
      main: page.main,
      bar: page.bar,
      headExtra: headExtra(ctx, product),
      fx: Boolean(style),
      tagline: footerTagline,
      legalNav: legalLinks,
    });
  }

  const home = renderHome(ctx);
  const firstImage = model.products.find((candidate) => candidate.images[0])?.images[0] ?? null;
  const base = `${input.origin}/${input.slug}`;
  return documentShell(ctx, {
    title: seo.title.trim() || model.name,
    description: seo.description.trim() || model.description.trim() || strip(t("storefront.public.metaFallback", { name: model.name })),
    canonical: `${path}${query}`,
    robots,
    image: seo.socialImageUrl ?? firstImage,
    preload: null,
    jsonLd: {
      "@graph": [
        {
          "@type": "Store",
          "@id": `${base}#store`,
          name: model.name,
          url: base,
          ...(model.theme.builder.contact.phone ? { telephone: model.theme.builder.contact.phone } : {}),
          ...(model.theme.builder.contact.address ? { address: model.theme.builder.contact.address } : {}),
        },
      ],
    },
    script: false,
    bodyAttrs: `data-page="home"${style ? ` data-mode="${store ? "store" : "landing"}"` : ""}`,
    main: home.main,
    headExtra: headExtra(ctx, undefined),
    fx: Boolean(style),
    tabs: model.theme.template === "souk" ? renderTabBar(ctx) : "",
    tagline: home.tagline,
    legalNav: legalLinks,
  });
};
