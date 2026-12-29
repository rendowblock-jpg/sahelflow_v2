"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn, DZ_CLOCK, intlLocale } from "@/lib/utils";
import { useI18n } from "@/hooks/use-i18n";
import { toast } from "@/lib/toast";
import { ConversationStatusBadge } from "./conversation-status-badge";
import {
  ChevronDown,
  Flag,
  UserPlus,
  UserMinus,
  BellOff,
  Tag,
  X,
  Plus,
  Circle,
  Clock,
  CheckCircle2,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { localizeServerMessage } from "@/lib/i18n/localize-server-message";

export type ConversationStatus = "open" | "pending" | "resolved" | "snoozed";
export type ConversationPriority = "urgent" | "high" | "medium" | "low";

export interface ConversationWorkflowState {
  status: ConversationStatus;
  assigneeId: string | null;
  /** Team-directory display name for the assignee (INB-20); null when unknown. */
  assigneeName?: string | null;
  assignmentVersion: number;
  priority: ConversationPriority | null;
  labels: string[] | null;
  snoozedUntil: string | null;
  waitingSince: string | null;
  firstReplyAt: string | null;
}

async function patchJSON(url: string, body: unknown): Promise<void> {
  const response = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`PATCH ${url} failed: ${response.status}`);
  }
}

export function StatusControl({
  conversationId,
  initialStatus,
  appearance = "default",
  onUpdated,
}: {
  conversationId: string;
  initialStatus: ConversationStatus;
  appearance?: "default" | "badge";
  onUpdated?: (status: ConversationStatus) => void;
}) {
  const { t } = useI18n();
  const [status, setStatus] = useState<ConversationStatus>(initialStatus);
  const [snoozeOpen, setSnoozeOpen] = useState(false);
  const [customSnooze, setCustomSnooze] = useState("");
  const [customSnoozeError, setCustomSnoozeError] = useState(false);

  const change = useCallback(
    async (newStatus: ConversationStatus, snoozedUntil?: string) => {
      try {
        await patchJSON(`/api/conversations/${conversationId}/status`, {
          status: newStatus,
          ...(snoozedUntil ? { snoozedUntil } : {}),
        });
        setStatus(newStatus);
        onUpdated?.(newStatus);
      } catch {
        toast.error(t("common.error"));
      }
    },
    [conversationId, onUpdated, t],
  );

  const snoozePresets: { label: string; until: () => string }[] = [
    {
      label: t("inbox.snooze.1hour"),
      until: () => new Date(Date.now() + 3_600_000).toISOString(),
    },
    {
      label: t("inbox.snooze.tomorrow"),
      until: () => {
        const date = new Date();
        date.setDate(date.getDate() + 1);
        date.setHours(9, 0, 0, 0);
        return date.toISOString();
      },
    },
    {
      label: t("inbox.snooze.3days"),
      until: () => new Date(Date.now() + 3 * 86_400_000).toISOString(),
    },
    {
      label: t("inbox.snooze.1week"),
      until: () => new Date(Date.now() + 7 * 86_400_000).toISOString(),
    },
  ];

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={cn(
              "flex items-center gap-1 rounded-control text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              appearance === "badge"
                ? "border-0 bg-transparent p-0 hover:opacity-80 max-sm:min-h-10 max-sm:px-1"
                : "border px-2 py-1 hover:bg-muted",
            )}
          >
            {appearance === "badge" ? (
              <ConversationStatusBadge
                status={status}
                trailing={<ChevronDown className="size-3 shrink-0 opacity-70" aria-hidden="true" />}
              />
            ) : (
              <>
                <ConversationStatusBadge status={status} />
                <ChevronDown className="size-3 shrink-0 opacity-60" aria-hidden="true" />
              </>
            )}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onClick={() => void change("open")}>
            <Circle className="me-2 h-4 w-4 text-blue-500" />
            {t("inbox.status.open")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => void change("pending")}>
            <Clock className="me-2 h-4 w-4 text-amber-500" />
            {t("inbox.status.pending")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => void change("resolved")}>
            <CheckCircle2 className="me-2 h-4 w-4 text-success" />
            {t("inbox.status.resolved")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setSnoozeOpen(true)}>
            <BellOff className="me-2 h-4 w-4 text-muted-foreground" />
            {t("inbox.status.snooze")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={snoozeOpen} onOpenChange={setSnoozeOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("inbox.snooze.title")}</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2 py-2">
            {snoozePresets.map((preset) => (
              <Button
                key={preset.label}
                variant="outline"
                className="max-sm:h-10"
                onClick={() => {
                  setSnoozeOpen(false);
                  void change("snoozed", preset.until());
                }}
              >
                {preset.label}
              </Button>
            ))}
          </div>
          <div className="border-t border-border/60 pt-3">
            <label
              htmlFor="snooze-custom-datetime"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("inbox.snooze.custom")}
            </label>
            <div className="mt-1.5 flex items-center gap-2">
              <Input
                id="snooze-custom-datetime"
                type="datetime-local"
                value={customSnooze}
                onChange={(event) => {
                  setCustomSnooze(event.target.value);
                  setCustomSnoozeError(false);
                }}
                className="h-9 text-xs max-sm:h-10 max-sm:text-base"
              />
              <Button
                variant="outline"
                className="max-sm:h-10"
                disabled={!customSnooze}
                onClick={() => {
                  const when = new Date(customSnooze);
                  if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) {
                    setCustomSnoozeError(true);
                    return;
                  }
                  setSnoozeOpen(false);
                  void change("snoozed", when.toISOString());
                }}
              >
                {t("inbox.snooze.confirm")}
              </Button>
            </div>
            {customSnoozeError ? (
              <p className="mt-1.5 text-caption text-destructive">
                {t("inbox.snooze.futureDate")}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="ghost" className="max-sm:h-10" onClick={() => setSnoozeOpen(false)}>
              {t("inbox.snooze.cancel")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

const PRIORITY_CONFIG: Record<
  ConversationPriority,
  { dot: string; label: string }
> = {
  urgent: { dot: "bg-destructive", label: "inbox.priority.urgent" },
  high: { dot: "bg-warning", label: "inbox.priority.high" },
  medium: { dot: "bg-primary", label: "inbox.priority.medium" },
  low: { dot: "bg-muted-foreground/50", label: "inbox.priority.low" },
};

export function PriorityControl({
  conversationId,
  initialPriority,
  onUpdated,
}: {
  conversationId: string;
  initialPriority: ConversationPriority | null;
  onUpdated?: (priority: ConversationPriority | null) => void;
}) {
  const { t } = useI18n();
  const [priority, setPriority] = useState<ConversationPriority | null>(
    initialPriority,
  );

  const change = async (next: ConversationPriority | null) => {
    try {
      await patchJSON(`/api/conversations/${conversationId}/priority`, {
        priority: next,
      });
      setPriority(next);
      onUpdated?.(next);
    } catch {
      toast.error(t("common.error"));
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="flex items-center gap-1.5 rounded-control border px-2 py-1 text-xs font-medium transition-colors hover:bg-muted max-sm:min-h-10">
          {priority ? (
            <>
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  PRIORITY_CONFIG[priority].dot,
                )}
              />
              {t(PRIORITY_CONFIG[priority].label)}
            </>
          ) : (
            <>
              <Flag className="h-3 w-3 opacity-50" />
              {t("inbox.priority.set")}
            </>
          )}
          <ChevronDown className="h-3 w-3 opacity-50" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {(["urgent", "high", "medium", "low"] as ConversationPriority[]).map(
          (value) => (
            <DropdownMenuItem key={value} onClick={() => void change(value)}>
              <span
                className={cn(
                  "me-2 h-2 w-2 rounded-full",
                  PRIORITY_CONFIG[value].dot,
                )}
              />
              {t(PRIORITY_CONFIG[value].label)}
            </DropdownMenuItem>
          ),
        )}
        {priority ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => void change(null)}>
              <X className="me-2 h-4 w-4" />
              {t("inbox.priority.clear")}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type CollaborationAction =
  | "conversations.read"
  | "conversations.claim"
  | "conversations.assign";
type AssignableRole = "owner" | "manager" | "operator";

type AssignmentAuthority = {
  assignment: {
    conversationId: string;
    assigneeId: string | null;
    version: number;
  };
  currentActor: {
    personId: string | null;
    memberId: string | null;
    role: "owner" | "manager" | "operator" | "viewer" | null;
    allowedActions: CollaborationAction[];
    shopId: string;
  };
  assignableMembers: Array<{
    memberId: string;
    displayName: string | null;
    role: AssignableRole;
  }>;
  error?: string;
};

function shortMemberId(value: string): string {
  return value.length <= 12 ? value : `…${value.slice(-12)}`;
}

export function AssigneeControl({
  conversationId,
  initialAssignee,
  initialVersion,
  onUpdated,
}: {
  conversationId: string;
  initialAssignee: string | null;
  initialVersion: number;
  onUpdated?: (assigneeId: string | null, version: number) => void;
}) {
  const { t } = useI18n();
  const [assigneeId, setAssigneeId] = useState<string | null>(initialAssignee);
  const [version, setVersion] = useState(initialVersion);
  const [authority, setAuthority] = useState<
    AssignmentAuthority["currentActor"] | null
  >(null);
  const [members, setMembers] = useState<
    AssignmentAuthority["assignableMembers"]
  >([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef<{ fingerprint: string; key: string } | null>(null);

  const hydrate = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/conversations/${encodeURIComponent(conversationId)}/assign`,
        { cache: "no-store" },
      );
      const body = (await response.json()) as AssignmentAuthority;
      if (!response.ok) throw new Error(body.error ?? t("inbox.assignment.loadError"));
      setAssigneeId(body.assignment.assigneeId);
      setVersion(body.assignment.version);
      setAuthority(body.currentActor);
      setMembers(body.assignableMembers);
    } catch (caught) {
      setError(caught instanceof Error ? localizeServerMessage(caught.message) : t("inbox.assignment.loadError"));
    } finally {
      setLoading(false);
    }
  }, [conversationId, t]);

  useEffect(() => {
    requestRef.current = null;
    const timeoutId = globalThis.setTimeout(() => {
      void hydrate();
    }, 0);
    return () => {
      globalThis.clearTimeout(timeoutId);
    };
  }, [hydrate]);

  const memberById = useMemo(
    () => new Map(members.map((member) => [member.memberId, member] as const)),
    [members],
  );
  const assigneeLabel = useMemo(() => {
    if (!assigneeId) return t("inbox.assignment.unassigned");
    const member = memberById.get(assigneeId);
    if (member?.displayName) return member.displayName;
    if (
      authority?.memberId === assigneeId &&
      authority.role === "owner"
    ) {
      return t("inbox.assignment.owner");
    }
    return shortMemberId(assigneeId);
  }, [assigneeId, authority, t, memberById]);

  const canClaim =
    authority?.allowedActions.includes("conversations.claim") ?? false;
  const canAssign =
    authority?.allowedActions.includes("conversations.assign") ?? false;
  const isSelf = Boolean(
    assigneeId && authority?.memberId && assigneeId === authority.memberId,
  );
  const canClaimNow = canClaim && !assigneeId;
  const canReleaseNow = canClaim && isSelf;
  const hasAvailableAction = canAssign || canClaimNow || canReleaseNow;

  const idempotencyKey = (fingerprint: string): string => {
    if (requestRef.current?.fingerprint === fingerprint) {
      return requestRef.current.key;
    }
    const key = globalThis.crypto.randomUUID();
    requestRef.current = { fingerprint, key };
    return key;
  };

  const submit = async (
    operation: "claim" | "release" | "assign" | "unassign",
    targetMemberId?: string,
  ) => {
    const fingerprint = JSON.stringify({
      conversationId,
      operation,
      targetMemberId: targetMemberId ?? null,
      expectedVersion: version,
    });
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/conversations/${encodeURIComponent(conversationId)}/assign`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            operation,
            ...(targetMemberId ? { targetMemberId } : {}),
            expectedVersion: version,
            idempotencyKey: idempotencyKey(fingerprint),
          }),
        },
      );
      const body = (await response.json()) as {
        assignment?: {
          assignee: { memberId: string } | null;
          version: number;
        };
        error?: string;
      };
      if (!response.ok) {
        if (response.status === 409) {
          requestRef.current = null;
          await hydrate();
          throw new Error(t("inbox.assignment.conflict"));
        }
        throw new Error(body.error ?? t("inbox.assignment.saveError"));
      }
      if (!body.assignment) throw new Error(t("inbox.assignment.saveError"));
      const nextAssigneeId = body.assignment.assignee?.memberId ?? null;
      setAssigneeId(nextAssigneeId);
      setVersion(body.assignment.version);
      requestRef.current = null;
      setOpen(false);
      onUpdated?.(nextAssigneeId, body.assignment.version);
    } catch (caught) {
      const message = caught instanceof Error ? localizeServerMessage(caught.message) : t("inbox.assignment.saveError");
      setError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  if (!loading && !error && !hasAvailableAction) {
    return (
      <span className="flex items-center gap-1.5 rounded-control border px-2 py-1 text-xs font-medium text-muted-foreground">
        <UserPlus className="h-3 w-3 opacity-50" />
        {assigneeLabel}
      </span>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          className="flex items-center gap-1.5 rounded-control border px-2 py-1 text-xs font-medium transition-colors hover:bg-muted disabled:opacity-60 max-sm:min-h-10"
          disabled={loading}
        >
          {loading ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <UserPlus className="h-3 w-3 opacity-50" />
          )}
          {loading ? t("inbox.assignment.loading") : assigneeLabel}
          <ChevronDown className="h-3 w-3 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-2">
        {error ? (
          <div className="mb-2 rounded-control border border-destructive/30 bg-destructive-subtle p-2 text-xs text-destructive-ink">
            <p>{error}</p>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="mt-1 h-7 px-2 max-sm:h-10"
              onClick={() => void hydrate()}
            >
              <RefreshCw className="me-1 h-3 w-3" />
              {t("common.refresh")}
            </Button>
          </div>
        ) : null}

        {canClaimNow ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="mb-2 w-full justify-start max-sm:min-h-10"
            disabled={submitting}
            onClick={() => void submit("claim")}
          >
            <UserPlus className="me-2 h-4 w-4" />
            {t("inbox.assignment.claim")}
          </Button>
        ) : null}
        {canReleaseNow ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="mb-2 w-full justify-start max-sm:min-h-10"
            disabled={submitting}
            onClick={() => void submit("release")}
          >
            <UserMinus className="me-2 h-4 w-4" />
            {t("inbox.assignment.release")}
          </Button>
        ) : null}

        {canAssign ? (
          <>
            <p className="mb-1 px-2 text-xs font-medium text-muted-foreground">
              {t("inbox.assignment.assign")}
            </p>
            <div className="max-h-52 space-y-1 overflow-y-auto">
              {members.length === 0 ? (
                <p className="px-2 py-3 text-xs text-muted-foreground">
                  {t("inbox.assignment.noTargets")}
                </p>
              ) : (
                members.map((member) => (
                  <Button
                    key={member.memberId}
                    type="button"
                    size="sm"
                    variant={
                      member.memberId === assigneeId ? "secondary" : "ghost"
                    }
                    className="w-full justify-between max-sm:min-h-10"
                    disabled={submitting || member.memberId === assigneeId}
                    onClick={() => void submit("assign", member.memberId)}
                  >
                    <span className="truncate">
                      {member.displayName ?? t("inbox.assignment.owner")}
                    </span>
                    <span className="ms-2 text-caption text-muted-foreground">
                      {member.role === "owner"
                        ? t("inbox.assignment.owner")
                        : member.role === "manager"
                          ? t("inbox.assignment.manager")
                          : t("inbox.assignment.operator")}
                    </span>
                  </Button>
                ))
              )}
            </div>
            {assigneeId ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="mt-2 w-full justify-start max-sm:min-h-10 text-destructive hover:text-destructive"
                disabled={submitting}
                onClick={() => void submit("unassign")}
              >
                <UserMinus className="me-2 h-4 w-4" />
                {t("inbox.assignment.remove")}
              </Button>
            ) : null}
          </>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

export function LabelsControl({
  conversationId,
  initialLabels,
  onUpdated,
}: {
  conversationId: string;
  initialLabels: string[] | null;
  onUpdated?: (labels: string[]) => void;
}) {
  const { t } = useI18n();
  const [labels, setLabels] = useState<string[]>(initialLabels ?? []);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");

  const putLabels = async (next: string[]) => {
    try {
      const response = await fetch(
        `/api/conversations/${conversationId}/labels`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ labels: next }),
        },
      );
      if (!response.ok) throw new Error(`PUT labels failed: ${response.status}`);
      setLabels(next);
      setDraft("");
      onUpdated?.(next);
    } catch {
      toast.error(t("common.error"));
    }
  };

  const addLabel = () => {
    const value = draft.trim();
    if (!value || labels.includes(value)) {
      setDraft("");
      return;
    }
    if (labels.length >= 50) return;
    void putLabels([...labels, value]);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button className="flex items-center gap-1.5 rounded-control border px-2 py-1 text-xs font-medium transition-colors hover:bg-muted max-sm:min-h-10">
          <Tag className="h-3 w-3 opacity-50" />
          {labels.length > 0
            ? t("inbox.labels.count", { count: labels.length })
            : t("inbox.labels.add")}
          <ChevronDown className="h-3 w-3 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-2">
        {labels.length > 0 ? (
          <div className="mb-2 flex flex-wrap gap-1">
            {labels.map((label) => (
              <Badge key={label} variant="secondary" className="gap-1 text-xs">
                {label}
                <button
                  onClick={() =>
                    void putLabels(labels.filter((entry) => entry !== label))
                  }
                  className="hover:text-destructive max-sm:-m-2 max-sm:inline-flex max-sm:size-10 max-sm:items-center max-sm:justify-center"
                >
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            ))}
          </div>
        ) : null}
        <div className="flex gap-1">
          <Input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={t("inbox.labels.placeholder")}
            className="h-8 text-xs max-sm:h-10 max-sm:text-base"
            onKeyDown={(event) => {
              if (event.key === "Enter") addLabel();
            }}
          />
          <Button
            size="sm"
            variant="secondary"
            className="h-8 px-2 max-sm:h-10"
            disabled={!draft.trim()}
            onClick={addLabel}
          >
            <Plus className="h-3 w-3" />
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

type AssignmentActivityPayload = {
  kind: "conversation_assignment";
  activityType:
    | "assignment_claimed"
    | "assignment_released"
    | "assignment_assigned"
    | "assignment_handed_over"
    | "assignment_unassigned";
  toDisplayName: string | null;
  toMemberId: string | null;
};

const ASSIGNMENT_ACTIVITY_KEYS = {
  assignment_claimed: "inbox.assignmentActivity.claimed",
  assignment_released: "inbox.assignmentActivity.released",
  assignment_assigned: "inbox.assignmentActivity.assigned",
  assignment_handed_over: "inbox.assignmentActivity.handedOver",
  assignment_unassigned: "inbox.assignmentActivity.unassigned",
} as const;

function assignmentActivityText(
  body: string,
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  let payload: AssignmentActivityPayload;
  try {
    payload = JSON.parse(body) as AssignmentActivityPayload;
  } catch {
    return body;
  }
  if (payload.kind !== "conversation_assignment") return body;
  const key = ASSIGNMENT_ACTIVITY_KEYS[payload.activityType];
  if (!key) return body;
  const target =
    payload.toDisplayName ??
    (payload.toMemberId ? shortMemberId(payload.toMemberId) : "");
  return t(key, { target });
}

export function ActivityMessage({
  body,
  timestamp,
}: {
  body: string;
  timestamp: number;
}) {
  const { locale, t } = useI18n();
  return (
    <div className="flex justify-center py-1">
      <div className="flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground">
        <span>{assignmentActivityText(body, t)}</span>
        <span className="opacity-60">
          {new Date(timestamp).toLocaleTimeString(
            intlLocale(locale),
            { hour: "2-digit", minute: "2-digit", ...DZ_CLOCK },
          )}
        </span>
      </div>
    </div>
  );
}

export function ConversationControls({
  conversationId,
  initial,
  canUpdate,
  onUpdated,
}: {
  conversationId: string;
  initial: Partial<ConversationWorkflowState>;
  canUpdate: boolean;
  onUpdated?: () => void;
}) {
  const labelsKey = (initial.labels ?? []).join("\u001f");
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {canUpdate ? (
        <>
          <StatusControl
            key={`status:${conversationId}:${initial.status ?? "open"}`}
            conversationId={conversationId}
            initialStatus={initial.status ?? "open"}
            onUpdated={onUpdated}
          />
          <PriorityControl
            key={`priority:${conversationId}:${initial.priority ?? "none"}`}
            conversationId={conversationId}
            initialPriority={initial.priority ?? null}
            onUpdated={onUpdated}
          />
        </>
      ) : null}
      <AssigneeControl
        key={`assignee:${conversationId}:${initial.assignmentVersion ?? 0}:${initial.assigneeId ?? "none"}`}
        conversationId={conversationId}
        initialAssignee={initial.assigneeId ?? null}
        initialVersion={initial.assignmentVersion ?? 0}
        onUpdated={onUpdated}
      />
      {canUpdate ? (
        <LabelsControl
          key={`labels:${conversationId}:${labelsKey}`}
          conversationId={conversationId}
          initialLabels={initial.labels ?? null}
          onUpdated={onUpdated}
        />
      ) : null}
    </div>
  );
}
