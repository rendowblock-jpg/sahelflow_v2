import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

describe("Settings Class-AAA control-center contract", () => {
  it("routes Settings through focused pages grouped Account → Shop → Connections → Data", () => {
    const page = read("src/app/(dashboard)/settings/page.tsx");
    const workspace = read("src/components/settings/settings-workspace.tsx");
    const pages = read("src/components/settings/settings-pages.tsx");
    const ia = read("src/components/settings/settings-ia.ts");
    const surfaces = read(
      "src/components/settings/settings-control-center.module.css",
    );

    expect(page).toContain("SettingsWorkspace");
    expect(page).not.toContain("SettingsTabs");
    expect(workspace).toContain('data-settings-workspace="v2"');
    expect(workspace).toContain('data-settings-generation="class-aaa"');
    expect(workspace).toContain('data-settings-control-center="true"');
    expect(workspace).toContain(
      'data-settings-layout={mobile ? "mobile" : "desktop"}',
    );
    expect(workspace).not.toContain("data-settings-premium-shell");
    expect(workspace).not.toContain("text-[11px]");
    // Settings rebuild: one page per concern, grouped in four sections, with
    // a directory search; the legacy six domains still resolve for deep links.
    for (const section of ["account", "shop", "connections", "data"]) {
      expect(ia).toContain(`{ id: "${section}", label:`);
    }
    for (const id of [
      "account-appearance",
      "security-team",
      "store-reports",
      "license",
      "delivery",
      "channels-tracking",
      "ai-whatsapp",
      "backup-data",
    ]) {
      expect(pages).toContain(`id: "${id}",`);
    }
    expect(ia).toContain(`workspace: { page: "account-appearance", anchor: "profile" }`);
    expect(ia).toContain(`intelligence: { page: "ai-whatsapp", anchor: "ai" }`);
    expect(ia).toContain(`connections: { page: "channels-tracking", anchor: "commerce" }`);
    expect(workspace).toContain('data-settings-search="true"');
    expect(workspace).toContain("settingsPageMatches(");
    expect(pages).toContain("GeminiRuntimePanel");
    expect(read("src/components/settings/gemini-runtime-panel.tsx")).toContain(
      'role="radiogroup"',
    );
    expect(pages).toContain("AppearancePanel");
    expect(pages).toContain("SecurityAuthorityPanel");
    expect(pages).toContain("LicensePanel");
    expect(surfaces).toContain('> :global([data-slot="card"])');
    expect(surfaces).toContain("border-radius: 0");
    expect(surfaces).toContain("box-shadow: none");
    expect(
      existsSync(resolve(root, "src/components/settings/settings-tabs.tsx")),
    ).toBe(false);
    expect(
      existsSync(resolve(root, "src/components/settings/integrations-panel.tsx")),
    ).toBe(false);
  });

  it("keeps one persistent responsive subtree, a 250px desktop rail and active-element focus transfer", () => {
    const workspace = read("src/components/settings/settings-workspace.tsx");

    expect(workspace).toContain("useMobile()");
    expect(workspace).toContain('useState<"directory" | "detail">');
    expect(workspace).toContain("focusIntentRef");
    expect(workspace).toContain("detailRef");
    expect(workspace).toContain("backButtonRef");
    expect(workspace).toContain(
      'window.matchMedia("(max-width: 767px)")',
    );
    expect(workspace).toContain(
      'document.addEventListener("focusin", handleFocusIn, true)',
    );
    expect(workspace).toContain(
      'media.addEventListener("change", handleBreakpointChange)',
    );
    expect(workspace).toContain("const activeElement = document.activeElement;");
    expect(workspace).toContain(
      "directoryRef.current?.contains(activeElement)",
    );
    expect(workspace).toContain(
      "backButtonRef.current?.contains(activeElement)",
    );
    expect(workspace).toContain(
      'data-settings-mobile-pane={mobile ? mobilePane : undefined}',
    );
    expect(workspace).toContain('data-settings-directory="true"');
    expect(workspace).toContain('data-settings-domain-canvas="true"');
    expect(workspace).toContain('data-settings-detail-heading="true"');
    expect(workspace).toContain('focusIntentRef.current = "detail"');
    expect(workspace).toContain('focusIntentRef.current = "directory"');
    expect(workspace).toContain("detailHeadingRef.current?.focus()");
    expect(workspace).toContain("querySelector<HTMLButtonElement>");
    expect(workspace).toContain('aria-label={copy("backToSettings")}');
    expect(workspace).toContain('setMobilePane("detail")');
    expect(workspace).toContain(
      "md:grid-cols-[15.625rem_minmax(0,1fr)]",
    );
    expect(workspace).not.toContain("focusRegionRef");
    expect(workspace).not.toContain("breakpointReady");
    expect(workspace).not.toContain("committedMobile");
    expect(workspace).not.toContain("previousMobileRef");
    expect(workspace).not.toContain("setBreakpointReady");
    expect(workspace).not.toContain("setCommittedMobile");
    expect(workspace).not.toContain(
      'if (mobile) {\n    return (\n      <div\n        data-settings-workspace="v2"',
    );
  });

  it("keeps commerce status separate from delivery, WhatsApp and Gemini authority", () => {
    const commerce = read(
      "src/components/settings/commerce-integrations-panel.tsx",
    );
    expect(commerce).toContain('id: "youcan"');
    expect(commerce).toContain('id: "shopify"');
    expect(commerce).toContain('id: "woocommerce"');
    expect(commerce).not.toContain("Yalidine");
    expect(commerce).not.toContain("Maystro");
    expect(commerce).not.toContain("WhatsApp");
    expect(commerce).not.toContain("Gemini");
    expect(commerce).not.toContain("window.location.reload");
    expect(commerce).toContain("canManage");
    expect(commerce).toContain("canSync");
    expect(commerce).toContain("REAUTHENTICATION_REQUIRED");
  });

  it("keeps manual daily-report execution authenticated and cron authority server-only", () => {
    const route = read("src/app/api/reports/daily/route.ts");
    const panel = read("src/components/settings/daily-report-panel.tsx");
    expect(route).toContain('searchParams.get("trigger") === "manual"');
    expect(route).toContain('await requireAuth("settings.manage")');
    expect(route).toContain("verifyCronSecret");
    expect(route).toContain("env.cronSecret");
    expect(panel).toContain("/api/reports/daily?trigger=manual");
    expect(panel).toContain("data.skipped");
    expect(panel).not.toContain("publicCronSecret");
    expect(panel).not.toContain("NEXT_PUBLIC_CRON_SECRET");
  });

  it("does not turn unavailable authority into missing credentials or empty history", () => {
    const ai = read("src/components/settings/ai-key-panel.tsx");
    const delivery = read(
      "src/components/settings/delivery-credentials-panel.tsx",
    );
    const backup = read("src/components/settings/backup-restore-panel.tsx");
    const commerceRecovery = read(
      "src/components/settings/commerce-sync-recovery-panel.tsx",
    );
    const phone = read("src/components/settings/phone-reputation-panel.tsx");

    expect(ai).toContain('"verification-required"');
    expect(ai).toContain('"unavailable"');
    expect(ai).toContain("REAUTHENTICATION_REQUIRED");
    expect(delivery).toContain('"verification"');
    expect(delivery).toContain('"unavailable"');
    expect(delivery).toContain("REAUTHENTICATION_REQUIRED");
    expect(backup).toContain("loadError");
    expect(backup.indexOf("loadError ?")).toBeLessThan(
      backup.indexOf("backups.length === 0 ?"),
    );
    expect(commerceRecovery).toContain(
      'type LoadState = "loading" | "ready" | "error"',
    );
    expect(phone).toContain(
      'type LoadState = "loading" | "ready" | "error"',
    );
  });

  it("projects exact read, manage, sync, backup and destructive capabilities", () => {
    // The page and the intercepted Settings modal share ONE server authority
    // for what is offered; both must route through it.
    const page = read("src/lib/settings/workspace-access.ts");
    const fullPage = read("src/app/(dashboard)/settings/page.tsx");
    const modalPage = read("src/app/(dashboard)/@modal/(.)settings/page.tsx");
    expect(fullPage).toContain("resolveSettingsWorkspaceProps(params.group, params.tab)");
    expect(modalPage).toContain("resolveSettingsWorkspaceProps(params.group, params.tab)");
    // Every signed-in member opens Settings for their own account; each shop
    // surface is offered only to roles holding its action. The shop's owner
    // profile keeps its settings.read gate.
    expect(page).toContain("await requireTrustedActor()");
    expect(page).toContain('profile: can("settings.read")');
    expect(page).toContain("myAccount: teamMember");
    const workspace = read("src/components/settings/settings-workspace.tsx");
    expect(page).toContain('aiKey: can("integrations.manage")');
    expect(page).toContain('aiConsent: can("settings.manage")');
    expect(page).toContain('delivery: can("delivery.credentials.manage")');
    expect(page).toContain('commerceRead: can("integrations.read")');
    expect(page).toContain('commerceManage: can("integrations.manage")');
    expect(page).toContain("commerceSync: canAll([");
    expect(page).toContain('phone: can("risk.read")');
    expect(page).toContain('phoneManage: can("risk.manage")');
    expect(page).toContain('backupRead: can("backups.read")');
    expect(page).toContain('backupCreate: can("backups.create")');
    expect(page).toContain(
      'backupRestore: can("backups.restore") && can("approvals.approve")',
    );
    expect(page).toContain("dataExport: canAll([");
    expect(page).toContain(
      'dangerReset: can("settings.manage") && can("approvals.approve")',
    );
    const pages = read("src/components/settings/settings-pages.tsx");
    expect(workspace).toContain("page.visible(access)");
    expect(pages).toContain("canManageKey={access.aiKey}");
    expect(pages).toContain("canManageConsent={access.aiConsent}");
    expect(pages).toContain("canRead={access.backupRead}");
    expect(pages).toContain("canCreate={access.backupCreate}");
    expect(pages).toContain("canRestore={access.backupRestore}");
  });

  it("preserves the generic settings service as non-secret reserved-key authority", () => {
    const route = read("src/app/api/settings/route.ts");
    const service = read("src/lib/settings/index.ts");
    expect(route).toContain('requireAuth("settings.read")');
    expect(route).toContain('requireAuth("settings.manage")');
    expect(route).toContain("getAllSettings");
    expect(route).toContain("setSetting");
    expect(service).toContain("RESERVED_SETTING_KEY_PREFIXES");
    expect(service).toContain("SETTING_RESERVED_KEY");
    expect(service).toContain("For secret values");
  });

  it("keeps destructive reset on trusted approval, recent PIN and media-safe lifecycle erase authority", () => {
    const reset = read("src/app/api/settings/reset/route.ts");
    const mediaErase = read("src/lib/privacy/erase-with-media.ts");
    const panel = read("src/components/settings/danger-zone-panel.tsx");
    expect(reset).toContain('requireTrustedAction("settings.manage")');
    expect(reset).toContain(
      'assertTrustedAction(actorContext, "approvals.approve")',
    );
    expect(reset).toContain("requireRecentReauthentication");
    expect(reset).toContain('executeShopEraseWithMedia("business-reset")');
    expect(mediaErase).toContain("stageWhatsAppMediaErase");
    expect(mediaErase).toContain("receipt = await executeShopErase(mode)");
    expect(mediaErase).toContain("rollbackWhatsAppMediaErase(stage)");
    expect(mediaErase).toContain("commitWhatsAppMediaErase(stage)");
    expect(mediaErase.indexOf("stageWhatsAppMediaErase")).toBeLessThan(
      mediaErase.indexOf("receipt = await executeShopErase(mode)"),
    );
    expect(mediaErase.indexOf("receipt = await executeShopErase(mode)")).toBeLessThan(
      mediaErase.indexOf("commitWhatsAppMediaErase(stage)"),
    );
    expect(panel).toContain("REAUTHENTICATION_REQUIRED");
    // The PIN call moved into the shared client helper (F-0023); the panel must use it and the helper must own the endpoint.
    expect(panel).toContain("reauthenticateWithPin(pin)");
    expect(read("src/lib/auth/reauthenticate-client.ts")).toContain("/api/auth/reauthenticate");
    expect(panel).toContain('copy("ordersExport")');
    expect(panel).not.toContain('t("settings.dangerZone.exportAll")');
  });

  it("keeps backup list/create and destructive recovery permissions distinct", () => {
    const list = read("src/app/api/backup/list/route.ts");
    const create = read("src/app/api/backup/create/route.ts");
    const restore = read("src/app/api/backup/restore/route.ts");
    const kit = read("src/app/api/backup/recovery-kit/route.ts");
    const removal = read("src/app/api/backup/[filename]/route.ts");
    const panel = read("src/components/settings/backup-restore-panel.tsx");
    expect(list).toContain('requireAuth("backups.read")');
    expect(create).toContain('requireAuth("backups.create")');
    for (const source of [restore, kit, removal]) {
      expect(source).toContain('"backups.restore"');
      expect(source).toContain('"approvals.approve"');
      expect(source).toContain("requireRecentReauthentication");
    }
    expect(panel).toContain("canRead");
    expect(panel).toContain("canCreate");
    expect(panel).toContain("canRestore");
    expect(panel).toContain("verifyPinAndResume");
  });

  it("centralizes control-center copy in AR, FR and EN", () => {
    const copy = read("src/lib/i18n/settings-workspace.ts");
    expect(copy).toContain("en:");
    expect(copy).toContain("fr:");
    expect(copy).toContain("ar:");
    expect(copy).toContain('controlCenter: "Control center"');
    expect(copy).toContain('controlCenter: "Centre de contrôle"');
    expect(copy).toContain('controlCenter: "مركز التحكم"');
    expect(copy).toContain('backToSettings: "Back to settings"');
    expect(copy).toContain('backToSettings: "Retour aux paramètres"');
    expect(copy).toContain('backToSettings: "العودة إلى الإعدادات"');
    expect(copy).toContain("Access & security");
    expect(copy).toContain("Accès et sécurité");
    expect(copy).toContain("الوصول والأمان");
  });
});
