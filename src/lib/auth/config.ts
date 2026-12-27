/**
 * Auth configuration — single source of truth for auth constants.
 */

export const AUTH_COOKIE = "sf_session";
export const AUTH_SECRET_ENV = "AUTH_SECRET";
export const AUTH_SECRET_SETTING_KEY = "auth_secret";
export const AUTH_PIN_SETTING_KEY = "auth_pin_hash";

/** Cryptographic cookie envelope; database authority expires sooner. */
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Maximum time since login or successful reauthentication. */
export const SESSION_OVERALL_TIMEOUT_MS = 24 * 60 * 60 * 1000;

/** Maximum seller inactivity before the session is rejected. */
export const SESSION_INACTIVITY_TIMEOUT_MS = 60 * 60 * 1000;

/** Avoid a database write on every authenticated request. */
export const SESSION_ACTIVITY_WRITE_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Maximum age of PIN proof accepted for a high-risk action (AI keys, delivery
 * credentials, backups, export and erase, team settings, ...).
 *
 * Founder decision, 3 Nov 2026: the PIN typed at sign-in opens the whole app and
 * nothing asks for it again while the sign-in lives. So the window is the
 * sign-in's own lifetime (imported, not copied): a live session IS the PIN
 * proof, and the 24 h absolute and 1 h inactivity limits above still end it.
 * To tighten again, lower this one constant (it was 10 minutes) or pass a
 * smaller window to `requireRecentReauthentication(maxAgeMs)` at one call site.
 */
export const SENSITIVE_REAUTH_WINDOW_MS = SESSION_OVERALL_TIMEOUT_MS;

/** Exact public API routes. No child route inherits public access. */
export const PUBLIC_API_ROUTES: readonly string[] = [
  "/api/auth/login",
  "/api/auth/logout",
  "/api/auth/setup",
  "/api/auth/status",
  "/api/auth/invitations/accept",
  "/api/health",
  "/api/storefront/submit",
  // FD-061 EX-4: buyer-facing checkout gates (a shopper has no account).
  "/api/storefront/gates/public",
  "/api/storefront/otp/send",
  "/api/storefront/otp/verify",
  // FD-061 EX-4 buyer-side calls from the public storefront: the reward
  // preview (read-only, scoped to the slug's active offers), the abandoned-
  // cart capture (rate-limited, always 204) and the order-verified review
  // (rate-limited, orderNumber + phone). They were missing here, so every
  // shopper got 401. Moderation (/api/storefront/reviews/[id]/…) stays private.
  "/api/storefront/offers/evaluate",
  "/api/storefront/cart-capture",
  "/api/storefront/reviews",
  "/api/telemetry/client-error", // bounded, PII-scrubbed crash reporting (works on /login & /setup)
  "/api/reports/daily", // self-protects via x-cron-secret
  "/api/whatsapp/cloud/webhook", // Meta Cloud API webhook: GET hub.verify_token + POST X-Hub-Signature-256 HMAC
];

/** Public page roots retained as repository-visible authority. */
export const PUBLIC_PAGES: readonly string[] = [
  "/login",
  "/setup",
  "/join",
  "/storefront",
];

const EXACT_PUBLIC_PAGES = new Set(["/login", "/setup", "/join"]);
const PUBLIC_PAGE_PREFIXES: readonly string[] = ["/storefront"];

/** Check if a pathname is one explicitly public API route. */
export function isPublicApiRoute(pathname: string): boolean {
  return PUBLIC_API_ROUTES.includes(pathname);
}

/**
 * Login, setup and invitation enrollment are exact public pages. Only storefront
 * intentionally exposes descendants, so future auth child routes are protected
 * by default.
 */
export function isPublicPage(pathname: string): boolean {
  return (
    EXACT_PUBLIC_PAGES.has(pathname) ||
    PUBLIC_PAGE_PREFIXES.some(
      (page) => pathname === page || pathname.startsWith(page + "/"),
    )
  );
}
