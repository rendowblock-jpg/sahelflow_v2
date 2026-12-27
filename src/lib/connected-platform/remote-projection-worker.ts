import "server-only";

import { logger } from "@/lib/logger";

import { isConnectedIdleState } from "./worker-idle";

const WORKER_KEY = Symbol.for("sahelflow.connected-projection-worker.v1");
const REFRESH_INTERVAL_MS = 8 * 60 * 1000;
const KICK_DELAY_MS = 500;
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/;
// C2: escalate to error-level logging after ~24 minutes of continuously
// failing ticks (3 × 8min refresh cadence) — persistent projection failures
// mean desktop dashboards silently drift from server truth.
const ESCALATE_AFTER_CONSECUTIVE_FAILURES = 3;

type WorkerState = {
  running: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  /** Runs the next tick soon (after the seller approved a phone). */
  kick: (() => void) | null;
};
type WorkerGlobal = typeof globalThis & { [WORKER_KEY]?: WorkerState };

type DeviceRow = Readonly<{ deviceId: string; memberId: string }>;

function parseDevice(value: unknown): DeviceRow | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const deviceId = String(row.device_id ?? "");
  const memberId = String(row.member_id ?? "");
  if (!ID.test(deviceId) || !ID.test(memberId)) return null;
  return Object.freeze({ deviceId, memberId });
}

export function startConnectedProjectionWorker(): void {
  const workerGlobal = globalThis as WorkerGlobal;
  if (workerGlobal[WORKER_KEY]) return;
  const state: WorkerState = { running: false, timer: null, kick: null };
  workerGlobal[WORKER_KEY] = state;
  let consecutiveFailures = 0;
  // Resting state: no connected capability on the licence, or no phone enrolled. Say so once, not every tick.
  let idle = false;

  const schedule = () => {
    state.timer = setTimeout(() => void tick(), REFRESH_INTERVAL_MS);
    state.timer.unref?.();
  };
  const tick = async () => {
    if (state.running) {
      schedule();
      return;
    }
    state.running = true;
    try {
      const [
        { db, shopContext },
        { requireLicenseEntitlement },
        { loadConnectedRuntimeIfEnrolled },
        { trustedActorForRemoteCommand },
        { publishRemoteDashboardProjection },
        { publishRemoteOrdersProjection },
        { publishRemoteConversationsProjection },
        { publishRemoteCatalogProjection },
        { publishRemoteAutonomousVaultProjection },
        { approvedDeviceIds, readDeviceApprovals },
      ] = await Promise.all([
        import("@/lib/db"),
        import("@/lib/license/license-authority"),
        import("./runtime"),
        import("@/lib/identity/trusted-actor"),
        import("./desktop-projection"),
        import("./orders-projection"),
        import("./conversations-projection"),
        import("./catalog-projection"),
        import("./autonomous-vault-projection"),
        import("./device-approvals"),
      ]);
      await requireLicenseEntitlement("sahelflow.connected", shopContext);
      if (idle) logger.info("connected.projection_worker.resumed");
      idle = false;
      const runtime = await loadConnectedRuntimeIfEnrolled({ prisma: db, shop: shopContext });
      if (!runtime) return;
      const enrolled = await runtime.client.listDevices(shopContext.workspaceId);
      // The relay activates a phone at once; the seller's approval on this
      // desktop is the gate. A pending phone gets no projection and no policy.
      const approvedIds = approvedDeviceIds(await readDeviceApprovals(shopContext.workspaceId));
      await publishToApprovedDevices({
        devices: enrolled.devices.map(parseDevice).filter((value): value is DeviceRow => value !== null),
        approvedIds,
        publish: async (device) => {
          const actorContext = await trustedActorForRemoteCommand(
            device.memberId,
            device.deviceId,
            shopContext,
          );
          const common = {
            client: runtime.client,
            desktopKeys: runtime.desktopKeys,
            actorContext,
            deviceId: device.deviceId,
          };
          await publishDeviceKinds({
            dashboard: () => publishRemoteDashboardProjection(common),
            orders: () => publishRemoteOrdersProjection(common),
            conversations: () => publishRemoteConversationsProjection(common),
            catalog: () => publishRemoteCatalogProjection(common),
            autonomousVault: () => publishRemoteAutonomousVaultProjection(common),
            onSecondaryFailure: (kind, kindError) => {
              logger.warn("connected.projection_worker.kind_failed", {
                kind,
                deviceId: device.deviceId,
                reason: kindError instanceof Error ? kindError.message : String(kindError),
              });
            },
          });
        },
        onFailure: async (device, deviceError) => {
          // C2: a device-scoped publish failure was invisible. The policy
          // invalidation below stays fail-closed; the warn keeps the affected
          // device identifiable in the log.
          logger.warn("connected.projection_worker.device_failed", {
            deviceId: device.deviceId,
            memberId: device.memberId,
            reason: deviceError instanceof Error ? deviceError.message : String(deviceError),
          });
          try {
            await runtime.client.invalidateMemberCommandPolicies(
              shopContext.workspaceId,
              device.memberId,
            );
          } catch {
            // Policy TTL remains fail-closed; desktop execution revalidates durable authority.
          }
        },
      });
      consecutiveFailures = 0;
    } catch (error) {
      if (isConnectedIdleState(error)) {
        // Not entitled or not enrolled is the normal resting state (worker-idle.ts), as for the command worker.
        if (!idle) logger.info("connected.projection_worker.idle");
        idle = true;
        consecutiveFailures = 0;
        return;
      }
      idle = false;
      // C2: the silent catch made projection drift invisible. Connected
      // operation stays optional for permanent local work and the next tick
      // retries; the classified log keeps persistent failures visible.
      consecutiveFailures += 1;
      const detail = {
        name: error instanceof Error ? error.name : undefined,
        message: error instanceof Error ? error.message : String(error),
        consecutiveFailures,
      };
      if (consecutiveFailures >= ESCALATE_AFTER_CONSECUTIVE_FAILURES) {
        logger.error("connected.projection_worker.tick_failed_repeatedly", error, detail);
      } else {
        logger.warn("connected.projection_worker.tick_failed", detail);
      }
    } finally {
      state.running = false;
      schedule();
    }
  };

  state.kick = () => {
    if (state.running) return;
    if (state.timer) clearTimeout(state.timer);
    state.timer = setTimeout(() => void tick(), KICK_DELAY_MS);
    state.timer.unref?.();
  };
  state.timer = setTimeout(() => void tick(), 2_000);
  state.timer.unref?.();
}

/** Asks the running worker to publish soon instead of at the next 8-minute tick. No-op when not started. */
export function kickConnectedProjectionWorker(): void {
  (globalThis as WorkerGlobal)[WORKER_KEY]?.kick?.();
}

/**
 * One device, all kinds. The dashboard goes first: it also stores the command
 * policy, so its failure stops the device (the caller invalidates the policy).
 * Orders and conversations fail alone and never stop each other or the policy.
 */
export async function publishDeviceKinds(input: Readonly<{
  dashboard: () => Promise<unknown>;
  orders: () => Promise<unknown>;
  conversations: () => Promise<unknown>;
  catalog?: () => Promise<unknown>;
  autonomousVault?: () => Promise<unknown>;
  onSecondaryFailure: (
    kind: "orders" | "conversations" | "catalog" | "autonomous_vault",
    error: unknown,
  ) => void;
}>): Promise<void> {
  await input.dashboard();
  const secondary: Array<
    readonly [
      "orders" | "conversations" | "catalog" | "autonomous_vault",
      () => Promise<unknown>,
    ]
  > = [
    ["orders", input.orders],
    ["conversations", input.conversations],
  ];
  if (input.catalog) secondary.push(["catalog", input.catalog]);
  if (input.autonomousVault) secondary.push(["autonomous_vault", input.autonomousVault]);
  for (const [kind, publish] of secondary) {
    try {
      await publish();
    } catch (error) {
      input.onSecondaryFailure(kind, error);
    }
  }
}

export type PublishToApprovedResult = Readonly<{ published: string[]; skippedPending: string[]; failed: string[] }>;

/** Publishes for approved devices only. One device failing never stops the others. */
export async function publishToApprovedDevices<T extends { deviceId: string }>(input: Readonly<{
  devices: readonly T[];
  approvedIds: ReadonlySet<string>;
  publish: (device: T) => Promise<void>;
  onFailure: (device: T, error: unknown) => Promise<void> | void;
}>): Promise<PublishToApprovedResult> {
  const result: { published: string[]; skippedPending: string[]; failed: string[] } = { published: [], skippedPending: [], failed: [] };
  for (const device of input.devices) {
    if (!input.approvedIds.has(device.deviceId)) {
      result.skippedPending.push(device.deviceId);
      continue;
    }
    try {
      await input.publish(device);
      result.published.push(device.deviceId);
    } catch (error) {
      result.failed.push(device.deviceId);
      await input.onFailure(device, error);
    }
  }
  return result;
}
