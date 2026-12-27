/**
 * The desktop is the gate for a paired phone: the relay activates a device the
 * moment the phone exchanges the code, so the seller's "It matches, approve" is
 * recorded here, in one small JSON file next to the data (no database table),
 * and the projection worker publishes ONLY for approved ids. A missing or
 * damaged file reads as "nobody approved": a phone then sees nothing (fail closed).
 */
import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { deriveInstallationKey } from "@/lib/crypto/key-hierarchy";
import { getMasterKey } from "@/lib/crypto/master-key";
import { dataRoot } from "@/lib/storage/data-root";

const MAX_DEVICES = 32;
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/;

export interface DeviceApprovalState {
  version: 1;
  /** Records of another workspace (restored copy, re-enrolment) are not honoured. */
  workspaceId: string;
  /** deviceId -> approved at (ms). */
  approved: Record<string, number>;
  /** deviceId -> pairing created at (ms), so the list can show "added". */
  created: Record<string, number>;
}

export function emptyDeviceApprovalState(workspaceId: string): DeviceApprovalState {
  return { version: 1, workspaceId, approved: {}, created: {} };
}

function cleanRecord(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [id, time] of Object.entries(value as Record<string, unknown>)) {
    if (ID.test(id) && typeof time === "number" && Number.isFinite(time) && Object.keys(out).length < MAX_DEVICES) {
      out[id] = time;
    }
  }
  return out;
}

export function parseDeviceApprovalState(raw: unknown, workspaceId: string): DeviceApprovalState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return emptyDeviceApprovalState(workspaceId);
  const value = raw as Record<string, unknown>;
  if (value.version !== 1 || value.workspaceId !== workspaceId) return emptyDeviceApprovalState(workspaceId);
  return { version: 1, workspaceId, approved: cleanRecord(value.approved), created: cleanRecord(value.created) };
}

export function withDeviceCreated(state: DeviceApprovalState, deviceId: string, now: number): DeviceApprovalState {
  if (!ID.test(deviceId)) return state;
  const created = { ...state.created, [deviceId]: now };
  const ids = Object.keys(created);
  for (const id of ids.slice(0, Math.max(0, ids.length - MAX_DEVICES))) delete created[id];
  return { ...state, created };
}

/** Approving twice keeps the first time (idempotent). */
export function withDeviceApproved(state: DeviceApprovalState, deviceId: string, now: number): DeviceApprovalState {
  if (!ID.test(deviceId) || state.approved[deviceId] !== undefined) return state;
  return { ...state, approved: { ...state.approved, [deviceId]: now } };
}

/** Wipes every local trace of a device (revoke). Removing an unknown id changes nothing. */
export function withoutDevice(state: DeviceApprovalState, deviceId: string): DeviceApprovalState {
  if (state.approved[deviceId] === undefined && state.created[deviceId] === undefined) return state;
  const approved = { ...state.approved };
  const created = { ...state.created };
  delete approved[deviceId];
  delete created[deviceId];
  return { ...state, approved, created };
}

export function approvedDeviceIds(state: DeviceApprovalState): ReadonlySet<string> {
  return new Set(Object.keys(state.approved));
}

export function deviceApprovalsPath(): string {
  return join(dataRoot(), "connected", "device-approvals-v1.json");
}

const APPROVAL_MAC_DOMAIN = "sahelflow.connected.device-approvals.mac.v1\0";
const HEX_32 = /^[0-9a-f]{32}$/i;

function normalize32HexIdentity(value: string, label: string): string {
  const trimmed = value.trim();
  if (HEX_32.test(trimmed)) return trimmed.toLowerCase();
  return createHash("sha256")
    .update(`sahelflow.connected.device-approvals.id.v1\0${label}\0`, "utf8")
    .update(trimmed, "utf8")
    .digest("hex")
    .slice(0, 32);
}

function isPackagedOrProductionRuntime(): boolean {
  if (process.env.SF_INSTALLATION_ROOT_SOURCE === "native-stdin-v1") return true;
  if (HEX_32.test(process.env.SF_RUNTIME_INSTANCE_ID ?? "")) return true;
  const isVitest =
    process.env.VITEST === "true" ||
    Boolean(process.env.VITEST_WORKER_ID || process.env.VITEST_POOL_ID);
  return process.env.NODE_ENV === "production" && !isVitest;
}

function resolveApprovalAuthKey(workspaceId: string): Buffer {
  const rawInstallationId = process.env.SF_INSTALLATION_ID?.trim() || "local-installation";
  let root: Buffer;
  try {
    root = getMasterKey();
  } catch (error) {
    if (isPackagedOrProductionRuntime()) {
      throw error;
    }
    root = createHash("sha256")
      .update("sahelflow.device-approvals.fallback.v1\0")
      .update(process.env.SF_TEST_ROOT ?? dataRoot(), "utf8")
      .digest();
  }
  return deriveInstallationKey(root, {
    workspaceId: normalize32HexIdentity(workspaceId, "workspace"),
    installationId: normalize32HexIdentity(rawInstallationId, "installation"),
    purpose: "connected-installation-authority",
    version: 1,
  }).key;
}

function canonicalApprovalMacPayload(state: DeviceApprovalState): string {
  const sortedRecord = (rec: Record<string, number>) =>
    Object.fromEntries(Object.entries(rec).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return JSON.stringify({
    version: state.version,
    workspaceId: state.workspaceId,
    approved: sortedRecord(state.approved),
    created: sortedRecord(state.created),
  });
}

function computeApprovalMac(state: DeviceApprovalState): string {
  const key = resolveApprovalAuthKey(state.workspaceId);
  return createHmac("sha256", key)
    .update(APPROVAL_MAC_DOMAIN, "utf8")
    .update(canonicalApprovalMacPayload(state), "utf8")
    .digest("hex");
}

function verifyApprovalMac(state: DeviceApprovalState, providedMac: unknown): boolean {
  if (typeof providedMac !== "string" || !/^[0-9a-f]{64}$/i.test(providedMac)) {
    return false;
  }
  const expected = Buffer.from(computeApprovalMac(state), "hex");
  const actual = Buffer.from(providedMac.toLowerCase(), "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export async function readDeviceApprovals(workspaceId: string): Promise<DeviceApprovalState> {
  try {
    const raw = JSON.parse(await readFile(deviceApprovalsPath(), "utf8")) as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return emptyDeviceApprovalState(workspaceId);
    }
    const parsed = parseDeviceApprovalState(raw, workspaceId);
    const mac = (raw as Record<string, unknown>).mac;
    if (!verifyApprovalMac(parsed, mac)) {
      return emptyDeviceApprovalState(workspaceId);
    }
    return parsed;
  } catch {
    return emptyDeviceApprovalState(workspaceId);
  }
}

async function writeDeviceApprovals(state: DeviceApprovalState): Promise<void> {
  const path = deviceApprovalsPath();
  const temporary = `${path}.${process.pid}.tmp`;
  const authenticated = { ...state, mac: computeApprovalMac(state) };
  await mkdir(join(path, ".."), { recursive: true });
  try {
    await writeFile(temporary, `${JSON.stringify(authenticated)}\n`, { encoding: "utf8", mode: 0o600 });
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

let queue: Promise<unknown> = Promise.resolve();

/** Read, change, write one at a time, so two requests cannot lose each other's change. */
export function updateDeviceApprovals(
  workspaceId: string,
  change: (state: DeviceApprovalState) => DeviceApprovalState,
): Promise<DeviceApprovalState> {
  const run = queue.then(async () => {
    const before = await readDeviceApprovals(workspaceId);
    const after = change(before);
    if (after !== before) await writeDeviceApprovals(after);
    return after;
  });
  queue = run.catch(() => undefined);
  return run;
}
