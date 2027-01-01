import { describe, expect, it } from "vitest";
import arTranslations from "../locales/ar.json";
import enTranslations from "../locales/en.json";
import frTranslations from "../locales/fr.json";
import { getAiWorkspaceCopy } from "../ai-workspace";
import { getAutoPullCopy } from "../auto-pull";
import { getInboxWorkspaceCopy } from "../inbox-workspace";
import { getAutomationWorkspaceCopy } from "../automation-workspace";
import { getOrdersWorkspaceTranslation } from "../orders-workspace";
import { getRuntimeTranslation } from "../runtime-translations";
import { getSettingsWorkspaceCopy } from "../settings-workspace";

const ar = arTranslations as Record<string, string>;
const en = enTranslations as Record<string, string>;
const fr = frTranslations as Record<string, string>;

const PLACEHOLDER_REGEX = /\{\{[^}]+\}\}|\{[a-zA-Z0-9_]+\}/g;

function extractPlaceholders(value: string): string[] {
  return [...value.matchAll(PLACEHOLDER_REGEX)].map((match) => match[0]).sort();
}

const BUYER_FACING_ZABOUN_ALLOWLIST = new Set<string>([
  "storefront.studio.sellerSupport",
  "storefront.view.reviewsTitle",
]);

const FORBIDDEN_ARABIC_PATTERNS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: "git pull", pattern: /git pull/i },
  { label: "internal milestone (المرحلة الثالثة)", pattern: /المرحلة الثالثة/ },
  { label: "fail-open literal (فشل مفتوح)", pattern: /فشل مفتوح/ },
  { label: "sibling pages literal (الصفحات الشقيقة)", pattern: /الصفحات الشقيقة/ },
  { label: "Darija return slang (الروتور)", pattern: /الروتور/ },
  { label: "French Relance in Arabic", pattern: /\bRelance\b/i },
  { label: "broken Darija (بالزاف)", pattern: /بالزاف/ },
  { label: "broken Darija (انولي)", pattern: /انولي/ },
  { label: "transliterated domicile (ادوميسيل)", pattern: /ادوميسيل/ },
  { label: "transliterated stop-desk (ستوب ديسك)", pattern: /ستوب ديسك/ },
  { label: "raw Stop desk in Arabic", pattern: /Stop\s*desk/i },
  { label: "legacy shipping slip (بون التوصيل)", pattern: /بون التوصيل/ },
  { label: "legacy delivery receipt (وصل التسليم)", pattern: /وصل التسليم/ },
  { label: "transliterated brand (ساهل فلو)", pattern: /ساهل فلو/ },
  { label: "inconsistent COD phrasing (الدفع عند التوصيل)", pattern: /الدفع عند التوصيل/ },
  { label: "raw COD acronym in Arabic copy", pattern: /\bCOD\b/i },
  { label: "cron/crontab dev jargon", pattern: /x-cron-secret|crontab|CRON_SECRET/i },
  { label: "HTTP header dev jargon (x-request-id)", pattern: /x-request-id/i },
  { label: "raw status code (rate_limited)", pattern: /rate_limited/ },
  { label: "regex dev jargon", pattern: /\bregex\b/i },
  { label: "webhook dev jargon", pattern: /\bwebhook/i },
  { label: "awkward literal (على المحك)", pattern: /على المحك/ },
  { label: "awkward literal (حفظ التكوين)", pattern: /حفظ التكوين/ },
  { label: "robotic status CTA (وضع علامة قيد الانتظار)", pattern: /وضع علامة قيد الانتظار/ },
  { label: "feminine packed status (مجهّزة)", pattern: /مجهّزة/ },
  { label: "awkward trust label (دعم البائع)", pattern: /دعم البائع/ },
  { label: "retired order noun (طلبية/طلبيات)", pattern: /طلبية|طلبيات|طلبيتك|طلبيته|طلبيتين/ },
  { label: "hardcoded LTR arrow (→) in Arabic prose", pattern: /→/ },
];

describe("Arabic commercial copy constitution & locale parity", () => {
  it("maintains 100% key parity and non-empty strings across ar, fr, and en", () => {
    const enKeys = Object.keys(en).sort();
    const frKeys = Object.keys(fr).sort();
    const arKeys = Object.keys(ar).sort();

    expect(frKeys).toEqual(enKeys);
    expect(arKeys).toEqual(enKeys);

    for (const key of enKeys) {
      expect((en[key] ?? "").trim().length, `en.${key} must not be empty`).toBeGreaterThan(0);
      expect((fr[key] ?? "").trim().length, `fr.${key} must not be empty`).toBeGreaterThan(0);
      expect((ar[key] ?? "").trim().length, `ar.${key} must not be empty`).toBeGreaterThan(0);
    }
  });

  it("preserves interpolation placeholder parity across ar, fr, and en", () => {
    const mismatches: string[] = [];

    for (const key of Object.keys(en)) {
      const enVars = extractPlaceholders(en[key] ?? "");
      const frVars = extractPlaceholders(fr[key] ?? "");
      const arVars = extractPlaceholders(ar[key] ?? "");

      if (frVars.join(",") !== enVars.join(",")) {
        mismatches.push(`fr.${key}: [${frVars.join(",")}] vs en [${enVars.join(",")}]`);
      }

      const isArabicSingularOrDual = key.endsWith("_one") || key.endsWith("_two");
      const allowedSingularOmission =
        isArabicSingularOrDual &&
        arVars.length === 0 &&
        enVars.length === 1 &&
        enVars[0] === "{{count}}";

      if (!allowedSingularOmission && arVars.join(",") !== enVars.join(",")) {
        mismatches.push(`ar.${key}: [${arVars.join(",")}] vs en [${enVars.join(",")}]`);
      }
    }

    expect(mismatches).toEqual([]);
  });

  it("forbids engineering jargon, Darija, and retired terminology in ar.json", () => {
    const violations: string[] = [];

    for (const [key, value] of Object.entries(ar)) {
      for (const { label, pattern } of FORBIDDEN_ARABIC_PATTERNS) {
        if (pattern.test(value)) {
          violations.push(`${key} matched forbidden [${label}]: ${value}`);
        }
      }

      if (!BUYER_FACING_ZABOUN_ALLOWLIST.has(key) && /زبون|زبائن/.test(value)) {
        violations.push(`${key} uses retired merchant term (زبون/زبائن): ${value}`);
      }

      if (
        (key.startsWith("products.") || key.startsWith("storefront.") || key.startsWith("storefronts.")) &&
        /متغير/.test(value)
      ) {
        violations.push(`${key} uses mathematical variant term (متغير): ${value}`);
      }
    }

    expect(violations).toEqual([]);
  });

  it("enforces canonical commercial Arabic vocabulary across static and runtime catalogs", () => {
    expect(ar["nav.orders"]).toBe("الطلبات");
    expect(ar["nav.customers"]).toBe("العملاء");
    expect(ar["nav.codReconciliation"]).toBe("تسوية التحصيل");
    expect(ar["auth.login"]).toBe("تسجيل الدخول");
    expect(ar["returns.status.requested"]).toBe("طلب جديد");
    expect(ar["risk.control"]).toBe("إعدادات الحماية");
    expect(ar["risk.assessment.score"]).toBe("المخاطرة");
    expect(ar["import.analyze"]).toBe("معاينة الملف");
    expect(ar["orders.action"]).toBe("إجراءات");
    expect(ar["deliveries.table.action"]).toBe("إجراءات");
    expect(ar["returns.table.action"]).toBe("إجراءات");
    expect(ar["confirmationQueue.col.action"]).toBe("إجراءات");
    expect(ar["orders.statusActions.packed"]).toBe("مجهّز");
    expect(ar["orders.statusActions.markPending"]).toBe("نقل إلى قيد الانتظار");
    expect(ar["products.variant"]).toBe("الخيار");
    expect(ar["storefront.studio.sellerSupport"]).toBe("خدمة الزبائن");
    expect(ar["confirmationQueue.description"]).toContain("\u206625–35%\u2069");

    // Workspace & runtime catalogs
    expect(getSettingsWorkspaceCopy("ar", "sectionConnections")).toBe("الربط والتكاملات");
    expect(getSettingsWorkspaceCopy("ar", "pageMetaPixel")).toBe("البكسل والتتبع الإعلاني");
    expect(getSettingsWorkspaceCopy("ar", "demoData.journeyTitle")).not.toContain("القصة الرئيسية");
    expect(getSettingsWorkspaceCopy("ar", "pageAiDescription")).toContain("Groq");
    expect(getSettingsWorkspaceCopy("ar", "pageAiDescription")).toContain("ChatGPT");

    expect(getAutomationWorkspaceCopy("ar", "workspace.my")).toBe("قواعدي");
    expect(getAutomationWorkspaceCopy("ar", "workspace.subtitle")).toContain("SahelFlow");
    expect(getAutomationWorkspaceCopy("ar", "workspace.subtitle")).not.toContain("ساهل فلو");

    expect(getAiWorkspaceCopy("ar", "keyMissing")).toContain("Groq");
    expect(getOrdersWorkspaceTranslation("ar", "orders.workspace.decision.confirm")).toBe("تأكيد الطلب");

    expect(getRuntimeTranslation("ar", "inbox.list.assignee.mine")).toBe("محادثاتي");
    expect(getInboxWorkspaceCopy("ar", "queueMine")).toBe("محادثاتي");
    const autoPullAr = getAutoPullCopy("ar");
    for (const text of [
      autoPullAr.courier.title,
      autoPullAr.courier.description,
      autoPullAr.commerce.title,
      autoPullAr.commerce.description,
      autoPullAr.commerce.label,
      autoPullAr.commerce.onHint,
      autoPullAr.commerce.offHint,
    ]) {
      expect(text).not.toMatch(/طلبية|طلبيات/);
    }
    expect(autoPullAr.commerce.title).toBe("طلبات المتجر التلقائية");
    expect(getRuntimeTranslation("ar", "inbox.list.footer.loaded")).toBe("{{count}} محادثات");
    expect(getRuntimeTranslation("ar", "orders.slip.title")).toBe("بوليصة الشحن");
    expect(getRuntimeTranslation("ar", "onboarding.preview.title")).toContain("بوليصة الشحن");
  });
});
