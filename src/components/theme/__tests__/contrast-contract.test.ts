import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { normalizeChartColor } from "../../charts/chart-color";

/*
 * WCAG AA contrast contract for SahelFlow's design-token authority.
 *
 * Remediation context (audit d6 finding #2): light-mode white-on-primary
 * buttons failed AA — on the R1-b-consolidated tokens sahel measured 4.20:1
 * (buttons) / 4.19:1 (primary-as-text links) and oasis links 4.46:1. R5-b
 * recalibrated those primaries to >= 4.5:1 with margin while preserving each
 * preset's hue exactly; atlas and dune already passed post-consolidation.
 *
 * Authority files (parsed live — CSS custom properties cannot be imported):
 *   - src/app/product-system.css      — light presets (sahel :root, atlas/oasis/dune blocks)
 *   - src/app/theme-preset-system.css — dark neutral stack + dark preset accents
 *   - src/app/globals.css             — feedback semantics (--destructive)
 *
 * Methodology — identical math to the audit and to src/components/charts/chart-color.ts
 * (Björn Ottosson OKLab matrices): OKLCH -> sRGB -> WCAG relative luminance.
 * Three light primaries sit outside the sRGB gamut, so every ratio is ALSO
 * computed after CSS Color 4 gamut mapping (chroma reduction at constant L/H —
 * what browsers actually render) and the contract asserts the MINIMUM of the
 * naive-clamped and gamut-mapped results. That floor is conservative across
 * engines and absorbs the "rendering variance" the remediation margin targets.
 *
 * Not gated here (documented, owned elsewhere):
 *   - White on SOLID dark --destructive measures 2.89:1, but every rendered
 *     dark button/badge uses bg-destructive/60 (5.95:1+); dark --destructive
 *     is asserted for its real role: colored text on dark surfaces.
 *   - Light --warning's latent solid pair (dark --warning-foreground text on
 *     solid amber) measures 3.76:1 but never renders: every warning surface in
 *     the app is text-warning / bg-warning tints (dots carry no text). Asserted
 *     for its real role below: warning-as-text on every canvas/card.
 *
 * GATED HERE since the Wave 6 preflight (previously excluded by R5-b):
 *   - --primary-hover (color-mix 88% primary / 12% black) replaces the old
 *     alpha hovers (hover:bg-primary/90) that lifted light primaries toward
 *     the near-white card and landed at 3.90-4.40:1. Darkening toward black
 *     can only increase white-on-primary contrast — asserted per preset,
 *     per mode, plus the no-preset dark fallback.
 *   - --success/--warning/--info semantics in their rendered role (colored
 *     text on canvas/card tints) and the solid -foreground pairs that render
 *     or are latent-but-passing: light success/info solid, dark success/
 *     warning/info solid (dark info now follows the light-accent + dark-text
 *     pattern instead of the old 2.62:1 white-on-info).
 */

const AA_NORMAL_TEXT = 4.5;
/** R5-b calibration margin above 4.5 that absorbs engine gamut-mapping variance. */
const AA_PRIMARY_FLOOR = 4.55;

const PRESETS = ["sahel", "atlas", "oasis", "dune"] as const;
type PresetName = (typeof PRESETS)[number];

/** Founding hue angles of the audited pre-R5-b authority (identity contract: ±8°). */
const LIGHT_HUE_REFERENCE: Record<PresetName, number> = {
  sahel: 150,
  atlas: 286,
  oasis: 205,
  dune: 63,
};
const DARK_HUE_REFERENCE: Record<PresetName, number> = {
  sahel: 150,
  atlas: 285,
  oasis: 190,
  dune: 70,
};

type Oklch = { l: number; c: number; h: number };

type Declarations = Map<string, string>;

type CssBlock = { selectors: string[]; declarations: Declarations };

function source(relativeUrl: string): string {
  return readFileSync(new URL(relativeUrl, import.meta.url), "utf8");
}

/** Flat CSS block parser (comments stripped; nested at-rule shells skip — their inner rules match). */
function parseBlocks(css: string): CssBlock[] {
  const commentless = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const blocks: CssBlock[] = [];
  const pattern = /([^{}]+)\{([^{}]*)\}/g;
  let match: RegExpExecArray | null = pattern.exec(commentless);
  while (match !== null) {
    const selectors = (match[1] ?? "")
      .split(",")
      .map((selector) => selector.trim())
      .filter((selector) => selector.length > 0);
    const declarations: Declarations = new Map();
    const body = match[2] ?? "";
    const declarationPattern = /(--[\w-]+)\s*:\s*([^;]+);/g;
    let declaration: RegExpExecArray | null = declarationPattern.exec(body);
    while (declaration !== null) {
      declarations.set(declaration[1] ?? "", (declaration[2] ?? "").trim());
      declaration = declarationPattern.exec(body);
    }
    if (selectors.length > 0 && declarations.size > 0) {
      blocks.push({ selectors, declarations });
    }
    match = pattern.exec(commentless);
  }
  return blocks;
}

/** Merge every block with this exact selector, document order (later wins). */
function mergedDeclarations(blocks: CssBlock[], selector: string): Declarations {
  let merged: Declarations | undefined;
  for (const block of blocks) {
    if (!block.selectors.includes(selector)) continue;
    merged = merged
      ? new Map([...merged, ...block.declarations])
      : block.declarations;
  }
  if (merged === undefined) {
    throw new Error(
      `Selector "${selector}" not found — the token authority was restructured; update this contract test.`,
    );
  }
  return merged;
}

/** Resolve a token through the cascade (overlay first), following var() references. */
function resolveToken(layers: Declarations[], name: string): string {
  for (const layer of layers) {
    const raw = layer.get(name);
    if (raw === undefined) continue;
    const value = raw.trim();
    const reference = value.match(/^var\(\s*(--[\w-]+)\s*\)$/);
    if (reference?.[1]) {
      return resolveToken(layers, reference[1]);
    }
    return value;
  }
  throw new Error(`Design token "${name}" is not defined in the parsed cascade.`);
}

const productBlocks = parseBlocks(source("../../../app/product-system.css"));
const presetBlocks = parseBlocks(source("../../../app/theme-preset-system.css"));
const globalsBlocks = parseBlocks(source("../../../app/globals.css"));

const productLightRoot = mergedDeclarations(productBlocks, ":root");
const darkNeutralBase = mergedDeclarations(presetBlocks, "html.dark");
const globalsLightRoot = mergedDeclarations(globalsBlocks, ":root");
const globalsDark = mergedDeclarations(globalsBlocks, ".dark");

function lightCascade(preset: PresetName): Declarations[] {
  if (preset === "sahel") return [productLightRoot];
  return [
    mergedDeclarations(productBlocks, `html[data-theme-preset="${preset}"]`),
    productLightRoot,
  ];
}

function darkCascade(preset: PresetName | "fallback"): Declarations[] {
  if (preset === "fallback") {
    return [mergedDeclarations(productBlocks, ".dark"), darkNeutralBase];
  }
  return [
    mergedDeclarations(presetBlocks, `html.dark[data-theme-preset="${preset}"]`),
    darkNeutralBase,
  ];
}

const OKLCH_PATTERN =
  /^oklch\(\s*([+-]?\d*\.?\d+)%?\s+([+-]?\d*\.?\d+)%?\s+([+-]?\d*\.?\d+)(?:deg|grad|rad|turn)?\s*(?:\/\s*[+-]?\d*\.?\d+%?\s*)?\)$/i;

function parseOklch(value: string): Oklch {
  const match = value.match(OKLCH_PATTERN);
  if (!match?.[1] || !match?.[2] || !match?.[3]) {
    throw new Error(`Value "${value}" is not a supported oklch() token literal.`);
  }
  return { l: Number(match[1]), c: Number(match[2]), h: Number(match[3]) };
}

function colorToken(layers: Declarations[], name: string): Oklch {
  return parseOklch(resolveToken(layers, name));
}

function oklchToLinearRgb(color: Oklch): [number, number, number] {
  const radians = (color.h * Math.PI) / 180;
  const a = color.c * Math.cos(radians);
  const b = color.c * Math.sin(radians);

  const lPrime = color.l + 0.3963377774 * a + 0.2158037573 * b;
  const mPrime = color.l - 0.1055613458 * a - 0.0638541728 * b;
  const sPrime = color.l - 0.0894841775 * a - 1.291485548 * b;

  const l = lPrime ** 3;
  const m = mPrime ** 3;
  const s = sPrime ** 3;

  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function isWithinSRgbGamut(channels: readonly number[]): boolean {
  return channels.every(
    (channel) => channel >= -0.000001 && channel <= 1.000001,
  );
}

function encodeSrgb(linear: number): number {
  const clamped = Math.min(1, Math.max(0, linear));
  const encoded =
    clamped <= 0.0031308
      ? 12.92 * clamped
      : 1.055 * clamped ** (1 / 2.4) - 0.055;
  return Math.round(encoded * 255);
}

/** chart-color.ts conversion (naive per-channel clamp — the audit methodology). */
function naiveSrgbChannels(color: Oklch): [number, number, number] {
  const rgb = normalizeChartColor(`oklch(${color.l} ${color.c} ${color.h})`);
  const match = rgb.match(/^rgba?\((\d+), (\d+), (\d+)/);
  if (!match?.[1] || !match?.[2] || !match?.[3]) {
    throw new Error(`chart-color could not convert oklch(${color.l} ${color.c} ${color.h}).`);
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** CSS Color 4 gamut mapping: reduce chroma at constant L/H until inside sRGB. */
function gamutMappedSrgbChannels(color: Oklch): [number, number, number] {
  const direct = oklchToLinearRgb(color);
  if (isWithinSRgbGamut(direct)) {
    return [encodeSrgb(direct[0]), encodeSrgb(direct[1]), encodeSrgb(direct[2])];
  }
  let low = 0;
  let high = color.c;
  for (let step = 0; step < 32; step += 1) {
    const mid = (low + high) / 2;
    if (isWithinSRgbGamut(oklchToLinearRgb({ ...color, c: mid }))) {
      low = mid;
    } else {
      high = mid;
    }
  }
  const mapped = oklchToLinearRgb({ ...color, c: low });
  return [encodeSrgb(mapped[0]), encodeSrgb(mapped[1]), encodeSrgb(mapped[2])];
}

function relativeLuminance(channels: readonly number[]): number {
  const linear = channels.map((channel) => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  const [r = 0, g = 0, b = 0] = linear;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratioBetweenLuminances(a: number, b: number): number {
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Contractual contrast: the worse of the audit methodology and the browser's
 * gamut-mapped render — conservative across color engines.
 */
function contrast(foreground: Oklch, background: Oklch): number {
  const naive = ratioBetweenLuminances(
    relativeLuminance(naiveSrgbChannels(foreground)),
    relativeLuminance(naiveSrgbChannels(background)),
  );
  const gamutMapped = ratioBetweenLuminances(
    relativeLuminance(gamutMappedSrgbChannels(foreground)),
    relativeLuminance(gamutMappedSrgbChannels(background)),
  );
  return Math.min(naive, gamutMapped);
}

function hueDistance(a: number, b: number): number {
  const delta = Math.abs(a - b) % 360;
  return Math.min(delta, 360 - delta);
}

/** button.tsx renders destructive buttons as literal `text-white`. */
const BUTTON_WHITE: Oklch = { l: 1, c: 0, h: 0 };

/**
 * color-mix(in oklch, var(--primary) 88%, black) at unit alphas reduces to
 * straight interpolation toward black: L and chroma scale by 0.88, hue rides
 * the chromatic endpoint (black carries no hue of its own).
 */
function primaryHoverMix(primary: Oklch): Oklch {
  return { l: primary.l * 0.88, c: primary.c * 0.88, h: primary.h };
}

/**
 * A text colour on a surface that is `tint` painted at `alpha` over `base`: what a browser renders for
 * `background-color: color-mix(in oklch, <tint> <alpha>%, transparent)` on top of an opaque parent. Composited in
 * sRGB 8-bit like a browser, and (as in contrast()) the worse of the naive and the gamut-mapped conversions.
 */
function contrastOnTint(text: Oklch, tint: Oklch, alpha: number, base: Oklch): number {
  const ratioWith = (toChannels: (color: Oklch) => [number, number, number]): number => {
    const tinted = toChannels(tint);
    const parent = toChannels(base);
    const surface = tinted.map((channel, index) =>
      Math.round(channel * alpha + (parent[index] ?? 0) * (1 - alpha)),
    );
    return ratioBetweenLuminances(relativeLuminance(toChannels(text)), relativeLuminance(surface));
  };
  return Math.min(ratioWith(naiveSrgbChannels), ratioWith(gamutMappedSrgbChannels));
}

/** The authored strength of `--color-primary-subtle` (the selected-row tint), read from globals.css. */
function primarySubtleAlpha(): number {
  for (const block of globalsBlocks) {
    const value = block.declarations.get("--color-primary-subtle");
    if (value === undefined) continue;
    const match = value.match(/var\(--primary\)\s+(\d+(?:\.\d+)?)%/);
    if (!match?.[1]) throw new Error(`--color-primary-subtle is not a primary color-mix: ${value}`);
    return Number(match[1]) / 100;
  }
  throw new Error("--color-primary-subtle is not defined in globals.css.");
}

describe("design-token contrast contract (WCAG AA)", () => {
  it("parses the live token authority and pins the R5-b calibrated primaries", () => {
    // Sync-check: the contract reads the CSS directly, and the recalibrated
    // values are pinned so any future primary change fails here until the AA
    // math is consciously re-verified (hue identity + ratio tests below).
    // 3 Nov 2026 (F-0026): the light primaries dropped 0.005-0.026 L (hue and chroma kept) when the light page
    // went from 0.985 to 0.947-0.950; the ratio tests below are the proof, these literals only re-pin them.
    expect(resolveToken(lightCascade("sahel"), "--primary")).toBe(
      "oklch(0.485 0.18 150)",
    );
    expect(resolveToken(lightCascade("oasis"), "--primary")).toBe(
      "oklch(0.485 0.135 205)",
    );
    expect(resolveToken(lightCascade("atlas"), "--primary")).toBe(
      "oklch(0.535 0.2 286)",
    );
    expect(resolveToken(lightCascade("dune"), "--primary")).toBe(
      "oklch(0.520 0.145 63)",
    );
  });

  it("keeps white-on-primary buttons and primary-as-text links AA in every light preset", () => {
    for (const preset of PRESETS) {
      const cascade = lightCascade(preset);
      const primary = colorToken(cascade, "--primary");
      const primaryForeground = colorToken(cascade, "--primary-foreground");
      const background = colorToken(cascade, "--background");
      const card = colorToken(cascade, "--card");

      const onPrimary = contrast(primaryForeground, primary);
      const linkOnBackground = contrast(primary, background);
      const linkOnCard = contrast(primary, card);

      expect(
        onPrimary,
        `${preset} light: --primary-foreground on --primary (button label)`,
      ).toBeGreaterThanOrEqual(AA_PRIMARY_FLOOR);
      expect(
        linkOnBackground,
        `${preset} light: --primary as text on --background (link)`,
      ).toBeGreaterThanOrEqual(AA_PRIMARY_FLOOR);
      expect(
        linkOnCard,
        `${preset} light: --primary as text on --card (link on card)`,
      ).toBeGreaterThanOrEqual(AA_PRIMARY_FLOOR);

      // --ring must stay derived from the primary so focus rings follow the
      // accent identity (R1-b derivation contract).
      expect(resolveToken(cascade, "--ring")).toBe(
        resolveToken(cascade, "--primary"),
      );
    }
  });

  it("keeps dark-mode primary pairs AA in every preset and the no-preset fallback", () => {
    const cascades: Array<[string, Declarations[]]> = [
      ...PRESETS.map(
        (preset) => [preset, darkCascade(preset)] as [string, Declarations[]],
      ),
      ["fallback (no data-theme-preset)", darkCascade("fallback")] as [
        string,
        Declarations[],
      ],
    ];

    for (const [label, cascade] of cascades) {
      const primary = colorToken(cascade, "--primary");
      const primaryForeground = colorToken(cascade, "--primary-foreground");
      const background = colorToken(cascade, "--background");
      const card = colorToken(cascade, "--card");

      expect(
        contrast(primaryForeground, primary),
        `${label} dark: --primary-foreground on --primary`,
      ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      expect(
        contrast(primary, background),
        `${label} dark: --primary as text on --background`,
      ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      expect(
        contrast(primary, card),
        `${label} dark: --primary as text on --card`,
      ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      expect(resolveToken(cascade, "--ring")).toBe(
        resolveToken(cascade, "--primary"),
      );
    }
  });

  it("preserves each preset's hue identity (±8° of the founding accent hue)", () => {
    for (const preset of PRESETS) {
      const lightPrimary = colorToken(lightCascade(preset), "--primary");
      expect(hueDistance(lightPrimary.h, LIGHT_HUE_REFERENCE[preset])).toBeLessThanOrEqual(8);

      const darkPrimary = colorToken(darkCascade(preset), "--primary");
      expect(hueDistance(darkPrimary.h, DARK_HUE_REFERENCE[preset])).toBeLessThanOrEqual(8);
    }
    const fallbackPrimary = colorToken(darkCascade("fallback"), "--primary");
    expect(hueDistance(fallbackPrimary.h, DARK_HUE_REFERENCE.sahel)).toBeLessThanOrEqual(8);
  });

  it("keeps neutral and tinted text pairs AA in both modes for every preset", () => {
    for (const preset of PRESETS) {
      const light = lightCascade(preset);
      const background = colorToken(light, "--background");
      const card = colorToken(light, "--card");

      expect(
        contrast(colorToken(light, "--muted-foreground"), background),
        `${preset} light: --muted-foreground on --background`,
      ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      expect(
        contrast(colorToken(light, "--muted-foreground"), card),
        `${preset} light: --muted-foreground on --card`,
      ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      expect(
        contrast(colorToken(light, "--secondary-foreground"), colorToken(light, "--secondary")),
        `${preset} light: --secondary-foreground on --secondary`,
      ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      expect(
        contrast(colorToken(light, "--accent-foreground"), colorToken(light, "--accent")),
        `${preset} light: --accent-foreground on --accent`,
      ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      expect(
        contrast(colorToken(light, "--foreground"), background),
        `${preset} light: --foreground on --background`,
      ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);

      const dark = darkCascade(preset);
      const darkBackground = colorToken(dark, "--background");
      const darkCard = colorToken(dark, "--card");
      expect(
        contrast(colorToken(dark, "--muted-foreground"), darkBackground),
        `${preset} dark: --muted-foreground on --background`,
      ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      expect(
        contrast(colorToken(dark, "--muted-foreground"), darkCard),
        `${preset} dark: --muted-foreground on --card`,
      ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      expect(
        contrast(colorToken(dark, "--foreground"), darkBackground),
        `${preset} dark: --foreground on --background`,
      ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      expect(
        contrast(colorToken(dark, "--foreground"), darkCard),
        `${preset} dark: --foreground on --card`,
      ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
    }
  });

  it("keeps the destructive token AA in its rendered roles in both modes", () => {
    const lightDestructive = colorToken([globalsLightRoot], "--destructive");
    const darkDestructive = colorToken([globalsDark], "--destructive");

    // Light: solid destructive buttons/badges render literal white text
    // (ui/button.tsx: "bg-destructive text-white").
    expect(
      contrast(BUTTON_WHITE, lightDestructive),
      "light: white on --destructive (destructive button)",
    ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);

    // Light: destructive as alert text on every preset canvas/card.
    for (const preset of PRESETS) {
      const cascade = lightCascade(preset);
      expect(
        contrast(lightDestructive, colorToken(cascade, "--background")),
        `${preset} light: --destructive as text on --background`,
      ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      expect(
        contrast(lightDestructive, colorToken(cascade, "--card")),
        `${preset} light: --destructive as text on --card`,
      ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
    }

    // Dark: --destructive's rendered role is colored text on the neutral
    // charcoal stack (solid dark buttons use bg-destructive/60 instead).
    const darkBackground = colorToken(darkCascade("sahel"), "--background");
    const darkCard = colorToken(darkCascade("sahel"), "--card");
    expect(
      contrast(darkDestructive, darkBackground),
      "dark: --destructive as text on --background",
    ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
    expect(
      contrast(darkDestructive, darkCard),
      "dark: --destructive as text on --card",
    ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
  });

  it("pins the feedback semantic calibration and keeps their rendered text roles AA", () => {
    // Sync-check: rendered roles are colored text on tinted fills (see
    // consumers: operational-state, notification-taxonomy, status badges,
    // attention-center, command palette). Calibrated in the Wave 6 preflight; re-pinned 3 Nov 2026 (F-0026) after
    // the light page got darker (success/warning/info/destructive lost 0.02-0.03 L, hue and chroma kept).
    expect(resolveToken([globalsLightRoot], "--success")).toBe(
      "oklch(0.485 0.2 145)",
    );
    expect(resolveToken([globalsLightRoot], "--warning")).toBe(
      "oklch(0.520 0.16 72)",
    );
    expect(resolveToken([globalsLightRoot], "--info")).toBe(
      "oklch(0.500 0.18 240)",
    );
    expect(resolveToken([globalsDark], "--info-foreground")).toBe(
      "oklch(0.16 0.03 240)",
    );

    const pairs: Array<[string, Oklch]> = [
      ["--success", colorToken([globalsLightRoot], "--success")],
      ["--warning", colorToken([globalsLightRoot], "--warning")],
      ["--info", colorToken([globalsLightRoot], "--info")],
    ];
    for (const preset of PRESETS) {
      const cascade = lightCascade(preset);
      for (const [name, color] of pairs) {
        expect(
          contrast(color, colorToken(cascade, "--background")),
          `${preset} light: ${name} as text on --background`,
        ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
        expect(
          contrast(color, colorToken(cascade, "--card")),
          `${preset} light: ${name} as text on --card`,
        ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      }
    }

    const darkPairs: Array<[string, Oklch]> = [
      ["--success", colorToken([globalsDark], "--success")],
      ["--warning", colorToken([globalsDark], "--warning")],
      ["--info", colorToken([globalsDark], "--info")],
    ];
    const darkBackground = colorToken(darkCascade("sahel"), "--background");
    const darkCard = colorToken(darkCascade("sahel"), "--card");
    for (const [name, color] of darkPairs) {
      expect(
        contrast(color, darkBackground),
        `dark: ${name} as text on --background`,
      ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      expect(
        contrast(color, darkCard),
        `dark: ${name} as text on --card`,
      ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
    }
  });

  it("keeps the solid feedback foreground pairs AA where they render or pass", () => {
    // Light: success/info solid chips carry near-white foreground text.
    expect(
      contrast(
        colorToken([globalsLightRoot], "--success-foreground"),
        colorToken([globalsLightRoot], "--success"),
      ),
      "light: --success-foreground on --success",
    ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
    expect(
      contrast(
        colorToken([globalsLightRoot], "--info-foreground"),
        colorToken([globalsLightRoot], "--info"),
      ),
      "light: --info-foreground on --info",
    ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);

    // Dark: every feedback accent is a light color carrying dark text
    // (success/warning always did; info joined them in the Wave 6 preflight).
    for (const name of ["--success", "--warning", "--info"] as const) {
      expect(
        contrast(
          colorToken([globalsDark], `${name}-foreground`),
          colorToken([globalsDark], name),
        ),
        `dark: ${name}-foreground on ${name}`,
      ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
    }
  });

  it("keeps --primary-hover AA in every preset, mode and the dark fallback", () => {
    // The hover authority is a color-mix TOWARD BLACK, so white-on-primary
    // contrast can only improve — but dark presets darken a LIGHT primary
    // under dark text, which reduces contrast. Both directions are gated.
    expect(resolveToken([globalsLightRoot], "--primary-hover")).toBe(
      "color-mix(in oklch, var(--primary) 88%, black)",
    );

    for (const preset of PRESETS) {
      const light = lightCascade(preset);
      expect(
        contrast(
          colorToken(light, "--primary-foreground"),
          primaryHoverMix(colorToken(light, "--primary")),
        ),
        `${preset} light: --primary-foreground on --primary-hover`,
      ).toBeGreaterThanOrEqual(AA_PRIMARY_FLOOR);

      const dark = darkCascade(preset);
      expect(
        contrast(
          colorToken(dark, "--primary-foreground"),
          primaryHoverMix(colorToken(dark, "--primary")),
        ),
        `${preset} dark: --primary-foreground on --primary-hover`,
      ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
    }

    const fallback = darkCascade("fallback");
    expect(
      contrast(
        colorToken(fallback, "--primary-foreground"),
        primaryHoverMix(colorToken(fallback, "--primary")),
      ),
      "fallback dark: --primary-foreground on --primary-hover",
    ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
  });

  it("source-contract: interactive primaries hover with the token, not alpha", () => {
    // Alpha hovers (hover:bg-primary/90) lift light primaries toward the
    // near-white card and drop below AA — the exclusion R5-b documented and
    // the preflight closed. The primitives must consume the token.
    const button = source("../../ui/button.tsx");
    const badge = source("../../ui/badge.tsx");
    for (const [file, body] of [
      ["button.tsx", button],
      ["badge.tsx", badge],
    ] as const) {
      expect(body, `${file} uses the hover token`).toContain(
        "hover:bg-primary-hover",
      );
      expect(body, `${file} must not alpha-hover the primary`).not.toContain(
        "hover:bg-primary/90",
      );
    }
  });

  it("keeps text readable on a selected table row (the primary tint over the card) in every preset and mode", () => {
    // data-table.tsx paints a selected row with bg-primary-subtle. The order number in it is a primary-coloured link,
    // so the link has to pass on the TINTED surface, not only on the plain card (the plain-card pairs are asserted
    // above). Measured in real Chromium on 27 Oct 2026, before the sahel and oasis primaries were lowered by 0.013: #008528 on #f0f5ef = 4.39:1.
    const alpha = primarySubtleAlpha();
    const failures: string[] = [];
    const check = (label: string, ratio: number) => {
      if (ratio < AA_NORMAL_TEXT) failures.push(`${label}: ${ratio.toFixed(2)}:1`);
    };
    for (const preset of PRESETS) {
      for (const [mode, cascade] of [
        ["light", lightCascade(preset)],
        ["dark", darkCascade(preset)],
      ] as const) {
        const primary = colorToken(cascade, "--primary");
        for (const surfaceToken of ["--card", "--background"] as const) {
          const base = colorToken(cascade, surfaceToken);
          check(`${preset} ${mode}: --primary link on selected row over ${surfaceToken}`, contrastOnTint(primary, primary, alpha, base));
          // Status text a table cell can hold (risk score, stock level, payment state): text-success / -warning / -info / -destructive.
          for (const status of ["--success", "--warning", "--info", "--destructive"] as const) {
            check(`${preset} ${mode}: ${status} text on selected row over ${surfaceToken}`, contrastOnTint(colorToken([mode === "light" ? globalsLightRoot : globalsDark], status), primary, alpha, base));
          }
          check(`${preset} ${mode}: --foreground on selected row over ${surfaceToken}`, contrastOnTint(colorToken(cascade, "--foreground"), primary, alpha, base));
          check(`${preset} ${mode}: --muted-foreground on selected row over ${surfaceToken}`, contrastOnTint(colorToken(cascade, "--muted-foreground"), primary, alpha, base));
        }
      }
    }
    expect(failures).toEqual([]);
  });
});

const MODES = ["light", "dark"] as const;

/** The alpha written inside a colour token (oklch(... / 0.16) is 0.16); 1 when the token is opaque. */
function tokenAlpha(layers: Declarations[], name: string): number {
  const match = resolveToken(layers, name).match(/\/\s*([\d.]+)(%?)\s*\)$/);
  return match?.[1] ? Number(match[1]) / (match[2] === "%" ? 100 : 1) : 1;
}

/** A preset's cascade with the feedback colours that live in globals.css (--destructive, --success ...). */
function presetCascade(preset: PresetName, mode: "light" | "dark"): Declarations[] {
  return mode === "light" ? [...lightCascade(preset), globalsLightRoot] : [...darkCascade(preset), globalsDark];
}

/*
 * Wave 3 accessibility matrix (3 locales x light/dark x phone/desktop, first run on the look that was removed since): 25 cells failed, all the rule
 * color-contrast, from four causes. Each test below reads the class that renders the pair from the SOURCE file, so
 * it fails while that class is wrong and passes once it is fixed. Thresholds are the WCAG AA ones (4.5:1, 14 px text).
 */

/** The class names of the first string literal that starts with `anchor`. */
function literalClasses(src: string, anchor: string): string[] {
  const start = src.indexOf(anchor);
  if (start < 0) throw new Error(`"${anchor}" not found in the source under test`);
  const end = src.indexOf('"', start + anchor.length);
  return src.slice(start, end).split(/\s+/);
}

/** A colour of Tailwind's own palette (red-300), read from the installed theme.css. */
function tailwindPalette(name: string): Oklch {
  const css = source("../../../../node_modules/tailwindcss/theme.css");
  const match = css.match(new RegExp(`--color-${name}:\\s*oklch\\(([\\d.]+)(%?)\\s+([\\d.]+)\\s+([\\d.]+)`));
  if (!match) throw new Error(`--color-${name} is not in tailwindcss/theme.css`);
  return { l: Number(match[1]) / (match[2] === "%" ? 100 : 1), c: Number(match[3]), h: Number(match[4]) };
}

/** Text drawn at `alpha` over `ground` (text-foreground/60), composited in 8-bit sRGB; the worse of the two conversions. */
function contrastOfAlphaText(text: Oklch, alpha: number, ground: Oklch): number {
  const ratioWith = (toChannels: (color: Oklch) => [number, number, number]): number => {
    const ink = toChannels(text);
    const behind = toChannels(ground);
    const shown = ink.map((channel, index) => Math.round(channel * alpha + (behind[index] ?? 0) * (1 - alpha)));
    return ratioBetweenLuminances(relativeLuminance(shown), relativeLuminance(behind));
  };
  return Math.min(ratioWith(naiveSrgbChannels), ratioWith(gamutMappedSrgbChannels));
}

/** The authored strength of `--color-destructive-soft` / `-subtle` (a color-mix of --destructive), read from globals.css. */
function destructiveTintAlpha(kind: string): number {
  for (const block of globalsBlocks) {
    const value = block.declarations.get(`--color-destructive-${kind}`);
    if (value === undefined) continue;
    const match = value.match(/var\(--destructive\)\s+(\d+(?:\.\d+)?)%/);
    if (!match?.[1]) throw new Error(`--color-destructive-${kind} is not a destructive color-mix: ${value}`);
    return Number(match[1]) / 100;
  }
  throw new Error(`--color-destructive-${kind} is not defined in globals.css.`);
}

describe("accessibility matrix: the four color-contrast causes (every preset, light and dark)", () => {
  it("cause 1: an inactive tab label reaches 4.5:1 on the tab list, the page and a card", () => {
    const tabs = source("../../ui/tabs.tsx");
    const classes = literalClasses(tabs, "relative inline-flex h-[calc(100%-1px)]");
    const plain = classes.find((name) => /^text-(foreground|muted-foreground)(\/\d+)?$/.test(name));
    expect(plain, "tabs.tsx sets one plain light text colour on the tab").toBeDefined();
    expect(classes, "tabs.tsx sets the dark text colour on the tab").toContain("dark:text-muted-foreground");
    const parts = (plain ?? "").match(/^text-(foreground|muted-foreground)(?:\/(\d+))?$/);
    const lightToken = `--${parts?.[1] ?? "foreground"}`;
    const lightAlpha = parts?.[2] ? Number(parts[2]) / 100 : 1;
    for (const preset of PRESETS) for (const mode of MODES) {
      const cascade = presetCascade(preset, mode);
      const token = mode === "light" ? lightToken : "--muted-foreground";
      const alpha = mode === "light" ? lightAlpha : 1;
      for (const [surface, ground] of [["the tab list (bg-muted)", "--muted"], ["the page", "--background"], ["a card", "--card"]] as const) {
        const ratio = contrastOfAlphaText(colorToken(cascade, token), alpha, colorToken(cascade, ground));
        expect(ratio, `${preset} ${mode}: inactive tab label (${plain}) on ${surface}`).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      }
    }
  });

  it("cause 2: the blacklist button's red label reaches 4.5:1 on its dark outline fill, at rest and on hover", () => {
    const outline = source("../../ui/button.tsx").match(/\boutline:\s*"([^"]*)"/)?.[1]?.split(/\s+/) ?? [];
    const restFill = outline.find((name) => /^dark:bg-input\/\d+$/.test(name))?.match(/\/(\d+)$/)?.[1];
    const hoverFill = outline.find((name) => /^dark:hover:bg-input\/\d+$/.test(name))?.match(/\/(\d+)$/)?.[1];
    expect(restFill, "button.tsx: the outline variant fills with dark:bg-input/N").toBeDefined();
    expect(hoverFill, "button.tsx: the outline variant hovers with dark:hover:bg-input/N").toBeDefined();
    const toggle = source("../../customers/blacklist-toggle.tsx");
    const used = toggle.match(/variant="outline"\s+size="sm"\s+onClick=\{\(\) => setAddOpen\(true\)\}\s+className="([^"]*)"/)?.[1]?.split(/\s+/) ?? [];
    expect(used.length, "blacklist-toggle.tsx: the outline Add button is found").toBeGreaterThan(0);
    for (const preset of PRESETS) {
      const dark = presetCascade(preset, "dark");
      const colourOf = (name: string | undefined, fallback: string): Oklch => {
        const palette = name?.match(/^dark:(?:hover:)?text-(red-\d+)$/)?.[1];
        return palette ? tailwindPalette(palette) : colorToken(dark, fallback);
      };
      const restText = colourOf(used.find((name) => /^dark:text-/.test(name)), "--destructive");
      const hoverText = colourOf(used.find((name) => /^dark:hover:text-/.test(name)), "--destructive");
      for (const [surface, token] of [["the page", "--background"], ["a card", "--card"]] as const) {
        const base = colorToken(dark, token);
        const input = colorToken(dark, "--input");
        // --input is itself translucent in the dark presets, so the fill on screen is N% of that alpha.
        const inputAlpha = tokenAlpha(dark, "--input");
        expect(contrastOnTint(restText, input, (Number(restFill) / 100) * inputAlpha, base), `${preset} dark: label at rest on ${surface}`).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
        expect(contrastOnTint(hoverText, input, (Number(hoverFill) / 100) * inputAlpha, base), `${preset} dark: label on hover on ${surface}`).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      }
    }
  });

  it("cause 3: the issues chip in the automation builder header reaches 4.5:1 on its red tint, on the page and a card", () => {
    const builder = source("../../automations/automation-builder.tsx");
    const chip = literalClasses(builder, "flex shrink-0 items-center gap-1 rounded-full bg-destructive-");
    expect(chip, "the chip text is the destructive ink").toContain("text-destructive-ink");
    const kind = chip.find((name) => /^bg-destructive-(soft|subtle)$/.test(name))?.replace("bg-destructive-", "");
    expect(kind, "the chip is filled with a destructive tint").toBeDefined();
    const alpha = destructiveTintAlpha(kind ?? "soft");
    for (const preset of PRESETS) for (const mode of MODES) {
      const cascade = presetCascade(preset, mode);
      const red = colorToken(cascade, "--destructive");
      const ink = mode === "light" ? feedbackInk(lightFeedbackCascade(preset), "destructive") : red;
      for (const [surface, token] of [["the page", "--background"], ["a card", "--card"]] as const) {
        const ratio = contrastOnTint(ink, red, alpha, colorToken(cascade, token));
        expect(ratio, `${preset} ${mode}: red label on bg-destructive-${kind} over ${surface}`).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      }
    }
  });

  it("cause 4: the select placeholder is muted-foreground (no opacity) and that token reaches 4.5:1 on the page, a card and the sunk step in every preset", () => {
    const select = source("../../ui/select.tsx");
    expect(select, "select.tsx colours the placeholder with muted-foreground").toContain("data-[placeholder]:text-muted-foreground");
    expect(select, "select.tsx does not fade the placeholder").not.toMatch(/data-\[placeholder\]:text-muted-foreground\/\d+/);
    for (const look of PRESETS) {
      for (const [mode, cascade] of [["light", lightCascade(look)], ["dark", darkCascade(look)]] as const) {
        for (const ground of ["--background", "--card", "--muted"]) {
          expect(contrast(colorToken(cascade, "--muted-foreground"), colorToken(cascade, ground)), `${look} ${mode}: placeholder on ${ground}`).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
        }
      }
    }
  });

  /**
   * F-0055 + F-0057 (6 Nov 2026): the pills of the order queue and of the customer risk card draw Tailwind palette colours
   * (orange, teal, zinc, emerald, amber, red) on a 10 % tint, or the score on bg-muted/30. Orange, teal and zinc are not one of the
   * five feedback kinds above and the palette dark variants were never measured: text-orange-700 measured 4.05:1 from pixels in the
   * flagged queue row, text-teal-700 (the default "standard" decision) 4.21:1 on the page, text-red-400 (critical, dark) 4.18:1 on the
   * sunk step. Every pill class is read from the SOURCE of both badge files and checked on every surface, preset and mode.
   */
  it("cause 5 (F-0055, F-0057): every pill text of the two risk badge files reaches 4.5:1 on its tint and on the muted chip, on every surface, preset and mode", () => {
    type Pill = { what: string; classes: string[]; muted: boolean };
    const badges = source("../../risk/risk-badges.tsx");
    const badge = source("../../risk/risk-badge.tsx");
    const pills: Pill[] = [];
    for (const map of badges.matchAll(/const (\w+_STYLES)\b[^=]*=\s*\{([\s\S]*?)\n\};/g)) {
      for (const entry of (map[2] ?? "").matchAll(/(\w+):\s*"([^"]*)"/g)) {
        pills.push({ what: `risk-badges.tsx ${map[1]}.${entry[1]}`, classes: (entry[2] ?? "").split(/\s+/), muted: false });
      }
    }
    expect(badge, "risk-badge.tsx draws the score on bg-muted/30").toContain("bg-muted/30");
    const textColors = badge.match(/const TEXT_COLORS\b[^=]*=\s*\{([\s\S]*?)\n\};/)?.[1] ?? "";
    for (const entry of textColors.matchAll(/(\w+):\s*"([^"]*)"/g)) {
      pills.push({ what: `risk-badge.tsx TEXT_COLORS.${entry[1]}`, classes: (entry[2] ?? "").split(/\s+/), muted: true });
    }
    expect(pills.length, "the parser found the pill maps (4 + 6 + 4 at the time of writing)").toBeGreaterThanOrEqual(14);
    const inkFor = (cls: string, preset: PresetName, mode: "light" | "dark"): Oklch => {
      const feedback = cls.match(/^text-(destructive|success|warning)(-ink)?$/);
      if (feedback?.[1]) {
        const kind = feedback[1] as FeedbackKind;
        return feedback[2] ? feedbackInk(lightFeedbackCascade(preset), kind) : colorToken(presetCascade(preset, mode), `--${kind}`);
      }
      const palette = cls.match(/^text-([a-z]+-\d+)$/)?.[1];
      if (!palette) throw new Error(`cannot resolve the text colour "${cls}" to a token or a Tailwind palette colour`);
      return tailwindPalette(palette);
    };
    const fails: string[] = [];
    for (const { what, classes, muted } of pills) {
      const tintClass = classes.find((name) => /^bg-[a-z]+-\d+\/\d+$/.test(name))?.match(/^bg-([a-z]+-\d+)\/(\d+)$/);
      expect(muted || tintClass, `${what}: the pill is filled with bg-<palette>-NNN/NN`).toBeTruthy();
      const lightClass = classes.find((name) => /^text-(?!xs$|sm$)/.test(name));
      const darkClass = classes.find((name) => name.startsWith("dark:text-"))?.slice("dark:".length);
      expect(lightClass && darkClass, `${what}: has a light and a dark text colour (${classes.join(" ")})`).toBeTruthy();
      for (const preset of PRESETS) for (const mode of MODES) {
        const cascade = presetCascade(preset, mode);
        const used = (mode === "light" ? lightClass : darkClass) ?? "";
        const ink = inkFor(used, preset, mode);
        const tint = muted ? colorToken(cascade, "--muted") : tailwindPalette(tintClass?.[1] ?? "zinc-500");
        const alpha = muted ? 0.3 : Number(tintClass?.[2] ?? "10") / 100;
        for (const surface of CHIP_SURFACES) {
          const ratio = inkOnChip(ink, tint, alpha, cascade, surface);
          if (ratio < AA_NORMAL_TEXT) fails.push(`${what} ${preset} ${mode} (${used}) on ${surface.name}: ${ratio.toFixed(2)}`);
        }
      }
    }
    const shown = fails.length > 12 ? [...fails.slice(0, 12), `... and ${fails.length - 12} more`] : fails;
    expect(shown, `${fails.length} pill/preset/mode/surface combination(s) under 4.5:1, of ${pills.length} pills`).toEqual([]);
  });
});

/*
 * Wave 3b round 2 (w195): "ink on a tint". A feedback colour (text-destructive, text-success, text-warning, text-info)
 * is tuned to be AA on the page and on a card. Laid on its OWN tint (bg-<kind>-soft, 8%) it loses contrast, and it loses
 * more on every surface darker than a card: the sunk step, the desk, a hovered row, a selected row. The class is fixed by
 * one token per colour, --<kind>-ink (a mix toward black, light mode only), used as text-<kind>-ink on those tints.
 * Surfaces: table.tsx hovers a row with bg-muted/50 and selects it with bg-muted; the data tables sit on the page or on a
 * card; the selected-row case above is the 4% primary tint over the card; the sidebar is the desk.
 */
/**
 * "primary" joined the four on 3 Nov 2026 (F-0013): text-primary on bg-primary-soft|subtle|strong measured 4.13 to 4.49
 * in the lab (axe, light mode) because there was no --primary-ink. It is not a feedback colour, but it follows the rule.
 */
const FEEDBACK_KINDS = ["destructive", "success", "warning", "info", "primary"] as const;
type FeedbackKind = (typeof FEEDBACK_KINDS)[number];
const TINT_STEPS = ["subtle", "soft", "strong"] as const;
type ChipSurface = { name: string; base: string; over?: { token: string; alpha: number } };
const CHIP_SURFACES: ReadonlyArray<ChipSurface> = [
  { name: "the desk (sidebar)", base: "--sidebar" },
  { name: "the sunk step (bg-muted)", base: "--muted" },
  { name: "the page", base: "--background" },
  { name: "a card", base: "--card" },
  { name: "a hovered row on the page", base: "--background", over: { token: "--muted", alpha: 0.5 } },
  { name: "a hovered row on a card", base: "--card", over: { token: "--muted", alpha: 0.5 } },
  { name: "a selected row", base: "--card", over: { token: "--primary", alpha: primarySubtleAlpha() } },
];

/** Light cascade of a look including the feedback colours that live in globals.css. */
function lightFeedbackCascade(look: PresetName): Declarations[] {
  return [...lightCascade(look), globalsLightRoot];
}

/** The authored strength of `--color-<kind>-<step>` (a color-mix of --<kind> with transparent), read from globals.css. */
function feedbackTintAlpha(kind: FeedbackKind, step: string): number {
  const value = globalsBlocks.map((block) => block.declarations.get(`--color-${kind}-${step}`)).find((found) => found !== undefined);
  const match = value?.match(new RegExp(`var\\(--${kind}\\)\\s+(\\d+(?:\\.\\d+)?)%`));
  if (!match?.[1]) throw new Error(`--color-${kind}-${step} is not a ${kind} color-mix in globals.css.`);
  return Number(match[1]) / 100;
}

/**
 * What text-<kind>-ink renders in light mode: the authored mix of the colour toward black (L and chroma scale, the hue
 * rides the colour, like primaryHoverMix). Until the token exists this is the bare colour, which is what the sites render.
 */
function feedbackInk(cascade: Declarations[], kind: FeedbackKind): Oklch {
  const colour = colorToken(cascade, `--${kind}`);
  const raw = globalsLightRoot.get(`--${kind}-ink`);
  if (raw === undefined) return colour;
  const match = raw.match(new RegExp(`^color-mix\\(in oklch, var\\(--${kind}\\) (\\d+(?:\\.\\d+)?)%, black\\)$`));
  if (!match?.[1]) throw new Error(`--${kind}-ink is not a mix of --${kind} toward black: ${raw}`);
  const keep = Number(match[1]) / 100;
  return { l: colour.l * keep, c: colour.c * keep, h: colour.h };
}

/** Text on a chip: `tint` at `alpha` over the surface (an optional layer over its base), 8-bit like a browser, worse of both conversions. */
function inkOnChip(text: Oklch, tint: Oklch, alpha: number, cascade: Declarations[], surface: ChipSurface): number {
  const over = surface.over;
  const ratioWith = (toChannels: (color: Oklch) => [number, number, number]): number => {
    const ground = toChannels(colorToken(cascade, surface.base));
    const layer = over ? toChannels(colorToken(cascade, over.token)) : undefined;
    const under = over && layer ? ground.map((channel, index) => Math.round((layer[index] ?? 0) * over.alpha + channel * (1 - over.alpha))) : ground;
    const chip = toChannels(tint).map((channel, index) => Math.round(channel * alpha + (under[index] ?? 0) * (1 - alpha)));
    return ratioBetweenLuminances(relativeLuminance(toChannels(text)), relativeLuminance(chip));
  };
  return Math.min(ratioWith(naiveSrgbChannels), ratioWith(gamutMappedSrgbChannels));
}

/** Every .tsx file under src/ that ships (no __tests__ folders, no *.test.tsx). */
function shippedTsxFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "__tests__" && entry.name !== "node_modules") found.push(...shippedTsxFiles(full));
    } else if (entry.name.endsWith(".tsx") && !entry.name.includes(".test.")) {
      found.push(full);
    }
  }
  return found;
}

const QUOTED_LITERAL = /"([^"\n]*)"|'([^'\n]*)'/g;
const BACKTICK_LITERAL = /`([^`]*)`/g;

/** The class tokens of one literal; the quotes, backticks, ${ } ( ) and ? of a nested expression are separators. */
function classTokens(literal: string): Set<string> {
  return new Set(literal.replace(/["'`${}()?]/g, " ").split(/\s+/).filter((token) => token.length > 0));
}

/** A Tailwind palette tint, `bg-red-500/10` (a palette colour at an opacity). Not a token, but the same kind of chip. */
const PALETTE_TINT = /^bg-[a-z]+-\d{2,3}\/(\d+|\[[\d.]+\])$/;

/**
 * The kinds for which `tokens` hold a tint background (bg-<kind>-subtle|soft|strong, bg-<kind>/N or a palette tint
 * bg-<colour>-<shade>/N) AND the bare text-<kind>.
 */
function feedbackPairsIn(tokens: Set<string>): FeedbackKind[] {
  const paletteTint = [...tokens].some((token) => PALETTE_TINT.test(token));
  return FEEDBACK_KINDS.filter((kind) => {
    const tint = new RegExp(`^bg-${kind}(-(subtle|soft|strong)|/(\\d+|\\[[\\d.]+\\]))$`);
    return ([...tokens].some((token) => tint.test(token)) || paletteTint) && tokens.has(`text-${kind}`);
  });
}

/**
 * "<line> <kind>" for every place a source file puts the bare colour on its own tint: inside one string, inside one
 * template literal (nested strings included), or in two strings on the same line (a style object { bg: "...", text: "..." }).
 */
function bareFeedbackPairs(text: string): string[] {
  const found = new Set<string>();
  text.split("\n").forEach((line, index) => {
    const union = new Set<string>();
    for (const match of line.matchAll(QUOTED_LITERAL)) {
      const tokens = classTokens(match[1] ?? match[2] ?? "");
      for (const kind of feedbackPairsIn(tokens)) found.add(`${index + 1} ${kind}`);
      tokens.forEach((token) => union.add(token));
    }
    for (const kind of feedbackPairsIn(union)) found.add(`${index + 1} ${kind}`);
  });
  for (const match of text.matchAll(BACKTICK_LITERAL)) {
    const first = text.slice(0, match.index ?? 0).split("\n").length;
    for (const kind of feedbackPairsIn(classTokens(match[1] ?? ""))) found.add(`${first} ${kind}`);
  }
  return [...found];
}

describe("feedback ink: a feedback colour on its own tint (light, four presets)", () => {
  it("keeps the ink colour at >= 4.55:1 on every tint step over every surface a chip sits on, in every preset", () => {
    const failing: string[] = [];
    for (const look of PRESETS) {
      const cascade = lightFeedbackCascade(look);
      for (const kind of FEEDBACK_KINDS) {
        const colour = colorToken(cascade, `--${kind}`);
        const ink = feedbackInk(cascade, kind);
        for (const step of TINT_STEPS) {
          for (const surface of CHIP_SURFACES) {
            const ratio = inkOnChip(ink, colour, feedbackTintAlpha(kind, step), cascade, surface);
            if (ratio < AA_PRIMARY_FLOOR) failing.push(`${look} ${kind}-${step} on ${surface.name}: ${ratio.toFixed(2)}`);
          }
        }
      }
    }
    expect(failing, `${failing.length} cells under ${AA_PRIMARY_FLOOR}:1, first: ${failing.slice(0, 4).join("; ")}`).toEqual([]);
  });

  it("defines one ink token per kind (a pinned 80% mix toward black in light, the colour itself in dark) and exposes it to Tailwind", () => {
    for (const kind of FEEDBACK_KINDS) {
      expect(globalsLightRoot.get(`--${kind}-ink`), `light --${kind}-ink`).toBe(`color-mix(in oklch, var(--${kind}) 80%, black)`);
      expect(globalsDark.get(`--${kind}-ink`), `dark --${kind}-ink`).toBe(`var(--${kind})`);
      expect(globalsBlocks.some((block) => block.declarations.get(`--color-${kind}-ink`) === `var(--${kind}-ink)`), `--color-${kind}-ink`).toBe(true);
    }
  });

  it("source scan, the scanner itself: finds plain, nested, template-only and style-object pairs; ignores ink, hover tints and bare text", () => {
    const nested = ["x = `flex ${", "  ok", '    ? "bg-success-soft text-success dark:bg-success-strong"', '    : "bg-destructive-soft text-destructive"', "}`;"].join("\n");
    expect(bareFeedbackPairs('c = "bg-success-soft text-success";')).toEqual(["1 success"]);
    expect(bareFeedbackPairs(nested).sort()).toEqual(["1 destructive", "1 success", "3 success", "4 destructive"]);
    expect(bareFeedbackPairs("c = `rounded bg-info-subtle ${gap} text-info`;")).toEqual(["1 info"]);
    expect(bareFeedbackPairs('s = { dot: "bg-warning", bg: "bg-warning-soft", text: "text-warning" };')).toEqual(["1 warning"]);
    expect(bareFeedbackPairs('s = { bg: "bg-destructive/15", text: "text-destructive" };')).toEqual(["1 destructive"]);
    expect(bareFeedbackPairs('c = "bg-success-soft text-success-ink dark:bg-success-strong";')).toEqual([]);
    expect(bareFeedbackPairs('c = "hover:bg-destructive-soft text-destructive";')).toEqual([]);
    expect(bareFeedbackPairs('c = "bg-success-soft dark:text-success";')).toEqual([]);
    expect(bareFeedbackPairs('s = { bg: "bg-success-soft", text: "text-warning-ink" };')).toEqual([]);
    expect(bareFeedbackPairs('c = "text-destructive";')).toEqual([]);
  });

  it("panels whose text sits in a tint panel, one JSX level up from the scan's reach, use the ink (pinned by class string)", () => {
    const srcDir = fileURLToPath(new URL("../../../", import.meta.url));
    const pinned: ReadonlyArray<readonly [string, string]> = [
      ["components/settings/danger-zone-panel.tsx", 'className="text-sm font-medium text-destructive-ink"'],
      ["components/settings/backup-restore-panel.tsx", 'className="font-medium text-destructive-ink"'],
      ["app/(dashboard)/customers/[id]/page.tsx", 'className="text-sm font-semibold text-destructive-ink"'],
      ["components/automations/automation-builder.tsx", 'className="flex items-start gap-2 text-caption text-destructive-ink"'],
    ];
    for (const [file, literal] of pinned) {
      const found = readFileSync(join(srcDir, file), "utf8").split(literal).length - 1;
      expect(found, `${file} has exactly one ${literal}`).toBe(1);
    }
  });

  it("source scan: no class string pairs a feedback tint (bg-<kind>-subtle|soft|strong or bg-<kind>/N) with the bare text-<kind>", () => {
    const offenders: string[] = [];
    const srcDir = fileURLToPath(new URL("../../../", import.meta.url));
    for (const file of shippedTsxFiles(srcDir)) {
      for (const hit of bareFeedbackPairs(readFileSync(file, "utf8"))) offenders.push(`${file.slice(srcDir.length)}:${hit}`);
    }
    expect(offenders, `${offenders.length} places use the bare colour on its tint, use text-<kind>-ink: ${offenders.slice(0, 20).join(", ")}`).toEqual([]);
  });
});

/*
 * F-0013 (3 Nov 2026), measured in the lab (Windows, axe, light mode, 294 default-look visits): five places a hair under
 * 4.5:1. text-primary on bg-primary-soft (avatar initials 4.43 to 4.49 at 18 px; the returns badge 4.13 to 4.33 at
 * 12 px) and text-destructive on bg-red-500/10 (the risk badges 4.37 to 4.40 at 12 px). The ink tokens were there for
 * the four feedback colours but not for the primary, and the scanner above only looked for the token tints
 * (bg-<kind>-soft), so a palette tint (bg-red-500/10) and the primary tint slipped through. Both are covered now.
 */
describe("ink on a tint, part two: the primary ink and palette tints (F-0013)", () => {
  it("source scan, the scanner itself: also finds the primary tints and palette tints (bg-red-500/10); ignores the ink, solid fills, hover tints and other text", () => {
    expect(bareFeedbackPairs('c = "bg-primary-soft text-primary";')).toEqual(["1 primary"]);
    expect(bareFeedbackPairs('c = "rounded bg-primary-subtle text-caption text-primary";')).toEqual(["1 primary"]);
    expect(bareFeedbackPairs('c = "border-primary/20 bg-primary/10 text-primary";')).toEqual(["1 primary"]);
    expect(bareFeedbackPairs('s = { bg: "bg-primary-soft", text: "text-primary" };')).toEqual(["1 primary"]);
    expect(bareFeedbackPairs('c = "bg-red-500/10 text-destructive dark:text-red-400";')).toEqual(["1 destructive"]);
    expect(bareFeedbackPairs('c = "bg-emerald-500/10 text-success dark:text-emerald-400";')).toEqual(["1 success"]);
    expect(bareFeedbackPairs('c = "bg-amber-500/[0.12] text-warning";')).toEqual(["1 warning"]);
    expect(bareFeedbackPairs('c = "bg-primary-soft text-primary-ink";')).toEqual([]);
    expect(bareFeedbackPairs('c = "bg-red-500/10 text-destructive-ink dark:text-red-400";')).toEqual([]);
    expect(bareFeedbackPairs('c = "bg-primary text-primary-foreground";')).toEqual([]);
    expect(bareFeedbackPairs('c = "bg-red-500 text-destructive";')).toEqual([]);
    expect(bareFeedbackPairs('c = "hover:bg-primary-soft text-primary";')).toEqual([]);
    expect(bareFeedbackPairs('c = "bg-orange-500/10 text-orange-700";')).toEqual([]);
    expect(bareFeedbackPairs('c = "text-primary";')).toEqual([]);
  });

  it("keeps the ink of a palette tint (red, emerald and amber at 10%) at >= 4.55:1 over every surface a chip sits on, in every preset", () => {
    const pairs = [["red-500", "destructive"], ["emerald-500", "success"], ["amber-500", "warning"]] as const;
    const failing: string[] = [];
    for (const look of PRESETS) {
      const cascade = lightFeedbackCascade(look);
      for (const [palette, kind] of pairs) {
        for (const surface of CHIP_SURFACES) {
          const ratio = inkOnChip(feedbackInk(cascade, kind), tailwindPalette(palette), 0.1, cascade, surface);
          if (ratio < AA_PRIMARY_FLOOR) failing.push(`${look} ${kind}-ink on ${palette}/10 on ${surface.name}: ${ratio.toFixed(2)}`);
        }
      }
    }
    expect(failing, `${failing.length} cells under ${AA_PRIMARY_FLOOR}:1, first: ${failing.slice(0, 4).join("; ")}`).toEqual([]);
  });

  it("the places measured in the lab use the ink (pinned by class string): avatar initials, returns badge, risk badges", () => {
    const srcDir = fileURLToPath(new URL("../../../", import.meta.url));
    const pinned: ReadonlyArray<readonly [string, string, number]> = [
      ["components/shared/photo-upload.tsx", 'className="bg-primary-soft text-title-2 text-primary-ink"', 1],
      ["components/layout/topbar.tsx", 'className="bg-primary-soft text-xs font-semibold text-primary-ink"', 1],
      ["components/returns/return-status-badge.tsx", 'text: "text-primary-ink"', 1],
      ["components/risk/risk-badges.tsx", 'bg-red-500/10 text-destructive-ink', 2], // the dark shade is checked by cause 5 above
    ];
    for (const [file, literal, count] of pinned) {
      const found = readFileSync(join(srcDir, file), "utf8").split(literal).length - 1;
      expect(found, `${file} has ${count} x ${literal}`).toBe(count);
    }
  });
});

/*
 * UX-P0-09 (2026-12-28): Disabled primary buttons previously used bare
 * `disabled:opacity-50`, dropping Light-mode buttons to ~2.1:1 on white cards
 * and rendering Dark-mode emerald buttons as dark charcoal on murky dark green.
 * Pin explicit disabled primary tokens in button.tsx and verify >= 3:1 legibility
 * in both Light and Dark themes across every preset and surface.
 */
describe("disabled primary button contrast contract (UX-P0-09)", () => {
  const DISABLED_PRIMARY_MIN_CONTRAST = 3.0;

  function contrastAlphaTextOnTint(
    text: Oklch,
    textAlpha: number,
    tint: Oklch,
    tintAlpha: number,
    base: Oklch,
  ): number {
    const ratioWith = (toChannels: (color: Oklch) => [number, number, number]): number => {
      const tintRgb = toChannels(tint);
      const baseRgb = toChannels(base);
      const surface = tintRgb.map((channel, index) =>
        Math.round(channel * tintAlpha + (baseRgb[index] ?? 0) * (1 - tintAlpha)),
      );
      const rawText = toChannels(text);
      const textRgb =
        textAlpha < 1
          ? rawText.map((channel, index) =>
              Math.round(channel * textAlpha + (surface[index] ?? 0) * (1 - textAlpha)),
            )
          : rawText;
      return ratioBetweenLuminances(relativeLuminance(textRgb), relativeLuminance(surface));
    };
    return Math.min(ratioWith(naiveSrgbChannels), ratioWith(gamutMappedSrgbChannels));
  }

  it("pins explicit high-contrast disabled tokens on the default Button variant", () => {
    const button = source("../../ui/button.tsx");
    expect(button, "default variant overrides opacity-50 when disabled").toContain("disabled:opacity-100");
    expect(button, "light disabled primary uses explicit alpha fill").toContain("disabled:bg-primary/75");
    expect(button, "light disabled primary keeps primary-foreground text").toContain("disabled:text-primary-foreground");
    expect(button, "dark disabled primary uses tinted primary fill").toContain("dark:disabled:bg-primary/25");
    expect(button, "dark disabled primary flips to high-contrast light text").toContain("dark:disabled:text-foreground/85");
  });

  it("keeps disabled primary buttons >= 3:1 across every preset, dark fallback, and surface", () => {
    const button = source("../../ui/button.tsx");
    const lightFillAlpha = Number(button.match(new RegExp("disabled:bg-primary/(\\d+)"))?.[1] ?? 0) / 100;
    const darkFillAlpha = Number(button.match(new RegExp("dark:disabled:bg-primary/(\\d+)"))?.[1] ?? 0) / 100;
    const darkTextAlpha = Number(button.match(new RegExp("dark:disabled:text-foreground/(\\d+)"))?.[1] ?? 0) / 100;
    expect(lightFillAlpha).toBeGreaterThan(0);
    expect(darkFillAlpha).toBeGreaterThan(0);
    expect(darkTextAlpha).toBeGreaterThan(0);

    const failures: string[] = [];

    for (const preset of PRESETS) {
      const light = lightCascade(preset);
      const primary = colorToken(light, "--primary");
      const primaryFg = colorToken(light, "--primary-foreground");
      for (const surfaceToken of ["--background", "--card"] as const) {
        const ratio = contrastAlphaTextOnTint(
          primaryFg,
          1,
          primary,
          lightFillAlpha,
          colorToken(light, surfaceToken),
        );
        if (ratio < DISABLED_PRIMARY_MIN_CONTRAST) {
          failures.push(`${preset} light on ${surfaceToken}: ${ratio.toFixed(2)}:1`);
        }
      }
    }

    for (const preset of [...PRESETS, "fallback"] as const) {
      const dark = darkCascade(preset);
      const primary = colorToken(dark, "--primary");
      const foreground = colorToken(dark, "--foreground");
      for (const surfaceToken of ["--background", "--card", "--surface-2"] as const) {
        const ratio = contrastAlphaTextOnTint(
          foreground,
          darkTextAlpha,
          primary,
          darkFillAlpha,
          colorToken(dark, surfaceToken),
        );
        if (ratio < DISABLED_PRIMARY_MIN_CONTRAST) {
          failures.push(`${preset} dark on ${surfaceToken}: ${ratio.toFixed(2)}:1`);
        }
      }
    }

    expect(failures).toEqual([]);
  });
});
