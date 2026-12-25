"use client";

import {
  BadgeCheck,
  Check,
  ChevronDown,
  Clock,
  Flame,
  Home,
  Quote,
  Star,
  Store,
  Truck,
} from "lucide-react";

import { UserText } from "@/components/i18n/user-text";
import { useStorefrontI18n } from "@/components/storefront/storefront-locale-provider";
import { StorefrontHero } from "@/components/storefront/storefront-hero";
import {
  Container,
  EmptyStudioSection,
  StorefrontFooter,
  StorefrontHeader,
  StorefrontTrustStrip,
  SectionHeading,
  StorefrontContactBlock,
  blockText,
  hasContact,
  radius,
  sectionSpace,
  textSetting,
  type InspectProps,
} from "@/components/storefront/storefront-parts";
import { StorefrontProductGrid } from "@/components/storefront/storefront-product-grid";
import { isStorefrontStyleId } from "@/lib/storefront/presentation-types";
import type { StorefrontSection } from "@/lib/storefront/studio-sections";
import { storefrontScheme, storefrontThemeStyle } from "@/lib/storefront/storefront-tokens";
import { cn, formatDZD } from "@/lib/utils";
import type {
  StorefrontPreviewProps,
  StorefrontStudioProduct,
} from "./studio/studio-types";

export interface StorefrontRendererProps extends StorefrontPreviewProps {
  selectedSectionId?: string | null;
  onInspectSection?: (id: string) => void;
  maxProducts?: number;
  embeddedPreview?: boolean;
  renderProductFooter?: (product: StorefrontStudioProduct) => React.ReactNode;
  renderCheckout?: React.ReactNode;
  renderSupport?: React.ReactNode;
  /** FD-061 EX-4: approved order-verified reviews section (public route only). */
  renderReviews?: React.ReactNode;
  /** Header controls (the public cart button). */
  renderHeaderActions?: React.ReactNode;
  emptyCatalog?: React.ReactNode;
}

/**
 * Canonical Storefront V2 renderer shared by Studio and customer routes.
 *
 * The root is a storefront theme root: the seller's palette becomes the
 * design tokens for everything inside (see `storefront-tokens.ts`). Sections
 * render in the seller's composition order, full-bleed with a centred
 * container; a footer always closes the page.
 */
export function StorefrontRenderer({
  draft,
  products,
  selectedSectionId,
  onInspectSection,
  maxProducts,
  embeddedPreview,
  renderProductFooter,
  renderCheckout,
  renderSupport,
  renderReviews,
  renderHeaderActions,
  emptyCatalog,
}: StorefrontRendererProps) {
  const { t, locale } = useStorefrontI18n();
  const lang = locale.startsWith("ar") ? "ar" : locale.startsWith("fr") ? "fr" : "en";
  const ui = (ar: string, fr: string, en: string) =>
    lang === "ar" ? ar : lang === "fr" ? fr : en;
  const theme = draft.theme;
  const isLandingMode =
    isStorefrontStyleId(theme.template) && (theme.mode ?? "landing") === "landing";
  const productMap = new Map(products.map((product) => [product.id, product]));
  const selectedProducts = draft.selectedProductIds
    .map((id) => productMap.get(id))
    .filter((product): product is StorefrontStudioProduct => Boolean(product));
  const visibleProducts =
    typeof maxProducts === "number"
      ? selectedProducts.slice(0, maxProducts)
      : selectedProducts;
  const isEmbeddedPreview = embeddedPreview ?? typeof maxProducts === "number";
  const space = sectionSpace(theme.density);
  const bodySections = theme.builder.composition.sections.filter(
    (section) => section.type !== "footer",
  );
  const footerSections = theme.builder.composition.sections.filter(
    (section) => section.type === "footer",
  );
  const storeName = draft.name || t("storefront.studio.storeFallback");
  const leadProduct = visibleProducts[0] ?? null;
  const checkoutSection = bodySections.find((section) => section.type === "cod-checkout");
  const stickyMobileCta =
    checkoutSection?.settings.stickyMobileCta !== false && Boolean(onInspectSection);

  function inspect(section: StorefrontSection): InspectProps {
    if (!onInspectSection) return {};
    const selected = selectedSectionId === section.id;
    return {
      "data-studio-section": section.id,
      ...(selected ? { "data-studio-selected": "true" as const } : {}),
      onClick: (event: React.MouseEvent) => {
        event.stopPropagation();
        onInspectSection(section.id);
      },
      className: "relative cursor-pointer",
    };
  }

  function renderSection(section: StorefrontSection): React.ReactNode {
    if (!section.enabled) return null;
    const props = inspect(section);

    switch (section.type) {
      case "announcement": {
        if (!theme.announcement.enabled) return null;
        const urgencyTimer = textSetting(section, "urgencyTimer");
        const livePulse = section.settings.livePulse === true;
        return (
          <div
            key={section.id}
            {...props}
            className={cn(
              props.className,
              "flex flex-wrap items-center justify-center gap-2.5 px-4 py-2.5 text-center text-[13px] font-medium",
            )}
            style={
              theme.template === "oasis"
                ? { background: "var(--sf-accent)", color: "var(--sf-on-accent)" }
                : { background: "var(--primary)", color: "var(--primary-foreground)" }
            }
          >
            {livePulse ? (
              <span className="sf-urgency-dot size-2 rounded-full bg-current" aria-hidden="true" />
            ) : null}
            <span dir="auto">
              {theme.announcement.text || t("storefront.studio.freePhoneConfirmation")}
            </span>
            {urgencyTimer && urgencyTimer !== "off" ? (
              <span
                dir="ltr"
                className="inline-flex items-center gap-1 rounded-full bg-black/20 px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums"
              >
                <Clock className="size-3" aria-hidden="true" />
                {urgencyTimer}:00
              </span>
            ) : null}
          </div>
        );
      }

      case "navbar":
        return (
          <StorefrontHeader
            key={section.id}
            inspectProps={props}
            theme={theme}
            storeName={storeName}
            sticky={!isEmbeddedPreview}
            actions={renderHeaderActions}
            logoUrl={textSetting(section, "logoUrl")}
            showCta={section.settings.showCta !== false}
            ctaLabel={textSetting(section, "ctaLabel")}
          />
        );
      case "hero":
        if (!theme.hero.enabled) return null;
        return (
          <StorefrontHero
            key={section.id}
            theme={theme}
            name={storeName}
            description={draft.description}
            products={visibleProducts}
            embedded={isEmbeddedPreview}
            inspectProps={props}
            bannerUrl={textSetting(section, "bannerUrl")}
            socialProof={textSetting(section, "socialProof")}
            ctaMotion={textSetting(section, "ctaMotion") || "shimmer"}
          />
        );

      case "trust":
        return (
          <StorefrontTrustStrip
            key={section.id}
            inspectProps={props}
            theme={theme}
            styleVariant={textSetting(section, "style") || "strip"}
          />
        );
      case "featured-products":
      case "product-grid": {
        const catalogProducts = isLandingMode && onInspectSection
          ? visibleProducts.slice(0, 1)
          : section.type === "featured-products"
            ? visibleProducts.slice(0, 4)
            : visibleProducts;
        const title = textSetting(section, "title");
        return (
          <section
            key={section.id}
            {...props}
            id={section.type === "product-grid" ? "storefront-catalog" : undefined}
            className={cn(props.className, space, "scroll-mt-20")}
          >
            <Container>
              <SectionHeading
                title={title || (isLandingMode ? ui("المنتج المميز", "Produit vedette", "Featured Offer") : t("storefront.view.navProducts"))}
                embedded={isEmbeddedPreview}
                aside={
                  catalogProducts.length > 0 ? (
                    <span className="text-sm text-muted-foreground">
                      {t("storefront.view.productsCount", { count: catalogProducts.length })}
                    </span>
                  ) : null
                }
              />
              {catalogProducts.length === 0 ? (
                emptyCatalog ?? (
                  <p className="text-sm text-muted-foreground">{t("storefront.view.noProducts")}</p>
                )
              ) : (
                <StorefrontProductGrid
                  products={catalogProducts}
                  theme={theme}
                  embedded={isEmbeddedPreview}
                  renderProductFooter={renderProductFooter}
                />
              )}
            </Container>
          </section>
        );
      }

      case "categories": {
        const title = textSetting(section, "title");
        const collections = theme.builder.collections.filter((collection) => collection.enabled);
        if (collections.length === 0) {
          return onInspectSection ? (
            <EmptyStudioSection key={section.id} section={section} props={props} label={t("storefront.studio.section.categories")} />
          ) : null;
        }
        return (
          <section key={section.id} {...props} className={cn(props.className, "py-6")}>
            <Container>
              {title ? <p dir="auto" className="mb-3 text-sm font-semibold">{title}</p> : null}
              <nav className="flex flex-wrap gap-2">
                {collections.map((collection) => (
                  <span key={collection.id} className="rounded-full border bg-card px-4 py-2 text-sm font-medium">
                    {collection.title}
                  </span>
                ))}
              </nav>
            </Container>
          </section>
        );
      }

      case "media": {
        const eyebrow = textSetting(section, "eyebrow");
        const title = textSetting(section, "title");
        const body = textSetting(section, "body");
        const imageUrl = textSetting(section, "imageUrl");
        const imageAlt = textSetting(section, "imageAlt");
        const align = textSetting(section, "align");
        const hasImage = /^https:\/\//i.test(imageUrl) || imageUrl.startsWith("/uploads/");
        if (!(eyebrow || title || body || hasImage)) {
          return onInspectSection ? (
            <EmptyStudioSection key={section.id} section={section} props={props} label={t("storefront.studio.section.media")} />
          ) : null;
        }
        return (
          <section key={section.id} {...props} className={cn(props.className, space)}>
            <Container>
              <div className={cn(radius(theme.radius), "grid items-stretch overflow-hidden border bg-card", hasImage && "@3xl:grid-cols-2")}>
                {hasImage ? (
                  <div data-sf-media="true" className={cn("relative min-h-64", align === "media-end" && "@3xl:order-2")}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- merchant-authored HTTPS media */}
                    <img src={imageUrl} alt={imageAlt || title || draft.name} className="absolute inset-0 size-full object-cover" loading="lazy" />
                  </div>
                ) : null}
                <div className="flex flex-col justify-center p-8 @min-[40rem]:p-12">
                  {eyebrow ? (
                    <p dir="auto" className="text-xs font-semibold uppercase tracking-[0.14em]" style={{ color: "var(--sf-brand-text-on-surface)" }}>
                      <UserText text={eyebrow} />
                    </p>
                  ) : null}
                  {title ? (
                    <h2 dir="auto" className="mt-3 text-2xl font-semibold tracking-tight @min-[40rem]:text-3xl"><UserText text={title} /></h2>
                  ) : null}
                  {body ? (
                    <p dir="auto" className="mt-4 whitespace-pre-wrap text-base leading-7 text-muted-foreground">{body}</p>
                  ) : null}
                </div>
              </div>
            </Container>
          </section>
        );
      }

      case "testimonials": {
        const title = textSetting(section, "title");
        const entries = section.blocks.filter((block) => blockText(block, "quote"));
        if (entries.length === 0) {
          return onInspectSection ? (
            <EmptyStudioSection key={section.id} section={section} props={props} label={t("storefront.studio.section.testimonials")} />
          ) : null;
        }
        return (
          <section key={section.id} {...props} className={cn(props.className, space)}>
            <Container>
              <SectionHeading title={title || t("storefront.view.reviewsTitle")} embedded={isEmbeddedPreview} />
              <div className="grid gap-4 @3xl:grid-cols-2 @7xl:grid-cols-3">
                {entries.map((entry) => {
                  const name = blockText(entry, "name");
                  const role = blockText(entry, "role");
                  return (
                    <figure key={entry.id} className={cn(radius(theme.radius), "flex flex-col border bg-card p-6 shadow-xs")}>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-0.5 text-amber-400" aria-hidden="true">
                          {[0, 1, 2, 3, 4].map((star) => (
                            <Star key={star} className="size-3.5 fill-current" />
                          ))}
                        </div>
                        <Quote className="size-5 opacity-40" style={{ color: "var(--sf-brand-text-on-surface)" }} aria-hidden="true" />
                      </div>
                      <blockquote dir="auto" className="mt-3 flex-1 text-base leading-7">
                        “{blockText(entry, "quote")}”
                      </blockquote>
                      {name || role ? (
                        <figcaption className="mt-5 flex items-center justify-between gap-2 border-t pt-3 text-sm">
                          <div>
                            {name ? <strong dir="auto" className="block font-semibold">{name}</strong> : null}
                            {role ? <span dir="auto" className="text-xs text-muted-foreground">{role}</span> : null}
                          </div>
                          <BadgeCheck className="size-4 shrink-0 text-emerald-500" aria-hidden="true" />
                        </figcaption>
                      ) : null}
                    </figure>
                  );
                })}
              </div>
            </Container>
          </section>
        );
      }

      case "faq": {
        const title = textSetting(section, "title");
        const entries = section.blocks.filter(
          (block) => blockText(block, "question") && blockText(block, "answer"),
        );
        if (entries.length === 0) {
          return onInspectSection ? (
            <EmptyStudioSection key={section.id} section={section} props={props} label={t("storefront.studio.section.faq")} />
          ) : null;
        }
        return (
          <section key={section.id} {...props} className={cn(props.className, space)}>
            <Container className="max-w-3xl">
              <SectionHeading title={title || t("storefront.view.faqTitle")} embedded={isEmbeddedPreview} />
              <div className={cn(radius(theme.radius), "divide-y overflow-hidden border bg-card")}>
                {entries.map((entry) => (
                  <details key={entry.id} className="group/faq px-5 py-4">
                    <summary dir="auto" className="flex cursor-pointer list-none items-center justify-between gap-4 text-base font-medium [&::-webkit-details-marker]:hidden">
                      {blockText(entry, "question")}
                      <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open/faq:rotate-180" aria-hidden="true" />
                    </summary>
                    <p dir="auto" className="mt-3 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
                      {blockText(entry, "answer")}
                    </p>
                  </details>
                ))}
              </div>
            </Container>
          </section>
        );
      }

      case "cod-checkout": {
        const showBundles = section.settings.showBundles !== false;
        const showScarcity = section.settings.showScarcity !== false;
        const scarcityText =
          textSetting(section, "scarcityText") ||
          ui(
            "عرض اليوم: تبقّت 7 قطع فقط بالسعر الترويجي",
            "Offre du jour : plus que 7 pièces à ce prix",
            "Today's deal: only 7 left at offer price",
          );
        const ctaMotion = textSetting(section, "ctaMotion") || "shimmer";
        const ctaMotionClass =
          ctaMotion === "pulse"
            ? "sf-cta-pulse"
            : ctaMotion === "none"
              ? ""
              : "sf-cta-shimmer";
        const unitPrice = leadProduct?.price ?? 4500;
        const sampleHomeFee =
          theme.builder.shippingRules.find((r) => r.deliveryMode === "home")?.feeDzd ?? 600;
        const sampleDeskFee =
          theme.builder.shippingRules.find((r) => r.deliveryMode === "desk")?.feeDzd ?? 400;

        return (
          <section key={section.id} {...props} id="storefront-checkout" className={cn(props.className, space, "scroll-mt-20")}>
            <Container className={isLandingMode ? "max-w-3xl" : undefined}>
              <SectionHeading
                title={t("storefront.view.completeOrder")}
                embedded={isEmbeddedPreview}
                aside={
                  theme.checkout.showCodPromise ? (
                    <p dir="auto" className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                      <BadgeCheck className="size-4" style={{ color: "var(--sf-brand-text)" }} aria-hidden="true" />
                      {theme.checkout.codPromiseText || t("storefront.studio.defaultCodPromise")}
                    </p>
                  ) : null
                }
              />
              {renderCheckout ?? (
                <div
                  className={cn(
                    radius(theme.radius),
                    "space-y-5 border-2 bg-card p-5 shadow-md @min-[40rem]:p-7",
                  )}
                  style={{ borderColor: "color-mix(in srgb, var(--primary) 30%, var(--border))" }}
                >
                  {showScarcity ? (
                    <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs font-semibold">
                      <Flame className="sf-urgency-dot size-4 shrink-0 text-amber-500" aria-hidden="true" />
                      <span dir="auto">{scarcityText}</span>
                    </div>
                  ) : null}

                  {showBundles ? (
                    <div className="grid gap-2.5 @min-[40rem]:grid-cols-3">
                      {[
                        { qty: 1, title: ui("قطعة واحدة", "1 Pièce", "1 Piece"), price: unitPrice, badge: null, active: false },
                        { qty: 2, title: ui("قطعتان · وفر 15%", "2 Pièces · -15%", "2 Pieces · Save 15%"), price: Math.round(unitPrice * 1.7), badge: ui("الأكثر طلبًا", "Populaire", "Most popular"), active: true },
                        { qty: 3, title: ui("3 قطع · توصيل مجاني", "3 Pièces · Livraison offerte", "3 Pieces · Free shipping"), price: Math.round(unitPrice * 2.4), badge: ui("أفضل قيمة", "Meilleur choix", "Best value"), active: false },
                      ].map((tier) => (
                        <div
                          key={tier.qty}
                          className={cn(radius(theme.radius), "relative border p-3.5")}
                          style={
                            tier.active
                              ? {
                                  borderColor: "var(--primary)",
                                  background: "color-mix(in srgb, var(--primary) 8%, var(--card))",
                                  boxShadow: "0 0 0 1px var(--primary)",
                                }
                              : undefined
                          }
                        >
                          {tier.badge ? (
                            <span
                              className="absolute -top-2.5 end-3 rounded-full px-2 py-0.5 text-[10px] font-bold"
                              style={{ background: "var(--primary)", color: "var(--primary-foreground)" }}
                            >
                              {tier.badge}
                            </span>
                          ) : null}
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold">{tier.title}</span>
                            <span
                              className="flex size-4 items-center justify-center rounded-full border"
                              style={
                                tier.active
                                  ? { background: "var(--primary)", borderColor: "var(--primary)", color: "var(--primary-foreground)" }
                                  : undefined
                              }
                            >
                              {tier.active ? <Check className="size-2.5" aria-hidden="true" /> : null}
                            </span>
                          </div>
                          <p className="mt-1.5 text-sm font-bold tabular-nums">
                            {formatDZD(tier.price, locale)}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <div className="grid gap-3 @min-[40rem]:grid-cols-2">
                    <div className={cn(radius(theme.radius), "border bg-background px-3.5 py-2.5 text-xs text-muted-foreground")}>
                      {t("storefront.view.fullName")}
                    </div>
                    <div dir="ltr" className={cn(radius(theme.radius), "border bg-background px-3.5 py-2.5 text-xs text-muted-foreground")}>
                      05 55 12 34 56
                    </div>
                    <div className={cn(radius(theme.radius), "border bg-background px-3.5 py-2.5 text-xs text-muted-foreground")}>
                      {t("storefront.view.wilaya")} · 16 {ui("الجزائر", "Alger", "Algiers")}
                    </div>
                    <div className={cn(radius(theme.radius), "border bg-background px-3.5 py-2.5 text-xs text-muted-foreground")}>
                      {t("storefront.view.commune")}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div
                      className={cn(radius(theme.radius), "flex items-center justify-between gap-2 border p-3 text-xs font-semibold")}
                      style={{
                        borderColor: "var(--primary)",
                        background: "color-mix(in srgb, var(--primary) 8%, var(--card))",
                      }}
                    >
                      <span className="flex items-center gap-1.5">
                        <Home className="size-4" aria-hidden="true" />
                        {t("storefront.view.deliveryHome")}
                      </span>
                      <span className="tabular-nums">{formatDZD(sampleHomeFee, locale)}</span>
                    </div>
                    <div className={cn(radius(theme.radius), "flex items-center justify-between gap-2 border p-3 text-xs font-medium text-muted-foreground")}>
                      <span className="flex items-center gap-1.5">
                        <Store className="size-4" aria-hidden="true" />
                        {t("storefront.view.deliveryDesk")}
                      </span>
                      <span className="tabular-nums">{formatDZD(sampleDeskFee, locale)}</span>
                    </div>
                  </div>

                  <div
                    className={cn(
                      radius(theme.radius),
                      ctaMotionClass,
                      "flex min-h-12 w-full items-center justify-center gap-2 px-5 py-3 text-sm font-bold shadow-md",
                    )}
                    style={{ background: "var(--primary)", color: "var(--primary-foreground)" }}
                  >
                    <Truck className="size-4" aria-hidden="true" />
                    <span>{t("storefront.view.confirmOrder")}</span>
                  </div>
                </div>
              )}
            </Container>
          </section>
        );
      }

      case "support": {
        const authoredSupport = hasContact(theme.builder.contact) ? (
          <StorefrontContactBlock contact={theme.builder.contact} radiusValue={theme.radius} />
        ) : null;
        const support = authoredSupport ?? renderSupport;
        return support ? (
          <section key={section.id} {...props} id="storefront-contact" className={cn(props.className, space, "scroll-mt-20")}>
            <Container>
              <SectionHeading title={t("storefront.view.contactTitle")} embedded={isEmbeddedPreview} />
              {support}
            </Container>
          </section>
        ) : onInspectSection ? (
          <EmptyStudioSection key={section.id} section={section} props={props} label={t("storefront.studio.section.support")} />
        ) : null;
      }

      case "footer":
        return (
          <StorefrontFooter
            key={section.id}
            inspectProps={props}
            name={draft.name}
            tagline={textSetting(section, "tagline")}
          />
        );
    }
  }

  return (
    <div
      data-storefront-root="true"
      data-sf-scheme={storefrontScheme(theme)}
      data-storefront-template={theme.template}
      className="@container min-h-full"
      style={storefrontThemeStyle(theme)}
    >
      {bodySections.map(renderSection)}
      {/* FD-061 EX-4: approved order-verified reviews ride below the composed
          sections. Studio previews pass nothing, so the slot is invisible to
          the seller authoring surface. */}
      {renderReviews ? <Container className={space}>{renderReviews}</Container> : null}
      {footerSections.map(renderSection)}
      {stickyMobileCta && leadProduct ? (
        <div
          className="sticky bottom-0 z-20 flex items-center justify-between gap-3 border-t px-4 py-3 backdrop-blur-md @min-[40rem]:hidden"
          style={{ background: "color-mix(in srgb, var(--background) 92%, transparent)" }}
        >
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-muted-foreground">{leadProduct.name}</p>
            <p className="text-sm font-bold tabular-nums">{formatDZD(leadProduct.price, locale)}</p>
          </div>
          <span
            className={cn(radius(theme.radius), "sf-cta-shimmer shrink-0 px-4 py-2 text-xs font-bold shadow-sm")}
            style={{ background: "var(--primary)", color: "var(--primary-foreground)" }}
          >
            {t("storefront.studio.orderNow")}
          </span>
        </div>
      ) : null}
    </div>
  );
}
