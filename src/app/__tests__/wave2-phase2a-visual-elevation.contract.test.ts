import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { formatDZDParts } from "@/lib/utils";
import { formatPrice } from "../../../control-plane/storefront/web/shop/format";
import { getAutoPullCopy } from "@/lib/i18n/auto-pull";
import { getInboxWorkspaceCopy } from "@/lib/i18n/inbox-workspace";

const ROOT = resolve(process.cwd());
const read = (rel: string) => readFileSync(resolve(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

describe("Wave 2 Phase 2A — Global Visual Elevation & Wave 1 Micro-Fixes", () => {
  it("establishes 3-tier dark surface elevation with subtle 1px top specular highlights", () => {
    const themeCss = read("src/app/theme-preset-system.css");
    const productCss = read("src/app/product-system.css");
    const dialogTsx = read("src/components/ui/dialog.tsx");
    const sheetTsx = read("src/components/ui/sheet.tsx");

    expect(themeCss).toContain("--sf-specular-layer1: hsl(0 0% 100% / 0.04);");
    expect(themeCss).toContain("--sf-specular-layer2:");
    expect(themeCss).toContain(":where(html.dark :is(");
    expect(themeCss).toContain(`inset 0 1px 0 var(--sf-specular-layer1)`);
    expect(themeCss).toContain(`[data-slot="panel"]`);
    expect(themeCss).toContain(`[data-slot="dialog-content"]`);
    expect(themeCss).toContain(`[data-slot="sheet-content"]`);
    expect(productCss).toContain("inset 0 1px 0 var(--sf-specular-layer2");
    expect(dialogTsx).toContain("bg-popover");
    expect(sheetTsx).toContain("bg-popover");
  });

  it("applies emerald accent restraint to entity table links", () => {
    const entityContext = read("src/components/entities/entity-context.tsx");
    const deliveriesTable = read("src/components/deliveries/deliveries-data-table.tsx");
    const ordersColumns = read("src/components/orders/orders-columns.tsx");

    expect(entityContext).toContain("text-foreground");
    expect(entityContext).toContain("hover:text-primary");
    expect(entityContext).not.toContain(`rounded-control text-primary`);

    expect(deliveriesTable).toContain("text-foreground/85");
    expect(deliveriesTable).toContain("hover:text-primary");
    expect(deliveriesTable).not.toContain("font-medium text-primary");

    expect(ordersColumns).toContain("font-semibold text-foreground");
    expect(ordersColumns).not.toMatch(/href=\{`\/orders\/\$\{row\.original\.id\}`\}[\s\S]{0,200}\btext-primary\b/);
  });

  it("enforces native Arabic optical typography and protects dir=ltr password placeholders", () => {
    const arabicCss = read("src/app/arabic-system.css");
    expect(arabicCss).toContain(`html[dir="rtl"] :is(.text-xs, .text-caption, [data-slot="badge"], th)`);
    expect(arabicCss).toContain("font-size: 0.8125rem;");
    expect(arabicCss).toContain("font-size: 0.92em;");
    expect(arabicCss).toContain(`html[dir="rtl"] input[type="password"]:not([dir="ltr"]):placeholder-shown`);
  });

  it("isolates only the signed numeric run in BdiValue on Dashboard Profit Clarity and Accounting expenses", () => {
    const partsAr = formatDZDParts(-145100, "ar");
    expect(partsAr.suffix).toBe("دج");
    expect(partsAr.numeric).toContain("145");
    expect(partsAr.numeric).toContain("100");
    expect(partsAr.numeric).not.toContain("دج");

    const partsEn = formatDZDParts(-145100, "en");
    expect(partsEn.suffix).toBe("DA");
    expect(partsEn.numeric).toBe("-145,100");

    const dashboardView = read("src/components/dashboard/dashboard-view.tsx");
    expect(dashboardView).toContain("formatDZDParts(");
    expect(dashboardView).not.toContain("<BdiValue>{formatDZD(");

    const accountingView = read("src/components/accounting/accounting-view.tsx");
    expect(accountingView).toContain("formatDZDParts(");
    expect(accountingView).not.toContain("<BdiValue>−{formatDZD(");
  });

  it("closes all 5 residual Wave 1 micro-fixes across Inbox, Settings, Order Form, and Storefronts", () => {
    expect(getInboxWorkspaceCopy("ar", "queueMine")).toBe("محادثاتي");

    const autoPullAr = getAutoPullCopy("ar");
    expect(autoPullAr.commerce.title).toBe("طلبات المتجر التلقائية");
    expect(autoPullAr.courier.description).toContain("10 دقائق");
    expect(autoPullAr.commerce.description).toContain("10 دقائق");
    expect(JSON.stringify(autoPullAr)).not.toMatch(/طلبية|طلبيات/);

    const metaPixel = read("src/components/settings/meta-pixel-panel.tsx");
    expect(metaPixel).toContain(`id="meta-pixel-id"\n                dir="ltr"`);
    expect(metaPixel).toContain(`id="meta-pixel-token"\n                type="password"\n                dir="ltr"`);

    const orderForm = read("src/components/orders/order-form-dialog.tsx");
    expect(orderForm).toContain(`t("orders.form.searchCustomerCommune")`);
    expect(orderForm).not.toContain(`locale === "ar"`);

    const wilayaSelect = read("src/components/shared/wilaya-commune-select.tsx");
    expect(wilayaSelect).toContain("<Select");
    expect(wilayaSelect).toContain(`position="popper"`);
    const nonCommentLines = wilayaSelect
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("//") && !line.trimStart().startsWith("*"));
    expect(nonCommentLines.join("\n")).not.toMatch(/<select[\s>]/);

    const bootstrap = read("src/components/storefront/studio/storefront-studio-bootstrap.tsx");
    expect(bootstrap).toContain(`t("storefront.wizard.goalLandingTitle")`);
    expect(bootstrap).not.toContain("صفحة هبوط COD");

    const templateGallery = read("src/components/storefront/studio/template-gallery.tsx");
    expect(templateGallery).not.toContain("إطلاق COD");

    expect(formatPrice(6500, "ar")).toBe("6\u202f500 دج");
  });
});
