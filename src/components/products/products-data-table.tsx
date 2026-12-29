"use client";

import { useRouter } from "next/navigation";
import { AlertTriangle, Eye, X } from "lucide-react";
import { useQueryState } from "nuqs";
import type { ColumnDef } from "@tanstack/react-table";

import { DataTable } from "@/components/data-table/data-table";
import {
  EntityInspector,
  EntityLink,
  EntityPreview,
} from "@/components/entities/entity-context";
import { TechnicalValue } from "@/components/i18n/technical-value";
import { ProductRowActions } from "@/components/products/product-row-actions";
import { ProductThumbnail } from "@/components/products/product-thumbnail";
import { ListSearchInput } from "@/components/shared/list-search-input";
import { ProductsEmptyState } from "@/components/shared/empty-states";
import { RecordsListStatusBanner } from "@/components/customers/records-status-banner";
import { OfflineWriteGate } from "@/components/orders/offline-write-gate";
import { resolveState } from "@/components/shared/resolve-state";
import { StateView } from "@/components/shared/state-view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useProducts,
  type ProductListItem,
  type ProductsResponse,
} from "@/hooks/swr/use-products";
import { useI18n } from "@/hooks/use-i18n";
import { useListSearchScope } from "@/hooks/use-list-search-scope";
import { translateServerError } from "@/lib/i18n/translate-server-error";
import { formatDZD, intlLocale, numberFormatter } from "@/lib/utils";
import type { Category } from "@/types/domain";

interface ProductsDataTableProps {
  fallback: ProductsResponse;
  categories: Category[];
}

export function ProductsDataTable({
  fallback,
  categories,
}: ProductsDataTableProps) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const { hasActiveFilters: hasSearchFilter, clearFilters: clearSearch } = useListSearchScope();
  const [stockFilter, setStockFilter] = useQueryState("stock", {
    defaultValue: "",
    shallow: true,
  });
  const [categoryFilter, setCategoryFilter] = useQueryState("category", {
    defaultValue: "",
    shallow: true,
  });
  const hasActiveFilters =
    hasSearchFilter || Boolean(stockFilter) || Boolean(categoryFilter);
  const clearFilters = () => {
    clearSearch();
    void setStockFilter(null);
    void setCategoryFilter(null);
  };
  const { data, error, isLoading, mutate, pagination } = useProducts({ fallback });
  // Rows we hold are kept when a refresh fails (partial); a retry in flight shows the skeleton, not the old error.
  const state = resolveState({ loading: isLoading, error, data });
  const fieldAccess = data?.fieldAccess ?? fallback.fieldAccess;
  const categoryNames = new Map(
    categories.map((category) => [category.id, category.name]),
  );
  const integerFormatter = numberFormatter(
    intlLocale(locale),
    { maximumFractionDigits: 0 },
  );

  const columns: ColumnDef<ProductListItem, unknown>[] = [
    {
      accessorKey: "name",
      header: () => t("products.productName"),
      cell: ({ row }) => {
        const product = row.original;
        return (
          <div
            data-product-identity="true"
            className="flex min-w-[13rem] items-center gap-3 py-0.5"
          >
            <ProductThumbnail src={product.images?.[0]} alt="" />
            <div className="min-w-0 flex-1">
              <EntityLink
                href={`/products/${product.id}`}
                label={product.name}
                className="block truncate font-semibold"
              />
              <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                {product.sku ? (
                  <TechnicalValue className="inline-block max-w-40 truncate align-bottom">
                    {product.sku}
                  </TechnicalValue>
                ) : null}
                {product.sku ? null : <span aria-hidden="true">—</span>}
              </div>
            </div>
          </div>
        );
      },
      meta: { mobile: { slot: "title" } },
    },
    {
      id: "category",
      header: () => t("products.category"),
      cell: ({ row }) => {
        const categoryId = row.original.categoryId;
        const category = categoryId ? categoryNames.get(categoryId) : undefined;
        return category ? (
          <span className="block max-w-44 truncate text-sm">
            <bdi dir="auto">{category}</bdi>
          </span>
        ) : (
          <span className="text-muted-foreground" aria-hidden="true">
            —
          </span>
        );
      },
      meta: { mobile: { slot: "subtitle" } },
    },
    {
      accessorKey: "price",
      header: () => t("orders.price"),
      cell: ({ row }) => (
        <span className="font-medium tabular-nums">
          {formatDZD(row.original.price, locale)}
        </span>
      ),
      meta: { align: "end", mobile: { slot: "amount" } },
    },
    {
      accessorKey: "stock",
      header: () => t("products.stock"),
      cell: ({ row }) => {
        const isLowStock =
          row.original.stock <= row.original.lowStockThreshold;
        return (
          <span
            className={
              isLowStock
                ? "inline-flex min-w-16 items-center justify-center gap-1.5 font-semibold tabular-nums text-destructive"
                : "inline-flex min-w-16 items-center justify-center font-medium tabular-nums"
            }
            title={isLowStock ? t("products.lowStock") : undefined}
          >
            {integerFormatter.format(row.original.stock)}
            {isLowStock ? (
              <>
                <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="sr-only">{t("products.low")}</span>
              </>
            ) : null}
          </span>
        );
      },
      meta: { align: "center", width: "w-28", mobile: { slot: "field" } },
    },
    {
      accessorKey: "isActive",
      header: () => t("common.status"),
      cell: ({ row }) => (
        <Badge variant={row.original.isActive ? "secondary" : "outline"}>
          {row.original.isActive ? t("common.active") : t("common.inactive")}
        </Badge>
      ),
      meta: { align: "center", hideOn: "sm", mobile: { slot: "status" } },
    },
    {
      id: "actions",
      header: () => t("common.actions"),
      cell: ({ row }) => {
        const product = row.original;
        const category = product.categoryId
          ? categoryNames.get(product.categoryId)
          : undefined;
        return (
          <div className="flex items-center justify-end gap-1">
            <EntityInspector
              title={product.name}
              description={
                product.sku ? (
                  <TechnicalValue>{product.sku}</TechnicalValue>
                ) : (
                  category
                )
              }
              fullHref={`/products/${product.id}`}
              fullLabel={t("products.viewDetails", { name: product.name })}
              trigger={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("products.viewDetails", {
                    name: product.name,
                  })}
                >
                  <Eye className="size-4" aria-hidden="true" />
                </Button>
              }
            >
              <EntityPreview
                title={product.name}
                description={category}
                metadata={
                  product.sku ? (
                    <>
                      {t("products.sku")}: {" "}
                      <TechnicalValue>{product.sku}</TechnicalValue>
                    </>
                  ) : undefined
                }
              >
                <div className="mb-3 flex items-center gap-3 rounded-surface border border-border/70 bg-muted/20 p-2.5">
                  <ProductThumbnail
                    src={product.images?.[0]}
                    alt=""
                    className="size-12"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">
                      {product.name}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {product.sku ? (
                        <TechnicalValue>{product.sku}</TechnicalValue>
                      ) : null}
                      {product.sku && category ? (
                        <span aria-hidden="true"> · </span>
                      ) : null}
                      {category ?? (product.sku ? null : "—")}
                    </p>
                  </div>
                </div>
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      {t("orders.price")}
                    </dt>
                    <dd className="mt-1 font-medium tabular-nums">
                      {formatDZD(product.price, locale)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      {t("products.stock")}
                    </dt>
                    <dd className="mt-1 font-medium tabular-nums">
                      {integerFormatter.format(product.stock)}
                    </dd>
                  </div>
                  {fieldAccess.cost ? (
                    <div>
                      <dt className="text-xs text-muted-foreground">
                        {t("products.cost")}
                      </dt>
                      <dd className="mt-1 font-medium tabular-nums">
                        {product.cost === null
                          ? "—"
                          : formatDZD(product.cost, locale)}
                      </dd>
                    </div>
                  ) : null}
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      {t("common.status")}
                    </dt>
                    <dd className="mt-1 font-medium">
                      {product.isActive
                        ? t("common.active")
                        : t("common.inactive")}
                    </dd>
                  </div>
                </dl>
              </EntityPreview>
            </EntityInspector>
            {fieldAccess.manage ? (
              <OfflineWriteGate>
                <ProductRowActions
                  product={product}
                  categories={categories}
                />
              </OfflineWriteGate>
            ) : null}
          </div>
        );
      },
      meta: { align: "end", width: "w-20" },
      enableSorting: false,
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <ListSearchInput
          className="min-w-[14rem] max-w-sm flex-1"
          placeholder={t("products.searchPlaceholder")}
        />
        {categories.length > 0 ? (
          <Select
            value={categoryFilter || "all"}
            onValueChange={(value) =>
              void setCategoryFilter(value === "all" ? null : value)
            }
          >
            <SelectTrigger
              className="h-9 w-auto min-w-[10rem]"
              aria-label={t("products.category")}
            >
              <SelectValue placeholder={t("products.category")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                {locale === "ar"
                  ? "كل الفئات"
                  : locale === "fr"
                    ? "Toutes les catégories"
                    : "All categories"}
              </SelectItem>
              {categories.map((category) => (
                <SelectItem key={category.id} value={category.id}>
                  <bdi dir="auto">{category.name}</bdi>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        <Select
          value={stockFilter || "all"}
          onValueChange={(value) =>
            void setStockFilter(value === "all" ? null : value)
          }
        >
          <SelectTrigger
            className="h-9 w-auto min-w-[9.5rem]"
            aria-label={t("products.stock")}
          >
            <SelectValue placeholder={t("products.stock")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">
              {locale === "ar"
                ? "كل المخزون"
                : locale === "fr"
                  ? "Tout le stock"
                  : "All stock"}
            </SelectItem>
            <SelectItem value="low">{t("products.lowStock")}</SelectItem>
            <SelectItem value="out">
              {locale === "ar"
                ? "نفد المخزون"
                : locale === "fr"
                  ? "Rupture de stock"
                  : "Out of stock"}
            </SelectItem>
          </SelectContent>
        </Select>
        {hasActiveFilters ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={clearFilters}
            className="h-9 px-2.5 text-muted-foreground hover:text-foreground"
          >
            <X className="me-1 size-3.5" aria-hidden="true" />
            {locale === "ar" ? "مسح الفلاتر" : locale === "fr" ? "Effacer" : "Clear"}
          </Button>
        ) : null}
      </div>
      <RecordsListStatusBanner error={isLoading ? null : error} rows={data?.products} onRefresh={() => void mutate()} />
      {state === "error" ? (
        <StateView
          kind="error"
          size="inline"
          title={t("error.requestFailed")}
          description={translateServerError(error?.message ?? "", t, t("error.requestFailed"))}
          onRetry={() => void mutate()}
        />
      ) : (
        <>
          <DataTable
            columns={columns}
            data={data?.products ?? []}
            isLoading={isLoading}
            pagination={pagination}
            onRowClick={(row) => router.push(`/products/${row.id}`)}
            getRowId={(row) => row.id}
            emptyState={
              hasActiveFilters ? (
                <ProductsEmptyState filtered onClearFilters={clearFilters} />
              ) : (
                <ProductsEmptyState />
              )
            }
          />
        </>
      )}
    </div>
  );
}
