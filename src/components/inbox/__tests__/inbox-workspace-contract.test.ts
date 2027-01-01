import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
// Windows checks sources out with CRLF line endings; the assertions below spell multi-line source with \n.
const read = (path: string) => readFileSync(resolve(root, path), "utf8").replace(/\r\n/g, "\n");

describe("Inbox Class-AAA operations desk contract", () => {
  it("routes Inbox through the live V3 workspace with bounded recovery", () => {
    const page = read("src/app/(dashboard)/inbox/page.tsx");
    const workspace = read("src/components/inbox/inbox-v3-workspace.tsx");
    const header = read("src/components/inbox/inbox-v3-header.tsx");

    expect(page).toContain("InboxV3Workspace");
    expect(page).not.toContain("InboxOperationsDesk");
    expect(page).not.toContain("InboxDesktopPrimer");
    expect(workspace).toContain('data-inbox-workspace="v2"');
    expect(workspace).toContain('data-inbox-version="v3"');
    expect(workspace).toContain('data-inbox-operations-desk="true"');
    // The recovery dock is a part of the single link surface (wave 1 track I1).
    expect(read("src/components/inbox/inbox-link-surface.tsx")).toContain("WhatsAppIngressRecoveryDock");
    expect(header).toContain("canRetryIngress");
  });

  it("selects desktop work through resolved Mine state and synchronizes the canonical URL", () => {
    const workspace = read("src/components/inbox/inbox-v3-workspace.tsx");
    expect(workspace).toContain(
      "const [defaultQueueResolved, setDefaultQueueResolved] = useState(false)",
    );
    expect(workspace).toContain("!defaultQueueResolved ||");
    expect(workspace).toContain("const first = visibleQueueChats[0]");
    expect(workspace).not.toContain("visibleQueueChats[0] ?? chats[0]");
    expect(workspace).toContain("selectChat(first)");
    expect(workspace).toContain(
      "`/inbox?conversation=${encodeURIComponent(first.conversationId)}`",
    );
    expect(workspace).not.toContain("MutationObserver");
    expect(workspace).not.toContain("querySelector");
    expect(workspace).not.toContain(".click()");
  });

  it("keeps persisted conversations authoritative independently of transport health", () => {
    const route = read("src/app/api/whatsapp/chats/route.ts");
    expect(route).toContain('where: { channel: "whatsapp", sourceId: { not: null } }');
    expect(route).toContain("conversationId: conversation.id");
    expect(route).toContain("assignmentVersion:");
    expect(route).toContain('source: "database"');
    expect(route).toContain("sidecarReachable");
    expect(route).toContain("SidecarUnavailableError");
    expect(route).toContain("SidecarRequestError");
    // The sidecar status is asked in parallel with the database work and its
    // failure never throws into the list (S05a-09).
    expect(route.indexOf("const sidecarProbe = probeSidecar()")).toBeLessThan(
      route.indexOf("const conversations = await db.conversation.findMany"),
    );
    expect(route).toContain("SIDECAR_PROBE_TIMEOUT_MS");
  });

  it("preserves assignment versions and coalesced live refresh at the authority boundary", () => {
    const route = read("src/app/api/whatsapp/chats/route.ts");
    const assignment = read("src/lib/inbox/conversation-assignment.ts");
    // INB-27: the former god hook is split into concern hooks; the queue,
    // thread and transport pins live at their canonical modules now.
    const queue = read("src/hooks/inbox/use-inbox-chat-queue.ts");
    const thread = read("src/hooks/inbox/use-inbox-thread.ts");
    const transport = read("src/hooks/inbox/use-inbox-transport.ts");
    expect(route).toContain("getConversationAssignmentVersions");
    expect(route).toContain("{ prisma: db, shop: shopContext }");
    expect(route).not.toContain("$queryRaw");
    expect(assignment).toContain("Prisma.join(unique)");
    expect(assignment).toContain('FROM "BusinessAggregateVersion"');
    expect(queue).toContain("CHAT_REFRESH_COALESCE_MS");
    expect(queue).toContain("scheduleChatsRefresh");
    expect(queue).toContain("chatLoadGenerationRef");
    expect(queue).toContain("isLatestChatLoad");
    expect(queue).toContain("loadFallbackProjection(loadGeneration)");
    // Push-down recovery never stops polling: a connected account refreshes
    // at the live cadence, any other state refreshes its status more slowly
    // so a reconnect after sleep re-enables Send without a manual refresh.
    expect(transport).toContain("LIVE_RECOVERY_POLL_MS");
    expect(transport).toContain("STATUS_RECOVERY_POLL_MS");
    expect(transport).toContain(
      'sidecarReachable === true && sidecarStatus === "connected"',
    );
    expect(transport).toContain("if (sending) return;");
    expect(transport).toContain("OPEN_SOCKET_POLL_MS");
    expect(transport).toContain("loadMessages(chat, { background: true })");
    expect(thread).toContain("const isCurrentConversation");
    expect(thread).toContain("messageLoadGenerationRef");
    expect(thread).toContain(
      "messageLoadGenerationRef.current === messageLoadGeneration",
    );
    expect(thread).toContain("messageSelectionGenerationRef");
    expect(thread).toContain("messageMutationGenerationRef");
    expect(thread).toContain(
      "messageMutationGenerationRef.current === mutationGeneration",
    );
    expect(thread).toContain("mergeInboxMessageProjection");
    expect(thread).toContain(
      "mergeInboxMessageProjection(loaded, messagesRef.current)",
    );
    expect(transport).toContain("sendingRef.current");
    expect(transport).toContain("if (cancelled || sendingRef.current) return");
    expect(thread).toContain("inboxMessagesEqual");
    expect(thread).toContain(
      "activeChatRef.current?.conversationId !== conversationId",
    );
    expect(thread).toContain("canApplyLoadedProjection");
    expect(thread).toContain("!background &&");
    expect(thread).toContain("canApplyLoadedProjection() &&");
    expect(thread).toContain(
      "activeChatRef.current?.conversationId === requestedConversationId",
    );
    // The message loader never touches sidecar status; only the transport
    // status handler does (the old slice invariant, re-anchored per module).
    expect(thread).not.toContain("setSidecarReachable");
    expect(transport).toContain("setSidecarReachable(true)");
  });

  it("opens search and command results through canonical persisted conversation ids", () => {
    const search = read("src/lib/search/universal-search-server.ts");
    const facade = read("src/hooks/use-inbox-workspace.ts");
    const queue = read("src/hooks/inbox/use-inbox-chat-queue.ts");
    const queueSurface = read("src/components/inbox/inbox-v3-queue.tsx");

    expect(search).toContain(
      'href: `/inbox?conversation=${encodeURIComponent(conversation.id)}`',
    );
    expect(facade).toContain('inboxParams.get("conversation")');
    expect(queue).toContain("pinnedDeepLinkChatRef");
    expect(queueSurface).toContain("/api/conversations/search?q=");
    expect(queueSurface).toContain("selectChat(canonical ?? chat)");
    expect(queueSurface).toContain(
      "`/inbox?conversation=${encodeURIComponent(chat.conversationId)}`",
    );
  });

  it("keeps transport and durable outbox authority in the composed workspace hooks", () => {
    const facade = read("src/hooks/use-inbox-workspace.ts");
    const queue = read("src/hooks/inbox/use-inbox-chat-queue.ts");
    const outbox = read("src/hooks/inbox/use-inbox-outbox.ts");
    const workspace = read("src/components/inbox/inbox-v3-workspace.tsx");
    const thread = read("src/components/inbox/inbox-v3-thread.tsx");

    expect(workspace).toContain("useInboxWorkspace()");
    expect(queue).toContain('fetch("/api/whatsapp/chats?limit=100"');
    expect(queue).toContain("loadFallbackProjection");
    expect(outbox).toContain("monitorWhatsAppEffect");
    expect(outbox).toContain("retryFailedMessage");
    expect(thread).toContain("retryFailedMessage");
    expect(read("src/components/inbox/inbox-thread-message.tsx")).toContain("MessageStatus");
    // INB-27: the facade stays the single composition root — every concern
    // hook is wired through it, no component imports a sub-hook directly.
    expect(facade).toContain("useInboxChatQueue(");
    expect(facade).toContain("useInboxDrafts(");
    expect(facade).toContain("useInboxThread(");
    expect(facade).toContain("useInboxOutbox(");
    expect(facade).toContain("useInboxTransportHandlers(");
    expect(facade).toContain("useInboxTransportRuntime(");
  });

  it("unifies workflow routing and private notes without weakening concurrency", () => {
    const panel = read("src/components/inbox/inbox-customer-work-panel.tsx");
    const collaboration = read("src/components/inbox/conversation-collaboration-inline.tsx");
    const controls = read("src/components/inbox/conversation-controls.tsx");

    expect(panel).toContain("ConversationControls");
    expect(panel).toContain("ConversationCollaborationInline");
    expect(collaboration).toContain("expectedVersion");
    expect(collaboration).toContain("idempotencyKey");
    expect(collaboration).toContain("response.status === 409");
    expect(controls).toContain("expectedVersion: version");
    expect(controls).toContain("idempotencyKey: idempotencyKey(fingerprint)");
  });

  it("keeps customer, contact, order and financial context independently permission-filtered", () => {
    const route = read("src/app/api/inbox/context/[id]/route.ts");
    expect(route).toContain('"customers.read"');
    expect(route).toContain('"customers.contact.read"');
    expect(route).toContain('"orders.read"');
    expect(route).toContain('"orders.financials.read"');
    expect(route).toContain("totalSpent: canReadFinancials ? customer.totalSpent : null");
    expect(route).toContain("totalPrice: canReadFinancials ? order.totalPrice : null");
  });

  it("makes persistent search operational without moving plaintext message search to cloud", () => {
    const route = read("src/app/api/conversations/search/route.ts");
    expect(route).toContain('requireTrustedAction("conversations.read")');
    expect(route).toContain('"customers.contact.read"');
    expect(route).toContain("searchConversationsIndexed");
    const query = read("src/lib/search/conversation-search-query.ts");
    expect(query).toContain("sourceId: canReadContact ? conversation.sourceId : null");
    expect(query).toContain("messageBodies: conversation.messages.map");
    const runtime = read("src/lib/search/conversation-search-runtime.ts");
    expect(runtime).toContain("take: 500");
    expect(runtime).toContain("take: 50");
  });

  it("represents persisted non-text message types honestly until durable media bytes exist", () => {
    const messages = read("src/app/api/whatsapp/chats/[jid]/messages/route.ts");
    const copy = read("src/lib/i18n/inbox-workspace.ts");

    expect(messages).toContain("messageType: true");
    expect(messages).toContain("messageType: message.messageType");
    expect(read("src/components/inbox/inbox-thread-message.tsx")).toContain("isMediaMessage");
    expect(read("src/components/inbox/inbox-thread-message.tsx")).toContain('copy("mediaMetadataOnly")');
    // Restated: the honest no-file notice now reads in seller language.
    expect(copy).toContain("the file itself is not available on this computer");
  });

  it("keeps one human-reviewed order candidate instead of extraction cards under every message", () => {
    const workspace = read("src/components/inbox/inbox-v3-workspace.tsx");
    const panel = read("src/components/inbox/inbox-customer-work-panel.tsx");

    expect(workspace).toContain("selectedCandidate");
    expect(read("src/components/inbox/inbox-thread-message.tsx")).toContain('copy("chooseOrderMessage")');
    expect(panel).toContain("MessageExtraction");
    expect(panel).toContain("orderCandidate");
  });

  it("keeps inbound recovery visible but bounded away from normal conversation work", () => {
    const recovery = read("src/components/inbox/whatsapp-ingress-recovery-dock.tsx");
    // The three states now live in one list the server is also asked for (see recovery-load).
    expect(recovery).toContain("new Set<string>(RECOVERY_STATUSES)");
    expect(read("src/lib/inbox/recovery-load.ts")).toContain(
      '["retrying", "quarantined", "dead_letter"] as const',
    );
    expect(recovery).toContain("RECOVERY_POLL_MS");
    expect(recovery).toContain('document.visibilityState === "visible"');
    expect(recovery).toContain('fetch("/api/whatsapp/inbound/recovery"');
    expect(recovery).toContain("reason.trim().length < 3");
  });

  it("makes a degraded live transport retryable while the durable projection recovers", () => {
    const header = read("src/components/inbox/inbox-v3-header.tsx");
    // The retry click moved from the header chip to the link surface (wave 1 track I1).
    const surface = read("src/components/inbox/inbox-link-surface.tsx");
    expect(surface).toContain("onClick={() => reconnect()}");
    expect(surface).toContain('link.kind === "connecting" && link.action === "reconnect"');
    expect(header).toContain("reconnect();\n              refreshQr();");
  });

  it("keeps new desk copy governed in English French and Arabic", () => {
    const copy = read("src/lib/i18n/inbox-workspace.ts");
    expect(copy).toContain('queueMine: "Mine"');
    expect(copy).toContain('queueMine: "À moi"');
    expect(copy).toContain('queueMine: "محادثاتي"');
    expect(copy).toContain('composerShortcut: "Enter to send');
    expect(copy).toContain('composerShortcut: "Entrée pour envoyer');
    expect(copy).toContain('composerShortcut: "Enter للإرسال');
  });

  it("starts the empty Arabic reply composer in RTL without forcing other locales", () => {
    const thread = read("src/components/inbox/inbox-v3-thread.tsx");
    expect(thread).toContain("replyText.trim()");
    expect(thread).toContain('locale === "ar"');
    expect(thread).toContain('? "auto"');
    expect(thread).toContain('? "rtl"');
    expect(read("src/components/inbox/inbox-composer-style.ts")).toContain("text-start");
  });

  it("compacts the v3 composer into one attach menu and closes the message-list dead space", () => {
    const thread = read("src/components/inbox/inbox-v3-thread.tsx");
    // One bounded attach entry point instead of a wide icon row.
    expect(thread).toContain('data-inbox-attach-menu="true"');
    expect(thread).toContain('data-inbox-image-picker="true"');
    expect(thread).toContain('data-inbox-video-picker="true"');
    expect(thread).toContain('data-inbox-document-picker="true"');
    // No standalone shortcut hint line under the composer.
    expect(thread).not.toContain('copy("composerShortcut")');
    // Short conversations anchor to the composer (no dead space below).
    // (Via the system anchoring attribute; the former class variants lost to
    // Radix's inline `display: table` and never took effect.)
    expect(thread).toContain("data-anchor-end={messages.length > 0 && !loadingMessages");
    const systemCss = read("src/app/experience-system.css");
    expect(systemCss).toContain('[data-slot="scroll-area"][data-anchor-end="true"]');
    expect(systemCss).toContain("justify-content: flex-end");
  });

  it("makes status and reviewed AI extraction first-class thread-header actions", () => {
    // STR-01: the header actions live in the extracted thread-header module.
    const header = read("src/components/inbox/inbox-thread-header.tsx");
    const thread = read("src/components/inbox/inbox-v3-thread.tsx");
    expect(thread).toContain("<InboxThreadHeader");
    expect(header).toContain("<StatusControl");
    expect(header).toContain("conversationId={activeChat.conversationId}");
    expect(header).toContain('size="icon-sm"');
    // The primary action says what it does in words (visible label = name);
    // the long explanation stays in the tooltip.
    expect(header).toContain('aria-label={copy("threadOrderAction")}');
    expect(header).toContain('{t("inbox.extractOrderProfessionally")}');
    expect(header).toContain("<TooltipContent");
    expect(header).toContain("<MessageExtraction");
    expect(header).toContain("messageId={selectedCandidate.id}");
    expect(thread).not.toContain('className="hidden xl:inline"');
    for (const locale of ["en", "fr", "ar"]) {
      expect(read(`src/lib/i18n/locales/${locale}.json`)).toContain(
        '"inbox.aiOrderAssistant"',
      );
      expect(read(`src/lib/i18n/locales/${locale}.json`)).toContain(
        '"inbox.extractOrderProfessionally"',
      );
    }
  });
});
