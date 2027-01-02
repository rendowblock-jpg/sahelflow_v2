"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Gift, Loader2, Plus, Trash2, Truck } from "lucide-react";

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
import { StorefrontOffersPreview } from "@/components/shared/empty-state-previews";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import {
  MANAGER_TOUCH,
  ManagerEmpty,
  ManagerNoStore,
  ManagerSaveLine,
  settleResponse,
  useManagerAction,
} from "@/components/storefront/studio/manager-states";
import { toast } from "@/lib/toast";

export interface OfferRow {
  id: string;
  storefrontSlug: string;
  triggerProductName: string;
  triggerVariantId: string | null;
  triggerQuantity: number;
  rewardType: string;
  rewardProductName: string | null;
  rewardQuantity: number | null;
  isActive: boolean;
}

export interface ProductOption {
  id: string;
  name: string;
}

interface Props {
  offers: OfferRow[];
  storefronts: { slug: string; name: string }[];
  products: ProductOption[];
  canManage: boolean;
}

type ApiPayload = { error?: string; code?: string; ok?: boolean };

/**
 * FD-061 EX-4: seller configuration of quantity-tier offers. Trigger
 * product/variant/quantity -> reward product/variant/quantity or free
 * shipping; evaluation semantics (highest trigger wins, reward stock
 * checked) live in the service — this surface only writes configuration.
 */
export function StorefrontOffersManager({
  offers,
  storefronts,
  products,
  canManage,
}: Props) {
  const { t } = useI18n();
  const router = useRouter();
  const { state: actionState, busy, run } = useManagerAction(canManage);
  const [pendingDelete, setPendingDelete] = useState<OfferRow | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({
    slug: storefronts[0]?.slug ?? "",
    triggerProductId: "",
    triggerQuantity: "2",
    rewardType: "free_shipping" as "free_shipping" | "product",
    rewardProductId: "",
    rewardQuantity: "1",
  });

  const productById = useMemo(
    () => new Map(products.map((product) => [product.id, product.name])),
    [products],
  );

  async function createOffer(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    await run(async () => {
      const response = await fetch("/api/storefront/offers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storefrontSlug: form.slug,
          triggerProductId: form.triggerProductId,
          triggerQuantity: Number(form.triggerQuantity),
          rewardType: form.rewardType,
          ...(form.rewardType === "product"
            ? {
                rewardProductId: form.rewardProductId,
                rewardQuantity: Number(form.rewardQuantity),
              }
            : {}),
        }),
      });
      const result = await settleResponse<ApiPayload>(response, t);
      if (!result.ok) return result;
      toast.success(t("storefronts.offers.createdToast"));
      setCreating(false);
      setForm((current) => ({ ...current, triggerProductId: "", rewardProductId: "" }));
      router.refresh();
      return { ok: true };
    });
  }

  async function removeOffer(offerId: string): Promise<void> {
    await run(async () => {
      const response = await fetch(`/api/storefront/offers/${encodeURIComponent(offerId)}`, { method: "DELETE" });
      const result = await settleResponse<ApiPayload>(response, t);
      if (!result.ok) return result;
      toast.success(t("storefronts.offers.deletedToast"));
      router.refresh();
      return { ok: true };
    });
  }

  if (storefronts.length === 0) return <ManagerNoStore />;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-base">
            <Gift className="h-4 w-4 text-primary" aria-hidden="true" />
            {t("storefronts.offers.title")}
          </CardTitle>
          <CardDescription>{t("storefronts.offers.description")}</CardDescription>
        </div>
        {canManage ? (
          <Button
            size="sm"
            className={MANAGER_TOUCH}
            onClick={() => setCreating((value) => !value)}
          >
            <Plus className="size-4" aria-hidden="true" />
            {t("storefronts.offers.create")}
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-4">
        {offers.length === 0 ? (
          <ManagerEmpty
            preview={<StorefrontOffersPreview />}
            title={t("storefront.studioStates.manager.offersEmptyTitle")}
            body={t("storefront.studioStates.manager.offersEmptyBody")}
            action={
              canManage && !creating ? (
                <Button
                  type="button"
                  size="sm"
                  className={MANAGER_TOUCH}
                  onClick={() => setCreating(true)}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  {t("storefronts.offers.create")}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ul className="space-y-2" role="list">
            {offers.map((offer) => (
              <li
                key={offer.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-surface border p-3 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">
                    {offer.triggerProductName}
                    {offer.triggerVariantId
                      ? ` · ${productById.get(offer.triggerVariantId) ?? offer.triggerVariantId}`
                      : ""}{" "}
                    ×{offer.triggerQuantity}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                    {offer.rewardType === "free_shipping" ? (
                      <>
                        <Truck className="h-3 w-3" aria-hidden="true" />
                        {t("storefronts.offers.rewardFreeShipping")}
                      </>
                    ) : (
                      <>
                        <Gift className="h-3 w-3" aria-hidden="true" />
                        {offer.rewardProductName} ×{offer.rewardQuantity}
                      </>
                    )}
                    {" · "}
                    {offer.storefrontSlug}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={offer.isActive ? "success" : "neutral"}>
                    {offer.isActive
                      ? t("storefronts.offers.active")
                      : t("storefronts.offers.inactive")}
                  </Badge>
                  {canManage ? (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 text-destructive [@media(pointer:coarse)]:size-11"
                      disabled={busy}
                      onClick={() => setPendingDelete(offer)}
                      aria-label={t("storefronts.offers.delete")}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}

        {canManage && creating ? (
            <form onSubmit={createOffer} className="space-y-3 rounded-surface border border-primary/25 bg-surface-1/70 p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="offer-slug">{t("storefronts.offers.storefront")}</Label>
                  <Select
                    value={form.slug}
                    onValueChange={(value) => setForm((current) => ({ ...current, slug: value }))}
                  >
                    <SelectTrigger id="offer-slug" className="w-full">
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
                <div className="space-y-1">
                  <Label htmlFor="offer-trigger-product">{t("storefronts.offers.triggerProduct")}</Label>
                  <Select
                    value={form.triggerProductId || "__none__"}
                    onValueChange={(value) =>
                      setForm((current) => ({ ...current, triggerProductId: value === "__none__" ? "" : value }))}
                  >
                    <SelectTrigger id="offer-trigger-product" className="w-full">
                      <SelectValue placeholder="—" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">—</SelectItem>
                      {products.map((product) => (
                        <SelectItem key={product.id} value={product.id}>
                          {product.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="offer-trigger-qty">{t("storefronts.offers.triggerQuantity")}</Label>
                  <Input
                    id="offer-trigger-qty"
                    type="number"
                    min={2}
                    max={999}
                    required
                    dir="ltr"
                    value={form.triggerQuantity}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, triggerQuantity: event.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="offer-reward-type">{t("storefronts.offers.rewardType")}</Label>
                  <Select
                    value={form.rewardType}
                    onValueChange={(value) =>
                      setForm((current) => ({
                        ...current,
                        rewardType: value as "free_shipping" | "product",
                      }))}
                  >
                    <SelectTrigger id="offer-reward-type" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="free_shipping">{t("storefronts.offers.rewardFreeShipping")}</SelectItem>
                      <SelectItem value="product">{t("storefronts.offers.rewardProduct")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {form.rewardType === "product" ? (
                  <>
                    <div className="space-y-1">
                      <Label htmlFor="offer-reward-product">{t("storefronts.offers.rewardProduct")}</Label>
                      <Select
                        value={form.rewardProductId || "__none__"}
                        onValueChange={(value) =>
                          setForm((current) => ({ ...current, rewardProductId: value === "__none__" ? "" : value }))}
                      >
                        <SelectTrigger id="offer-reward-product" className="w-full">
                          <SelectValue placeholder="—" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">—</SelectItem>
                          {products.map((product) => (
                            <SelectItem key={product.id} value={product.id}>
                              {product.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="offer-reward-qty">{t("storefronts.offers.rewardQuantity")}</Label>
                      <Input
                        id="offer-reward-qty"
                        type="number"
                        min={1}
                        max={999}
                        required
                        dir="ltr"
                        value={form.rewardQuantity}
                        onChange={(event) =>
                          setForm((current) => ({ ...current, rewardQuantity: event.target.value }))}
                      />
                    </div>
                  </>
                ) : null}
              </div>
              <div className="flex gap-2">
                <Button type="submit" size="sm" className={MANAGER_TOUCH} disabled={busy}>
                  {busy ? <Loader2 className="me-1 h-3.5 w-3.5 animate-spin" /> : <Plus className="me-1 h-3.5 w-3.5" />}
                  {t("storefronts.offers.create")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setCreating(false)}
                >
                  {t("storefronts.offers.cancel")}
                </Button>
              </div>
            </form>
        ) : null}
        <ManagerSaveLine state={actionState} verb="remove" />
        {pendingDelete ? (
          <ConfirmDialog
            open
            onOpenChange={(open) => {
              if (!open) setPendingDelete(null);
            }}
            destructive
            title={t("storefront.studioStates.manager.offerDeleteTitle")}
            description={t("storefront.studioStates.manager.offerDeleteBody", {
              name: pendingDelete.triggerProductName,
              quantity: pendingDelete.triggerQuantity,
            })}
            confirmLabel={t("storefront.studioStates.manager.offerDeleteConfirm")}
            onConfirm={() => removeOffer(pendingDelete.id)}
          />
        ) : null}
      </CardContent>
    </Card>
  );
}
