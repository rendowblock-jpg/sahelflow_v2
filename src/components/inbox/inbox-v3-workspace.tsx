"use client";

import { useRouter } from "next/navigation";
import { parseAsStringLiteral, useQueryStates } from "nuqs";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";

import type {
  DeskQueueFilter,
  InboxAuthorityView,
  WorkflowFilter,
} from "@/components/inbox/inbox-desk-types";
import { InboxV3Header } from "@/components/inbox/inbox-v3-header";
import { compareQueueRows } from "@/components/inbox/inbox-sample-model";
import { useInboxRouteParams } from "@/hooks/inbox/use-inbox-route-params";
import { InboxPaneResizer } from "@/components/inbox/inbox-pane-resizer";
import {
  clampInboxQueueWidth,
  INBOX_QUEUE_DEFAULT_WIDTH,
  inboxQueueWidthBounds,
  persistInboxQueueWidth,
  readPersistedInboxQueueWidth,
} from "@/components/inbox/inbox-pane-width";
import { InboxV3Queue } from "@/components/inbox/inbox-v3-queue";
import { InboxV3Thread } from "@/components/inbox/inbox-v3-thread";
import styles from "@/components/inbox/inbox-v3-workspace.module.css";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useInboxWorkspace } from "@/hooks/use-inbox-workspace";
import { useMobile } from "@/hooks/use-mobile";

const DESK_QUEUE_VALUES = [
  "all",
  "mine",
  "unassigned",
  "unread",
  "archived",
] as const satisfies readonly DeskQueueFilter[];
const WORKFLOW_VALUES = [
  "all",
  "open",
  "pending",
  "resolved",
  "snoozed",
] as const satisfies readonly WorkflowFilter[];

export function InboxV3Workspace({
  canViewIngress,
  canRetryIngress,
}: {
  canViewIngress: boolean;
  canRetryIngress: boolean;
}) {
  const workspace = useInboxWorkspace();
  const isMobile = useMobile();
  const router = useRouter();
  // While Settings (an intercepted modal route) owns the URL, the Inbox keeps
  // its last params and must not write the URL: see useInboxRouteParams.
  const { active: ownsUrl, params: inboxParams } = useInboxRouteParams();
  const requestedConversationId = inboxParams.get("conversation");
  const {
    chats,
    loadingChats,
    activeChat,
    activeChatId,
    selectChat,
    clearActiveChat,
    messages,
    logoutConfirmOpen,
    setLogoutConfirmOpen,
    disconnectWhatsApp,
    t,
  } = workspace;

  const [authority, setAuthority] = useState<InboxAuthorityView | null>(null);
  // Audit F10: the two desk filters live in the URL like every other
  // workbench — refresh and back-navigation keep the operator's scope.
  const [deskFilters, setDeskFilters] = useQueryStates({
    queue: parseAsStringLiteral(DESK_QUEUE_VALUES).withDefault("all"),
    workflow: parseAsStringLiteral(WORKFLOW_VALUES).withDefault("all"),
  });
  const queueFilter = ownsUrl
    ? deskFilters.queue
    : (DESK_QUEUE_VALUES.find((value) => value === inboxParams.get("queue")) ?? "all");
  const workflowFilter = ownsUrl
    ? deskFilters.workflow
    : (WORKFLOW_VALUES.find((value) => value === inboxParams.get("workflow")) ?? "all");
  const setQueueFilter = useCallback(
    (filter: DeskQueueFilter) => {
      void setDeskFilters({ queue: filter });
    },
    [setDeskFilters],
  );
  const setWorkflowFilter = useCallback(
    (filter: WorkflowFilter) => {
      void setDeskFilters({ workflow: filter });
    },
    [setDeskFilters],
  );
  const [candidateByConversation, setCandidateByConversation] = useState<
    Record<string, string>
  >({});
  const [defaultQueueResolved, setDefaultQueueResolved] = useState(false);
  const [returningToQueue, setReturningToQueue] = useState(false);
  const queueTouchedRef = useRef(false);
  const desktopPrimedRef = useRef<string | null>(null);
  const panesRef = useRef<HTMLDivElement>(null);
  const queueWidthRef = useRef(INBOX_QUEUE_DEFAULT_WIDTH);
  const [queueWidth, setQueueWidth] = useState(INBOX_QUEUE_DEFAULT_WIDTH);
  const [queueWidthRange, setQueueWidthRange] = useState(() =>
    inboxQueueWidthBounds(1200),
  );

  const resizeQueue = useCallback((requestedWidth: number, persist = false) => {
    const containerWidth = panesRef.current?.clientWidth ?? window.innerWidth;
    const next = clampInboxQueueWidth(requestedWidth, containerWidth);
    queueWidthRef.current = next;
    setQueueWidth(next);
    setQueueWidthRange(inboxQueueWidthBounds(containerWidth));
    if (persist) persistInboxQueueWidth(next);
  }, []);

  useEffect(() => {
    const container = panesRef.current;
    if (!container) return;

    const stored = readPersistedInboxQueueWidth();
    if (stored !== null) queueWidthRef.current = stored;

    const reconcileWidth = () => {
      const containerWidth = container.clientWidth;
      const next = clampInboxQueueWidth(queueWidthRef.current, containerWidth);
      queueWidthRef.current = next;
      setQueueWidth(next);
      setQueueWidthRange(inboxQueueWidthBounds(containerWidth));
    };

    reconcileWidth();
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(reconcileWidth);
    observer?.observe(container);
    window.addEventListener("resize", reconcileWidth);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", reconcileWidth);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/inbox/authority", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) return;
        setAuthority((await response.json()) as InboxAuthorityView);
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          setAuthority(null);
        }
      }
    }, 0);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!ownsUrl || defaultQueueResolved || loadingChats || !authority) return;

    const timer = window.setTimeout(() => {
      if (!queueTouchedRef.current) {
        const currentMemberId = authority.currentMemberId;
        const hasMine = Boolean(
          currentMemberId &&
            chats.some((chat) => chat.workflow.assigneeId === currentMemberId),
        );
        const hasUnassigned = chats.some((chat) => !chat.workflow.assigneeId);
        setQueueFilter(hasMine ? "mine" : hasUnassigned ? "unassigned" : "all");
      }
      setDefaultQueueResolved(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [authority, chats, defaultQueueResolved, loadingChats, ownsUrl]);

  const visibleQueueChats = useMemo(() => {
    return chats
      .filter((chat) => {
      // Ledger INB-12: archived conversations show only in the archive queue.
      const archiveOk =
        queueFilter === "archived" ? chat.archived : !chat.archived;
      if (!archiveOk) return false;
      const queueMatches =
        queueFilter === "all" ||
        (queueFilter === "unread" && chat.unread > 0) ||
        (queueFilter === "unassigned" && !chat.workflow.assigneeId) ||
        (queueFilter === "mine" &&
          Boolean(authority?.currentMemberId) &&
          chat.workflow.assigneeId === authority?.currentMemberId);
      if (!queueMatches) return false;
      const status = chat.workflow.status ?? "open";
      return workflowFilter === "all" || status === workflowFilter;
      })
      // Real conversations first, sample rows last (F-0030); inside each group
      // pinned ones float first (INB-12). The sort is stable, so the server's
      // recency order survives inside every group.
      .sort(compareQueueRows);
  }, [authority?.currentMemberId, chats, queueFilter, workflowFilter]);

  useEffect(() => {
    if (
      !ownsUrl ||
      !defaultQueueResolved ||
      isMobile ||
      loadingChats ||
      activeChat ||
      requestedConversationId
    ) {
      return;
    }
    const first = visibleQueueChats[0];
    if (!first) return;
    const fingerprint = `${first.conversationId}:${queueFilter}:${workflowFilter}`;
    if (desktopPrimedRef.current === fingerprint) return;
    desktopPrimedRef.current = fingerprint;
    const timer = window.setTimeout(() => {
      selectChat(first);
      const extra = new URLSearchParams();
      if (queueFilter !== "all") extra.set("queue", queueFilter);
      if (workflowFilter !== "all") extra.set("workflow", workflowFilter);
      const suffix = extra.toString();
      const baseUrl = `/inbox?conversation=${encodeURIComponent(first.conversationId)}`;
      router.replace(suffix ? `${baseUrl}&${suffix}` : baseUrl);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    activeChat,
    defaultQueueResolved,
    isMobile,
    loadingChats,
    ownsUrl,
    queueFilter,
    requestedConversationId,
    router,
    selectChat,
    visibleQueueChats,
    workflowFilter,
  ]);

  useEffect(() => {
    if (!ownsUrl || !returningToQueue || requestedConversationId) return;
    const timer = window.setTimeout(() => {
      clearActiveChat();
      setReturningToQueue(false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [clearActiveChat, ownsUrl, requestedConversationId, returningToQueue]);

  const selectedCandidate = useMemo(() => {
    if (!activeChat) return null;
    const explicitId = candidateByConversation[activeChat.conversationId];
    if (explicitId) {
      const explicit = messages.find((message) => message.id === explicitId);
      if (explicit) return explicit;
    }
    return (
      [...messages]
        .reverse()
        .find(
          (message) =>
            message.direction === "inbound" &&
            (message.messageType === undefined ||
              message.messageType === "text") &&
            message.body.trim().length > 10,
        ) ?? null
    );
  }, [activeChat, candidateByConversation, messages]);

  const handleQueueChange = (filter: DeskQueueFilter) => {
    queueTouchedRef.current = true;
    setDefaultQueueResolved(true);
    desktopPrimedRef.current = null;
    setQueueFilter(filter);
  };

  const handleWorkflowChange = (filter: WorkflowFilter) => {
    queueTouchedRef.current = true;
    setDefaultQueueResolved(true);
    desktopPrimedRef.current = null;
    setWorkflowFilter(filter);
  };

  const handleBackToQueue = () => {
    setReturningToQueue(true);
    router.replace("/inbox");
  };

  return (
    <>
      <div
        data-inbox-workspace="v2"
        data-inbox-version="v3"
        data-inbox-operations-desk="true"
        className={`${styles.workspace} flex h-full min-h-0 flex-col overflow-hidden bg-background`}
      >
        <InboxV3Header
          workspace={workspace}
          canViewIngress={canViewIngress}
          canRetryIngress={canRetryIngress}
        />

        <div
          ref={panesRef}
          data-inbox-resizable-panes="true"
          className={`${styles.panes} flex min-h-0 flex-1 overflow-hidden`}
          style={
            {
              "--inbox-queue-width": `${queueWidth}px`,
            } as CSSProperties
          }
        >
          {!isMobile || !activeChat ? (
            <InboxV3Queue
              workspace={workspace}
              chats={chats}
              activeChatId={activeChatId}
              currentMemberId={authority?.currentMemberId ?? null}
              queueFilter={queueFilter}
              workflowFilter={workflowFilter}
              onQueueFilterChange={handleQueueChange}
              onWorkflowFilterChange={handleWorkflowChange}
            />
          ) : null}

          {!isMobile ? (
            <InboxPaneResizer
              containerRef={panesRef}
              width={queueWidth}
              min={queueWidthRange.min}
              max={queueWidthRange.max}
              label={workspace.copy("resizeConversationList")}
              onResize={(next) => resizeQueue(next)}
              onCommit={(next) => resizeQueue(next, true)}
            />
          ) : null}

          {!isMobile || activeChat ? (
            <InboxV3Thread
              workspace={workspace}
              selectedCandidate={selectedCandidate}
              viewerIsOwner={authority?.role === "owner"}
              onBackToQueue={handleBackToQueue}
              onSelectCandidate={(messageId) => {
                if (!activeChat) return;
                setCandidateByConversation((current) => ({
                  ...current,
                  [activeChat.conversationId]: messageId,
                }));
              }}
            />
          ) : null}
        </div>
      </div>

      <ConfirmDialog
        open={logoutConfirmOpen}
        onOpenChange={setLogoutConfirmOpen}
        title={t("inbox.confirmLogout")}
        description={t("inbox.confirmLogoutDesc")}
        confirmLabel={t("inbox.logout")}
        cancelLabel={t("common.cancel")}
        destructive
        onConfirm={disconnectWhatsApp}
      />
    </>
  );
}
