import { describe, expect, it } from "vitest";
import {
  LEGACY_SETTINGS_TAB_ALIASES,
  resolveSettingsAlias,
  resolveSettingsTarget,
  SETTINGS_PAGE_IDS,
  settingsPageMatches,
} from "../settings-ia";

describe("Settings Wave 2 Phase 2C consolidation & legacy ?tab= alias resolver", () => {
  it("exposes exactly 8 canonical merchant chapters", () => {
    expect(SETTINGS_PAGE_IDS).toEqual([
      "account-appearance",
      "security-team",
      "store-reports",
      "license",
      "delivery",
      "channels-tracking",
      "ai-whatsapp",
      "backup-data",
    ]);
  });

  it("resolves every legacy ?tab= key to the right consolidated chapter and section anchor", () => {
    const expected: Record<string, { page: string; anchor: string }> = {
      account: { page: "account-appearance", anchor: "account" },
      profile: { page: "account-appearance", anchor: "profile" },
      appearance: { page: "account-appearance", anchor: "appearance" },
      security: { page: "security-team", anchor: "security" },
      team: { page: "security-team", anchor: "team" },
      shops: { page: "store-reports", anchor: "shops" },
      "daily-reports": { page: "store-reports", anchor: "daily-reports" },
      reports: { page: "store-reports", anchor: "daily-reports" },
      "phone-reputation": { page: "store-reports", anchor: "phone-reputation" },
      phone: { page: "store-reports", anchor: "phone-reputation" },
      license: { page: "license", anchor: "license" },
      delivery: { page: "delivery", anchor: "delivery" },
      commerce: { page: "channels-tracking", anchor: "commerce" },
      "meta-pixel": { page: "channels-tracking", anchor: "meta-pixel" },
      ai: { page: "ai-whatsapp", anchor: "ai" },
      whatsapp: { page: "ai-whatsapp", anchor: "whatsapp" },
      backup: { page: "backup-data", anchor: "backup" },
      demo: { page: "backup-data", anchor: "demo" },
      danger: { page: "backup-data", anchor: "danger" },
    };

    for (const [legacyKey, target] of Object.entries(expected)) {
      expect(LEGACY_SETTINGS_TAB_ALIASES[legacyKey]).toEqual(target);
      expect(resolveSettingsAlias(legacyKey)).toEqual(target);
      expect(resolveSettingsTarget(legacyKey)).toBe(target.page);
    }
  });

  it("resolves every legacy 6-domain ?group= value and normalizes casing/whitespace", () => {
    expect(resolveSettingsAlias("workspace")).toEqual({
      page: "account-appearance",
      anchor: "profile",
    });
    expect(resolveSettingsAlias("operations")).toEqual({
      page: "store-reports",
      anchor: "daily-reports",
    });
    expect(resolveSettingsAlias("connections")).toEqual({
      page: "channels-tracking",
      anchor: "commerce",
    });
    expect(resolveSettingsAlias("intelligence")).toEqual({
      page: "ai-whatsapp",
      anchor: "ai",
    });
    expect(resolveSettingsAlias("access")).toEqual({
      page: "security-team",
      anchor: "security",
    });
    expect(resolveSettingsAlias("data")).toEqual({
      page: "backup-data",
      anchor: "backup",
    });
    expect(resolveSettingsAlias("  META-PIXEL  ")).toEqual({
      page: "channels-tracking",
      anchor: "meta-pixel",
    });
  });

  it("resolves canonical chapter ids directly and ignores unknown keys", () => {
    expect(resolveSettingsAlias("account-appearance")).toEqual({
      page: "account-appearance",
    });
    expect(resolveSettingsAlias("ai-whatsapp")).toEqual({
      page: "ai-whatsapp",
    });
    expect(resolveSettingsAlias("license")).toEqual({
      page: "license",
      anchor: "license",
    });
    expect(resolveSettingsAlias("unknown-legacy-tab")).toBeUndefined();
    expect(resolveSettingsAlias("")).toBeUndefined();
    expect(resolveSettingsAlias(undefined)).toBeUndefined();
  });

  it("matches consolidated chapter keywords across Arabic, French and English", () => {
    const channels = {
      keywords:
        "commerce channels shopify woocommerce youcan meta tiktok snapchat pixel capi تتبع قنوات البيع",
    };
    expect(settingsPageMatches(channels, "Sales channels & tracking", "pixel")).toBe(true);
    expect(settingsPageMatches(channels, "قنوات البيع والتتبع", "تتبع")).toBe(true);
    expect(settingsPageMatches(channels, "Canaux de vente et suivi", "yalidine")).toBe(false);
  });
});
