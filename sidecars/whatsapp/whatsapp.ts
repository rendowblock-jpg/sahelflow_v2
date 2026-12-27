/**
 * WhatsAppManager — singleton wrapper around Baileys.
 *
 * Responsibilities:
 *   - Manage the WhatsApp Web socket connection (connect/reconnect/logout)
 *   - Persist protected auth credentials across restarts
 *   - Maintain an in-memory chat + message store
 *   - Emit events to subscribers (the HTTP/WS layer subscribes)
 */

import {
  makeWASocket,
  makeCacheableSignalKeyStore,
  fetchLatestWaWebVersion,
  DisconnectReason,
  downloadMediaMessage,
  normalizeMessageContent,
  proto,
  type WASocket,
} from "@whiskeysockets/baileys";
import { Boom } from "@hapi/boom";
import P from "pino";
import { readFileSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";

import {
  clearProtectedWhatsAppAuthState,
  useProtectedWhatsAppAuthState,
} from "./protected-auth-state";
import {
  baileysFailureText,
  mapBaileysStatusUpdate,
} from "./delivery-status";
import {
  createDispatchObservingLogger,
  failedBeforeWrite,
  SendNotDispatchedError,
} from "./durable-dispatch";
import { postToApp, STATUS_CALLBACK_POLICY } from "./app-callback";
import { authIoStats } from "./auth-io-stats";
import { LivenessTracker, LoopLagProbe, runLivenessProbe } from "./liveness";
import { createDiagnosticTeeLogger, describeError, diagnostics } from "./diagnostics-log";
import { attachJidEvidence, jidEvidence } from "./jid-evidence";
import {
  conformMessageTimestamp,
  conformParticipant,
  conformPushName,
} from "./inbound-envelope";
import { summarizeOfflineNode } from "./offline-backlog";

const WA_VERSION_LOOKUP_TIMEOUT_MS = 10_000;
// Liveness evidence (diagnostics only): one sample shortly after the 60 s
// `init queries` deadline has passed, then every five minutes.
const LIVENESS_FIRST_SAMPLE_MS = 90_000;
const LIVENESS_SAMPLE_EVERY_MS = 5 * 60_000;
const LIVENESS_PROBE_TIMEOUT_MS = 30_000;
const LIVENESS_LAG_TICK_MS = 500;
// Voice/audio outbound shares the 32 MiB encrypted-storage audio ceiling.
const MAX_OUTBOUND_VOICE_BYTES = 32 * 1024 * 1024;
// C1 watchdog: after the bounded fast reconnects give up (5 attempts), keep
// auto-receive alive with a slow background reconnect cadence instead of
// requiring a manual "connect" after every sleep or network outage.
const RECONNECT_WATCHDOG_INTERVAL_MS = 60_000;

// Warnings and errors are also kept in the bounded, scrubbed diagnostics file:
// the packaged desktop discards this process's console.
const logger = createDiagnosticTeeLogger(
  P({ level: process.env.SF_LOG_LEVEL ?? "warn", name: "wa" }),
);

const APP_URL =
  process.env.SF_APP_URL ??
  process.env.NEXT_PUBLIC_APP_URL ??
  "http://localhost:3000";

function getSidecarToken(): string | undefined {
  const fromEnv = process.env.SIDECAR_TOKEN;
  if (fromEnv && fromEnv.length >= 16) return fromEnv;
  const tokenFile =
    process.env.SIDECAR_TOKEN_FILE ??
    join(tmpdir(), "sahelflow-sidecar-token");
  try {
    const fromFile = readFileSync(tokenFile, "utf8").trim();
    if (fromFile.length >= 16) return fromFile;
  } catch {
    // The sidecar may still be starting. Live WS delivery remains available;
    // only best-effort status persistence is skipped until the token exists.
  }
  return undefined;
}

/** Provider-side quoted-reply context crossed the loopback boundary (#317). */
export interface SidecarQuotedContext {
  stanzaId: string;
  fromMe: boolean;
  participant?: string;
  stubKind: "text" | "image" | "video" | "audio" | "document";
  stubText?: string;
}

const QUOTED_STANZA_ID_PATTERN = /^[A-Za-z0-9+/=_-]{8,128}$/;
const QUOTED_PARTICIPANT_PATTERN = /^[^@\s]{1,128}@[A-Za-z0-9.-]{1,120}$/;

/** Validate an untrusted quoted context; throws on any bounded-shape breach. */
export function parseWhatsAppQuotedContext(value: unknown): SidecarQuotedContext | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid WhatsApp quoted context");
  }
  const candidate = value as Record<string, unknown>;
  const stanzaId = candidate.stanzaId;
  if (typeof stanzaId !== "string" || !QUOTED_STANZA_ID_PATTERN.test(stanzaId)) {
    throw new Error("Invalid WhatsApp quoted stanza ID");
  }
  const fromMe = candidate.fromMe === true;
  const stubKind = candidate.stubKind;
  if (
    stubKind !== "text" &&
    stubKind !== "image" &&
    stubKind !== "video" &&
    stubKind !== "audio" &&
    stubKind !== "document"
  ) {
    throw new Error("Invalid WhatsApp quoted stub kind");
  }
  let participant: string | undefined;
  if (!fromMe && typeof candidate.participant === "string" && candidate.participant) {
    if (
      candidate.participant.length > 256 ||
      !QUOTED_PARTICIPANT_PATTERN.test(candidate.participant)
    ) {
      throw new Error("Invalid WhatsApp quoted participant");
    }
    participant = candidate.participant;
  }
  let stubText: string | undefined;
  if (typeof candidate.stubText === "string" && candidate.stubText) {
    stubText = Array.from(candidate.stubText).slice(0, 2048).join("");
  }
  return { stanzaId, fromMe, ...(participant ? { participant } : {}), stubKind, ...(stubText ? { stubText } : {}) };
}

function quotedStubMessage(quoted: SidecarQuotedContext): proto.IMessage {
  switch (quoted.stubKind) {
    case "image":
      return { imageMessage: quoted.stubText ? { caption: quoted.stubText } : {} };
    case "video":
      return { videoMessage: quoted.stubText ? { caption: quoted.stubText } : {} };
    case "audio":
      return { audioMessage: {} };
    case "document":
      return { documentMessage: quoted.stubText ? { caption: quoted.stubText } : {} };
    default:
      return { conversation: quoted.stubText ?? "" };
  }
}

/**
 * Quote context embedded on the message content itself.
 *
 * Baileys' `quoted` option always writes
 * `contextInfo.participant = quoted.participant || quoted.key.participant || quoted.key.remoteJid`.
 * Omitting `key.participant` does not help: the chat JID is filled back in, and
 * on a 1:1 or `@lid` chat WhatsApp treats that as a group sender and drops the
 * stanza. Putting `contextInfo` on the content (and not passing `quoted`) is
 * the shape that actually goes out. A real group may still name its participant.
 */
export function quotedSendContent<T extends Record<string, unknown>>(
  jid: string,
  content: T,
  quoted: SidecarQuotedContext | null | undefined,
): T {
  if (!quoted) return content;
  const group = jid.endsWith("@g.us");
  const contextInfo: proto.IContextInfo = {
    stanzaId: quoted.stanzaId,
    quotedMessage: quotedStubMessage(quoted),
    ...(group && quoted.participant
      ? { participant: quoted.participant, remoteJid: jid }
      : {}),
  };
  return { ...content, contextInfo };
}

/**
 * Top-level `proto.Message` fields that carry nothing a seller can read: a
 * reaction, a protocol/system instruction, a poll vote, a pin or keep action,
 * and the Signal sender-key hand-over that can ride beside (or without) a
 * message. Baileys' own `isRealMessage` excludes the same three headline kinds
 * (`protocolMessage`, `reactionMessage`, `pollUpdateMessage`).
 *
 * This is a closed DENY-list on purpose. A kind that is not listed here,
 * including one this code has never seen, is spooled: showing a blank row is
 * cheaper than silently dropping a real customer message.
 */
const NON_CONTENT_MESSAGE_KINDS: ReadonlySet<string> = new Set([
  "reactionMessage",
  "encReactionMessage",
  "protocolMessage",
  "pollUpdateMessage",
  "keepInChatMessage",
  "pinInChatMessage",
  "senderKeyDistributionMessage",
  "fastRatchetKeySenderKeyDistributionMessage",
]);

/** Routing metadata that sits beside the content and is never content itself. */
const MESSAGE_METADATA_KEYS: ReadonlySet<string> = new Set(["messageContextInfo"]);

export type ProviderUpsertContent = "content" | "decrypt-stub" | "non-content";

/**
 * A protocol message is normally a system instruction, but MESSAGE_EDIT with a
 * replacement body is the customer correcting what they wrote (an address, a
 * phone number). The app already renders that body as text, so it stays
 * deliverable.
 */
function isEditWithReplacementBody(kind: string, content: Record<string, unknown>): boolean {
  if (kind !== "protocolMessage") return false;
  const protocol = content.protocolMessage as proto.Message.IProtocolMessage | null | undefined;
  return (
    protocol?.type === proto.Message.ProtocolMessage.Type.MESSAGE_EDIT &&
    protocol.editedMessage != null
  );
}

/**
 * Decide whether a provider upsert carries anything deliverable.
 *
 * Wrappers (disappearing messages, view-once, document-with-caption, edits)
 * are unwrapped with Baileys' own `normalizeMessageContent` first, so a real
 * message inside a wrapper is judged by what it holds.
 *
 *  - "content": at least one top-level kind that is not on the deny-list (or an
 *    edit that carries a replacement body), or nothing recognisable at all.
 *    Anything unknown fails open.
 *  - "decrypt-stub": Baileys could not decrypt it (CIPHERTEXT) and there is no
 *    content to deliver. WhatsApp re-delivers the real message under the SAME
 *    key.id, so spooling the stub would make that real copy a changed-content
 *    conflict that is refused for ever (audit S05a-01).
 *  - "non-content": only deny-listed kinds (reaction, protocol, poll vote ...).
 */
export function classifyProviderUpsertContent(upsert: {
  message?: proto.IMessage | null;
  messageStubType?: number | null;
}): ProviderUpsertContent {
  const content = (normalizeMessageContent(upsert.message ?? undefined) ?? {}) as Record<
    string,
    unknown
  >;
  const kinds = Object.keys(content).filter(
    (kind) => content[kind] != null && !MESSAGE_METADATA_KEYS.has(kind),
  );
  if (
    kinds.some(
      (kind) =>
        !NON_CONTENT_MESSAGE_KINDS.has(kind) || isEditWithReplacementBody(kind, content),
    )
  ) {
    return "content";
  }
  if (upsert.messageStubType === proto.WebMessageInfo.StubType.CIPHERTEXT) {
    return "decrypt-stub";
  }
  return kinds.length > 0 ? "non-content" : "content";
}

export type ProviderSpoolAction =
  | "inbound"
  | "phone-outbound"
  | "skip"
  | "decrypt-stub"
  | "non-content";

/**
 * Which provider upserts become durable inbox traffic.
 *
 * Baileys emits `append` for offline stanzas it has already acked. Those are
 * real messages and must be spooled the same way as `notify`. Status, group,
 * and broadcast surfaces stay out of the spool. A customer message that holds
 * no deliverable content (an undecryptable stub, a reaction, a protocol
 * message ...) is reported as "decrypt-stub" / "non-content" and not spooled.
 * A stanza the seller sent from the phone (fromMe) keeps its own path whatever
 * it carries.
 */
export function providerMessageSpoolAction(
  upsertType: string | undefined,
  message: {
    remoteJid?: string | null;
    id?: string | null;
    fromMe?: boolean | null;
    message?: proto.IMessage | null;
    messageStubType?: number | null;
  },
): ProviderSpoolAction {
  if (upsertType !== "notify" && upsertType !== "append") return "skip";
  if (!message.remoteJid || !message.id) return "skip";
  if (!isIndividualInboundJid(message.remoteJid)) return "skip";
  if (message.fromMe) return "phone-outbound";
  const content = classifyProviderUpsertContent(message);
  return content === "content" ? "inbound" : content;
}

async function postMessageStatus(payload: {
  waMessageId: string;
  jid: string;
  fromMe: boolean;
  deliveryStatus: string;
  error?: string;
}): Promise<void> {
  const token = getSidecarToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  // Patient and retrying: the first call after the app starts is a cold route.
  const outcome = await postToApp({
    url: `${APP_URL}/api/whatsapp/message-status`,
    headers,
    body: JSON.stringify(payload),
    policy: STATUS_CALLBACK_POLICY,
  });
  if (!outcome.ok) {
    logger.warn({ err: outcome.error }, "[W3-12] failed to POST message-status to app");
    diagnostics.record("status.post-failed", {
      attempts: outcome.attempts,
      statusCode: outcome.status,
    });
  }
}

export type ConnectionStatus =
  | "disconnected"
  | "connecting"
  | "qr"
  | "connected";

export interface WhatsAppUser {
  id: string;
  name?: string;
}

export interface IncomingMessage {
  key: {
    remoteJid: string;
    fromMe: boolean;
    id: string;
    participant?: string;
  };
  message: {
    conversation?: string;
    extendedTextMessage?: { text?: string };
  } & Record<string, unknown>;
  messageTimestamp: number;
  pushName?: string;
}

export interface SidecarEvent {
  type: "status" | "qr" | "message" | "message-update";
  updates?: Array<{
    jid: string;
    id: string;
    fromMe: boolean;
    update: Record<string, unknown>;
  }>;
  status?: ConnectionStatus;
  user?: WhatsAppUser;
  qr?: string;
  message?: IncomingMessage;
}

/**
 * C1 ingress scope: SahelFlow projects 1:1 WhatsApp conversations only
 * (canonical PN and LID addresses; ledger #317 marks group/status/provider
 * broadcast surfaces intentionally unsupported). Anything else —
 * `status@broadcast`, `@g.us` groups, `@newsletter` — is skipped at the
 * sidecar boundary with a log line instead of polluting the inbox queue with
 * conversations the app cannot govern.
 */
export function isIndividualInboundJid(remoteJid: string | undefined): boolean {
  if (!remoteJid) return false;
  return remoteJid.endsWith("@s.whatsapp.net") || remoteJid.endsWith("@lid");
}

type Subscriber = (event: SidecarEvent) => void;

const MAX_CACHED_MESSAGES = 2_000;
const MAX_CACHED_CHATS = 500;
const NON_RETRYABLE_DISCONNECT_CODES = new Set<number>([
  DisconnectReason.loggedOut,
  DisconnectReason.connectionReplaced,
  DisconnectReason.multideviceMismatch,
  401,
  403,
  411,
  440,
]);

class BoundedMessageStore {
  private readonly messages = new Map<string, proto.IWebMessageInfo>();
  private readonly chatMessages = new Map<string, string[]>();
  private readonly chats = new Map<string, { id: string; name?: string; unreadCount?: number }>();

  bind(ev: WASocket["ev"]): void {
    ev.on("chats.upsert", (items) => {
      for (const chat of items) {
        if (!chat.id) continue;
        this.upsertChat(chat.id, chat.name ?? undefined, chat.unreadCount ?? undefined);
      }
    });
    ev.on("messages.upsert", ({ messages }) => {
      for (const msg of messages) {
        this.record(msg);
      }
    });
  }

  private upsertChat(id: string, name?: string, unreadCount?: number): void {
    const existing = this.chats.get(id);
    if (existing) this.chats.delete(id);
    this.chats.set(id, {
      id,
      name: name ?? existing?.name,
      unreadCount: unreadCount ?? existing?.unreadCount ?? 0,
    });
    if (this.chats.size > MAX_CACHED_CHATS) {
      const oldest = this.chats.keys().next().value;
      if (oldest) this.chats.delete(oldest);
    }
  }

  record(msg: proto.IWebMessageInfo): void {
    const jid = msg.key?.remoteJid;
    const id = msg.key?.id;
    if (!jid || !id) return;
    const cacheKey = `${jid}:${id}`;
    if (this.messages.has(cacheKey)) {
      this.messages.delete(cacheKey);
    }
    this.messages.set(cacheKey, msg);
    const list = this.chatMessages.get(jid) ?? [];
    if (!list.includes(cacheKey)) {
      list.push(cacheKey);
      if (list.length > 200) list.shift();
      this.chatMessages.set(jid, list);
    }
    if (!this.chats.has(jid)) {
      this.upsertChat(jid, msg.pushName ?? undefined, 0);
    }
    while (this.messages.size > MAX_CACHED_MESSAGES) {
      const oldest = this.messages.keys().next().value;
      if (!oldest) break;
      this.messages.delete(oldest);
      const sepIdx = oldest.indexOf(":");
      if (sepIdx > 0) {
        const oldJid = oldest.slice(0, sepIdx);
        const ids = this.chatMessages.get(oldJid);
        if (ids) {
          const filtered = ids.filter((entry) => entry !== oldest);
          if (filtered.length === 0) this.chatMessages.delete(oldJid);
          else this.chatMessages.set(oldJid, filtered);
        }
      }
    }
  }

  loadMessage(jid: string, id: string): proto.IWebMessageInfo | undefined {
    const cacheKey = `${jid}:${id}`;
    const hit = this.messages.get(cacheKey);
    if (hit) {
      this.messages.delete(cacheKey);
      this.messages.set(cacheKey, hit);
    }
    return hit;
  }

  allChats(): Array<{ id: string; name?: string; unreadCount?: number }> {
    return Array.from(this.chats.values()).reverse();
  }

  messagesForChat(jid: string): proto.IWebMessageInfo[] {
    const keys = this.chatMessages.get(jid) ?? [];
    const out: proto.IWebMessageInfo[] = [];
    for (const key of keys) {
      const msg = this.messages.get(key);
      if (msg) out.push(msg);
    }
    return out;
  }
}

export class WhatsAppManager {
  private sock: WASocket | null = null;
  private store: BoundedMessageStore | null = null;
  private status: ConnectionStatus = "disconnected";
  private user: WhatsAppUser | null = null;
  /**
   * The paired account in the saved login credentials, known as soon as they
   * are loaded and long before the connection reports "open". See
   * inbound-subscriber.ts for why the inbound gate needs it.
   */
  private pairedAccountId: string | null = null;
  private currentQr: string | null = null;
  private subscribers = new Set<Subscriber>();
  private connecting = false;
  private reconnectAttempts = 0;
  private liveness: LivenessTracker | null = null;
  private livenessFirstTimer: ReturnType<typeof setTimeout> | null = null;
  private livenessTimer: ReturnType<typeof setInterval> | null = null;
  private livenessLagTimer: ReturnType<typeof setInterval> | null = null;
  private livenessProbeInFlight = false;
  private reconnectWatchdog: ReturnType<typeof setInterval> | null = null;
  /**
   * Receives every Baileys dispatch marker (the message id written to the
   * WhatsApp socket next). The durable dispatcher uses it to tell a failure
   * that sent nothing from one that may have reached WhatsApp.
   */
  onProviderDispatch: ((providerMessageId: string) => void) | null = null;
  /** Provider message ids whose dispatch marker has already been logged. */
  private providerWrites = new Set<string>();

  /**
   * Record a Baileys dispatch marker and forward it to the durable dispatcher.
   * A quoted retry must not send a second stanza after this has fired.
   */
  recordProviderWrite(providerMessageId: string): void {
    if (!providerMessageId) return;
    this.providerWrites.add(providerMessageId);
    if (this.providerWrites.size > 10_000) {
      const oldest = this.providerWrites.values().next().value;
      if (oldest) this.providerWrites.delete(oldest);
    }
    this.onProviderDispatch?.(providerMessageId);
  }

  subscribe(fn: Subscriber): () => void {
    this.subscribers.add(fn);
    return () => this.subscribers.delete(fn);
  }

  private undecryptableListener: ((count: number) => void) | null = null;

  /** Told how many decrypt stubs an upsert held (a count; the real message arrives again). */
  onUndecryptable(listener: (count: number) => void): void {
    this.undecryptableListener = listener;
  }

  private emit(event: SidecarEvent): void {
    for (const fn of this.subscribers) {
      try {
        fn(event);
      } catch (err) {
        logger.error({ err }, "subscriber threw");
      }
    }
  }

  getStatus(): {
    status: ConnectionStatus;
    user: WhatsAppUser | null;
    hasQr: boolean;
  } {
    return {
      status: this.status,
      user: this.user,
      hasQr: this.currentQr !== null,
    };
  }

  getQr(): string | null {
    return this.currentQr;
  }

  /** The paired account's id from the saved credentials, or null when not paired. */
  credentialAccountId(): string | null {
    return this.pairedAccountId;
  }

  async start(): Promise<void> {
    if (this.connecting || this.sock) return;
    this.connecting = true;
    try {
      await this.connect();
    } catch (error) {
      // A failed setup must be both retryable and truthful. Do not leave the
      // UI indefinitely reporting "connecting" after no socket was created.
      this.sock = null;
      this.status = "disconnected";
      this.user = null;
      this.pairedAccountId = null;
      this.currentQr = null;
      this.emit({ type: "status", status: "disconnected" });
      throw error;
    } finally {
      this.connecting = false;
    }
  }

  private async connect(): Promise<void> {
    this.status = "connecting";
    this.currentQr = null;
    this.emit({ type: "status", status: "connecting" });

    // Where the time goes before the socket even exists. Unlocking the stored
    // key runs a synchronous PowerShell on Windows, so on a slow PC this can be
    // seconds during which the sidecar answers nothing.
    const connectStartedAt = performance.now();
    const { state, saveCreds } = await useProtectedWhatsAppAuthState();
    const authLoadMs = Math.round(performance.now() - connectStartedAt);
    const savedAccountId = state.creds.me?.id;
    this.pairedAccountId =
      typeof savedAccountId === "string" && savedAccountId.length > 0
        ? savedAccountId
        : null;
    const versionStartedAt = performance.now();
    const versionResult = await fetchLatestWaWebVersion({
      signal: AbortSignal.timeout(WA_VERSION_LOOKUP_TIMEOUT_MS),
    });
    diagnostics.record("connect.timing", {
      authLoadMs,
      versionMs: Math.round(performance.now() - versionStartedAt),
      versionLatest: versionResult.isLatest,
      sinceProcessStartSec: Math.round(process.uptime()),
    });

    // Fresh device linking is version-sensitive. Current Baileys has had cases
    // where its repository/default version was accepted far enough to show a QR
    // but WhatsApp refused the final link. For an unregistered session, fail
    // truthfully rather than display a QR produced with an unverified fallback.
    if (!versionResult.isLatest && !state.creds.registered) {
      throw new Error("Current WhatsApp Web version could not be verified for device pairing");
    }
    if (!versionResult.isLatest) {
      logger.warn(
        { version: versionResult.version },
        "using Baileys fallback version for an already registered WhatsApp session",
      );
    }
    const version = versionResult.version;

    this.store = new BoundedMessageStore();

    // The provider logger forwards everything to the sidecar logger and also
    // reports the dispatch marker, whatever the configured log level.
    const providerLogger = createDispatchObservingLogger(logger, (messageId) => {
      this.recordProviderWrite(messageId);
    });

    this.sock = makeWASocket({
      version,
      // Baileys' recommended key-store cache: signal sessions and pre-keys are
      // read from the protected store once and kept in process memory, so a
      // send no longer decrypts every device session from disk. Writes still
      // go through the protected durable store first.
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, providerLogger),
      },
      logger: providerLogger,
      printQRInTerminal: false,
      browser: ["SahelFlow", "Chrome", "3.0.0"],
      markOnlineOnConnect: false,
      getMessage: async (key) => {
        if (this.store) {
          const msg = this.store.loadMessage(
            key.remoteJid ?? "",
            key.id ?? "",
          );
          return (msg?.message ?? undefined) as proto.IMessage | undefined;
        }
        return undefined;
      },
    });

    this.store.bind(this.sock.ev);
    this.observeOfflineBacklog(this.sock);
    // Counts how customers arrive (hidden id or phone); numbers only, nothing is stored about who.
    attachJidEvidence(this.sock, jidEvidence);
    this.sock.ev.on("creds.update", () => {
      void Promise.resolve()
        .then(() => saveCreds())
        .catch((firstError) => {
          logger.warn({ err: firstError }, "saveCreds failed — retrying once");
          return Promise.resolve()
            .then(() => saveCreds())
            .catch((retryError) => {
              logger.error({ err: retryError }, "saveCreds retry failed");
            });
        });
    });

    this.sock.ev.on("connection.update", (update) => {
      const { connection, qr, lastDisconnect } = update;

      // When the provider says it has delivered the messages that arrived
      // while this device was offline, and whether the device is online.
      if (
        update.receivedPendingNotifications !== undefined ||
        update.isOnline !== undefined ||
        update.isNewLogin !== undefined
      ) {
        diagnostics.record("connection.update", {
          receivedPendingNotifications: update.receivedPendingNotifications,
          isOnline: update.isOnline,
          isNewLogin: update.isNewLogin,
        });
      }

      if (qr) {
        this.currentQr = qr;
        this.status = "qr";
        this.emit({ type: "qr", qr });
      }

      if (connection === "open") {
        this.currentQr = null;
        this.status = "connected";
        this.reconnectAttempts = 0;
        this.clearReconnectWatchdog();
        const u = this.sock?.user;
        this.user = u
          ? { id: u.id ?? "", name: u.name ?? undefined }
          : null;
        this.emit({
          type: "status",
          status: "connected",
          user: this.user ?? undefined,
        });
        logger.info({ user: this.user }, "connected");
        diagnostics.record("connection.open", {
          reconnectAttempts: 0,
          openAfterMs: Math.round(performance.now() - connectStartedAt),
        });
        const creds = state.creds as unknown as {
          myAppStateKeyId?: string;
          accountSyncCounter?: number;
          registered?: boolean;
        };
        // Booleans and counters only, never a key or an identity.
        diagnostics.record("session.state", {
          appStateKey: Boolean(creds.myAppStateKeyId),
          accountSyncCounter: creds.accountSyncCounter ?? 0,
          registered: Boolean(creds.registered),
        });
        if (this.sock) {
          this.startLiveness(this.sock, () => Boolean(creds.myAppStateKeyId));
        }
      }

      if (connection === "close") {
        const code = (lastDisconnect?.error as Boom)?.output?.statusCode;
        diagnostics.record("connection.close", {
          statusCode: code ?? null,
          reconnectAttempts: this.reconnectAttempts,
          ...describeError(lastDisconnect?.error),
        });
        this.stopLiveness();
        const isTerminalDisconnect =
          typeof code === "number" && NON_RETRYABLE_DISCONNECT_CODES.has(code);
        const shouldReconnect = !isTerminalDisconnect && this.reconnectAttempts < 5;

        this.sock = null;
        if (code === DisconnectReason.loggedOut || code === 401) {
          this.clearAuth();
          this.clearReconnectWatchdog();
          this.status = "disconnected";
          this.user = null;
          this.emit({ type: "status", status: "disconnected" });
          logger.warn("logged out — auth cleared");
        } else if (isTerminalDisconnect) {
          this.clearReconnectWatchdog();
          this.status = "disconnected";
          this.emit({ type: "status", status: "disconnected" });
          logger.warn(
            { code },
            "terminal WhatsApp disconnect (session replaced / forbidden / mismatch) — halting reconnect loop",
          );
        } else if (shouldReconnect) {
          this.reconnectAttempts++;
          const baseDelay = Math.min(2000 * 2 ** (this.reconnectAttempts - 1), 30000);
          const jitter = Math.floor(Math.random() * Math.min(1500, baseDelay * 0.3));
          const delay = baseDelay + jitter;
          this.status = "connecting";
          this.emit({ type: "status", status: "connecting" });
          logger.warn(
            { code, attempt: this.reconnectAttempts, delay },
            "reconnecting",
          );
          setTimeout(() => {
            this.connect().catch((error) => {
              // An unhandled rejection here previously both crashed-or-stalled
              // the loop and left the UI stuck on "connecting". Fail
              // truthfully and let the watchdog take over.
              logger.error({ err: error }, "reconnect attempt failed");
              this.sock = null;
              this.status = "disconnected";
              this.emit({ type: "status", status: "disconnected" });
              this.scheduleReconnectWatchdog();
            });
          }, delay);
        } else {
          this.status = "disconnected";
          this.emit({ type: "status", status: "disconnected" });
          logger.error({ code }, "gave up reconnecting — watchdog will keep retrying in the background");
          this.scheduleReconnectWatchdog();
        }
      }
    });

    this.sock.ev.on("messages.upsert", ({ messages, type }) => {
      this.ingestMessagesUpsert(type, messages);
    });

    this.sock.ev.on("messages.update", (updates) => {
      const updateList = updates
        .filter((u) => u.key.remoteJid && u.key.id)
        .map((u) => ({
          jid: u.key.remoteJid ?? "",
          id: u.key.id ?? "",
          fromMe: u.key.fromMe ?? false,
          update: (u.update ?? {}) as Record<string, unknown>,
        }));
      if (updateList.length) {
        this.emit({
          type: "message-update",
          updates: updateList,
        } as SidecarEvent);
      }

      for (const u of updates) {
        if (!u.key.fromMe) continue;
        const upd = (u.update ?? {}) as Record<string, unknown>;
        // Canonical enum-truthful mapping (delivery-status.ts): SERVER_ACK is
        // "sent", DELIVERY_ACK is "delivered", ERROR is "failed" — including
        // device-failure receipts that carry only messageStubParameters.
        const mappedStatus = mapBaileysStatusUpdate(upd);
        if (!mappedStatus) continue;
        if (mappedStatus === "failed") {
          const failureText = baileysFailureText(upd);
          void postMessageStatus({
            waMessageId: u.key.id ?? "",
            jid: u.key.remoteJid ?? "",
            fromMe: true,
            deliveryStatus: "failed",
            ...(failureText ? { error: failureText } : {}),
          });
        } else {
          void postMessageStatus({
            waMessageId: u.key.id ?? "",
            jid: u.key.remoteJid ?? "",
            fromMe: true,
            deliveryStatus: mappedStatus,
          });
        }
      }
    });
  }

  /**
   * Emit spoolable 1:1 upserts. `append` is the offline path Baileys has
   * already acked; status, group, and broadcast never leave this method, and
   * neither do undecryptable stubs or non-content kinds (reactions, protocol
   * messages ...): see providerMessageSpoolAction.
   */
  ingestMessagesUpsert(
    type: string | undefined,
    messages: ReadonlyArray<proto.IWebMessageInfo>,
  ): void {
    let accepted = 0;
    let decryptStubs = 0;
    let nonContent = 0;
    for (const message of messages) {
      const action = providerMessageSpoolAction(type, {
        remoteJid: message.key?.remoteJid,
        id: message.key?.id,
        fromMe: message.key?.fromMe,
        message: message.message,
        messageStubType: message.messageStubType,
      });
      if (action === "decrypt-stub") {
        decryptStubs += 1;
        continue;
      }
      if (action === "non-content") {
        nonContent += 1;
        continue;
      }
      if (action === "skip") continue;
      const incoming = this.toIncoming(message);
      if (!incoming?.key.remoteJid || !incoming.key.id) continue;
      this.emit({ type: "message", message: incoming });
      accepted += 1;
    }
    this.liveness?.noteUpserts(messages.length);
    if (messages.length > 0) {
      // Counts only, never a JID or text. This is the line that shows whether
      // WhatsApp delivered anything at all, and how much of it was usable.
      diagnostics.record("inbound.upsert", {
        upsertType: type ?? "none",
        received: messages.length,
        accepted,
      });
    }
    // Counts only, with the reason. Never an id, a JID or any text: for a stub
    // the real message re-arrives under the same id and is then a normal first
    // event, so nothing about the stub has to be remembered.
    if (decryptStubs > 0) {
      try {
        this.undecryptableListener?.(decryptStubs);
      } catch {
        // Counting must never break the receive path.
      }
      diagnostics.record("inbound.dropped", {
        reason: "decrypt-stub",
        upsertType: type ?? "none",
        count: decryptStubs,
      });
    }
    if (nonContent > 0) {
      diagnostics.record("inbound.dropped", {
        reason: "non-content",
        upsertType: type ?? "none",
        count: nonContent,
      });
    }
  }

  private toIncoming(m: proto.IWebMessageInfo): IncomingMessage | null {
    const key = m.key;
    if (!key?.remoteJid) return null;
    return {
      key: {
        remoteJid: key.remoteJid,
        fromMe: key.fromMe ?? false,
        id: key.id ?? "",
        // The app refuses the whole envelope if any of these three is out of
        // shape, so each is made to fit before it is spooled.
        participant: conformParticipant(key.participant),
      },
      message: (m.message ?? {}) as IncomingMessage["message"],
      messageTimestamp: conformMessageTimestamp(m.messageTimestamp),
      pushName: conformPushName(m.pushName),
    };
  }

  private async sendToProvider(
    jid: string,
    content: Parameters<WASocket["sendMessage"]>[1],
    messageId: string | undefined,
    quoted: SidecarQuotedContext | null | undefined,
  ): Promise<{ id: string; status: string }> {
    if (!this.sock || this.status !== "connected") {
      throw new Error(`Not connected (status=${this.status})`);
    }
    const quotedContent = quotedSendContent(
      jid,
      content as Record<string, unknown>,
      quoted,
    ) as typeof content;
    const attempt = (withQuote: boolean) => {
      const options = messageId ? { messageId } : undefined;
      return this.sock!.sendMessage(
        jid,
        withQuote ? quotedContent : content,
        options,
      );
    };
    try {
      const sent = await attempt(true);
      return {
        id: sent?.key?.id ?? "",
        status: String(sent?.status ?? "sent"),
      };
    } catch (error) {
      if (!quoted) throw error;
      // A second stanza is only safe when the first write never started.
      // After the dispatch marker the outcome is ambiguous and must surface
      // as the first attempt, not a silent unquoted resend.
      if (!this.quoteRetryIsBeforeWrite(messageId, error)) throw error;
      logger.warn(
        { err: error },
        "[quote] quoted reply failed before the provider write; sending without the quote",
      );
      const sent = await attempt(false);
      return {
        id: sent?.key?.id ?? "",
        status: String(sent?.status ?? "sent"),
      };
    }
  }

  private quoteRetryIsBeforeWrite(messageId: string | undefined, error: unknown): boolean {
    if (error instanceof SendNotDispatchedError || failedBeforeWrite(error)) {
      return true;
    }
    if (!messageId) return false;
    return !this.providerWrites.has(messageId);
  }

  async sendMessage(
    to: string,
    text: string,
    messageId?: string,
    quoted?: SidecarQuotedContext | null,
  ): Promise<{ id: string; status: string }> {
    if (!this.sock || this.status !== "connected") {
      throw new Error(`Not connected (status=${this.status})`);
    }
    const jid = this.toJid(to);
    return this.sendToProvider(jid, { text }, messageId, quoted);
  }

  async sendImage(
    to: string,
    image: Uint8Array,
    mimetype: string,
    caption: string,
    messageId?: string,
    quoted?: SidecarQuotedContext | null,
  ): Promise<{ id: string; status: string }> {
    if (!this.sock || this.status !== "connected") {
      throw new Error(`Not connected (status=${this.status})`);
    }
    if (!/^(image\/(?:jpeg|png|webp))$/i.test(mimetype) || image.byteLength <= 0) {
      throw new Error("Image send requires bounded JPEG, PNG or WebP bytes");
    }
    const jid = this.toJid(to);
    return this.sendToProvider(
      jid,
      {
        image: Buffer.from(image.buffer, image.byteOffset, image.byteLength),
        mimetype: mimetype.toLowerCase(),
        ...(caption ? { caption } : {}),
      },
      messageId,
      quoted,
    );
  }

  async sendVideo(
    to: string,
    video: Uint8Array,
    mimetype: string,
    caption: string,
    messageId?: string,
    quoted?: SidecarQuotedContext | null,
  ): Promise<{ id: string; status: string }> {
    if (!this.sock || this.status !== "connected") {
      throw new Error(`Not connected (status=${this.status})`);
    }
    if (mimetype.toLowerCase() !== "video/mp4" || video.byteLength <= 0) {
      throw new Error("Video send requires bounded MP4 bytes");
    }
    const jid = this.toJid(to);
    return this.sendToProvider(
      jid,
      {
        video: Buffer.from(video.buffer, video.byteOffset, video.byteLength),
        mimetype: "video/mp4",
        ...(caption ? { caption } : {}),
      },
      messageId,
      quoted,
    );
  }

  async sendDocument(
    to: string,
    document: Uint8Array,
    mimetype: string,
    fileName: string,
    caption: string,
    messageId?: string,
    quoted?: SidecarQuotedContext | null,
  ): Promise<{ id: string; status: string }> {
    if (!this.sock || this.status !== "connected") {
      throw new Error(`Not connected (status=${this.status})`);
    }
    // The media type is the authenticated classification resolved by the
    // app's encrypted storage authority; OOXML documents are ZIP containers
    // and arrive already resolved to their declared Office mimetype so the
    // recipient's phone renders the real document, never a raw .zip.
    const normalizedType = mimetype.toLowerCase();
    if (
      !/^(application\/(?:pdf|zip|x-ole-storage|msword|vnd\.openxmlformats-officedocument\.wordprocessingml\.document|vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet|vnd\.ms-excel)|text\/(?:plain|csv))$/.test(
        normalizedType,
      ) ||
      document.byteLength <= 0 ||
      !fileName ||
      fileName.length > 180
    ) {
      throw new Error("Document send requires bounded classified bytes and a file name");
    }
    const jid = this.toJid(to);
    return this.sendToProvider(
      jid,
      {
        document: Buffer.from(
          document.buffer,
          document.byteOffset,
          document.byteLength,
        ),
        mimetype: normalizedType,
        fileName,
        ...(caption ? { caption } : {}),
      },
      messageId,
      quoted,
    );
  }

  async sendVoice(
    to: string,
    audio: Uint8Array,
    mimetype: string,
    voiceMessage: boolean,
    durationSeconds: number | null,
    messageId?: string,
    quoted?: SidecarQuotedContext | null,
  ): Promise<{ id: string; status: string }> {
    if (!this.sock || this.status !== "connected") {
      throw new Error(`Not connected (status=${this.status})`);
    }
    // The media type is the authenticated sniffed classification from the
    // encrypted storage authority. A WhatsApp voice note (PTT) is only ever
    // the canonical OGG/Opus provider form; every other authenticated audio
    // container is sent as a plain audio attachment.
    const normalizedType = mimetype.toLowerCase();
    if (
      !/^audio\/(?:ogg|wav|mpeg|aac|mp4)$/.test(normalizedType) ||
      audio.byteLength <= 0 ||
      audio.byteLength > MAX_OUTBOUND_VOICE_BYTES
    ) {
      throw new Error("Voice send requires bounded classified audio bytes");
    }
    if (voiceMessage && normalizedType !== "audio/ogg") {
      throw new Error("WhatsApp voice notes require authenticated OGG/Opus audio");
    }
    const jid = this.toJid(to);
    return this.sendToProvider(
      jid,
      {
        audio: Buffer.from(audio.buffer, audio.byteOffset, audio.byteLength),
        mimetype: voiceMessage ? "audio/ogg; codecs=opus" : normalizedType,
        ptt: voiceMessage,
        // Baileys forwards this as the provider `seconds` field; a
        // value authenticated from the staged bytes keeps recipient
        // duration display truthful.
        ...(durationSeconds ? { seconds: durationSeconds } : {}),
      },
      messageId,
      quoted,
    );
  }

  async downloadMedia(message: IncomingMessage): Promise<AsyncIterable<Uint8Array>> {
    if (!this.sock || this.status !== "connected") {
      throw new Error(`Not connected (status=${this.status})`);
    }
    if (message.key.fromMe || !message.key.remoteJid || !message.key.id) {
      throw new Error("Media download requires an exact inbound WhatsApp message identity");
    }
    const activeSocket = this.sock;
    const downloaded = await downloadMediaMessage(
      message as proto.IWebMessageInfo,
      "stream",
      {},
      {
        logger,
        reuploadRequest: (providerMessage) =>
          activeSocket.updateMediaMessage(providerMessage),
      },
    );
    if (Buffer.isBuffer(downloaded)) {
      throw new Error("Baileys returned a buffer for a stream media request");
    }
    return downloaded as unknown as AsyncIterable<Uint8Array>;
  }

  listChats(limit = 50): Array<{
    jid: string;
    name: string;
    lastMessage?: { text: string; timestamp: number; fromMe: boolean };
    unread: number;
  }> {
    if (!this.store) return [];
    const chats = this.store.allChats();
    return chats.slice(0, limit).map((c) => {
      const msgs = this.store?.messagesForChat(c.id) ?? [];
      const last = msgs[msgs.length - 1];
      const lastText =
        last?.message?.conversation ??
        last?.message?.extendedTextMessage?.text ??
        "";
      return {
        jid: c.id,
        name: c.name ?? c.id,
        lastMessage: last
          ? {
              text: lastText,
              timestamp:
                typeof last.messageTimestamp === "number"
                  ? (last.messageTimestamp as number)
                  : 0,
              fromMe: last.key?.fromMe ?? false,
            }
          : undefined,
        unread: c.unreadCount ?? 0,
      };
    });
  }

  getMessages(jid: string, limit = 100): IncomingMessage[] {
    if (!this.store) return [];
    const arr = this.store.messagesForChat(jid);
    return arr
      .slice(-limit)
      .map((m) => this.toIncoming(m))
      .filter((m): m is IncomingMessage => m !== null);
  }

  async logout(): Promise<void> {
    this.clearReconnectWatchdog();
    this.stopLiveness();
    if (this.sock) {
      try {
        await this.sock.logout();
      } catch {
        // best effort
      }
      this.sock = null;
    }
    this.clearAuth();
    this.status = "disconnected";
    this.user = null;
    this.currentQr = null;
    this.emit({ type: "status", status: "disconnected" });
  }

  private clearAuth(): void {
    this.pairedAccountId = null;
    try {
      clearProtectedWhatsAppAuthState();
    } catch {
      // best effort
    }
  }

  /**
   * C1 watchdog: a slow background reconnect cadence after the bounded
   * fast-reconnect budget gives up (sleep/network outage longer than ~40s).
   * Without it, the sidecar stayed disconnected until a manual "connect"
   * press and every message sent meanwhile was lost to the inbox.
   */
  /**
   * Record, as counts only, what the provider says it held for this device
   * while it was away (offline_preview) and how many it handled (offline).
   * Diagnostics only: nothing here changes message flow.
   */
  private observeOfflineBacklog(sock: WASocket): void {
    const ws = sock.ws as unknown as {
      on?: (event: string, listener: (node: unknown) => void) => unknown;
    };
    if (!ws || typeof ws.on !== "function") return;
    const watch = (event: string, childTag: string, record: string) => {
      ws.on?.(event, (node) => {
        try {
          diagnostics.record(record, summarizeOfflineNode(node, childTag) ?? {});
        } catch {
          // Diagnostics must never disturb the connection.
        }
      });
    };
    watch("CB:ib,,offline_preview", "offline_preview", "offline.preview");
    watch("CB:ib,,offline", "offline", "offline.done");
  }

  /**
   * Start measuring whether this socket receives. Diagnostics only: nothing
   * here reconnects, flushes or alters message flow (see liveness.ts).
   */
  private startLiveness(sock: WASocket, hasAppStateKey: () => boolean): void {
    this.stopLiveness();
    const tracker = new LivenessTracker();
    this.liveness = tracker;
    try {
      const ws = (
        sock as unknown as {
          ws?: { on?: (event: string, listener: () => void) => unknown };
        }
      ).ws;
      ws?.on?.("frame", () => tracker.noteFrame());
    } catch {
      // Evidence only: a socket without this hook simply reports zero frames.
    }
    const sample = () => void this.recordLiveness(sock, tracker, hasAppStateKey);
    this.livenessFirstTimer = setTimeout(sample, LIVENESS_FIRST_SAMPLE_MS);
    this.livenessTimer = setInterval(sample, LIVENESS_SAMPLE_EVERY_MS);
    // How late this process runs its own timers: the direct measure of
    // synchronous work (disk, PowerShell, crypto) holding the thread.
    const lag = new LoopLagProbe(LIVENESS_LAG_TICK_MS);
    this.livenessLagTimer = setInterval(
      () => tracker.noteLag(lag.tick()),
      LIVENESS_LAG_TICK_MS,
    );
    this.livenessFirstTimer.unref?.();
    this.livenessTimer.unref?.();
    this.livenessLagTimer.unref?.();
  }

  private stopLiveness(): void {
    if (this.livenessFirstTimer) clearTimeout(this.livenessFirstTimer);
    if (this.livenessTimer) clearInterval(this.livenessTimer);
    if (this.livenessLagTimer) clearInterval(this.livenessLagTimer);
    this.livenessFirstTimer = null;
    this.livenessTimer = null;
    this.livenessLagTimer = null;
    this.liveness = null;
  }

  private async recordLiveness(
    sock: WASocket,
    tracker: LivenessTracker,
    hasAppStateKey: () => boolean,
  ): Promise<void> {
    if (this.sock !== sock || this.status !== "connected") return;
    // Sample first, so the probe's own traffic is not counted in this window.
    const sample = tracker.sample();
    let buffering: boolean | null = null;
    try {
      const events = (
        sock as unknown as { ev?: { isBuffering?: () => boolean } }
      ).ev;
      buffering = events?.isBuffering?.() ?? null;
    } catch {
      buffering = null;
    }
    const ownId = sock.user?.id;
    const lookup = (
      sock as unknown as { onWhatsApp?: (...jids: string[]) => Promise<unknown> }
    ).onWhatsApp;
    let probe: { outcome: string; ms: number } = { outcome: "skipped", ms: 0 };
    if (!this.livenessProbeInFlight) {
      this.livenessProbeInFlight = true;
      try {
        probe = await runLivenessProbe(
          ownId && typeof lookup === "function"
            ? () => lookup.call(sock, ownId)
            : null,
          LIVENESS_PROBE_TIMEOUT_MS,
        );
      } finally {
        this.livenessProbeInFlight = false;
      }
    }
    diagnostics.record("liveness", {
      ...sample,
      ...authIoStats.take(),
      buffering,
      appStateKey: hasAppStateKey(),
      probe: probe.outcome,
      probeMs: probe.ms,
    });
  }

  private scheduleReconnectWatchdog(): void {
    if (this.reconnectWatchdog) return;
    const timer = setInterval(() => {
      if (this.sock || this.connecting || this.status !== "disconnected") {
        return;
      }
      logger.info("reconnect watchdog: attempting background reconnect");
      this.start().catch((error) => {
        logger.warn({ err: error }, "reconnect watchdog attempt failed");
      });
    }, RECONNECT_WATCHDOG_INTERVAL_MS);
    timer.unref?.();
    this.reconnectWatchdog = timer;
  }

  private clearReconnectWatchdog(): void {
    if (!this.reconnectWatchdog) return;
    clearInterval(this.reconnectWatchdog);
    this.reconnectWatchdog = null;
  }

  private toJid(input: string): string {
    const trimmed = input.trim();
    if (trimmed.includes("@")) return trimmed;
    let digits = trimmed.replace(/\D/g, "");
    if (digits.startsWith("0")) {
      digits = "213" + digits.slice(1);
    }
    return `${digits}@s.whatsapp.net`;
  }
}

export const wa = new WhatsAppManager();
