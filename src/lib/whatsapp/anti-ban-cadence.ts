/**
 * Baileys Anti-Ban Human Cadence Guard.
 *
 * Meta's 2025–2026 anti-automation algorithms aggressively flag unofficial
 * WhatsApp Web sessions that fire bursts of automated messages. This guard
 * adds human-like randomized delays, enforces a configurable daily warm-up cap,
 * and computes a live Ban-Risk score so sellers know when to slow down or
 * upgrade to Official WhatsApp Business Cloud API (BYOK).
 */
import "server-only";

import type { ServiceContext } from "@/lib/data/service-base";

export interface AntiBanCadenceConfig {
  enabled: boolean;
  minDelayMs: number;
  maxDelayMs: number;
  dailyLimit: number;
}

export interface AntiBanRiskAssessment {
  level: "low" | "medium" | "high";
  sentToday: number;
  dailyLimit: number;
  remainingToday: number;
  cadenceEnabled: boolean;
}

export const DEFAULT_CADENCE_CONFIG: AntiBanCadenceConfig = {
  enabled: true,
  minDelayMs: 2500,
  maxDelayMs: 6500,
  dailyLimit: 120,
};

const CONFIG_KEY = "whatsapp_baileys_antiban_config";
const DAILY_COUNT_PREFIX = "whatsapp_baileys_daily_sent_";

function dayKey(now = new Date()): string {
  return `${DAILY_COUNT_PREFIX}${now.toISOString().slice(0, 10)}`;
}

export function normalizeCadenceConfig(
  raw: Partial<AntiBanCadenceConfig> | null | undefined,
): AntiBanCadenceConfig {
  const minDelayMs = Math.min(
    15_000,
    Math.max(1000, Math.round(raw?.minDelayMs ?? DEFAULT_CADENCE_CONFIG.minDelayMs)),
  );
  const maxDelayMs = Math.min(
    20_000,
    Math.max(minDelayMs, Math.round(raw?.maxDelayMs ?? DEFAULT_CADENCE_CONFIG.maxDelayMs)),
  );
  const dailyLimit = Math.min(
    1000,
    Math.max(10, Math.round(raw?.dailyLimit ?? DEFAULT_CADENCE_CONFIG.dailyLimit)),
  );
  return {
    enabled: raw?.enabled ?? DEFAULT_CADENCE_CONFIG.enabled,
    minDelayMs,
    maxDelayMs,
    dailyLimit,
  };
}

/** Deterministic-safe jitter helper (injectable RNG for unit tests). */
export function computeHumanDelayMs(
  config: AntiBanCadenceConfig,
  rng: () => number = Math.random,
): number {
  if (!config.enabled) return 0;
  const span = Math.max(0, config.maxDelayMs - config.minDelayMs);
  return config.minDelayMs + Math.round(span * Math.min(1, Math.max(0, rng())));
}

export function evaluateBanRisk(
  sentToday: number,
  config: AntiBanCadenceConfig,
): AntiBanRiskAssessment {
  const safeSent = Math.max(0, sentToday);
  const remainingToday = Math.max(0, config.dailyLimit - safeSent);
  const ratio = config.dailyLimit > 0 ? safeSent / config.dailyLimit : 1;

  let level: "low" | "medium" | "high" = "low";
  if (!config.enabled || ratio >= 0.85 || safeSent >= 250) {
    level = "high";
  } else if (ratio >= 0.55 || config.minDelayMs < 2000) {
    level = "medium";
  }

  return {
    level,
    sentToday: safeSent,
    dailyLimit: config.dailyLimit,
    remainingToday,
    cadenceEnabled: config.enabled,
  };
}

export async function loadAntiBanCadenceConfig(
  context: ServiceContext,
): Promise<AntiBanCadenceConfig> {
  const row = await context.prisma.setting.findUnique({ where: { key: CONFIG_KEY } });
  if (!row?.value) return DEFAULT_CADENCE_CONFIG;
  try {
    return normalizeCadenceConfig(JSON.parse(row.value) as Partial<AntiBanCadenceConfig>);
  } catch {
    return DEFAULT_CADENCE_CONFIG;
  }
}

export async function saveAntiBanCadenceConfig(
  context: ServiceContext,
  input: Partial<AntiBanCadenceConfig>,
): Promise<AntiBanCadenceConfig> {
  const normalized = normalizeCadenceConfig(input);
  await context.prisma.setting.upsert({
    where: { key: CONFIG_KEY },
    create: { key: CONFIG_KEY, value: JSON.stringify(normalized) },
    update: { value: JSON.stringify(normalized) },
  });
  return normalized;
}

export async function getBaileysAntiBanStatus(
  context: ServiceContext,
  now = new Date(),
): Promise<{ config: AntiBanCadenceConfig; risk: AntiBanRiskAssessment }> {
  const [config, countRow] = await Promise.all([
    loadAntiBanCadenceConfig(context),
    context.prisma.setting.findUnique({ where: { key: dayKey(now) } }),
  ]);
  const sentToday = Math.max(0, Number.parseInt(countRow?.value ?? "0", 10) || 0);
  return {
    config,
    risk: evaluateBanRisk(sentToday, config),
  };
}

export async function recordBaileysOutboundSend(
  context: ServiceContext,
  now = new Date(),
): Promise<{ allowed: boolean; delayMs: number; risk: AntiBanRiskAssessment; explicitConfig: boolean }> {
  const key = dayKey(now);
  const runAtomic = async (tx: ServiceContext["prisma"]) => {
    const [configRow, countRow] = await Promise.all([
      tx.setting.findUnique({ where: { key: CONFIG_KEY } }),
      tx.setting.findUnique({ where: { key } }),
    ]);
    let config = DEFAULT_CADENCE_CONFIG;
    if (configRow?.value) {
      try {
        config = normalizeCadenceConfig(
          JSON.parse(configRow.value) as Partial<AntiBanCadenceConfig>,
        );
      } catch {
        config = DEFAULT_CADENCE_CONFIG;
      }
    }
    const sentToday = Math.max(0, Number.parseInt(countRow?.value ?? "0", 10) || 0);
    const currentRisk = evaluateBanRisk(sentToday, config);
    if (config.enabled && sentToday >= config.dailyLimit) {
      return {
        allowed: false,
        delayMs: 0,
        risk: currentRisk,
        explicitConfig: Boolean(configRow?.value),
      };
    }
    const nextSent = sentToday + 1;
    await tx.setting.upsert({
      where: { key },
      create: { key, value: String(nextSent) },
      update: { value: String(nextSent) },
    });
    return {
      allowed: true,
      delayMs: computeHumanDelayMs(config),
      risk: evaluateBanRisk(nextSent, config),
      explicitConfig: Boolean(configRow?.value),
    };
  };
  if (typeof context.prisma.$transaction === "function") {
    return context.prisma.$transaction(async (tx) =>
      runAtomic(tx as unknown as ServiceContext["prisma"]),
    );
  }
  return runAtomic(context.prisma);
}
