import {
  expect,
  test,
  type BrowserContext,
  type Page,
} from "@playwright/test";

const OWNER_PIN = "12345678";
const DESKTOP = { width: 1366, height: 768 };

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
    await page.locator("#pin").fill(OWNER_PIN);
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
  locale: "fr" | "ar",
) {
  await context.addCookies([
    {
      name: "sahelflow-locale",
      value: locale,
      url: baseURL ?? "http://localhost:3000",
    },
  ]);
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));
  expect(overflow.documentWidth).toBeLessThanOrEqual(
    overflow.viewportWidth + 1,
  );
}

/**
 * The Settings window is a dialog that opens with a 200 ms scale-in
 * (`zoom-in-95`: 0.95 -> 1). `boundingBox()` includes CSS transforms, so a read
 * taken while that animation is still running reports a rail narrower than its
 * layout width (250 px x the current scale). Wait for every finite animation to
 * end before measuring. Infinite ones (spinners) are ignored, and the wait is
 * bounded so a stuck animation cannot hang the test: the width assertions
 * below stay exactly as strict as before.
 */
async function settleOpenAnimations(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 3_000);
        const finite = document
          .getAnimations()
          .filter(
            (animation) =>
              animation.effect?.getComputedTiming().iterations !== Infinity,
          );
        void Promise.all(
          finite.map((animation) => animation.finished.catch(() => undefined)),
        ).then(() => {
          window.clearTimeout(timer);
          resolve();
        });
      }),
  );
}

async function settingsGeometry(page: Page) {
  await settleOpenAnimations(page);
  return {
    rail: await page
      .locator('[data-settings-control-center="true"] > div > aside')
      .boundingBox(),
    canvas: await page
      .locator('[data-settings-domain-canvas="true"]')
      .boundingBox(),
  };
}

/** Settings pages are flat documents: panel cards lose border, radius, shadow. */
async function expectFlatPanels(page: Page, pageId: string) {
  const topLevelCards = page.locator(
    `[data-settings-domain-stack="${pageId}"] > [data-slot="card"], ` +
      `[data-settings-domain-stack="${pageId}"] > * > [data-slot="card"]:first-child`,
  );
  expect(await topLevelCards.count()).toBeGreaterThan(0);
  const styles = await topLevelCards.evaluateAll((cards) =>
    cards.map((card) => {
      const style = getComputedStyle(card);
      return {
        borderTopWidth: style.borderTopWidth,
        borderRadius: style.borderRadius,
        boxShadow: style.boxShadow,
      };
    }),
  );
  for (const style of styles) {
    expect(style.borderTopWidth).toBe("0px");
    expect(style.borderRadius).toBe("0px");
    expect(style.boxShadow).toBe("none");
  }
}

test.describe.serial("Settings Class-AAA control center evidence", () => {
  let ownerSessionCookies: Awaited<ReturnType<BrowserContext["cookies"]>> = [];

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

  test.beforeEach(async ({ context, page, baseURL }) => {
    await page.setViewportSize(DESKTOP);
    await context.addCookies(ownerSessionCookies);
    await setLocale(context, baseURL, "fr");
    await page.goto("/settings", { waitUntil: "domcontentloaded" });
    await waitForHydration(page);
  });

  test("1366 desktop is a full-height command rail plus dominant control canvas", async ({
    page,
  }) => {
    const workspace = page.locator('[data-settings-control-center="true"]');
    await expect(workspace).toBeVisible();
    await expect(workspace).toHaveAttribute("data-settings-workspace", "v2");
    await expect(workspace).toHaveAttribute(
      "data-settings-generation",
      "class-aaa",
    );
    await expect(workspace).toHaveAttribute("data-settings-layout", "desktop");

    // One page per concern (Account → Shop → Connections → Data); the owner
    // sees the full directory and lands on Profile.
    const groups = page.locator("[data-settings-group]");
    expect(await groups.count()).toBe(8);
    await expect(page.locator('[data-settings-group="account-appearance"]')).toHaveAttribute(
      "aria-current",
      "page",
    );

    const radius = await workspace.evaluate((element) =>
      getComputedStyle(element).borderRadius,
    );
    expect(radius).toBe("0px");

    const { rail, canvas } = await settingsGeometry(page);
    expect(rail).not.toBeNull();
    expect(canvas).not.toBeNull();
    if (rail && canvas) {
      expect(rail.width).toBeGreaterThanOrEqual(248);
      expect(rail.width).toBeLessThanOrEqual(252);
      expect(canvas.width).toBeGreaterThan(rail.width * 2.5);
    }

    for (const group of [
      "store-reports",
      "channels-tracking",
      "ai-whatsapp",
      "security-team",
      "backup-data",
      "account-appearance",
    ] as const) {
      await page.locator(`[data-settings-group="${group}"]`).click();
      await expect(
        page.locator(`[data-settings-group-panel="${group}"]`),
      ).toBeVisible();
      await expect(page.locator(`[data-settings-group="${group}"]`)).toHaveAttribute(
        "aria-current",
        "page",
      );
      if (group === "backup-data") await expectFlatPanels(page, group);
    }

    // The directory search filters pages and Enter opens the first match.
    const search = page.locator('[data-settings-search="true"]');
    await search.fill("gemini");
    await expect(page.locator('[data-settings-group="ai-whatsapp"]')).toBeVisible();
    await expect(page.locator('[data-settings-group="account-appearance"]')).toHaveCount(0);
    await search.press("Enter");
    await expect(page.locator('[data-settings-group-panel="ai-whatsapp"]')).toBeVisible();
    await search.fill("");

    await expectNoHorizontalOverflow(page);
  });

  test("mobile starts in the directory and manages keyboard focus through drill-in and Back", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 640, height: 768 });
    await page.goto("/settings", { waitUntil: "domcontentloaded" });
    await waitForHydration(page);

    const workspace = page.locator('[data-settings-control-center="true"]');
    await expect(workspace).toBeVisible();
    await expect(workspace).toHaveAttribute("data-settings-layout", "mobile");
    await expect(workspace).toHaveAttribute(
      "data-settings-mobile-pane",
      "directory",
    );
    await expect(page.locator('[data-settings-directory="true"]')).toBeVisible();
    await expect(page.locator('[data-settings-domain-canvas="true"]')).not.toBeVisible();

    const connectionsButton = page.locator(
      '[data-settings-group="channels-tracking"]',
    );
    await connectionsButton.focus();
    await page.keyboard.press("Enter");
    await expect(workspace).toHaveAttribute("data-settings-mobile-pane", "detail");
    await expect(page.locator('[data-settings-group-panel="channels-tracking"]')).toBeVisible();
    await expect(page.locator('[data-settings-directory="true"]')).not.toBeVisible();
    await expect(page.locator('[data-settings-detail-heading="true"]')).toBeFocused();

    const backButton = page.getByRole("button", {
      name: "Retour aux paramètres",
    });
    await backButton.focus();
    await page.keyboard.press("Enter");
    await expect(workspace).toHaveAttribute(
      "data-settings-mobile-pane",
      "directory",
    );
    await expect(page.locator('[data-settings-directory="true"]')).toBeVisible();
    await expect(connectionsButton).toBeFocused();

    await page.locator('[data-settings-group="backup-data"]').click();
    await expect(page.locator('[data-settings-group-panel="backup-data"]')).toBeVisible();
    await expectFlatPanels(page, "backup-data");
    await expectNoHorizontalOverflow(page);
  });

  test("live breakpoint and mobile-pane changes preserve draft state and transfer focus only when its control hides", async ({
    page,
  }) => {
    const workspace = page.locator('[data-settings-control-center="true"]');
    // The draft lives in the Profile page (the email field). It used to be the inline "RESET" token of the danger
    // page, but the reset now asks for its typed word inside the shared confirmation dialog (it names what is lost,
    // focus starts on Cancel), and a modal dialog cannot be the field of a test that moves focus to the rail.
    const dataButton = page.locator('[data-settings-group="account-appearance"]');
    const detailHeading = page.locator('[data-settings-detail-heading="true"]');

    await dataButton.click();
    const resetDraft = page.locator("#email");
    await resetDraft.fill("RES");
    await resetDraft.focus();

    await page.setViewportSize({ width: 640, height: 768 });
    await expect(workspace).toHaveAttribute("data-settings-layout", "mobile");
    await expect(workspace).toHaveAttribute("data-settings-mobile-pane", "detail");
    await expect(resetDraft).toHaveValue("RES");
    await expect(resetDraft).toBeFocused();

    await page.getByRole("button", { name: "Retour aux paramètres" }).click();
    await expect(workspace).toHaveAttribute(
      "data-settings-mobile-pane",
      "directory",
    );
    await dataButton.click();
    await expect(resetDraft).toHaveValue("RES");

    await resetDraft.focus();
    await page.setViewportSize({ width: 900, height: 768 });
    await expect(workspace).toHaveAttribute("data-settings-layout", "desktop");
    await expect(resetDraft).toHaveValue("RES");
    await expect(resetDraft).toBeFocused();

    await dataButton.focus();
    await page.setViewportSize({ width: 640, height: 768 });
    await expect(workspace).toHaveAttribute("data-settings-layout", "mobile");
    await expect(workspace).toHaveAttribute("data-settings-mobile-pane", "detail");
    await expect(resetDraft).toHaveValue("RES");
    await expect(detailHeading).toBeFocused();

    const backButton = page.getByRole("button", {
      name: "Retour aux paramètres",
    });
    await backButton.focus();
    await page.setViewportSize({ width: 900, height: 768 });
    await expect(workspace).toHaveAttribute("data-settings-layout", "desktop");
    await expect(resetDraft).toHaveValue("RES");
    await expect(dataButton).toBeFocused();

    await page.setViewportSize({ width: 640, height: 768 });
    await expect(workspace).toHaveAttribute("data-settings-layout", "mobile");
    await expect(workspace).toHaveAttribute("data-settings-mobile-pane", "detail");
    await expect(detailHeading).toBeFocused();
    await backButton.click();
    await expect(workspace).toHaveAttribute("data-settings-mobile-pane", "directory");
    await expect(dataButton).toBeFocused();
    await page.setViewportSize({ width: 900, height: 768 });
    await expect(workspace).toHaveAttribute("data-settings-layout", "desktop");
    await expect(dataButton).toBeFocused();
    await page.setViewportSize({ width: 640, height: 768 });
    await expect(workspace).toHaveAttribute("data-settings-mobile-pane", "detail");
    await expect(detailHeading).toBeFocused();
    await expect(resetDraft).toHaveValue("RES");

    await page.setViewportSize({ width: 900, height: 768 });
    await expect(workspace).toHaveAttribute("data-settings-layout", "desktop");
    await dataButton.focus();
    await expect(dataButton).toBeFocused();
    await dataButton.evaluate((element) => (element as HTMLElement).blur());
    await expect
      .poll(() => page.evaluate(() => document.activeElement === document.body))
      .toBe(true);
    await page.setViewportSize({ width: 640, height: 768 });
    await expect(workspace).toHaveAttribute("data-settings-layout", "mobile");
    await expect(workspace).toHaveAttribute("data-settings-mobile-pane", "detail");
    await expect(detailHeading).not.toBeFocused();
    await expect(resetDraft).toHaveValue("RES");

    await page.setViewportSize({ width: 900, height: 768 });
    await page.evaluate(() => {
      const outside = document.createElement("button");
      outside.type = "button";
      outside.dataset.settingsTestOutsideFocus = "true";
      outside.textContent = "Outside Settings";
      document.body.append(outside);
    });
    const outsideFocus = page.locator(
      '[data-settings-test-outside-focus="true"]',
    );
    // Settings is a modal window: focus cannot leave it for the page
    // behind, and a breakpoint change keeps it (and the draft) inside.
    await dataButton.focus();
    await outsideFocus.focus();
    await expect(outsideFocus).not.toBeFocused();
    await page.setViewportSize({ width: 640, height: 768 });
    await expect(workspace).toHaveAttribute("data-settings-layout", "mobile");
    await expect(workspace).toHaveAttribute("data-settings-mobile-pane", "detail");
    await expect(outsideFocus).not.toBeFocused();
    expect(
      await page.evaluate(() =>
        Boolean(
          document.activeElement?.closest('[data-settings-modal="true"]'),
        ),
      ),
    ).toBe(true);
    await expect(resetDraft).toHaveValue("RES");

    await expectNoHorizontalOverflow(page);
  });

  test("Arabic RTL keeps the command rail on physical right from tablet through desktop", async ({
    context,
    page,
    baseURL,
  }) => {
    await setLocale(context, baseURL, "ar");
    await page.goto("/settings", { waitUntil: "domcontentloaded" });
    await waitForHydration(page);

    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const workspace = page.locator('[data-settings-control-center="true"]');
    await expect(workspace).toBeVisible();
    await expect(workspace).toHaveAttribute("data-settings-layout", "desktop");

    await page.locator('[data-settings-group="security-team"]').click();
    await expect(page.locator('[data-settings-group-panel="security-team"]')).toBeVisible();

    let geometry = await settingsGeometry(page);
    expect(geometry.rail).not.toBeNull();
    expect(geometry.canvas).not.toBeNull();
    if (geometry.rail && geometry.canvas) {
      expect(geometry.rail.x).toBeGreaterThan(geometry.canvas.x);
      expect(geometry.rail.width).toBeGreaterThanOrEqual(248);
      expect(geometry.rail.width).toBeLessThanOrEqual(252);
      expect(geometry.canvas.width).toBeGreaterThan(geometry.rail.width * 2.5);
    }
    await expectNoHorizontalOverflow(page);

    await page.setViewportSize({ width: 900, height: 768 });
    await expect(workspace).toHaveAttribute("data-settings-layout", "desktop");
    geometry = await settingsGeometry(page);
    expect(geometry.rail).not.toBeNull();
    expect(geometry.canvas).not.toBeNull();
    if (geometry.rail && geometry.canvas) {
      expect(geometry.rail.x).toBeGreaterThan(geometry.canvas.x);
      expect(geometry.rail.width).toBeGreaterThanOrEqual(248);
      expect(geometry.rail.width).toBeLessThanOrEqual(252);
      expect(geometry.canvas.width).toBeGreaterThan(geometry.rail.width);
    }
    await expectNoHorizontalOverflow(page);
  });
  test("Settings opens over the Inbox and closes back to the same conversation", async ({
    page,
  }) => {
    // F-43 regression: the mounted Inbox used to rewrite the URL to its
    // conversation while the intercepted /settings modal was open, so the
    // click reloaded the Inbox instead of opening Settings.
    await page.goto("/inbox", { waitUntil: "domcontentloaded" });
    await waitForHydration(page);
    await page.waitForURL(/\/inbox\?conversation=/, { timeout: 30_000 });
    const conversation = new URL(page.url()).searchParams.get("conversation");
    expect(conversation).toBeTruthy();

    // On < 1600px viewports, /inbox auto-collapses the sidebar into a 56px focus
    // rail, placing the bottom-left Settings icon directly behind Next.js's
    // dev-only <nextjs-portal> badge. Focus + Enter activates the real Link.
    const settingsLink = page.locator('aside a[href="/settings"]').first();
    await expect(settingsLink).toBeVisible();
    await settingsLink.focus();
    await page.keyboard.press("Enter");
    await page.waitForURL((url) => url.pathname === "/settings");
    await expect(page.getByRole("dialog")).toBeVisible();
    // The modal must keep the URL: nothing behind it may navigate away.
    await page.waitForTimeout(1_500);
    expect(new URL(page.url()).pathname).toBe("/settings");
    await expect(page.getByRole("dialog")).toBeVisible();

    await page.keyboard.press("Escape");
    await page.waitForURL((url) => url.pathname === "/inbox");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get("conversation")).toBe(conversation);
  });
});
