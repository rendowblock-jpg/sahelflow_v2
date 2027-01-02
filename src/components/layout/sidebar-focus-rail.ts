/**
 * Smart Focus-Rail Auto-Collapse policy for dense multi-pane workspaces.
 *
 * On viewports narrower than 1600px, split workspaces (Inbox, AI Agents,
 * Automation Builder) already carry their own internal lists or inspector
 * panels. Automatically collapsing the main desktop sidebar into a 56px icon
 * rail prevents double-sidebar claustrophobia while leaving the seller's
 * persisted sidebar preference intact for every standard workspace.
 */

export const FOCUS_RAIL_BREAKPOINT_PX = 1600;
export const FOCUS_RAIL_MEDIA_QUERY = "(max-width: 1599px)";

export interface SidebarRouteOverride {
  routeKey: string;
  collapsed: boolean;
}

export interface SidebarCollapseInput {
  pathname: string | null | undefined;
  isCompactViewport: boolean;
  preferredCollapsed: boolean;
  routeOverride: SidebarRouteOverride | null;
}

export interface SidebarCollapseResolution {
  /** Effective collapsed state for the sidebar right now. */
  collapsed: boolean;
  /** True only when auto-collapse (not user preference/override) collapsed the rail. */
  autoCollapsed: boolean;
  /** True when the current route is a Focus Rail Route on a < 1600px viewport. */
  focusRailActive: boolean;
  /** Stable key identifying the active focus route scope, or null on standard routes. */
  routeKey: string | null;
}

function normalizePathname(pathname: string | null | undefined): string {
  if (!pathname) return "";
  const trimmed = pathname.trim();
  if (!trimmed) return "";
  const stripped = trimmed.replace(/\/+$/, "");
  return stripped || "/";
}

/**
 * Returns the route scope key for Focus Rail Routes, or null on standard routes.
 * Matches:
 * - /inbox (and sub-routes)
 * - /agents (and sub-routes)
 * - /automations/new and /automations/[id] (NOT the /automations list route)
 */
export function focusRailRouteKey(pathname: string | null | undefined): string | null {
  const normalized = normalizePathname(pathname);
  if (!normalized) return null;
  if (normalized === "/inbox" || normalized.startsWith("/inbox/")) {
    return "/inbox";
  }
  if (normalized === "/agents" || normalized.startsWith("/agents/")) {
    return "/agents";
  }
  const automationDetail = normalized.match(/^\/automations\/([^/]+)(?:\/.*)?$/);
  if (automationDetail) {
    return `/automations/${automationDetail[1]}`;
  }
  return null;
}

export function isFocusRailRoute(pathname: string | null | undefined): boolean {
  return focusRailRouteKey(pathname) !== null;
}

export function resolveSidebarCollapseState({
  pathname,
  isCompactViewport,
  preferredCollapsed,
  routeOverride,
}: SidebarCollapseInput): SidebarCollapseResolution {
  const routeKey = focusRailRouteKey(pathname);
  const focusRailActive = routeKey !== null && isCompactViewport;

  if (!focusRailActive) {
    return {
      collapsed: preferredCollapsed,
      autoCollapsed: false,
      focusRailActive: false,
      routeKey,
    };
  }

  if (routeOverride && routeOverride.routeKey === routeKey) {
    return {
      collapsed: routeOverride.collapsed,
      autoCollapsed: false,
      focusRailActive: true,
      routeKey,
    };
  }

  return {
    collapsed: true,
    autoCollapsed: !preferredCollapsed,
    focusRailActive: true,
    routeKey,
  };
}
