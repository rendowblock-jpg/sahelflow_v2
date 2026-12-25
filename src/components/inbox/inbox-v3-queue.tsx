"use client";

import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  CheckCircle2,
  Filter,
  Flag,
  ListChecks,
  Loader2,
  Mail,
  MessageSquareText,
  User,
  MoreVertical,
  Pin,
  PinOff,
  Search,
  Trash2,
  UserMinus,
  X,
} from "lucide-react";

import type {
  DeskQueueFilter,
  InboxSearchResult,
  WorkflowFilter,
} from "@/components/inbox/inbox-desk-types";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { searchResultToChat } from "@/components/inbox/inbox-desk-types";
import type { InboxChat } from "@/components/inbox/inbox-workspace-types";
import {
  SampleBadge,
  SampleDataFooter,
} from "@/components/inbox/inbox-sample-data";
import {
  isSampleChat,
  sampleRowsLast,
} from "@/components/inbox/inbox-sample-model";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ArabicRuns } from "@/components/inbox/arabic-runs";
import { inboxAvatarToneClass } from "@/components/inbox/inbox-avatar-tone";
import { inboxChatInitial, inboxChatTitleParts } from "@/components/inbox/inbox-chat-title";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useInboxWorkspace } from "@/hooks/use-inbox-workspace";
import { toast } from "@/lib/toast";
import { formatInboxAge } from "@/lib/inbox-age";
import { cn } from "@/lib/utils";
import { SignalShape } from "@/components/inbox/inbox-signal-shape";
import {
  InboxQueueEmpty,
  InboxQueueError,
  InboxQueueLoading,
  InboxQueueNoResults,
  InboxQueueOffline,
} from "@/components/inbox/inbox-queue-states";
import { useOnlineStatus } from "@/hooks/use-online-status";
import {
  deriveListFooter,
  rowChipFor,
  tabCounts,
} from "@/components/inbox/inbox-queue-model";
import styles from "@/components/inbox/inbox-v3-workspace.module.css";
import { matchesSearchQuery } from "@/lib/search/universal-search";
import {
  messagePreview,
  type MessagePreviewIcon,
} from "@/lib/inbox/message-preview";
import { MessagePreviewGlyph } from "@/components/inbox/message-preview-glyph";

const PRIMARY_QUEUES: DeskQueueFilter[] = ["all", "mine", "unread", "archived"];
const WORKFLOW_FILTERS: WorkflowFilter[] = [
  "all",
  "open",
  "pending",
  "resolved",
  "snoozed",
];

function relativeTime(
  value: number | undefined,
  locale: "ar" | "fr" | "en",
  now: number = Date.now(),
): string {
  if (!value) return "";
  return formatInboxAge(value, now, locale);
}

function queueLabel(
  filter: DeskQueueFilter,
  copy: ReturnType<typeof useInboxWorkspace>["copy"],
): string {
  switch (filter) {
    case "mine":
      return copy("queueMine");
    case "unassigned":
      return copy("queueUnassigned");
    case "unread":
      return copy("queueUnread");
    case "all":
      return copy("queueAll");
    case "archived":
      return copy("queueArchived");
  }
}

function workflowLabel(
  filter: WorkflowFilter,
  copy: ReturnType<typeof useInboxWorkspace>["copy"],
  t: ReturnType<typeof useInboxWorkspace>["t"],
): string {
  switch (filter) {
    case "all":
      // Distinct from the desk-queue "الكل" pill: the workflow scope is over
      // STATUSES. Two identical "All" buttons in one panel broke the
      // Founder-visual e2e (strict-mode role/name resolution) and was
      // genuinely ambiguous UX.
      return copy("workflowAll");
    case "open":
      return copy("queueOpen");
    case "pending":
      return copy("queuePending");
    case "resolved":
      return copy("queueResolved");
    case "snoozed":
      return t("inbox.status.snooze");
  }
}

function matchesDeskFilters(
  chat: InboxChat,
  queueFilter: DeskQueueFilter,
  workflowFilter: WorkflowFilter,
  currentMemberId: string | null,
): boolean {
  // Ledger INB-12: archived conversations show only in the archive queue.
  // Checked FIRST — after the queue chain the compiler has already narrowed
  // the desk filter to the four active values.
  const archiveOk =
    queueFilter === "archived" ? chat.archived : !chat.archived;
  if (!archiveOk) return false;
  const queueMatches =
    queueFilter === "all" ||
    (queueFilter === "unread" && chat.unread > 0) ||
    (queueFilter === "unassigned" && !chat.workflow.assigneeId) ||
    (queueFilter === "mine" &&
      Boolean(currentMemberId) &&
      chat.workflow.assigneeId === currentMemberId);
  if (!queueMatches) return false;
  const status = chat.workflow.status ?? "open";
  return workflowFilter === "all" || status === workflowFilter;
}

/** Icon of the last-message preview (the shared glyph set, small for the row). */
function PreviewGlyph({ icon }: { icon: MessagePreviewIcon | null }) {
  return (
    <MessagePreviewGlyph
      icon={icon}
      className="size-3 shrink-0 text-muted-foreground"
    />
  );
}

const PRIORITY_FILTER_VALUES = ["", "urgent", "high", "medium", "low"] as const;

/**
 * Memoized: the queue re-renders whenever ANY of the 102 workspace fields
 * changes — including `replyText`, which the queue never displays. Without this
 * boundary, typing one character in the thread composer re-rendered every row
 * in the desk. All callbacks are stable (see the prop contract below), so the
 * default shallow comparison is sufficient and correct.
 */
const ConversationRow = memo(function ConversationRow({
  chat,
  active,
  locale,
  relativeNow,
  t,
  copy,
  selectMode,
  checked,
  onSelect,
  onToggle,
  cursorActive = false,
  draftPreview,
  mine,
}: {
  chat: InboxChat;
  active: boolean;
  locale: "ar" | "fr" | "en";
  relativeNow: number;
  t: ReturnType<typeof useInboxWorkspace>["t"];
  copy: ReturnType<typeof useInboxWorkspace>["copy"];
  selectMode: boolean;
  checked: boolean;
  /**
   * Stable across renders. The row passes its own `chat` back rather than the
   * parent closing over it per row, so `memo` below can actually skip work —
   * a per-row arrow would change identity on every parent render and defeat it.
   */
  onSelect: (chat: InboxChat) => void;
  onToggle: (conversationId: string) => void;
  /** j/k keyboard cursor highlight. */
  cursorActive?: boolean;
  /** Session draft preview text for this conversation, when present. */
  draftPreview?: string;
  /** The conversation is assigned to the signed-in member. */
  mine: boolean;
}) {
  const status = chat.workflow.status ?? "open";
  const priority = chat.workflow.priority;
  const chip = rowChipFor({ status, hasDraft: Boolean(draftPreview) });
  const hasTags = Boolean(
    chip || priority || chat.workflow.assigneeId || isSampleChat(chat),
  );
  // F-0028: the stored name can be the raw WhatsApp id; never print it.
  const title = inboxChatTitleParts(chat, locale);
  // One line for the last message: its words, or what kind of message it was.
  // A chat the list has no message data for (no text and no type at all) gets
  // an empty line, never a stored-history phrase.
  const preview = messagePreview(
    chat.lastMessageText !== undefined || chat.lastMessageType != null
      ? { body: chat.lastMessageText ?? "", messageType: chat.lastMessageType }
      : null,
    locale,
  );

  return (
    <button
      type="button"
      data-inbox-conversation={chat.id}
      data-inbox-unread={chat.unread > 0 ? "true" : "false"}
      data-inbox-status={status}
      data-inbox-selected={selectMode && checked ? "true" : "false"}
      onClick={
        selectMode ? () => onToggle(chat.conversationId) : () => onSelect(chat)
      }
      aria-current={!selectMode && active ? "true" : undefined}
      aria-pressed={selectMode ? checked : undefined}
      className={cn(
        styles.row,
        "group outline-none",
        selectMode && checked && "bg-primary-soft",
        cursorActive && !active && "ring-1 ring-inset ring-primary/40",
      )}
    >
      {/* Select mode morphs the avatar slot in place (same size/position) into
          a check target. The row content never shifts. */}
      {selectMode ? (
        <span
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-full border",
            checked
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-background text-transparent group-hover:border-primary/60",
          )}
        >
          <Check className="size-4" />
        </span>
      ) : (
        <span
          className={cn(
            styles.rowAvatar,
            inboxAvatarToneClass(chat.conversationId || title.text),
          )}
          aria-hidden="true"
        >
          {inboxChatInitial(chat, locale) ?? (
            <User className="size-4" />
          )}
        </span>
      )}

      <span className="min-w-0 overflow-hidden">
        <span className="flex min-w-0 items-center gap-2 overflow-hidden">
          {/* Direction isolation without the seller-label rule: its physical
              text-align clips the start of a long Latin name. The name
              ellipsizes at its own end. */}
          <span className="flex min-w-0 flex-1 justify-start overflow-hidden">
            <bdi
              data-inbox-name=""
              dir={title.kind === "name" ? "auto" : locale === "ar" ? "rtl" : "ltr"}
              className={cn(
                styles.rowName,
                "block min-w-0 max-w-full truncate text-start text-base leading-6",
                chat.unread > 0 ? "font-semibold text-foreground" : "font-medium",
              )}
            >
              <ArabicRuns text={title.text} locale={locale} />
            </bdi>
          </span>
          {chat.pinned ? (
            <Pin
              className="size-3 shrink-0 text-primary"
              aria-label={copy("pinChat")}
            />
          ) : null}
          {chat.muted ? (
            <BellOff
              className="size-3 shrink-0 text-muted-foreground"
              aria-label={copy("muteChat")}
            />
          ) : null}
          <span
            data-inbox-time=""
            className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground"
          >
            {relativeTime(chat.lastMessageAt, locale, relativeNow)}
          </span>
        </span>

        <span className="flex min-w-0 items-center gap-1.5 overflow-hidden">
          {draftPreview ? (
            <span
              data-inbox-preview="true"
              className="min-w-0 flex-1 truncate text-start text-sm font-medium leading-5 text-warning"
            >
              {copy("draftIndicator", { preview: draftPreview })}
            </span>
          ) : (
            <>
              {chat.lastMessageFromMe ? (
                <span className="shrink-0 text-sm font-medium leading-5 text-foreground/80">
                  {copy("youPrefix")}:
                </span>
              ) : null}
              <PreviewGlyph icon={preview.icon} />
              <bdi
                data-inbox-preview="true"
                data-sf-seller-label="true"
                className="block min-w-0 max-w-full flex-1 truncate text-sm leading-5 text-muted-foreground"
              >
                {preview.text ? (
                  <ArabicRuns text={preview.text} locale={locale} />
                ) : null}
              </bdi>
            </>
          )}

          {chat.unread > 0 ? (
            <span
              data-inbox-unread-count=""
              className={cn(styles.unreadBadge, "shrink-0 font-mono")}
            >
              <span aria-hidden="true">{chat.unread > 99 ? "99+" : chat.unread}</span>
              <span className="sr-only">
                {t("inbox.list.row.unreadCount", { count: chat.unread })}
              </span>
            </span>
          ) : null}
        </span>

        {/* The tag line exists only when something needs the seller: a status
            that needs a reply, an assignee, a priority or a sample mark. A
            quiet row is two lines; the row height stays the same. */}
        {hasTags ? (
          <span
            data-inbox-row-tags=""
            className="flex min-w-0 items-center gap-2 overflow-hidden"
          >
            {chip ? (
              <span
                data-inbox-row-chip=""
                data-shape={chip.shape}
                className={styles.chip}
              >
                <SignalShape shape={chip.shape} />
                <span className="truncate">{t(chip.labelKey)}</span>
              </span>
            ) : null}

            <SampleBadge conversationId={chat.conversationId} t={t} />

            {priority ? (
              <Flag
                className={cn(
                  "size-3 shrink-0",
                  priority === "urgent"
                    ? "text-destructive"
                    : priority === "high"
                      ? "text-warning"
                      : priority === "medium"
                        ? "text-primary"
                        : "text-muted-foreground",
                )}
                aria-label={t(`inbox.priority.${priority}`)}
              />
            ) : null}

            {chat.workflow.assigneeId ? (
              <span
                data-inbox-assignee={mine ? "mine" : "other"}
                className="ms-auto shrink-0 text-xs leading-5 text-muted-foreground"
              >
                {t(mine ? "inbox.list.assignee.mine" : "inbox.list.assignee.other")}
              </span>
            ) : null}
          </span>
        ) : null}
      </span>
    </button>
  );
});

export function InboxV3Queue({
  workspace,
  chats,
  activeChatId,
  currentMemberId,
  queueFilter,
  workflowFilter,
  onQueueFilterChange,
  onWorkflowFilterChange,
}: {
  workspace: ReturnType<typeof useInboxWorkspace>;
  chats: InboxChat[];
  activeChatId: string | null;
  currentMemberId: string | null;
  queueFilter: DeskQueueFilter;
  workflowFilter: WorkflowFilter;
  onQueueFilterChange: (filter: DeskQueueFilter) => void;
  onWorkflowFilterChange: (filter: WorkflowFilter) => void;
}) {
  const router = useRouter();
  const online = useOnlineStatus();
  const {
    copy,
    t,
    locale,
    selectChat,
    loadingChats,
    canDeleteChats,
    deleteChats,
    markUnread,
    setConversationState,
    refreshChats,
    activeChat,
    clearActiveChat,
    dataDegraded,
    canUpdateConversation,
    localDrafts,
  } = workspace;
  const [query, setQuery] = useState("");
  const [searchState, setSearchState] = useState<{
    query: string;
    loading: boolean;
    results: InboxChat[];
    error: boolean;
  }>({ query: "", loading: false, results: [], error: false });
  // Audit F9: a failed server search must surface as a retryable error row,
  // never silently as "no results" — the attempt counter re-arms the effect.
  const [searchAttempt, setSearchAttempt] = useState(0);
  // Audit F11: the queue's relative timestamps must tick instead of freezing
  // until the next socket event (same self-scheduling idea as the thread
  // header, one shared cadence for the whole queue).
  const [relativeNow, setRelativeNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setRelativeNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteShapeError, setDeleteShapeError] = useState<string | null>(null);
  // Ledger INB-21: priority/label slices over the desk (data exists server-side;
  // this surfaces it as filters).
  const [priorityFilter, setPriorityFilter] = useState<
    (typeof PRIORITY_FILTER_VALUES)[number]
  >("");
  const [labelFilter, setLabelFilter] = useState("");
  // Ledger INB-18: j/k list cursor (Gmail/Linear convention).
  const [cursorConversationId, setCursorConversationId] = useState<
    string | null
  >(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const availableLabels = useMemo(() => {
    const set = new Set<string>();
    for (const chat of chats) {
      for (const label of chat.workflow.labels ?? []) set.add(label);
    }
    return [...set].sort((a, b) => a.localeCompare(b)).slice(0, 30);
  }, [chats]);

  const queueCounts = useMemo(
    () => tabCounts(chats, currentMemberId),
    [chats, currentMemberId],
  );

  const baseRows = useMemo(
    () =>
      chats.filter((chat) =>
        matchesDeskFilters(chat, queueFilter, workflowFilter, currentMemberId),
      ),
    [chats, currentMemberId, queueFilter, workflowFilter],
  );

  const normalizedQuery = query.trim();
  const localMatches = useMemo(() => {
    if (!normalizedQuery) return baseRows;
    return baseRows.filter((chat) =>
      matchesSearchQuery(normalizedQuery, [chat.name, chat.phone, chat.lastMessageText]),
    );
  }, [baseRows, normalizedQuery]);

  useEffect(() => {
    if (normalizedQuery.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearchState((current) => ({
        ...current,
        query: normalizedQuery,
        loading: true,
        error: false,
      }));
      try {
        const response = await fetch(
          `/api/conversations/search?q=${encodeURIComponent(query.trim())}`,
          { cache: "no-store", signal: controller.signal },
        );
        if (!response.ok) throw new Error(`Search failed: ${response.status}`);
        const data = (await response.json()) as { results: InboxSearchResult[] };
        setSearchState({
          query: normalizedQuery,
          loading: false,
          results: data.results.map((result) =>
            searchResultToChat(result, copy("restrictedContact")),
          ),
          error: false,
        });
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          setSearchState({
            query: normalizedQuery,
            loading: false,
            results: [],
            error: true,
          });
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearchState((current) =>
            current.query === normalizedQuery
              ? { ...current, loading: false }
              : current,
          );
        }
      }
    }, 240);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [copy, normalizedQuery, query, searchAttempt]);

  const rows = useMemo(() => {
    const matchesPriorityAndLabel = (chat: InboxChat) =>
      (!priorityFilter || chat.workflow.priority === priorityFilter) &&
      (!labelFilter || (chat.workflow.labels ?? []).includes(labelFilter));

    if (!normalizedQuery) {
      return sampleRowsLast(localMatches.filter(matchesPriorityAndLabel));
    }
    const byConversation = new Map<string, InboxChat>();
    const serverResults =
      searchState.query === normalizedQuery
        ? searchState.results.filter((chat) =>
            matchesDeskFilters(
              chat,
              queueFilter,
              workflowFilter,
              currentMemberId,
            ),
          )
        : [];
    for (const chat of [...localMatches, ...serverResults]) {
      if (!byConversation.has(chat.conversationId)) {
        byConversation.set(chat.conversationId, chat);
      }
    }
    const merged = [...byConversation.values()];
    return sampleRowsLast(merged.filter(matchesPriorityAndLabel));
  }, [
    currentMemberId,
    labelFilter,
    localMatches,
    normalizedQuery,
    priorityFilter,
    queueFilter,
    searchState,
    workflowFilter,
  ]);

  const openChat = useCallback(
    (chat: InboxChat) => {
      const canonical = chats.find(
        (entry) => entry.conversationId === chat.conversationId,
      );
      selectChat(canonical ?? chat);
      const extra = new URLSearchParams();
      if (queueFilter !== "all") extra.set("queue", queueFilter);
      if (workflowFilter !== "all") extra.set("workflow", workflowFilter);
      const suffix = extra.toString();
      const baseUrl = `/inbox?conversation=${encodeURIComponent(chat.conversationId)}`;
      router.replace(suffix ? `${baseUrl}&${suffix}` : baseUrl);
    },
    [chats, queueFilter, router, selectChat, workflowFilter],
  );

  const selectableIds = useMemo(
    () => new Set(rows.map((chat) => chat.conversationId)),
    [rows],
  );
  const effectiveSelected = useMemo(
    () => [...selectedIds].filter((id) => selectableIds.has(id)),
    [selectableIds, selectedIds],
  );

  const toggleSelected = useCallback((conversationId: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(conversationId)) {
        next.delete(conversationId);
      } else {
        next.add(conversationId);
      }
      return next;
    });
  }, []);

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
    setDeleteError(null);
    setDeleteShapeError(null);
    setDeleteDialogOpen(false);
  };

  /** Ledger INB-22: bulk mark-read / resolve over the current selection. */
  const runBulkUpdate = useCallback(
    async (action: "read" | "resolve") => {
      if (bulkBusy || effectiveSelected.length === 0) return;
      setBulkBusy(true);
      const results = await Promise.allSettled(
        [...effectiveSelected].map((conversationId) =>
          fetch(
            `/api/conversations/${encodeURIComponent(conversationId)}/${
              action === "read" ? "read" : "status"
            }`,
            {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body:
                action === "read"
                  ? undefined
                  : JSON.stringify({ status: "resolved" }),
            },
          ).then((response) => {
            if (!response.ok) throw new Error(String(response.status));
          }),
        ),
      );
      setBulkBusy(false);
      const failed = results.filter(
        (result) => result.status === "rejected",
      ).length;
      if (failed > 0) {
        toast.warning(copy("bulkApplyFailed"));
      } else {
        exitSelectMode();
      }
      void refreshChats();
    },
    [bulkBusy, copy, effectiveSelected, exitSelectMode, refreshChats],
  );

  /** Ledger INB-18: j/k/Arrow list cursor with Enter-to-open. */
  const handleQueueKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (selectMode || rows.length === 0) return;
      const isNext = event.key === "j" || event.key === "ArrowDown";
      const isPrev = event.key === "k" || event.key === "ArrowUp";
      if (!isNext && !isPrev && event.key !== "Enter") return;
      event.preventDefault();
      if (event.key === "Enter") {
        const target =
          rows.find(
            (chat) => chat.conversationId === cursorConversationId,
          ) ?? rows[0];
        if (target) openChat(target);
        return;
      }
      const currentIndex = rows.findIndex(
        (chat) => chat.conversationId === cursorConversationId,
      );
      const nextIndex = isNext
        ? Math.min(rows.length - 1, currentIndex + 1)
        : Math.max(0, currentIndex <= 0 ? 0 : currentIndex - 1);
      const target = rows[nextIndex];
      if (!target) return;
      setCursorConversationId(target.conversationId);
      document
        .querySelector(
          `[data-inbox-conversation="${CSS.escape(target.conversationId)}"]`,
        )
        ?.scrollIntoView({ block: "nearest" });
    },
    [cursorConversationId, openChat, rows, selectMode],
  );

  const performDelete = async () => {
    if (effectiveSelected.length === 0) return;
    setDeleting(true);
    setDeleteError(null);
    setDeleteShapeError(null);
    const outcome = await deleteChats([...effectiveSelected]);
    setDeleting(false);
    if (!outcome.ok) {
      // Truthful failure surfacing: the server's own rejection reason is
      // shown inside the open confirm dialog AND toasted, so a rejection is
      // never indistinguishable from a dead button (FD-050 campaign row B5;
      // round 2 additionally carries the server's human-readable error text
      // instead of only a bare status code).
      const message = outcome.errorDetail
        ? copy("deleteChatsFailedReason", {
            reason: outcome.errorDetail,
            code: outcome.errorCode ?? "HTTP_ERROR",
          })
        : outcome.errorCode
          ? copy("deleteChatsFailedWithCode", { code: outcome.errorCode })
          : copy("deleteChatsFailed");
      // Round 3: the PII-free shape verdict (schema paths / id lengths /
      // body size, or the local contract violation) — the installed runtime
      // has no reachable logs, so this line IS the diagnostic record.
      setDeleteShapeError(
        outcome.rejectionSummary
          ? copy("deleteChatsFailedShape", { shape: outcome.rejectionSummary })
          : null,
      );
      setDeleteError(message);
      toast.error(
        outcome.rejectionSummary
          ? `${message} ${copy("deleteChatsFailedShape", {
              shape: outcome.rejectionSummary,
            })}`
          : message,
      );
      return;
    }
    // Audit S3-20 (client half): name what resolved to nothing instead of a
    // bare success — the operator leaves the dialog knowing the queue state.
    if (outcome.notFoundIds && outcome.notFoundIds.length > 0) {
      toast.warning(
        copy("deleteChatsNotFound", { count: outcome.notFoundIds.length }),
      );
    }
    exitSelectMode();
  };

  // F-0030: the sample data is gone; refresh the lists, and leave a thread that
  // no longer exists instead of showing its 404.
  const handleSampleRemoved = useCallback(() => {
    if (activeChat && isSampleChat(activeChat)) {
      clearActiveChat();
      router.replace("/inbox");
    }
    void refreshChats();
    router.refresh();
  }, [activeChat, clearActiveChat, refreshChats, router]);

  const unreadEmpty =
    queueFilter === "unread" && queueCounts.unread === 0 && !normalizedQuery;

  // The list request returns no total, so the footer only says what is loaded.
  const footer = deriveListFooter({ loaded: chats.length, total: null });

  // Tabs: roving tabindex + arrow keys that follow the reading direction.
  const tabSelected = PRIMARY_QUEUES.includes(queueFilter);
  const handleTabKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      const rtl = locale === "ar";
      const last = PRIMARY_QUEUES.length - 1;
      const at = PRIMARY_QUEUES.indexOf(queueFilter);
      let next = -1;
      if (event.key === "Home") next = 0;
      else if (event.key === "End") next = last;
      else if (event.key === (rtl ? "ArrowLeft" : "ArrowRight")) next = at >= last ? 0 : at + 1;
      else if (event.key === (rtl ? "ArrowRight" : "ArrowLeft")) next = at <= 0 ? last : at - 1;
      if (next < 0) return;
      event.preventDefault();
      const target = PRIMARY_QUEUES[next]!;
      onQueueFilterChange(target);
      document.getElementById(`inbox-queue-tab-${target}`)?.focus();
    },
    [locale, queueFilter, onQueueFilterChange],
  );
  const footerText =
    footer.kind === "of-total"
      ? t("inbox.list.footer.loadedOf", { count: footer.loaded, total: footer.total })
      : footer.kind === "capped"
        ? t("inbox.list.footer.capped", { count: footer.loaded })
        : footer.kind === "loaded-only"
          ? t("inbox.list.footer.loaded", { count: footer.loaded })
          : "";

  return (
    <section
      id="inbox-conversation-queue"
      data-inbox-queue="true"
      aria-label={copy("workQueue")}
      className={cn(
        "flex min-h-0 w-full flex-1 flex-col md:flex-none",
        styles.list,
      )}
    >
      <div className="border-b border-border/60 px-3 py-2.5">
        {/* F-07 (Internal.33 installed campaign): the search field and the
            queue-action cluster share one row so the desk pills below own
            their full width — the previous layout crushed five localized
            pill labels against three icon buttons and the counts rendered
            over the icons at real queue-panel widths. */}
        <div className="flex items-center gap-1.5">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label={copy("searchConversations")}
              placeholder={copy("searchPlaceholder")}
              className="h-9 max-sm:h-10 rounded-surface bg-card ps-8 pe-8 text-[13px]"
            />
            {searchState.query === normalizedQuery && searchState.loading ? (
              <Loader2
                className="absolute end-2.5 top-1/2 size-3.5 -translate-y-1/2 animate-spin text-muted-foreground"
                aria-hidden="true"
              />
            ) : null}
          </div>

          <div
            role="group"
            aria-label={copy("queueTools")}
            data-inbox-queue-tools=""
            className="flex shrink-0 items-center gap-1"
          >
          <button
            type="button"
            aria-pressed={queueFilter === "unassigned"}
            aria-label={`${queueLabel("unassigned", copy)} · ${queueCounts.unassigned}`}
            title={`${queueLabel("unassigned", copy)} · ${queueCounts.unassigned}`}
            onClick={() => onQueueFilterChange("unassigned")}
            className={cn(
              "inline-flex size-8 max-sm:size-10 shrink-0 items-center justify-center rounded-full border outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              queueFilter === "unassigned"
                ? "border-primary/25 bg-primary-soft text-primary-ink"
                : "border-border/65 bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground",
            )}
          >
            <UserMinus className="size-3.5" aria-hidden="true" />
            <span className="sr-only">{queueCounts.unassigned}</span>
          </button>

          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={copy("filterMenu")}
                title={copy("filterMenu")}
                aria-pressed={
                  priorityFilter !== "" ||
                  labelFilter !== "" ||
                  workflowFilter !== "all"
                }
                className={cn(
                  "inline-flex size-8 max-sm:size-10 shrink-0 items-center justify-center rounded-full border outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  priorityFilter !== "" ||
                  labelFilter !== "" ||
                  workflowFilter !== "all"
                    ? "border-primary/25 bg-primary-soft text-primary-ink"
                    : "border-border/65 bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                )}
              >
                <Filter className="size-3.5" aria-hidden="true" />
              </button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              side="bottom"
              sideOffset={6}
              className="w-60 p-3"
            >
              <p className="text-caption font-semibold text-foreground">
                {copy("status")}
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {WORKFLOW_FILTERS.map((filter) => (
                  <button
                    key={filter}
                    type="button"
                    aria-pressed={workflowFilter === filter}
                    onClick={() => onWorkflowFilterChange(filter)}
                    className={cn(
                      "inline-flex h-7 max-sm:h-10 items-center rounded-full border px-2.5 text-caption font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                      workflowFilter === filter
                        ? "border-primary/25 bg-primary-soft text-primary-ink"
                        : "border-border/65 bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                    )}
                  >
                    {workflowLabel(filter, copy, t)}
                  </button>
                ))}
              </div>
              <p className="mt-3 text-caption font-semibold text-foreground">
                {copy("filterPriority")}
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {PRIORITY_FILTER_VALUES.map((value) => (
                  <button
                    key={value || "any"}
                    type="button"
                    aria-pressed={priorityFilter === value}
                    onClick={() => setPriorityFilter(value)}
                    className={cn(
                      "inline-flex h-7 max-sm:h-10 items-center rounded-full border px-2.5 text-caption font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                      priorityFilter === value
                        ? "border-primary/25 bg-primary-soft text-primary-ink"
                        : "border-border/65 bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                    )}
                  >
                    {value === ""
                      ? copy("anyPriority")
                      : t(`inbox.priority.${value}`)}
                  </button>
                ))}
              </div>
              {availableLabels.length > 0 ? (
                <>
                  <p className="mt-3 text-caption font-semibold text-foreground">
                    {copy("filterLabels")}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    <button
                      type="button"
                      aria-pressed={labelFilter === ""}
                      onClick={() => setLabelFilter("")}
                      className={cn(
                        "inline-flex h-7 max-sm:h-10 items-center rounded-full border px-2.5 text-caption font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                        labelFilter === ""
                          ? "border-primary/25 bg-primary-soft text-primary-ink"
                          : "border-border/65 bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                      )}
                    >
                      {copy("anyLabel")}
                    </button>
                    {availableLabels.map((label) => (
                      <button
                        key={label}
                        type="button"
                        aria-pressed={labelFilter === label}
                        onClick={() =>
                          setLabelFilter((current) =>
                            current === label ? "" : label,
                          )
                        }
                        className={cn(
                          "inline-flex h-7 max-sm:h-10 max-w-36 items-center rounded-full border px-2.5 text-caption font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                          labelFilter === label
                            ? "border-primary/25 bg-primary-soft text-primary-ink"
                            : "border-border/65 bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                        )}
                      >
                        <span className="truncate">{label}</span>
                      </button>
                    ))}
                  </div>
                </>
              ) : null}
            </PopoverContent>
          </Popover>

          {canDeleteChats && chats.length > 0 && !selectMode ? (
            <button
              type="button"
              aria-label={copy("deleteChats")}
              title={copy("deleteChats")}
              data-inbox-chat-select-mode="true"
              onClick={() => {
                setSelectMode(true);
              }}
              className="inline-flex size-8 max-sm:size-10 shrink-0 items-center justify-center rounded-full border border-border/65 bg-background text-muted-foreground outline-none transition-colors hover:border-destructive/45 hover:bg-destructive-soft hover:text-destructive-ink focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
          </div>
        </div>

        {/* Selection mode morphs the queue-pills row in place — same height,
            same visual language. The workflow row below stays visible so the
            panel layout never jumps while selecting.

            F-08/F-11 (Internal.34 installed campaign, founder-confirmed): at
            ~430px RTL with Arabic labels the single flex row clipped — the
            count pill (the only non-shrink-0 item) collapsed to zero width
            and collided with the select-all control. The row now wraps
            instead of clipping (nothing can ever overlap), the count pill
            owns a real minimum width, and the delete label drops to
            icon-only below 480px viewports (title + aria-label preserved). */}
        {selectMode ? (
          <div
            className="mt-2 flex flex-wrap items-center gap-1.5"
            data-inbox-select-toolbar="true"
          >
            <div
              className="flex min-w-32 flex-1 items-center rounded-full bg-primary-soft p-0.5"
              role="group"
              aria-label={copy("selectChats")}
            >
              <span
                aria-live="polite"
                className="inline-flex h-7 min-w-0 flex-1 items-center truncate rounded-full bg-background px-3 text-caption font-semibold shadow-sm"
              >
                {copy("selectedCount", { count: effectiveSelected.length })}
              </span>
              <button
                type="button"
                aria-label={copy("selectAll")}
                title={copy("selectAll")}
                data-inbox-chat-select-all="true"
                disabled={deleting || rows.length === 0}
                onClick={() => {
                  const allSelected =
                    rows.length > 0 &&
                    effectiveSelected.length === rows.length;
                  setSelectedIds(
                    allSelected ? new Set() : new Set(selectableIds),
                  );
                }}
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                <ListChecks className="size-3.5" aria-hidden="true" />
              </button>
            </div>

            <Button
              type="button"
              variant="destructive"
              size="sm"
              className="h-8 shrink-0 rounded-full"
              disabled={effectiveSelected.length === 0 || deleting}
              data-inbox-chat-delete="true"
              aria-label={copy("deleteChats")}
              title={copy("deleteChats")}
              onClick={() => setDeleteDialogOpen(true)}
            >
              {deleting ? (
                <Loader2
                  className="size-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Trash2 className="size-3.5" aria-hidden="true" />
              )}
              <span className="hidden min-[480px]:inline">
                {copy("deleteChats")}
              </span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 shrink-0 rounded-full"
              disabled={bulkBusy || effectiveSelected.length === 0 || deleting}
              data-inbox-chat-bulk-read="true"
              onClick={() => void runBulkUpdate("read")}
            >
              <CheckCheck className="size-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">{copy("bulkMarkRead")}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 shrink-0 rounded-full"
              disabled={bulkBusy || effectiveSelected.length === 0 || deleting}
              data-inbox-chat-bulk-resolve="true"
              onClick={() => void runBulkUpdate("resolve")}
            >
              <CheckCircle2 className="size-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">{copy("bulkResolve")}</span>
            </Button>

            <button
              type="button"
              aria-label={copy("cancelSelection")}
              title={copy("cancelSelection")}
              disabled={deleting}
              onClick={exitSelectMode}
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-border/65 bg-background text-muted-foreground outline-none transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : (
        <div className="mt-2 min-w-0">
          <div
            className="flex w-full items-center gap-0.5 rounded-control border border-border/60 bg-background/70 p-0.5"
            role="tablist"
            aria-label={copy("workQueue")}
            onKeyDown={handleTabKeyDown}
          >
            {PRIMARY_QUEUES.map((filter) => {
              const selected = queueFilter === filter;
              return (
                <button
                  key={filter}
                  type="button"
                  role="tab"
                  id={`inbox-queue-tab-${filter}`}
                  aria-selected={selected}
                  aria-controls="inbox-queue-panel"
                  tabIndex={selected || (!tabSelected && filter === PRIMARY_QUEUES[0]) ? 0 : -1}
                  data-inbox-queue-tab={filter}
                  onClick={() => onQueueFilterChange(filter)}
                  className={cn(
                    styles.tab,
                    "inline-flex h-8 max-sm:h-10 shrink-0 grow items-center justify-center gap-1 rounded-[5px] px-2 text-caption font-medium whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    selected
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span>{queueLabel(filter, copy)}</span>
                  <span
                    className={cn(
                      "shrink-0 tabular-nums",
                      selected ? "text-primary" : "text-muted-foreground/75",
                    )}
                  >
                    {queueCounts[filter]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        )}

        {selectMode && deleteError ? (
          <p className="mt-1.5 text-caption text-destructive" role="alert">
            {deleteError}
          </p>
        ) : null}
      </div>

      <div
        id="inbox-queue-panel"
        role="tabpanel"
        aria-labelledby={tabSelected ? `inbox-queue-tab-${queueFilter}` : undefined}
        aria-label={tabSelected ? undefined : queueLabel(queueFilter, copy)}
        onKeyDown={handleQueueKeyDown}
        className="flex min-h-0 flex-1 flex-col outline-none"
      >
        <ScrollArea className="min-h-0 flex-1">
        {loadingChats ? (
          <div role="status" aria-label={t("common.loading")}>
            <InboxQueueLoading />
          </div>
        ) : chats.length === 0 && (dataDegraded || !online) ? (
          <InboxQueueError offline={!online} onRetry={() => void refreshChats()} />
        ) : chats.length === 0 && !normalizedQuery ? (
          <InboxQueueEmpty />
        ) : rows.length === 0 && normalizedQuery ? (
          <InboxQueueNoResults query={query.trim()} onClear={() => setQuery("")} />
        ) : rows.length === 0 ? (
          <div className="flex min-h-56 items-center justify-center p-6 text-center">
            <div className="max-w-56">
              <div className="mx-auto flex size-10 items-center justify-center rounded-full bg-muted">
                {unreadEmpty ? (
                  <CheckCircle2
                    className="size-4 text-success"
                    aria-hidden="true"
                  />
                ) : (
                  <MessageSquareText
                    className="size-4 text-muted-foreground"
                    aria-hidden="true"
                  />
                )}
              </div>
              <p className="mt-3 text-sm font-medium">
                {unreadEmpty ? copy("allCaughtUp") : copy("queueEmpty")}
              </p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                {unreadEmpty ? copy("allCaughtUpHint") : copy("queueEmptyHint")}
              </p>
            </div>
          </div>
        ) : (
          <div>
            {!online ? <InboxQueueOffline /> : null}
            {normalizedQuery &&
            searchState.query === normalizedQuery &&
            searchState.results.length > 0 ? (
              <div className="border-b border-border/55 bg-muted/15 px-3 py-1.5 text-caption text-muted-foreground">
                {copy("searchResults", { count: rows.length })}
              </div>
            ) : null}
            {normalizedQuery &&
            searchState.query === normalizedQuery &&
            searchState.error ? (
              <div className="flex items-center justify-between gap-2 border-b border-border/55 bg-destructive-soft px-3 py-2 text-caption text-destructive-ink">
                <span>{copy("searchFailed")}</span>
                <button
                  type="button"
                  onClick={() => setSearchAttempt((attempt) => attempt + 1)}
                  className="shrink-0 rounded-full border border-destructive/30 px-2 py-0.5 font-medium outline-none transition-colors hover:bg-destructive-strong focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {copy("searchRetry")}
                </button>
              </div>
            ) : null}
            {rows.map((chat) => (
              <div
                key={`${chat.conversationId}:${chat.id}`}
                className="group/row relative"
              >
                <ConversationRow
                  chat={chat}
                  active={
                    chat.conversationId === workspace.activeChat?.conversationId ||
                    chat.id === activeChatId
                  }
                  locale={locale}
                  relativeNow={relativeNow}
                  t={t}
                  copy={copy}
                  selectMode={selectMode}
                  checked={selectedIds.has(chat.conversationId)}
                  onSelect={openChat}
                  onToggle={toggleSelected}
                  cursorActive={cursorConversationId === chat.conversationId}
                  mine={
                    Boolean(currentMemberId) &&
                    chat.workflow.assigneeId === currentMemberId
                  }
                  draftPreview={
                    localDrafts[chat.conversationId]
                      ? localDrafts[chat.conversationId]!.slice(0, 42)
                      : undefined
                  }
                />
                {!selectMode && canUpdateConversation ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label={copy("conversationState")}
                        title={copy("conversationState")}
                        data-inbox-row-state="true"
                        onClick={(event) => event.stopPropagation()}
                        className="absolute end-4 top-2 z-10 hidden size-7 items-center justify-center rounded-control border border-border/65 bg-background text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring group-hover/row:flex"
                      >
                        <MoreVertical className="size-3.5" aria-hidden="true" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" sideOffset={4}>
                      <DropdownMenuItem
                        data-inbox-state-pin="true"
                        onClick={() => {
                          void setConversationState(chat, { pinned: !chat.pinned });
                        }}
                      >
                        {chat.pinned ? <PinOff className="size-4" aria-hidden="true" /> : <Pin className="size-4" aria-hidden="true" />}
                        {chat.pinned ? copy("unpinChat") : copy("pinChat")}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        data-inbox-state-mute="true"
                        onClick={() => {
                          void setConversationState(chat, { muted: !chat.muted });
                        }}
                      >
                        {chat.muted ? <Bell className="size-4" aria-hidden="true" /> : <BellOff className="size-4" aria-hidden="true" />}
                        {chat.muted ? copy("unmuteChat") : copy("muteChat")}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        data-inbox-state-archive="true"
                        onClick={() => {
                          void setConversationState(chat, { archived: !chat.archived });
                        }}
                      >
                        {chat.archived ? <ArchiveRestore className="size-4" aria-hidden="true" /> : <Archive className="size-4" aria-hidden="true" />}
                        {chat.archived ? copy("unarchiveChat") : copy("archiveChat")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
                {!selectMode && canUpdateConversation && chat.unread === 0 ? (
                  <button
                    type="button"
                    aria-label={copy("markUnread")}
                    title={copy("markUnread")}
                    onClick={(event) => {
                      event.stopPropagation();
                      void markUnread(chat).then((updated) => {
                        if (updated) void refreshChats();
                      });
                    }}
                    className="absolute end-12 top-2 z-10 hidden size-7 items-center justify-center rounded-control border border-border/65 bg-background text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring group-hover/row:flex"
                  >
                    <Mail className="size-3.5" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </ScrollArea>
        {!loadingChats && chats.length > 0 ? (
          <p data-inbox-list-footer="" className={styles.footer}>
            {footerText}
          </p>
        ) : null}
        <SampleDataFooter
          hasRealRows={chats.some((chat) => !isSampleChat(chat))}
          sampleRowCount={chats.filter(isSampleChat).length}
          t={t}
          onRemoved={handleSampleRemoved}
        />
      </div>

      <AlertDialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
          if (deleting) return;
          setDeleteDialogOpen(open);
          // deleteError is intentionally kept when the dialog closes: it
          // renders in the select toolbar so the failure stays visible after
          // the operator dismisses the confirm dialog.
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {copy("deleteChatsTitle", { count: effectiveSelected.length })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {copy("deleteChatsDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError ? (
            <p role="alert" className="text-[13px] text-destructive">
              {deleteError}
            </p>
          ) : null}
          {deleteShapeError ? (
            <p
              role="alert"
              className="break-all font-mono text-caption text-destructive/80"
            >
              {deleteShapeError}
            </p>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>
              {t("common.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: "destructive" })}
              disabled={deleting || effectiveSelected.length === 0}
              data-inbox-chat-delete-confirm="true"
              onClick={(event) => {
                event.preventDefault();
                void performDelete();
              }}
            >
              {deleting ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : null}
              {copy("deleteChatsConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
