import { formatPrice } from "./format";
import { arabicSpan, autoDir, esc, httpsUrl, icon, imgAttrs, productHref, str, transitionName, whatsappDigits, type Ctx } from "./ui";
import type { ShopProduct, ShopSection } from "./model";
import { lumenIndex, styleHero, styleOf } from "./styles";

const RATIO_SIZE = { portrait: [800, 1000], square: [800, 800], landscape: [800, 600] } as const;

const CARD_SIZES = "(min-width:1040px) 25vw, (min-width:720px) 33vw, 50vw";
const HERO_SIZES = "(min-width:900px) 45vw, 92vw";

function image(ctx: Ctx, url: string, alt: string, eager: boolean, sizes: string = CARD_SIZES): string {
  const [w, h] = RATIO_SIZE[ctx.theme.catalog.imageRatio];
  return `<img ${imgAttrs(url, sizes)} alt="${esc(alt)}" width="${w}" height="${h}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" referrerpolicy="no-referrer">`;
}

/** One product card. In a grid it fades in as it scrolls into view; in a rail (a horizontal scroller) it does not. */
export function renderCard(
  ctx: Ctx,
  product: ShopProduct,
  index: number,
  mode: "grid" | "rail" = "grid",
  showCodTag = false,
): string {
  const { t, theme, locale } = ctx;
  const url = product.images[0];
  const low = !product.soldOut && product.remaining <= 5 && theme.showStock;
  const badge = product.soldOut
    ? `<span class="sf-badge sf-badge--dark">${esc(t("storefront.view.outOfStock"))}</span>`
    : low
      ? `<span class="sf-badge">${esc(t("storefront.view.lowStock", { count: product.remaining }))}</span>`
      : showCodTag
        ? `<span class="sf-badge sf-badge--cod">${esc(t("storefront.studio.cashOnDelivery"))}</span>`
        : "";
  const price = theme.showPrices
    ? `<p class="sf-price">${product.variants.length > 1 ? esc(t("storefront.shop.from", { price: formatPrice(product.from, locale) })) : esc(formatPrice(product.from, locale))}</p>`
    : "";
  const sku = theme.catalog.showSku && product.sku ? `<p class="sf-sku" dir="ltr">${esc(product.sku)}</p>` : "";
  const vt = transitionName(ctx, product.id);
  const picture = url
    ? image(ctx, url, product.name, false).replace('loading="lazy"', index < 2 ? 'loading="eager"' : 'loading="lazy"')
    : `<span class="sf-ph" aria-hidden="true">${esc([...product.name.trim()][0]?.toUpperCase() ?? "")}</span>`;
  return `<li${mode === "grid" ? ' class="sf-rv"' : ""}><a class="sf-card" data-sf-spot href="${esc(productHref(ctx.slug, product.id))}"><div class="sf-media"${vt ? ` style="view-transition-name:${vt}"` : ""}>${picture}${badge}</div><div class="sf-card-body"><h3${autoDir(ctx, product.name)}>${esc(product.name)}</h3>${sku}${price}<span class="sf-card-cta">${esc(t("storefront.studio.orderNow"))}${icon("arrow", "sf-flip")}</span></div></a></li>`;
}

export function renderGrid(
  ctx: Ctx,
  products: readonly ShopProduct[],
  title: string,
  id?: string,
  sectionId?: string,
  showCodTag = false,
): string {
  const { t } = ctx;
  const secAttr = sectionId ? ` data-sf-section-id="${esc(sectionId)}"` : "";
  if (products.length === 0) {
    return `<section class="sf-sec"${id ? ` id="${id}"` : ""}${secAttr}><div class="sf-wrap"><h2 class="sf-h2">${esc(title)}</h2><p class="sf-muted">${esc(t("storefront.view.noProducts"))}</p></div></section>`;
  }
  return `<section class="sf-sec"${id ? ` id="${id}"` : ""}${secAttr}><div class="sf-wrap"><div class="sf-sec-head sf-rv"><h2 class="sf-h2"${autoDir(ctx, title)}>${esc(title)}</h2><span class="sf-muted">${esc(t("storefront.view.productsCount", { count: products.length }))}</span></div><ul class="sf-grid">${products.map((product, index) => renderCard(ctx, product, index, "grid", showCodTag)).join("")}</ul></div></section>`;
}

/** A swipeable row of products with the next card peeking in. */
export function renderRail(
  ctx: Ctx,
  products: readonly ShopProduct[],
  title: string,
  sectionId?: string,
  showCodTag = false,
): string {
  if (products.length === 0) return "";
  const secAttr = sectionId ? ` data-sf-section-id="${esc(sectionId)}"` : "";
  return `<section class="sf-sec"${secAttr}><div class="sf-wrap"><div class="sf-sec-head sf-rv"><h2 class="sf-h2"${autoDir(ctx, title)}>${esc(title)}</h2></div><ul class="sf-rail">${products.map((product, index) => renderCard(ctx, product, index, "rail", showCodTag)).join("")}</ul></div></section>`;
}

function renderCategories(ctx: Ctx, section: ShopSection): string {
  const title = str(section.settings.title) || ctx.t("storefront.studio.section.categories");
  const tags = [...new Set(ctx.model.products.map((p) => (p.sku ? p.sku.split(/[-_\s]/)[0] : p.name.split(/\s+/)[0])?.trim()).filter(Boolean))].slice(0, 6) as string[];
  if (tags.length === 0) return "";
  return `<section class="sf-sec sf-sec--tight" data-sf-section-id="${esc(section.id)}"><div class="sf-wrap sf-rv"><div class="sf-sec-head"><h2 class="sf-h2"${autoDir(ctx, title)}>${esc(title)}</h2></div><div class="sf-cats">${tags.map((tag) => `<a class="sf-cat-pill" href="#catalog"${autoDir(ctx, tag)}>${esc(tag)}</a>`).join("")}</div></div></section>`;
}

function renderHero(ctx: Ctx, target: string, section?: ShopSection): string {
  const { t, theme, model, locale } = ctx;
  const style = theme.hero.style;
  const eyebrow = theme.hero.eyebrow.trim() || (style === "centered" ? t("storefront.studio.payOnDelivery") : t("storefront.studio.algeriaCod"));
  const headline = theme.hero.headline.trim() || model.name;
  const body = theme.hero.body.trim() || model.description;
  const cta = theme.hero.ctaLabel.trim() || (style === "centered" ? t("storefront.studio.orderNow") : t("storefront.studio.shopNow"));
  const socialProof = str(section?.settings.socialProof);
  const ctaMotion = str(section?.settings.ctaMotion) || "shimmer";
  const bannerUrl = httpsUrl(section?.settings.bannerUrl);
  const secAttr = section ? ` data-sf-section-id="${esc(section.id)}"` : "";
  const proofHtml = socialProof ? `<p class="sf-proof"${autoDir(ctx, socialProof)}>${esc(socialProof)}</p>` : "";
  const text = `<div class="sf-hero-text"><p class="sf-eyebrow"${autoDir(ctx, eyebrow)}>${esc(eyebrow)}</p><h1 class="sf-h1"${autoDir(ctx, headline)}>${esc(headline)}</h1>${body ? `<p class="sf-lead"${autoDir(ctx, body)}>${esc(body)}</p>` : ""}${proofHtml}<a class="sf-btn" data-cta-motion="${esc(ctaMotion)}" href="${target}">${arabicSpan(ctx, cta)}${icon("arrow", "sf-flip")}</a></div>`;
  const withPicture = model.products.filter((product) => product.images[0]);
  const pics = bannerUrl
    ? [{ name: headline, url: bannerUrl }]
    : withPicture.slice(0, style === "editorial" ? 3 : 1).map((p) => ({ name: p.name, url: p.images[0] as string }));
  const first = withPicture[0];
  const chip = style === "split" && theme.showPrices && first
    ? `<span class="sf-chip-price">${esc(t("storefront.shop.from", { price: formatPrice(first.from, locale) }))}</span>`
    : "";
  const media = pics.length === 0
    ? `<div class="sf-hero-media sf-hero-ph" aria-hidden="true"></div>`
    : `<div class="sf-hero-media" data-sf-tilt data-count="${pics.length}">${pics.map((picItem, index) => `<div class="sf-hero-pic">${image(ctx, picItem.url, picItem.name, index === 0, HERO_SIZES)}</div>`).join("")}${chip}</div>`;
  const blobs = style === "centered" ? '<span class="sf-blob sf-blob--a" aria-hidden="true"></span><span class="sf-blob sf-blob--b" aria-hidden="true"></span>' : "";
  return `<section class="sf-hero" data-style="${style}"${secAttr}>${blobs}<div class="sf-wrap sf-hero-in">${text}${media}</div></section>`;
}

function renderTrust(ctx: Ctx, section?: ShopSection): string {
  const { t, theme } = ctx;
  const badges = [
    theme.trust.showCodBadge && { i: "check" as const, l: t("storefront.studio.cashOnDelivery") },
    theme.trust.showPhoneConfirmationBadge && { i: "phone" as const, l: t("storefront.studio.phoneConfirmation") },
    theme.trust.showDeliveryBadge && { i: "truck" as const, l: t("storefront.studio.homeDeskDelivery") },
    theme.trust.showSupportBadge && { i: "headset" as const, l: t("storefront.studio.sellerSupport") },
  ].filter(Boolean) as Array<{ i: "check" | "phone" | "truck" | "headset"; l: string }>;
  if (badges.length === 0) return "";
  const trustStyle = str(section?.settings.style) || "strip";
  const secAttr = section ? ` data-sf-section-id="${esc(section.id)}"` : "";
  return `<section class="sf-sec sf-sec--tight"${secAttr}><div class="sf-wrap sf-rv"><ul class="sf-trust" data-trust-style="${esc(trustStyle)}">${badges.map((b) => `<li data-sf-spot><span class="sf-chip">${icon(b.i)}</span><span>${esc(b.l)}</span></li>`).join("")}</ul></div></section>`;
}

function renderMedia(ctx: Ctx, section: ShopSection): string {
  const eyebrow = str(section.settings.eyebrow);
  const title = str(section.settings.title);
  const body = str(section.settings.body);
  const url = httpsUrl(section.settings.imageUrl);
  if (!(eyebrow || title || body || url)) return "";
  const alt = str(section.settings.imageAlt) || title || ctx.model.name;
  const end = str(section.settings.align) === "media-end";
  return `<section class="sf-sec" data-sf-section-id="${esc(section.id)}"><div class="sf-wrap sf-rv"><div class="sf-panel${url ? " sf-panel--media" : ""}${end ? " sf-panel--end" : ""}" data-sf-spot>${url ? `<div class="sf-panel-pic"><img src="${esc(url)}" alt="${esc(alt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer"></div>` : ""}<div class="sf-panel-text">${eyebrow ? `<p class="sf-eyebrow"${autoDir(ctx, eyebrow)}>${esc(eyebrow)}</p>` : ""}${title ? `<h2 class="sf-h2"${autoDir(ctx, title)}>${esc(title)}</h2>` : ""}${body ? `<p class="sf-body"${autoDir(ctx, body)}>${esc(body)}</p>` : ""}</div></div></div></section>`;
}

function renderTestimonials(ctx: Ctx, section: ShopSection): string {
  const entries = section.blocks.filter((block) => str(block.settings.quote));
  if (entries.length === 0) return "";
  const title = str(section.settings.title) || ctx.t("storefront.view.reviewsTitle");
  const stars = '<span class="sf-stars" aria-hidden="true">★★★★★</span>';
  const cards = entries.map((entry) => {
    const name = str(entry.settings.name);
    const role = str(entry.settings.role);
    return `<figure class="sf-quote" data-sf-spot><div class="sf-quote-head">${stars}</div><blockquote${autoDir(ctx, str(entry.settings.quote))}>${esc(str(entry.settings.quote))}</blockquote>${name ? `<figcaption><b${autoDir(ctx, name)}>${esc(name)}</b>${role ? ` <span class="sf-muted"${autoDir(ctx, role)}>${esc(role)}</span>` : ""}</figcaption>` : ""}</figure>`;
  }).join("");
  const useMarquee = entries.length >= 3;
  const body = useMarquee
    ? `<div class="sf-quotes-marquee" dir="ltr"><div class="sf-quotes-track"><div class="sf-quotes-set" dir="${ctx.dir}">${cards}</div><div class="sf-quotes-set" dir="${ctx.dir}" aria-hidden="true">${cards}</div></div></div>`
    : `<div class="sf-wrap"><div class="sf-quotes">${cards}</div></div>`;
  return `<section class="sf-sec" data-sf-section-id="${esc(section.id)}"><div class="sf-wrap"><h2 class="sf-h2 sf-rv"${autoDir(ctx, title)}>${esc(title)}</h2></div>${body}</section>`;
}

function renderFaq(ctx: Ctx, section: ShopSection): string {
  const entries = section.blocks.filter((block) => str(block.settings.question) && str(block.settings.answer));
  if (entries.length === 0) return "";
  const title = str(section.settings.title) || ctx.t("storefront.view.faqTitle");
  return `<section class="sf-sec" data-sf-section-id="${esc(section.id)}"><div class="sf-wrap sf-wrap--narrow sf-rv"><h2 class="sf-h2"${autoDir(ctx, title)}>${esc(title)}</h2><div class="sf-faq">${entries.map((entry) => `<details><summary${autoDir(ctx, str(entry.settings.question))}><span>${esc(str(entry.settings.question))}</span>${icon("chevron", "sf-faq-i")}</summary><p${autoDir(ctx, str(entry.settings.answer))}>${esc(str(entry.settings.answer))}</p></details>`).join("")}</div></div></section>`;
}

export function renderContact(ctx: Ctx, heading: boolean, sectionId?: string): string {
  const { t, theme } = ctx;
  const supportSec = theme.builder.composition.sections.find((s) => s.type === "support");
  if (supportSec && !supportSec.enabled) return "";
  const resolvedId = sectionId ?? supportSec?.id;
  const idAttr = resolvedId ? ` data-sf-section-id="${esc(resolvedId)}"` : "";
  const c = theme.builder.contact;
  const tiles: string[] = [];
  const tile = (i: "phone" | "chat" | "mail" | "pin", label: string, value: string, href?: string, ltr = true, ext = false) => {
    const inner = `<span class="sf-chip">${icon(i)}</span><span class="sf-tile-text"><small>${esc(label)}</small><b${ltr ? ' dir="ltr"' : autoDir(ctx, value)}>${esc(value)}</b></span>`;
    tiles.push(href ? `<a class="sf-tile" data-sf-spot href="${esc(href)}"${ext ? ' target="_blank" rel="noopener noreferrer"' : ""}>${inner}</a>` : `<div class="sf-tile" data-sf-spot>${inner}</div>`);
  };
  if (c.phone) tile("phone", t("storefront.view.callUs"), c.phone, `tel:${c.phone.replace(/\s/g, "")}`);
  if (c.whatsapp) tile("chat", t("storefront.view.whatsappUs"), c.whatsapp, `https://wa.me/${whatsappDigits(c.whatsapp)}`, true, true);
  if (c.email) tile("mail", t("storefront.view.emailUs"), c.email, `mailto:${c.email}`);
  if (c.address) tile("pin", t("storefront.view.visitUs"), c.address, undefined, false);
  if (tiles.length === 0) return "";
  return `<section class="sf-sec" id="contact"${idAttr}><div class="sf-wrap sf-rv">${heading ? `<h2 class="sf-h2">${esc(t("storefront.view.contactTitle"))}</h2>` : ""}<div class="sf-tiles">${tiles.join("")}</div></div></section>`;
}

/** The store's home: the seller's sections in the seller's order. */
export function renderHome(ctx: Ctx): { main: string; tagline: string } {
  const { theme, model, t } = ctx;
  const sections = theme.builder.composition.sections.filter((section) => section.enabled);
  const parts: string[] = [];
  const style = styleOf(theme);
  let tagline = "";
  for (const section of sections) {
    switch (section.type) {
      case "hero":
        if (theme.hero.enabled) parts.push(style ? styleHero(style, ctx, "#catalog", section) : renderHero(ctx, "#catalog", section));
        break;
      case "trust":
        parts.push(renderTrust(ctx, section));
        break;
      case "categories":
        parts.push(renderCategories(ctx, section));
        break;
      case "featured-products":
        // A style shows its catalogue once; the featured row is skipped when a catalogue section follows.
        if (style && sections.some((other) => other.type === "product-grid")) break;
        parts.push(
          renderRail(
            ctx,
            model.products.slice(0, 4),
            str(section.settings.title) || t("storefront.view.navProducts"),
            section.id,
            section.settings.showCodTag === true,
          ),
        );
        break;
      case "product-grid":
        parts.push(
          style === "lumen"
            ? lumenIndex(ctx, model.products, str(section.settings.title) || t("storefront.view.navProducts"), "catalog", section.id)
            : renderGrid(
                ctx,
                model.products,
                str(section.settings.title) || t("storefront.view.navProducts"),
                "catalog",
                section.id,
                section.settings.showCodTag === true,
              ),
        );
        break;
      case "media":
        parts.push(renderMedia(ctx, section));
        break;
      case "testimonials":
        parts.push(renderTestimonials(ctx, section));
        break;
      case "faq":
        parts.push(renderFaq(ctx, section));
        break;
      case "support":
        parts.push(renderContact(ctx, true, section.id));
        break;
      case "footer":
        tagline = str(section.settings.tagline);
        break;
      default:
        break; // announcement, navbar, and cod-checkout are page chrome or product checkout
    }
  }
  return { main: parts.join("\n"), tagline };
}

export { renderFaq, renderTestimonials, renderMedia, renderTrust };
