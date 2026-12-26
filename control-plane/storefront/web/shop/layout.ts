import { storefrontScheme, storefrontThemeStyle } from "@/lib/storefront/storefront-tokens";

import { directionOf, PUBLIC_LOCALES, type PublicLocale } from "../locale";
import { jsonForScript } from "../html";
import { trackingTags } from "../tracking";
import type { ShopTheme } from "./model";
import { arabicAttrs, autoDir, esc, httpsUrl, icon, preloadImage, str, whatsappDigits, type Ctx } from "./ui";
import type { ShopSection } from "./model";

export function findSection(ctx: Ctx, type: string): ShopSection | undefined {
  return ctx.theme.builder.composition.sections.find((section) => section.type === type);
}

export function isSectionEnabled(ctx: Ctx, type: string): boolean {
  const sec = findSection(ctx, type);
  return sec ? sec.enabled : true;
}

const LANGUAGE: Record<PublicLocale, { code: string; name: string }> = {
  ar: { code: "AR", name: "العربية" },
  fr: { code: "FR", name: "Français" },
  en: { code: "EN", name: "English" },
};

/** The seller's palette as CSS custom properties, serialised for a style attribute. */
export function themeStyleAttribute(ctx: Ctx): string {
  const style = storefrontThemeStyle(ctx.theme) as Record<string, string | number | undefined>;
  return Object.entries(style)
    .filter(([, value]) => value !== undefined && value !== "")
    .map(([key, value]) => `${key.startsWith("--") ? key : key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${String(value)}`)
    .join(";");
}

export function languageNav(ctx: Ctx): string {
  const links = PUBLIC_LOCALES.map((code) =>
    code === ctx.locale
      ? `<span class="sf-lang-i" lang="${code}" aria-current="true" title="${esc(LANGUAGE[code].name)}">${LANGUAGE[code].code}</span>`
      : `<a class="sf-lang-i" href="${esc(ctx.path)}?lang=${code}" lang="${code}" hreflang="${code}" aria-label="${esc(LANGUAGE[code].name)}">${LANGUAGE[code].code}</a>`,
  ).join("");
  return `<nav class="sf-lang" aria-label="${esc(ctx.t("storefront.language.label"))}">${links}</nav>`;
}

export function renderHeader(ctx: Ctx, extra = ""): string {
  const sec = findSection(ctx, "navbar");
  if (sec && !sec.enabled) return "";
  const idAttr = sec ? ` data-sf-section-id="${esc(sec.id)}"` : "";
  const logoUrl = httpsUrl(sec?.settings.logoUrl);
  const initial = [...ctx.model.name.trim()][0]?.toUpperCase() ?? "•";
  const brandMark = logoUrl
    ? `<img class="sf-brand-logo" src="${esc(logoUrl)}" alt="" width="38" height="38" decoding="async" referrerpolicy="no-referrer">`
    : `<span class="sf-mono"${arabicAttrs(ctx, initial)} aria-hidden="true">${esc(initial)}</span>`;
  return `<header class="sf-head"${idAttr}><div class="sf-wrap sf-head-in"><a class="sf-brand" href="/${esc(ctx.slug)}">${brandMark}<b${autoDir(ctx, ctx.model.name)}>${esc(ctx.model.name)}</b></a>${extra}${languageNav(ctx)}</div></header>`;
}

export function renderAnnouncement(ctx: Ctx): string {
  const { theme, t } = ctx;
  const sec = findSection(ctx, "announcement");
  if (!theme.announcement.enabled || (sec && !sec.enabled)) return "";
  const idAttr = sec ? ` data-sf-section-id="${esc(sec.id)}"` : "";
  const raw = theme.announcement.text.trim() || t("storefront.studio.freePhoneConfirmation");
  const text = esc(raw);
  const dir = autoDir(ctx, raw);
  const livePulse = sec?.settings.livePulse === true;
  const timerRaw = str(sec?.settings.urgencyTimer);
  const timerMins = timerRaw === "15" || timerRaw === "30" || timerRaw === "60" ? Number(timerRaw) : 0;
  const dot = livePulse ? '<i class="sf-ann-dot" aria-hidden="true"></i>' : "";
  const timerChip = timerMins > 0
    ? `<span class="sf-ann-timer" data-sf-countdown="${timerMins}"><bdi dir="ltr">${String(timerMins).padStart(2, "0")}:00</bdi></span>`
    : "";
  // Three copies per set and two sets: the track slides by half its width, so the loop never shows a gap.
  // Only the first copy is read by assistive technology; with reduced motion only the first copy is shown.
  const first = `<span${dir}>${dot}${text}</span><span${dir} aria-hidden="true">${dot}${text}</span><span${dir} aria-hidden="true">${dot}${text}</span>`;
  // A named region, so the strip is inside a landmark; the name is the Studio's own word for this section.
  return `<div class="sf-ann"${idAttr} role="region" aria-label="${esc(t("storefront.studio.section.announcement"))}"><div class="sf-ann-track"><div class="sf-ann-set">${first}</div><div class="sf-ann-set" aria-hidden="true">${first}</div></div>${timerChip}</div>`;
}

/** "store name · SahelFlow". When the name is Arabic on a page that is not, only the name carries the tag, not the words next to it. */
function footerBrand(ctx: Ctx): string {
  const attrs = arabicAttrs(ctx, ctx.model.name);
  if (!attrs) return esc(ctx.t("storefront.studio.footerBrand", { name: ctx.model.name }));
  const marker = "\u0001";
  return esc(ctx.t("storefront.studio.footerBrand", { name: marker })).split(marker).join(`<span${attrs}>${esc(ctx.model.name)}</span>`);
}

export function renderFooter(ctx: Ctx, tagline: string, legalNav = ""): string {
  const { t, model } = ctx;
  const sec = findSection(ctx, "footer");
  if (sec && !sec.enabled) return "";
  const idAttr = sec ? ` data-sf-section-id="${esc(sec.id)}"` : "";
  return `<footer class="sf-foot"${idAttr}><div class="sf-wrap"><strong${autoDir(ctx, model.name)}>${esc(model.name)}</strong>${tagline ? `<span${autoDir(ctx, tagline)}>${esc(tagline)}</span>` : ""}${legalNav}<small>${footerBrand(ctx)} · ${esc(t("storefront.view.poweredBy"))}</small></div></footer>`;
}

export type PageParts = {
  /** The three legal links for the footer; empty when the release carries no legal block. */
  legalNav?: string;
  title: string;
  description: string;
  /** Path plus query of the canonical address. */
  canonical: string;
  robots: string;
  image: string | null;
  /** The first picture of the page, preloaded because it is the largest paint. */
  preload: string | null;
  jsonLd: unknown;
  script: boolean;
  /** The product being viewed: the pixel script reports it as the content id. */
  trackId?: string;
  /** Extra attributes for <body>. */
  bodyAttrs?: string;
  main: string;
  bar?: string;
  /** The bottom tab bar (Souk, home page only). */
  tabs?: string;
  /** What a style adds to the header: its two links (store) or its order button (landing page). */
  headExtra?: string;
  /** A style loads its own script on every page (the older templates only on a product page). */
  fx?: boolean;
  tagline: string;
};

/**
 * Souk's bottom tab bar: the four places a shopper goes on a phone, one thumb away. Only links that lead somewhere are
 * drawn (no contact section, no tab). It is drawn on the home page; a product page has its own order bar there.
 */
export function renderTabBar(ctx: Ctx): string {
  const { t, theme, slug } = ctx;
  const sections = theme.builder.composition.sections.filter((section) => section.enabled);
  const contact = theme.builder.contact;
  const tab = (name: "home" | "box" | "chat" | "phone", label: string, href: string, current = false, external = false) =>
    `<a class="sf-tab" href="${esc(href)}"${current ? ' aria-current="page"' : ""}${external ? ' target="_blank" rel="noopener noreferrer"' : ""}><span class="sf-tab-pill">${icon(name)}</span>${esc(label)}</a>`;
  const waDigits = contact.whatsapp ? whatsappDigits(contact.whatsapp) : "";
  const tabs = [
    tab("home", t("storefront.shop.tabHome"), `/${slug}`, true),
    sections.some((section) => section.type === "product-grid") ? tab("box", t("storefront.view.navProducts"), "#catalog") : "",
    sections.some((section) => section.type === "support") && (contact.phone || contact.whatsapp || contact.email || contact.address)
      ? tab("phone", t("storefront.view.navContact"), "#contact")
      : "",
    waDigits ? tab("chat", "WhatsApp", `https://wa.me/${waDigits}`, false, true) : "",
  ].filter(Boolean);
  return tabs.length < 2 ? "" : `<nav class="sf-tabs" aria-label="${esc(t("storefront.shop.tabNav"))}">${tabs.join("")}</nav>`;
}

const OG_LOCALE: Record<PublicLocale, string> = { ar: "ar_DZ", fr: "fr_DZ", en: "en_GB" };

/**
 * The one font file each template preloads: the face its main heading uses, Arabic file on Arabic pages, Latin file on
 * French and English pages. Reel preloads no Arabic file: its Arabic display face is the heaviest (49 KB) and would compete
 * with the first photo, so it swaps in instead.
 */
const PRELOAD: Record<ShopTheme["template"], { ar: string | null; latin: string | null }> = {
  sahara: { ar: "naskh-bold", latin: null },
  atlas: { ar: "kufi-bold", latin: null },
  oasis: { ar: "kufi-regular", latin: null },
  prime: { ar: "alexandria-300-arabic", latin: "jost-var-latin" },
  souk: { ar: "readexpro-var-arabic", latin: "readexpro-var-latin" },
  reel: { ar: null, latin: "archivo-cond-800-latin" },
  // The five styles: one file holds the Arabic and the Latin letters, so both languages preload the heading weight.
  noir: { ar: "noir-500", latin: "noir-500" },
  lumen: { ar: "lumen-700", latin: "lumen-700" },
  atelier: { ar: "atelier-700", latin: "atelier-700" },
  pulse: { ar: "pulse-900", latin: "pulse-900" },
  bloom: { ar: "bloom-700", latin: "bloom-700" },
};

/** A value from a table only when the key is the table's OWN: "constructor" or "__proto__" never find a function or an object here. */
function own<T>(table: Readonly<Record<string, T>> | undefined, key: string): T | undefined {
  return table && Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;
}

export function documentShell(ctx: Ctx, page: PageParts): string {
  const { theme, locale, origin, assets } = ctx;
  const canonical = `${origin}${page.canonical}`;
  const skin = own(assets.skins, theme.template);
  const fontKey = own(PRELOAD, theme.template)?.[locale === "ar" ? "ar" : "latin"] ?? null;
  const preloadFont = fontKey ? assets.fonts[fontKey] : undefined;
  const alternates = [
    ...PUBLIC_LOCALES.map((code) => `<link rel="alternate" hreflang="${code}" href="${esc(`${origin}${ctx.path}?lang=${code}`)}">`),
    `<link rel="alternate" hreflang="x-default" href="${esc(`${origin}${ctx.path}`)}">`,
  ];
  const head = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
    // The pages are light only: say so, so a phone's forced dark mode does not invert them unpredictably.
    '<meta name="color-scheme" content="light">',
    `<title>${esc(page.title)}</title>`,
    `<meta name="description" content="${esc(page.description)}">`,
    `<meta name="robots" content="${page.robots}">`,
    `<link rel="canonical" href="${esc(canonical)}">`,
    ...alternates,
    '<meta property="og:type" content="website">',
    `<meta property="og:site_name" content="${esc(ctx.model.name)}">`,
    `<meta property="og:title" content="${esc(page.title)}">`,
    `<meta property="og:description" content="${esc(page.description)}">`,
    `<meta property="og:url" content="${esc(canonical)}">`,
    `<meta property="og:locale" content="${OG_LOCALE[locale]}">`,
    ...(page.image ? [`<meta property="og:image" content="${esc(page.image)}">`] : []),
    `<meta name="theme-color" content="${esc(theme.backgroundColor)}">`,
    '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
    `<link rel="stylesheet" href="${esc(assets.css)}">`,
    ...(skin ? [`<link rel="stylesheet" href="${esc(skin.css)}">`] : []),
    ...(preloadFont
      ? [`<link rel="preload" as="font" type="font/woff2" href="${esc(preloadFont)}" crossorigin>`]
      : []),
    ...(page.preload ? [preloadImage(page.preload, "(min-width:900px) 540px, 100vw")] : []),
    `<script type="application/ld+json">${jsonForScript({ "@context": "https://schema.org", ...(page.jsonLd as object) })}</script>`,
  ].join("\n");

  const attrs = [
    `data-voice="${esc(theme.template)}"`,
    `data-density="${theme.density}"`,
    `data-radius="${theme.radius}"`,
    `data-card="${theme.catalog.cardStyle}"`,
    `data-ratio="${theme.catalog.imageRatio}"`,
    `data-scheme="${storefrontScheme(theme)}"`,
    `style="${esc(themeStyleAttribute(ctx))}"`,
    page.bodyAttrs ?? "",
    page.tabs ? "data-tabs" : "",
  ].filter(Boolean).join(" ");

  // The order bar is position:fixed, so its place in the source does not move it; inside <main> it has a landmark (axe "region").
  return `<!doctype html>
<html lang="${locale}" dir="${directionOf(locale)}">
<head>
${head}
</head>
<body ${attrs}>
<a class="sf-skip" href="#main">${esc(ctx.t("storefront.shop.skip"))}</a>
${renderAnnouncement(ctx)}
${renderHeader(ctx, page.headExtra ?? "")}
<main id="main">
${page.main}
${page.bar ?? ""}
</main>
${renderFooter(ctx, page.tagline, page.legalNav ?? "")}
${page.tabs ?? ""}
${page.script ? `<script src="${esc(assets.js)}" defer></script>${assets.fg ? `<script src="${esc(assets.fg)}" defer></script>` : ""}${ctx.turnstileSiteKey ? '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>' : ""}` : assets.photos ? `<script src="${esc(assets.photos)}" defer></script>` : ""}${(page.script || page.fx) && skin?.js ? `<script src="${esc(skin.js)}" defer></script>` : ""}${trackingTags(theme, assets.trk, page.trackId, esc)}
</body>
</html>`;
}
