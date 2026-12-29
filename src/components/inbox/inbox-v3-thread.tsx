"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  Check,
  ChevronDown,
  ChevronUp,
  FileText,
  ImageIcon,
  Info,
  Loader2,
  MessageSquareText,
  Mic,
  Plus,
  Reply,
  Search,
  Send,
  Trash2,
  Video,
  WifiOff,
  X,
} from "lucide-react";
import { CannedResponsePicker } from "@/components/inbox/canned-response-picker";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { HeldSendApproveDialog, HeldSendDiscardDialog } from "@/components/inbox/held-send-notice";
import { EmojiPicker } from "@/components/inbox/inbox-emoji-picker";
import { COMPOSER_FIELD_CLASS } from "@/components/inbox/inbox-composer-style";
import { InboxCustomerWorkPanel } from "@/components/inbox/inbox-customer-work-panel";
import type { InboxMessage } from "@/components/inbox/inbox-workspace-types";
import { InboxThreadHeader } from "@/components/inbox/inbox-thread-header";
import { MessageBubble } from "@/components/inbox/inbox-thread-message";
import {
  pendingDraft,
  threadOpenTarget,
} from "@/components/inbox/inbox-order-draft-model";
import { useOrderDrafts } from "@/components/inbox/inbox-order-draft-store";
import { InboxThreadEmpty, InboxThreadError, InboxThreadLoading } from "@/components/inbox/inbox-thread-states";
import {
  ThreadPausedHint,
  threadSendGate,
  useThreadLinkState,
} from "@/components/inbox/inbox-thread-link";
import { ConnectedOrderDraftCard } from "@/components/inbox/order-draft-card-connected";
import { OrderDraftDock } from "@/components/inbox/order-draft-dock";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useInboxThreadView } from "@/hooks/inbox/use-inbox-thread-view";
import { useInboxWorkspace } from "@/hooks/use-inbox-workspace";
import { useMobile } from "@/hooks/use-mobile";
import { toast } from "@/lib/toast";
import { cn, intlLocale } from "@/lib/utils";
import { useVoiceRecorder } from "@/components/inbox/use-voice-recorder";
import { VoiceNotePlayer } from "@/components/inbox/voice-note-player";
import {
  decideRecordingPointerUp,
  decideSlideCancel,
  slideTransform,
  VOICE_LOCK_RISE_PX,
} from "@/components/inbox/voice-recording-gestures";

// One locale authority: `intlLocale` in src/lib/utils.ts. This file used to
// keep its own copy that resolved French to `fr-FR` while the canonical map
// resolves it to `fr-DZ`, so the same instant rendered "14:05" here and
// "02:05 PM" on the order surfaces.

function messageDayKey(value: number): string {
  const date = new Date(value);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function messageDayLabel(
  value: number,
  locale: "ar" | "fr" | "en",
  copy: ReturnType<typeof useInboxWorkspace>["copy"],
): string {
  // WhatsApp-class relative day words (اليوم / أمس / Aujourd’hui / Hier);
  // weekday names inside the week, absolute dates beyond it.
  const dayStart = (() => {
    const date = new Date(value);
    date.setHours(0, 0, 0, 0);
    return date.getTime();
  })();
  const todayStart = (() => {
    const date = new Date(Date.now());
    date.setHours(0, 0, 0, 0);
    return date.getTime();
  })();
  const diffDays = Math.round((todayStart - dayStart) / 86_400_000);
  if (diffDays === 0) return copy("dayToday");
  if (diffDays === 1) return copy("dayYesterday");
  if (diffDays > 1 && diffDays < 7) {
    return new Intl.DateTimeFormat(intlLocale(locale), {
      weekday: "long",
    }).format(new Date(value));
  }
  return new Intl.DateTimeFormat(intlLocale(locale), {
    day: "numeric",
    month: "short",
    ...(diffDays >= 365 ? { year: "numeric" as const } : {}),
  }).format(new Date(value));
}

/** Same-direction bubbles within this gap form one visual group (WhatsApp). */
const GROUP_GAP_MS = 2 * 60_000;

const DOCUMENT_DROP_PATTERN = /\.(pdf|docx?|xlsx?|txt|csv)$/i;

function formatRecordingElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function InboxV3Thread({
  workspace,
  selectedCandidate,
  onBackToQueue,
  onSelectCandidate,
  viewerIsOwner = false,
}: {
  workspace: ReturnType<typeof useInboxWorkspace>;
  /** Only the shop owner may release a held send. */
  viewerIsOwner?: boolean;
  selectedCandidate: InboxMessage | null;
  onBackToQueue: () => void;
  onSelectCandidate: (messageId: string) => void;
}) {
  const isMobile = useMobile();
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const documentInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const {
    activeChat,
    messages,
    loadingMessages,
    messagesLoadFailed,
    retryLoadMessages,
    messagesInnerRef,
    messagesEndRef,
    isAwayFromBottom,
    missedMessageCount,
    activeChatInitialUnread,
    scrollToLatestMessages,
    dismissUnreadDivider,
    locale,
    t,
    copy,
    replyText,
    setReplyText,
    sending,
    sendError,
    setSendError,
    sendReply,
    sendImage,
    sendVideo,
    sendDocument,
    sendVoice,
    uploads,
    cancelUpload,
    retryFailedMessage,
    canReply,
    canUpdateConversation,
    refreshChats,
    markUnread,
    historyHasMore,
    loadingOlderMessages,
    loadOlderMessages,
    ambiguousRetryMessage,
    resolveAmbiguousRetry,
    heldApproveMessage,
    resolveHeldApprove,
    approveHeldMessage,
    heldDiscardMessage,
    resolveHeldDiscard,
    discardHeldMessage,
    heldDiscardStatus,
  } = workspace;
  // The same pure function the header notice uses: the composer and the notice cannot disagree.
  const link = useThreadLinkState(workspace);

  const [replySelection, setReplySelection] = useState<{
    key: string | null;
    message: InboxMessage | null;
  }>({ key: null, message: null });
  const [dragSession, setDragSession] = useState<{
    key: string | null;
    active: boolean;
  }>({ key: null, active: false });
  const activeConversationKey = activeChat?.conversationId ?? null;
  // Quote/drag state is conversation-scoped: deriving from the active key
  // clears both automatically on conversation switches without an effect.
  const replyTarget =
    replySelection.key === activeConversationKey ? replySelection.message : null;
  const dragActive =
    dragSession.key === activeConversationKey && dragSession.active;
  const setReplyTarget = (message: InboxMessage | null) =>
    setReplySelection({ key: activeConversationKey, message });
  const setDragActive = (active: boolean) =>
    setDragSession({ key: activeConversationKey, active });

  // The AI order draft of this conversation (client state). A pending one decides where the thread opens.
  const orderDrafts = useOrderDrafts();
  const conversationDraft =
    orderDrafts.find((entry) => entry.conversationId === activeConversationKey) ?? null;
  const pending = pendingDraft(orderDrafts, activeConversationKey);
  const openTarget = threadOpenTarget(pending);
  const draftDomIdToOpen = openTarget.kind === "draft" ? openTarget.domId : null;
  const openedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeConversationKey || loadingMessages || messages.length === 0) return;
    if (openedKeyRef.current === activeConversationKey) return;
    openedKeyRef.current = activeConversationKey;
    if (!draftDomIdToOpen) return;
    // After the workspace hook has placed the thread at the bottom.
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        document.getElementById(draftDomIdToOpen)?.scrollIntoView({ block: "center" }),
      ),
    );
  }, [activeConversationKey, loadingMessages, messages.length, draftDomIdToOpen]);
  const scrollToDraft = (domId: string) =>
    document.getElementById(domId)?.scrollIntoView({ block: "center" });

  /**
   * In-composer voice recording (founder-installed Internal.28 campaign):
   * the mic button starts a bounded MediaRecorder take and hands the OGG/Opus
   * file to the same durable `sendVoice` path as the pickers (#329).
   */
  const voiceRecorder = useVoiceRecorder({
    enabled:
      activeChat?.channel === "whatsapp" &&
      canReply &&
      !link.blocksSending &&
      !sending,
    onComplete: (file) => {
      const quotedId = replyTarget?.id ?? null;
      setReplyTarget(null);
      void sendVoice(file, quotedId);
    },
    onError: (message) => setSendError(message),
    copy: {
      micPermissionDenied: copy("voiceMicPermissionDenied"),
      micDeviceNotFound: copy("voiceMicDeviceNotFound"),
      micUnavailable: copy("voiceMicUnavailable"),
      recordingUnsupported: copy("voiceRecordingUnsupported"),
      processingFailed: copy("voiceProcessingFailed"),
    },
  });

  // Conversation switches (and unmounts) must never leave a live take open:
  // the cleanup discards the recording and releases the microphone.
  const { dispose: disposeVoiceTake } = voiceRecorder;
  useEffect(() => {
    return () => disposeVoiceTake();
  }, [activeConversationKey, disposeVoiceTake]);

  // Ledger INB-24 — WhatsApp recording gestures, desktop pointer truth.
  // Pressing the mic starts the take; rising the pointer locks it; releasing
  // without a lock finishes into the preview surface unless it was a quick
  // tap (the existing click habit and the keyboard path keep a persistent
  // take with visible pill controls — no gesture is ever required).
  const micHoldRef = useRef<{ startY: number; locked: boolean } | null>(null);
  const [micHoldActive, setMicHoldActive] = useState(false);
  const [micHoldLocked, setMicHoldLocked] = useState(false);
  const suppressMicClickRef = useRef(false);
  const handleMicPointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || sending || !canSend) return;
    if (voiceRecorder.state !== "idle") return;
    micHoldRef.current = { startY: event.clientY, locked: false };
    setMicHoldActive(true);
    event.currentTarget.setPointerCapture(event.pointerId);
    void voiceRecorder.start();
  };
  const handleMicPointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const hold = micHoldRef.current;
    if (!hold || hold.locked) return;
    if (hold.startY - event.clientY >= VOICE_LOCK_RISE_PX) {
      hold.locked = true;
      setMicHoldLocked(true);
    }
  };
  const endMicHold = (decide: boolean) => {
    const hold = micHoldRef.current;
    if (!hold) return;
    micHoldRef.current = null;
    setMicHoldActive(false);
    setMicHoldLocked(false);
    // The captured press always synthesizes a trailing click; only a real
    // keyboard activation (no hold session) may start a take from onClick.
    suppressMicClickRef.current = true;
    if (
      decide &&
      decideRecordingPointerUp({
        locked: hold.locked,
        elapsedMs: voiceRecorder.elapsedMs,
      }) === "finish"
    ) {
      voiceRecorder.finish();
    }
  };

  // Slide-to-cancel on the recording pill (either physical direction — the
  // pill carries no directional meaning, so RTL and LTR get one affordance).
  const slideStartRef = useRef<number | null>(null);
  const [slideDx, setSlideDx] = useState(0);
  const [slideArmed, setSlideArmed] = useState(false);
  const resetSlide = () => {
    slideStartRef.current = null;
    setSlideDx(0);
    setSlideArmed(false);
  };

  const {
    threadSearchOpen,
    setThreadSearchOpen,
    threadSearchQuery,
    setThreadSearchQuery,
    normalizedThreadQuery,
    setThreadSearchIndex,
    threadMatchCount,
    safeThreadIndex,
    gotoThreadMatch,
    highlightedMessageId,
    visibleStart,
    windowExhausted,
    visibleMessages,
    renderWindowSentinelRef,
    messageIdSet,
    jumpToMessage,
  } = useInboxThreadView({
    messages,
    activeConversationKey,
    messagesInnerRef,
    copy,
  });
  const replyTextareaRef = useRef<HTMLTextAreaElement | null>(null);



  // Ledger INB-26: stable per-conversation callbacks so memoized bubbles skip
  // re-render when unrelated state (queue chips, search, dialogs) changes.
  const replyToMessage = useCallback(
    (message: InboxMessage | null) => {
      setReplySelection({ key: activeConversationKey, message });
    },
    [activeConversationKey],
  );
  const jumpToQuotedMessage = useCallback(
    (quotedMessageId: string) => {
      if (!jumpToMessage(quotedMessageId)) {
        toast.warning(copy("quoteNotLoaded"));
      }
    },
    [copy, jumpToMessage],
  );

  /**
   * Ledger INB-25: one image file = one declared-or-sniffed type decision and
   * one durable send effect. Extracted from the picker so multi-select can
   * walk files sequentially without duplicating the sniffing rules.
   */
  const handleSelectedImageFile = useCallback(
    async (file: File, quotedId: string | null) => {
      const declaredType =
        file.type.split(";", 1)[0]?.trim().toLowerCase() ?? "";
      if (
        declaredType &&
        declaredType !== "application/octet-stream"
      ) {
        await sendImage(file, quotedId);
        return;
      }
      try {
        const buffer = await file.slice(0, 12).arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const ascii = (start: number, end: number) =>
          String.fromCharCode(...bytes.slice(start, end));
        let sniffedType = "";
        if (
          bytes.length >= 3 &&
          bytes[0] === 0xff &&
          bytes[1] === 0xd8 &&
          bytes[2] === 0xff
        ) {
          sniffedType = "image/jpeg";
        } else if (
          bytes.length >= 8 &&
          bytes[0] === 0x89 &&
          ascii(1, 4) === "PNG" &&
          bytes[4] === 0x0d &&
          bytes[5] === 0x0a &&
          bytes[6] === 0x1a &&
          bytes[7] === 0x0a
        ) {
          sniffedType = "image/png";
        } else if (
          bytes.length >= 12 &&
          ascii(0, 4) === "RIFF" &&
          ascii(8, 12) === "WEBP"
        ) {
          sniffedType = "image/webp";
        }
        if (!sniffedType) {
          await sendImage(file, quotedId);
          return;
        }
        await sendImage(
          new File([file], file.name, {
            type: sniffedType,
            lastModified: file.lastModified,
          }),
          quotedId,
        );
      } catch {
        await sendImage(file, quotedId);
      }
    },
    [sendImage],
  );




  // "New messages" boundary — index of the first message that was unread at
  // open (captured before mark-read). Only rendered with read history above.
  const dividerIndex =
    activeChatInitialUnread > 0 &&
    messages.length > activeChatInitialUnread &&
    messages.length - activeChatInitialUnread >= 1
      ? messages.length - activeChatInitialUnread
      : -1;

  // Auto-grow composer (WhatsApp-class): grows with content up to the CSS
  // cap (~5 lines), resets on conversation switch via the value change.
  useEffect(() => {
    const element = replyTextareaRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 128)}px`;
  }, [replyText, activeConversationKey]);

  if (!activeChat) {
    return (
      <section
        id="inbox-thread-pane"
        data-inbox-thread="empty"
        className="flex min-h-0 min-w-0 flex-1 items-center justify-center bg-muted/[0.06] p-8"
      >
        <div className="max-w-sm text-center">
          <div className="mx-auto flex size-11 items-center justify-center rounded-surface border border-border/70 bg-background shadow-sm">
            <MessageSquareText
              className="size-5 text-muted-foreground"
              aria-hidden="true"
            />
          </div>
          <h3 className="mt-4 text-base font-semibold">
            {copy("selectConversation")}
          </h3>
          <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
            {copy("selectConversationHint")}
          </p>
        </div>
      </section>
    );
  }

  const isWhatsAppConversation = activeChat.channel === "whatsapp";
  const canCompose = isWhatsAppConversation && canReply;
  const { canSend, showPausedHint } = threadSendGate({ canCompose, link });

  /**
   * Paste/drop ingestion (#317): route one dropped or pasted file into the
   * exact same validated send paths as the pickers — limits and permissions
   * are enforced by the hooks, never bypassed here.
   */
  const ingestSharedFile = (file: File) => {
    if (!canSend || voiceRecorder.state !== "idle") return;
    const quotedId = replyTarget?.id ?? null;
    const type = file.type.split(";", 1)[0]?.trim().toLowerCase() ?? "";
    if (type.startsWith("image/")) {
      setReplyTarget(null);
      void sendImage(file, quotedId);
      return;
    }
    if (type === "video/mp4") {
      setReplyTarget(null);
      void sendVideo(file, quotedId);
      return;
    }
    if (type.startsWith("audio/")) {
      setReplyTarget(null);
      void sendVoice(file, quotedId);
      return;
    }
    if (
      type === "application/pdf" ||
      DOCUMENT_DROP_PATTERN.test(file.name)
    ) {
      setReplyTarget(null);
      void sendDocument(file, quotedId);
    }
  };

  const dispatchReply = () => {
    const quotedId = replyTarget?.id ?? null;
    setReplyTarget(null);
    void sendReply(quotedId);
  };

  const renderContextPanel = () => (
    <InboxCustomerWorkPanel
      key={activeChat.conversationId}
      chat={activeChat}
      orderCandidate={selectedCandidate}
      threadMessages={messages}
      canUpdateConversation={canUpdateConversation}
      refreshChats={refreshChats}
    />
  );

  return (
    <section
      id="inbox-thread-pane"
      data-inbox-thread="active"
      className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-muted/[0.06]"
    >
      <InboxThreadHeader
        activeChat={activeChat}
        selectedCandidate={selectedCandidate}
        threadMessages={messages}
        isMobile={isMobile}
        isWhatsAppConversation={isWhatsAppConversation}
        canUpdateConversation={canUpdateConversation}
        locale={locale}
        t={t}
        copy={copy}
        markUnread={markUnread}
        refreshChats={refreshChats}
        threadSearchOpen={threadSearchOpen}
        setThreadSearchOpen={setThreadSearchOpen}
        onBackToQueue={onBackToQueue}
        contextPanel={renderContextPanel()}
      />

      {threadSearchOpen ? (
        <div
          role="search"
          className="flex items-center gap-2 border-b border-border/60 bg-background/95 px-3 py-2 sm:px-4"
        >
          <Search
            className="size-3.5 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={threadSearchQuery}
            autoFocus
            onChange={(event) => {
              setThreadSearchQuery(event.target.value);
              setThreadSearchIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                gotoThreadMatch(event.shiftKey ? -1 : 1);
              }
              if (event.key === "Escape") {
                event.preventDefault();
                setThreadSearchOpen(false);
                setThreadSearchQuery("");
              }
            }}
            aria-label={copy("searchInChat")}
            placeholder={copy("searchInChat")}
            className="h-8 flex-1 bg-muted/20 text-[13px] max-sm:h-10 max-sm:text-base"
          />
          {normalizedThreadQuery.length >= 2 ? (
            threadMatchCount > 0 ? (
              <span
                aria-live="polite"
                className="shrink-0 text-caption tabular-nums text-muted-foreground"
              >
                {copy("searchPosition", {
                  index: safeThreadIndex + 1,
                  count: threadMatchCount,
                })}
              </span>
            ) : (
              <span className="shrink-0 text-caption text-muted-foreground">
                {copy("searchNoMatches")}
              </span>
            )
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={threadMatchCount === 0}
            aria-label={copy("searchPrevious")}
            className="max-sm:size-10"
            onClick={() => gotoThreadMatch(-1)}
          >
            <ChevronUp className="size-4" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={threadMatchCount === 0}
            aria-label={copy("searchNext")}
            className="max-sm:size-10"
            onClick={() => gotoThreadMatch(1)}
          >
            <ChevronDown className="size-4" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={copy("closeSearch")}
            className="max-sm:size-10"
            onClick={() => {
              setThreadSearchOpen(false);
              setThreadSearchQuery("");
            }}
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        </div>
      ) : null}

      {/* The scroll region owns the jump-to-latest control, so it stays
          anchored above the last message whatever the composer's height (a
          disconnected notice used to push the composer up under it). */}
      <div className="relative flex min-h-0 flex-1 flex-col bg-surface-0/75 bg-[radial-gradient(ellipse_75%_40%_at_50%_0%,color-mix(in_oklab,var(--primary)_6%,transparent),transparent_72%)]">
      <ScrollArea
        className="min-h-0 flex-1"
        // Short conversations anchor to the composer like WhatsApp — the dead
        // space between the last message and the composer is closed. Uses the
        // system anchoring attribute: Radix puts an inline `display: table` on
        // the viewport wrapper, which silently beat the old class variants.
        data-anchor-end={messages.length > 0 && !loadingMessages ? "true" : undefined}
      >
        <div
          ref={messagesInnerRef}
          className="sf-thread-column py-4"
          role="log"
          aria-live="polite"
          aria-label={copy("messages")}
        >
          {loadingMessages ? (
            <InboxThreadLoading />
          ) : messages.length === 0 && messagesLoadFailed ? (
            <InboxThreadError onRetry={retryLoadMessages} />
          ) : messages.length === 0 ? (
            <InboxThreadEmpty />
          ) : (
            <>
              {historyHasMore && !loadingMessages ? (
                <div
                  className="flex justify-center py-2"
                  data-inbox-load-older="true"
                >
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="text-xs max-sm:min-h-10"
                    disabled={loadingOlderMessages}
                    onClick={() => {
                      void loadOlderMessages().then((ok) => {
                        if (!ok) toast.warning(copy("loadEarlierFailed"));
                      });
                    }}
                  >
                    {loadingOlderMessages ? (
                      <Loader2
                        className="me-1.5 size-3.5 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <ChevronUp className="me-1.5 size-3.5" aria-hidden="true" />
                    )}
                    {loadingOlderMessages
                      ? copy("loadingEarlier")
                      : copy("loadEarlier")}
                  </Button>
                </div>
              ) : null}
              {!windowExhausted ? (
                <div
                  ref={renderWindowSentinelRef}
                  aria-hidden="true"
                  data-inbox-render-window="true"
                  className="h-px"
                />
              ) : null}
              {visibleMessages.map((message, index) => {
              const previous =
                index > 0 ? visibleMessages[index - 1] ?? null : null;
              const next =
                index < visibleMessages.length - 1
                  ? visibleMessages[index + 1] ?? null
                  : null;
              const showDay =
                !previous ||
                messageDayKey(previous.timestamp) !==
                  messageDayKey(message.timestamp);
              const isActivity =
                message.messageType === "activity" ||
                message.direction === "system";
              const prevInGroup = Boolean(
                previous &&
                  !isActivity &&
                  previous.messageType !== "activity" &&
                  previous.direction !== "system" &&
                  previous.direction === message.direction &&
                  !showDay &&
                  message.timestamp - previous.timestamp <= GROUP_GAP_MS,
              );
              const nextInGroup = Boolean(
                next &&
                  !isActivity &&
                  next.messageType !== "activity" &&
                  next.direction !== "system" &&
                  next.direction === message.direction &&
                  messageDayKey(next.timestamp) ===
                    messageDayKey(message.timestamp) &&
                  next.timestamp - message.timestamp <= GROUP_GAP_MS,
              );
              const quotedId = message.quotedMessageId ?? null;
              return (
                <Fragment key={message.id}>
                  {showDay ? (
                    <div
                      role="separator"
                      className="mt-4 flex items-center gap-3 py-2 text-caption font-medium text-muted-foreground"
                    >
                      <span className="h-px flex-1 bg-border/55" />
                      <span>
                        {messageDayLabel(message.timestamp, locale, copy)}
                      </span>
                      <span className="h-px flex-1 bg-border/55" />
                    </div>
                  ) : null}
                  {index + visibleStart === dividerIndex ? (
                    <button
                      type="button"
                      onClick={dismissUnreadDivider}
                      aria-label={copy("newMessagesDivider")}
                      title={copy("newMessagesDivider")}
                      className="mt-3 flex w-full items-center gap-3 py-1 text-caption max-sm:min-h-10 font-semibold text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="h-px flex-1 bg-primary/35" />
                      <span className="rounded-full bg-primary-soft px-2.5 py-0.5">
                        {copy("newMessagesDivider")}
                      </span>
                      <span className="h-px flex-1 bg-primary/35" />
                    </button>
                  ) : null}
                  <MessageBubble
                    message={message}
                    locale={locale}
                    t={t}
                    copy={copy}
                    candidate={selectedCandidate?.id === message.id}
                    onChooseCandidate={onSelectCandidate}
                    onRetry={retryFailedMessage}
                    onApproveHeld={approveHeldMessage}
                    canApproveHeld={viewerIsOwner}
                    onDiscardHeld={discardHeldMessage}
                    heldDiscard={heldDiscardStatus}
                    onReply={replyToMessage}
                    canInteract={canSend}
                    upload={uploads[message.id]}
                    onCancelUpload={cancelUpload}
                    groupStart={!prevInGroup}
                    groupEnd={!nextInGroup}
                    highlighted={highlightedMessageId === message.id}
                    quotedJumpable={Boolean(
                      quotedId && messageIdSet.has(quotedId),
                    )}
                    onJumpToQuoted={
                      quotedId ? jumpToQuotedMessage : undefined
                    }
                    searchQuery={
                      threadSearchOpen ? threadSearchQuery : ""
                    }
                  />
                {conversationDraft && conversationDraft.anchorMessageId === message.id ? (
                  <ConnectedOrderDraftCard draft={conversationDraft} />
                ) : null}
                </Fragment>
              );
              })}
            </>
          )}
          {conversationDraft &&
          !visibleMessages.some((entry) => entry.id === conversationDraft.anchorMessageId) ? (
            <ConnectedOrderDraftCard draft={conversationDraft} />
          ) : null}
          <div ref={messagesEndRef} />
        </div>
      </ScrollArea>

      {isAwayFromBottom && messages.length > 0 && !loadingMessages ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 flex justify-center">
          <button
            type="button"
            onClick={scrollToLatestMessages}
            aria-label={openTarget.kind === "draft" ? undefined : copy("scrollToLatest")}
            className={cn("pointer-events-auto relative inline-flex items-center justify-center rounded-full border border-border/70 bg-background text-foreground shadow-lg outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring", openTarget.kind === "draft" ? "min-h-11 gap-2 px-4" : "size-9 max-sm:size-10")}
          >
            <ArrowDown className="size-4" aria-hidden="true" />
            {openTarget.kind === "draft" ? (
              <span className="text-body-sm font-medium">{t("inbox.thread.jump")}</span>
            ) : null}
            {missedMessageCount > 0 ? (
              <span className="absolute -end-1.5 -top-1.5 inline-flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-caption font-bold leading-4 tabular-nums text-primary-foreground">
                {missedMessageCount > 99 ? "99+" : missedMessageCount}
              </span>
            ) : null}
          </button>
        </div>
      ) : null}
      </div>

      <footer className="border-t border-border/75 bg-surface-1/80 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] backdrop-blur-md">
        <div className="sf-thread-column empty:hidden">
          <OrderDraftDock draft={pending} onReview={scrollToDraft} />
        </div>
        {canCompose ? (
          <div className="sf-thread-column">
            <ThreadPausedHint show={showPausedHint} />

            <div
              className={cn(
                // Single unified composer dock: the reply field itself carries
                // the crisp pill boundary (COMPOSER_FIELD_CLASS), avoiding a
                // clunky box-inside-a-box frame while keeping drag & voice highlights.
                "rounded-2xl transition-colors data-[drag-active=true]:bg-primary-subtle data-[drag-active=true]:p-1.5 data-[drag-active=true]:ring-2 data-[drag-active=true]:ring-primary",
                voiceRecorder.state !== "idle" &&
                  "border border-border/80 bg-surface-2/50 p-2",
                // Drafts can still be written while WhatsApp is offline, but
                // the composer must not read as ready to send.
                !canSend &&
                  "[&_textarea]:border-border/70 [&_textarea]:bg-muted/40",
              )}
              data-drag-active={dragActive ? "true" : "false"}
              data-send-available={canSend ? "true" : "false"}
              onDragOver={(event) => {
                if (!canSend) return;
                event.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={(event) => {
                if (event.currentTarget.contains(event.relatedTarget as Node)) return;
                setDragActive(false);
              }}
              onDrop={(event) => {
                if (!canSend) return;
                event.preventDefault();
                setDragActive(false);
                const file = event.dataTransfer?.files?.[0];
                if (file) ingestSharedFile(file);
              }}
              onPaste={(event) => {
                const file = event.clipboardData?.files?.[0];
                if (file && canSend) {
                  event.preventDefault();
                  ingestSharedFile(file);
                }
              }}
            >
              {replyTarget ? (
                <div
                  className="mb-2 flex w-full items-start gap-2 rounded-surface border border-border/70 bg-background/80 px-2.5 py-1.5"
                  data-inbox-reply-chip="true"
                >
                  <Reply
                    className="mt-0.5 size-3.5 shrink-0 text-primary icon-rtl-flip"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-caption font-medium text-primary">
                      {copy("replyingTo")}
                    </p>
                    <p
                      className="truncate text-caption leading-4 text-muted-foreground"
                      dir="auto"
                    >
                      {replyTarget.body.trim() ||
                        replyTarget.attachment?.fileName ||
                        "…"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTarget(null)}
                    aria-label={t("common.cancel")}
                    className="inline-flex size-6 shrink-0 items-center max-sm:size-10 justify-center rounded-control text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              ) : null}
              {voiceRecorder.state === "review" && voiceRecorder.review ? (
                // Ledger INB-24: preview before sending — the finished take
                // plays through the shared WhatsApp-grade player and only the
                // explicit send decision enters the durable path.
                <div
                  className="flex items-center gap-2 px-1 py-1"
                  data-inbox-voice-review="true"
                  role="group"
                  aria-label={copy("voicePreviewTitle")}
                >
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={copy("voiceCancelRecording")}
                    data-inbox-voice-discard="true"
                    className="max-sm:size-10"
                    onClick={voiceRecorder.discard}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                  <div className="min-w-0 flex-1">
                    <p className="mb-0.5 truncate text-caption text-muted-foreground">
                      {copy("voicePreviewTitle")}
                    </p>
                    <VoiceNotePlayer
                      src={voiceRecorder.review.url}
                      label={copy("mediaAudio")}
                      locale={locale}
                    />
                  </div>
                  <Button
                    type="button"
                    size="icon"
                    aria-label={copy("voiceStopAndSend")}
                    data-inbox-voice-send="true"
                    className="max-sm:size-11"
                    onClick={voiceRecorder.confirmSend}
                  >
                    <Check className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              ) : voiceRecorder.state !== "idle" ? (
                <div
                  className="flex items-center gap-2 px-1 py-1 transition-transform"
                  data-inbox-voice-recorder={voiceRecorder.state}
                  role="status"
                  aria-label={copy("voiceRecording")}
                  style={{
                    transform: `translateX(${slideTransform(slideDx)}px)`,
                  }}
                  onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    slideStartRef.current = event.clientX;
                    setSlideDx(0);
                    setSlideArmed(false);
                    event.currentTarget.setPointerCapture(event.pointerId);
                  }}
                  onPointerMove={(event) => {
                    if (slideStartRef.current === null) return;
                    const dx = event.clientX - slideStartRef.current;
                    setSlideDx(dx);
                    setSlideArmed(decideSlideCancel(dx));
                  }}
                  onPointerUp={() => {
                    if (slideArmed) voiceRecorder.cancel();
                    resetSlide();
                  }}
                  onPointerCancel={resetSlide}
                >
                  {voiceRecorder.state === "starting" ? (
                    <Loader2
                      className="size-4 shrink-0 animate-spin text-muted-foreground"
                      aria-hidden="true"
                    />
                  ) : (
                    <span className="relative flex size-2.5 shrink-0">
                      <span
                        className="absolute inline-flex size-full animate-ping rounded-full bg-destructive/60"
                        aria-hidden="true"
                      />
                      <span
                        className="relative inline-flex size-2.5 rounded-full bg-destructive"
                        aria-hidden="true"
                      />
                    </span>
                  )}
                  <span
                    className="shrink-0 text-[13px] font-medium tabular-nums"
                    dir="ltr"
                  >
                    {formatRecordingElapsed(voiceRecorder.elapsedMs)}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground">
                    {slideArmed
                      ? copy("voiceSlideToCancel")
                      : micHoldActive
                        ? micHoldLocked
                          ? copy("voiceLocked")
                          : copy("voiceReleaseToPreview")
                        : copy("voiceRecording")}
                  </span>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={copy("voiceCancelRecording")}
                        data-inbox-voice-cancel="true"
                        className={cn(
                          "max-sm:size-10",
                          slideArmed &&
                            "bg-destructive-strong text-destructive-ink hover:bg-destructive/20 hover:text-destructive",
                        )}
                        onClick={voiceRecorder.cancel}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top" sideOffset={6}>
                      {slideArmed
                        ? copy("voiceSlideToCancel")
                        : copy("voiceCancelRecording")}
                    </TooltipContent>
                  </Tooltip>
                  <Button
                    type="button"
                    size="icon"
                    aria-label={copy("voiceFinishRecording")}
                    data-inbox-voice-finish="true"
                    className="max-sm:size-11"
                    disabled={voiceRecorder.state !== "recording"}
                    onClick={voiceRecorder.finish}
                  >
                    <Check className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              ) : null}
              {/* The composer row stays mounted (hidden) while recording so
                  the captured mic press keeps receiving pointer events after
                  the mode swap; display:none also removes it from the tab
                  order and the accessibility tree. */}
              <div
                className={
                  voiceRecorder.state !== "idle"
                    ? "hidden"
                    : "flex flex-wrap items-end gap-1.5"
                }
                aria-hidden={voiceRecorder.state !== "idle" || undefined}
              >
              <input
                ref={imageInputRef}
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp"
                aria-label={copy("mediaImage")}
                className="sr-only"
                tabIndex={-1}
                data-inbox-image-input="true"
                onChange={(event) => {
                  const files = Array.from(event.currentTarget.files ?? []);
                  event.currentTarget.value = "";
                  if (files.length === 0) return;
                  const quotedId = replyTarget?.id ?? null;
                  setReplyTarget(null);
                  // Ledger INB-25: multi-image selection sends sequentially so
                  // each file keeps its own durable outbox effect and upload
                  // progress (WhatsApp-parity order guarantee).
                  void (async () => {
                    for (const file of files) {
                      await handleSelectedImageFile(file, quotedId);
                    }
                  })();
                }}
              />
              <input
                ref={videoInputRef}
                type="file"
                accept="video/mp4"
                aria-label={copy("mediaVideo")}
                className="sr-only"
                tabIndex={-1}
                data-inbox-video-input="true"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0] ?? null;
                  event.currentTarget.value = "";
                  if (!file) return;
                  const quotedId = replyTarget?.id ?? null;
                  setReplyTarget(null);
                  const declaredType =
                    file.type.split(";", 1)[0]?.trim().toLowerCase() ?? "";
                  if (
                    declaredType &&
                    declaredType !== "application/octet-stream"
                  ) {
                    void sendVideo(file, quotedId);
                    return;
                  }
                  void file
                    .slice(0, 12)
                    .arrayBuffer()
                    .then((buffer) => {
                      const bytes = new Uint8Array(buffer);
                      const fileType = String.fromCharCode(...bytes.slice(4, 8));
                      if (bytes.length < 12 || fileType !== "ftyp") {
                        void sendVideo(file, quotedId);
                        return;
                      }
                      void sendVideo(
                        new File([file], file.name, {
                          type: "video/mp4",
                          lastModified: file.lastModified,
                        }),
                        quotedId,
                      );
                    })
                    .catch(() => void sendVideo(file, quotedId));
                }}
              />
              <input
                ref={documentInputRef}
                type="file"
                multiple
                accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.csv,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/plain,text/csv"
                aria-label={copy("mediaDocument")}
                className="sr-only"
                tabIndex={-1}
                data-inbox-document-input="true"
                onChange={(event) => {
                  const files = Array.from(event.currentTarget.files ?? []);
                  event.currentTarget.value = "";
                  if (files.length === 0) return;
                  const quotedId = replyTarget?.id ?? null;
                  setReplyTarget(null);
                  // Ledger INB-25: sequential document sends, one durable
                  // effect per file.
                  void (async () => {
                    for (const file of files) {
                      await sendDocument(file, quotedId);
                    }
                  })();
                }}
              />
              <input
                ref={audioInputRef}
                type="file"
                accept="audio/ogg,audio/opus,audio/mpeg,audio/mp4,audio/aac,audio/wav,audio/x-wav,.ogg,.oga,.opus,.mp3,.m4a,.aac,.wav"
                aria-label={copy("mediaAudio")}
                className="sr-only"
                tabIndex={-1}
                data-inbox-audio-input="true"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0] ?? null;
                  event.currentTarget.value = "";
                  if (!file) return;
                  const quotedId = replyTarget?.id ?? null;
                  setReplyTarget(null);
                  void sendVoice(file, quotedId);
                }}
              />
              <div
                className="flex h-11 shrink-0 items-center gap-0.5"
                data-inbox-composer-group="start"
              >
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={sending || !canSend}
                        aria-label={copy("attachMenu")}
                        data-inbox-attach-menu="true"
                        className="max-sm:size-10"
                      >
                        <Plus className="size-4" aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent side="top" align="start" sideOffset={8}>
                      <DropdownMenuItem
                        data-inbox-image-picker="true"
                        disabled={sending || !canSend}
                        onClick={() => imageInputRef.current?.click()}
                      >
                        <ImageIcon className="size-4" aria-hidden="true" />
                        {copy("mediaImage")}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        data-inbox-video-picker="true"
                        disabled={sending || !canSend}
                        onClick={() => videoInputRef.current?.click()}
                      >
                        <Video className="size-4" aria-hidden="true" />
                        {copy("mediaVideo")}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        data-inbox-document-picker="true"
                        disabled={sending || !canSend}
                        onClick={() => documentInputRef.current?.click()}
                      >
                        <FileText className="size-4" aria-hidden="true" />
                        {copy("mediaDocument")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={6}>
                  {copy("attachMenu")}
                </TooltipContent>
              </Tooltip>
              <EmojiPicker
                disabled={sending || !canSend}
                onSelect={(emoji) =>
                  setReplyText((current) => `${current}${emoji}`)
                }
              />
              <CannedResponsePicker
                disabled={sending}
                onSelect={(text) =>
                  setReplyText((current) =>
                    current.trim() ? `${current.trimEnd()}\n${text}` : text,
                  )
                }
              />
              </div>
              <Textarea
                ref={replyTextareaRef}
                dir={
                  replyText.trim()
                    ? "auto"
                    : locale === "ar"
                      ? "rtl"
                      : "auto"
                }
                value={replyText}
                onChange={(event) => setReplyText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && canSend) {
                    event.preventDefault();
                    dispatchReply();
                  }
                }}
                aria-label={t("inbox.replyPlaceholder")}
                placeholder={t("inbox.replyPlaceholder")}
                disabled={sending}
                rows={1}
                className={COMPOSER_FIELD_CLASS}
              />
              <div
                className="flex h-11 shrink-0 items-center gap-1 max-sm:ms-auto"
                data-inbox-composer-group="end"
              >
              <Tooltip>
                <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={sending || !canSend}
                  aria-label={copy("voiceRecord")}
                  data-inbox-audio-picker="true"
                  className="max-sm:size-10"
                  onPointerDown={handleMicPointerDown}
                  onPointerMove={handleMicPointerMove}
                  onPointerUp={() => endMicHold(true)}
                  onPointerCancel={() => endMicHold(false)}
                  onClick={() => {
                    if (suppressMicClickRef.current) {
                      suppressMicClickRef.current = false;
                      return;
                    }
                    if (voiceRecorder.state === "idle") {
                      void voiceRecorder.start();
                    }
                  }}
                >
                    <Mic className="size-4" aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={6}>
                  {copy("voiceRecord")}
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="icon"
                    className="size-10 rounded-full shadow-xs max-sm:size-11"
                    onClick={dispatchReply}
                    disabled={sending || !canSend || !replyText.trim()}
                    aria-label={t("inbox.send")}
                    data-inbox-send="true"
                  >
                    {sending ? (
                      <Loader2
                        className="size-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Send
                        className="size-4 icon-rtl-flip"
                        aria-hidden="true"
                      />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={6}>
                  {t("inbox.send")}
                </TooltipContent>
              </Tooltip>
              </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="sf-thread-column">
            <div className="flex items-center gap-2 rounded-surface border border-border/70 bg-muted/20 px-3 py-2.5 text-sm text-muted-foreground">
              {canReply ? (
                <WifiOff className="size-4 shrink-0" aria-hidden="true" />
              ) : (
                <Info className="size-4 shrink-0" aria-hidden="true" />
              )}
              <span>
                {canReply ? copy("replyLiveOnly") : copy("replyRestricted")}
              </span>
            </div>
          </div>
        )}

        {sendError ? (
          <div className="sf-thread-column mt-2 flex items-center gap-2 text-xs text-destructive">
            <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{sendError}</span>
          </div>
        ) : null}
      </footer>

      {/* Ledger INB-29: ambiguous retry is a deliberate decision, surfaced as
          an accessible AlertDialog instead of window.confirm. */}
      <ConfirmDialog
        open={ambiguousRetryMessage !== null}
        onOpenChange={(open) => {
          if (!open) resolveAmbiguousRetry(false);
        }}
        title={t("inbox.whatsappAmbiguous")}
        description={t("inbox.whatsappAmbiguousRetryWarning")}
        destructive
        onConfirm={() => {
          resolveAmbiguousRetry(true);
        }}
      />

      <HeldSendApproveDialog
        open={heldApproveMessage !== null}
        onResolve={resolveHeldApprove}
        t={t}
      />
      <HeldSendDiscardDialog
        open={heldDiscardMessage !== null}
        onResolve={resolveHeldDiscard}
        t={t}
      />
    </section>
  );
}
