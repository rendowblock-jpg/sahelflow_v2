"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  BadgeCheck,
  Check,
  CheckCircle2,
  Gift,
  Home,
  Loader2,
  Mail,
  MapPin,
  MessageCircle,
  Minus,
  Phone,
  Plus,
  ShoppingCart,
  Star,
  Store,
  Trash2,
} from "lucide-react";

import { StorefrontRenderer } from "@/components/storefront/storefront-renderer";
import { StorefrontLanguageSwitcher } from "@/components/storefront/storefront-language-switcher";
import {
  StorefrontLocaleProvider,
  useStorefrontI18n,
} from "@/components/storefront/storefront-locale-provider";
import {
  StorefrontCheckoutGates,
  useStorefrontGates,
} from "@/components/storefront/storefront-checkout-gates";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WilayaCommuneSelect } from "@/components/shared/wilaya-commune-select";
import type { Locale } from "@/lib/i18n";
import type { StorefrontConfig } from "@/lib/storefront/service";
import { createStorefrontStudioDraft } from "@/lib/storefront/studio-draft";
import {
  DZ_PHONE_PLACEHOLDER,
  formatDZPhone,
  isValidDZMobilePhone,
  normalizeDZPhone,
} from "@/lib/validation/phone";
import { storefrontScheme, storefrontThemeStyle } from "@/lib/storefront/storefront-tokens";
import { cn, formatDZD } from "@/lib/utils";
import { studioImageUrl } from "./studio/studio-types";
import wilayasData from "../../../data/wilayas.json";

interface StorefrontVariant {
  id: string;
  name: string;
  price: number | null;
  stock: number;
  isActive: boolean;
}

interface StorefrontProduct {
  id: string;
  name: string;
  price: number;
  sku: string | null;
  images: string | null;
  stock: number;
  productVariants: StorefrontVariant[];
}

interface CartItem {
  key: string;
  product: StorefrontProduct;
  variant: StorefrontVariant | null;
  quantity: number;
}

interface StorefrontViewProps {
  config: StorefrontConfig;
  products: StorefrontProduct[];
  /** FD-061 EX-4: approved order-verified reviews (public projection — never an order UUID). */
  reviews: StorefrontReview[];
  /**
   * Buyer locale resolved by the storefront RSC
   * (?lang= > sf-storefront-locale cookie > Accept-Language > fr). The
   * storefront never inherits the seller dashboard locale.
   */
  initialLocale: Locale;
}

interface StorefrontViewBodyProps {
  config: StorefrontConfig;
  products: StorefrontProduct[];
}

/** FD-061 EX-4: public review projection (order-identity-free by construction). */
interface StorefrontReview {
  id: string;
  productId: string;
  productName: string;
  authorName: string;
  rating: number;
  body: string;
  submittedAt: string;
}

/**
 * FD-061 EX-4: review context captured from a successful checkout — the
 * facts a real buyer holds (order number + their own phone), never an
 * order UUID.
 */
interface ReviewContext {
  orderNumber: string;
  phone: string;
  name: string;
  items: { productId: string; productName: string }[];
}

/** FD-061 EX-4: buyer-facing tier preview (from /api/storefront/offers/evaluate). */
interface TierPreview {
  applied: boolean;
  reward:
    | { type: "free_shipping" }
    | { type: "product"; productName: string; quantity: number }
    | null;
}

interface SubmitResult {
  ok: boolean;
  message: string;
  orderNumber?: string;
  review?: ReviewContext;
  rewardApplied?: TierPreview["reward"];
}

function cartKey(productId: string, variantId: string | null): string {
  return `${productId}:${variantId ?? "base"}`;
}

function itemPrice(item: Pick<CartItem, "product" | "variant">): number {
  return item.variant?.price ?? item.product.price;
}

/**
 * FD-061 EX-4: the visitor's cart-session id (sessionStorage-backed; falls
 * back to a fresh UUID when storage is denied). The UNIQUE (slug, session)
 * pair is the capture ledger's upsert authority.
 */
function cartSessionId(storageKey: string): string {
  try {
    const stored = window.sessionStorage.getItem(storageKey);
    if (stored && /^[0-9a-f-]{36}$/i.test(stored)) return stored;
    const created = crypto.randomUUID();
    window.sessionStorage.setItem(storageKey, created);
    return created;
  } catch {
    return crypto.randomUUID();
  }
}

export function StorefrontView({
  config,
  products,
  reviews,
  initialLocale,
}: StorefrontViewProps) {
  return (
    <StorefrontLocaleProvider initialLocale={initialLocale}>
      {/* The whole public page is a storefront theme root: the order
          confirmation, checkout and every control render in the seller's
          palette, never the dashboard theme. */}
      <PublicStorefrontDocument theme={config.theme} />
      <div
        data-storefront-root="true"
        data-storefront-public="true"
        data-sf-scheme={storefrontScheme(config.theme)}
        className="min-h-dvh max-sm:[--control-height:2.75rem]"
        style={storefrontThemeStyle(config.theme)}
      >
        <StorefrontViewBody config={config} products={products} reviews={reviews} />
      </div>
    </StorefrontLocaleProvider>
  );
}

function StorefrontViewBody({
  config,
  products,
  reviews,
}: StorefrontViewBodyProps & { reviews: StorefrontReview[] }) {
  const { t, locale } = useStorefrontI18n();
  const [selectedVariants, setSelectedVariants] = useState<Record<string, string>>({});
  const [addedKey, setAddedKey] = useState<string | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartReady, setCartReady] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<SubmitResult | null>(null);
  // FD-061 EX-4: server-computed tier preview — the cart renders the
  // reward BEFORE checkout; the server re-evaluates authoritatively at
  // submit, so a stale preview can only ever understate the reward.
  const [tierPreview, setTierPreview] = useState<TierPreview | null>(null);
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
  // FD-061 EX-4: per-storefront checkout gates (Turnstile + WhatsApp OTP).
  // Disabled gates render nothing and block nothing; enabled gates must
  // produce tokens BEFORE the submit — the server re-decides authoritatively.
  const gates = useStorefrontGates(config.slug);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [otpToken, setOtpToken] = useState<string | null>(null);

  const draft = useMemo(() => createStorefrontStudioDraft(config), [config]);
  const productById = useMemo(
    () => new Map(products.map((product) => [product.id, product])),
    [products],
  );
  const renderedProducts = useMemo(
    () => products.map((product) => {
      const variant = product.productVariants.find(
        (candidate) => candidate.isActive && candidate.id === selectedVariants[product.id],
      );
      return {
        ...product,
        price: variant?.price ?? product.price,
        stock: variant?.stock ?? product.stock,
      };
    }),
    [products, selectedVariants],
  );

  const submissionStorageKey = `sf-storefront-submission:${config.slug}`;
  const cartStorageKey = `sf-storefront-cart:${config.slug}`;
  const cartSessionStorageKey = `sf-storefront-cart-session:${config.slug}`;
  const wilayaCode = useMemo(() => (wilayasData as Array<{ code: number; name: string }>).find(
    (wilaya) => wilaya.name === form.wilaya,
  )?.code.toString().padStart(2, "0"), [form.wilaya]);
  const homeRule = config.theme.builder.shippingRules.find(
    (rule) => rule.wilayaCode === wilayaCode && rule.deliveryMode === "home",
  );
  const deskRule = config.theme.builder.shippingRules.find(
    (rule) => rule.wilayaCode === wilayaCode && rule.deliveryMode === "desk",
  );
  const shippingRule = form.deliveryMode === "home" ? homeRule : deskRule;
  const shippingDzd = shippingRule?.feeDzd ?? 0;

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(cartStorageKey);
      const saved = raw ? JSON.parse(raw) as unknown : [];
      if (Array.isArray(saved)) {
        const restored: CartItem[] = [];
        for (const entry of saved.slice(0, 50)) {
          if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
          const row = entry as Record<string, unknown>;
          const product = productById.get(String(row.productId ?? ""));
          if (!product) continue;
          const variantId = row.variantId === null ? null : String(row.variantId ?? "");
          const variant = variantId
            ? product.productVariants.find((candidate) => candidate.isActive && candidate.id === variantId) ?? null
            : null;
          if (variantId && !variant) continue;
          const stock = variant?.stock ?? product.stock;
          const quantity = Math.min(Number(row.quantity), stock, 100);
          if (!Number.isSafeInteger(quantity) || quantity < 1) continue;
          restored.push({ key: cartKey(product.id, variant?.id ?? null), product, variant, quantity });
        }
        // eslint-disable-next-line react-hooks/set-state-in-effect -- restore the cart after hydration
        setCart(restored);
      }
    } catch {
      // Ignore malformed or unavailable local storage; checkout remains usable.
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mark hydration complete after restore
    setCartReady(true);
  }, [cartStorageKey, productById]);

  useEffect(() => {
    if (!cartReady) return;
    try {
      window.localStorage.setItem(cartStorageKey, JSON.stringify(cart.map((item) => ({
        productId: item.product.id,
        variantId: item.variant?.id ?? null,
        quantity: item.quantity,
      }))));
    } catch {
      // Hardened browsers may deny storage; in-memory checkout remains usable.
    }
  }, [cart, cartReady, cartStorageKey]);

  // FD-061 EX-4: debounced reward preview — a read-only evaluation keyed to
  // the exact cart. Failures are silent (the preview is best-effort; the
  // server settles the reward at submit).
  useEffect(() => {
    if (!cartReady) return;
    const timer = window.setTimeout(() => {
      if (cart.length === 0) {
        setTierPreview(null);
        return;
      }
      void fetch("/api/storefront/offers/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: config.slug,
          items: cart.map((item) => ({
            productId: item.product.id,
            variantId: item.variant?.id ?? null,
            quantity: item.quantity,
          })),
        }),
      })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => setTierPreview((data ?? null) as TierPreview | null))
        .catch(() => {
          // Silent: an absent preview never blocks checkout.
        });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [cart, cartReady, config.slug]);

  // FD-061 EX-4: abandoned-cart capture — a 3-second debounce on every
  // cart/form change (fetch keepalive), plus a `pagehide` sendBeacon for
  // the checkout-abandon exit. Capture is eligible once the cart is non-
  // empty, the name has ≥ 2 chars and the phone is a valid DZ mobile (the
  // research contract). Both transports are silent side-channels: a lost
  // capture costs at most one recovery opportunity, never a checkout.
  const capturePayloadRef = useRef<string | null>(null);

  useEffect(() => {
    if (!cartReady) return;
    const phone = normalizeDZPhone(form.phone);
    const eligible =
      cart.length > 0 &&
      form.name.trim().length >= 2 &&
      isValidDZMobilePhone(phone);
    capturePayloadRef.current = eligible
      ? JSON.stringify({
          slug: config.slug,
          sessionId: cartSessionId(cartSessionStorageKey),
          name: form.name.trim(),
          phone,
          wilaya: form.wilaya || undefined,
          commune: form.commune || undefined,
          address: form.address.trim() || undefined,
          items: cart.map((item) => ({
            productId: item.product.id,
            variantId: item.variant?.id ?? null,
            quantity: item.quantity,
          })),
        })
      : null;
    const timer = window.setTimeout(() => {
      const body = capturePayloadRef.current;
      if (!body) return;
      void fetch("/api/storefront/cart-capture", {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=UTF-8" },
        body,
        keepalive: true,
      }).catch(() => {
        // Silent side-channel: capture failures never surface.
      });
    }, 3_000);
    return () => window.clearTimeout(timer);
  }, [
    cart,
    cartReady,
    cartSessionStorageKey,
    config.slug,
    form.address,
    form.commune,
    form.name,
    form.phone,
    form.wilaya,
  ]);

  useEffect(() => {
    const onHide = () => {
      const body = capturePayloadRef.current;
      if (!body || typeof navigator.sendBeacon !== "function") return;
      try {
        navigator.sendBeacon(
          "/api/storefront/cart-capture",
          new Blob([body], { type: "text/plain;charset=UTF-8" }),
        );
      } catch {
        // Hardened browsers may block beacons; checkout stays usable.
      }
    };
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, []);

  function invalidateSubmission(): void {
    try {
      window.localStorage.removeItem(submissionStorageKey);
    } catch {
      // Storage can be unavailable in hardened browsers; submission still works.
    }
  }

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

  function changeForm<K extends keyof typeof form>(key: K, value: (typeof form)[K]): void {
    invalidateSubmission();
    setForm((current) => ({ ...current, [key]: value }));
  }

  function resolveSelectedVariant(product: StorefrontProduct) {
    const activeVariants = product.productVariants.filter((variant) => variant.isActive);
    if (activeVariants.length === 0) return null;
    const explicitId = selectedVariants[product.id];
    return (
      activeVariants.find((entry) => entry.id === explicitId) ??
      activeVariants.find((entry) => entry.stock > 0) ??
      activeVariants[0] ??
      null
    );
  }

  function addToCart(product: StorefrontProduct): void {
    const activeVariants = product.productVariants.filter((variant) => variant.isActive);
    const variant = resolveSelectedVariant(product);
    if (activeVariants.length > 0 && !variant) return;

    invalidateSubmission();
    const key = cartKey(product.id, variant?.id ?? null);
    setCart((current) => {
      const existing = current.find((item) => item.key === key);
      return existing
        ? current.map((item) => item.key === key
          ? { ...item, quantity: Math.min(item.quantity + 1, variant?.stock ?? product.stock, 100) }
          : item)
        : [...current, { key, product, variant, quantity: 1 }];
    });
    setAddedKey(key);
    window.setTimeout(() => setAddedKey(null), 1500);
  }

  function updateQuantity(key: string, delta: number): void {
    invalidateSubmission();
    setCart((current) => current
      .map((item) => item.key === key
        ? { ...item, quantity: Math.min(
            Math.max(0, item.quantity + delta),
            item.variant?.stock ?? item.product.stock,
            100,
          ) }
        : item)
      .filter((item) => item.quantity > 0));
  }

  function removeFromCart(key: string): void {
    invalidateSubmission();
    setCart((current) => current.filter((item) => item.key !== key));
  }

  const cartSubtotal = cart.reduce(
    (sum, item) => sum + itemPrice(item) * item.quantity,
    0,
  );
  // FD-061 EX-4: the preview's free-shipping reward zeroes the displayed
  // fee so the buyer's total matches what the server will charge.
  const freeShippingApplied =
    tierPreview?.applied === true && tierPreview.reward?.type === "free_shipping";
  const giftReward =
    tierPreview?.applied === true && tierPreview.reward?.type === "product"
      ? tierPreview.reward
      : null;
  const effectiveShippingDzd = freeShippingApplied ? 0 : shippingDzd;
  const cartTotal = cartSubtotal + effectiveShippingDzd;

  async function handleSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (cart.length === 0) return;

    // Canonical DZ mobile rule (src/lib/validation/phone.ts) — tolerant of
    // the masked display value, strict about the 0[5-7] prefix.
    const phone = normalizeDZPhone(form.phone);
    if (!form.name.trim()) {
      setResult({ ok: false, message: t("storefront.view.error.nameRequired") });
      return;
    }
    if (!isValidDZMobilePhone(phone)) {
      setResult({ ok: false, message: t("storefront.view.error.phoneInvalid") });
      return;
    }
    if (!form.wilaya || !form.commune || !form.address.trim()) {
      setResult({ ok: false, message: t("storefront.view.error.addressRequired") });
      return;
    }
    if (config.theme.builder.shippingRules.length > 0 && !shippingRule) {
      setResult({ ok: false, message: t("storefront.view.error.deliveryUnavailable") });
      return;
    }

    const stableSubmissionId = submissionId();
    setSubmitting(true);
    setResult(null);
    try {
      const response = await fetch("/api/storefront/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: config.slug,
          submissionId: stableSubmissionId,
          cartSessionId: cartSessionId(cartSessionStorageKey),
          customer: {
            name: form.name.trim(),
            phone,
            wilaya: form.wilaya,
            commune: form.commune,
            address: form.address.trim(),
          },
          items: cart.map((item) => ({
            productId: item.product.id,
            productVariantId: item.variant?.id ?? null,
            quantity: item.quantity,
          })),
          notes: form.notes.trim() || undefined,
          deliveryMode: form.deliveryMode,
          website: form.website,
          // FD-061 EX-4: gate proofs — the Turnstile widget token and the
          // 15-minute OTP HMAC token. Required only when the storefront's
          // gates are enabled; the server re-decides authoritatively.
          "cf-turnstile-response":
            turnstileToken ??
            (window as unknown as { __TURNSTILE_TOKEN__?: string }).__TURNSTILE_TOKEN__,
          otpToken: otpToken ?? undefined,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        orderNumber?: string;
        error?: string;
        code?: string;
        rewardApplied?: TierPreview["reward"];
      };
      if (!response.ok || !data.ok) {
        // FD-061 EX-4: a coded gate rejection means a token expired or a
        // verification fell out of sync — drop the local tokens so the
        // buyer re-verifies instead of resending a dead proof.
        if (data.code && (data.code.startsWith("TURNSTILE_") || data.code.startsWith("OTP_"))) {
          setTurnstileToken(null);
          setOtpToken(null);
          (window as unknown as { __TURNSTILE_TOKEN__?: string }).__TURNSTILE_TOKEN__ = undefined;
        }
        setResult({
          ok: false,
          message: data.error === "delivery_unavailable"
            ? t("storefront.view.error.deliveryUnavailable")
            : data.error ?? t("storefront.view.error.orderFailed"),
        });
        return;
      }

      invalidateSubmission();
      // The submit API answers with a fixed English string; the buyer-facing
      // surface owns the localized confirmation and keeps the API message
      // only as a missing-copy fallback (R4-c checkout locale integrity).
      const localizedSuccess = t("storefront.view.orderSuccessMessage");
      setResult({
        ok: true,
        message: localizedSuccess.includes("storefront.view.orderSuccessMessage")
          ? data.message ?? localizedSuccess
          : localizedSuccess,
        orderNumber: data.orderNumber,
        rewardApplied: data.rewardApplied ?? null,
        // FD-061 EX-4: capture the review context BEFORE the form resets —
        // the buyer's own (orderNumber, phone) pair is the review
        // verification, and the ordered items bound the reviewable products.
        review: data.orderNumber
          ? {
              orderNumber: data.orderNumber,
              phone,
              name: form.name.trim(),
              items: cart.map((item) => ({
                productId: item.product.id,
                productName: item.product.name,
              })),
            }
          : undefined,
      });
      setCart([]);
      setForm({
        name: "",
        phone: "",
        wilaya: "",
        commune: "",
        address: "",
        notes: "",
        website: "",
        deliveryMode: "home",
      });
    } catch {
      // Keep the stable ID so response-loss retries replay the committed result.
      setResult({
        ok: false,
        message: t("storefront.view.error.connectionFailed"),
      });
    } finally {
      setSubmitting(false);
    }
  }

  if (result?.ok) {
    const confettiDots = [
      { cx: "-54px", cy: "-42px", bg: "var(--primary)" },
      { cx: "54px", cy: "-38px", bg: "var(--sf-accent)" },
      { cx: "-34px", cy: "-60px", bg: "#10B981" },
      { cx: "38px", cy: "-56px", bg: "#F59E0B" },
    ];
    return (
      <div className="flex min-h-dvh items-center justify-center p-4">
        <Card className="w-full max-w-md shadow-[0_24px_60px_-30px_rgb(0_0_0/0.35)]">
          <CardContent className="space-y-4 pt-6 text-center">
            <div className="relative mx-auto flex size-20 items-center justify-center">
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
              <CheckCircle2 className="sf-celebrate-pop h-16 w-16 text-success" />
            </div>
            <h1 className="text-2xl font-bold">{t("storefront.view.orderConfirmed")}</h1>
            <p className="text-muted-foreground">{result.message}</p>
            {result.orderNumber ? (
              <div className="rounded-surface bg-muted p-3">
                <p className="text-xs text-muted-foreground">{t("storefront.view.orderNumber")}</p>
                <p className="font-mono text-lg font-bold">{result.orderNumber}</p>
              </div>
            ) : null}
            {result.rewardApplied ? (
              <div className="rounded-surface bg-muted p-3 text-sm" role="status">
                <p className="flex items-center justify-center gap-1.5 font-medium">
                  <Gift className="h-4 w-4" style={{ color: config.theme.primaryColor }} />
                  {result.rewardApplied.type === "free_shipping"
                    ? t("storefront.view.tier.freeShippingEarned")
                    : t("storefront.view.tier.freeGift", { name: result.rewardApplied.productName, count: result.rewardApplied.quantity })}
                </p>
              </div>
            ) : null}
            {result.review ? (
              <OrderReviewForm
                slug={config.slug}
                review={result.review}
                primaryColor={config.theme.primaryColor}
              />
            ) : null}
            <Button onClick={() => setResult(null)} variant="outline">
              {t("storefront.view.anotherOrder")}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const checkout = cart.length === 0 ? (
    <div
      data-storefront-empty-cart="true"
      className="flex flex-col items-center gap-3 rounded-storefront-soft border border-dashed bg-card px-6 py-12 text-center"
    >
      <span
        className="flex size-12 items-center justify-center rounded-full"
        style={{ background: "var(--accent)", color: "var(--sf-brand-text-on-surface)" }}
        aria-hidden="true"
      >
        <ShoppingCart className="size-5" />
      </span>
      <p className="text-base font-semibold">{t("storefront.view.emptyCart")}</p>
      <p className="max-w-sm text-sm text-muted-foreground">{t("storefront.view.completeOrderHint")}</p>
      <Button asChild variant="outline" className="mt-2">
        <a href="#storefront-catalog">{t("storefront.studio.shopNow")}</a>
      </Button>
    </div>
  ) : (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <Card className="lg:sticky lg:top-24">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShoppingCart className="h-4 w-4" />
            {t("storefront.view.cart", { count: cart.length })}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {cart.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              {t("storefront.view.emptyCart")}
            </p>
          ) : (
            <>
              {cart.map((item) => (
                <div key={item.key} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-sm">
                  <CartThumb images={item.product.images} name={item.product.name} />
                  <div className="min-w-0 flex-1">
                    <p dir="auto" className="truncate font-medium">{item.product.name}</p>
                    {item.variant ? <p className="truncate text-xs text-muted-foreground">{item.variant.name}</p> : null}
                    <p className="text-xs text-muted-foreground">{formatDZD(itemPrice(item), locale)}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button size="icon" variant="outline" className="h-11 w-11" onClick={() => updateQuantity(item.key, -1)} aria-label={t("storefront.view.decreaseQty")}>
                      <Minus className="h-3 w-3" />
                    </Button>
                    <span className="w-6 text-center text-xs">{item.quantity}</span>
                    <Button size="icon" variant="outline" className="h-11 w-11" onClick={() => updateQuantity(item.key, 1)} aria-label={t("storefront.view.increaseQty")}>
                      <Plus className="h-3 w-3" />
                    </Button>
                    <Button size="icon" variant="ghost" className="h-8 w-8 max-sm:h-11 max-sm:w-11 text-destructive" onClick={() => removeFromCart(item.key)} aria-label={t("storefront.view.removeItem")}>
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
              ))}
              {giftReward ? (
                <div className="flex items-center justify-between gap-2 rounded-surface bg-muted p-2 text-xs" data-testid="tier-gift-line">
                  <span className="flex items-center gap-1 font-medium">
                    <Gift className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("storefront.view.tier.freeGift", { name: giftReward.productName, count: giftReward.quantity })}
                  </span>
                  <span>{t("storefront.view.tier.free")}</span>
                </div>
              ) : null}
              {effectiveShippingDzd > 0 ? (
                <div className="flex justify-between border-t pt-2 text-sm"><span>{t("storefront.view.shipping")}</span><span>{formatDZD(effectiveShippingDzd, locale)}</span></div>
              ) : freeShippingApplied ? (
                <div className="flex justify-between border-t pt-2 text-sm" data-testid="tier-shipping-line">
                  <span className="flex items-center gap-1"><BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />{t("storefront.view.shipping")}</span>
                  <span>{t("storefront.view.tier.free")}</span>
                </div>
              ) : null}
              <div className="flex justify-between font-bold"><span>{t("storefront.view.total")}</span><span>{formatDZD(cartTotal, locale)}</span></div>
            </>
          )}
        </CardContent>
      </Card>

      {cart.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("storefront.view.checkout")}</CardTitle>
          </CardHeader>
          <CardContent>
            {/* noValidate: the checkout validates itself in the store's
                language; the browser bubble would speak the browser's. */}
            <form noValidate onSubmit={handleSubmit} className="space-y-3">
              <div aria-hidden="true" className="absolute -start-[9999px] h-px w-px overflow-hidden">
                <Label htmlFor="website">{t("storefront.view.honeypot")}</Label>
                <Input id="website" name="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={(event) => changeForm("website", event.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="name">{t("storefront.view.fullName")} *</Label>
                <Input id="name" required value={form.name} onChange={(event) => changeForm("name", event.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="phone">{t("storefront.view.phone")} *</Label>
                {/* Buyer-facing checkout: phone digits are technical LTR
                    content — type/inputMode/dir keep the "05 55 12 34 56"
                    groups from reordering in the Arabic storefront. */}
                <Input
                  id="phone"
                  required
                  type="tel"
                  inputMode="tel"
                  dir="ltr"
                  autoComplete="tel-national"
                  value={form.phone}
                  onChange={(event) => changeForm("phone", formatDZPhone(event.target.value))}
                  placeholder={DZ_PHONE_PLACEHOLDER}
                />
              </div>
              <WilayaCommuneSelect
                wilaya={form.wilaya}
                commune={form.commune}
                onWilayaChange={(value) => changeForm("wilaya", value)}
                onCommuneChange={(value) => changeForm("commune", value)}
                wilayaLabel={`${t("storefront.view.wilaya")} *`}
                communeLabel={`${t("storefront.view.commune")} *`}
                locale={locale}
              />
              <div className="space-y-1.5">
                <Label>{t("storefront.view.deliveryMode")}</Label>
                <div className="grid grid-cols-2 gap-2.5">
                  {([
                    { id: "home" as const, icon: Home, label: t("storefront.view.deliveryHome"), fee: homeRule?.feeDzd },
                    { id: "desk" as const, icon: Store, label: t("storefront.view.deliveryDesk"), fee: deskRule?.feeDzd },
                  ]).map(({ id, icon: Icon, label, fee }) => {
                    const selected = form.deliveryMode === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => changeForm("deliveryMode", id)}
                        className={cn(
                          "flex min-h-11 flex-col items-start gap-1 rounded-control border p-3 text-start text-sm transition-colors",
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
                          <Icon className="size-4" aria-hidden="true" />
                          {fee !== undefined ? (
                            <span className="text-xs font-bold tabular-nums">
                              {formatDZD(fee, locale)}
                            </span>
                          ) : null}
                        </div>
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="address">{t("storefront.view.address")} *</Label>
                <Input id="address" required value={form.address} onChange={(event) => changeForm("address", event.target.value)} />
              </div>
              {config.theme.checkout.showOrderNotes ? (
                <div className="space-y-1">
                  <Label htmlFor="notes">{t("storefront.view.notes")}</Label>
                  <Input id="notes" value={form.notes} onChange={(event) => changeForm("notes", event.target.value)} />
                </div>
              ) : null}
              {result && !result.ok ? (
                <div className="flex items-start gap-2 rounded-control bg-destructive-soft p-2 text-xs text-destructive-ink">
                  <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
                  <span>{result.message}</span>
                </div>
              ) : null}
              <StorefrontCheckoutGates
                gates={gates}
                slug={config.slug}
                phone={form.phone}
                otpToken={otpToken}
                onTurnstileToken={setTurnstileToken}
                onOtpToken={setOtpToken}
              />
              <Button type="submit" disabled={submitting} className="w-full">
                {submitting ? (
                  <><Loader2 className="me-1.5 h-4 w-4 animate-spin" />{t("storefront.view.sending")}</>
                ) : t("storefront.view.confirmOrder")}
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );

  const support = config.contact ? (
    <Card>
      <CardContent className="grid gap-2 pt-4 text-sm sm:grid-cols-2">
        <p className="font-medium sm:col-span-2">{t("storefront.view.contact")}</p>
        {config.contact.phone ? <p className="flex items-center gap-2 text-muted-foreground"><Phone className="h-4 w-4" />{config.contact.phone}</p> : null}
        {config.contact.whatsapp ? <p className="flex items-center gap-2 text-muted-foreground"><MessageCircle className="h-4 w-4" />{config.contact.whatsapp}</p> : null}
        {config.contact.email ? <p className="flex items-center gap-2 text-muted-foreground"><Mail className="h-4 w-4" />{config.contact.email}</p> : null}
        {config.contact.address ? <p className="flex items-center gap-2 text-muted-foreground"><MapPin className="h-4 w-4" />{config.contact.address}</p> : null}
      </CardContent>
    </Card>
  ) : null;

  const hasNavbar = draft.theme.builder.composition.sections.some(
    (section) => section.type === "navbar" && section.enabled,
  );
  const itemCount = cart.reduce((count, item) => count + item.quantity, 0);
  const cartButton = (
    <a
      href="#storefront-checkout"
      aria-label={t("storefront.view.viewCart")}
      className="relative ms-1 inline-flex size-10 items-center justify-center rounded-full border bg-card transition-colors hover:border-primary"
    >
      <ShoppingCart className="size-4" aria-hidden="true" />
      {itemCount > 0 ? (
        <span
          dir="ltr"
          className="absolute -end-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold text-primary-foreground"
        >
          {itemCount > 99 ? "99+" : itemCount}
        </span>
      ) : null}
    </a>
  );

  return (
    <>
    {/* The buyer language switcher stays reachable no matter which sections
        the seller enabled: in the header when there is one, else on a strip. */}
    {hasNavbar ? null : (
      <div className="flex justify-end gap-2 px-4 pt-3">
        <StorefrontLanguageSwitcher />
      </div>
    )}
    <StorefrontRenderer
      renderHeaderActions={
        hasNavbar ? (
          <>
            <StorefrontLanguageSwitcher />
            {cartButton}
          </>
        ) : undefined
      }
      draft={draft}
      products={renderedProducts}
      emptyCatalog={<p className="text-muted-foreground">{t("storefront.view.noProducts")}</p>}
      renderProductFooter={(renderedProduct) => {
        const product = productById.get(renderedProduct.id);
        if (!product) return null;
        const variants = product.productVariants.filter((variant) => variant.isActive);
        const selectedVariant = resolveSelectedVariant(product);
        const key = cartKey(product.id, selectedVariant?.id ?? null);
        const availableStock = selectedVariant ? selectedVariant.stock : renderedProduct.stock;
        return (
          <div className="space-y-2">
            {variants.length > 0 ? (
              <div className="space-y-1">
                <Label htmlFor={`storefront-variant-${product.id}`}>{t("products.variant")}</Label>
                <select
                  id={`storefront-variant-${product.id}`}
                  value={selectedVariant?.id ?? ""}
                  onChange={(event) => {
                    invalidateSubmission();
                    setSelectedVariants((current) => ({ ...current, [product.id]: event.target.value }));
                  }}
                  className="h-11 w-full rounded-control border border-input bg-background px-3 text-sm text-foreground shadow-xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 max-sm:text-base"
                >
                  {variants.map((variant) => (
                    <option key={variant.id} value={variant.id}>
                      {variant.name} · {formatDZD(variant.price ?? product.price, locale)}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            <Button
              onClick={() => addToCart(product)}
              disabled={(variants.length > 0 && !selectedVariant) || availableStock <= 0}
              size="sm"
              className="w-full"
             
            >
              {addedKey === key ? <Check className="me-1 h-4 w-4" /> : <Plus className="me-1 h-4 w-4" />}
              {addedKey === key ? t("storefront.view.added") : t("storefront.view.addToCart")}
            </Button>
          </div>
        );
      }}
      renderCheckout={checkout}
      renderSupport={support}
      renderReviews={
        reviews.length > 0 ? (
          <StorefrontReviewsSection reviews={reviews} surfaceColor={draft.theme.surfaceColor} />
        ) : null
      }
    />
    {itemCount > 0 ? (
      // Phones: the cart stays one tap away while browsing the catalog.
      <div className="fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 p-3 backdrop-blur-md sm:hidden">
        <a
          href="#storefront-checkout"
          className="flex min-h-12 items-center justify-between gap-3 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground"
        >
          <span className="flex items-center gap-2">
            <ShoppingCart className="size-4" aria-hidden="true" />
            {t("storefront.view.cartItems", { count: itemCount })}
          </span>
          <span className="flex items-center gap-2">
            <span className="tabular-nums">{formatDZD(cartTotal, locale)}</span>
            <span aria-hidden="true">·</span>
            {t("storefront.view.viewCart")}
          </span>
        </a>
      </div>
    ) : null}
    </>
  );
}

/** A cart line's product photo, or its initial on the store placeholder. */
function CartThumb({ images, name }: { images: string | null; name: string }) {
  const url = studioImageUrl(images);
  return (
    <span
      data-sf-media="true"
      className={cn(
        "relative flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-storefront-soft text-sm font-semibold",
      )}
      style={{ color: "var(--sf-placeholder-ink)" }}
      aria-hidden="true"
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- seller media, bounded by storefront media authority
        <img src={url} alt="" className="absolute inset-0 size-full object-cover" />
      ) : (
        name.trim().charAt(0).toUpperCase()
      )}
    </span>
  );
}

/** FD-061 EX-4: five-star picker bound to the review form's rating. */
function RatingPicker({
  value,
  onChange,
  primaryColor,
}: {
  value: number;
  onChange: (rating: number) => void;
  primaryColor: string;
}) {
  const { t } = useStorefrontI18n();
  return (
    <div className="flex items-center gap-1" role="radiogroup" aria-label={t("storefront.view.reviews.ratingLabel")}>
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          role="radio"
          aria-checked={value === star}
          aria-label={t("storefront.view.reviews.ratingAria", { count: star })}
          onClick={() => onChange(star)}
          className="rounded-control p-1 transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          <Star
            className="h-6 w-6"
            style={star <= value ? { color: primaryColor, fill: primaryColor } : { color: "var(--muted-foreground, #9ca3af)" }}
            aria-hidden="true"
          />
        </button>
      ))}
    </div>
  );
}

/**
 * FD-061 EX-4: the post-checkout review form on the order-confirmed
 * screen. Verification rides the buyer's own (orderNumber, phone) pair —
 * the form never sees an order UUID — and the reviewed product must be one
 * the order actually contains.
 */
function OrderReviewForm({
  slug,
  review,
  primaryColor,
}: {
  slug: string;
  review: ReviewContext;
  primaryColor: string;
}) {
  const { t } = useStorefrontI18n();
  const [productId, setProductId] = useState(review.items[0]?.productId ?? "");
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const [authorName, setAuthorName] = useState(review.name);
  const [phone, setPhone] = useState(review.phone);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!rating || !productId || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/storefront/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug,
          orderNumber: review.orderNumber,
          phone: normalizeDZPhone(phone),
          productId,
          rating,
          body: body.trim(),
          authorName: authorName.trim(),
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
      };
      if (response.ok && data.ok) {
        setDone(true);
        return;
      }
      // The storefront owns the localized copy (R4-c): branch on the coded
      // contract, never on the API's English strings.
      setError(
        data.code === "REVIEW_ALREADY_SUBMITTED"
          ? t("storefront.view.reviews.alreadySubmitted")
          : data.code === "REVIEW_RATE_LIMITED"
            ? t("storefront.view.reviews.rateLimited")
            : t("storefront.view.reviews.verifyFailed"),
      );
    } catch {
      setError(t("storefront.view.error.connectionFailed"));
    } finally {
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <div className="rounded-surface bg-muted p-3 text-sm" role="status">
        <p className="flex items-center justify-center gap-1.5 font-medium">
          <BadgeCheck className="h-4 w-4" style={{ color: primaryColor }} />
          {t("storefront.view.reviews.successTitle")}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("storefront.view.reviews.successBody")}
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-surface border p-3 text-start">
      <p className="flex items-center justify-center gap-1.5 text-sm font-semibold">
        <Star className="h-4 w-4" style={{ color: primaryColor }} aria-hidden="true" />
        {t("storefront.view.reviews.formTitle")}
      </p>
      {review.items.length > 1 ? (
        <div className="space-y-1">
          <Label htmlFor="review-product">{t("storefront.view.reviews.productLabel")}</Label>
          <select
            id="review-product"
            value={productId}
            onChange={(event) => setProductId(event.target.value)}
            className="h-11 w-full rounded-control border bg-background px-3 text-sm max-sm:text-base"
          >
            {review.items.map((item) => (
              <option key={item.productId} value={item.productId}>
                {item.productName}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className="space-y-1">
        <Label>{t("storefront.view.reviews.ratingLabel")}</Label>
        <RatingPicker value={rating} onChange={setRating} primaryColor={primaryColor} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="review-name">{t("storefront.view.fullName")}</Label>
        <Input
          id="review-name"
          required
          minLength={2}
          maxLength={100}
          value={authorName}
          onChange={(event) => setAuthorName(event.target.value)}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="review-phone">{t("storefront.view.phone")}</Label>
        <Input
          id="review-phone"
          required
          type="tel"
          inputMode="tel"
          dir="ltr"
          autoComplete="tel-national"
          value={phone}
          onChange={(event) => setPhone(formatDZPhone(event.target.value))}
          placeholder={DZ_PHONE_PLACEHOLDER}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="review-body">{t("storefront.view.reviews.bodyLabel")}</Label>
        <textarea
          id="review-body"
          required
          maxLength={2000}
          rows={3}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          placeholder={t("storefront.view.reviews.bodyPlaceholder")}
          className="w-full rounded-control border bg-background px-3 py-2 text-sm max-sm:text-base"
        />
      </div>
      {error ? (
        <div className="flex items-start gap-2 rounded-control bg-destructive-soft p-2 text-xs text-destructive-ink" role="alert">
          <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}
      <Button
        type="submit"
        disabled={submitting || rating < 1 || !productId}
        size="sm"
        className="w-full"
        style={{ backgroundColor: primaryColor }}
      >
        {submitting ? (
          <><Loader2 className="me-1.5 h-4 w-4 animate-spin" />{t("storefront.view.reviews.submitting")}</>
        ) : (
          t("storefront.view.reviews.submit")
        )}
      </Button>
    </form>
  );
}

/**
 * FD-061 EX-4: the public reviews section — approved order-verified
 * reviews only. The projection is order-identity-free; the "verified
 * order" badge is presentation, not an order reference.
 */
function StorefrontReviewsSection({
  reviews,
  surfaceColor,
}: {
  reviews: StorefrontReview[];
  surfaceColor: string;
}) {
  const { t } = useStorefrontI18n();
  return (
    <section className="py-7" aria-labelledby="storefront-reviews-title">
      <h2 id="storefront-reviews-title" className="mb-4 text-xl font-semibold tracking-tight">
        {t("storefront.view.reviews.title")}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {reviews.map((review) => (
          <article key={review.id} className="rounded-surface border p-4" style={{ background: surfaceColor }}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-0.5" aria-label={t("storefront.view.reviews.ratingAria", { count: review.rating })}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star
                    key={star}
                    className="h-3.5 w-3.5"
                    style={star <= review.rating ? { fill: "currentColor", color: "var(--primary, #16a34a)" } : undefined}
                    aria-hidden="true"
                  />
                ))}
              </div>
              <span className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                {t("storefront.view.reviews.verifiedBadge")}
              </span>
            </div>
            <p dir="auto" className="mt-2 whitespace-pre-wrap text-sm leading-6">{review.body}</p>
            <p className="mt-2 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{review.authorName}</span>
              {" · "}
              {review.productName}
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}

/**
 * The public store owns its whole document: the store palette is set on
 * <body> too, so menus Radix portals under <body> (wilaya/commune pickers)
 * match the store instead of the visitor's system or dashboard theme.
 */
function PublicStorefrontDocument({ theme }: { theme: StorefrontConfig["theme"] }) {
  useEffect(() => {
    const body = document.body;
    const style = storefrontThemeStyle(theme) as Record<string, string>;
    const previousScheme = body.getAttribute("data-sf-scheme");
    const applied: string[] = [];
    for (const [name, value] of Object.entries(style)) {
      if (!name.startsWith("--")) continue;
      body.style.setProperty(name, value);
      applied.push(name);
    }
    body.setAttribute("data-sf-scheme", storefrontScheme(theme));
    body.style.setProperty("background", theme.backgroundColor);
    return () => {
      for (const name of applied) body.style.removeProperty(name);
      body.style.removeProperty("background");
      if (previousScheme === null) body.removeAttribute("data-sf-scheme");
      else body.setAttribute("data-sf-scheme", previousScheme);
    };
  }, [theme]);
  return null;
}
