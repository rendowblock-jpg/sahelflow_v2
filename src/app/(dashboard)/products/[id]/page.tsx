import Link from "next/link";
import { notFound } from "next/navigation";
import { Boxes, CheckCircle2, History, Package, ShoppingBag, TrendingUp } from "lucide-react";

import { RecordsOfflineBanner } from "@/components/customers/records-status-banner";
import { ProductDetailActions } from "@/components/products/product-detail-actions";
import { ProductDetailHeader } from "@/components/products/product-detail-header";
import { ProductOrderMovementCards } from "@/components/products/product-order-movement-cards";
import { ProductStockEventCards } from "@/components/products/product-stock-event-cards";
import { ProductVariantPicker, type VariantOption } from "@/components/products/product-variant-picker";
import { Breadcrumbs } from "@/components/shared/breadcrumbs";
import { ProductStockHistoryPreview } from "@/components/shared/empty-state-previews";
import { StateSurface } from "@/components/shared/state-surface";
import { RecentRecordTracker } from "@/components/shared/recent-record-tracker";
import { StatCard } from "@/components/shared/stat-card";
import { Badge } from "@/components/ui/badge";
import { BdiValue } from "@/components/ui/bdi-value";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { db, shopContext } from "@/lib/db";
import { productService } from "@/lib/data";
import { getI18n } from "@/lib/i18n-server";
import { requireTrustedAction } from "@/lib/identity/authorization";
import { getProductDetailWorkbench } from "@/lib/products/product-detail-workbench";
import { orderStatusStyles } from "@/lib/shared";
import { cn, formatDZD, formatDate } from "@/lib/utils";
import type { OrderStatus } from "@/types/domain";

export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ id: string }> };

/** Audit sources are snake_case; their copy keys are camelCase. */
const STOCK_SOURCE_KEY = {
  ai_assistant: "aiAssistant",
  ai_action: "aiAction",
  manual: "manual",
  other: "other",
} as const;

/** Who changed the stock, in words (raw actor ids never reach the seller). */
function stockActorKey(actor: string | null): string {
  if (!actor) return "productStock.by.system";
  if (actor.startsWith("ai")) return "productStock.by.ai";
  if (actor.startsWith("person:") || actor.startsWith("member:") || actor === "user") {
    return "productStock.by.person";
  }
  return "productStock.by.system";
}

export default async function ProductDetailPage({ params }: PageProps) {
  const { t, locale } = await getI18n();
  const actorContext = await requireTrustedAction("products.read");
  const { id } = await params;
  const workbench = await getProductDetailWorkbench(actorContext, id);
  if (!workbench) notFound();

  const {
    product,
    recentItems,
    stockHistory,
    orderMovements,
    canManage,
    canReadOrders,
    canReadOrderFinancials,
  } = workbench;
  const categories = canManage
    ? await productService.listCategories({ prisma: db, shop: shopContext })
    : [];
  const isLowStock = product.stock <= product.lowStockThreshold;
  const inventoryValue = product.price * Math.max(0, product.stock);
  const productVariants: VariantOption[] = product.productVariants.map((variant) => ({
    id: variant.id,
    name: variant.name,
    sku: variant.sku,
    price: variant.price,
    stock: variant.stock,
    isActive: variant.isActive,
  }));
  const margin =
    product.cost !== null && product.cost > 0
      ? product.price - product.cost
      : null;
  const marginPct =
    margin !== null && product.price > 0
      ? Math.round((margin / product.price) * 100)
      : null;

  const statusLabels: Record<OrderStatus, string> = {
    draft: t("status.draft"),
    pending: t("status.pending"),
    confirmed: t("status.confirmed"),
    shipped: t("status.shipped"),
    delivered: t("status.delivered"),
    returned: t("status.returned"),
    refused: t("status.refused"),
    cancelled: t("status.cancelled"),
  };
  const statusBadgeVariant: Record<
    OrderStatus,
    "default" | "secondary" | "destructive" | "outline"
  > = {
    draft: "outline",
    pending: "secondary",
    confirmed: "default",
    shipped: "default",
    delivered: "default",
    returned: "destructive",
    refused: "destructive",
    cancelled: "destructive",
  };

  return (
    <div className="app-content page-sections">
      {/* R4-f: journal this visit for the command palette's Recent section. */}
      <RecentRecordTracker
        kind="product"
        id={product.id}
        label={product.name}
        href={`/products/${product.id}`}
      />
      <Breadcrumbs
        items={[
          { label: t("products.title"), href: "/products" },
          { label: product.name },
        ]}
      />

      <RecordsOfflineBanner kind="product" />

      <ProductDetailHeader
        name={product.name}
        description={
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            {product.sku ? (
              <span className="inline-flex items-center gap-1">
                <span>{t("products.sku")}:</span>
                <BdiValue className="font-mono text-xs">{product.sku}</BdiValue>
              </span>
            ) : null}
            {product.sku && product.category?.name ? (
              <span aria-hidden="true" className="text-border">·</span>
            ) : null}
            {product.category?.name ? (
              <bdi dir="auto">{product.category.name}</bdi>
            ) : null}
            {(product.sku || product.category?.name) ? (
              <span aria-hidden="true" className="text-border">·</span>
            ) : null}
            <BdiValue>{formatDate(product.createdAt, locale)}</BdiValue>
          </span>
        }
        lowStockLabel={isLowStock ? t("products.lowStock") : null}
        actions={canManage ? <ProductDetailActions product={product} categories={categories} /> : null}
      />

      <div className="card-grid-4">
        <StatCard
          label={t("products.sellPrice")}
          value={formatDZD(product.price, locale)}
          icon={<TrendingUp />}
          subtitle={
            product.cost !== null
              ? `${t("products.cost")}: ${formatDZD(product.cost, locale)}${margin !== null ? ` · ${t("analytics.skuColMargin")}: ${formatDZD(margin, locale)}${marginPct !== null ? ` (\u2066${marginPct}%\u2069)` : ""}` : ""}`
              : undefined
          }
        />
        <StatCard
          label={t("products.stock")}
          value={product.stock}
          icon={<Boxes />}
          subtitle={`${t("products.lowStock")}: ${product.lowStockThreshold}`}
        />
        <StatCard
          label={t("products.inventoryValue")}
          value={formatDZD(inventoryValue, locale)}
          icon={<Package />}
        />
        <StatCard
          label={t("common.status")}
          value={product.isActive ? t("common.active") : t("common.inactive")}
          icon={<CheckCircle2 />}
        />
      </div>

      {productVariants.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("products.variantsSection")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <ProductVariantPicker
              variants={productVariants}
              defaultPrice={product.price}
            />
            <div className="overflow-x-auto rounded-control border border-border/75">
              <Table scrollLabel={t("products.allVariants")}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("products.variantName")}</TableHead>
                    <TableHead>{t("products.sku")}</TableHead>
                    <TableHead className="text-end">{t("orders.price")}</TableHead>
                    <TableHead className="text-end">{t("products.stock")}</TableHead>
                    <TableHead>{t("common.status")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {productVariants.map((variant) => (
                    <TableRow key={variant.id}>
                      <TableCell className="font-medium">{variant.name}</TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {variant.sku ?? "—"}
                      </TableCell>
                      <TableCell className="text-end tabular-nums">
                        {formatDZD(variant.price ?? product.price, locale)}
                      </TableCell>
                      <TableCell className="text-end tabular-nums">
                        {variant.stock}
                      </TableCell>
                      <TableCell>
                        <Badge variant={variant.isActive ? "success" : "neutral"}>
                          {variant.isActive ? t("common.active") : t("common.inactive")}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card data-product-stock-history="audit-trail">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="size-4" aria-hidden="true" />
            {t("productStock.historyTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {stockHistory.length === 0 ? (
            <StateSurface
              kind="empty"
              size="panel"
              preview={<ProductStockHistoryPreview />}
              title={t("productStock.noHistory")}
              description={t("emptyPreviews.stockHistoryHint")}
              testId="product-stock-history-empty"
            />
          ) : (
            <>
              <ProductStockEventCards
                rows={stockHistory.map((event) => ({
                  id: event.id,
                  date: formatDate(event.createdAt, locale),
                  delta: event.delta,
                  toStock: event.toStock,
                  sourceLabel: t(`productStock.source.${STOCK_SOURCE_KEY[event.source]}`),
                  reason: event.reason,
                  actorLabel: t(stockActorKey(event.actor)),
                }))}
                labels={{
                  list: t("productStock.historyTitle"),
                  newStock: t("productStock.newStock"),
                  by: t("productStock.by"),
                }}
              />
              <div className="hidden overflow-x-auto md:block">
              <Table scrollLabel={t("productStock.historyTitle")}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("common.date")}</TableHead>
                    <TableHead className="text-end">{t("productStock.change")}</TableHead>
                    <TableHead className="text-end">{t("productStock.newStock")}</TableHead>
                    <TableHead>{t("productStock.source")}</TableHead>
                    <TableHead>{t("productStock.reason")}</TableHead>
                    <TableHead>{t("productStock.by")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stockHistory.map((event) => (
                    <TableRow key={event.id}>
                      <TableCell className="text-sm text-muted-foreground">
                        {formatDate(event.createdAt, locale)}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "text-end font-medium tabular-nums",
                          event.delta !== null && event.delta > 0 && "text-success",
                          event.delta !== null && event.delta < 0 && "text-destructive",
                        )}
                      >
                        {event.delta === null
                          ? "—"
                          : `${event.delta > 0 ? "+" : ""}${event.delta}`}
                      </TableCell>
                      <TableCell className="text-end tabular-nums">
                        {event.toStock ?? "—"}
                      </TableCell>
                      <TableCell className="text-sm">
                        {t(`productStock.source.${STOCK_SOURCE_KEY[event.source]}`)}
                      </TableCell>
                      <TableCell className="max-w-48 truncate text-sm text-muted-foreground">
                        {event.reason ?? "—"}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {t(stockActorKey(event.actor))}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              </div>
            </>
          )}
          {orderMovements.length > 0 ? (
            <div className="mt-6 space-y-2" data-product-stock-history="order-movements">
              <h3 className="text-sm font-medium">
                {t("productStock.orderMovementsTitle")}
              </h3>
              <ProductOrderMovementCards
                rows={orderMovements.map((movement) => ({
                  id: movement.id,
                  date: formatDate(movement.occurredAt, locale),
                  kindLabel: t(`productStock.kind.${movement.kind}`),
                  quantity: movement.quantity,
                  orderId: movement.orderId ?? null,
                  orderNumber: movement.orderNumber ?? null,
                }))}
                labels={{
                  list: t("productStock.orderMovementsTitle"),
                  quantity: t("productStock.quantity"),
                  order: t("productStock.order"),
                }}
              />
              <div className="hidden overflow-x-auto md:block">
                <Table scrollLabel={t("productStock.orderMovementsTitle")}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("common.date")}</TableHead>
                      <TableHead>{t("productStock.movement")}</TableHead>
                      <TableHead className="text-end">{t("productStock.quantity")}</TableHead>
                      <TableHead>{t("productStock.order")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {orderMovements.map((movement) => (
                      <TableRow key={movement.id}>
                        <TableCell className="text-sm text-muted-foreground">
                          {formatDate(movement.occurredAt, locale)}
                        </TableCell>
                        <TableCell className="text-sm">
                          {t(`productStock.kind.${movement.kind}`)}
                        </TableCell>
                        <TableCell className="text-end tabular-nums">
                          {movement.quantity}
                        </TableCell>
                        <TableCell>
                          {movement.orderId && movement.orderNumber ? (
                            <Link
                              href={`/orders/${movement.orderId}`}
                              className="font-mono text-sm text-primary hover:underline"
                            >
                              {movement.orderNumber}
                            </Link>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          ) : null}
          <p className="mt-3 text-xs text-muted-foreground">
            {t("productStock.coverageNote")}
          </p>
        </CardContent>
      </Card>

      {canReadOrders ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("customers.recentOrders")}</CardTitle>
          </CardHeader>
          <CardContent>
            {recentItems.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-center">
                <ShoppingBag className="mb-2 size-8 text-muted-foreground" aria-hidden="true" />
                <p className="text-sm text-muted-foreground">{t("customers.noOrders")}</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table scrollLabel={t("customers.recentOrders")}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>#</TableHead>
                      <TableHead>{t("common.status")}</TableHead>
                      <TableHead className="text-end">{t("orders.quantity")}</TableHead>
                      <TableHead className="text-end">{t("orders.price")}</TableHead>
                      <TableHead className="text-end">{t("products.value")}</TableHead>
                      <TableHead>{t("common.date")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {recentItems.map((item) => {
                      const status = item.order.status as OrderStatus;
                      const style = orderStatusStyles[status];
                      return (
                        <TableRow key={item.id}>
                          <TableCell className="font-mono text-sm">
                            <Link
                              href={`/orders/${item.order.id}`}
                              className="font-semibold text-foreground underline-offset-4 hover:underline"
                            >
                              {item.order.orderNumber}
                            </Link>
                          </TableCell>
                          <TableCell>
                            {style ? (
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1.5 rounded-control border px-2 py-0.5 text-xs font-medium",
                                  style.bg,
                                  style.text,
                                  style.border,
                                )}
                              >
                                <span className={cn("size-1.5 rounded-full", style.dot)} aria-hidden="true" />
                                {statusLabels[status]}
                              </span>
                            ) : (
                              <Badge variant={statusBadgeVariant[status]}>
                                {statusLabels[status]}
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-end tabular-nums">
                            {item.quantity}
                          </TableCell>
                          <TableCell className="text-end tabular-nums">
                            {canReadOrderFinancials && item.unitPrice !== null
                              ? formatDZD(item.unitPrice, locale)
                              : "—"}
                          </TableCell>
                          <TableCell className="text-end tabular-nums">
                            {canReadOrderFinancials && item.total !== null
                              ? formatDZD(item.total, locale)
                              : "—"}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {formatDate(item.order.createdAt, locale)}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
