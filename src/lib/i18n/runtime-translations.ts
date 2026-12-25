import type { Locale } from "@/lib/i18n";
import { getNavigationGroupsRuntimeTranslation } from "@/lib/i18n/navigation-groups-runtime";
import { getAiCanvasRuntimeTranslation } from "@/lib/i18n/ai-canvas-runtime";
import { getWhatsAppSendGuardRuntimeTranslation } from "@/lib/i18n/whatsapp-send-guard-runtime";
import { getHeldSendRuntimeTranslation } from "@/lib/i18n/held-send-runtime";
import { getOrdersPhoneHintRuntimeTranslation } from "@/lib/i18n/orders-phone-hint-runtime";
import { getShippingListRuntimeTranslation } from "@/lib/i18n/shipping-list-runtime";
import { getInboxHealthRuntimeTranslation } from "@/lib/i18n/inbox-health-runtime";
import { getInboxHealthViewRuntimeTranslation } from "@/lib/i18n/inbox-health-view-runtime";
import { getInboxRecoveryCheckRuntimeTranslation } from "@/lib/i18n/inbox-recovery-check-runtime";
import { getAiApprovalArgsRuntimeTranslation } from "@/lib/i18n/ai-approval-args-runtime";
import { getAiApprovalToolArgsRuntimeTranslation } from "@/lib/i18n/ai-approval-tool-args-runtime";
import { getHeldSendDiscardRuntimeTranslation } from "@/lib/i18n/held-send-discard-runtime";
import { getPhoneAppTestingRuntimeTranslation } from "@/lib/i18n/phone-app-testing-runtime";
import { getExtractionTruthRuntimeTranslation } from "@/lib/i18n/extraction-truth-runtime";
import { getPreUpdateBackupRuntimeTranslation } from "@/lib/i18n/pre-update-backup-runtime";
import { getStorefrontStudioStatesRuntimeTranslation } from "@/lib/i18n/storefront-studio-states-runtime";
import { getStorefrontPublicStatesRuntimeTranslation } from "@/lib/i18n/storefront-public-states-runtime";
import { getAnalyticsRuntimeTranslation } from "@/lib/i18n/analytics-runtime";
import { getAutomationRuntimeTranslation } from "@/lib/i18n/automation-runtime";
import { getCodRuntimeTranslation } from "@/lib/i18n/cod-runtime";
import { getDashboardStatesRuntimeTranslation } from "@/lib/i18n/dashboard-states-runtime";
import { getMoneyNamesRuntimeTranslation } from "@/lib/i18n/money-names-runtime";
import { getOrdersRowLabelsRuntimeTranslation } from "@/lib/i18n/orders-row-labels-runtime";
import { getNumbersLabelsRuntimeTranslation } from "@/lib/i18n/numbers-labels-runtime";
import { getRuntimeHealthRuntimeTranslation } from "@/lib/i18n/runtime-health-runtime";
import { getAiQuotaRuntimeTranslation } from "@/lib/i18n/ai-quota-runtime";
import { getCommerceRuntimeTranslation } from "@/lib/i18n/commerce-runtime";
import { getConfirmationQueueRuntimeTranslation } from "@/lib/i18n/confirmation-runtime";
import { getDataTableRuntimeTranslation } from "@/lib/i18n/data-table-runtime";
import { getCustomersProductsStatesRuntimeTranslation } from "@/lib/i18n/customers-products-states-runtime";
import { getCustomersProductsDetailRuntimeTranslation } from "@/lib/i18n/customers-products-detail-runtime";
import { getDeliveriesRuntimeTranslation } from "@/lib/i18n/deliveries-runtime";
import { getOrdersDetailRuntimeTranslation } from "@/lib/i18n/orders-detail-runtime";
import { getOrdersStatesRuntimeTranslation } from "@/lib/i18n/orders-states-runtime";
import { getDeliveryReconcileRuntimeTranslation } from "@/lib/i18n/delivery-reconcile-runtime";
import { getEntityDetailRuntimeTranslation } from "@/lib/i18n/entity-detail-runtime";
import { getInboxListRuntimeTranslation } from "@/lib/i18n/inbox-list-runtime";
import { getInboxSampleRuntimeTranslation } from "@/lib/i18n/inbox-sample-runtime";
import { getInboxLivenessRuntimeTranslation } from "@/lib/i18n/inbox-liveness-runtime";
import { getInboxThreadStatesRuntimeTranslation } from "@/lib/i18n/inbox-thread-states-runtime";
import { getInboxOrderStatusRuntimeTranslation } from "@/lib/i18n/inbox-order-status-runtime";
import { getInboxVoiceNoteRuntimeTranslation } from "@/lib/i18n/inbox-voice-note-runtime";
import { getLicenseLockoutRuntimeTranslation } from "@/lib/i18n/license-lockout-runtime";
import { getNotificationsRuntimeTranslation } from "@/lib/i18n/notifications-runtime";
import { getOnboardingRuntimeTranslation } from "@/lib/i18n/onboarding-runtime";
import { getFirstRunStatesRuntimeTranslation } from "@/lib/i18n/first-run-states-runtime";
import { getOrderActionsRuntimeTranslation } from "@/lib/i18n/order-actions-runtime";
import { getOrderFormRuntimeTranslation } from "@/lib/i18n/order-form-runtime";
import { getOrderLifecycleRuntimeTranslation } from "@/lib/i18n/order-lifecycle-runtime";
import { getOrdersWorkspaceTranslation } from "@/lib/i18n/orders-workspace";
import { getPhase5RuntimeTranslation } from "@/lib/i18n/phase5-runtime";
import { getPhonePairingRuntimeTranslation } from "@/lib/i18n/phone-pairing-runtime";
import { getPluralsRuntimeTranslation } from "@/lib/i18n/plurals-runtime";
import { getSecurityRuntimeTranslation } from "@/lib/i18n/security-runtime";
import { getSettingsPanelsStatesRuntimeTranslation } from "@/lib/i18n/settings-panels-states-runtime";
import { getStorefrontRuntimeTranslation } from "@/lib/i18n/storefront-runtime";
import { getWhatsAppRecoveryTranslation } from "@/lib/i18n/whatsapp-recovery";
import { getWorkspacesRuntimeTranslation } from "@/lib/i18n/workspaces-runtime";
import { getNotificationEventsRuntimeTranslation } from "@/lib/i18n/notification-events-runtime";
import { getStorefrontPhotosRuntimeTranslation } from "@/lib/i18n/storefront-photos-runtime";
import { getStorefrontLegalRuntimeTranslation } from "@/lib/i18n/storefront-legal-runtime";
import { getStorefrontTrackingRuntimeTranslation } from "@/lib/i18n/storefront-tracking-runtime";

const SHARED_RUNTIME_COPY = {
  en: {
    "common.timeline": "Timeline",
    "common.loading": "Loading",
    "common.breadcrumb": "Breadcrumb",
    "common.backToConversations": "Back to conversations",
    "common.stock": "stock",
    "ai.chatMessages": "AI chat messages",
    "charts.areaTrend": "Area trend chart",
    "charts.composedTrend": "Composed trend chart",
    "charts.donut": "Donut chart",
    "charts.horizontalBar": "Horizontal bar chart",
    "charts.lineTrend": "Line trend chart",
    "charts.radialGauge": "Radial gauge",
    "inbox.subtitle": "Customer conversations and WhatsApp messaging",
    "nav.storefrontBuilder": "Storefront Builder",
    "topbar.defaultShopName": "My store",
    "onboarding.businessNameExample": "My Shop",
    "onboarding.wilayaExample": "Algiers",
    "onboarding.productNameExample": "Test Product",
    "products.nameExample": "Organic cotton T-shirt",
    "storefront.addressExample": "Algiers, Algeria",
    "settings.appearance.colorStyle": "Color style",
    "settings.appearance.colorStyleHint": "Choose one coordinated accent family. Status and business meaning colors stay semantic.",
    "settings.appearance.densityHintGlobal": "Adjusts workspace spacing and control density across SahelFlow.",
    "settings.appearance.preset.sahel": "Sahel",
    "settings.appearance.preset.atlas": "Atlas",
    "settings.appearance.preset.oasis": "Oasis",
    "settings.appearance.preset.dune": "Dune",
    "settings.appearance.preset.sky": "Sky",
    "settings.appearance.preset.ruby": "Ruby",
    "settings.appearance.preset.slate": "Slate",
    "settings.appearance.navigationTitle": "Navigation order",
    "settings.appearance.navigationHint": "Arrange the main work areas to match how you run your day. Child workflows stay attached to their parent area.",
    "settings.appearance.navigationReset": "Reset order",
    "settings.appearance.navigationMoveUp": "Move {{name}} up",
    "settings.appearance.navigationMoveDown": "Move {{name}} down",
  },
  fr: {
    "common.timeline": "Chronologie",
    "common.loading": "Chargement",
    "common.breadcrumb": "Fil d’Ariane",
    "common.backToConversations": "Retour aux conversations",
    "common.stock": "stock",
    "ai.chatMessages": "Messages de discussion IA",
    "charts.areaTrend": "Graphique de tendance en aires",
    "charts.composedTrend": "Graphique de tendance combiné",
    "charts.donut": "Graphique en anneau",
    "charts.horizontalBar": "Graphique à barres horizontales",
    "charts.lineTrend": "Graphique de tendance linéaire",
    "charts.radialGauge": "Jauge radiale",
    "inbox.subtitle": "Conversations clients et messagerie WhatsApp",
    "nav.storefrontBuilder": "Créateur de boutique",
    "topbar.defaultShopName": "Ma boutique",
    "onboarding.businessNameExample": "Ma boutique",
    "onboarding.wilayaExample": "Alger",
    "onboarding.productNameExample": "Produit test",
    "products.nameExample": "T-shirt en coton bio",
    "storefront.addressExample": "Alger, Algérie",
    "settings.appearance.colorStyle": "Style de couleur",
    "settings.appearance.colorStyleHint": "Choisissez une famille d’accent coordonnée. Les couleurs d’état et de sens métier restent sémantiques.",
    "settings.appearance.densityHintGlobal": "Ajuste l’espacement des espaces de travail et la densité des contrôles dans SahelFlow.",
    "settings.appearance.preset.sahel": "Sahel",
    "settings.appearance.preset.atlas": "Atlas",
    "settings.appearance.preset.oasis": "Oasis",
    "settings.appearance.preset.dune": "Dune",
    "settings.appearance.preset.sky": "Ciel",
    "settings.appearance.preset.ruby": "Rubis",
    "settings.appearance.preset.slate": "Ardoise",
    "settings.appearance.navigationTitle": "Ordre de navigation",
    "settings.appearance.navigationHint": "Organisez les espaces de travail principaux selon votre journée. Les sous-flux restent attachés à leur espace parent.",
    "settings.appearance.navigationReset": "Réinitialiser l’ordre",
    "settings.appearance.navigationMoveUp": "Monter {{name}}",
    "settings.appearance.navigationMoveDown": "Descendre {{name}}",
  },
  ar: {
    "common.timeline": "الخط الزمني",
    "common.loading": "جارٍ التحميل",
    "common.breadcrumb": "مسار التنقل",
    "common.backToConversations": "العودة إلى المحادثات",
    "common.stock": "المخزون",
    "ai.chatMessages": "رسائل محادثة الذكاء الاصطناعي",
    "charts.areaTrend": "مخطط اتجاه مساحي",
    "charts.composedTrend": "مخطط اتجاه مركب",
    "charts.donut": "مخطط حلقي",
    "charts.horizontalBar": "مخطط أعمدة أفقي",
    "charts.lineTrend": "مخطط اتجاه خطي",
    "charts.radialGauge": "مقياس شعاعي",
    "inbox.subtitle": "محادثات العملاء والمراسلة عبر واتساب",
    "nav.storefrontBuilder": "منشئ المتجر",
    "topbar.defaultShopName": "متجري",
    "onboarding.businessNameExample": "متجري",
    "onboarding.wilayaExample": "الجزائر",
    "onboarding.productNameExample": "منتج تجريبي",
    "products.nameExample": "قميص قطني عضوي",
    "storefront.addressExample": "الجزائر، الجزائر",
    "settings.appearance.colorStyle": "نمط الألوان",
    "settings.appearance.colorStyleHint": "اختر عائلة ألوان متناسقة. تبقى ألوان الحالات والمعاني التجارية دلالية وثابتة.",
    "settings.appearance.densityHintGlobal": "يضبط تباعد مساحات العمل وكثافة عناصر التحكم في SahelFlow.",
    "settings.appearance.preset.sahel": "الساحل",
    "settings.appearance.preset.atlas": "الأطلس",
    "settings.appearance.preset.oasis": "الواحة",
    "settings.appearance.preset.dune": "الكثبان",
    "settings.appearance.preset.sky": "السماء",
    "settings.appearance.preset.ruby": "الياقوت",
    "settings.appearance.preset.slate": "الصخر",
    "settings.appearance.navigationTitle": "ترتيب التنقل",
    "settings.appearance.navigationHint": "رتّب مساحات العمل الرئيسية بما يناسب يومك. تبقى المسارات الفرعية مرتبطة بمساحتها الرئيسية.",
    "settings.appearance.navigationReset": "إعادة الترتيب الافتراضي",
    "settings.appearance.navigationMoveUp": "نقل {{name}} للأعلى",
    "settings.appearance.navigationMoveDown": "نقل {{name}} للأسفل",
  },
} as const satisfies Record<Locale, Record<string, string>>;

/**
 * Shared fallback translation authority for copy that is generated or owned by
 * runtime subsystems rather than the static locale JSON bundle.
 *
 * Both server and client translators must call this resolver so a key cannot be
 * translated in a hydrated client while leaking its dotted identifier from a
 * Server Component render.
 */
export function getRuntimeTranslation(
  locale: Locale,
  key: string,
): string | undefined {
  return (
    (SHARED_RUNTIME_COPY[locale] as Readonly<Record<string, string>>)[key] ??
    getNavigationGroupsRuntimeTranslation(locale, key) ??
    getAiCanvasRuntimeTranslation(locale, key) ??
    getWhatsAppSendGuardRuntimeTranslation(locale, key) ??
    getHeldSendRuntimeTranslation(locale, key) ??
    getOrdersPhoneHintRuntimeTranslation(locale, key) ??
    getShippingListRuntimeTranslation(locale, key) ??
    getAiApprovalArgsRuntimeTranslation(locale, key) ??
    getAiApprovalToolArgsRuntimeTranslation(locale, key) ??
    getHeldSendDiscardRuntimeTranslation(locale, key) ??
    getPhoneAppTestingRuntimeTranslation(locale, key) ??
    getInboxHealthRuntimeTranslation(locale, key) ??
    getInboxHealthViewRuntimeTranslation(locale, key) ??
    getInboxRecoveryCheckRuntimeTranslation(locale, key) ??
    getExtractionTruthRuntimeTranslation(locale, key) ??
    getPreUpdateBackupRuntimeTranslation(locale, key) ??
    getStorefrontStudioStatesRuntimeTranslation(locale, key) ??
    getStorefrontPublicStatesRuntimeTranslation(locale, key) ??
    getAnalyticsRuntimeTranslation(locale, key) ??
    getAutomationRuntimeTranslation(locale, key) ??
    getCodRuntimeTranslation(locale, key) ??
    getCommerceRuntimeTranslation(locale, key) ??
    getConfirmationQueueRuntimeTranslation(locale, key) ??
    getDashboardStatesRuntimeTranslation(locale, key) ??
    getMoneyNamesRuntimeTranslation(locale, key) ??
    getOrdersRowLabelsRuntimeTranslation(locale, key) ??
    getNumbersLabelsRuntimeTranslation(locale, key) ??
    getRuntimeHealthRuntimeTranslation(locale, key) ??
    getAiQuotaRuntimeTranslation(locale, key) ??
    getDataTableRuntimeTranslation(locale, key) ??
    getCustomersProductsStatesRuntimeTranslation(locale, key) ??
    getDeliveriesRuntimeTranslation(locale, key) ??
    getDeliveryReconcileRuntimeTranslation(locale, key) ??
    getEntityDetailRuntimeTranslation(locale, key) ??
    getInboxListRuntimeTranslation(locale, key) ??
    getInboxSampleRuntimeTranslation(locale, key) ??
    getInboxLivenessRuntimeTranslation(locale, key) ??
    getInboxThreadStatesRuntimeTranslation(locale, key) ??
    getInboxOrderStatusRuntimeTranslation(locale, key) ??
    getInboxVoiceNoteRuntimeTranslation(locale, key) ??
    getLicenseLockoutRuntimeTranslation(locale, key) ??
    getNotificationsRuntimeTranslation(locale, key) ??
    getNotificationEventsRuntimeTranslation(locale, key) ??
    getOnboardingRuntimeTranslation(locale, key) ??
    getOrderActionsRuntimeTranslation(locale, key) ??
    getOrderFormRuntimeTranslation(locale, key) ??
    getOrderLifecycleRuntimeTranslation(locale, key) ??
    getOrdersStatesRuntimeTranslation(locale, key) ??
    getOrdersDetailRuntimeTranslation(locale, key) ??
    getCustomersProductsDetailRuntimeTranslation(locale, key) ??
    getOrdersWorkspaceTranslation(locale, key) ??
    getFirstRunStatesRuntimeTranslation(locale, key) ??
    getPhase5RuntimeTranslation(locale, key) ??
    getPhonePairingRuntimeTranslation(locale, key) ??
    getSecurityRuntimeTranslation(locale, key) ??
    getSettingsPanelsStatesRuntimeTranslation(locale, key) ??
    getStorefrontRuntimeTranslation(locale, key) ??
    getWhatsAppRecoveryTranslation(locale, key) ??
    getWorkspacesRuntimeTranslation(locale, key) ??
    getStorefrontPhotosRuntimeTranslation(locale, key) ??
    getStorefrontLegalRuntimeTranslation(locale, key) ??
    getStorefrontTrackingRuntimeTranslation(locale, key) ??
    // R5-a plural-agreement dictionary — last in the chain so every existing
    // dictionary keeps precedence for its own keys; only plural-suffixed
    // `${key}_${rule}` lookups (which no other dictionary defines) resolve here.
    getPluralsRuntimeTranslation(locale, key)
  );
}
