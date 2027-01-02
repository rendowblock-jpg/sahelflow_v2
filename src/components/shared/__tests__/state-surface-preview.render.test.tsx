/**
 * @vitest-environment happy-dom
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  CodReconciliationPreview,
  ProductStockHistoryPreview,
  StorefrontLandingPreview,
  StorefrontOffersPreview,
  StorefrontReviewsPreview,
} from "@/components/shared/empty-state-previews";
import { StateSurface } from "@/components/shared/state-surface";

afterEach(cleanup);

describe("StateSurface guided micro-preview empty states (Wave 2 Phase 2E)", () => {
  it("renders the optional preview slot in panel empty states and hides it in inline banners", () => {
    const { rerender } = render(
      <StateSurface
        kind="empty"
        size="panel"
        title="No records yet"
        description="Start by adding one."
        preview={<CodReconciliationPreview />}
        testId="preview-panel"
      />,
    );

    const panel = screen.getByTestId("preview-panel");
    expect(panel.querySelector('[data-state-preview="true"]')).not.toBeNull();
    expect(panel.querySelector('[data-empty-preview="cod-reconciliation"]')).not.toBeNull();

    rerender(
      <StateSurface
        kind="empty"
        size="banner"
        title="Compact banner"
        preview={<CodReconciliationPreview />}
        testId="preview-banner"
      />,
    );
    expect(
      screen.getByTestId("preview-banner").querySelector('[data-state-preview="true"]'),
    ).toBeNull();
  });

  it("renders all five Phase 2E empty-state previews cleanly", () => {
    const { container } = render(
      <div>
        <CodReconciliationPreview />
        <StorefrontLandingPreview />
        <StorefrontOffersPreview />
        <StorefrontReviewsPreview />
        <ProductStockHistoryPreview />
      </div>,
    );

    for (const id of [
      "cod-reconciliation",
      "storefront-landing",
      "storefront-offers",
      "storefront-reviews",
      "product-stock-history",
    ]) {
      expect(container.querySelector(`[data-empty-preview="${id}"]`)).not.toBeNull();
    }
  });
});
