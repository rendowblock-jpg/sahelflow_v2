"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  BadgeCheck,
  Check,
  Copy,
  ExternalLink,
  Eye,
  FileStack,
  Home,
  Link2,
  Loader2,
  Palette,
  PenLine,
  Plus,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Store,
  Trash2,
  Truck,
  Upload,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useI18n } from "@/hooks/use-i18n";
import { StorefrontLandingPreview } from "@/components/shared/empty-state-previews";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import {
  MANAGER_TOUCH,
  ManagerEmpty,
  ManagerSaveLine,
  settleResponse,
  useManagerAction,
} from "@/components/storefront/studio/manager-states";
import type { StorefrontStudioProduct } from "@/components/storefront/studio/studio-types";
import type { StorefrontConfig } from "@/lib/storefront/service";
import { createStorefrontStudioDraft, type StorefrontStudioDraft } from "@/lib/storefront/studio-draft";
import { createDefaultStorefrontTheme } from "@/lib/storefront/theme-default";
import { toast } from "@/lib/toast";
import { cn, formatDZD } from "@/lib/utils";

export interface LandingPageRow {
  id: string;
  storefrontSlug: string;
  productId: string;
  productName: string;
  slug: string;
  name: string;
  status: string;
  imageGap: number;
  imageCount: number;
  views: number;
  publishedAt: Date | null;
  createdAt: Date;
  stats: {
    views: number;
    orders: number;
    revenue: number;
    conversionRate: number | null;
  };
}

export interface LandingPageImageRow {
  id: string;
  url: string;
  altText: string | null;
  position: number;
  width: number | null;
  height: number | null;
}

interface Props {
  pages: LandingPageRow[];
  storefronts: { slug: string; name: string }[];
  storefrontConfigs?: readonly StorefrontConfig[];
  products: { id: string; name: string }[];
  catalogProducts?: readonly (StorefrontStudioProduct & { description?: string | null })[];
  canManage: boolean;
}

type ApiPayload = { error?: string; code?: string; ok?: boolean; url?: string };

const STATUS_STYLES: Record<string, string> = {
  draft: "border-border/80 bg-muted text-muted-foreground",
  published: "border-success/20 bg-success-soft text-success-ink",
  archived: "border-warning/25 bg-warning-soft text-warning-ink",
};

/**
 * Visual COD Landing Page Studio & Manager:
 * card-based overview with live conversion telemetry + split-screen mobile
 * visual editor (drag-and-drop multi-image stack, live spacing slider, instant
 * 390px phone COD funnel preview, and one-click publish/copy).
 */
export function StorefrontLandingPagesManager({
  pages,
  storefronts,
  storefrontConfigs = [],
  products,
  catalogProducts = [],
  canManage,
}: Props) {
  const { t, locale } = useI18n();
  const lang = locale.startsWith("ar") ? "ar" : locale.startsWith("fr") ? "fr" : "en";
  const ui = (ar: string, fr: string, en: string) =>
    lang === "ar" ? ar : lang === "fr" ? fr : en;
  const router = useRouter();
  const { state: actionState, busy, run } = useManagerAction(canManage);
  const [pendingDelete, setPendingDelete] = useState<LandingPageRow | null>(null);
  const [creating, setCreating] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [grouped, setGrouped] = useState(false);
  const [form, setForm] = useState({
    slug: storefronts[0]?.slug ?? "",
    productId: "",
    name: "",
    pageSlug: "",
    imageGap: "0",
  });

  function formatPercent(rate: number | null): string {
    if (rate === null) return "—";
    return `${(rate * 100).toFixed(1)}%`;
  }

  async function copyPublicLink(page: LandingPageRow): Promise<void> {
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/storefront/${page.storefrontSlug}/lp/${page.slug}`,
      );
      toast.success(
        ui("تم نسخ رابط صفحة الهبوط.", "Lien de la page copié.", "Landing page link copied."),
      );
    } catch {
      toast.error(t("storefronts.landing.error"));
    }
  }

  async function createPage(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    await run(async () => {
      const response = await fetch("/api/storefront/landing-pages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storefrontSlug: form.slug,
          productId: form.productId,
          name: form.name,
          ...(form.pageSlug.trim() ? { slug: form.pageSlug.trim() } : {}),
          imageGap: Number(form.imageGap) || 0,
        }),
      });
      const result = await settleResponse<ApiPayload & { page?: { id?: string } }>(response, t);
      if (!result.ok) return result;
      toast.success(t("storefronts.landing.createdToast"));
      setCreating(false);
      setForm((current) => ({ ...current, name: "", pageSlug: "" }));
      if (result.data.page?.id) setExpandedId(result.data.page.id);
      router.refresh();
      return { ok: true };
    });
  }

  async function mutate(
    id: string,
    action: "publish" | "unpublish" | "archive" | "duplicate" | "delete",
  ): Promise<void> {
    await run(async () => {
      const response =
        action === "delete"
          ? await fetch(`/api/storefront/landing-pages/${encodeURIComponent(id)}`, { method: "DELETE" })
          : action === "duplicate"
            ? await fetch(`/api/storefront/landing-pages/${encodeURIComponent(id)}/duplicate`, { method: "POST" })
            : await fetch(`/api/storefront/landing-pages/${encodeURIComponent(id)}/transition`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action }),
              });
      const result = await settleResponse<ApiPayload>(response, t);
      if (!result.ok) return result;
      toast.success(t(`storefronts.landing.${action}Toast`));
      router.refresh();
      return { ok: true };
    });
  }

  const activeEditorPage = expandedId
    ? (pages.find((candidate) => candidate.id === expandedId) ?? null)
    : null;

  return (
    <div className="space-y-4">
      {activeEditorPage ? (
        <LandingPageVisualStudio
          key={activeEditorPage.id}
          page={activeEditorPage}
          parentStorefront={
            storefrontConfigs.find((candidate) => candidate.slug === activeEditorPage.storefrontSlug) ?? null
          }
          catalogProduct={
            catalogProducts.find((candidate) => candidate.id === activeEditorPage.productId) ?? null
          }
          canManage={canManage}
          busy={busy}
          onPublishToggle={() =>
            void mutate(
              activeEditorPage.id,
              activeEditorPage.status === "published" ? "unpublish" : "publish",
            )
          }
          onCopyLink={() => void copyPublicLink(activeEditorPage)}
          onDone={() => setExpandedId(null)}
        />
      ) : null}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="size-4 text-primary" aria-hidden="true" />
              {t("storefronts.landing.title")}
            </CardTitle>
            <CardDescription>{t("storefronts.landing.description")}</CardDescription>
          </div>
          {canManage && storefronts.length > 0 && products.length > 0 ? (
            <div className="flex items-center gap-2">
              {pages.length > 1 ? (
                <Button
                  size="sm"
                  variant={grouped ? "default" : "outline"}
                  onClick={() => setGrouped((value) => !value)}
                >
                  {t("storefronts.landing.compareToggle")}
                </Button>
              ) : null}
              <Button
                size="sm"
                className={MANAGER_TOUCH}
                onClick={() => setCreating((value) => !value)}
              >
                <Plus className="size-4" aria-hidden="true" />
                {t("storefronts.landing.create")}
              </Button>
            </div>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          {creating ? (
            <form
              onSubmit={createPage}
              className="grid gap-3 rounded-surface border border-primary/25 bg-surface-1/70 p-4 sm:grid-cols-2"
            >
              <div className="space-y-1.5">
                <Label htmlFor="lp-storefront">{t("storefronts.landing.storefront")}</Label>
                <Select
                  value={form.slug}
                  onValueChange={(value) => setForm((current) => ({ ...current, slug: value }))}
                >
                  <SelectTrigger id="lp-storefront" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {storefronts.map((storefront) => (
                      <SelectItem key={storefront.slug} value={storefront.slug}>
                        {storefront.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lp-product">{t("storefronts.landing.product")}</Label>
                <Select
                  value={form.productId || "__none__"}
                  onValueChange={(value) =>
                    setForm((current) => ({ ...current, productId: value === "__none__" ? "" : value }))
                  }
                >
                  <SelectTrigger id="lp-product" className="w-full">
                    <SelectValue placeholder={t("storefronts.landing.productPlaceholder")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__" disabled>
                      {t("storefronts.landing.productPlaceholder")}
                    </SelectItem>
                    {products.map((product) => (
                      <SelectItem key={product.id} value={product.id}>
                        {product.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lp-page-name">{t("storefronts.landing.name")}</Label>
                <Input
                  id="lp-page-name"
                  value={form.name}
                  onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                  placeholder={ui("مثال: عرض رمضان السريع", "Ex: Offre Flash Ramadan", "e.g. Flash Offer Funnel")}
                  minLength={2}
                  maxLength={200}
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="lp-page-slug">{t("storefronts.landing.pageSlug")}</Label>
                  <Input
                    id="lp-page-slug"
                    dir="ltr"
                    value={form.pageSlug}
                    onChange={(event) => setForm((current) => ({ ...current, pageSlug: event.target.value }))}
                    placeholder={t("storefronts.landing.pageSlugPlaceholder")}
                    pattern="[a-z0-9-]{3,60}"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="lp-image-gap">{t("storefronts.landing.imageGap")}</Label>
                  <Input
                    id="lp-image-gap"
                    type="number"
                    min={0}
                    max={200}
                    value={form.imageGap}
                    onChange={(event) => setForm((current) => ({ ...current, imageGap: event.target.value }))}
                  />
                </div>
              </div>
              <div className="flex items-center gap-2 sm:col-span-2">
                <Button type="submit" size="sm" disabled={busy || !form.productId}>
                  {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                  {t("storefronts.landing.submit")}
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setCreating(false)}>
                  {t("storefronts.landing.cancel")}
                </Button>
              </div>
            </form>
          ) : null}

          {pages.length === 0 ? (
            <ManagerEmpty
              preview={<StorefrontLandingPreview />}
              title={t("storefront.studioStates.manager.landingEmptyTitle")}
              body={t("storefronts.landing.empty")}
              action={
                canManage && storefronts.length > 0 && products.length > 0 && !creating ? (
                  <Button
                    type="button"
                    size="sm"
                    className={MANAGER_TOUCH}
                    onClick={() => setCreating(true)}
                  >
                    <Plus className="size-4" aria-hidden="true" />
                    {t("storefronts.landing.create")}
                  </Button>
                ) : undefined
              }
            />
          ) : grouped ? (
            <div className="space-y-4">
              {[...new Set(pages.map((page) => page.productId))].map((productId) => {
                const siblings = pages.filter((page) => page.productId === productId);
                return (
                  <div key={productId} className="rounded-surface border p-4">
                    <p className="mb-3 text-sm font-semibold">{siblings[0]?.productName}</p>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <tbody>
                          {siblings.map((page) => (
                            <tr key={page.id} className="border-b last:border-b-0">
                              <td className="py-2 font-medium">{page.name}</td>
                              <td className="py-2">
                                <Badge variant="outline" className={STATUS_STYLES[page.status] ?? ""}>
                                  {t(`storefronts.landing.status.${page.status}`)}
                                </Badge>
                              </td>
                              <td className="py-2 tabular-nums">{t("storefronts.landing.views")}: {page.stats.views}</td>
                              <td className="py-2 tabular-nums">{t("storefronts.landing.orders")}: {page.stats.orders}</td>
                              <td className="py-2 tabular-nums">{t("storefronts.landing.cvr")}: {formatPercent(page.stats.conversionRate)}</td>
                              <td className="py-2 text-end tabular-nums">{formatDZD(page.stats.revenue, locale)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {pages.map((page) => {
                const isEditing = expandedId === page.id;
                return (
                  <article
                    key={page.id}
                    className={cn(
                      "flex flex-col justify-between rounded-surface border bg-card p-4 transition-colors",
                      isEditing ? "border-primary ring-1 ring-primary/30" : "border-border/80 hover:border-border",
                    )}
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="truncate text-sm font-semibold text-foreground">{page.name}</h4>
                          <p className="truncate text-xs text-muted-foreground">{page.productName}</p>
                        </div>
                        <Badge variant="outline" className={cn("shrink-0", STATUS_STYLES[page.status] ?? "")}>
                          {t(`storefronts.landing.status.${page.status}`)}
                        </Badge>
                      </div>

                      <div className="flex items-center justify-between gap-2 rounded-control border border-border/60 bg-muted/25 px-2.5 py-1.5 text-xs">
                        <span dir="ltr" className="truncate font-mono text-muted-foreground">
                          /{page.storefrontSlug}/lp/{page.slug}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void copyPublicLink(page)}
                            title={ui("نسخ الرابط", "Copier le lien", "Copy link")}
                            aria-label={ui("نسخ الرابط", "Copier le lien", "Copy link")}
                            className="inline-flex size-6 items-center justify-center rounded-control text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <Link2 className="size-3.5" aria-hidden="true" />
                          </button>
                          {page.status === "published" ? (
                            <a
                              href={`/storefront/${page.storefrontSlug}/lp/${page.slug}`}
                              target="_blank"
                              rel="noreferrer"
                              aria-label={t("storefronts.landing.viewPublic")}
                              className="inline-flex size-6 items-center justify-center rounded-control text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                              <ExternalLink className="size-3.5" aria-hidden="true" />
                            </a>
                          ) : null}
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 rounded-control border border-border/50 bg-surface-1/50 p-2.5 text-center">
                        <div>
                          <p className="text-[11px] text-muted-foreground">{t("storefronts.landing.views")}</p>
                          <p className="text-sm font-semibold tabular-nums">{page.stats.views}</p>
                        </div>
                        <div className="border-x border-border/50">
                          <p className="text-[11px] text-muted-foreground">{t("storefronts.landing.orders")}</p>
                          <p className="text-sm font-semibold tabular-nums">{page.stats.orders}</p>
                        </div>
                        <div>
                          <p className="text-[11px] text-muted-foreground">{t("storefronts.landing.cvr")}</p>
                          <p className="text-sm font-semibold tabular-nums">{formatPercent(page.stats.conversionRate)}</p>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                      <Button
                        size="sm"
                        variant={isEditing ? "default" : "outline"}
                        disabled={busy}
                        onClick={() => setExpandedId((current) => (current === page.id ? null : page.id))}
                        aria-label={t("storefronts.landing.manageImages")}
                        className="gap-1.5"
                      >
                        <Palette className="size-3.5" aria-hidden="true" />
                        <span>{ui("الاستوديو البصري", "Studio visuel", "Visual Studio")}</span>
                        <span className="rounded-full bg-muted px-1.5 text-[11px] tabular-nums text-foreground">
                          {page.imageCount}
                        </span>
                      </Button>

                      {canManage ? (
                        <div className="flex items-center gap-1">
                          {page.status === "published" ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-8 px-2 text-xs"
                              disabled={busy}
                              onClick={() => void mutate(page.id, "unpublish")}
                            >
                              {t("storefronts.landing.unpublish")}
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-8 px-2 text-xs text-primary"
                              disabled={busy}
                              onClick={() => void mutate(page.id, "publish")}
                            >
                              {t("storefronts.landing.publish")}
                            </Button>
                          )}
                          {page.status !== "archived" ? (
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() => void mutate(page.id, "archive")}
                              aria-label={t("storefronts.landing.archive")}
                            >
                              <Archive className="size-3.5" aria-hidden="true" />
                            </Button>
                          ) : null}
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => void mutate(page.id, "duplicate")}
                            aria-label={t("storefronts.landing.duplicate")}
                          >
                            <Copy className="size-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => setPendingDelete(page)}
                            aria-label={t("storefronts.landing.delete")}
                          >
                            <Trash2 className="size-3.5 text-destructive" aria-hidden="true" />
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          <ManagerSaveLine state={actionState} verb="change" />
          {pendingDelete ? (
            <ConfirmDialog
              open
              onOpenChange={(open) => {
                if (!open) setPendingDelete(null);
              }}
              destructive
              title={t("storefront.studioStates.manager.landingDeleteTitle")}
              description={t("storefront.studioStates.manager.landingDeleteBody", {
                name: pendingDelete.name,
                count: pendingDelete.imageCount,
              })}
              confirmLabel={t("storefront.studioStates.manager.landingDeleteConfirm")}
              onConfirm={() => mutate(pendingDelete.id, "delete")}
            />
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * Split-screen Visual COD Landing Page Studio:
 * left side edits the image funnel stack & spacing, right side previews the
 * real mobile-first Algerian COD funnel live inside a 390px phone frame.
 */
function LandingPageVisualStudio({
  page,
  parentStorefront,
  catalogProduct,
  canManage,
  busy: parentBusy,
  onPublishToggle,
  onCopyLink,
  onDone,
}: {
  page: LandingPageRow;
  parentStorefront: StorefrontConfig | null;
  catalogProduct: (StorefrontStudioProduct & { description?: string | null }) | null;
  canManage: boolean;
  busy: boolean;
  onPublishToggle: () => void;
  onCopyLink: () => void;
  onDone: () => void;
}) {
  const { t, locale } = useI18n();
  const lang = locale.startsWith("ar") ? "ar" : locale.startsWith("fr") ? "fr" : "en";
  const ui = (ar: string, fr: string, en: string) =>
    lang === "ar" ? ar : lang === "fr" ? fr : en;
  const router = useRouter();
  const [images, setImages] = useState<LandingPageImageRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [savingGap, setSavingGap] = useState(false);
  const [imageGap, setImageGap] = useState(page.imageGap);
  const [dragOver, setDragOver] = useState(false);
  const [previewLocale, setPreviewLocale] = useState<"ar" | "fr" | "en">(lang);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewFallback, setPreviewFallback] = useState(false);
  const [previewBundle, setPreviewBundle] = useState<1 | 2 | 3>(2);
  const [previewDelivery, setPreviewDelivery] = useState<"home" | "desk">("home");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const previewDraft = useMemo<StorefrontStudioDraft>(() => {
    if (parentStorefront) {
      const base = createStorefrontStudioDraft(parentStorefront);
      return {
        ...base,
        selectedProductIds: [page.productId],
      };
    }
    const theme = createDefaultStorefrontTheme("pulse");
    theme.mode = "landing";
    return {
      name: page.name,
      slug: page.storefrontSlug,
      description: "",
      theme,
      selectedProductIds: [page.productId],
      isActive: true,
    };
  }, [page.name, page.productId, page.storefrontSlug, parentStorefront]);

  const previewProduct = useMemo(
    () =>
      catalogProduct ?? {
        id: page.productId,
        name: page.productName,
        price: 4500,
        sku: null,
        stock: 20,
        images: null,
      },
    [catalogProduct, page.productId, page.productName],
  );

  // Render the REAL production storefront engine inside the 390px phone frame
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setPreviewLoading(true);
      try {
        const response = await fetch("/api/storefront/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            draft: previewDraft,
            products: [previewProduct],
            locale: previewLocale,
            page: "landing-page",
            productId: page.productId,
            landingImages: (images ?? []).map((img) => ({
              url: img.url,
              altText: img.altText ?? page.productName,
            })),
            landingImageGap: imageGap,
          }),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = (await response.json()) as { html?: string };
        if (typeof data.html === "string" && data.html.length > 0) {
          setPreviewHtml(data.html);
          setPreviewFallback(false);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        setPreviewFallback(true);
      } finally {
        if (!controller.signal.aborted) setPreviewLoading(false);
      }
    }, previewHtml === null ? 0 : 120);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- previewHtml intentionally omitted to avoid loop
  }, [imageGap, images, page.productId, page.productName, previewDraft, previewLocale, previewProduct]);

  const srcDocHtml = useMemo(() => {
    if (!previewHtml) return null;
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    if (!origin || !/^https?:\/\//i.test(origin)) return previewHtml;
    const safeOrigin = origin.replaceAll('"', "&quot;");
    return previewHtml
      .replace("<head>", `<head>\n<base href="${safeOrigin}/">`)
      .replace("<body ", `<body data-sf-host-origin="${safeOrigin}" `);
  }, [previewHtml]);

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/storefront/landing-pages/${encodeURIComponent(page.id)}/images`)
      .then((response) => response.json().catch(() => ({})))
      .then((data: { images?: LandingPageImageRow[] }) => {
        if (!cancelled) setImages(data.images ?? []);
      })
      .catch(() => {
        if (!cancelled) {
          setImages([]);
          toast.error(t("storefronts.landing.error"));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [page.id, t]);

  async function reloadImages(): Promise<void> {
    const response = await fetch(
      `/api/storefront/landing-pages/${encodeURIComponent(page.id)}/images`,
    );
    const data = (await response.json().catch(() => ({}))) as { images?: LandingPageImageRow[] };
    setImages(data.images ?? []);
  }

  async function uploadFiles(files: FileList | File[]): Promise<void> {
    if (!canManage || busy) return;
    const list = Array.from(files).filter((file) => file.type.startsWith("image/"));
    if (list.length === 0) return;
    setBusy(true);
    try {
      for (const file of list) {
        const uploadForm = new FormData();
        uploadForm.append("file", file);
        uploadForm.append("type", "image");
        const uploadResponse = await fetch("/api/upload", {
          method: "POST",
          body: uploadForm,
        });
        const uploadData = (await uploadResponse.json().catch(() => ({}))) as ApiPayload;
        if (!uploadResponse.ok || !uploadData.url) {
          toast.error(uploadData.error ?? t("storefronts.landing.error"));
          continue;
        }
        const attachResponse = await fetch(
          `/api/storefront/landing-pages/${encodeURIComponent(page.id)}/images`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: uploadData.url }),
          },
        );
        if (!attachResponse.ok) {
          const attachData = (await attachResponse.json().catch(() => ({}))) as ApiPayload;
          toast.error(attachData.error ?? t("storefronts.landing.error"));
        }
      }
      toast.success(t("storefronts.landing.imageAddedToast"));
      await reloadImages();
      router.refresh();
    } catch {
      toast.error(t("storefronts.landing.error"));
    } finally {
      setBusy(false);
    }
  }

  async function saveSpacing(nextGap: number): Promise<void> {
    if (!canManage) return;
    setSavingGap(true);
    try {
      const response = await fetch(`/api/storefront/landing-pages/${encodeURIComponent(page.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageGap: nextGap }),
      });
      if (!response.ok) {
        toast.error(t("storefronts.landing.error"));
        return;
      }
      router.refresh();
    } catch {
      toast.error(t("storefronts.landing.error"));
    } finally {
      setSavingGap(false);
    }
  }

  async function moveImage(index: number, direction: -1 | 1): Promise<void> {
    if (!images || !canManage || busy) return;
    const target = index + direction;
    if (target < 0 || target >= images.length) return;
    const next = [...images];
    const moved = next.splice(index, 1)[0];
    if (!moved) return;
    next.splice(target, 0, moved);
    setImages(next);
    setBusy(true);
    try {
      const response = await fetch(
        `/api/storefront/landing-pages/${encodeURIComponent(page.id)}/images/reorder`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ imageIds: next.map((image) => image.id) }),
        },
      );
      if (!response.ok) {
        await reloadImages();
        toast.error(t("storefronts.landing.error"));
        return;
      }
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function removeImage(imageId: string): Promise<void> {
    if (!canManage || busy) return;
    setBusy(true);
    try {
      const response = await fetch(
        `/api/storefront/landing-pages/${encodeURIComponent(page.id)}/images/${encodeURIComponent(imageId)}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        toast.error(t("storefronts.landing.error"));
        return;
      }
      toast.success(t("storefronts.landing.imageDeletedToast"));
      await reloadImages();
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="overflow-hidden border-primary/30 shadow-layer">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-surface-1/80 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-control bg-primary-soft text-primary-ink">
            <Smartphone className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="truncate text-sm font-semibold">{page.name}</h3>
              <Badge variant="outline" className={STATUS_STYLES[page.status] ?? ""}>
                {t(`storefronts.landing.status.${page.status}`)}
              </Badge>
            </div>
            <p className="truncate text-xs text-muted-foreground">{page.productName}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {parentStorefront ? (
            <Button size="sm" variant="outline" asChild>
              <Link href={`/storefronts/${encodeURIComponent(parentStorefront.id)}/studio`}>
                <PenLine className="me-1.5 size-3.5" aria-hidden="true" />
                {ui("تخصيص تصميم المتجر", "Thème du store", "Edit store theme")}
              </Link>
            </Button>
          ) : null}
          <Button size="sm" variant="outline" onClick={onCopyLink}>
            <Link2 className="me-1.5 size-3.5" aria-hidden="true" />
            {ui("نسخ الرابط", "Copier le lien", "Copy link")}
          </Button>
          {page.status === "published" ? (
            <Button size="sm" variant="outline" asChild>
              <a
                href={`/storefront/${page.storefrontSlug}/lp/${page.slug}`}
                target="_blank"
                rel="noreferrer"
              >
                <Eye className="me-1.5 size-3.5" aria-hidden="true" />
                {ui("معاينة حية", "Voir en ligne", "View live")}
              </a>
            </Button>
          ) : null}
          {canManage ? (
            <Button size="sm" disabled={parentBusy} onClick={onPublishToggle}>
              {page.status === "published"
                ? t("storefronts.landing.unpublish")
                : t("storefronts.landing.publish")}
            </Button>
          ) : null}
          <Button size="icon-sm" variant="ghost" onClick={onDone} aria-label={t("storefronts.landing.close")}>
            <X className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div className="grid lg:grid-cols-[minmax(0,1fr)_420px]">
        {/* Left pane: visual funnel builder controls */}
        <div className="space-y-5 p-4 lg:border-e">
          {canManage ? (
            <div className="space-y-3">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                onChange={(event) => {
                  if (event.target.files) void uploadFiles(event.target.files);
                  event.target.value = "";
                }}
              />
              <div
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragOver(false);
                  if (event.dataTransfer.files) void uploadFiles(event.dataTransfer.files);
                }}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={cn(
                  "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-surface border-2 border-dashed p-6 text-center transition-colors",
                  dragOver
                    ? "border-primary bg-primary-subtle"
                    : "border-border/80 bg-muted/20 hover:border-primary/45 hover:bg-primary-subtle/40",
                )}
              >
                {busy || images === null ? (
                  <Loader2 className="size-6 animate-spin text-primary" aria-hidden="true" />
                ) : (
                  <Upload className="size-6 text-primary" aria-hidden="true" />
                )}
                <p className="text-sm font-medium">
                  {ui(
                    "اسحب صور صفحة الهبوط هنا أو انقر للرفع (يمكن رفع عدة صور دفعة واحدة)",
                    "Glissez vos images ici ou cliquez pour importer (multi-fichiers)",
                    "Drop funnel images here or click to upload (multi-file supported)",
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  {ui(
                    "تُرتّب الصور عموديًا بأسلوب YouCan فوق نموذج الطلب COD مباشرة",
                    "Empilées verticalement style YouCan juste au-dessus du formulaire COD",
                    "Stacked vertically YouCan-style directly above the 1-step COD order form",
                  )}
                </p>
              </div>

              {/* Spacing slider */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border bg-surface-1/50 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-xs font-medium">
                    {ui("المسافة بين صور العرض", "Espacement entre les images", "Spacing between funnel images")}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {imageGap === 0
                      ? ui("0px · متصل بالكامل كصفحة إعلانية واحدة", "0px · Flux continu sans coupure", "0px · Seamless full-bleed ad flow")
                      : `${imageGap}px`}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={0}
                    max={36}
                    step={2}
                    value={imageGap}
                    onChange={(event) => setImageGap(Number(event.target.value))}
                    onMouseUp={() => void saveSpacing(imageGap)}
                    onTouchEnd={() => void saveSpacing(imageGap)}
                    onKeyUp={() => void saveSpacing(imageGap)}
                    onBlur={() => void saveSpacing(imageGap)}
                    aria-label={t("storefronts.landing.imageGap")}
                    className="w-28 accent-primary"
                  />
                  {savingGap ? (
                    <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-hidden="true" />
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {ui("ترتيب صور الصفحة", "Ordre des visuels", "Visual stack order")} ({images?.length ?? 0})
              </p>
            </div>
            {images && images.length > 0 ? (
              <ul className="space-y-2">
                {images.map((image, index) => (
                  <li
                    key={image.id}
                    className="flex items-center gap-3 rounded-control border bg-background p-2 transition-colors hover:border-primary/35"
                  >
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold tabular-nums text-muted-foreground">
                      {index + 1}
                    </span>
                    {/* eslint-disable-next-line @next/next/no-img-element -- local immutable uploads preview */}
                    <img src={image.url} alt={image.altText ?? ""} className="size-12 shrink-0 rounded object-cover" />
                    <span dir="ltr" className="min-w-0 flex-1 truncate text-start font-mono text-xs text-muted-foreground">
                      {image.url}
                    </span>
                    {canManage ? (
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          disabled={busy || index === 0}
                          onClick={() => void moveImage(index, -1)}
                          aria-label={t("storefronts.landing.moveUp")}
                        >
                          <ArrowUp className="size-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          disabled={busy || index === images.length - 1}
                          onClick={() => void moveImage(index, 1)}
                          aria-label={t("storefronts.landing.moveDown")}
                        >
                          <ArrowDown className="size-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => void removeImage(image.id)}
                          aria-label={t("storefronts.landing.deleteImage")}
                        >
                          <Trash2 className="size-3.5 text-destructive" aria-hidden="true" />
                        </Button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : images && images.length === 0 ? (
              <div className="rounded-control border border-dashed p-6 text-center text-sm text-muted-foreground">
                <FileStack className="mx-auto mb-2 size-5 opacity-60" aria-hidden="true" />
                {t("storefronts.landing.imagesEmpty")}
              </div>
            ) : (
              <p className="py-6 text-center text-sm text-muted-foreground">{t("storefronts.landing.imagesLoading")}</p>
            )}
          </div>
        </div>

        {/* Right pane: REAL production engine 390px Mobile COD Funnel Preview */}
        <div className="flex flex-col items-center bg-muted/40 bg-[radial-gradient(var(--border)_1px,transparent_1px)] [background-size:14px_14px] p-5">
          <div className="mb-2.5 flex w-full max-w-[360px] items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <Smartphone className="size-3.5" aria-hidden="true" />
              <span>{ui("معاينة حية حقيقية (390px)", "Aperçu réel (390px)", "Live Real Preview (390px)")}</span>
              {previewLoading ? <Loader2 className="size-3 animate-spin" aria-hidden="true" /> : null}
            </span>
            <div className="inline-flex rounded-full border bg-background p-0.5" role="group" aria-label={t("storefront.language.label")}>
              {(["ar", "fr", "en"] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  aria-pressed={previewLocale === code}
                  onClick={() => setPreviewLocale(code)}
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase transition-colors",
                    previewLocale === code
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {code}
                </button>
              ))}
            </div>
          </div>

          <div className="w-full max-w-[356px] overflow-hidden rounded-[30px] border bg-background shadow-(--elevation-3) ring-[6px] ring-foreground/85">
            <div className="flex h-6 items-center justify-center border-b bg-background">
              <span className="h-1.5 w-14 rounded-full bg-foreground/20" />
            </div>

            {!previewFallback && srcDocHtml ? (
              <div className="relative h-[580px] w-full overflow-hidden bg-background">
                <iframe
                  data-landing-studio-frame="true"
                  sandbox="allow-scripts allow-same-origin"
                  title={page.name}
                  srcDoc={srcDocHtml}
                  className="absolute top-0 start-0 border-0 bg-background"
                  style={{
                    width: 390,
                    height: Math.round(580 / (344 / 390)),
                    transform: `scale(${(344 / 390).toFixed(4)})`,
                    transformOrigin: locale === "ar" ? "top right" : "top left",
                  }}
                />
              </div>
            ) : !previewFallback ? (
              <div className="flex h-[580px] items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>{t("common.loading")}</span>
              </div>
            ) : (
              <div className="max-h-[540px] overflow-y-auto">
              {/* Top COD announcement */}
              <div className="bg-primary px-3 py-1.5 text-center text-[11px] font-semibold text-primary-foreground">
                {ui("الدفع عند الاستلام · توصيل سريع لـ 58 ولاية", "Paiement à la livraison · 58 Wilayas", "Cash on Delivery · Fast 58-Wilaya Shipping")}
              </div>

              {/* Image stack */}
              {images && images.length > 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: `${imageGap}px` }}>
                  {images.map((image) => (
                    // eslint-disable-next-line @next/next/no-img-element -- live preview of uploaded stack
                    <img key={image.id} src={image.url} alt={image.altText ?? page.productName} className="w-full object-cover" />
                  ))}
                </div>
              ) : (
                <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 bg-muted/50 p-6 text-center text-xs text-muted-foreground">
                  <ShoppingBag className="size-7 opacity-40" aria-hidden="true" />
                  <span>{ui("ارفع صور المنتج لتظهر هنا فورًا", "Importez vos images pour l'aperçu", "Upload images to preview here")}</span>
                </div>
              )}

              {/* Live interactive COD card preview */}
              <div className="space-y-3 p-3.5">
                <div>
                  <p className="text-sm font-bold leading-snug">{page.productName}</p>
                  <p className="mt-1 flex items-center gap-1 text-[11px] text-success-ink">
                    <BadgeCheck className="size-3.5" aria-hidden="true" />
                    {ui("متوفر · تأكيد هاتفي مجاني", "En stock · Confirmation gratuite", "In stock · Free phone confirmation")}
                  </p>
                </div>

                {/* Quantity-tier bundle preview */}
                <div className="space-y-1.5">
                  {([
                    { q: 1 as const, label: ui("قطعة واحدة", "1 Pièce", "1 Piece"), badge: null },
                    { q: 2 as const, label: ui("قطعتان · وفر 15%", "2 Pièces · -15%", "2 Pieces · Save 15%"), badge: ui("الأكثر طلبًا", "Populaire", "Most popular") },
                    { q: 3 as const, label: ui("3 قطع · توصيل مجاني", "3 Pièces · Livraison offerte", "3 Pieces · Free shipping"), badge: ui("أفضل قيمة", "Meilleur choix", "Best value") },
                  ]).map((tier) => {
                    const selected = previewBundle === tier.q;
                    return (
                      <button
                        key={tier.q}
                        type="button"
                        onClick={() => setPreviewBundle(tier.q)}
                        className={cn(
                          "flex w-full items-center justify-between rounded-control border px-2.5 py-2 text-start text-xs transition-colors",
                          selected
                            ? "border-primary bg-primary-subtle font-semibold text-foreground"
                            : "border-border/70 bg-card text-muted-foreground",
                        )}
                      >
                        <span className="flex items-center gap-2">
                          <span
                            className={cn(
                              "flex size-4 items-center justify-center rounded-full border",
                              selected ? "border-primary bg-primary text-primary-foreground" : "border-border",
                            )}
                          >
                            {selected ? <Check className="size-2.5" aria-hidden="true" /> : null}
                          </span>
                          <span>{tier.label}</span>
                        </span>
                        {tier.badge ? (
                          <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground">
                            {tier.badge}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>

                {/* Delivery mode cards preview */}
                <div className="grid grid-cols-2 gap-1.5">
                  {([
                    { id: "home" as const, icon: Home, label: ui("توصيل للمنزل", "À domicile", "Home") },
                    { id: "desk" as const, icon: Store, label: ui("مكتب التوصيل", "Stop Desk", "Stop Desk") },
                  ]).map(({ id, icon: Icon, label }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setPreviewDelivery(id)}
                      className={cn(
                        "flex items-center justify-center gap-1.5 rounded-control border px-2 py-2 text-[11px] font-medium transition-colors",
                        previewDelivery === id
                          ? "border-primary bg-primary-subtle text-primary-ink"
                          : "border-border/70 text-muted-foreground",
                      )}
                    >
                      <Icon className="size-3.5" aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>

                <div className="rounded-control bg-primary px-3 py-2.5 text-center text-xs font-semibold text-primary-foreground shadow-sm">
                  <span className="inline-flex items-center gap-1.5">
                    <Truck className="size-3.5" aria-hidden="true" />
                    {ui("تأكيد الطلب الآن — الدفع عند الاستلام", "Confirmer la commande COD", "Confirm COD Order Now")}
                  </span>
                </div>
              </div>
            </div>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}
