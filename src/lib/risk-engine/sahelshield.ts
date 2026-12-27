/**
 * SahelShield — Opt-In Zero-PII Global Algerian COD Refuser Reputation Engine.
 *
 * Privacy guarantee:
 *  - Strictly OPT-IN (`sahelshield_enabled` setting, defaults to `false`).
 *  - Never transmits customer names, addresses, or raw phone numbers.
 *  - Computes an irreversible salted `HMAC-SHA256(networkPepper, +213...)`
 *    digest before querying or contributing anonymized delivery/refusal counts.
 *  - Fail-open (2.5s timeout): network unavailability never delays confirmation.
 */
import "server-only";

import { createHash, createHmac } from "node:crypto";
import type { ServiceContext } from "@/lib/data/service-base";
import { getMasterKey } from "@/lib/crypto/master-key";
import { normalizePhoneForCapi } from "@/lib/marketing/ad-capi";

export const SAHELSHIELD_SETTING_KEY = "sahelshield_enabled";
export const SAHELSHIELD_NETWORK_OPT_IN_KEY = "sahelshield_network_opt_in";

function localFallbackPepper(): string {
  try {
    return createHash("sha256")
      .update("sahelflow.sahelshield.local-pepper.v1\0")
      .update(getMasterKey())
      .digest("hex");
  } catch {
    return createHash("sha256")
      .update("sahelflow.sahelshield.local-pepper.test.v1\0")
      .update(process.env.SF_TEST_ROOT ?? process.cwd(), "utf8")
      .digest("hex");
  }
}

export interface SahelShieldSignal {
  enabled: boolean;
  phoneHash: string;
  deliveredCount: number;
  refusedCount: number;
  distinctShopsCount: number;
  riskDelta: number;
  verdict: "trusted" | "neutral" | "caution" | "high_risk";
}

export function hashPhoneForSahelShield(
  phone: string,
  pepper = process.env.SF_SAHELSHIELD_PEPPER?.trim() || localFallbackPepper(),
): string {
  const normalized = normalizePhoneForCapi(phone);
  if (!normalized) return "";
  return createHmac("sha256", pepper).update(normalized, "utf8").digest("hex");
}

/** Deterministic risk adjustment computed from anonymous delivery vs refusal counts. */
export function scoreSahelShieldSignal(input: {
  deliveredCount: number;
  refusedCount: number;
  distinctShopsCount: number;
}): { riskDelta: number; verdict: SahelShieldSignal["verdict"] } {
  const { deliveredCount, refusedCount, distinctShopsCount } = input;
  const total = deliveredCount + refusedCount;
  if (total === 0) return { riskDelta: 0, verdict: "neutral" };
  const refusalRate = refusedCount / total;

  if (refusedCount >= 3 && (distinctShopsCount >= 2 || refusalRate >= 0.6)) {
    return { riskDelta: 30, verdict: "high_risk" };
  }
  if (refusedCount >= 2 && refusalRate >= 0.4) {
    return { riskDelta: 18, verdict: "caution" };
  }
  if (deliveredCount >= 4 && refusedCount === 0) {
    return { riskDelta: -8, verdict: "trusted" };
  }
  return { riskDelta: 0, verdict: "neutral" };
}

export async function isSahelShieldEnabled(
  context: ServiceContext,
): Promise<boolean> {
  const row = await context.prisma.setting.findUnique({
    where: { key: SAHELSHIELD_SETTING_KEY },
  });
  return row?.value === "true";
}

export async function setSahelShieldEnabled(
  context: ServiceContext,
  enabled: boolean,
): Promise<void> {
  await context.prisma.setting.upsert({
    where: { key: SAHELSHIELD_SETTING_KEY },
    create: { key: SAHELSHIELD_SETTING_KEY, value: String(enabled) },
    update: { value: String(enabled) },
  });
}

export async function lookupSahelShieldReputation(
  context: ServiceContext,
  phone: string,
): Promise<SahelShieldSignal> {
  const enabled = await isSahelShieldEnabled(context);
  const phoneHash = hashPhoneForSahelShield(phone);
  if (!enabled || !phoneHash) {
    return {
      enabled,
      phoneHash,
      deliveredCount: 0,
      refusedCount: 0,
      distinctShopsCount: 0,
      riskDelta: 0,
      verdict: "neutral",
    };
  }

  // Optional remote lookup ONLY with explicit Law 18-07 network opt-in + server-secret pepper
  // and authenticated POST (never unauthenticated GET ?h=...).
  const origin = process.env.SF_SAHELSHIELD_ORIGIN?.trim();
  const serverPepper = process.env.SF_SAHELSHIELD_PEPPER?.trim();
  if (origin && serverPepper) {
    const optInRow = await context.prisma.setting.findUnique({
      where: { key: SAHELSHIELD_NETWORK_OPT_IN_KEY },
    });
    if (optInRow?.value === "true") {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      try {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        const bearer = process.env.SF_SAHELSHIELD_TOKEN?.trim();
        if (bearer) headers.Authorization = `Bearer ${bearer}`;
        const res = await fetch(
          `${origin.replace(/\/+$/, "")}/v1/sahelshield/lookup`,
          {
            method: "POST",
            headers,
            body: JSON.stringify({ phoneHash }),
            signal: controller.signal,
          },
        );
        if (res.ok) {
          const remote = (await res.json()) as {
            deliveredCount?: number;
            refusedCount?: number;
            distinctShopsCount?: number;
          };
          const deliveredCount = Math.max(0, Number(remote.deliveredCount ?? 0));
          const refusedCount = Math.max(0, Number(remote.refusedCount ?? 0));
          const distinctShopsCount = Math.max(0, Number(remote.distinctShopsCount ?? 0));
          const { riskDelta, verdict } = scoreSahelShieldSignal({
            deliveredCount,
            refusedCount,
            distinctShopsCount,
          });
          return {
            enabled: true,
            phoneHash,
            deliveredCount,
            refusedCount,
            distinctShopsCount,
            riskDelta,
            verdict,
          };
        }
      } catch {
        // Fail open to encrypted-DB local reputation below
      } finally {
        clearTimeout(timer);
      }
    }
  }

  // Local encrypted-DB reputation: resolve Customer via unique phone blind index
  // first, then query historical orders by customerId.
  const normalizedDigits = normalizePhoneForCapi(phone).replace(/^\+213/, "0");
  const phoneCandidates = Array.from(new Set([phone.trim(), normalizedDigits].filter(Boolean)));
  let matchedCustomerId: string | null = null;
  for (const candidate of phoneCandidates) {
    const found = await context.prisma.customer.findUnique({
      where: { phone: candidate },
      select: { id: true },
    });
    if (found?.id) {
      matchedCustomerId = found.id;
      break;
    }
  }
  const localOrders = matchedCustomerId
    ? await context.prisma.order.findMany({
        where: {
          deletedAt: null,
          customerId: matchedCustomerId,
          status: { in: ["delivered", "returned", "cancelled"] },
        },
        select: { status: true },
        take: 100,
      })
    : [];
  const deliveredCount = localOrders.filter((o) => o.status === "delivered").length;
  const refusedCount = localOrders.filter((o) => o.status === "returned").length;
  const distinctShopsCount = localOrders.length > 0 ? 1 : 0;
  const { riskDelta, verdict } = scoreSahelShieldSignal({
    deliveredCount,
    refusedCount,
    distinctShopsCount,
  });
  return {
    enabled: true,
    phoneHash,
    deliveredCount,
    refusedCount,
    distinctShopsCount,
    riskDelta,
    verdict,
  };
}
