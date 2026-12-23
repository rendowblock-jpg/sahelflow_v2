"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/monitoring/client-reporter";

/**
 * Captures uncaught runtime errors and unhandled promise rejections across the
 * entire webview/browser session and forwards them to automatic error reporting.
 */
export function ErrorTelemetryBridge() {
  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      const err =
        event.error instanceof Error
          ? event.error
          : new Error(event.message || "Uncaught window error");
      reportClientError(err, { source: "window.onerror" });
    };

    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      reportClientError(event.reason, { source: "window.unhandledrejection" });
    };

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onUnhandledRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
    };
  }, []);

  return null;
}
