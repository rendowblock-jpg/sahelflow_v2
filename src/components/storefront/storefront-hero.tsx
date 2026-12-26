"use client";

import { ArrowRight, Package, ShieldCheck, Star } from "lucide-react";

import { UserText } from "@/components/i18n/user-text";
import { useStorefrontI18n } from "@/components/storefront/storefront-locale-provider";
import {
  Container,
  radius,
  type InspectProps,
} from "@/components/storefront/storefront-parts";
import {
  isStorefrontStyleId,
  type StorefrontTheme,
} from "@/lib/storefront/presentation-types";
import { cn, formatDZD } from "@/lib/utils";
import type { StorefrontStudioProduct } from "./studio/studio-types";
import { studioImageUrl } from "./studio/studio-types";

/**
 * The store's opening statement. Supports custom banner photography,
 * social-proof trust pills, CTA motion styles (shimmer / pulse), and
 * true single-product COD landing-page spotlight mode when `theme.mode === "landing"`.
 */
export function StorefrontHero({
  theme,
  name,
  description,
  products,
  embedded,
  inspectProps,
  bannerUrl,
  socialProof,
  ctaMotion = "shimmer",
}: {
  theme: StorefrontTheme;
  name: string;
  description: string;
  products: readonly StorefrontStudioProduct[];
  embedded: boolean;
  inspectProps: InspectProps;
  bannerUrl?: string;
  socialProof?: string;
  ctaMotion?: string;
}) {
  const { t, locale } = useStorefrontI18n();
  const isLandingMode =
    isStorefrontStyleId(theme.template) && (theme.mode ?? "landing") === "landing";
  const style = theme.hero.style;
  const images = products
    .map((product) => ({ product, url: studioImageUrl(product.images) }))
    .filter((entry): entry is { product: StorefrontStudioProduct; url: string } =>
      Boolean(entry.url),
    );
  const customBanner =
    bannerUrl && (/^https:\/\//i.test(bannerUrl) || bannerUrl.startsWith("/uploads/"))
      ? bannerUrl
      : null;
  const leadProduct = products[0] ?? null;

  const eyebrow =
    theme.hero.eyebrow ||
    (style === "centered"
      ? t("storefront.studio.payOnDelivery")
      : t("storefront.studio.algeriaCod"));
  const headline =
    theme.hero.headline || (isLandingMode && leadProduct ? leadProduct.name : name);
  const body = theme.hero.body || description;
  const cta =
    theme.hero.ctaLabel ||
    (isLandingMode || style === "centered"
      ? t("storefront.studio.orderNow")
      : t("storefront.studio.shopNow"));
  const ctaHref = isLandingMode ? "#storefront-checkout" : "#storefront-catalog";
  const Heading = embedded ? "h2" : "h1";
  const motionClass =
    ctaMotion === "pulse"
      ? "sf-cta-pulse"
      : ctaMotion === "none"
        ? ""
        : "sf-cta-shimmer";
  const button = cn(
    radius(theme.radius),
    motionClass,
    "inline-flex min-h-12 items-center gap-2 px-7 text-sm font-bold shadow-md transition-transform hover:-translate-y-0.5",
  );

  if (style === "centered") {
    return (
      <section {...inspectProps} className={cn(inspectProps.className, "py-6 @min-[40rem]:py-8")}>
        <Container>
          <div
            className={cn(
              radius(theme.radius),
              "relative overflow-hidden px-6 py-14 text-center @min-[40rem]:px-12 @min-[40rem]:py-20",
            )}
            style={{ background: "var(--primary)", color: "var(--primary-foreground)" }}
          >
            {customBanner ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element -- seller custom hero banner */}
                <img
                  src={customBanner}
                  alt={headline}
                  className="pointer-events-none absolute inset-0 size-full object-cover opacity-25 mix-blend-luminosity"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-black/20"
                />
              </>
            ) : null}
            <div className="relative z-10">
              {socialProof ? (
                <p
                  dir="auto"
                  className="mx-auto mb-4 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1 text-xs font-semibold backdrop-blur-sm"
                >
                  <Star className="size-3.5 fill-current" aria-hidden="true" />
                  <span>{socialProof}</span>
                </p>
              ) : null}
              <p dir="auto" className="text-xs font-semibold uppercase tracking-[0.16em] opacity-85">
                <UserText text={eyebrow} />
              </p>
              <Heading
                dir="auto"
                className="mx-auto mt-4 max-w-3xl text-4xl font-semibold leading-[1.06] tracking-tight @min-[40rem]:text-5xl @5xl:text-6xl"
                style={{ color: "inherit" }}
              >
                <UserText text={headline} />
              </Heading>
              {body ? (
                <p dir="auto" className="mx-auto mt-5 max-w-xl text-base leading-7 opacity-90 @min-[40rem]:text-lg">
                  {body}
                </p>
              ) : null}
              {isLandingMode && leadProduct && theme.showPrices ? (
                <p className="mt-5 text-2xl font-bold tabular-nums opacity-95">
                  {formatDZD(leadProduct.price, locale)}
                </p>
              ) : null}
              <a
                href={ctaHref}
                className={cn(button, "mt-8")}
                style={{ background: "var(--primary-foreground)", color: "var(--primary)" }}
              >
                {cta}
                <ArrowRight className="size-4 icon-rtl-flip" aria-hidden="true" />
              </a>
            </div>
          </div>
        </Container>
      </section>
    );
  }

  const featured = customBanner
    ? { url: customBanner, alt: headline }
    : images[0]
      ? { url: images[0].url, alt: images[0].product.name }
      : null;
  const mosaic = images.slice(0, 3);

  return (
    <section {...inspectProps} className={cn(inspectProps.className, "py-10 @min-[40rem]:py-16 @5xl:py-20")}>
      <Container className="grid items-center gap-10 @5xl:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] @5xl:gap-16">
        <div>
          {socialProof ? (
            <div
              dir="auto"
              className="mb-4 inline-flex items-center gap-1.5 rounded-full border bg-card px-3.5 py-1.5 text-xs font-semibold shadow-xs"
            >
              <Star className="size-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
              <span>{socialProof}</span>
            </div>
          ) : null}
          <p
            dir="auto"
            className="text-xs font-semibold uppercase tracking-[0.16em]"
            style={{ color: "var(--sf-brand-text)" }}
          >
            <UserText text={eyebrow} />
          </p>
          <Heading
            dir="auto"
            className="mt-3 text-4xl font-semibold leading-[1.06] tracking-tight @min-[40rem]:text-5xl @5xl:text-6xl"
          >
            <UserText text={headline} />
          </Heading>
          {body ? (
            <p dir="auto" className="mt-5 max-w-xl text-base leading-7 text-muted-foreground @min-[40rem]:text-lg">
              {body}
            </p>
          ) : null}

          {isLandingMode && leadProduct && theme.showPrices ? (
            <div className="mt-6 flex flex-wrap items-baseline gap-3">
              <span
                className="text-3xl font-bold tabular-nums"
                style={{ color: "var(--sf-brand-text)" }}
              >
                {formatDZD(leadProduct.price, locale)}
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
                <ShieldCheck className="size-4" style={{ color: "var(--sf-brand-text)" }} aria-hidden="true" />
                {t("storefront.studio.cashOnDelivery")}
              </span>
            </div>
          ) : null}

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <a
              href={ctaHref}
              className={button}
              style={{ background: "var(--primary)", color: "var(--primary-foreground)" }}
            >
              {cta}
              <ArrowRight className="size-4 icon-rtl-flip" aria-hidden="true" />
            </a>
          </div>
        </div>

        {style === "split" || customBanner || isLandingMode ? (
          <HeroMedia
            radiusValue={theme.radius}
            url={featured?.url ?? null}
            alt={featured?.alt ?? name}
            className="aspect-[4/5] shadow-lg @min-[40rem]:aspect-[5/4] @5xl:aspect-[4/5]"
          />
        ) : mosaic[0] && mosaic[1] ? (
          <div className="grid grid-cols-2 gap-3 @min-[40rem]:gap-4">
            <HeroMedia
              radiusValue={theme.radius}
              url={mosaic[0].url}
              alt={mosaic[0].product.name}
              className="row-span-2 aspect-[3/4] h-full shadow-md"
            />
            <HeroMedia
              radiusValue={theme.radius}
              url={mosaic[1].url}
              alt={mosaic[1].product.name}
              className="aspect-square shadow-sm"
            />
            <HeroMedia
              radiusValue={theme.radius}
              url={mosaic[2]?.url ?? null}
              alt={mosaic[2]?.product.name ?? name}
              className="aspect-square shadow-sm"
            />
          </div>
        ) : (
          <HeroMedia
            radiusValue={theme.radius}
            url={featured?.url ?? null}
            alt={featured?.alt ?? name}
            className="aspect-[5/4] shadow-md"
          />
        )}
      </Container>
    </section>
  );
}

function HeroMedia({
  url,
  alt,
  radiusValue,
  className,
}: {
  url: string | null;
  alt: string;
  radiusValue: StorefrontTheme["radius"];
  className?: string;
}) {
  return (
    <div
      data-sf-media="true"
      className={cn(radius(radiusValue), "relative w-full overflow-hidden", className)}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- seller media, bounded by storefront media authority
        <img src={url} alt={alt} className="absolute inset-0 size-full object-cover" />
      ) : (
        <div
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center"
          style={{
            background:
              "radial-gradient(120% 90% at 20% 10%, color-mix(in srgb, var(--primary) 22%, transparent), transparent 60%), radial-gradient(90% 80% at 90% 90%, color-mix(in srgb, var(--sf-accent) 26%, transparent), transparent 55%)",
          }}
        >
          <Package className="size-14 opacity-40" style={{ color: "var(--sf-placeholder-ink)" }} />
        </div>
      )}
    </div>
  );
}
