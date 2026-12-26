/**
 * Smart Algerian Carrier Comparator.
 *
 * Ranks all configured carriers for a destination wilaya + delivery mode
 * (Home vs Stop-Desk) using:
 *   1. Live carrier delivery fee (when certified & exposed by the provider)
 *   2. Real historical delivery success rate (%) for that wilaya from local SQLite
 *   3. Average delivery duration (hours) for that wilaya
 */
import "server-only";

import type { ServiceContext } from "@/lib/data/service-base";
import { carrierWilayaName } from "@/lib/delivery/carrier-wilaya";
import {
  getDeliveryAdapter,
  hasDeliveryCredentials,
  loadDeliveryCredentials,
  PROVIDERS,
} from "./index";
import { assertProviderCapability } from "./provider-capability";
import type { DeliveryProvider } from "./types";

export interface CarrierComparisonOption {
  provider: DeliveryProvider;
  displayName: string;
  configured: boolean;
  available: boolean;
  cost: number | null;
  estimatedDays: string | null;
  historicalTotal: number;
  historicalDelivered: number;
  deliveryRatePct: number | null;
  avgDeliveryHours: number | null;
  recommended: boolean;
  badges: Array<"recommended" | "cheapest" | "highest_delivery_rate">;
  error?: string;
}

export interface CarrierComparisonResult {
  wilaya: string;
  carrierWilaya: string;
  deliveryType: "home" | "stopdesk";
  options: CarrierComparisonOption[];
}

export async function compareCarriersForDestination(
  context: ServiceContext,
  params: {
    wilaya: string;
    commune?: string;
    weight: number;
    codAmount: number;
    deliveryType: "home" | "stopdesk";
    fromWilaya?: string;
  },
): Promise<CarrierComparisonResult> {
  const carrierWilaya = carrierWilayaName(params.wilaya);
  const fromCarrierWilaya = params.fromWilaya
    ? carrierWilayaName(params.fromWilaya)
    : undefined;

  // 1. Aggregate local historical carrier delivery rate for this wilaya
  const historicalRows = await context.prisma.delivery.findMany({
    where: {
      deletedAt: null,
      status: { in: ["delivered", "returned", "refused", "failed"] },
      order: {
        deletedAt: null,
        OR: [{ wilaya: params.wilaya }, { wilaya: carrierWilaya }],
      },
    },
    select: {
      provider: true,
      status: true,
      createdAt: true,
      updatedAt: true,
    },
    take: 2000,
  });

  const statsByProvider = new Map<
    string,
    { total: number; delivered: number; totalHours: number }
  >();
  for (const row of historicalRows) {
    const key = row.provider === "noest" ? "ecotrack" : row.provider;
    const entry = statsByProvider.get(key) ?? {
      total: 0,
      delivered: 0,
      totalHours: 0,
    };
    entry.total += 1;
    if (row.status === "delivered") {
      entry.delivered += 1;
      const hours = Math.max(
        1,
        (row.updatedAt.getTime() - row.createdAt.getTime()) / (1000 * 60 * 60),
      );
      entry.totalHours += hours;
    }
    statsByProvider.set(key, entry);
  }

  // 2. Query all configured carriers in parallel
  const options = await Promise.all(
    PROVIDERS.map(async (provider): Promise<CarrierComparisonOption> => {
      const configured = await hasDeliveryCredentials(context, provider);
      const stats = statsByProvider.get(provider);
      const historicalTotal = stats?.total ?? 0;
      const historicalDelivered = stats?.delivered ?? 0;
      const deliveryRatePct =
        historicalTotal > 0
          ? Math.round((historicalDelivered / historicalTotal) * 100)
          : null;
      const avgDeliveryHours =
        historicalDelivered > 0 && stats
          ? Math.round(stats.totalHours / historicalDelivered)
          : null;

      const adapter = getDeliveryAdapter(provider);
      if (!configured) {
        return {
          provider,
          displayName: adapter.name,
          configured: false,
          available: false,
          cost: null,
          estimatedDays: null,
          historicalTotal,
          historicalDelivered,
          deliveryRatePct,
          avgDeliveryHours,
          recommended: false,
          badges: [],
        };
      }

      const credentials = await loadDeliveryCredentials(context, provider);
      const displayName = credentials.carrierName?.trim() || adapter.name;

      try {
        await assertProviderCapability(context, provider, "fees");
        const estimate = await adapter.estimateCost(
          {
            wilaya: carrierWilaya,
            commune: params.commune,
            weight: params.weight,
            codAmount: params.codAmount,
            deliveryType: params.deliveryType,
            fromWilaya: fromCarrierWilaya,
          },
          credentials,
        );
        return {
          provider,
          displayName,
          configured: true,
          available: estimate.available,
          cost: estimate.available ? estimate.cost : null,
          estimatedDays: estimate.estimatedDays ?? null,
          historicalTotal,
          historicalDelivered,
          deliveryRatePct,
          avgDeliveryHours,
          recommended: false,
          badges: [],
          error: estimate.error,
        };
      } catch (error) {
        return {
          provider,
          displayName,
          configured: true,
          available: false,
          cost: null,
          estimatedDays: null,
          historicalTotal,
          historicalDelivered,
          deliveryRatePct,
          avgDeliveryHours,
          recommended: false,
          badges: [],
          error: error instanceof Error ? error.message : "Fee check unavailable",
        };
      }
    }),
  );

  // 3. Tag cheapest, highest delivery rate, and overall recommended
  const priced = options.filter((o) => o.available && o.cost !== null);
  if (priced.length > 0) {
    const minCost = Math.min(...priced.map((o) => o.cost ?? Infinity));
    for (const o of priced) {
      if (o.cost === minCost) o.badges.push("cheapest");
    }
  }

  const rated = options.filter(
    (o) => o.configured && o.historicalTotal >= 3 && o.deliveryRatePct !== null,
  );
  if (rated.length > 0) {
    const maxRate = Math.max(...rated.map((o) => o.deliveryRatePct ?? 0));
    for (const o of rated) {
      if (o.deliveryRatePct === maxRate) o.badges.push("highest_delivery_rate");
    }
  }

  // Composite score: higher delivery rate (+2 per %) beats slightly higher cost (-1 per 50 DZD)
  const rankable = options.filter((o) => o.configured && (o.available || o.historicalTotal > 0));
  if (rankable.length > 0) {
    const best = [...rankable].sort((a, b) => {
      const scoreA =
        (a.deliveryRatePct ?? 75) * 2 - (a.cost ?? 700) / 50 + (a.available ? 10 : 0);
      const scoreB =
        (b.deliveryRatePct ?? 75) * 2 - (b.cost ?? 700) / 50 + (b.available ? 10 : 0);
      return scoreB - scoreA;
    })[0];
    if (best) {
      best.recommended = true;
      best.badges.unshift("recommended");
    }
  }

  options.sort((a, b) => {
    if (a.recommended !== b.recommended) return a.recommended ? -1 : 1;
    if (a.configured !== b.configured) return a.configured ? -1 : 1;
    if (a.available !== b.available) return a.available ? -1 : 1;
    return (a.cost ?? Infinity) - (b.cost ?? Infinity);
  });

  return {
    wilaya: params.wilaya,
    carrierWilaya,
    deliveryType: params.deliveryType,
    options,
  };
}
