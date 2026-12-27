import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

describe("Audit Package E Studio security & bundle contracts", () => {
  it("sandboxes Store Studio and Landing Page Studio iframes and removes wildcard postMessage (P1-15)", () => {
    const canvas = readFileSync(
      join(ROOT, "src/components/storefront/studio/studio-canvas.tsx"),
      "utf8",
    );
    expect(canvas).toContain('sandbox="allow-scripts allow-same-origin"');
    expect(canvas).not.toContain(', "*"');

    const landing = readFileSync(
      join(ROOT, "src/components/storefront/storefront-landing-pages-manager.tsx"),
      "utf8",
    );
    expect(landing).toContain('sandbox="allow-scripts allow-same-origin"');
    expect(landing).toContain('locale === "ar" ? "top right" : "top left"');

    const bridge = readFileSync(
      join(ROOT, "src/app/api/storefront/preview-assets/[...path]/route.ts"),
      "utf8",
    );
    expect(bridge).not.toContain('|| "*"');
  });

  it("eliminates framer-motion from package.json and src/ (P1-17)", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
    };
    expect(pkg.dependencies?.["framer-motion"]).toBeUndefined();
    const tpl = readFileSync(join(ROOT, "src/app/(dashboard)/template.tsx"), "utf8");
    expect(tpl).not.toContain("framer-motion");
    const map = readFileSync(join(ROOT, "src/components/brand/algeria-live-map.tsx"), "utf8");
    expect(map).not.toContain("framer-motion");
  });
});
