import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
} from "react";
import { AppState } from "react-native";
import Constants from "expo-constants";

import {
  dispatchParcelDirect,
  type DirectDispatchResult,
} from "@/autonomous/couriers";
import {
  buildConfirmationMessage,
  callCustomerPhone,
  openPhoneWhatsApp,
  sendWhatsAppCloudApiDirect,
} from "@/autonomous/whatsapp";
import { parsePairingInput, randomHex } from "@/crypto/e2ee";
import { wilayaByCode } from "@/data/algeria-wilayas";
import { useI18n } from "@/i18n/I18nContext";
import { clearLockConfig, getLockConfig } from "@/services/biometrics";
import { initNotificationChannels, notifyNewCodOrder } from "@/services/notifications";
import {
  loadLocalSnapshot,
  pruneTerminalOutbox,
  saveLocalSnapshot,
  wipeLocalDatabase,
} from "@/storage/db";
import {
  DEMO_CONVERSATIONS,
  DEMO_ORDERS,
  DEMO_PRODUCTS,
  DEMO_VAULT,
} from "@/storage/demo-seed";
import {
  EMPTY_VAULT,
  type AppConnectionMode,
  type AutonomousVault,
  type CarrierCredential,
  type DashboardProjectionMetrics,
  type DeliveryMode,
  type ExecutivePulse,
  type MobileConversation,
  type MobileOrder,
  type MobileProduct,
  type OutboxCommand,
  type OutboxCommandKind,
  type RejectReasonKey,
} from "@/storage/types";
import { computePulse } from "@/state/pulse";
import { RelayClient } from "@/sync/relay-client";
import { pullLiveStorefrontOrders } from "@/sync/storefront-pull";

interface AppModel {
  ready: boolean;
  paired: boolean;
  locked: boolean;
  connectionMode: AppConnectionMode;
  syncing: boolean;
  vault: AutonomousVault;
  orders: MobileOrder[];
  products: MobileProduct[];
  conversations: MobileConversation[];
  outbox: OutboxCommand[];
  lastPcSyncAt: string | null;
  dashboardMetrics: DashboardProjectionMetrics | null;
  toast: string | null;
}

const INITIAL_MODEL: AppModel = {
  ready: false,
  paired: false,
  locked: false,
  connectionMode: "autonomous_pc_off",
  syncing: false,
  vault: EMPTY_VAULT,
  orders: [],
  products: [],
  conversations: [],
  outbox: [],
  lastPcSyncAt: null,
  dashboardMetrics: null,
  toast: null,
};

type AppAction =
  | { type: "PATCH"; patch: Partial<AppModel> }
  | { type: "SET_TOAST"; toast: string | null }
  | { type: "SET_LOCKED"; locked: boolean }
  | { type: "SET_SYNCING"; syncing: boolean }
  | { type: "ENTER_DEMO" }
  | { type: "EXIT_DEMO" }
  | { type: "WIPE" };

function appReducer(state: AppModel, action: AppAction): AppModel {
  switch (action.type) {
    case "PATCH":
      return { ...state, ...action.patch };
    case "SET_TOAST":
      return { ...state, toast: action.toast };
    case "SET_LOCKED":
      return { ...state, locked: action.locked };
    case "SET_SYNCING":
      return { ...state, syncing: action.syncing };
    case "ENTER_DEMO":
      return {
        ...state,
        paired: true,
        connectionMode: "demo",
        vault: DEMO_VAULT,
        orders: DEMO_ORDERS,
        products: DEMO_PRODUCTS,
        conversations: DEMO_CONVERSATIONS,
        outbox: [],
        lastPcSyncAt: new Date().toISOString(),
        dashboardMetrics: null,
      };
    case "EXIT_DEMO":
      return {
        ...INITIAL_MODEL,
        ready: true,
      };
    case "WIPE":
      return {
        ...INITIAL_MODEL,
        ready: true,
      };
    default:
      return state;
  }
}

interface AppStoreValue {
  ready: boolean;
  paired: boolean;
  locked: boolean;
  connectionMode: AppConnectionMode;
  syncing: boolean;
  vault: AutonomousVault;
  orders: MobileOrder[];
  products: MobileProduct[];
  conversations: MobileConversation[];
  outbox: OutboxCommand[];
  pulse: ExecutivePulse;
  toast: string | null;
  clearToast: () => void;
  unlockApp: () => void;
  lockAppNow: () => void;
  enterDemoMode: () => Promise<void>;
  exitDemoMode: () => void;
  pairFromCode: (raw: string) => Promise<{ ok: boolean; error?: string }>;
  syncNow: () => Promise<void>;
  callCustomer: (phone: string) => Promise<void>;
  openWhatsAppOrder: (order: MobileOrder) => Promise<void>;
  confirmOrder: (orderId: string) => Promise<void>;
  cancelOrder: (orderId: string, reasonKey?: RejectReasonKey) => Promise<void>;
  markNoAnswer: (orderId: string) => Promise<void>;
  dispatchOrder: (params: {
    orderId: string;
    carrier: CarrierCredential;
    deliveryMode: DeliveryMode;
    shippingFeeDzd: number;
  }) => Promise<DirectDispatchResult | { ok: false; error: string }>;
  createOrder: (input: {
    customerName: string;
    customerPhone: string;
    wilayaCode: string;
    commune: string;
    address: string;
    productId: string;
    quantity: number;
    deliveryMode: DeliveryMode;
    source?: "manual" | "whatsapp";
  }) => Promise<MobileOrder>;
  replyConversation: (
    conversationId: string,
    body: string,
    mode: "auto" | "phone_wa" | "queue_pc",
  ) => Promise<void>;
  approveAiDraft: (conversationId: string) => Promise<MobileOrder | null>;
  scanReturnBarcode: (barcode: string) => Promise<{ matchedOrder: MobileOrder | null }>;
  adjustProductStock: (productId: string, delta: number) => Promise<void>;
  toggleProductActive: (productId: string) => Promise<void>;
  toggleStorefrontActive: () => Promise<void>;
  unpairAndWipe: () => Promise<void>;
}

const AppStoreContext = createContext<AppStoreValue | null>(null);

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${randomHex(4)}`;
}

export function AppStoreProvider({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const extra = (Constants.expoConfig?.extra ?? {}) as {
    relayBaseUrl?: string;
    storefrontBaseUrl?: string;
  };
  const relayUrl = extra.relayBaseUrl ?? "https://connect.sahelflow.com";
  const storefrontUrl = extra.storefrontBaseUrl ?? "https://shop.sahelflow.com";
  const relayRef = useRef(new RelayClient(relayUrl));

  const [state, dispatch] = useReducer(appReducer, INITIAL_MODEL);
  const stateRef = useRef<AppModel>(state);
  stateRef.current = state;

  const showToast = useCallback((msg: string) => {
    dispatch({ type: "SET_TOAST", toast: msg });
  }, []);

  const persistIfLive = useCallback((next: AppModel) => {
    if (next.connectionMode === "demo") {
      // Audit P1-25: Demo Mode is strictly in-memory — zero SQLite writes.
      return;
    }
    void saveLocalSnapshot({
      orders: next.orders,
      products: next.products,
      conversations: next.conversations,
      outbox: pruneTerminalOutbox(next.outbox),
      storefrontActive: next.vault.storefrontActive,
      lastPcSyncAt: next.lastPcSyncAt,
      dashboardMetrics: next.dashboardMetrics,
    });
  }, []);

  const commitPatch = useCallback(
    (patch: Partial<AppModel>) => {
      const next: AppModel = { ...stateRef.current, ...patch };
      stateRef.current = next;
      dispatch({ type: "PATCH", patch });
      persistIfLive(next);
      return next;
    },
    [persistIfLive],
  );

  // Boot: restore Keystore credentials, App Lock gate, and encrypted SQLite operational mirror
  useEffect(() => {
    void (async () => {
      await initNotificationChannels();
      const [creds, lockCfg, snap, storedVault] = await Promise.all([
        relayRef.current.getCredentials(),
        getLockConfig(),
        loadLocalSnapshot(),
        relayRef.current.getAutonomousVault(),
      ]);

      const patch: Partial<AppModel> = {
        ready: true,
        locked: Boolean(lockCfg),
      };

      if (creds) {
        patch.paired = true;
        patch.connectionMode = "autonomous_pc_off";
        patch.vault = storedVault ?? EMPTY_VAULT;
        if (snap) {
          patch.orders = snap.orders;
          patch.products = snap.products;
          patch.conversations = snap.conversations;
          patch.outbox = snap.outbox;
          patch.lastPcSyncAt = snap.lastPcSyncAt;
          patch.dashboardMetrics = snap.dashboardMetrics ?? null;
          patch.vault = {
            ...(storedVault ?? EMPTY_VAULT),
            storefrontActive: snap.storefrontActive,
          };
        }
      }

      dispatch({ type: "PATCH", patch });
    })();
  }, []);

  // Audit P0-9: Automatically re-lock when app backgrounds or becomes inactive
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextAppState) => {
      if (nextAppState === "background" || nextAppState === "inactive") {
        void getLockConfig().then((cfg) => {
          if (cfg) {
            dispatch({ type: "SET_LOCKED", locked: true });
          }
        });
      }
    });
    return () => subscription.remove();
  }, []);

  const buildCommand = useCallback(
    (
      kind: OutboxCommandKind,
      payload: Record<string, unknown>,
      idempotencyKey?: string,
    ): OutboxCommand => ({
      id: makeId("cmd"),
      idempotencyKey: idempotencyKey ?? `idem_${randomHex(10)}`,
      kind,
      payload,
      state: "queued",
      createdAt: new Date().toISOString(),
    }),
    [],
  );

  const enterDemoMode = useCallback(async () => {
    // Strictly in-memory: never writes demo data to SQLite or Keystore
    dispatch({ type: "ENTER_DEMO" });
  }, []);

  const exitDemoMode = useCallback(() => {
    dispatch({ type: "EXIT_DEMO" });
  }, []);

  const syncNow = useCallback(async () => {
    const current = stateRef.current;
    if (current.syncing) return;
    dispatch({ type: "SET_SYNCING", syncing: true });
    try {
      if (current.connectionMode === "demo") {
        const nextNum = `SF-${2642 + current.orders.length}`;
        const fresh: MobileOrder = {
          id: makeId("sf_rcpt"),
          orderNumber: nextNum,
          version: 1,
          noteVersion: 0,
          customerName: "رفيق زروقي",
          customerPhone: "0559182736",
          wilayaCode: "16",
          commune: "حيدرة",
          address: "شارع يحيى مازوني، حيدرة، الجزائر",
          status: "pending",
          riskLevel: "low",
          items: [
            {
              productId: DEMO_PRODUCTS[0]!.id,
              productName: DEMO_PRODUCTS[0]!.name,
              quantity: 1,
              unitPriceDzd: DEMO_PRODUCTS[0]!.priceDzd,
            },
          ],
          subtotalDzd: DEMO_PRODUCTS[0]!.priceDzd,
          shippingFeeDzd: 400,
          totalDzd: DEMO_PRODUCTS[0]!.priceDzd + 400,
          deliveryMode: "home",
          source: "storefront",
          callAttempts: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        dispatch({
          type: "PATCH",
          patch: {
            orders: [fresh, ...current.orders],
            lastPcSyncAt: new Date().toISOString(),
          },
        });
        await notifyNewCodOrder({
          title: `${fresh.orderNumber} — ${fresh.totalDzd} DA`,
          body: `${fresh.customerName} · ${wilayaByCode(fresh.wilayaCode).ar}`,
        });
        showToast(`+${fresh.orderNumber} (${fresh.customerName})`);
        return;
      }

      // Live paired mode: rotate bearer token if due + flush outbox + pull E2EE projections + pull storefront receipts
      await relayRef.current.rotateDeviceTokenIfDue();

      const flushRes = await relayRef.current.flushOutbox(current.outbox);
      if (flushRes.revoked) {
        await relayRef.current.wipeCredentials();
        await wipeLocalDatabase();
        dispatch({ type: "WIPE" });
        showToast(t("toast.deviceRevoked"));
        return;
      }

      const nextOutbox = pruneTerminalOutbox(
        current.outbox.map((c) => {
          if (flushRes.sentIds.includes(c.id)) return { ...c, state: "sent" as const };
          if (flushRes.conflictIds.includes(c.id)) {
            return { ...c, state: "conflict" as const, error: "VERSION_CONFLICT" };
          }
          if (flushRes.rejectedIds.includes(c.id)) {
            return { ...c, state: "rejected" as const, error: "REJECTED_BY_RELAY" };
          }
          return c;
        }),
      );

      if (flushRes.conflictIds.length > 0) {
        showToast(t("toast.syncConflict"));
      }

      const [bundle, creds, keys] = await Promise.all([
        relayRef.current.pullProjections(),
        relayRef.current.getCredentials(),
        relayRef.current.getKeyBundle(),
      ]);

      if (bundle.revoked) {
        await relayRef.current.wipeCredentials();
        await wipeLocalDatabase();
        dispatch({ type: "WIPE" });
        showToast(t("toast.deviceRevoked"));
        return;
      }

      const activeVault = bundle.vault ?? current.vault;
      const baseOrders = bundle.orders ?? current.orders;
      const directReceipts = await pullLiveStorefrontOrders({
        storefrontBaseUrl: storefrontUrl,
        credentials: creds,
        vault: activeVault,
        encryptionPrivateKey: keys?.encryptionPrivateKey,
        existingOrderIds: new Set(baseOrders.map((o) => o.id)),
      });

      const mergedOrders = [...directReceipts, ...baseOrders];
      commitPatch({
        vault: activeVault,
        connectionMode: bundle.pcOnline ? "pc_online" : "autonomous_pc_off",
        orders: mergedOrders,
        products: bundle.products ?? current.products,
        conversations: bundle.conversations ?? current.conversations,
        outbox: nextOutbox,
        lastPcSyncAt: bundle.lastPcSyncAt ?? current.lastPcSyncAt,
        dashboardMetrics: bundle.dashboardMetrics ?? current.dashboardMetrics,
      });

      if (directReceipts.length > 0) {
        const newest = directReceipts[0]!;
        await notifyNewCodOrder({
          title: `${t("toast.newOrder")} ${newest.orderNumber}`,
          body: `${newest.customerName} — ${newest.totalDzd} DA`,
        });
      }
    } finally {
      dispatch({ type: "SET_SYNCING", syncing: false });
    }
  }, [commitPatch, showToast, storefrontUrl, t]);

  const pairFromCode = useCallback(
    async (raw: string): Promise<{ ok: boolean; error?: string }> => {
      const parsed = parsePairingInput(raw);
      if (!parsed) return { ok: false, error: "INVALID_PAIRING_CODE" };
      const res = await relayRef.current.pairWithDesktop(parsed);
      if (!res.ok) return { ok: false, error: res.error };
      commitPatch({
        paired: true,
        connectionMode: "pc_online",
        vault: EMPTY_VAULT,
        orders: [],
        products: [],
        conversations: [],
        outbox: [],
        dashboardMetrics: null,
      });
      await syncNow();
      return { ok: true };
    },
    [commitPatch, syncNow],
  );

  const callCustomer = useCallback(
    async (phone: string) => {
      if (stateRef.current.connectionMode === "demo") {
        showToast(t("toast.demoActionBlocked"));
        return;
      }
      await callCustomerPhone(phone);
    },
    [showToast, t],
  );

  const openWhatsAppOrder = useCallback(
    async (order: MobileOrder) => {
      if (stateRef.current.connectionMode === "demo") {
        showToast(t("toast.demoActionBlocked"));
        return;
      }
      await openPhoneWhatsApp(
        order.customerPhone,
        buildConfirmationMessage(order, stateRef.current.vault.shopName, "confirm"),
      );
    },
    [showToast, t],
  );

  const confirmOrder = useCallback(
    async (orderId: string) => {
      const cur = stateRef.current;
      const target = cur.orders.find((o) => o.id === orderId);
      if (!target) return;
      const nextOrders = cur.orders.map((o) =>
        o.id === orderId ? { ...o, status: "confirmed" as const, updatedAt: new Date().toISOString() } : o,
      );
      const nextOutbox =
        cur.connectionMode === "demo"
          ? cur.outbox
          : [
              buildCommand(
                "command.orders.confirm",
                { orderId, expectedVersion: Math.max(1, target.version ?? 1) },
                `confirm_${orderId}_${target.version ?? 1}`,
              ),
              ...cur.outbox,
            ];
      commitPatch({ orders: nextOrders, outbox: nextOutbox });
      showToast(t("toast.confirmed"));
    },
    [buildCommand, commitPatch, showToast, t],
  );

  const cancelOrder = useCallback(
    async (orderId: string, reasonKey: RejectReasonKey = "customerCancelled") => {
      const cur = stateRef.current;
      const target = cur.orders.find((o) => o.id === orderId);
      if (!target) return;
      const nextOrders = cur.orders.map((o) =>
        o.id === orderId ? { ...o, status: "cancelled" as const, updatedAt: new Date().toISOString() } : o,
      );
      const nextOutbox =
        cur.connectionMode === "demo"
          ? cur.outbox
          : [
              buildCommand(
                "command.orders.reject",
                {
                  orderId,
                  expectedVersion: Math.max(1, target.version ?? 1),
                  reasonKey,
                },
                `reject_${orderId}_${target.version ?? 1}`,
              ),
              ...cur.outbox,
            ];
      commitPatch({ orders: nextOrders, outbox: nextOutbox });
      showToast(t("toast.cancelled"));
    },
    [buildCommand, commitPatch, showToast, t],
  );

  const markNoAnswer = useCallback(
    async (orderId: string) => {
      const cur = stateRef.current;
      const target = cur.orders.find((o) => o.id === orderId);
      if (!target) return;
      const nextAttempts = target.callAttempts + 1;
      const nextOrders = cur.orders.map((o) =>
        o.id === orderId
          ? { ...o, callAttempts: nextAttempts, updatedAt: new Date().toISOString() }
          : o,
      );
      const nextOutbox =
        cur.connectionMode === "demo"
          ? cur.outbox
          : [
              buildCommand("command.comments.write", {
                entityType: "order",
                entityId: orderId,
                body: `No answer (attempt ${nextAttempts})`,
                mentionMemberIds: [],
                expectedVersion: Math.max(0, target.noteVersion ?? 0),
              }),
              ...cur.outbox,
            ];
      commitPatch({ orders: nextOrders, outbox: nextOutbox });

      if (cur.connectionMode === "demo") {
        showToast(t("toast.demoActionBlocked"));
        return;
      }

      const text = buildConfirmationMessage(target, cur.vault.shopName, "relance");
      const cloud = await sendWhatsAppCloudApiDirect({
        vault: cur.vault,
        toPhone: target.customerPhone,
        body: text,
      });
      if (!cloud.ok) {
        await openPhoneWhatsApp(target.customerPhone, text);
      }
    },
    [buildCommand, commitPatch, showToast, t],
  );

  const dispatchOrder = useCallback(
    async (params: {
      orderId: string;
      carrier: CarrierCredential;
      deliveryMode: DeliveryMode;
      shippingFeeDzd: number;
    }): Promise<DirectDispatchResult | { ok: false; error: string }> => {
      const cur = stateRef.current;
      const target = cur.orders.find((o) => o.id === params.orderId);
      if (!target) return { ok: false, error: "ORDER_NOT_FOUND" };

      const res = await dispatchParcelDirect({
        order: target,
        carrier: params.carrier,
        deliveryMode: params.deliveryMode,
        shippingFeeDzd: params.shippingFeeDzd,
        shopName: cur.vault.shopName,
        isDemoMode: cur.connectionMode === "demo",
      });
      if (!res.ok) return res;

      const latest = stateRef.current;
      const nextOrders = latest.orders.map((o) =>
        o.id === params.orderId
          ? {
              ...o,
              status: "dispatched" as const,
              deliveryMode: params.deliveryMode,
              shippingFeeDzd: params.shippingFeeDzd,
              totalDzd: o.subtotalDzd + params.shippingFeeDzd,
              carrierId: res.carrierId,
              trackingNumber: res.trackingNumber,
              dispatchedDirectFromMobile: true,
              updatedAt: new Date().toISOString(),
            }
          : o,
      );
      const nextOutbox =
        latest.connectionMode === "demo"
          ? latest.outbox
          : [
              buildCommand(
                "command.deliveries.record_direct",
                res.reconciliationPayload,
                `direct_${target.id}_${res.trackingNumber.replace(/[^A-Za-z0-9_-]/g, "")}`,
              ),
              ...latest.outbox,
            ];
      commitPatch({ orders: nextOrders, outbox: nextOutbox });
      showToast(`📦 ${res.trackingNumber}`);
      return res;
    },
    [buildCommand, commitPatch, showToast],
  );

  const createOrder = useCallback(
    async (input: {
      customerName: string;
      customerPhone: string;
      wilayaCode: string;
      commune: string;
      address: string;
      productId: string;
      quantity: number;
      deliveryMode: DeliveryMode;
      source?: "manual" | "whatsapp";
    }): Promise<MobileOrder> => {
      const cur = stateRef.current;
      const product = cur.products.find((p) => p.id === input.productId) ?? cur.products[0];
      const wilaya = wilayaByCode(input.wilayaCode);
      const fee = input.deliveryMode === "stopdesk" ? wilaya.deskFee : wilaya.homeFee;
      const unit = product?.priceDzd ?? 3500;
      const subtotal = unit * input.quantity;
      const now = new Date().toISOString();

      const created: MobileOrder = {
        id: makeId("mob_ord"),
        orderNumber: `SF-${2700 + cur.orders.length}`,
        version: 1,
        noteVersion: 0,
        customerName: input.customerName.trim(),
        customerPhone: input.customerPhone.trim(),
        wilayaCode: wilaya.code,
        commune: input.commune.trim() || wilaya.ar,
        address: input.address.trim() || input.commune.trim() || wilaya.ar,
        status: "pending",
        riskLevel: "low",
        items: [
          {
            productId: product?.id ?? "custom",
            productName: product?.name ?? "منتج",
            quantity: input.quantity,
            unitPriceDzd: unit,
          },
        ],
        subtotalDzd: subtotal,
        shippingFeeDzd: fee,
        totalDzd: subtotal + fee,
        deliveryMode: input.deliveryMode,
        source: input.source ?? "manual",
        callAttempts: 0,
        createdAt: now,
        updatedAt: now,
      };

      const nextOutbox =
        cur.connectionMode === "demo"
          ? cur.outbox
          : [buildCommand("command.orders.create", { order: created }, `create_${created.id}`), ...cur.outbox];
      commitPatch({ orders: [created, ...cur.orders], outbox: nextOutbox });
      showToast(`+ ${created.orderNumber}`);
      return created;
    },
    [buildCommand, commitPatch, showToast],
  );

  const replyConversation = useCallback(
    async (
      conversationId: string,
      body: string,
      mode: "auto" | "phone_wa" | "queue_pc",
    ) => {
      const cur = stateRef.current;
      const conv = cur.conversations.find((c) => c.id === conversationId);
      const cleanBody = body.trim();
      if (!conv || !cleanBody) return;

      let channel: "cloud_api" | "phone_wa" | "queued_pc" = "queued_pc";
      let queuedCmd: OutboxCommand | null = null;

      if (cur.connectionMode === "demo") {
        channel = "phone_wa";
        showToast(t("toast.demoActionBlocked"));
      } else if (mode === "phone_wa") {
        await openPhoneWhatsApp(conv.customerPhone, cleanBody);
        channel = "phone_wa";
      } else if (mode === "auto") {
        const cloud = await sendWhatsAppCloudApiDirect({
          vault: cur.vault,
          toPhone: conv.customerPhone,
          body: cleanBody,
        });
        if (cloud.ok) {
          channel = "cloud_api";
        } else if (cur.connectionMode === "autonomous_pc_off") {
          await openPhoneWhatsApp(conv.customerPhone, cleanBody);
          channel = "phone_wa";
        } else {
          queuedCmd = buildCommand("command.messages.reply", {
            conversationId,
            body: cleanBody,
          });
          channel = "queued_pc";
        }
      } else {
        queuedCmd = buildCommand("command.messages.reply", {
          conversationId,
          body: cleanBody,
        });
        channel = "queued_pc";
      }

      const now = new Date().toISOString();
      const latest = stateRef.current;
      const nextConvs = latest.conversations.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              unreadCount: 0,
              lastMessageAt: now,
              messages: [
                ...c.messages,
                { id: makeId("msg"), direction: "out" as const, body: cleanBody, sentAt: now, channel },
              ],
            }
          : c,
      );
      commitPatch({
        conversations: nextConvs,
        outbox: queuedCmd ? [queuedCmd, ...latest.outbox] : latest.outbox,
      });
    },
    [buildCommand, commitPatch, showToast, t],
  );

  const approveAiDraft = useCallback(
    async (conversationId: string): Promise<MobileOrder | null> => {
      const cur = stateRef.current;
      const conv = cur.conversations.find((c) => c.id === conversationId);
      if (!conv?.aiDraft) return null;
      const draft = conv.aiDraft;
      const matchedProd =
        cur.products.find((p) => p.name.includes(draft.productName.slice(0, 10))) ?? cur.products[0];
      const created = await createOrder({
        customerName: draft.customerName,
        customerPhone: draft.customerPhone,
        wilayaCode: draft.wilayaCode,
        commune: draft.commune,
        address: draft.commune,
        productId: matchedProd?.id ?? "",
        quantity: draft.quantity,
        deliveryMode: "stopdesk",
        source: "whatsapp",
      });
      const latest = stateRef.current;
      commitPatch({
        conversations: latest.conversations.map((c) =>
          c.id === conversationId ? { ...c, aiDraft: undefined, unreadCount: 0 } : c,
        ),
      });
      return created;
    },
    [commitPatch, createOrder],
  );

  const scanReturnBarcode = useCallback(
    async (barcode: string): Promise<{ matchedOrder: MobileOrder | null }> => {
      const cur = stateRef.current;
      const clean = barcode.trim().toUpperCase();
      const matched =
        cur.orders.find(
          (o) =>
            o.trackingNumber?.toUpperCase() === clean || o.orderNumber.toUpperCase() === clean,
        ) ?? null;

      let nextOrders = cur.orders;
      let nextProducts = cur.products;
      if (matched) {
        nextOrders = cur.orders.map((o) =>
          o.id === matched.id
            ? { ...o, status: "returned" as const, updatedAt: new Date().toISOString() }
            : o,
        );
        nextProducts = cur.products.map((p) => {
          const retQty = matched.items
            .filter((i) => i.productId === p.id)
            .reduce((s, i) => s + i.quantity, 0);
          return retQty > 0 ? { ...p, stock: p.stock + retQty } : p;
        });
      }

      const nextOutbox =
        cur.connectionMode === "demo"
          ? cur.outbox
          : [
              buildCommand(
                "command.returns.scan",
                { barcode: clean, orderId: matched?.id ?? null, scannedAt: new Date().toISOString() },
                `return_${clean.replace(/[^A-Za-z0-9_-]/g, "")}`,
              ),
              ...cur.outbox,
            ];
      commitPatch({ orders: nextOrders, products: nextProducts, outbox: nextOutbox });
      showToast(
        matched ? `↩ ${matched.orderNumber} ${t("orders.status.returned")}` : `↩ ${clean}`,
      );
      return { matchedOrder: matched };
    },
    [buildCommand, commitPatch, showToast, t],
  );

  const adjustProductStock = useCallback(
    async (productId: string, delta: number) => {
      const cur = stateRef.current;
      const nextProducts = cur.products.map((p) =>
        p.id === productId ? { ...p, stock: Math.max(0, p.stock + delta) } : p,
      );
      const nextOutbox =
        cur.connectionMode === "demo"
          ? cur.outbox
          : [buildCommand("command.products.update_stock", { productId, delta }), ...cur.outbox];
      commitPatch({ products: nextProducts, outbox: nextOutbox });
    },
    [buildCommand, commitPatch],
  );

  const toggleProductActive = useCallback(
    async (productId: string) => {
      const cur = stateRef.current;
      const nextProducts = cur.products.map((p) =>
        p.id === productId ? { ...p, active: !p.active } : p,
      );
      const nextOutbox =
        cur.connectionMode === "demo"
          ? cur.outbox
          : [
              buildCommand("command.products.update_stock", { productId, toggleActive: true }),
              ...cur.outbox,
            ];
      commitPatch({ products: nextProducts, outbox: nextOutbox });
    },
    [buildCommand, commitPatch],
  );

  const toggleStorefrontActive = useCallback(async () => {
    const cur = stateRef.current;
    const nextActive = !cur.vault.storefrontActive;
    const nextOutbox =
      cur.connectionMode === "demo"
        ? cur.outbox
        : [buildCommand("command.storefront.toggle", { active: nextActive }), ...cur.outbox];
    commitPatch({
      vault: { ...cur.vault, storefrontActive: nextActive },
      outbox: nextOutbox,
    });
  }, [buildCommand, commitPatch]);

  const unpairAndWipe = useCallback(async () => {
    await Promise.all([
      relayRef.current.wipeCredentials(),
      wipeLocalDatabase(),
      clearLockConfig(),
    ]);
    dispatch({ type: "WIPE" });
  }, []);

  const pulse = useMemo(
    () => computePulse(state.orders, state.lastPcSyncAt, state.dashboardMetrics),
    [state.orders, state.lastPcSyncAt, state.dashboardMetrics],
  );

  const value = useMemo<AppStoreValue>(
    () => ({
      ready: state.ready,
      paired: state.paired,
      locked: state.locked,
      connectionMode: state.connectionMode,
      syncing: state.syncing,
      vault: state.vault,
      orders: state.orders,
      products: state.products,
      conversations: state.conversations,
      outbox: state.outbox,
      pulse,
      toast: state.toast,
      clearToast: () => dispatch({ type: "SET_TOAST", toast: null }),
      unlockApp: () => dispatch({ type: "SET_LOCKED", locked: false }),
      lockAppNow: () => dispatch({ type: "SET_LOCKED", locked: true }),
      enterDemoMode,
      exitDemoMode,
      pairFromCode,
      syncNow,
      callCustomer,
      openWhatsAppOrder,
      confirmOrder,
      cancelOrder,
      markNoAnswer,
      dispatchOrder,
      createOrder,
      replyConversation,
      approveAiDraft,
      scanReturnBarcode,
      adjustProductStock,
      toggleProductActive,
      toggleStorefrontActive,
      unpairAndWipe,
    }),
    [
      state,
      pulse,
      enterDemoMode,
      exitDemoMode,
      pairFromCode,
      syncNow,
      callCustomer,
      openWhatsAppOrder,
      confirmOrder,
      cancelOrder,
      markNoAnswer,
      dispatchOrder,
      createOrder,
      replyConversation,
      approveAiDraft,
      scanReturnBarcode,
      adjustProductStock,
      toggleProductActive,
      toggleStorefrontActive,
      unpairAndWipe,
    ],
  );

  return <AppStoreContext.Provider value={value}>{children}</AppStoreContext.Provider>;
}

export function useAppStore(): AppStoreValue {
  const ctx = useContext(AppStoreContext);
  if (!ctx) throw new Error("useAppStore must be used inside AppStoreProvider");
  return ctx;
}
