import {
  CONNECTED_CIPHER_ALGORITHM_V2,
  CONNECTED_PROTOCOL_VERSION,
  CONNECTED_SIGNATURE_ALGORITHM,
  buildTokenRotationProof,
  computeKeyFingerprint,
  createConnectedEnvelopeV2,
  generateDeviceKeyBundle,
  openConnectedEnvelopeV2,
  randomHex,
  verifyDesktopKeyProof,
  type ConnectedEnvelope,
  type DeviceKeyBundle,
  type ParsedPairingCode,
} from "@/crypto/e2ee";
import { deleteSecure, readSecureJson, writeSecureJson } from "@/crypto/keystore";
import {
  loadEncryptedVault,
  readSyncMeta,
  saveEncryptedVault,
  writeSyncMeta,
} from "@/storage/db";
import type {
  AutonomousVault,
  CarrierCredential,
  CarrierId,
  DashboardProjectionMetrics,
  DesktopExecutableCommandKind,
  MobileConversation,
  MobileOrder,
  MobileProduct,
  OrderStatus,
  OutboxCommand,
  PairingCredentials,
} from "@/storage/types";

const KEYS_STORAGE = "sf.mobile.keys.v2";
const CREDS_STORAGE = "sf.mobile.creds.v2";

const PROJECTION_KINDS = [
  "dashboard",
  "orders",
  "conversations",
  "catalog",
  "autonomous_vault",
] as const;

const DESKTOP_EXECUTABLE_COMMANDS = new Set<string>([
  "command.orders.confirm",
  "command.orders.reject",
  "command.comments.write",
  "command.messages.reply",
  "command.deliveries.record_direct",
]);

const COMMAND_TTL_MS: Record<DesktopExecutableCommandKind, number> = {
  "command.messages.reply": 4 * 60 * 60_000,
  "command.orders.confirm": 12 * 60 * 60_000,
  "command.orders.reject": 12 * 60 * 60_000,
  "command.comments.write": 24 * 60 * 60_000,
  "command.deliveries.record_direct": 24 * 60 * 60_000,
};

const CARRIER_IDS = new Set<CarrierId>([
  "yalidine",
  "guepex",
  "zr_express",
  "ecotrack",
  "noest",
]);

const DEFAULT_CARRIER_URLS: Record<CarrierId, string> = {
  yalidine: "https://api.yalidine.app/v1",
  guepex: "https://api.guepex.app/v1",
  zr_express: "https://procolis.com/api_v1",
  ecotrack: "https://api.ecotrack.dz/api/v1/create/order",
  noest: "https://app.noest-dz.com/api/public/create/order",
};

const DEFAULT_CARRIER_LABELS: Record<CarrierId, string> = {
  yalidine: "Yalidine",
  guepex: "Guepex",
  zr_express: "ZR Express",
  ecotrack: "EcoTrack",
  noest: "NOEST",
};

export interface RelaySyncBundle {
  orders?: MobileOrder[];
  products?: MobileProduct[];
  conversations?: MobileConversation[];
  vault?: AutonomousVault;
  dashboardMetrics?: DashboardProjectionMetrics;
  pcOnline: boolean;
  lastPcSyncAt: string | null;
  revoked?: boolean;
}

export interface FlushOutboxResult {
  sentIds: string[];
  conflictIds: string[];
  rejectedIds: string[];
  revoked: boolean;
}

function mapDesktopOrderStatus(raw: string): OrderStatus {
  const lower = raw.toLowerCase();
  if (lower === "confirmed" || lower === "ready") return "confirmed";
  if (lower === "dispatched" || lower === "shipped" || lower === "in_transit") return "dispatched";
  if (lower === "delivered") return "delivered";
  if (lower === "returned" || lower === "refused") return "returned";
  if (lower === "cancelled" || lower === "rejected") return "cancelled";
  return "pending";
}

function mapOrdersProjection(payload: unknown): MobileOrder[] | null {
  if (!payload || typeof payload !== "object") return null;
  const rows = (payload as { orders?: unknown }).orders;
  if (!Array.isArray(rows)) return null;
  const out: MobileOrder[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const id = String(r.id ?? "");
    const orderNumber = String(r.orderNumber ?? "");
    if (!id || !orderNumber) continue;
    const itemsRaw = Array.isArray(r.items) ? r.items : [];
    const total = Number(r.totalPrice ?? 0);
    const createdAt = String(r.createdAt ?? new Date().toISOString());
    out.push({
      id,
      orderNumber,
      version: Number.isSafeInteger(Number(r.version)) ? Number(r.version) : 1,
      noteVersion: Number.isSafeInteger(Number(r.noteVersion)) ? Number(r.noteVersion) : 0,
      customerName: String(r.customerName ?? orderNumber),
      customerPhone: String(r.phone ?? ""),
      wilayaCode: String(r.wilaya ?? "16").replace(/\D/g, "").slice(0, 2).padStart(2, "0") || "16",
      commune: String(r.address ?? ""),
      address: String(r.address ?? ""),
      status: mapDesktopOrderStatus(String(r.status ?? "pending")),
      riskLevel: "low",
      items: itemsRaw.map((item, idx) => {
        const it = item as Record<string, unknown>;
        return {
          productId: `item_${idx}`,
          productName: String(it.name ?? ""),
          quantity: Math.max(1, Number(it.qty ?? 1)),
          unitPriceDzd: itemsRaw.length === 1 ? Math.round(total / Math.max(1, Number(it.qty ?? 1))) : 0,
        };
      }),
      subtotalDzd: total,
      shippingFeeDzd: 0,
      totalDzd: total,
      deliveryMode: "home",
      source: r.source === "whatsapp" ? "whatsapp" : r.source === "manual" ? "manual" : "storefront",
      callAttempts: 0,
      createdAt,
      updatedAt: createdAt,
    });
  }
  return out;
}

function mapCatalogProjection(payload: unknown): MobileProduct[] | null {
  if (!payload || typeof payload !== "object") return null;
  const rows = (payload as { products?: unknown }).products;
  if (!Array.isArray(rows)) return null;
  const out: MobileProduct[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const id = String(r.id ?? "");
    const name = String(r.name ?? "");
    if (!id || !name) continue;
    out.push({
      id,
      name,
      sku: String(r.sku ?? ""),
      priceDzd: Math.max(0, Number(r.price ?? 0)),
      stock: Math.max(0, Number(r.stock ?? 0)),
      active: r.isActive !== false,
      category: "",
    });
  }
  return out;
}

function mapConversationsProjection(payload: unknown): MobileConversation[] | null {
  if (!payload || typeof payload !== "object") return null;
  const rows = (payload as { conversations?: unknown }).conversations;
  if (!Array.isArray(rows)) return null;
  const out: MobileConversation[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const id = String(r.id ?? "");
    if (!id) continue;
    const msgs = Array.isArray(r.messages) ? r.messages : [];
    out.push({
      id,
      customerName: String(r.contactName ?? r.phone ?? id),
      customerPhone: String(r.phone ?? ""),
      unreadCount: Math.max(0, Number(r.unread ?? 0)),
      lastMessageAt: String(r.lastAt ?? new Date().toISOString()),
      noteVersion: Number.isSafeInteger(Number(r.noteVersion)) ? Number(r.noteVersion) : 0,
      messages: msgs.map((m) => {
        const msg = m as Record<string, unknown>;
        return {
          id: String(msg.id ?? ""),
          direction: msg.direction === "out" ? "out" : "in",
          body: String(msg.text ?? ""),
          sentAt: String(msg.at ?? ""),
          channel: msg.held ? "queued_pc" : "baileys",
        };
      }),
    });
  }
  return out;
}

function mapAutonomousVaultProjection(
  payload: unknown,
  existing: AutonomousVault | null,
): AutonomousVault | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as {
    version?: number;
    couriers?: Array<{ provider?: string; credentials?: Record<string, string> }>;
    storefront?: {
      slug?: string;
      storefrontId?: string;
      receiptPublicKeyJwk?: string;
      receiptPrivateKeyPkcs8?: string;
    };
  };
  if (p.version !== 1) return null;

  const carriers: CarrierCredential[] = [];
  for (const entry of p.couriers ?? []) {
    const provider = String(entry.provider ?? "").toLowerCase() as CarrierId;
    if (!CARRIER_IDS.has(provider) || !entry.credentials) continue;
    const creds = entry.credentials;
    const apiToken = creds.apiToken ?? creds.token ?? creds.api_token ?? "";
    if (!apiToken) continue;
    carriers.push({
      carrierId: provider,
      label: DEFAULT_CARRIER_LABELS[provider],
      enabled: true,
      apiUrl: creds.apiUrl ?? creds.baseUrl ?? creds.createOrderUrl ?? DEFAULT_CARRIER_URLS[provider],
      apiId: creds.apiId ?? creds.key ?? creds.userGuid ?? creds.user_guid,
      apiToken,
      fromWilaya: creds.fromWilaya,
      stopDeskId: creds.stopDeskId,
      defaultHomeFeeDzd: 600,
      defaultDeskFeeDzd: 400,
    });
  }

  return {
    shopName: existing?.shopName || "SahelFlow",
    storefrontSlug: p.storefront?.slug ?? existing?.storefrontSlug ?? "",
    storefrontId: p.storefront?.storefrontId ?? existing?.storefrontId,
    storefrontActive: Boolean(p.storefront?.slug ?? existing?.storefrontActive),
    receiptPublicKeyJwk: p.storefront?.receiptPublicKeyJwk ?? existing?.receiptPublicKeyJwk,
    receiptPrivateKeyPkcs8: p.storefront?.receiptPrivateKeyPkcs8 ?? existing?.receiptPrivateKeyPkcs8,
    carriers,
    whatsappCloudApi: existing?.whatsappCloudApi,
    aiProvider: existing?.aiProvider,
  };
}

function mapDashboardProjection(payload: unknown): DashboardProjectionMetrics | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as Record<string, unknown>;
  const num = (v: unknown): number | undefined =>
    typeof v === "number" && Number.isFinite(v) ? v : undefined;
  return {
    netProfitDzd: num(p.netProfitDzd),
    codToCollectDzd: num(p.codToCollectDzd),
    pendingConfirmCount: num(p.ordersWaiting ?? p.pendingConfirmCount),
    confirmedReadyToShipCount: num(p.confirmedReadyToShipCount),
    inDeliveryCount: num(p.inDeliveryCount),
    deliveryRatePct: num(p.deliveryRatePct),
    cpdoDzd: num(p.cpdoDzd),
  };
}

function isX25519Jwk(jwkStr: string): boolean {
  try {
    const jwk = JSON.parse(jwkStr) as Record<string, unknown>;
    return jwk.kty === "OKP" && jwk.crv === "X25519" && typeof jwk.x === "string";
  } catch {
    return false;
  }
}

export class RelayClient {
  constructor(
    private readonly relayBaseUrl: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async getCredentials(): Promise<PairingCredentials | null> {
    return readSecureJson<PairingCredentials>(CREDS_STORAGE);
  }

  async getKeyBundle(): Promise<DeviceKeyBundle | null> {
    return readSecureJson<DeviceKeyBundle>(KEYS_STORAGE);
  }

  async getAutonomousVault(): Promise<AutonomousVault | null> {
    return loadEncryptedVault();
  }

  async saveAutonomousVault(vault: AutonomousVault): Promise<void> {
    await saveEncryptedVault(vault);
  }

  /**
   * Executes the canonical zero-knowledge QR/code pairing exchange with
   * `POST /v1/pairings/exchange` on `connect.sahelflow.com` (Audit P0-7).
   * Verifies BOTH the desktop Ed25519 fingerprint pin AND `desktopKeyProof` before trusting.
   */
  async pairWithDesktop(parsed: ParsedPairingCode): Promise<
    | { ok: true; credentials: PairingCredentials; deviceFingerprint: string }
    | { ok: false; error: string }
  > {
    const keys = generateDeviceKeyBundle();
    const deviceFingerprint = computeKeyFingerprint(keys.signingPublicKey);
    try {
      const response = await this.fetchImpl(
        `${this.relayBaseUrl.replace(/\/$/, "")}/v1/pairings/exchange`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            pairingId: parsed.pairingId,
            pairingToken: parsed.pairingToken,
            signingPublicKey: keys.signingPublicKey,
            encryptionPublicKey: keys.encryptionPublicKeyJwk,
          }),
        },
      );
      const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok) {
        return {
          ok: false,
          error: typeof body.error === "string" ? body.error : `HTTP_${response.status}`,
        };
      }

      const desktopSignPub = String(body.desktopSigningPublicKey ?? "");
      const desktopEncPub = String(body.desktopEncryptionPublicKey ?? "");
      const desktopKeyProof =
        typeof body.desktopKeyProof === "string" ? body.desktopKeyProof : null;
      if (!desktopSignPub || !desktopEncPub) {
        return { ok: false, error: "MISSING_DESKTOP_KEYS" };
      }

      const trust = verifyDesktopKeyProof({
        desktopEncryptionPublicKey: desktopEncPub,
        desktopKeyProof,
        desktopSigningPublicKey: desktopSignPub,
        pinnedFingerprint: parsed.desktopPin,
      });
      if (!trust.ok) {
        return { ok: false, error: `DESKTOP_KEY_TRUST_${trust.reason.toUpperCase()}` };
      }

      const workspaceId = String(body.workspaceId ?? "");
      const memberId = String(body.memberId ?? "");
      const deviceId = String(body.deviceId ?? "");
      const deviceToken = String(body.deviceToken ?? "");
      if (!workspaceId || !memberId || !deviceId || !deviceToken) {
        return { ok: false, error: "INCOMPLETE_PAIRING_RESPONSE" };
      }

      const credentials: PairingCredentials = {
        workspaceId,
        memberId,
        deviceId,
        installationId: String(body.installationId ?? ""),
        deviceToken,
        desktopSigningPublicKey: desktopSignPub,
        desktopEncryptionPublicKey: desktopEncPub,
        desktopX25519PublicKey: isX25519Jwk(desktopEncPub)
          ? desktopEncPub
          : typeof body.desktopX25519PublicKey === "string" &&
              isX25519Jwk(body.desktopX25519PublicKey)
            ? body.desktopX25519PublicKey
            : undefined,
        revocationEpoch: Number.isSafeInteger(Number(body.revocationEpoch))
          ? Number(body.revocationEpoch)
          : 0,
        shopId: typeof body.shopId === "string" ? body.shopId : "",
        pairedAt: new Date().toISOString(),
      };

      await writeSecureJson(KEYS_STORAGE, keys);
      await writeSecureJson(CREDS_STORAGE, credentials);
      return { ok: true, credentials, deviceFingerprint };
    } catch {
      return { ok: false, error: "NETWORK_UNREACHABLE" };
    }
  }

  /**
   * Rotates the bearer device token via `POST /v1/devices/rotate-token` using an
   * Ed25519 proof signed by the device's Keystore key.
   */
  async rotateDeviceTokenIfDue(nowMs: number = Date.now()): Promise<boolean> {
    const creds = await this.getCredentials();
    const keys = await this.getKeyBundle();
    if (!creds || !keys) return false;
    if (creds.tokenExpiresAt && creds.tokenExpiresAt - nowMs > 7 * 24 * 60 * 60_000) {
      return false;
    }
    try {
      const signature = buildTokenRotationProof({
        workspaceId: creds.workspaceId,
        deviceId: creds.deviceId,
        deviceToken: creds.deviceToken,
        issuedAt: nowMs,
        signingPrivateKeyB64: keys.signingPrivateKey,
      });
      const res = await this.fetchImpl(
        `${this.relayBaseUrl.replace(/\/$/, "")}/v1/devices/rotate-token`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${creds.deviceToken}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            workspaceId: creds.workspaceId,
            deviceId: creds.deviceId,
            issuedAt: nowMs,
            signature,
          }),
        },
      );
      if (!res.ok) return false;
      const body = (await res.json().catch(() => ({}))) as {
        rotated?: boolean;
        deviceToken?: string;
        tokenExpiresAt?: number;
      };
      if (body.rotated && typeof body.deviceToken === "string" && body.deviceToken.length >= 16) {
        await writeSecureJson(CREDS_STORAGE, {
          ...creds,
          deviceToken: body.deviceToken,
          tokenExpiresAt: body.tokenExpiresAt,
        });
        return true;
      }
      if (typeof body.tokenExpiresAt === "number") {
        await writeSecureJson(CREDS_STORAGE, {
          ...creds,
          tokenExpiresAt: body.tokenExpiresAt,
        });
      }
      return false;
    } catch {
      return false;
    }
  }

  /**
   * Pulls canonical `ConnectedEnvelope` projections from `GET /v1/projections` (Audit P0-7 & P1-27).
   * Verifies Desktop's Ed25519 signature, AAD digest, expiry, scope, and strictly monotonic sequence.
   */
  async pullProjections(now: Date = new Date()): Promise<RelaySyncBundle> {
    let creds = await this.getCredentials();
    const keys = await this.getKeyBundle();
    if (!creds || !keys) {
      return { pcOnline: false, lastPcSyncAt: null };
    }

    const existingVault = await this.getAutonomousVault();
    const bundle: RelaySyncBundle = { pcOnline: false, lastPcSyncAt: null };
    let latestMs = 0;
    let credsUpdated = false;

    for (const kind of PROJECTION_KINDS) {
      const seqKey = `proj_seq:${creds.workspaceId}:${kind}`;
      const lastSeq = Number((await readSyncMeta(seqKey)) ?? "0") || 0;

      const buildUrl = (shopId?: string) => {
        const params = new URLSearchParams({
          workspaceId: creds!.workspaceId,
          deviceId: creds!.deviceId,
          type: kind,
        });
        if (shopId) params.set("shopId", shopId);
        if (lastSeq > 0) params.set("sinceSequence", String(lastSeq));
        return `${this.relayBaseUrl.replace(/\/$/, "")}/v1/projections?${params.toString()}`;
      };

      try {
        let res = await this.fetchImpl(buildUrl(creds.shopId || undefined), {
          headers: {
            Authorization: `Bearer ${creds.deviceToken}`,
            Accept: "application/json",
          },
        });
        if (res.status === 401 || res.status === 403) {
          return { pcOnline: false, lastPcSyncAt: null, revoked: true };
        }
        if (res.status === 409 && !creds.shopId) {
          const conflict = (await res.json().catch(() => ({}))) as { shops?: string[] };
          const firstShop = conflict.shops?.[0];
          if (firstShop) {
            creds = { ...creds, shopId: firstShop };
            credsUpdated = true;
            res = await this.fetchImpl(buildUrl(firstShop), {
              headers: {
                Authorization: `Bearer ${creds.deviceToken}`,
                Accept: "application/json",
              },
            });
          }
        }
        if (res.status === 304 || res.status === 404 || !res.ok) continue;

        const rawEnvelope = (await res.json().catch(() => null)) as unknown;
        const opened: Readonly<{ envelope: ConnectedEnvelope; payload: unknown }> =
          openConnectedEnvelopeV2<unknown>(
            rawEnvelope,
            creds.desktopSigningPublicKey,
            keys.encryptionPrivateKey,
            now,
          );
        const env: ConnectedEnvelope = opened.envelope;
        if (
          env.workspaceId !== creds.workspaceId ||
          env.deviceId !== creds.deviceId ||
          env.memberId !== creds.memberId ||
          env.senderKind !== "desktop" ||
          env.recipientKind !== "device" ||
          env.messageType !== `projection.${kind}`
        ) {
          continue;
        }
        if (env.sequence <= lastSeq) {
          // Strict monotonic anti-replay rejection
          continue;
        }
        await writeSyncMeta(seqKey, String(env.sequence));

        if (!creds.shopId || !creds.installationId) {
          creds = {
            ...creds,
            shopId: creds.shopId || env.shopId,
            installationId: creds.installationId || env.installationId,
          };
          credsUpdated = true;
        }

        const issuedMs = Date.parse(env.issuedAt);
        if (Number.isFinite(issuedMs) && issuedMs > latestMs) {
          latestMs = issuedMs;
          bundle.lastPcSyncAt = env.issuedAt;
        }

        if (kind === "orders") {
          const mapped = mapOrdersProjection(opened.payload);
          if (mapped) bundle.orders = mapped;
        } else if (kind === "catalog") {
          const mapped = mapCatalogProjection(opened.payload);
          if (mapped) bundle.products = mapped;
        } else if (kind === "conversations") {
          const mapped = mapConversationsProjection(opened.payload);
          if (mapped) bundle.conversations = mapped;
        } else if (kind === "autonomous_vault") {
          const mapped = mapAutonomousVaultProjection(opened.payload, existingVault);
          if (mapped) {
            bundle.vault = mapped;
            await this.saveAutonomousVault(mapped);
          }
        } else if (kind === "dashboard") {
          const mapped = mapDashboardProjection(opened.payload);
          if (mapped) bundle.dashboardMetrics = mapped;
        }
      } catch {
        // Ignore single malformed/unverified projection without crashing full sync
      }
    }

    if (credsUpdated) {
      await writeSecureJson(CREDS_STORAGE, creds);
    }

    bundle.pcOnline = latestMs > 0 && now.getTime() - latestMs < 3 * 60_000;
    return bundle;
  }

  /**
   * Flushes queued idempotent commands to `POST /v1/commands` wrapped in canonical
   * `x25519+aes-256-gcm-v2` ConnectedEnvelopes (Audit P0-7 & P2-3).
   * Explicitly distinguishes HTTP 409 conflicts (never silently marked sent!).
   */
  async flushOutbox(
    commands: readonly OutboxCommand[],
    now: Date = new Date(),
  ): Promise<FlushOutboxResult> {
    const creds = await this.getCredentials();
    const keys = await this.getKeyBundle();
    const result: FlushOutboxResult = {
      sentIds: [],
      conflictIds: [],
      rejectedIds: [],
      revoked: false,
    };
    if (!creds || !keys || !creds.installationId || !creds.shopId) {
      return result;
    }

    const desktopEncKey = creds.desktopX25519PublicKey ?? creds.desktopEncryptionPublicKey;
    if (!isX25519Jwk(desktopEncKey)) {
      return result;
    }

    for (const cmd of commands) {
      if (cmd.state !== "queued") continue;
      if (!DESKTOP_EXECUTABLE_COMMANDS.has(cmd.kind)) {
        continue;
      }
      const kind = cmd.kind as DesktopExecutableCommandKind;
      const ttlMs = COMMAND_TTL_MS[kind];
      const issuedAt = now.toISOString();
      const expiresAt = new Date(now.getTime() + ttlMs).toISOString();
      const envelopeId = /^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/.test(cmd.id)
        ? cmd.id
        : `cmd_${randomHex(12)}`;
      const idempotencyKey = /^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/.test(cmd.idempotencyKey)
        ? cmd.idempotencyKey
        : `idem_${randomHex(12)}`;

      try {
        const envelope: ConnectedEnvelope = createConnectedEnvelopeV2(
          {
            protocolVersion: CONNECTED_PROTOCOL_VERSION,
            envelopeId,
            idempotencyKey,
            workspaceId: creds.workspaceId,
            shopId: creds.shopId,
            memberId: creds.memberId,
            deviceId: creds.deviceId,
            installationId: creds.installationId,
            senderKind: "device",
            senderId: creds.deviceId,
            recipientKind: "desktop",
            recipientId: creds.installationId,
            messageType: kind,
            sequence: 1,
            issuedAt,
            expiresAt,
            revocationEpoch: creds.revocationEpoch,
            cipherAlgorithm: CONNECTED_CIPHER_ALGORITHM_V2,
            encryptionKeyId: "desktop-x25519-v2",
            signatureAlgorithm: CONNECTED_SIGNATURE_ALGORITHM,
            signingKeyId: "device-ed25519-v1",
          },
          cmd.payload,
          desktopEncKey,
          keys.signingPrivateKey,
        );

        const res = await this.fetchImpl(`${this.relayBaseUrl.replace(/\/$/, "")}/v1/commands`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${creds.deviceToken}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(envelope),
        });
        if (res.status === 401) {
          result.revoked = true;
          return result;
        }
        if (res.status === 409) {
          result.conflictIds.push(cmd.id);
        } else if (res.status === 400 || res.status === 403) {
          result.rejectedIds.push(cmd.id);
        } else if (res.ok) {
          result.sentIds.push(cmd.id);
        }
      } catch {
        // Keep queued for next network retry
      }
    }
    return result;
  }

  async wipeCredentials(): Promise<void> {
    await Promise.all([deleteSecure(KEYS_STORAGE), deleteSecure(CREDS_STORAGE)]);
  }
}
