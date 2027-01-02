"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, PanelLeftClose, PanelLeftOpen } from "lucide-react";

import { SahelFlowMark } from "@/components/brand/sahelflow-mark";
import { useActorPermissions } from "@/components/layout/actor-access";
import { useI18n } from "@/hooks/use-i18n";
import { useInboxUnread } from "@/hooks/use-inbox-unread";
import { useNewMessageAlerts } from "@/hooks/use-new-message-alerts";
import { useUIStore } from "@/stores/ui-store";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { Locale } from "@/lib/i18n";
import {
  navigationItemForPathname,
  visibleSidebarNavigationGroups,
  type NavigationItem,
  type SidebarGroupId,
} from "./navigation";
import {
  getCollapsedSnapshot,
  parseCollapsedGroups,
  saveCollapsedGroups,
  subscribeCollapsedGroups,
  toggleCollapsedGroup,
} from "./sidebar-group-state";
import {
  FOCUS_RAIL_MEDIA_QUERY,
  resolveSidebarCollapseState,
  type SidebarRouteOverride,
} from "./sidebar-focus-rail";

interface SidebarProps {
  serverLocale: Locale;
  serverDir: "ltr" | "rtl";
}

interface SidebarLinkProps {
  item: NavigationItem;
  label: string;
  selected: boolean;
  current: boolean;
  collapsed: boolean;
  isRtl: boolean;
  nested?: boolean;
  /** Live unread count for items flagged `unreadBadge` in the registry. */
  unreadCount?: number;
  /** Localized "Unread messages: n" label for assistive technology. */
  unreadLabel?: string;
}

function SidebarLink({
  item,
  label,
  selected,
  current,
  collapsed,
  isRtl,
  nested = false,
  unreadCount,
  unreadLabel,
}: SidebarLinkProps) {
  const Icon = item.icon;
  const showUnreadBadge = unreadCount !== undefined && unreadCount > 0;
  const unreadBadge = showUnreadBadge ? (
    <span
      // Rail mode has no visible label, so the badge carries the destination
      // name too — the accessible link name stays "Inbox, Unread messages: 5".
      aria-label={
        collapsed && unreadLabel ? `${label} — ${unreadLabel}` : unreadLabel
      }
      data-inbox-unread-badge="true"
      className={
        collapsed
          ? // Rail mode: compact corner bubble on the icon (logical corner
            // flips with RTL).
            "absolute end-1 top-1 inline-flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-caption font-bold leading-4 tabular-nums text-primary-foreground"
          : "inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-caption font-bold leading-5 tabular-nums text-primary-foreground"
      }
    >
      {unreadCount > 99 ? "99+" : unreadCount}
    </span>
  ) : null;

  const link = (
    <Link
      href={item.href}
      aria-label={collapsed && !showUnreadBadge ? label : undefined}
      aria-current={current ? "page" : undefined}
      data-selected={selected ? "true" : undefined}
      className={cn(
        "group relative flex min-h-(--control-height) items-center rounded-surface text-sm outline-none transition-[background-color,color] duration-150",
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-sidebar",
        collapsed
          ? "justify-center px-0 py-1.5"
          : nested
            ? "gap-2.5 px-2.5 py-1.5"
            : "gap-2.5 px-2.5 py-1.5",
        selected
          ? nested
            ? "bg-sidebar-accent/85 font-semibold text-sidebar-accent-foreground shadow-xs"
            : "bg-sidebar-accent font-semibold text-sidebar-accent-foreground shadow-xs"
          : "text-muted-foreground hover:bg-surface-1/80 hover:text-sidebar-foreground",
      )}
    >
      {selected && (
        // The selection mark is never colour alone: this 5px bar on the inline-start edge, weight 600 and aria-current.
        <span
          data-active-bar="true"
          className="absolute inset-y-1 start-0 w-[5px] rounded-e-full bg-primary"
          aria-hidden="true"
        />
      )}
      <Icon
        className={cn(
          "shrink-0 transition-colors duration-150",
          nested ? "size-4" : "size-[17px]",
          selected
            ? "text-primary"
            : "text-muted-foreground/85 group-hover:text-sidebar-foreground",
        )}
        aria-hidden="true"
      />
      {!collapsed && <span className="min-w-0 flex-1 truncate">{label}</span>}
      {unreadBadge}
    </Link>
  );

  if (!collapsed) return link;

  return (
    <Tooltip delayDuration={0}>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side={isRtl ? "left" : "right"} sideOffset={8}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * Stable seller-first desktop navigation. SahelFlow owns the hierarchy so daily
 * destinations stay where sellers build muscle memory; the Settings appearance
 * screen no longer acts as an information-architecture editor. Genuine child
 * jobs remain visually subordinate, while every normal workspace is one click
 * away and Profile lives inside Settings rather than occupying a fixed rail slot.
 */
export function Sidebar({
  serverLocale: _serverLocale,
  serverDir,
}: SidebarProps) {
  const pathname = usePathname();
  const { t } = useI18n();
  const permissions = useActorPermissions();
  const preferredCollapsed = useUIStore((state) => state.sidebarCollapsed);
  const togglePreferredSidebar = useUIStore((state) => state.toggleSidebar);
  const [isCompactViewport, setIsCompactViewport] = useState(false);
  const [routeOverride, setRouteOverride] = useState<SidebarRouteOverride | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const media = window.matchMedia(FOCUS_RAIL_MEDIA_QUERY);
    const syncViewport = () => setIsCompactViewport(media.matches);
    syncViewport();
    media.addEventListener("change", syncViewport);
    return () => media.removeEventListener("change", syncViewport);
  }, []);

  const { collapsed, autoCollapsed, focusRailActive, routeKey } = useMemo(
    () =>
      resolveSidebarCollapseState({
        pathname,
        isCompactViewport,
        preferredCollapsed,
        routeOverride,
      }),
    [pathname, isCompactViewport, preferredCollapsed, routeOverride],
  );

  const toggleSidebar = () => {
    if (focusRailActive && routeKey) {
      setRouteOverride({ routeKey, collapsed: !collapsed });
      return;
    }
    setRouteOverride(null);
    togglePreferredSidebar();
  };

  const isRtl = serverDir === "rtl";
  const CollapseIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  const activeHref = navigationItemForPathname(pathname)?.href ?? null;
  const navRef = useRef<HTMLElement>(null);
  // Collapsed groups are remembered per browser (localStorage, with an in-memory fallback when storage is blocked).
  // The server snapshot is "nothing saved", so the first paint is always open; the saved choice applies after hydration.
  const savedCollapsed = useSyncExternalStore(subscribeCollapsedGroups, getCollapsedSnapshot, () => null);
  const collapsedGroups = useMemo(() => parseCollapsedGroups(savedCollapsed), [savedCollapsed]);
  const toggleGroup = (id: SidebarGroupId) => {
    saveCollapsedGroups(toggleCollapsedGroup(collapsedGroups, id));
  };
  // On a short window the list scrolls: keep the current destination in view
  // so the seller always sees where they are. Only the sidebar's own viewport
  // moves; scrollIntoView would also move the keyboard's Tab starting point
  // onto the sidebar and skip the "Skip to main content" link.
  useEffect(() => {
    const nav = navRef.current;
    const item = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    const viewport = nav?.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
    if (!item || !viewport) return;
    const itemBox = item.getBoundingClientRect();
    const viewBox = viewport.getBoundingClientRect();
    if (itemBox.bottom > viewBox.bottom) {
      viewport.scrollTop += itemBox.bottom - viewBox.bottom + 8;
    } else if (itemBox.top < viewBox.top) {
      viewport.scrollTop -= viewBox.top - itemBox.top + 8;
    }
  }, [activeHref, collapsed]);

  // Inbox liveness (R4-a): the sidebar is the persistent shell surface, so it
  // owns the shared unread-summary poll (15s, focus-revalidated, paused while
  // hidden) and the global new-message toast/sound. Both hooks share one SWR
  // key — a single network cadence feeds the badge and the alerts.
  // The badge counts unread CHATS — the same number as the Inbox "Unread"
  // tab (WhatsApp's convention) — so the shell and the Inbox never disagree.
  const { conversations: inboxUnreadChats } = useInboxUnread();
  useNewMessageAlerts();
  const inboxUnreadLabel = t("inbox.liveness.unreadChats", {
    count: inboxUnreadChats,
  });

  // The page enforces access; the sidebar only stops offering destinations this member could not open, and a
  // group with nothing left disappears with its header.
  const visibleGroups = visibleSidebarNavigationGroups(permissions);
  const headedGroups = visibleGroups.filter((group) => group.id !== "footer");
  const footerGroup = visibleGroups.find((group) => group.id === "footer");
  const renderLink = (item: NavigationItem) => {
    const selected = activeHref === item.href;
    return (
      <div
        key={item.href}
        className={cn(
          item.sidebarNested &&
            item.id !== "confirmation-queue" &&
            !collapsed &&
            "ms-4 border-s border-sidebar-border ps-2",
        )}
      >
        <SidebarLink
          item={item}
          label={t(item.labelKey)}
          selected={selected}
          current={selected}
          collapsed={collapsed}
          isRtl={isRtl}
          nested={item.sidebarNested}
          unreadCount={item.unreadBadge ? inboxUnreadChats : undefined}
          unreadLabel={item.unreadBadge ? inboxUnreadLabel : undefined}
        />
      </div>
    );
  };

  return (
    <aside
      className={cn(
        "flex h-full min-h-0 shrink-0 flex-col overflow-hidden border-e border-sidebar-border bg-sidebar transition-[width] duration-200 ease-out motion-reduce:transition-none",
        collapsed ? "w-[56px]" : "w-64",
      )}
      aria-label={t("nav.sidebarLabel")}
      dir={isRtl ? "rtl" : "ltr"}
      data-navigation-density={collapsed ? "rail" : "expanded"}
      data-focus-rail={focusRailActive ? "active" : "inactive"}
      data-sidebar-auto-collapsed={autoCollapsed ? "true" : "false"}
    >
      <div
        className={cn(
          "flex h-14 shrink-0 items-center justify-between gap-2 border-b border-sidebar-border bg-[linear-gradient(180deg,color-mix(in_oklab,var(--primary)_8%,transparent)_0%,transparent_100%)] px-3 lg:h-12",
          collapsed && "justify-center px-0",
        )}
      >
        {!collapsed ? (
          <div className="flex min-w-0 items-center gap-2.5">
            <SahelFlowMark className="size-7 shrink-0" />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold leading-tight tracking-tight text-sidebar-foreground rtl:tracking-normal">
                SahelFlow
              </div>
              <div className="truncate text-[11px] leading-tight text-muted-foreground">
                {t("nav.subtitle")}
              </div>
            </div>
          </div>
        ) : null}
        <TooltipProvider delayDuration={0}>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={toggleSidebar}
                className="size-8 shrink-0 text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                aria-label={t("nav.collapse")}
                aria-pressed={collapsed}
              >
                <CollapseIcon
                  className={cn("size-4", isRtl && "icon-rtl-flip")}
                  aria-hidden="true"
                />
              </Button>
            </TooltipTrigger>
            <TooltipContent side={isRtl ? "left" : "right"} sideOffset={8}>
              {t("nav.collapse")}
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <TooltipProvider delayDuration={0}>
          <nav
            ref={navRef}
            className={cn(
              "flex flex-col gap-0.5 py-2.5",
              collapsed ? "px-1.5" : "px-2.5",
            )}
            aria-label={t("nav.sidebarLabel")}
            data-seller-navigation="fixed-priority"
          >
            {headedGroups.map((group) => {
              // The rail has no room for headers, so it shows every group; a collapsed group still shows the
              // current page so the seller always sees where they are.
              const open = collapsed || !group.collapsible || !collapsedGroups.has(group.id);
              const items = open ? group.items : group.items.filter((item) => item.href === activeHref);
              const label = group.labelKey ? t(group.labelKey) : undefined;
              const listId = `nav-group-items-${group.id}`;
              return (
                <div
                  key={group.id}
                  data-nav-group={group.id}
                  role="group"
                  aria-label={label}
                  className={cn(
                    "flex flex-col gap-0.5",
                    collapsed
                      ? "border-t border-sidebar-border pt-2 first:border-t-0 first:pt-0"
                      : "mt-2.5 first:mt-0",
                  )}
                >
                  {!collapsed && label ? (
                    group.collapsible ? (
                      <button
                        type="button"
                        data-nav-group-header={group.id}
                        aria-expanded={open}
                        aria-controls={listId}
                        onClick={() => toggleGroup(group.id)}
                        className="group flex h-7 min-h-(--sf-touch-target) w-full items-center justify-between gap-2 rounded-control px-2.5 text-start text-[11px] font-semibold uppercase tracking-wider text-muted-foreground outline-none transition-colors hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring rtl:text-xs rtl:normal-case rtl:tracking-normal"
                      >
                        <span className="min-w-0 truncate">{label}</span>
                        <ChevronDown
                          className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 group-hover:text-sidebar-foreground dark:text-sidebar-foreground/75", !open && "-rotate-90 rtl:rotate-90")}
                          aria-hidden="true"
                        />
                      </button>
                    ) : (
                      <div
                        data-nav-group-header={group.id}
                        className="px-2.5 pb-1 pt-0.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80 rtl:text-xs rtl:normal-case rtl:tracking-normal"
                      >
                        {label}
                      </div>
                    )
                  ) : null}
                  <div id={listId} className="flex flex-col gap-0.5">
                    {items.map((item) => renderLink(item))}
                  </div>
                </div>
              );
            })}
          </nav>
        </TooltipProvider>
      </ScrollArea>

      <div className={cn("shrink-0 border-t border-sidebar-border", collapsed ? "p-1.5" : "p-2")}>
        <TooltipProvider delayDuration={0}>
          <div data-nav-group="footer" role="group" className="space-y-0.5">
            {footerGroup?.items.map((item) => renderLink(item))}
          </div>
        </TooltipProvider>
      </div>
    </aside>
  );
}
