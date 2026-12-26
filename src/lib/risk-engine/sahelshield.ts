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

import { createHmac } from "node:crypto";

import type { ServiceContext } from "@/lib/data/service-base";
import { normalizePhoneForCapi } from "@/lib/marketing/ad-capi";

export const SAHELSHIELD_SETTING_KEY = "sahelshield_enabled";
const DEFAULT_NETWORK_PEPPER = "sahelflow-shield-dz-v1";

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
  pepper = process.env.SF_SAHELSHIELD_PEPPER || DEFAULT_NETWORK_PEPPER,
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

  // Optional remote zero-PII Cloudflare Worker lookup (fail-open 2.5s)
  const origin = process.env.SF_SAHELSHIELD_ORIGIN?.trim();
  if (origin) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch(
        `${origin.replace(/\/+$/, "")}/v1/sahelshield/lookup?h=${encodeURIComponent(phoneHash)}`,
        { signal: controller.signal },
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
      // Fail open to local reputation below
    } finally {
      clearTimeout(timer);
    }
  }

  // Local fallback from historical orders for this phone number
  const normalizedDigits = normalizePhoneForCapi(phone).replace(/^\+213/, "0");
  const localOrders = await context.prisma.order.findMany({
    where: {
      deletedAt: null,
      status: { in: ["delivered", "returned", "cancelled"] },
      customer: {
        phone: { in: [phone.trim(), normalizedDigits] },
      },
    },
    select: { status: true },
    take: 100,
  });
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
