"use client";

import type { ReactNode } from "react";
import {
  Bot,
  CircleUserRound,
  DatabaseBackup,
  KeyRound,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
  type LucideIcon,
} from "lucide-react";

import { ProfileEditor } from "@/components/profile/profile-editor";
import { MemberAccountPanel } from "@/components/settings/member-account-panel";
import { AiApprovalNote } from "@/components/settings/ai-approval-note";
import { AiKeyPanel } from "@/components/settings/ai-key-panel";
import { ChatGptPlanCard } from "@/components/settings/chatgpt-plan-card";
import { AiProviderOrderCard } from "@/components/settings/ai-provider-order-card";
import { GeminiRuntimePanel } from "@/components/settings/gemini-runtime-panel";
import { AppearancePanel } from "@/components/settings/appearance-panel";
import { BackupRestorePanel } from "@/components/settings/backup-restore-panel";
import { ChangePinPanel } from "@/components/settings/change-pin-panel";
import { CollaborationAdminPanel } from "@/components/settings/collaboration-admin-panel";
import { CommerceIntegrationsPanel } from "@/components/settings/commerce-integrations-panel";
import { CommerceSyncRecoveryPanel } from "@/components/settings/commerce-sync-recovery-panel";
import { AutoPullPanel } from "@/components/settings/auto-pull-panel";
import { GoogleSheetsBridgePanel } from "@/components/settings/google-sheets-bridge-panel";
import { DailyReportPanel } from "@/components/settings/daily-report-panel";
import { DangerZonePanel } from "@/components/settings/danger-zone-panel";
import { DeliveryCredentialsPanel } from "@/components/settings/delivery-credentials-panel";
import { DemoDataPanel } from "@/components/settings/demo-data-panel";
import { LicensePanel } from "@/components/settings/license-panel";
import { PhonePairingCard } from "@/components/settings/phone-pairing-card";
import { PHONE_PAIRING_AVAILABLE } from "@/lib/connected-platform/pairing-link";
import { MetaPixelPanel } from "@/components/settings/meta-pixel-panel";
import { AdCapiPanel, SahelShieldPanel } from "@/components/settings/ad-capi-and-shield-panels";
import { WhatsAppCloudPanel } from "@/components/settings/whatsapp-cloud-panel";
import { PhoneReputationPanel } from "@/components/settings/phone-reputation-panel";
import { SecurityAuthorityPanel } from "@/components/settings/security-authority-panel";
import { SettingsAdvancedDisclosure } from "@/components/settings/settings-advanced-disclosure";
import { ShopsPanel } from "@/components/settings/shops-panel";
import { TeamAccessAuthorityPanel } from "@/components/settings/team-access-authority-panel";
import type {
  SettingsAnchorId,
  SettingsPageId,
  SettingsSectionId,
  SettingsWorkspaceAccess,
} from "@/components/settings/settings-ia";
import type { SettingsWorkspaceCopyKey } from "@/lib/i18n/settings-workspace";

export {
  LEGACY_SETTINGS_TAB_ALIASES,
  resolveSettingsAlias,
  resolveSettingsTarget,
  SETTINGS_PAGE_IDS,
  SETTINGS_SECTIONS,
  settingsPageMatches,
} from "@/components/settings/settings-ia";
export type {
  SettingsAnchorId,
  SettingsPageId,
  SettingsResolvedTarget,
  SettingsSectionId,
  SettingsWorkspaceAccess,
  SettingsWorkspaceGroup,
} from "@/components/settings/settings-ia";

/**
 * The 8 consolidated Settings chapters, grouped Account → Shop → Connections →
 * Data. Every chapter reuses the underlying panels that own API calls,
 * re-authentication and RBAC guards, while wrapping each logical section in a
 * stable anchor so legacy `?tab=` and `?group=` deep links land directly on
 * the requested section.
 */

export interface SettingsRenderContext {
  access: SettingsWorkspaceAccess;
  integrations: Array<{ platform: string; status: string }>;
}

export interface SettingsPage {
  id: SettingsPageId;
  section: SettingsSectionId;
  icon: LucideIcon;
  label: SettingsWorkspaceCopyKey;
  description: SettingsWorkspaceCopyKey;
  /** Extra search terms (the label and description are always searched). */
  keywords: string;
  /** Tone of the page — "danger" frames destructive controls. */
  tone?: "danger";
  /**
   * The page shows one panel whose opening card header only restates the
   * page title: inside Settings the page header is the one title.
   */
  leadless?: true;
  visible: (access: SettingsWorkspaceAccess) => boolean;
  render: (context: SettingsRenderContext) => ReactNode;
}

function SettingsAnchorSection({
  anchor,
  children,
}: {
  anchor: SettingsAnchorId;
  children: ReactNode;
}) {
  return (
    <div
      id={`settings-anchor-${anchor}`}
      data-settings-anchor={anchor}
      className="space-y-6"
    >
      {children}
    </div>
  );
}

export const SETTINGS_PAGES: readonly SettingsPage[] = [
  {
    id: "account-appearance",
    section: "account",
    icon: CircleUserRound,
    label: "chapterAccountAppearance",
    description: "chapterAccountAppearanceDescription",
    keywords:
      "account compte حساب profile profil ملف name nom اسم photo avatar email phone téléphone هاتف appearance apparence مظهر theme thème سمة dark light sombre clair داكن فاتح color couleur لون density densité",
    visible: (access) => access.myAccount || access.profile || access.appearance,
    render: ({ access }) => (
      <>
        {access.myAccount ? (
          <SettingsAnchorSection anchor="account">
            <MemberAccountPanel />
          </SettingsAnchorSection>
        ) : null}
        {access.profile ? (
          <SettingsAnchorSection anchor="profile">
            <ProfileEditor canManage={access.profileManage} />
          </SettingsAnchorSection>
        ) : null}
        {access.appearance ? (
          <SettingsAnchorSection anchor="appearance">
            <AppearancePanel />
          </SettingsAnchorSection>
        ) : null}
      </>
    ),
  },
  {
    id: "security-team",
    section: "account",
    icon: ShieldCheck,
    label: "chapterSecurityTeam",
    description: "chapterSecurityTeamDescription",
    keywords:
      "security sécurité أمان pin code sessions session جلسة password mot de passe كلمة lock verrou team équipe فريق member membre عضو role rôle دور permission access accès",
    visible: (access) => access.security || access.changePin || access.team,
    render: ({ access }) => (
      <>
        {access.security || access.changePin ? (
          <SettingsAnchorSection anchor="security">
            {access.security ? <SecurityAuthorityPanel /> : null}
            {access.changePin ? <ChangePinPanel /> : null}
          </SettingsAnchorSection>
        ) : null}
        {access.team ? (
          <SettingsAnchorSection anchor="team">
            <TeamAccessAuthorityPanel />
            <CollaborationAdminPanel />
          </SettingsAnchorSection>
        ) : null}
      </>
    ),
  },
  {
    id: "store-reports",
    section: "shop",
    icon: Store,
    label: "chapterStoreReports",
    description: "chapterStoreReportsDescription",
    keywords:
      "shop shops boutique متجر متاجر archive rename renommer delete supprimer report rapport تقرير daily quotidien يومي whatsapp summary résumé phone téléphone هاتف reputation réputation سمعة shield risk risque fraud fraude",
    visible: (access) => access.shopsManage || access.reports || access.phone,
    render: ({ access }) => (
      <>
        {access.shopsManage ? (
          <SettingsAnchorSection anchor="shops">
            <ShopsPanel />
          </SettingsAnchorSection>
        ) : null}
        {access.reports ? (
          <SettingsAnchorSection anchor="daily-reports">
            <DailyReportPanel />
          </SettingsAnchorSection>
        ) : null}
        {access.phone ? (
          <SettingsAnchorSection anchor="phone-reputation">
            <PhoneReputationPanel canManage={access.phoneManage} />
            <SahelShieldPanel canManage={access.phoneManage} />
          </SettingsAnchorSection>
        ) : null}
      </>
    ),
  },
  {
    id: "license",
    leadless: true,
    section: "shop",
    icon: KeyRound,
    label: "chapterLicense",
    description: "chapterLicenseDescription",
    keywords: "license licence ترخيص plan offre خطة activation offline pairing",
    visible: (access) => access.license,
    render: () => (
      <>
        <LicensePanel />
        {PHONE_PAIRING_AVAILABLE ? <PhonePairingCard /> : null}
      </>
    ),
  },
  {
    id: "delivery",
    leadless: true,
    section: "connections",
    icon: Truck,
    label: "chapterDelivery",
    description: "chapterDeliveryDescription",
    keywords:
      "delivery livraison توصيل yalidine zr express maystro courier transporteur توصيل شركات التوصيل api credentials identifiants tracking",
    visible: (access) => access.delivery,
    render: ({ access }) => (
      <>
        <DeliveryCredentialsPanel />
        <AutoPullPanel kind="courier" canManage={access.delivery} />
      </>
    ),
  },
  {
    id: "channels-tracking",
    section: "connections",
    icon: ShoppingBag,
    label: "chapterChannelsTracking",
    description: "chapterChannelsTrackingDescription",
    keywords:
      "commerce channels canaux قنوات البيع shopify woocommerce youcan google sheets feuille ورقة sync synchronisation مزامنة store meta facebook tiktok snapchat pixel capi conversions ads publicité إعلانات تتبع",
    visible: (access) =>
      access.commerceRead || access.commerceManage || access.metaPixelManage,
    render: ({ access, integrations }) => (
      <>
        {access.commerceRead || access.commerceManage ? (
          <SettingsAnchorSection anchor="commerce">
            <CommerceIntegrationsPanel
              integrations={integrations}
              canManage={access.commerceManage}
              canSync={access.commerceSync}
            />
            <AutoPullPanel kind="commerce" canManage={access.commerceManage} />
            <GoogleSheetsBridgePanel canManage={access.commerceManage} />
            {access.commerceManage ? <CommerceSyncRecoveryPanel /> : null}
          </SettingsAnchorSection>
        ) : null}
        {access.metaPixelManage ? (
          <SettingsAnchorSection anchor="meta-pixel">
            <MetaPixelPanel />
            <AdCapiPanel />
          </SettingsAnchorSection>
        ) : null}
      </>
    ),
  },
  {
    id: "ai-whatsapp",
    section: "connections",
    icon: Bot,
    label: "chapterAiWhatsapp",
    description: "chapterAiWhatsappDescription",
    keywords:
      "ai ia ذكاء اصطناعي gemini google groq chatgpt openai key clé مفتاح consent consentement موافقة agent model thinking modèle réflexion whatsapp واتساب baileys cloud api",
    visible: (access) =>
      access.aiKey || access.aiConsent || access.commerceRead || access.commerceManage,
    render: ({ access }) => (
      <>
        {access.aiKey || access.aiConsent ? (
          <SettingsAnchorSection anchor="ai">
            <div className="space-y-5">
              <AiApprovalNote />
              <AiKeyPanel
                provider="groq"
                canManageKey={access.aiKey}
                canManageConsent={access.aiConsent}
              />
              <AiKeyPanel
                canManageKey={access.aiKey}
                canManageConsent={access.aiConsent}
              />
              <SettingsAdvancedDisclosure
                titleAr="خيارات الذكاء الاصطناعي المتقدمة (الترتيب، النماذج و ChatGPT)"
                titleFr="Options IA avancées (ordre, modèles & ChatGPT)"
                titleEn="Advanced AI options (routing, models & ChatGPT)"
                subtitleAr="اختياري — الإعدادات الافتراضية مُهيأة تلقائياً لأسرع استجابة مجانية"
                subtitleFr="Optionnel — la configuration par défaut choisit automatiquement le modèle optimal"
                subtitleEn="Optional — default routing automatically picks the fastest free model"
              >
                <AiProviderOrderCard canManage={access.aiKey} />
                <GeminiRuntimePanel canManage={access.aiConsent || access.aiKey} />
                <ChatGptPlanCard canManage={access.aiKey} />
              </SettingsAdvancedDisclosure>
            </div>
          </SettingsAnchorSection>
        ) : null}
        {access.commerceRead || access.commerceManage ? (
          <SettingsAnchorSection anchor="whatsapp">
            <WhatsAppCloudPanel canManage={access.commerceManage} />
          </SettingsAnchorSection>
        ) : null}
      </>
    ),
  },
  {
    id: "backup-data",
    section: "data",
    icon: DatabaseBackup,
    label: "chapterBackupData",
    description: "chapterBackupDataDescription",
    keywords:
      "backup sauvegarde نسخ restore restaurer استعادة recovery demo démo تجريبي sample exemple danger export exporter تصدير reset réinitialiser إعادة delete supprimer json",
    visible: (access) =>
      access.backupRead ||
      access.backupCreate ||
      access.backupRestore ||
      access.demo ||
      access.dataExport ||
      access.dangerReset,
    render: ({ access }) => (
      <>
        {access.backupRead || access.backupCreate || access.backupRestore ? (
          <SettingsAnchorSection anchor="backup">
            <BackupRestorePanel
              canRead={access.backupRead}
              canCreate={access.backupCreate}
              canRestore={access.backupRestore}
            />
          </SettingsAnchorSection>
        ) : null}
        {access.demo ? (
          <SettingsAnchorSection anchor="demo">
            <DemoDataPanel />
          </SettingsAnchorSection>
        ) : null}
        {access.dataExport || access.dangerReset ? (
          <SettingsAnchorSection anchor="danger">
            <DangerZonePanel
              canExport={access.dataExport}
              canReset={access.dangerReset}
            />
          </SettingsAnchorSection>
        ) : null}
      </>
    ),
  },
];
