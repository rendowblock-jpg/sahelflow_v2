"use client";

import { useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { ArrowLeft, Mail, PanelRight, Search, Sparkles, User } from "lucide-react";

import { ArabicRuns } from "@/components/inbox/arabic-runs";
import { inboxAvatarToneClass } from "@/components/inbox/inbox-avatar-tone";
import {
  inboxChatInitial,
  inboxChatPhone,
  inboxChatTitleParts,
} from "@/components/inbox/inbox-chat-title";
import { StatusControl } from "@/components/inbox/conversation-controls";
import { ConversationStatusBadge } from "@/components/inbox/conversation-status-badge";
import type { InboxMessage } from "@/components/inbox/inbox-workspace-types";
import { registerOrderDraft, updateOrderDraft } from "@/components/inbox/inbox-order-draft-store";
import { MessageExtraction } from "@/components/inbox/message-extraction";
import { SampleBadge } from "@/components/inbox/inbox-sample-data";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useInboxWorkspace } from "@/hooks/use-inbox-workspace";
import { formatInboxAge } from "@/lib/inbox-age";
import { cn } from "@/lib/utils";

/** "Active …" hint appears only after the thread has been idle this long. */
const LAST_ACTIVE_MIN_IDLE_MS = 5 * 60_000;
const LAST_ACTIVE_REFRESH_MS = 30_000;

function relativeLastActive(
  value: number,
  now: number,
  locale: "ar" | "fr" | "en",
): string {
  return formatInboxAge(value, now, locale);
}

/**
 * Last-seen fallback (R4-a liveness). The WhatsApp sidecar emits no
 * presence/typing events (SidecarEvent is status/qr/message/message-update
 * only), so the thread header leans on persisted `lastMessageAt` instead of
 * live presence: an obviously-live conversation stays quiet, and once the
 * thread has been idle for 5+ minutes a muted "Active 12 minutes ago" hint
 * appears and refreshes on a slow 30s cadence.
 */
function ThreadLastActive({
  lastMessageAt,
  locale,
  t,
}: {
  lastMessageAt: number | undefined;
  locale: "ar" | "fr" | "en";
  t: ReturnType<typeof useInboxWorkspace>["t"];
}) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!lastMessageAt) return;
    const idleMs = Date.now() - lastMessageAt;
    // Self-scheduling wake-up: sleep until the indicator becomes visible,
    // then refresh on a slow cadence — never a busy interval.
    const delay =
      idleMs < LAST_ACTIVE_MIN_IDLE_MS
        ? LAST_ACTIVE_MIN_IDLE_MS - idleMs + 1_000
        : LAST_ACTIVE_REFRESH_MS;
    const timer = window.setTimeout(() => setNow(Date.now()), delay);
    return () => window.clearTimeout(timer);
  }, [lastMessageAt, now]);

  if (!lastMessageAt) return null;
  if (now - lastMessageAt < LAST_ACTIVE_MIN_IDLE_MS) return null;

  return (
    <>
      <span aria-hidden="true">·</span>
      <span
        dir="auto"
        data-inbox-last-active="true"
        className="shrink-0 truncate"
      >
        {t("inbox.liveness.lastActive", {
          time: relativeLastActive(lastMessageAt, now, locale),
        })}
      </span>
    </>
  );
}

/**
 * STR-01 header seam: the thread header cluster (identity + liveness hint,
 * status control, in-thread search toggle, mark-unread, the reviewed AI
 * extraction sheet and the end-side context sheet) extracted verbatim from
 * `inbox-v3-thread.tsx`. The conversation context surface is composed by the
 * thread and passed in as `contextPanel`; the search panel below the header
 * and the view state stay in the thread hook.
 */
export function InboxThreadHeader({
  activeChat,
  selectedCandidate,
  threadMessages,
  isMobile,
  isWhatsAppConversation,
  canUpdateConversation,
  locale,
  t,
  copy,
  markUnread,
  refreshChats,
  threadSearchOpen,
  setThreadSearchOpen,
  onBackToQueue,
  contextPanel,
}: {
  activeChat: NonNullable<ReturnType<typeof useInboxWorkspace>["activeChat"]>;
  selectedCandidate: InboxMessage | null;
  /** The open thread, so the order review can read several messages. */
  threadMessages: InboxMessage[];
  isMobile: boolean;
  isWhatsAppConversation: boolean;
  canUpdateConversation: boolean;
  locale: "ar" | "fr" | "en";
  t: ReturnType<typeof useInboxWorkspace>["t"];
  copy: ReturnType<typeof useInboxWorkspace>["copy"];
  markUnread: ReturnType<typeof useInboxWorkspace>["markUnread"];
  refreshChats: ReturnType<typeof useInboxWorkspace>["refreshChats"];
  threadSearchOpen: boolean;
  setThreadSearchOpen: Dispatch<SetStateAction<boolean>>;
  onBackToQueue: () => void;
  contextPanel: ReactNode;
}) {
  // F-0028: the stored name can be the raw WhatsApp id; never print it.
  const title = inboxChatTitleParts(activeChat, locale);
  const phoneLine = inboxChatPhone(activeChat, locale);
  return (
    <header className="flex min-h-14 items-center justify-between gap-3 border-b border-border/75 bg-surface-1/80 px-3 py-2 backdrop-blur-md sm:px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        {isMobile ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onBackToQueue}
            aria-label={t("common.backToConversations")}
            className="size-11 md:size-8"
          >
            <ArrowLeft
              className="size-4 icon-rtl-flip"
              aria-hidden="true"
            />
          </Button>
        ) : null}

        <Avatar className="size-9 max-[480px]:hidden">
          <AvatarFallback
            className={cn(
              "border text-[13px] font-semibold",
              inboxAvatarToneClass(activeChat.conversationId || title.text),
            )}
          >
            {inboxChatInitial(activeChat, locale) ?? (
              <User className="size-4" aria-hidden="true" />
            )}
          </AvatarFallback>
        </Avatar>

        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            <h3
              dir={title.kind === "name" ? "auto" : locale === "ar" ? "rtl" : "ltr"}
              className="min-w-0 truncate text-[15px] font-semibold leading-6"
            >
              <ArabicRuns text={title.text} locale={locale} />
            </h3>
            {canUpdateConversation ? (
              <StatusControl
                key={`${activeChat.conversationId}:${activeChat.workflow.status ?? "open"}`}
                conversationId={activeChat.conversationId}
                initialStatus={activeChat.workflow.status ?? "open"}
                appearance="badge"
                onUpdated={() => void refreshChats()}
              />
            ) : (
              <ConversationStatusBadge
                status={activeChat.workflow.status ?? "open"}
              />
            )}
            <SampleBadge conversationId={activeChat.conversationId} t={t} />
          </div>
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
            {phoneLine && title.kind !== "phone" ? (
              <span dir="ltr" className="truncate tabular-nums">
                {phoneLine}
              </span>
            ) : null}
            {phoneLine && title.kind !== "phone" ? (
              <span aria-hidden="true">·</span>
            ) : null}
            <span className="truncate">
              {isWhatsAppConversation ? "WhatsApp" : copy("savedHistory")}
            </span>
            <ThreadLastActive
              lastMessageAt={activeChat.lastMessageAt}
              locale={locale}
              t={t}
            />
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {/* The order review is a workspace, not a side drawer: the customer's
            message and the order being built sit side by side, so the
            conversation is never hidden behind a cramped form. */}
        <Dialog>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex">
                <DialogTrigger asChild>
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    className="max-sm:size-10 max-sm:px-0"
                    disabled={!selectedCandidate || !activeChat.transportId}
                    aria-label={copy("threadOrderAction")}
                    data-inbox-primary-action="true"
                  >
                    <Sparkles className="size-4" aria-hidden="true" />
                    <span className="hidden @min-[36rem]/inbox-thread:inline">
                      {copy("threadOrderAction")}
                    </span>
                  </Button>
                </DialogTrigger>
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              {t("inbox.extractOrderProfessionally")}
            </TooltipContent>
          </Tooltip>
          <DialogContent
            data-order-review="true"
            className="order-review-dialog flex flex-col gap-0 overflow-hidden p-0 sm:p-0"
          >
            <DialogHeader className="shrink-0 border-b border-border px-5 py-4 pe-14 text-start">
              <DialogTitle className="flex items-center gap-2.5 text-title-3">
                <span className="flex size-8 items-center justify-center rounded-control bg-primary-soft text-primary-ink">
                  <Sparkles className="size-4" aria-hidden="true" />
                </span>
                {t("inbox.aiOrderAssistant")}
              </DialogTitle>
              <DialogDescription className="text-body-sm">
                {copy("orderCandidateHint")}
              </DialogDescription>
            </DialogHeader>
            {selectedCandidate && activeChat.transportId ? (
              <MessageExtraction
                key={`${activeChat.conversationId}:${selectedCandidate.id}:header`}
                layout="workspace"
                contactName={title.text}
                conversationId={activeChat.transportId}
                messageId={selectedCandidate.id}
                messageBody={selectedCandidate.body}
                knownPhone={activeChat.phone}
                sourceMessages={threadMessages}
                onRead={({ response, anchorId }) => {
                  const order = response.result.order ?? response.result.partial ?? null;
                  if (!order) return;
                  registerOrderDraft({
                    conversationId: activeChat.conversationId,
                    transportId: activeChat.transportId ?? undefined,
                    anchorMessageId: anchorId,
                    order,
                    catalog: response.catalog,
                    knownPhone: activeChat.phone ?? undefined,
                    method: response.result.method,
                    confidence: response.result.confidence,
                    status: "pending",
                    created: null,
                    readAt: Date.now(),
                  });
                }}
                onCreated={(created) =>
                  updateOrderDraft(activeChat.conversationId, { status: "approved", created })
                }
              />
            ) : null}
          </DialogContent>
        </Dialog>

        <div
          role="toolbar"
          aria-label={copy("threadActions")}
          data-inbox-thread-actions="true"
          className="flex items-center gap-0.5 rounded-control border border-border/60 bg-surface-2/60 p-0.5"
        >
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="max-sm:size-10"
              aria-label={copy("searchInChat")}
              aria-pressed={threadSearchOpen}
              onClick={() => setThreadSearchOpen((open) => !open)}
            >
              <Search className="size-4" aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>
            {copy("searchInChat")}
          </TooltipContent>
        </Tooltip>
        {canUpdateConversation ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
              className="max-sm:size-10"
                aria-label={copy("markUnread")}
                onClick={() => {
                  void markUnread(activeChat).then((updated) => {
                    if (updated) onBackToQueue();
                  });
                }}
              >
                <Mail className="size-4" aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              {copy("markUnread")}
            </TooltipContent>
          </Tooltip>
        ) : null}
          <Sheet>
            <Tooltip>
              <TooltipTrigger asChild>
                <SheetTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="max-sm:size-10"
                    aria-label={copy("conversationContext")}
                  >
                    <PanelRight
                      className="size-4 icon-rtl-flip"
                      aria-hidden="true"
                    />
                  </Button>
                </SheetTrigger>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>
                {copy("conversationContext")}
              </TooltipContent>
            </Tooltip>
            <SheetContent
              side="end"
              className="w-[min(400px,94vw)] p-0 sm:max-w-none"
            >
              <SheetHeader className="sr-only">
                <SheetTitle>{copy("conversationContext")}</SheetTitle>
                <SheetDescription>{title.text}</SheetDescription>
              </SheetHeader>
              {contextPanel}
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
