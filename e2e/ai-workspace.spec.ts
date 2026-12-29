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
    const pin = page.locator("#pin");
    await pin.fill(OWNER_PIN);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL((url) => !url.pathname.includes("/login"), {
      waitUntil: "commit",
      timeout: 90_000,
    });
  }
}

test.describe.serial("AI Class-AAA decision workspace evidence", () => {
  let ownerSessionCookies: Awaited<ReturnType<BrowserContext["cookies"]>> = [];

  test.beforeAll(async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      baseURL,
      viewport: DESKTOP,
      storageState: process.env.SF_PHASE5_OWNER_STORAGE_STATE,
    });
    const page = await context.newPage();
    try {
      await context.addCookies([
        {
          name: "sahelflow-locale",
          value: "fr",
          url: baseURL ?? "http://localhost:3000",
        },
      ]);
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
    await context.addCookies([
      {
        name: "sahelflow-locale",
        value: "fr",
        url: baseURL ?? "http://localhost:3000",
      },
    ]);
    await page.goto("/agents", { waitUntil: "domcontentloaded" });
    await waitForHydration(page);
  });

  test("1366 desktop is two-pane, safe, durable and singularly reviewable across resize", async ({
    page,
  }) => {
    const workspace = page.locator('[data-ai-decision-workspace="true"]');
    await expect(workspace).toBeVisible();
    await expect(workspace).toHaveAttribute("data-ai-layout", "desktop");
    await expect(page.locator('[data-ai-work-history="true"]')).toBeVisible();
    await expect(page.locator('[data-ai-decision-canvas="true"]')).toBeVisible();
    await expect(page.locator('[data-ai-review-evidence="true"]')).toHaveCount(0);

    const status = await page.evaluate(async () => {
      const response = await fetch("/api/ai/status", { cache: "no-store" });
      if (!response.ok) throw new Error(`AI status returned ${response.status}`);
      return (await response.json()) as Record<string, unknown>;
    });
    // The projection names presence, consent and the chosen order only. Batch 16 added the per-provider
    // presence (`providers`), the order-reading readiness (`extractionReady`) and the chosen `order`.
    // The calm free-limit notice adds `quota` (a state: ok / low / paused with a reset time) and
    // `requestsToday` (a count); neither names a key, and the key-shaped scan below still covers both.
    expect(Object.keys(status).sort()).toEqual(
      [
        "consentAccepted",
        "extractionReady",
        "keyConfigured",
        "order",
        "provider",
        "providers",
        "quota",
        "ready",
        "requestsToday",
      ].sort(),
    );
    expect(status).not.toHaveProperty("apiKey");
    expect(status).not.toHaveProperty("secret");
    // Nothing nested may look like a key either: no property of that name and no key-shaped value anywhere.
    expect(JSON.stringify(status)).not.toMatch(/api[-_]?key"|secret|gsk_|AIza|sk-|Bearer /i);

    await page
      .locator('[data-ai-work-history="true"]')
      .getByRole("button", { name: "Nouvelle discussion" })
      .click();
    // New chat is a draft (no durable session until the first message): the
    // stored history stays listed and the canvas opens on the home.
    await expect(page.locator("[data-ai-session]").first()).toBeVisible();
    await expect(page.locator('[data-ai-decision-canvas="true"]')).toHaveAttribute(
      "data-ai-canvas-mode",
      "home",
    );
    await expect(page.locator('[data-ai-decision-canvas="true"]')).toContainText(
      "Comment puis-je vous aider ?",
    );
    // The canvas shows the new session's title as soon as the session is
    // active, but the start surface is behind `loadingConversation` — the
    // canvas renders the conversation skeleton first and only then falls
    // through to `messages.length === 0`. Asserting the start state directly
    // after the title therefore raced a still-settling load and intermittently
    // failed with "element(s) not found" (recorded twice: PR #414, and release
    // run 34277049132 where the failed-jobs-only re-run passed).
    //
    // Waiting for the skeleton to clear names that precondition instead of
    // widening a timeout. The assertion below is unchanged — the start surface
    // must still be visible — so this removes the race, not the contract.
    await expect(
      page.locator('[data-ai-conversation-skeleton="true"]'),
    ).toHaveCount(0, { timeout: 30_000 });
    await expect(page.locator('[data-ai-start-state="true"]')).toBeVisible();

    const composer = page.getByRole("textbox", {
      name: "Posez une question sur vos opérations…",
    });
    if (status.ready === true) {
      await expect(composer).toBeEnabled();
    } else {
      await expect(composer).toBeDisabled();
      // The new-chat home states the setup truth once, in its setup panel.
      await expect(page.locator('[data-ai-setup-panel="true"]')).toBeVisible();
      await expect(page.locator('[data-ai-setup-panel="true"]')).toContainText(
        "Connectez un fournisseur IA pour commencer avec l'agent",
      );
    }

    const reviewEvidence = page.locator('[data-ai-review-evidence="true"]');
    await page.locator('[data-ai-open-review="true"]').click();
    await expect(reviewEvidence).toHaveCount(1);
    await expect(reviewEvidence).toBeVisible();
    await expect(reviewEvidence).toContainText(
      "Fournisseur & confidentialité",
    );

    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1600, height: 900 });
    // Empty review does not earn a third column. The canvas stays dominant
    // and review stays reachable through the same sheet control.
    await expect(workspace).toHaveAttribute("data-ai-layout", "desktop");
    await expect(page.locator('[data-ai-open-review="true"]')).toHaveCount(1);
  });

  test("wide desktop keeps the decision canvas dominant when review is empty", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    const workspace = page.locator('[data-ai-decision-workspace="true"]');
    await expect(workspace).toHaveAttribute("data-ai-layout", "desktop");
    await expect(page.locator('[data-ai-work-history="true"]')).toBeVisible();
    await expect(page.locator('[data-ai-decision-canvas="true"]')).toBeVisible();
    await expect(page.locator('[data-ai-review-evidence="true"]')).toHaveCount(0);
    await page.locator('[data-ai-open-review="true"]').click();
    await expect(page.locator('[data-ai-review-evidence="true"]')).toHaveCount(1);
    await expect(page.locator('[data-ai-review-evidence="true"]')).toBeVisible();
  });

  test("mobile drills history to decision canvas and Arabic remains semantically contained", async ({
    page,
    context,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 640, height: 768 });
    await expect(page.locator('[data-ai-decision-workspace="true"]')).toHaveAttribute(
      "data-ai-layout",
      "mobile",
    );
    await expect(page.locator('[data-ai-work-history="true"]')).toBeVisible();
    await expect(page.locator('[data-ai-decision-canvas="true"]')).toHaveCount(0);

    await page.locator("[data-ai-session]").first().click();
    await expect(page.locator('[data-ai-decision-canvas="true"]')).toBeVisible();
    await expect(page.locator('[data-ai-work-history="true"]')).toHaveCount(0);
    await page.getByRole("button", { name: "Retour aux sessions" }).click();
    await expect(page.locator('[data-ai-work-history="true"]')).toBeVisible();

    await context.addCookies([
      {
        name: "sahelflow-locale",
        value: "ar",
        url: baseURL ?? "http://localhost:3000",
      },
    ]);
    await page.goto("/agents", { waitUntil: "domcontentloaded" });
    await waitForHydration(page);
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator('[data-ai-decision-workspace="true"]')).toBeVisible();
    await expect(page.locator('[data-ai-work-history="true"]')).toBeVisible();

    const geometry = await page.evaluate(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
    }));
    expect(geometry.document).toBeLessThanOrEqual(geometry.viewport + 1);
    expect(geometry.body).toBeLessThanOrEqual(geometry.viewport + 1);

    await page.locator("[data-ai-session]").first().click();
    await expect(page.locator('[data-ai-decision-canvas="true"]')).toBeVisible();
    await page.getByRole("button", { name: "المراجعة والأدلة" }).click();
    await expect(page.locator('[data-ai-review-evidence="true"]')).toHaveCount(1);
    await expect(page.locator('[data-ai-review-evidence="true"]')).toBeVisible();
    await expect(page.locator('[data-ai-review-evidence="true"]')).toContainText(
      "المزود والخصوصية",
    );
  });
});
