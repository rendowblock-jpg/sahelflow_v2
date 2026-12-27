import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

const WS_GRANT_PURPOSE = "sahelflow/whatsapp/websocket-grant/v1";
const PROVIDER_ACCOUNT_PURPOSE = "sahelflow/whatsapp/provider-account/v1";
export const SIDECAR_WS_GRANT_TTL_MS = 30_000;
const MIN_TTL_MS = 5_000;
const MAX_TTL_MS = 60_000;
const DURABLE_EFFECT_PATTERN =
  /^wa:[0-9a-f]{32}:([0-9a-f]{64}):(text|image|video|document|voice|daily-report):[A-Za-z0-9_-]{1,80}$/;

interface WebSocketGrantPayload {
  v: 1;
  exp: number;
  sub: string;
  nonce: string;
}

export interface VerifiedWebSocketGrant {
  expiresAt: number;
  subject: string;
  nonce?: string;
}

const MAX_CONSUMED_WS_NONCES = 2_048;
const consumedWsGrantNonces = new Map<string, number>();

export function consumeSidecarWebSocketGrantNonce(
  nonce: string,
  expiresAt: number,
  now = Date.now(),
): boolean {
  for (const [key, exp] of consumedWsGrantNonces) {
    if (exp <= now) consumedWsGrantNonces.delete(key);
  }
  if (consumedWsGrantNonces.has(nonce)) {
    return false;
  }
  if (consumedWsGrantNonces.size >= MAX_CONSUMED_WS_NONCES) {
    const oldest = consumedWsGrantNonces.keys().next().value;
    if (oldest) consumedWsGrantNonces.delete(oldest);
  }
  consumedWsGrantNonces.set(nonce, expiresAt);
  return true;
}

function assertRestToken(restToken: string): void {
  if (restToken.length < 16) {
    throw new Error("Sidecar REST token is too short");
  }
}

function normalizedSubject(subject: string): string {
  const value = subject.trim();
  if (!value || value.length > 200) {
    throw new Error("WebSocket grant subject is invalid");
  }
  return value;
}

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, "utf8");
  const rightBuffer = Buffer.from(right, "utf8");
  return (
    leftBuffer.length === rightBuffer.length &&
    timingSafeEqual(leftBuffer, rightBuffer)
  );
}

function signature(restToken: string, encodedPayload: string): string {
  return createHmac("sha256", restToken)
    .update(WS_GRANT_PURPOSE)
    .update("\0")
    .update(encodedPayload)
    .digest("base64url");
}

export function normalizeWhatsAppAccountId(accountId: string): string {
  const localPart = accountId.trim().split("@")[0] ?? "";
  const primary = localPart.split(":")[0] ?? "";
  const digits = primary.replace(/\D/g, "");
  if (!/^\d{6,20}$/.test(digits)) {
    throw new Error("WhatsApp account identity is invalid");
  }
  return digits;
}

/**
 * Whether two provider ids name the same paired account. The hash that scopes
 * every ingress and effect key reads only the phone number, so this must too:
 * a relink brings the same number back under a new device index, and a raw
 * string compare would refuse every record spooled before it.
 * Equal strings stay equal, so nothing accepted before is refused now.
 */
export function isSameWhatsAppAccount(left: string, right: string): boolean {
  if (left === right) return true;
  try {
    return (
      normalizeWhatsAppAccountId(left) === normalizeWhatsAppAccountId(right)
    );
  } catch {
    return false;
  }
}

export function hashWhatsAppAccountId(accountId: string): string {
  return createHash("sha256")
    .update(PROVIDER_ACCOUNT_PURPOSE)
    .update("\0")
    .update(normalizeWhatsAppAccountId(accountId))
    .digest("hex");
}

export function getWhatsAppEffectAccountHash(effectKey: string): string | null {
  return DURABLE_EFFECT_PATTERN.exec(effectKey)?.[1] ?? null;
}

export function effectKeyMatchesWhatsAppAccount(
  effectKey: string,
  accountId: string,
): boolean {
  const expected = getWhatsAppEffectAccountHash(effectKey);
  if (!expected) return false;
  try {
    return safeEqual(expected, hashWhatsAppAccountId(accountId));
  } catch {
    return false;
  }
}

export function createSidecarWebSocketGrant(
  restToken: string,
  subject: string,
  now = Date.now(),
  ttlMs = SIDECAR_WS_GRANT_TTL_MS,
): string {
  assertRestToken(restToken);
  if (!Number.isFinite(now) || !Number.isInteger(now)) {
    throw new Error("WebSocket grant clock is invalid");
  }
  if (!Number.isInteger(ttlMs) || ttlMs < MIN_TTL_MS || ttlMs > MAX_TTL_MS) {
    throw new Error("WebSocket grant lifetime is invalid");
  }
  const payload: WebSocketGrantPayload = {
    v: 1,
    exp: now + ttlMs,
    sub: normalizedSubject(subject),
    nonce: randomBytes(16).toString("hex"),
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  return `${encoded}.${signature(restToken, encoded)}`;
}

export function verifySidecarWebSocketGrant(
  grant: string,
  restToken: string,
  now = Date.now(),
): VerifiedWebSocketGrant | null {
  try {
    assertRestToken(restToken);
    if (grant.length > 1024) return null;
    const parts = grant.split(".");
    if (parts.length !== 2) return null;
    const [encoded, suppliedSignature] = parts;
    if (!encoded || !suppliedSignature) return null;
    if (!safeEqual(suppliedSignature, signature(restToken, encoded))) return null;

    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    ) as Partial<WebSocketGrantPayload>;
    if (
      parsed.v !== 1 ||
      !Number.isSafeInteger(parsed.exp) ||
      typeof parsed.sub !== "string" ||
      !parsed.sub ||
      parsed.sub.length > 200 ||
      typeof parsed.nonce !== "string" ||
      !/^[0-9a-f]{32}$/.test(parsed.nonce)
    ) {
      return null;
    }
    if (parsed.exp <= now || parsed.exp > now + MAX_TTL_MS) return null;
    return { expiresAt: parsed.exp, subject: parsed.sub, nonce: parsed.nonce };
  } catch {
    return null;
  }
}
