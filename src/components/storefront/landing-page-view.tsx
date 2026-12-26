"use client";

import { useMemo, useState } from "react";
import {
  BadgeCheck,
  Check,
  CheckCircle2,
  Flame,
  Home,
  Loader2,
  MessageCircle,
  PhoneCall,
  ShieldCheck,
  Sparkles,
  Store,
  Truck,
} from "lucide-react";

import { UserText } from "@/components/i18n/user-text";
import { StorefrontLanguageSwitcher } from "@/components/storefront/storefront-language-switcher";
import {
  StorefrontLocaleProvider,
  useStorefrontI18n,
} from "@/components/storefront/storefront-locale-provider";
import { whatsappHref } from "@/components/storefront/storefront-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WilayaCommuneSelect } from "@/components/shared/wilaya-commune-select";
import type { PublicLandingPage } from "@/lib/storefront/landing-page-service";
import type { StorefrontConfig } from "@/lib/storefront/service";
import { storefrontScheme, storefrontThemeStyle } from "@/lib/storefront/storefront-tokens";
import {
  DZ_PHONE_PLACEHOLDER,
  formatDZPhone,
  isValidDZMobilePhone,
  normalizeDZPhone,
} from "@/lib/validation/phone";
import { cn, formatDZD } from "@/lib/utils";
import wilayasData from "../../../data/wilayas.json";

/**
 * High-converting Algerian COD per-product landing page funnel:
 * branded with the seller's real storefront theme tokens, full-width image
 * stack, interactive quantity bundle cards, clickable Home vs Stop-Desk
 * delivery cards with live wilaya shipping fees, animated shimmer CTA,
 * sticky mobile order bar, and celebratory confirmation.
 */

interface LandingPageViewProps {
  config: StorefrontConfig;
  page: PublicLandingPage;
  initialLocale: string;
}

interface SubmitResult {
  ok: boolean;
  orderNumber: string | null;
  message: string | null;
}

function parseLegacyImages(images: string | null): string[] {
  if (!images) return [];
  try {
    const parsed = JSON.parse(images) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter(
          (url): url is string =>
            typeof url === "string" && (url.startsWith("/uploads/") || url.startsWith("https://")),
        )
      : [];
  } catch {
    return [];
  }
}

export function LandingPageView({ config, page, initialLocale }: LandingPageViewProps) {
  return (
    <StorefrontLocaleProvider initialLocale={initialLocale as never}>
      <div
        data-storefront-root="true"
        data-storefront-public="true"
        data-storefront-template={config.theme.template}
        data-sf-scheme={storefrontScheme(config.theme)}
        className="min-h-dvh"
        style={storefrontThemeStyle(config.theme)}
      >
        <LandingPageBody config={config} page={page} />
      </div>
    </StorefrontLocaleProvider>
  );
}

function LandingPageBody({
  config,
  page,
}: {
  config: StorefrontConfig;
  page: PublicLandingPage;
}) {
  const { t, locale } = useStorefrontI18n();
  const lang = locale.startsWith("ar") ? "ar" : locale.startsWith("fr") ? "fr" : "en";
  const ui = (ar: string, fr: string, en: string) =>
    lang === "ar" ? ar : lang === "fr" ? fr : en;

  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [variantId, setVariantId] = useState<string>("");
  const [quantity, setQuantity] = useState(1);
  const [form, setForm] = useState({
    name: "",
    phone: "",
    wilaya: "",
    commune: "",
    address: "",
    notes: "",
    website: "",
    deliveryMode: "home" as "home" | "desk",
  });

  const variant = useMemo(
    () => page.product.variants.find((candidate) => candidate.id === variantId) ?? null,
    [page.product.variants, variantId],
  );
  const unitPrice = variant?.price ?? page.product.price;
  const stock = variant?.stock ?? page.product.stock;
  const available = stock > 0;
  const lowStock = available && stock <= 12;
  const stackImages = page.images.length > 0
    ? page.images.map((image) => ({ url: image.url, alt: image.altText, width: image.width, height: image.height }))
    : parseLegacyImages(page.product.images).map((url) => ({ url, alt: null, width: null, height: null }));

  const submissionStorageKey = `sf-storefront-submission:${config.slug}`;
  const wilayaCode = useMemo(
    () =>
      (wilayasData as Array<{ code: number; name: string }>).find(
        (wilaya) => wilaya.name === form.wilaya,
      )?.code.toString().padStart(2, "0"),
    [form.wilaya],
  );
  const homeRule = config.theme.builder.shippingRules.find(
    (rule) => rule.wilayaCode === wilayaCode && rule.deliveryMode === "home",
  );
  const deskRule = config.theme.builder.shippingRules.find(
    (rule) => rule.wilayaCode === wilayaCode && rule.deliveryMode === "desk",
  );
  const shippingRule = form.deliveryMode === "home" ? homeRule : deskRule;
  const shippingDzd = shippingRule?.feeDzd ?? 0;
  const total = unitPrice * quantity + shippingDzd;
  const whatsappNumber = config.theme.builder.contact.whatsapp?.trim() || "";

  function submissionId(): string {
    try {
      const stored = window.localStorage.getItem(submissionStorageKey);
      if (stored && /^[0-9a-f-]{36}$/i.test(stored)) return stored;
      const created = crypto.randomUUID();
      window.localStorage.setItem(submissionStorageKey, created);
      return created;
    } catch {
      return crypto.randomUUID();
    }
  }

  function updateForm(field: keyof typeof form, value: string) {
    setForm((previous) => ({ ...previous, [field]: value }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setErrorCode(null);

    if (!form.name.trim()) {
      setErrorCode("nameRequired");
      return;
    }
    const phone = normalizeDZPhone(form.phone);
    if (!isValidDZMobilePhone(phone)) {
      setErrorCode("phoneInvalid");
      return;
    }
    if (!form.wilaya || !form.commune || !form.address.trim()) {
      setErrorCode("addressRequired");
      return;
    }

    setSubmitting(true);
    setResult(null);
    try {
      const response = await fetch("/api/storefront/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: config.slug,
          submissionId: submissionId(),
          landingPageSlug: page.slug,
          customer: {
            name: form.name.trim(),
            phone,
            wilaya: form.wilaya,
            commune: form.commune,
            address: form.address.trim(),
          },
          items: [
            {
              productId: page.product.id,
              productVariantId: variant?.id ?? null,
              quantity,
            },
          ],
          notes: form.notes.trim() || undefined,
          deliveryMode: form.deliveryMode,
          website: form.website || undefined,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        orderNumber?: string;
        message?: string;
        error?: string;
      };
      if (!response.ok || !payload.ok) {
        setErrorCode(
          payload.error === "delivery_unavailable" ? "deliveryUnavailable" : "orderFailed",
        );
        return;
      }
      setResult({
        ok: true,
        orderNumber: payload.orderNumber ?? null,
        message: payload.message ?? null,
      });
    } catch {
      setErrorCode("connectionFailed");
    } finally {
      setSubmitting(false);
    }
  }

  if (result?.ok) {
    const confettiDots = [
      { cx: "-56px", cy: "-44px", bg: "var(--primary)" },
      { cx: "56px", cy: "-40px", bg: "var(--sf-accent)" },
      { cx: "-36px", cy: "-62px", bg: "#10B981" },
      { cx: "40px", cy: "-58px", bg: "#F59E0B" },
      { cx: "-64px", cy: "12px", bg: "var(--sf-accent)" },
      { cx: "64px", cy: "14px", bg: "var(--primary)" },
    ];
    return (
      <main className="max-sm:[--control-height:2.75rem] mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center gap-5 px-4 py-12 text-center">
        <div className="relative flex items-center justify-center">
          {confettiDots.map((dot, idx) => (
            <span
              key={idx}
              aria-hidden="true"
              className="sf-confetti-dot pointer-events-none absolute size-2.5 rounded-full"
              style={{
                background: dot.bg,
                ["--sf-cx" as string]: dot.cx,
                ["--sf-cy" as string]: dot.cy,
              }}
            />
          ))}
          <span className="sf-celebrate-pop flex size-20 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 ring-4 ring-emerald-500/15">
            <CheckCircle2 className="size-11" aria-hidden="true" />
          </span>
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-bold tracking-tight">{t("storefront.view.orderConfirmed")}</h1>
          <p className="text-sm text-muted-foreground">
            {result.message ?? t("storefront.view.orderSuccessMessage")}
          </p>
        </div>
        {result.orderNumber ? (
          <div className="w-full rounded-xl border bg-card p-4 shadow-sm">
            <p className="text-xs text-muted-foreground">{t("storefront.view.orderNumber")}</p>
            <p dir="ltr" className="mt-1 font-mono text-xl font-bold tracking-wide">
              {result.orderNumber}
            </p>
          </div>
        ) : null}
        <Button
          variant="outline"
          onClick={() => {
            setResult(null);
            setQuantity(1);
          }}
        >
          {t("storefront.view.anotherOrder")}
        </Button>
      </main>
    );
  }

  return (
    <>
      {/* Top branded announcement ribbon */}
      <div
        className="px-4 py-2 text-center text-xs font-semibold"
        style={{ background: "var(--primary)", color: "var(--primary-foreground)" }}
      >
        {config.theme.announcement.enabled && config.theme.announcement.text
          ? config.theme.announcement.text
          : ui(
              "الدفع عند الاستلام · تأكيد هاتفي مجاني · توصيل سريع لـ 58 ولاية",
              "Paiement à la livraison · Confirmation gratuite · 58 Wilayas",
              "Cash on Delivery · Free phone confirmation · Fast 58-Wilaya delivery",
            )}
      </div>

      {/* Compact store header bar */}
      <div className="mx-auto flex w-full max-w-2xl items-center justify-between px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="flex size-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold"
            style={{ background: "var(--primary)", color: "var(--primary-foreground)" }}
          >
            {config.name.trim().charAt(0).toUpperCase()}
          </span>
          <span className="truncate text-sm font-semibold">{config.name}</span>
        </div>
        <StorefrontLanguageSwitcher />
      </div>

      <main className="max-sm:[--control-height:2.75rem] mx-auto w-full max-w-2xl px-4 pb-28">
        {/* Full-width conversion image stack */}
        {stackImages.length > 0 ? (
          <section aria-label={page.name} className="overflow-hidden rounded-2xl border bg-card shadow-sm">
            {stackImages.map((image, index) => (
              // eslint-disable-next-line @next/next/no-img-element -- buyer surface serves immutable uploads
              <img
                key={`${image.url}-${index}`}
                src={image.url}
                alt={image.alt ?? page.product.name}
                width={image.width ?? undefined}
                height={image.height ?? undefined}
                style={{ marginBottom: index < stackImages.length - 1 ? page.imageGap : 0 }}
                className="w-full object-cover"
                loading={index === 0 ? "eager" : "lazy"}
              />
            ))}
          </section>
        ) : null}

        {/* Product offer header */}
        <section className="mt-6 space-y-3 rounded-2xl border bg-card p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-bold tracking-tight">
                <UserText text={page.product.name} />
              </h1>
              <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <ShieldCheck className="size-4" style={{ color: "var(--sf-brand-text-on-surface)" }} aria-hidden="true" />
                {t("storefront.view.landing.codBadge")}
              </p>
            </div>
            <div className="text-end">
              <p
                className="text-2xl font-bold tabular-nums"
                style={{ color: "var(--sf-brand-text-on-surface)" }}
              >
                {formatDZD(unitPrice, locale)}
              </p>
              {!available ? (
                <p className="text-xs font-semibold text-destructive">
                  {t("storefront.view.landing.soldOut")}
                </p>
              ) : null}
            </div>
          </div>

          {lowStock ? (
            <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-medium">
              <Flame className="sf-urgency-dot size-4 shrink-0 text-amber-600" aria-hidden="true" />
              <span>
                {ui(
                  `عرض محدود: تبقّت ${stock} قطع فقط في المخزون`,
                  `Offre limitée : plus que ${stock} pièces en stock`,
                  `Limited offer: only ${stock} left in stock`,
                )}
              </span>
            </div>
          ) : null}

          <div className="grid grid-cols-3 gap-2 pt-1 text-center text-[11px] font-medium text-muted-foreground">
            <div className="flex flex-col items-center gap-1 rounded-xl bg-muted/40 px-2 py-2">
              <BadgeCheck className="size-4" style={{ color: "var(--sf-brand-text-on-surface)" }} aria-hidden="true" />
              <span>{ui("الدفع عند الاستلام", "Paiement COD", "Cash on Delivery")}</span>
            </div>
            <div className="flex flex-col items-center gap-1 rounded-xl bg-muted/40 px-2 py-2">
              <Truck className="size-4" style={{ color: "var(--sf-brand-text-on-surface)" }} aria-hidden="true" />
              <span>{ui("58 ولاية", "58 Wilayas", "58 Wilayas")}</span>
            </div>
            <div className="flex flex-col items-center gap-1 rounded-xl bg-muted/40 px-2 py-2">
              <PhoneCall className="size-4" style={{ color: "var(--sf-brand-text-on-surface)" }} aria-hidden="true" />
              <span>{ui("تأكيد مجاني", "Appel gratuit", "Free call confirm")}</span>
            </div>
          </div>
        </section>

        {/* High-converting 1-step COD Order Form */}
        <form
          id="lp-order-form"
          noValidate
          onSubmit={handleSubmit}
          className="mt-5 space-y-5 rounded-2xl border-2 bg-card p-5 shadow-md"
          style={{ borderColor: "color-mix(in srgb, var(--primary) 32%, var(--border))" }}
          aria-label={t("storefront.view.landing.orderFormLabel")}
        >
          <div className="flex items-center justify-between gap-2 border-b pb-3">
            <div>
              <h2 className="text-lg font-bold">
                {ui("أكمل طلبك الآن", "Commandez en 1 étape", "Complete Your Order")}
              </h2>
              <p className="text-xs text-muted-foreground">
                {ui("أدخل معلوماتك وسنتصل بك لتأكيد الطلب فورًا", "Remplissez le formulaire, nous confirmons par téléphone", "Fill in your details and pay cash upon delivery")}
              </p>
            </div>
            <Sparkles className="size-5 shrink-0" style={{ color: "var(--sf-brand-text-on-surface)" }} aria-hidden="true" />
          </div>

          {/* Interactive Quantity Bundle Cards */}
          <div className="space-y-2">
            <Label>{t("storefront.view.landing.quantity")}</Label>
            <div className="grid gap-2 sm:grid-cols-3">
              {[1, 2, 3].map((qty) => {
                const selected = quantity === qty;
                return (
                  <button
                    key={qty}
                    type="button"
                    onClick={() => setQuantity(qty)}
                    className={cn(
                      "relative flex flex-col items-start rounded-xl border p-3 text-start transition-colors",
                      selected ? "ring-2" : "border-border hover:border-foreground/30",
                    )}
                    style={
                      selected
                        ? {
                            borderColor: "var(--primary)",
                            background: "color-mix(in srgb, var(--primary) 8%, var(--card))",
                            boxShadow: "0 0 0 1px var(--primary)",
                          }
                        : undefined
                    }
                  >
                    {qty === 2 ? (
                      <span
                        className="absolute -top-2.5 end-2.5 rounded-full px-2 py-0.5 text-[10px] font-bold"
                        style={{ background: "var(--primary)", color: "var(--primary-foreground)" }}
                      >
                        {ui("الأكثر طلبًا", "Populaire", "Popular")}
                      </span>
                    ) : null}
                    <div className="flex w-full items-center justify-between gap-1">
                      <span className="text-sm font-bold">
                        {qty === 1
                          ? ui("قطعة واحدة", "1 Pièce", "1 Piece")
                          : qty === 2
                            ? ui("قطعتان", "2 Pièces", "2 Pieces")
                            : ui("3 قطع", "3 Pièces", "3 Pieces")}
                      </span>
                      <span
                        className="flex size-4 items-center justify-center rounded-full border"
                        style={
                          selected
                            ? { background: "var(--primary)", borderColor: "var(--primary)", color: "var(--primary-foreground)" }
                            : undefined
                        }
                      >
                        {selected ? <Check className="size-2.5" aria-hidden="true" /> : null}
                      </span>
                    </div>
                    <span className="mt-1 text-xs font-semibold tabular-nums text-muted-foreground">
                      {formatDZD(unitPrice * qty, locale)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tactile Variant Pills */}
          {page.product.variants.length > 0 ? (
            <div className="space-y-2">
              <Label>{t("storefront.view.landing.variant")}</Label>
              <div className="flex flex-wrap gap-2">
                {page.product.variants.map((candidate) => {
                  const selected = variantId === candidate.id;
                  return (
                    <button
                      key={candidate.id}
                      type="button"
                      onClick={() => setVariantId(candidate.id)}
                      className={cn(
                        "min-h-11 rounded-xl border px-3.5 py-2 text-sm font-medium transition-colors",
                        selected ? "font-semibold" : "border-border hover:border-foreground/30",
                      )}
                      style={
                        selected
                          ? {
                              background: "var(--primary)",
                              borderColor: "var(--primary)",
                              color: "var(--primary-foreground)",
                            }
                          : undefined
                      }
                    >
                      {candidate.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Customer fields */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="lp-name">{t("storefront.view.fullName")} *</Label>
              <Input
                id="lp-name"
                value={form.name}
                onChange={(event) => updateForm("name", event.target.value)}
                autoComplete="name"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lp-phone">{t("storefront.view.phone")} *</Label>
              <Input
                id="lp-phone"
                type="tel"
                inputMode="tel"
                dir="ltr"
                placeholder={DZ_PHONE_PLACEHOLDER}
                value={form.phone}
                onChange={(event) => updateForm("phone", formatDZPhone(event.target.value))}
                autoComplete="tel-national"
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <WilayaCommuneSelect
              wilaya={form.wilaya}
              commune={form.commune}
              onWilayaChange={(value) => updateForm("wilaya", value)}
              onCommuneChange={(value) => updateForm("commune", value)}
              wilayaLabel={`${t("storefront.view.wilaya")} *`}
              communeLabel={`${t("storefront.view.commune")} *`}
              locale={locale}
            />
          </div>

          {/* Clickable Home vs Stop-Desk Delivery Cards */}
          <div className="space-y-2">
            <Label>{t("storefront.view.deliveryMode")}</Label>
            <div className="grid grid-cols-2 gap-3">
              {([
                {
                  id: "home" as const,
                  icon: Home,
                  label: t("storefront.view.deliveryHome"),
                  fee: homeRule?.feeDzd,
                },
                {
                  id: "desk" as const,
                  icon: Store,
                  label: t("storefront.view.deliveryDesk"),
                  fee: deskRule?.feeDzd,
                },
              ]).map(({ id, icon: Icon, label, fee }) => {
                const selected = form.deliveryMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => updateForm("deliveryMode", id)}
                    className={cn(
                      "flex min-h-11 flex-col items-start gap-1 rounded-xl border p-3 text-start transition-colors",
                      selected ? "font-semibold" : "border-border hover:border-foreground/30",
                    )}
                    style={
                      selected
                        ? {
                            borderColor: "var(--primary)",
                            background: "color-mix(in srgb, var(--primary) 8%, var(--card))",
                            boxShadow: "0 0 0 1px var(--primary)",
                          }
                        : undefined
                    }
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <Icon className="size-4" style={selected ? { color: "var(--sf-brand-text-on-surface)" } : undefined} aria-hidden="true" />
                      {fee !== undefined ? (
                        <span className="text-xs font-bold tabular-nums">
                          {fee === 0 ? ui("مجاني", "Gratuit", "Free") : formatDZD(fee, locale)}
                        </span>
                      ) : null}
                    </div>
                    <span className="text-sm">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="lp-address">{t("storefront.view.address")} *</Label>
            <Input
              id="lp-address"
              value={form.address}
              onChange={(event) => updateForm("address", event.target.value)}
              autoComplete="street-address"
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="lp-notes">{t("storefront.view.notes")}</Label>
            <Input
              id="lp-notes"
              value={form.notes}
              onChange={(event) => updateForm("notes", event.target.value)}
            />
          </div>

          {/* Honeypot — visually hidden, bots only. */}
          <div className="sr-only" aria-hidden="true">
            <Label htmlFor="lp-website">{t("storefront.view.honeypot")}</Label>
            <Input
              id="lp-website"
              tabIndex={-1}
              autoComplete="off"
              value={form.website}
              onChange={(event) => updateForm("website", event.target.value)}
            />
          </div>

          <div className="space-y-2 rounded-xl border bg-muted/40 p-4 text-sm">
            <div className="flex items-center justify-between text-muted-foreground">
              <span>{page.product.name} × {quantity}</span>
              <span className="tabular-nums">{formatDZD(unitPrice * quantity, locale)}</span>
            </div>
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <Truck className="size-4" aria-hidden="true" />
                {t("storefront.view.shipping")}
              </span>
              <span className="tabular-nums">{formatDZD(shippingDzd, locale)}</span>
            </div>
            <div className="flex items-center justify-between border-t pt-2 text-base font-bold">
              <span>{t("storefront.view.total")}</span>
              <span className="tabular-nums" style={{ color: "var(--sf-brand-text-on-surface)" }}>
                {formatDZD(total, locale)}
              </span>
            </div>
          </div>

          {errorCode ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {t(
                errorCode === "deliveryUnavailable"
                  ? "storefront.view.error.deliveryUnavailable"
                  : errorCode === "phoneInvalid"
                    ? "storefront.view.error.phoneInvalid"
                    : errorCode === "addressRequired"
                      ? "storefront.view.error.addressRequired"
                      : errorCode === "connectionFailed"
                        ? "storefront.view.error.connectionFailed"
                        : "storefront.view.error.orderFailed",
              )}
            </p>
          ) : null}

          <Button
            type="submit"
            size="lg"
            className="sf-cta-shimmer h-12 w-full rounded-xl text-base font-bold shadow-md"
            disabled={submitting}
          >
            {submitting ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                {t("storefront.view.sending")}
              </>
            ) : (
              <>
                <CheckCircle2 className="size-5" aria-hidden="true" />
                {t("storefront.view.confirmOrder")} · {formatDZD(total, locale)}
              </>
            )}
          </Button>

          {whatsappNumber ? (
            <a
              href={whatsappHref(whatsappNumber)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/15 dark:text-emerald-400"
            >
              <MessageCircle className="size-4" aria-hidden="true" />
              {ui("اطلب بسرعة عبر واتساب", "Commander via WhatsApp", "Quick order via WhatsApp")}
            </a>
          ) : null}
        </form>
      </main>

      {/* Sticky mobile bottom CTA bar */}
      <div
        className="fixed inset-x-0 bottom-0 z-30 border-t px-4 py-3 shadow-lg backdrop-blur-md sm:hidden"
        style={{ background: "color-mix(in srgb, var(--background) 92%, transparent)" }}
      >
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-xs text-muted-foreground">{page.product.name}</p>
            <p className="text-base font-bold tabular-nums">{formatDZD(total, locale)}</p>
          </div>
          <a
            href="#lp-order-form"
            className="sf-cta-shimmer inline-flex h-11 shrink-0 items-center justify-center rounded-xl px-5 text-sm font-bold shadow-sm"
            style={{ background: "var(--primary)", color: "var(--primary-foreground)" }}
          >
            {t("storefront.view.confirmOrder")}
          </a>
        </div>
      </div>
    </>
  );
}
