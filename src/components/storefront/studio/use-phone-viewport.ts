import { useSyncExternalStore } from "react";

const PHONE_QUERY = "(max-width: 767px)";

function subscribe(onChange: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => undefined;
  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function snapshot(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(PHONE_QUERY).matches;
}

/** true below the md breakpoint; false on the server so hydration matches. */
const ULTRAWIDE_QUERY = "(min-width: 1536px)";

function subscribeUltrawide(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => undefined;
  }
  const query = window.matchMedia(ULTRAWIDE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function snapshotUltrawide(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(ULTRAWIDE_QUERY).matches
  );
}

export function usePhoneViewport(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}

/** true at >= 2xl (1536px); false on the server so hydration matches cleanly. */
export function useUltrawideViewport(): boolean {
  return useSyncExternalStore(subscribeUltrawide, snapshotUltrawide, () => false);
}
