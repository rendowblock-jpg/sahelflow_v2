import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Script } from "node:vm";
import { describe, expect, it } from "vitest";

const ROOT = resolve(process.cwd());
const read = (rel: string) => readFileSync(resolve(ROOT, rel), "utf8");

describe("Slice 6 UX polish contracts — Storefronts, Store Studio & Public Storefront", () => {
  it("UX-P0-08: STUDIO_BRIDGE_JS compiles without SyntaxError", () => {
    const routeSrc = read("src/app/api/storefront/preview-assets/[...path]/route.ts");
    const match = routeSrc.match(/const STUDIO_BRIDGE_JS = `([\s\S]*?)`;\n\nfunction candidateAssetRoots/);
    const rawTemplate = match?.[1] ?? "";
    expect(rawTemplate.length).toBeGreaterThan(0);
    const scriptBody = rawTemplate.replace(/\\(.)/g, (_m, ch: string) => {
      if (ch === "n") return "\n";
      if (ch === "r") return "\r";
      if (ch === "t") return "\t";
      return ch;
    });
    expect(scriptBody).toContain("/^https?:\\/\\/[^\\s]+$/i");
    expect(() => new Script(scriptBody)).not.toThrow();
  });

  it("UX-P0-07: Store Studio Quick Launch strip avoids truncating step labels", () => {
    const studio = read("src/components/storefront/studio/storefront-studio.tsx");
    const stripStart = studio.indexOf('data-studio-quick-launch="true"');
    expect(stripStart).toBeGreaterThan(-1);
    const stripBlock = studio.slice(stripStart, stripStart + 1800);
    expect(stripBlock).toContain("flex-col");
    expect(stripBlock).not.toContain('className="truncate"');
  });

  it("UX-P2-05: Studio & Bootstrap unify shop.sahelflow.com/ URLs, compact action row, and localized Arabic SEO rail", () => {
    const topBar = read("src/components/storefront/studio/studio-top-bar.tsx");
    const bootstrap = read("src/components/storefront/studio/storefront-studio-bootstrap.tsx");
    const tree = read("src/components/storefront/studio/section-tree.tsx");
    const ar = JSON.parse(read("src/lib/i18n/locales/ar.json")) as Record<string, string>;

    expect(topBar).toContain("shop.sahelflow.com/${draft.slug}");
    expect(topBar).not.toContain("/storefront/{draft.slug}");
    expect(bootstrap).toContain("shop.sahelflow.com/");
    expect(bootstrap).not.toContain("\n                        /storefront/\n");
    expect(tree).toContain('data-studio-section-actions="true"');
    expect(tree).toContain("flex-nowrap");
    expect(ar["storefront.studio.rail.seo"]).toBe("البحث");
  });

  it("UX-P1-05: Storefront Offers manager places its primary create CTA in CardHeader", () => {
    const offers = read("src/components/storefront/storefront-offers-manager.tsx");
    const headerStart = offers.indexOf("<CardHeader");
    const headerEnd = offers.indexOf("</CardHeader>");
    expect(headerStart).toBeGreaterThan(-1);
    expect(headerEnd).toBeGreaterThan(headerStart);
    const header = offers.slice(headerStart, headerEnd);
    expect(header).toContain('t("storefronts.offers.create")');
  });

  it("UX-P2-04: StorefrontCard renders status pill in card body rather than overlapping preview", () => {
    const card = read("src/components/storefront/storefront-card.tsx");
    expect(card).toContain('data-storefront-status-pill="true"');
    expect(card).not.toContain("absolute start-3 top-3");
  });

  it("UX-P0-12: Public storefront preselects active variant, uses العربية, and deduplicates footer SahelFlow", () => {
    const view = read("src/components/storefront/storefront-view.tsx");
    const switcher = read("src/components/storefront/storefront-language-switcher.tsx");
    const ar = JSON.parse(read("src/lib/i18n/locales/ar.json")) as Record<string, string>;
    const fr = JSON.parse(read("src/lib/i18n/locales/fr.json")) as Record<string, string>;
    const en = JSON.parse(read("src/lib/i18n/locales/en.json")) as Record<string, string>;

    expect(view).toContain("resolveSelectedVariant");
    expect(view).not.toContain('<option value="">—</option>');
    expect(switcher).toContain('{ locale: "ar", label: "العربية" }');
    expect(ar["storefront.studio.footerBrand"]).toBe("{{name}}");
    expect(fr["storefront.studio.footerBrand"]).toBe("{{name}}");
    expect(en["storefront.studio.footerBrand"]).toBe("{{name}}");
  });
});
