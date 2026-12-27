export type D1RunResult = {
  success: boolean;
  meta?: { changes?: number; last_row_id?: number };
};

export type D1AllResult<T> = { success: boolean; results?: T[] };

export type D1Statement = {
  bind: (...values: unknown[]) => D1Statement;
  first: <T>() => Promise<T | null>;
  all: <T>() => Promise<D1AllResult<T>>;
  run: () => Promise<D1RunResult>;
};

export type D1Database = {
  prepare: (query: string) => D1Statement;
  batch: (statements: D1Statement[]) => Promise<D1RunResult[]>;
};

export type ServiceFetcher = { fetch: (request: Request) => Promise<Response> };
export type RateLimiter = {
  limit: (input: { key: string }) => Promise<{ success: boolean }>;
};

/** The part of an R2 bucket the photo upload needs. */
export type MediaBucket = {
  put: (
    key: string,
    value: ArrayBuffer,
    options?: {
      httpMetadata?: { contentType?: string; cacheControl?: string };
      customMetadata?: Record<string, string>;
      onlyIf?: { etagDoesNotMatch?: string };
    },
  ) => Promise<unknown>;
  delete?: (key: string | string[]) => Promise<void>;
  list?: (options?: { prefix?: string; limit?: number; cursor?: string }) => Promise<{
    objects: Array<{ key: string }>;
    truncated: boolean;
    cursor?: string;
  }>;
};

export interface StorefrontWorkerEnvironment {
  DB: D1Database;
  /** Sellers' product photos. Absent where photo hosting is not set up (uploads then answer 503). */
  MEDIA?: MediaBucket;
  /** https origin that serves the bucket (an R2 custom domain), for example https://media.sahelflow.com */
  MEDIA_ORIGIN?: string;
  /** Account-wide ceiling for all stored photos, in bytes (a number as text). Default 9 GB. */
  MEDIA_GLOBAL_CAP_BYTES?: string;
  CONTROL: ServiceFetcher;
  /** Shared secret authenticating internal storefront -> connected Service Binding calls (P0-6). */
  INTERNAL_SERVICE_SECRET?: string;
  CHECKOUT_RATE_LIMITER: RateLimiter;
  /** Optional second limiter keyed on the shop alone (all buyers together). Absent: no shop-wide limit. */
  CHECKOUT_SHOP_RATE_LIMITER?: RateLimiter;
  /** Cloudflare Turnstile secret. Absent (the default): no challenge, nothing calls Cloudflare. */
  TURNSTILE_SECRET?: string;
  /** Cloudflare Turnstile public site key. Absent (the default): no widget rendered or script loaded. */
  TURNSTILE_SITE_KEY?: string;
  /** Optional HMAC secret for server-issued checkout form timestamp tokens (P1-21). */
  FORM_TOKEN_SECRET?: string;
  /** Emergency kill switch: set to "1" to ignore stored offer ladders during checkout and page render. */
  OFFERS_PRICING_DISABLED?: string;
}

export type StorefrontRow = {
  storefront_id: string;
  workspace_id: string;
  shop_id: string;
  slug: string;
  receipt_encryption_public_key: string;
  active_release_id: string | null;
  state: "active" | "paused";
};

export type ReleaseRow = {
  release_id: string;
  storefront_id: string;
  parent_release_id: string | null;
  template_id: import("./shared").TemplateId;
  locale: "ar" | "fr" | "en";
  artifact_json: string;
  artifact_digest: string;
};

export type AllocationRow = {
  item_key: string;
  unit_price_dzd: number;
  remaining_quantity: number;
  offers_json?: string | null;
};

export type ReceiptState = "received" | "imported" | "rejected" | "reconciled";

export type ReceiptRow = {
  relay_sequence: number;
  receipt_id: string;
  storefront_id: string;
  release_id: string;
  idempotency_key: string;
  request_digest: string;
  state: ReceiptState;
  canonical_order_ref: string | null;
  result_digest: string | null;
  total_dzd: number;
  completed_at: string | null;
};
