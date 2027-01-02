import {
  expect,
  test,
  type BrowserContext,
  type Page,
  type TestInfo,
} from "@playwright/test";

const OWNER_PIN = "12345678";
const DESKTOP = { width: 1366, height: 768 };
let ownerSessionCookies: Awaited<ReturnType<BrowserContext["cookies"]>> = [];

type Box = NonNullable<
  Awaited<ReturnType<ReturnType<Page["locator"]>["boundingBox"]>>
>;

async function waitForHydration(page: Page) {
  await page.locator('html[data-sf-hydrated="true"]').waitFor({
    state: "attached",
    timeout: 30_000,
  });
}

async function ensureOwnerSession(page: Page) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForHydration(page);
  if (page.url().includes("/login")) {
    const pin = page.locator("#pin");
    await pin.fill(OWNER_PIN);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL((url) => !url.pathname.includes("/login"), {
      waitUntil: "commit",
      timeout: 90_000,
    });
  }
}

async function setLocale(
  context: BrowserContext,
  baseURL: string | undefined,
  locale: "ar" | "fr",
) {
  await context.addCookies([
    {
      name: "sahelflow-locale",
      value: locale,
      url: baseURL ?? "http://localhost:3000",
    },
  ]);
}

async function shot(page: Page, testInfo: TestInfo, name: string) {
  await page.screenshot({
    path: testInfo.outputPath(`${name}.png`),
    fullPage: false,
    animations: "disabled",
  });
}

async function visibleBox(page: Page, selector: string): Promise<Box> {
  const target = page.locator(selector).first();
  await expect(target).toBeVisible();
  const box = await target.boundingBox();
  expect(box, `${selector} must have measurable geometry`).not.toBeNull();
  return box as Box;
}

function expectRightOf(right: Box, left: Box, label: string) {
  expect(
    right.x,
    `${label}: right-side region must start to the right of the left-side region`,
  ).toBeGreaterThanOrEqual(left.x + Math.min(left.width, 1));
}

function expectLeftOf(left: Box, right: Box, label: string) {
  expect(
    left.x + left.width,
    `${label}: left-side region must finish before the right-side region finishes`,
  ).toBeLessThanOrEqual(right.x + right.width);
  expect(left.x, `${label}: left-side region must begin further left`).toBeLessThan(
    right.x,
  );
}

function expectWidthBetween(
  box: Box,
  minimum: number,
  maximum: number,
  label: string,
) {
  expect(
    box.width,
    `${label}: width must not collapse below ${minimum}px`,
  ).toBeGreaterThanOrEqual(minimum);
  expect(
    box.width,
    `${label}: width must not expand beyond ${maximum}px`,
  ).toBeLessThanOrEqual(maximum);
}

async function expectNoHorizontalOverflow(page: Page) {
  const geometry = await page.evaluate(() => ({
    viewport: window.innerWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  expect(geometry.document).toBeLessThanOrEqual(geometry.viewport + 1);
  expect(geometry.body).toBeLessThanOrEqual(geometry.viewport + 1);
}

async function expectRtlShellGeometry(
  page: Page,
  options: { focusRail?: boolean } = {},
) {
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  const shell = page.locator('[data-sahelflow-shell="desktop"]');
  await expect(shell).toHaveAttribute("data-locale-dir", "rtl");
  await expect(shell).toHaveAttribute("data-shell-mode", "standard");
  const workspace = await visibleBox(page, '[data-shell-region="workspace"]');
  const navigation = await visibleBox(page, '[data-shell-region="navigation"]');
  expectRightOf(navigation, workspace, "RTL application shell");
  if (options.focusRail) {
    await expect(
      page.locator('aside[data-navigation-density="rail"][data-focus-rail="active"]'),
    ).toBeVisible();
    expectWidthBetween(navigation, 52, 60, "RTL focus-rail navigation");
  } else {
    expectWidthBetween(navigation, 250, 270, "RTL application navigation");
  }
}

async function expectRtlStorefrontFocusGeometry(page: Page) {
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  const shell = page.locator('[data-sahelflow-shell="desktop"]');
  await expect(shell).toHaveAttribute("data-locale-dir", "rtl");
  await expect(shell).toHaveAttribute("data-shell-mode", "storefront-focus");
  await expect(page.locator('[data-shell-region="navigation"]')).toHaveCount(0);
  await expect(page.locator("#main-content h1")).toHaveCount(1);
  const workspace = await visibleBox(page, '[data-shell-region="workspace"]');
  expect(workspace.x).toBeLessThanOrEqual(1);
  expect(workspace.width).toBeGreaterThanOrEqual(DESKTOP.width - 2);
}

async function neutralStructure(page: Page) {
  return page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    return {
      background: root.getPropertyValue("--background").trim(),
      card: root.getPropertyValue("--card").trim(),
      popover: root.getPropertyValue("--popover").trim(),
      sidebar: root.getPropertyValue("--sidebar").trim(),
      border: root.getPropertyValue("--border").trim(),
      input: root.getPropertyValue("--input").trim(),
      sidebarBorder: root.getPropertyValue("--sidebar-border").trim(),
    };
  });
}

async function enableDarkMode(page: Page) {
  await page.goto("/settings", { waitUntil: "domcontentloaded" });
  await waitForHydration(page);
  await page.locator('[data-settings-group="account-appearance"]').click();
  await page.locator('[data-theme-mode="dark"]').click();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
}

async function expectRenderedEChart(page: Page, selector: string) {
  const surface = page.locator(selector).first();
  await expect(surface).toBeVisible({ timeout: 30_000 });
  await expect(surface).toHaveAttribute("tabindex", "0");
  await expect(surface).toHaveAttribute(
    "aria-keyshortcuts",
    "ArrowLeft ArrowRight Home End Escape",
  );
  await expect(surface.locator("svg")).toBeVisible();

  const maxPathHeight = await surface.evaluate((node) => {
    return Array.from(node.querySelectorAll("svg path")).reduce((maximum, path) => {
      try {
        return Math.max(maximum, (path as SVGGraphicsElement).getBBox().height);
      } catch {
        return maximum;
      }
    }, 0);
  });
  expect(
    maxPathHeight,
    `${selector} must contain non-flat rendered analytical geometry`,
  ).toBeGreaterThan(2);

  await surface.focus();
  await expect(surface).toBeFocused();
  await surface.press("Home");
  await surface.press("ArrowRight");
  await surface.press("End");
  await surface.press("Escape");
  // Screenshot's `animations: disabled` settles CSS/Web Animations, but ECharts
  // animates through ZRender. Wait just beyond SahelFlow's governed 420ms base
  // chart duration so Founder evidence captures the final analytical geometry.
  await page.waitForTimeout(520);
  return surface;
}

test.describe.serial("Founder visual correction evidence", () => {
  test.beforeAll(async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      baseURL,
      viewport: DESKTOP,
      storageState: process.env.SF_PHASE5_OWNER_STORAGE_STATE,
    });
    const page = await context.newPage();
    try {
      await setLocale(context, baseURL, "fr");
      await ensureOwnerSession(page);
      ownerSessionCookies = await context.cookies();
      expect(ownerSessionCookies.length).toBeGreaterThan(0);
    } finally {
      await context.close();
    }
  });

  test.beforeEach(async ({ context, page }) => {
    await context.addCookies(ownerSessionCookies);
    await page.setViewportSize(DESKTOP);
  });

  test("dark presets keep one neutral material system with usable RTL Settings proportions", async ({
    page,
    context,
    baseURL,
  }, testInfo) => {
    test.setTimeout(120_000);
    await setLocale(context, baseURL, "ar");
    await page.goto("/settings", { waitUntil: "domcontentloaded" });
    await waitForHydration(page);
    await expectRtlShellGeometry(page);

    const settingsNavigation = await visibleBox(
      page,
      '[data-settings-workspace="v2"] > div > aside',
    );
    const settingsPanel = await visibleBox(
      page,
      '[data-settings-workspace="v2"] > div > section',
    );
    expectRightOf(settingsNavigation, settingsPanel, "RTL Settings workspace");
    expectWidthBetween(settingsNavigation, 230, 250, "RTL Settings navigation");
    expect(
      settingsPanel.width,
      "RTL Settings content must remain the dominant work surface",
    ).toBeGreaterThan(settingsNavigation.width * 2);

    await page.locator('[data-settings-group="account-appearance"]').click();
    await page.locator('[data-theme-mode="dark"]').click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);

    const seenBackgrounds = new Set<string>();
    for (const preset of ["atlas", "oasis", "dune", "sahel"] as const) {
      await page.locator(`[data-theme-preset-option="${preset}"]`).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme-preset", preset);
      await expect(page.locator("html")).not.toHaveAttribute(
        "data-appearance-transition",
        "active",
        { timeout: 2_000 },
      );
      const structure = await neutralStructure(page);
      expect(structure.background).toBeTruthy();
      expect(structure.card).toBeTruthy();
      expect(structure.sidebar).toBeTruthy();
      seenBackgrounds.add(structure.background);
      await expectNoHorizontalOverflow(page);
      await shot(page, testInfo, `founder-dark-${preset}`);
    }
    expect(seenBackgrounds.size).toBe(4);
  });

  test("Arabic flagship workbenches render loaded content with correct RTL sides and usable pane proportions", async ({
    page,
    context,
    baseURL,
  }, testInfo) => {
    test.setTimeout(210_000);
    await setLocale(context, baseURL, "ar");

    await page.goto("/inbox", { waitUntil: "domcontentloaded" });
    await waitForHydration(page);
    await expectRtlShellGeometry(page, { focusRail: true });
    await expect(page.locator('[data-inbox-workspace="v2"]')).toBeVisible({
      timeout: 60_000,
    });
    const allInboxQueue = page.getByRole("tab", { name: /^الكل/ }); // a real tablist since R50 (inbox lane)
    await expect(allInboxQueue).toBeVisible();
    await allInboxQueue.click();
    await expect(page.locator('[data-inbox-conversation]').first()).toBeVisible();
    const inboxThreadLocator = page.locator('[data-inbox-thread="active"]');
    await expect(inboxThreadLocator).toBeVisible();
    const inboxMessageLog = inboxThreadLocator.getByRole("log");
    await expect(inboxMessageLog).toBeVisible({ timeout: 30_000 });
    await expect(inboxMessageLog.locator(".animate-spin")).toHaveCount(0, {
      timeout: 30_000,
    });
    await expect(inboxMessageLog).not.toHaveText("", { timeout: 30_000 });

    const inboxQueue = await visibleBox(page, '[data-inbox-queue="true"]');
    const inboxThread = await visibleBox(page, '[data-inbox-thread="active"]');
    expectRightOf(inboxQueue, inboxThread, "RTL Inbox queue");
    expectWidthBetween(inboxQueue, 340, 365, "RTL Inbox queue");
    const inboxContext = page.locator('aside:has(> [data-inbox-context="true"])');
    if (await inboxContext.isVisible()) {
      const contextBox = await inboxContext.boundingBox();
      expect(contextBox).not.toBeNull();
      expectLeftOf(contextBox as Box, inboxThread, "RTL Inbox context rail");
      expectWidthBetween(contextBox as Box, 260, 280, "RTL Inbox context rail");
    }
    await expectNoHorizontalOverflow(page);
    await shot(page, testInfo, "founder-rtl-inbox-loaded");

    await page.goto("/agents", { waitUntil: "domcontentloaded" });
    await waitForHydration(page);
    await expectRtlShellGeometry(page, { focusRail: true });
    const aiWorkspace = page.locator('[data-ai-decision-workspace="true"]');
    await expect(aiWorkspace).toBeVisible({ timeout: 60_000 });
    await expect(aiWorkspace).toHaveAttribute("data-ai-layout", "desktop");
    await expect(page.locator('[data-ai-review-evidence="true"]')).toHaveCount(0);

    const aiSessionRows = page.locator("[data-ai-session]");
    await expect(aiSessionRows.first()).toBeVisible({ timeout: 30_000 });
    await aiSessionRows.last().click();

    const aiCanvasLocator = page.locator('[data-ai-decision-canvas="true"]');
    await expect(aiCanvasLocator).toBeVisible({ timeout: 30_000 });
    const aiMessageLog = aiCanvasLocator.getByRole("log");
    await expect(aiMessageLog).toBeVisible({ timeout: 30_000 });
    await expect(aiMessageLog.locator(".animate-spin")).toHaveCount(0, {
      timeout: 30_000,
    });
    await expect(aiMessageLog.locator("[data-ai-message]").first()).toBeVisible({
      timeout: 30_000,
    });

    const aiHistory = await visibleBox(page, '[data-ai-work-history="true"]');
    const aiCanvas = await visibleBox(page, '[data-ai-decision-canvas="true"]');
    expectRightOf(aiHistory, aiCanvas, "RTL AI work history");
    expectWidthBetween(aiHistory, 240, 290, "RTL AI work history");
    expect(
      aiCanvas.width,
      "AI decision canvas must remain the dominant 1366px work surface",
    ).toBeGreaterThan(700);
    await expectNoHorizontalOverflow(page);
    await shot(page, testInfo, "founder-rtl-ai-loaded");

    await page.goto("/storefronts/new", { waitUntil: "domcontentloaded" });
    await waitForHydration(page);
    await expectRtlStorefrontFocusGeometry(page);
    await expect(page.locator('[data-storefront-studio="bootstrap"]')).toBeVisible({
      timeout: 60_000,
    });
    const storefrontSetup = await visibleBox(
      page,
      '[data-storefront-studio="bootstrap"] > div.grid > aside',
    );
    const storefrontPreview = await visibleBox(
      page,
      '[data-storefront-studio="bootstrap"] > div.grid > div',
    );
    expectRightOf(storefrontSetup, storefrontPreview, "RTL Storefront setup rail");
    expectWidthBetween(storefrontSetup, 390, 410, "RTL Storefront setup steps");
    expect(
      storefrontPreview.width,
      "Storefront live preview must dominate the focused authoring frame",
    ).toBeGreaterThan(storefrontSetup.width * 2);
    await expectNoHorizontalOverflow(page);
    await shot(page, testInfo, "founder-rtl-storefront-studio");

    await page.goto("/storefronts", { waitUntil: "domcontentloaded" });
    await waitForHydration(page);
    const editLink = page.locator('a[href^="/storefronts/"][href$="/studio"]').first();
    await expect(editLink).toBeVisible({ timeout: 30_000 });
    const studioHref = await editLink.getAttribute("href");
    expect(studioHref).toBeTruthy();
    await page.goto(studioHref!, { waitUntil: "domcontentloaded" });
    await waitForHydration(page);
    await expectRtlStorefrontFocusGeometry(page);
    await expect(page.locator('[data-storefront-studio="v2"]')).toBeVisible({
      timeout: 60_000,
    });
    const studioControls = await visibleBox(
      page,
      '[data-storefront-studio="v2"] [data-studio-body] > aside:first-child',
    );
    const studioPreview = await visibleBox(
      page,
      '[data-storefront-studio="v2"] [data-studio-body] > [data-studio-preview]',
    );
    expectRightOf(studioControls, studioPreview, "RTL Storefront Studio controls");
    expectWidthBetween(studioControls, 310, 345, "RTL Storefront Studio rail and panel");
    expect(
      studioPreview.width,
      "Saved Studio preview must dominate the authoring viewport",
    ).toBeGreaterThan(studioControls.width * 2);

    // Smart-docked inspector starts closed on <2xl viewports to maximize live canvas width;
    // clicking the top-bar inspector toggle opens it cleanly on the RTL end (left) side.
    const inspectorLocator = page
      .locator('[data-storefront-studio="v2"] [data-studio-inspector="true"]')
      .first();
    if (!(await inspectorLocator.isVisible())) {
      await page
        .locator('[data-storefront-studio="v2"] [data-studio-inspector-toggle="true"]')
        .click();
    }
    const studioInspector = await visibleBox(
      page,
      '[data-storefront-studio="v2"] [data-studio-inspector="true"]',
    );
    expect(
      studioInspector.x,
      "RTL Storefront Studio inspector must dock on the end (left) side away from controls",
    ).toBeLessThan(studioControls.x);
    expectWidthBetween(studioInspector, 295, 315, "RTL Storefront Studio inspector");
    await expectNoHorizontalOverflow(page);
    await shot(page, testInfo, "founder-rtl-storefront-saved-studio");
  });

  test("Arabic Class-AAA analytics renders real ECharts geometry and keyboard readouts", async ({
    page,
    context,
    baseURL,
  }, testInfo) => {
    test.setTimeout(180_000);
    await setLocale(context, baseURL, "ar");
    await enableDarkMode(page);
    await page.goto("/analytics", { waitUntil: "domcontentloaded" });
    await waitForHydration(page);
    await expectRtlShellGeometry(page);
    const workspace = page.locator('[data-analytics-workspace="v2"]');
    await expect(workspace).toBeVisible({ timeout: 60_000 });
    await expect(workspace).toHaveAttribute("data-analytics-generation", "class-aaa");

    await expectRenderedEChart(
      page,
      '[data-analytics-section="headline"] [data-echarts-surface="true"]',
    );
    await expectNoHorizontalOverflow(page);
    await shot(page, testInfo, "founder-rtl-analytics-class-aaa-headline");

    for (const section of ["operations", "rankings", "timing", "trends", "returns"] as const) {
      const target = page.locator(`[data-analytics-section="${section}"]`);
      await target.scrollIntoViewIfNeeded();
      await expect(target).toBeVisible();
      await shot(page, testInfo, `founder-rtl-analytics-class-aaa-${section}`);
    }
  });

  test("Arabic Risk and Accounting carry the same governed analytical system", async ({
    page,
    context,
    baseURL,
  }, testInfo) => {
    test.setTimeout(150_000);
    await setLocale(context, baseURL, "ar");
    await enableDarkMode(page);

    await page.goto("/risk?days=30&tab=overview", { waitUntil: "domcontentloaded" });
    await waitForHydration(page);
    await expectRtlShellGeometry(page);
    await expect(page.locator('[data-risk-analytics-generation="class-aaa"]')).toBeVisible({
      timeout: 60_000,
    });
    await expectRenderedEChart(page, '[data-risk-analytics-generation="class-aaa"] [data-echarts-surface="true"]');
    await expectNoHorizontalOverflow(page);
    await shot(page, testInfo, "founder-rtl-risk-class-aaa-overview");

    await page.goto("/risk?days=30&tab=analysis", { waitUntil: "domcontentloaded" });
    await waitForHydration(page);
    await expect(page.locator('[data-decision-viz="ranked-metrics"]')).toBeVisible({
      timeout: 30_000,
    });
    await shot(page, testInfo, "founder-rtl-risk-class-aaa-analysis");

    await page.goto("/accounting", { waitUntil: "domcontentloaded" });
    await waitForHydration(page);
    await expectRtlShellGeometry(page);
    await expectRenderedEChart(page, '[data-chart-engine="echarts"] [data-echarts-surface="true"]');
    await expectNoHorizontalOverflow(page);
    await shot(page, testInfo, "founder-rtl-accounting-class-aaa");
  });
});
