/**
 * The Settings information architecture as plain data — shared by the client
 * workspace and the server resolver (`lib/settings/workspace-access.ts`), so
 * it carries no JSX and no "use client".
 *
 * Wave 2 Phase 2C consolidated the former 15 cramped Settings tabs into 8 calm
 * merchant chapters grouped Account → Shop → Connections → Data, while keeping
 * zero-breakage resolution for every legacy `?tab=` and `?group=` deep link.
 */

import type { SettingsWorkspaceCopyKey } from "@/lib/i18n/settings-workspace";

export type SettingsWorkspaceAccess = {
  /** A team member's own account: identity, role, access and own PIN. */
  myAccount: boolean;
  profile: boolean;
  profileManage: boolean;
  security: boolean;
  /** Owner PIN change. The route additionally enforces owner-only authority. */
  changePin: boolean;
  /** Shop lifecycle administration (rename / archive / recover / delete). */
  shopsManage: boolean;
  team: boolean;
  appearance: boolean;
  license: boolean;
  demo: boolean;
  aiKey: boolean;
  aiConsent: boolean;
  /** Meta Pixel + CAPI management surface (FD-061 EX-3); route enforces settings.manage. */
  metaPixelManage: boolean;
  delivery: boolean;
  reports: boolean;
  commerceRead: boolean;
  commerceManage: boolean;
  commerceSync: boolean;
  phone: boolean;
  phoneManage: boolean;
  backupRead: boolean;
  backupCreate: boolean;
  backupRestore: boolean;
  dataExport: boolean;
  dangerReset: boolean;
};

/** The previous six-group model — still accepted in `?group=` deep links. */
export type SettingsWorkspaceGroup =
  | "workspace"
  | "operations"
  | "connections"
  | "intelligence"
  | "access"
  | "data";

export type SettingsSectionId = "account" | "shop" | "connections" | "data";

/** The 8 consolidated merchant Settings chapters. */
export type SettingsPageId =
  | "account-appearance"
  | "security-team"
  | "store-reports"
  | "license"
  | "delivery"
  | "channels-tracking"
  | "ai-whatsapp"
  | "backup-data";

/** Stable section anchors inside chapters for legacy `?tab=` / `?group=` deep links. */
export type SettingsAnchorId =
  | "account"
  | "profile"
  | "appearance"
  | "security"
  | "team"
  | "shops"
  | "daily-reports"
  | "phone-reputation"
  | "license"
  | "delivery"
  | "commerce"
  | "meta-pixel"
  | "ai"
  | "whatsapp"
  | "backup"
  | "demo"
  | "danger";

export interface SettingsResolvedTarget {
  page: SettingsPageId;
  anchor?: SettingsAnchorId;
}

export const SETTINGS_SECTIONS: ReadonlyArray<{
  id: SettingsSectionId;
  label: SettingsWorkspaceCopyKey;
}> = [
  { id: "account", label: "sectionAccount" },
  { id: "shop", label: "sectionShop" },
  { id: "connections", label: "sectionConnections" },
  { id: "data", label: "sectionData" },
];

export const SETTINGS_PAGE_IDS: readonly SettingsPageId[] = [
  "account-appearance",
  "security-team",
  "store-reports",
  "license",
  "delivery",
  "channels-tracking",
  "ai-whatsapp",
  "backup-data",
];

const GROUP_TO_PAGE: Record<SettingsWorkspaceGroup, SettingsResolvedTarget> = {
  workspace: { page: "account-appearance", anchor: "profile" },
  operations: { page: "store-reports", anchor: "daily-reports" },
  connections: { page: "channels-tracking", anchor: "commerce" },
  intelligence: { page: "ai-whatsapp", anchor: "ai" },
  access: { page: "security-team", anchor: "security" },
  data: { page: "backup-data", anchor: "backup" },
};

/**
 * Zero-breakage resolver mapping every legacy `?tab=` and previous 16-page id
 * to the right consolidated chapter and section anchor.
 */
export const LEGACY_SETTINGS_TAB_ALIASES: Readonly<Record<string, SettingsResolvedTarget>> = {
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

const PAGE_IDS = new Set<string>(SETTINGS_PAGE_IDS);

/**
 * Resolve any consolidated chapter id, legacy `?tab=` alias, or legacy `?group=`
 * domain into its canonical chapter and optional section anchor.
 */
export function resolveSettingsAlias(
  value: string | undefined,
): SettingsResolvedTarget | undefined {
  const normalized = value?.trim().toLowerCase();
  if (!normalized) return undefined;
  if (PAGE_IDS.has(normalized)) {
    const page = normalized as SettingsPageId;
    if (page === "license") return { page, anchor: "license" };
    if (page === "delivery") return { page, anchor: "delivery" };
    return { page };
  }
  const tabAlias = LEGACY_SETTINGS_TAB_ALIASES[normalized];
  if (tabAlias) return tabAlias;
  return GROUP_TO_PAGE[normalized as SettingsWorkspaceGroup];
}

/** Accept a chapter id, legacy `?tab=` alias, or legacy `?group=` domain. */
export function resolveSettingsTarget(value: string | undefined): SettingsPageId | undefined {
  return resolveSettingsAlias(value)?.page;
}

/** Accent- and case-insensitive search over label, description and keywords. */
export function settingsPageMatches(
  page: { keywords: string },
  haystack: string,
  query: string,
): boolean {
  const fold = (value: string) =>
    value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const needle = fold(query.trim());
  if (!needle) return true;
  return fold(`${haystack} ${page.keywords}`).includes(needle);
}
