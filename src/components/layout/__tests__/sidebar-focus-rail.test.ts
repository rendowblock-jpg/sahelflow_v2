import { describe, expect, it } from "vitest";
import {
  FOCUS_RAIL_MEDIA_QUERY,
  focusRailRouteKey,
  isFocusRailRoute,
  resolveSidebarCollapseState,
} from "../sidebar-focus-rail";

describe("Smart Focus-Rail Auto-Collapse", () => {
  it("uses the < 1600px media query threshold", () => {
    expect(FOCUS_RAIL_MEDIA_QUERY).toBe("(max-width: 1599px)");
  });

  it("identifies dense multi-pane Focus Rail routes and excludes standard routes", () => {
    expect(isFocusRailRoute("/inbox")).toBe(true);
    expect(isFocusRailRoute("/inbox/conv-42")).toBe(true);
    expect(isFocusRailRoute("/agents")).toBe(true);
    expect(isFocusRailRoute("/agents/run-9")).toBe(true);
    expect(isFocusRailRoute("/automations/new")).toBe(true);
    expect(isFocusRailRoute("/automations/rule-123")).toBe(true);
    expect(isFocusRailRoute("/automations/rule-123/")).toBe(true);

    // /automations list page and standard workbenches remain expanded
    expect(isFocusRailRoute("/automations")).toBe(false);
    expect(isFocusRailRoute("/dashboard")).toBe(false);
    expect(isFocusRailRoute("/orders")).toBe(false);
    expect(isFocusRailRoute("/orders/ord-1")).toBe(false);
    expect(isFocusRailRoute("/accounting")).toBe(false);
    expect(isFocusRailRoute("/settings")).toBe(false);
    expect(isFocusRailRoute(null)).toBe(false);
  });

  it("auto-collapses on Focus Rail routes when viewport is < 1600px", () => {
    const resolved = resolveSidebarCollapseState({
      pathname: "/inbox",
      isCompactViewport: true,
      preferredCollapsed: false,
      routeOverride: null,
    });

    expect(resolved).toEqual({
      collapsed: true,
      autoCollapsed: true,
      focusRailActive: true,
      routeKey: "/inbox",
    });
  });

  it("keeps preferred expanded state on Focus Rail routes when viewport is >= 1600px", () => {
    const resolved = resolveSidebarCollapseState({
      pathname: "/inbox",
      isCompactViewport: false,
      preferredCollapsed: false,
      routeOverride: null,
    });

    expect(resolved).toEqual({
      collapsed: false,
      autoCollapsed: false,
      focusRailActive: false,
      routeKey: "/inbox",
    });
  });

  it("respects an explicit manual toggle on the active Focus Rail route", () => {
    const expandedOnInbox = resolveSidebarCollapseState({
      pathname: "/inbox",
      isCompactViewport: true,
      preferredCollapsed: false,
      routeOverride: { routeKey: "/inbox", collapsed: false },
    });

    expect(expandedOnInbox).toEqual({
      collapsed: false,
      autoCollapsed: false,
      focusRailActive: true,
      routeKey: "/inbox",
    });

    // Navigating to another Focus Rail route does not inherit the /inbox override
    const enteringAgents = resolveSidebarCollapseState({
      pathname: "/agents",
      isCompactViewport: true,
      preferredCollapsed: false,
      routeOverride: { routeKey: "/inbox", collapsed: false },
    });
    expect(enteringAgents.collapsed).toBe(true);
    expect(enteringAgents.autoCollapsed).toBe(true);
    expect(focusRailRouteKey("/automations/new")).toBe("/automations/new");
  });

  it("restores the seller's preferred sidebar state when leaving Focus Rail routes", () => {
    const backToOrdersExpanded = resolveSidebarCollapseState({
      pathname: "/orders",
      isCompactViewport: true,
      preferredCollapsed: false,
      routeOverride: { routeKey: "/inbox", collapsed: true },
    });
    expect(backToOrdersExpanded).toEqual({
      collapsed: false,
      autoCollapsed: false,
      focusRailActive: false,
      routeKey: null,
    });

    const backToOrdersCollapsed = resolveSidebarCollapseState({
      pathname: "/orders",
      isCompactViewport: true,
      preferredCollapsed: true,
      routeOverride: { routeKey: "/inbox", collapsed: false },
    });
    expect(backToOrdersCollapsed).toEqual({
      collapsed: true,
      autoCollapsed: false,
      focusRailActive: false,
      routeKey: null,
    });
  });
});
