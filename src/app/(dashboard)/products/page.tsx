import { redirect } from "next/navigation";
import { AlertTriangle, Banknote, Boxes, Package } from "lucide-react";

import { ProductsDataTable } from "@/components/products/products-data-table";
import { OfflineWriteGate } from "@/components/orders/offline-write-gate";
import { CreateParamDialog } from "@/components/shared/create-param-dialog";
import { ImportExportButtons } from "@/components/shared/import-export-buttons";
import { PageHeader } from "@/components/shared/page-header";
import {
  WorkbenchSummaryCurrencyValue,
  WorkbenchSummaryRibbon,
} from "@/components/system/workbench-summary-ribbon";
import { productService } from "@/lib/data";
import { db, shopContext } from "@/lib/db";
import { getI18n } from "@/lib/i18n-server";
import { requireTrustedAction } from "@/lib/identity/authorization";
import {
  getProductsWorkbenchPage,
  getProductWorkbenchSummary,
} from "@/lib/products/product-workbench";
import { formatDZD, intlLocale, numberFormatter } from "@/lib/utils";

export const dynamic = "force-dynamic";

type ProductsPageProps = {
  searchParams: Promise<{
    page?: string;
    q?: string;
    create?: string;
    stock?: string;
    category?: string;
  }>;
};

export default async function ProductsPage({ searchParams }: ProductsPageProps) {
  const { t, locale } = await getI18n();
  const actorContext = await requireTrustedAction("products.read");
  const {
    page: pageRaw,
    q: qRaw,
    stock: stockRaw,
    category: categoryRaw,
  } = await searchParams;
  const stockFilter =
    stockRaw === "low" || stockRaw === "out" ? stockRaw : null;
  const lowStockOnly = stockFilter === "low";
  const categoryId = categoryRaw?.trim() || undefined;
  const requestedPage = Number.parseInt(pageRaw ?? "1", 10);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0
    ? requestedPage
    : 1;
  const q = qRaw?.trim() || undefined;

  const [fallback, summary, categories] = await Promise.all([
    getProductsWorkbenchPage(actorContext, {
      page,
      pageSize: 25,
      q,
      lowStock: lowStockOnly,
      stock: stockFilter,
      categoryId,
    }),
    getProductWorkbenchSummary(actorContext),
    productService.listCategories({ prisma: db, shop: shopContext }),
  ]);
  const lastPage = Math.max(1, Math.ceil(fallback.total / fallback.pageSize));
  if (page > lastPage) {
    const params = new URLSearchParams({ page: String(lastPage) });
    if (q) params.set("q", q);
    if (stockFilter) params.set("stock", stockFilter);
    if (categoryId) params.set("category", categoryId);
    redirect(`/products?${params.toString()}`);
  }

  const access = fallback.fieldAccess;
  const canCreate = access.manage && access.cost && access.costUpdate;

  return (
    <div className="app-content page-sections">
      <PageHeader
        title={t("products.title")}
        description={`${t("products.totalStock")}: ${numberFormatter(intlLocale(locale)).format(summary.stockUnits)} · ${t("products.inventoryValue")}: ${formatDZD(summary.inventoryValue, locale)}`}
        actions={access.export || access.import || canCreate ? (
          <div className="flex flex-wrap items-center gap-2">
            {access.export || access.import ? (
              <ImportExportButtons
                exportRoute={access.export ? "/api/export/products" : undefined}
                importRoute={access.import ? "/api/import/products" : undefined}
              />
            ) : null}
            {canCreate ? (
              <OfflineWriteGate>
                <CreateParamDialog kind="product" categories={categories} />
              </OfflineWriteGate>
            ) : null}
          </div>
        ) : undefined}
      />

      <WorkbenchSummaryRibbon
        label={t("products.kpiStrip")}
        items={[
          {
            id: "total",
            label: t("products.total"),
            value: summary.total,
            icon: <Package />,
            href: "/products",
            active: !lowStockOnly,
          },
          {
            id: "active",
            label: t("common.active"),
            value: summary.active,
            icon: <Boxes />,
            tone: "positive",
            hint: t("products.activeOutOf", { total: summary.total }),
          },
          {
            id: "low-stock",
            label: t("products.lowStock"),
            value: summary.lowStock,
            icon: <AlertTriangle />,
            tone: summary.lowStock > 0 ? "warning" : "neutral",
            hint:
              summary.lowStock > 0
                ? t("products.needsRestock")
                : t("products.stockOk"),
            href: lowStockOnly ? "/products" : "/products?stock=low",
            active: lowStockOnly,
          },
          {
            id: "inventory-value",
            label: t("products.inventoryValue"),
            value: (
              <WorkbenchSummaryCurrencyValue
                amount={summary.inventoryValue}
                locale={locale}
              />
            ),
            icon: <Banknote />,
          },
        ]}
      />

      <ProductsDataTable
        fallback={{
          ...fallback,
          products: fallback.products.map((product) => ({
            ...product,
            createdAt:
              product.createdAt instanceof Date
                ? product.createdAt.toISOString()
                : product.createdAt,
          })),
        }}
        categories={categories}
      />
    </div>
  );
}
