"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  Check,
  CheckCheck,
  ChevronDown,
  Compass,
  Globe,
  HelpCircle,
  LogOut,
  Menu,
  Moon,
  Plus,
  Search,
  Settings,
  Store,
  Sun,
  User,
  X,
} from "lucide-react";

import {
  getNotificationPresentation,
  NotificationAnnouncer,
} from "@/components/notifications/notification-taxonomy";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { useTheme } from "@/components/theme-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { RuntimeHealthIndicator } from "@/components/runtime/runtime-health-indicator";
import { UpdateChip } from "@/components/updater/update-chip";
import { useI18n } from "@/hooks/use-i18n";
import { useMobile } from "@/hooks/use-mobile";
import {
  dismissNotification,
  dismissNotifications,
  useNotificationCenter,
  type NotificationCenterItem,
} from "@/hooks/use-notification-center";
import type { Locale } from "@/lib/i18n";
import { translateServerError } from "@/lib/i18n/translate-server-error";
import { toast } from "@/lib/toast";
import { logoutAndRedirect } from "@/lib/auth/logout-client";
import { useShopStore } from "@/stores/shop-store";
import { CreateShopDialog } from "./create-shop-dialog";
import { navigationItemForPathname } from "./navigation";
import { Sidebar } from "./sidebar";

const LOCALE_OPTIONS: Array<{ value: Locale; label: string; flag: string }> = [
  { value: "fr", label: "Français", flag: "🇫🇷" },
  { value: "ar", label: "العربية", flag: "🇩🇿" },
  { value: "en", label: "English", flag: "🇬🇧" },
];

/** Light / dark choice for the phone avatar menu (the bar has no theme button there). */
function ThemeMenuItems() {
  const { t } = useI18n();
  const { resolvedTheme, setTheme } = useTheme();
  const options = [
    { value: "light", label: t("theme.light"), Icon: Sun },
    { value: "dark", label: t("theme.dark"), Icon: Moon },
  ] as const;
  return (
    <DropdownMenuGroup aria-label={t("settings.appearance.theme")}>
      {options.map(({ value, label, Icon }) => (
        <DropdownMenuItem
          key={value}
          onClick={() => setTheme(value)}
          className="gap-2"
        >
          <Icon className="size-4" aria-hidden="true" />
          <span className="flex-1">{label}</span>
          {resolvedTheme === value ? (
            <Check className="size-4 text-primary" aria-hidden="true" />
          ) : null}
        </DropdownMenuItem>
      ))}
    </DropdownMenuGroup>
  );
}

interface TopbarProps {
  /** The in-place universal search field (owned by the shell). */
  search: ReactNode;
  onCommandPaletteOpen: () => void;
  /** Open the offline keyboard-shortcuts cheatsheet (the in-app Help surface). */
  onCheatsheetOpen: () => void;
  serverLocale: Locale;
  serverDir: "ltr" | "rtl";
}

/** Identity fields the topbar renders from GET /api/auth/me (may be absent). */
type MemberIdentity = {
  kind?: "owner" | "team_member";
  displayName?: string;
  avatarUrl?: string;
  loginId?: string;
};

/**
 * Phase 5 application command/title bar.
 *
 * The bar carries only durable workspace context and universal controls: current
 * route context, exact shop switch authority, command/search, notifications and
 * compact user/environment controls. Decorative "live" chrome and page-specific
 * actions stay out of the application frame.
 */
export function Topbar({
  search,
  onCommandPaletteOpen,
  onCheatsheetOpen,
  serverLocale,
  serverDir,
}: TopbarProps) {
  const { t, locale, setLocale, isLocalePending } = useI18n();
  // Under 768 px the bar keeps five controls; the CSS classes below hide the
  // moved ones before hydration, this switch removes them afterwards.
  const isMobile = useMobile();
  const pathname = usePathname();
  const currentNavigation = navigationItemForPathname(pathname);

  const shops = useShopStore((state) => state.shops);
  const activeShopId = useShopStore((state) => state.activeShopId);
  const loaded = useShopStore((state) => state.loaded);
  const switchStatus = useShopStore((state) => state.switchStatus);
  const switchTargetId = useShopStore((state) => state.switchTargetId);
  const switchError = useShopStore((state) => state.switchError);
  const setActiveShop = useShopStore((state) => state.setActiveShop);
  const loadShops = useShopStore((state) => state.loadShops);

  const { notifications, unreadCount, applyLifecycle, readAll } =
    useNotificationCenter();

  const dismissOne = async (notification: NotificationCenterItem) => {
    const { ok, undo } = await dismissNotification(notification);
    if (!ok) {
      toast.error(t("notifications.dismissFailed"));
      return;
    }
    toast.success(t("notifications.dismissed"), {
      action: { label: t("common.undo"), onClick: () => void undo() },
    });
  };

  const dismissAll = async () => {
    const { dismissed, undo } = await dismissNotifications(notifications);
    if (dismissed === 0) {
      toast.error(t("notifications.dismissFailed"));
      return;
    }
    toast.success(t("notifications.clearedAll", { count: dismissed }), {
      action: { label: t("common.undo"), onClick: () => void undo() },
    });
  };
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [createShopOpen, setCreateShopOpen] = useState(false);
  const [memberIdentity, setMemberIdentity] = useState<MemberIdentity | null>(
    null,
  );

  useEffect(() => {
    void loadShops();
  }, [loadShops]);

  // Signed-in member/owner identity (syncs live when Settings -> Profile is saved).
  useEffect(() => {
    let active = true;
    const loadIdentity = () => {
      fetch("/api/auth/me", { cache: "no-store" })
        .then(async (response) =>
          response.ok
            ? ((await response.json()) as { profile?: MemberIdentity }).profile ??
              null
            : null,
        )
        .then((profile) => {
          if (active) setMemberIdentity(profile);
        })
        .catch(() => undefined);
    };
    loadIdentity();
    window.addEventListener("sahelflow:profile-updated", loadIdentity);
    return () => {
      active = false;
      window.removeEventListener("sahelflow:profile-updated", loadIdentity);
    };
  }, []);

  const activeShop =
    shops.find((shop) => shop.id === activeShopId) ?? shops[0] ?? null;
  const switchTarget =
    shops.find((shop) => shop.id === switchTargetId) ?? null;
  const activeLocaleLabel =
    LOCALE_OPTIONS.find((option) => option.value === locale)?.label ??
    locale.toUpperCase();
  const displayShopName = (
    shop: (typeof shops)[number] | null | undefined,
  ): string =>
    shop?.id === "default" && shop.name === "Ma Boutique"
      ? t("topbar.defaultShopName")
      : (shop?.name ?? "");

  const handleShopSwitch = useCallback(
    async (shopId: string) => {
      try {
        await setActiveShop(shopId);
      } catch (error) {
        toast.error(
          translateServerError(
            error instanceof Error ? error.message : "",
            t,
            t("topbar.shopSwitchBlocked"),
          ),
        );
      }
    },
    [setActiveShop, t],
  );

  const handleLogout = useCallback(async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      await logoutAndRedirect({
        onFailure: () => toast.error(t("topbar.logoutFailed")),
      });
    } finally {
      setIsLoggingOut(false);
    }
  }, [isLoggingOut, t]);

  const shopLabel =
    switchStatus === "pending"
      ? t("topbar.shopSwitchPending", { shop: displayShopName(switchTarget) })
      : switchStatus === "blocked"
        ? t("topbar.shopSwitchBlocked", { shop: displayShopName(switchTarget) })
        : loaded
          ? (displayShopName(activeShop) || t("topbar.defaultShopName"))
          : t("topbar.loading");

  // Shared by the desktop shop switcher and the phone avatar menu, so both run
  // the same handlers and show the same checked state.
  const shopMenuItems = (
    <>
      <DropdownMenuLabel>{t("nav.groupWorkspace")}</DropdownMenuLabel>
      <DropdownMenuSeparator />
      {shops.map((shop) => (
        <DropdownMenuItem
          key={shop.id}
          onClick={() => void handleShopSwitch(shop.id)}
          disabled={
            switchStatus === "pending" || shop.id === activeShopId
          }
          className="gap-2"
        >
          <span className="text-base" aria-hidden="true">
            {shop.icon ?? "🏪"}
          </span>
          <span className="min-w-0 flex-1 truncate">
            {displayShopName(shop)}
          </span>
          {shop.id === activeShopId ? (
            <Check className="size-4 text-primary" aria-hidden="true" />
          ) : null}
        </DropdownMenuItem>
      ))}
      <DropdownMenuSeparator />
      {/*
        The seller's only route to shop creation. `onSelect` is prevented
        so the menu closing does not unmount the dialog with it; the
        dialog itself renders outside this menu.
      */}
      <DropdownMenuItem
        className="gap-2"
        disabled={switchStatus === "pending"}
        onSelect={(event) => {
          event.preventDefault();
          setCreateShopOpen(true);
        }}
      >
        <Plus className="size-4" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">
          {t("shops.newShop")}
        </span>
      </DropdownMenuItem>
      {/*
        `/onboarding` is the new-seller setup wizard — shop basics,
        WhatsApp pairing, couriers and the AI key, with a resumable
        checklist. It had NO link, redirect or nav entry anywhere, so a
        seller could only reach their own onboarding by typing the URL.
        It is offered here rather than as a 17th sidebar item, because
        the flat 16-item sidebar is a recorded product decision
        (SF16-NAV-017).
      */}
      <DropdownMenuItem asChild className="gap-2">
        <Link href="/onboarding">
          <Compass className="size-4" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">
            {t("onboarding.title")}
          </span>
        </Link>
      </DropdownMenuItem>
    </>
  );

  const localeMenuItems = (
    <>
      {LOCALE_OPTIONS.map((option) => (
        <DropdownMenuItem
          key={option.value}
          onClick={() => setLocale(option.value)}
          disabled={isLocalePending}
          className="gap-2"
        >
          <span className="text-base" aria-hidden="true">
            {option.flag}
          </span>
          <span className="flex-1">{option.label}</span>
          {option.value === locale ? (
            <Check className="size-4 text-primary" aria-hidden="true" />
          ) : null}
        </DropdownMenuItem>
      ))}
    </>
  );

  return (
    <header className="relative z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border/75 bg-background/85 px-2.5 backdrop-blur-md sm:px-3.5 lg:h-12 lg:px-4">
      <div className="flex min-w-0 items-center gap-2 max-md:flex-1">
        <div className="lg:hidden">
          <Sheet>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("common.openMenu")}
              >
                <Menu className="size-4" aria-hidden="true" />
              </Button>
            </SheetTrigger>
            <SheetContent
              side="start"
              className="w-[min(290px,88vw)] p-0"
            >
              <Sidebar serverLocale={serverLocale} serverDir={serverDir} />
            </SheetContent>
          </Sheet>
        </div>

        {currentNavigation ? (
          <div className="hidden max-w-40 truncate text-sm font-medium text-foreground lg:block">
            {t(currentNavigation.labelKey)}
          </div>
        ) : null}

        {currentNavigation ? (
          <div className="hidden h-5 w-px bg-border lg:block" aria-hidden="true" />
        ) : null}

        {/* Phone: the shop is a plain name here; switching is in the avatar menu. */}
        <span
          data-slot="topbar-name"
          aria-live="polite"
          title={shopLabel}
          className="min-w-0 flex-1 truncate text-sm font-medium text-foreground md:hidden"
        >
          {shopLabel}
        </span>

        {!isMobile ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 max-w-56 max-md:hidden justify-center gap-2 px-0 font-medium sm:w-auto sm:justify-start sm:px-2"
              aria-label={shopLabel}
              aria-live="polite"
              title={
                switchStatus === "blocked"
                  ? (switchError
                    ? translateServerError(switchError, t, t("common.error"))
                    : undefined)
                  : shopLabel
              }
            >
              <Store
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span className="hidden min-w-0 truncate text-start sm:inline">
                {shopLabel}
              </span>
              <ChevronDown
                className="hidden size-3.5 shrink-0 text-muted-foreground sm:block"
                aria-hidden="true"
              />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64 shadow-dropdown">
            {shopMenuItems}
          </DropdownMenuContent>
        </DropdownMenu>
        ) : null}

        <CreateShopDialog
          open={createShopOpen}
          onOpenChange={setCreateShopOpen}
        />
      </div>

      {search}

      <div className="ms-auto flex shrink-0 items-center gap-0.5">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="sm:hidden"
          onClick={onCommandPaletteOpen}
          aria-label={t("topbar.searchPlaceholder")}
          aria-keyshortcuts="Control+K"
        >
          <Search className="size-4" aria-hidden="true" />
        </Button>

        {!isMobile ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 gap-1.5 px-0 max-md:hidden sm:w-auto sm:px-2"
              aria-label={activeLocaleLabel}
              aria-busy={isLocalePending}
              disabled={isLocalePending}
            >
              <Globe className="size-4" aria-hidden="true" />
              <span className="hidden text-caption font-semibold uppercase sm:inline">
                {locale}
              </span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="shadow-dropdown">
            {localeMenuItems}
          </DropdownMenuContent>
        </DropdownMenu>
        ) : null}

        <RuntimeHealthIndicator />

        <UpdateChip />

        {!isMobile ? (
          <span className="hidden md:contents">
            <ThemeToggle />
          </span>
        ) : null}

        <NotificationAnnouncer notifications={notifications} />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="relative"
              aria-label={t("common.notifications")}
            >
              <Bell className="size-4" aria-hidden="true" />
              {unreadCount > 0 ? (
                // Theme-aware count: the brand primary follows the active
                // preset and mode, and the background ring separates the pill
                // from the glyph. `dir="ltr"` keeps "9+" from rendering as
                // "+9" inside the Arabic shell.
                <span
                  data-slot="notification-count"
                  dir="ltr"
                  className="pointer-events-none absolute end-0 top-0 flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold leading-none tabular-nums text-primary-foreground ring-2 ring-background"
                >
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              ) : null}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-96 shadow-dropdown">
            <DropdownMenuLabel className="flex items-center justify-between gap-3">
              <span>{t("common.notifications")}</span>
              {unreadCount > 0 ? (
                <Badge variant="secondary" className="px-1.5 text-xs">
                  {t("topbar.newNotifications", { count: unreadCount })}
                </Badge>
              ) : null}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {/* Every notification is reachable: the list scrolls between the
                fixed header and actions instead of stopping at six. */}
            <DropdownMenuGroup
              data-notification-list="true"
              className="max-h-[min(28rem,calc(100dvh-12rem))] overflow-y-auto overscroll-contain"
            >
              {notifications.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-4 py-8 text-center">
                  <Bell
                    className="mb-2 size-5 text-muted-foreground/50"
                    aria-hidden="true"
                  />
                  <p className="text-xs text-muted-foreground">
                    {t("topbar.noNotifications")}
                  </p>
                </div>
              ) : (
                notifications.map((notification) => {
                  const presentation =
                    getNotificationPresentation(notification);
                  const Icon = presentation.icon;
                  const content = (
                    <>
                      <span
                        className={`flex size-8 shrink-0 items-center justify-center rounded-control ${presentation.className}`}
                      >
                        <Icon className="size-3.5" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          {!notification.read ? (
                            <span
                              className="size-1.5 shrink-0 rounded-full bg-primary"
                              aria-hidden="true"
                            />
                          ) : null}
                          {/* Two lines, not a one-line truncate: an RTL
                              ellipsis clipped the START of Latin names. */}
                          <span className="line-clamp-2 text-sm font-medium">
                            {notification.title}
                          </span>
                        </span>
                        {notification.body ? (
                          <span className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                            {notification.body}
                          </span>
                        ) : null}
                        <span className="block text-caption text-muted-foreground/70">
                          {notification.time}
                        </span>
                      </span>
                    </>
                  );

                  const row = notification.link ? (
                    <DropdownMenuItem asChild className="cursor-pointer p-0">
                      <Link
                        href={notification.link}
                        onClick={() => {
                          if (notification.durable) {
                            void applyLifecycle(notification.id, "read");
                          }
                        }}
                        className="flex w-full items-start gap-3 p-3 pe-10"
                      >
                        {content}
                      </Link>
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem className="flex items-start gap-3 p-3 pe-10">
                      {content}
                    </DropdownMenuItem>
                  );

                  return (
                    <div
                      key={notification.id}
                      className="group/notification relative"
                      data-notification-row={notification.id}
                    >
                      {row}
                      {/* Remove from the center (archive for stored alerts,
                          state-bound hide for computed ones) with Undo. */}
                      <DropdownMenuItem
                        aria-label={t("notifications.dismiss")}
                        title={t("notifications.dismiss")}
                        data-notification-dismiss={notification.id}
                        onSelect={(event) => {
                          event.preventDefault();
                          void dismissOne(notification);
                        }}
                        className="absolute end-2 top-2.5 flex size-7 min-h-0 items-center justify-center rounded-control p-0 text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus:opacity-100 group-hover/notification:opacity-100 data-[highlighted]:opacity-100"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </DropdownMenuItem>
                    </div>
                  );
                })
              )}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <div className="flex items-center justify-between gap-2 p-2">
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs"
                  disabled={unreadCount === 0}
                  onClick={() => void readAll()}
                >
                  <CheckCheck className="me-1.5 size-3.5" aria-hidden="true" />
                  {t("notifications.readAll")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs"
                  disabled={notifications.length === 0}
                  onClick={() => void dismissAll()}
                >
                  <X className="me-1.5 size-3.5" aria-hidden="true" />
                  {t("notifications.clearAll")}
                </Button>
              </div>
              <Button variant="ghost" size="sm" className="h-8 text-xs" asChild>
                <Link href="/notifications">
                  {t("topbar.viewAllNotifications")}
                </Link>
              </Button>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="ms-0.5 h-8 gap-2 rounded-full border border-border/65 bg-surface-1/75 px-1.5 pe-2.5 text-foreground transition-colors hover:border-border hover:bg-surface-2 max-md:size-8 max-md:justify-center max-md:p-0"
              aria-label={memberIdentity?.displayName ?? t("topbar.user")}
            >
              <Avatar className="size-6 ring-1 ring-primary/30">
                {memberIdentity?.avatarUrl ? (
                  <AvatarImage
                    src={memberIdentity.avatarUrl}
                    alt={memberIdentity.displayName ?? t("topbar.owner")}
                  />
                ) : null}
                <AvatarFallback className="bg-primary-soft text-xs font-semibold text-primary-ink">
                  {memberIdentity?.displayName ? (
                    memberIdentity.displayName.charAt(0).toUpperCase()
                  ) : (
                    <User className="size-3.5" aria-hidden="true" />
                  )}
                </AvatarFallback>
              </Avatar>
              <span className="hidden max-w-28 truncate text-xs font-medium md:inline">
                {memberIdentity?.displayName ?? (memberIdentity?.kind === "owner" ? t("topbar.owner") : t("topbar.user"))}
              </span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60 shadow-dropdown">
            <DropdownMenuLabel className="flex items-center gap-2.5 py-2">
              <Avatar className="size-8 ring-1 ring-primary/30">
                {memberIdentity?.avatarUrl ? (
                  <AvatarImage
                    src={memberIdentity.avatarUrl}
                    alt={memberIdentity.displayName ?? t("topbar.owner")}
                  />
                ) : null}
                <AvatarFallback className="bg-primary-soft text-xs font-bold text-primary-ink">
                  {memberIdentity?.displayName ? (
                    memberIdentity.displayName.charAt(0).toUpperCase()
                  ) : (
                    <User className="size-4" aria-hidden="true" />
                  )}
                </AvatarFallback>
              </Avatar>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-sm font-semibold">
                  {memberIdentity?.displayName ?? (memberIdentity?.kind === "owner" ? t("topbar.owner") : t("topbar.user"))}
                </span>
                <span className="truncate text-xs font-normal text-muted-foreground">
                  {displayShopName(activeShop) || memberIdentity?.loginId || "SahelFlow"}
                </span>
              </span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem asChild>
                {/* `(.)settings` intercepts this. `/profile` is only the
                    direct-load alias, which paints Settings on a fresh
                    dashboard and leaves the page the seller was on. */}
                <Link href="/settings?group=profile">
                  <User className="me-2 size-4" aria-hidden="true" />
                  {t("topbar.profile")}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/settings?group=appearance">
                  <Sun className="me-2 size-4" aria-hidden="true" />
                  {t("settings.appearance.title")}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/settings">
                  <Settings className="me-2 size-4" aria-hidden="true" />
                  {t("nav.settings")}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onCheatsheetOpen}>
                {/* sahelflow.com is not owned yet (#230) — offline help is the
                    keyboard cheatsheet modal the shell already ships. */}
                <HelpCircle className="me-2 size-4" aria-hidden="true" />
                {t("topbar.helpSupport")}
              </DropdownMenuItem>
            </DropdownMenuGroup>
            {/* Phone: what the bar no longer shows lives here (two taps). */}
            {isMobile ? (
              <>
                <DropdownMenuSeparator />
                {shopMenuItems}
                <DropdownMenuSeparator />
                <ThemeMenuItems />
                <DropdownMenuSeparator />
                <DropdownMenuGroup aria-label={t("common.changeLanguage")}>
                  {localeMenuItems}
                </DropdownMenuGroup>
              </>
            ) : null}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              disabled={isLoggingOut}
              onClick={() => void handleLogout()}
            >
              <LogOut className="me-2 size-4" aria-hidden="true" />
              {t("topbar.logout")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
