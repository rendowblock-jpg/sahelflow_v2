"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Check, ChevronDown, Loader2 } from "lucide-react";

import { useI18n } from "@/hooks/use-i18n";
import { translateServerError } from "@/lib/i18n/translate-server-error";
import { mutatePrefix } from "@/lib/swr/mutate";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

type ReturnStatus = "requested" | "approved" | "rejected" | "completed";

const STATUS_STYLES: Record<string, { i18nKey: string; dot: string; bg: string; text: string; border: string }> = {
  requested: { i18nKey: "returns.status.requested", dot: "bg-warning", bg: "bg-warning-soft", text: "text-warning-ink", border: "border-warning/25" },
  approved: { i18nKey: "returns.status.approved", dot: "bg-primary", bg: "bg-primary-soft", text: "text-primary-ink", border: "border-primary/25" },
  rejected: { i18nKey: "returns.status.rejected", dot: "bg-destructive", bg: "bg-destructive-soft", text: "text-destructive-ink", border: "border-destructive/25" },
  refused: { i18nKey: "returns.status.rejected", dot: "bg-destructive", bg: "bg-destructive-soft", text: "text-destructive-ink", border: "border-destructive/25" },
  completed: { i18nKey: "returns.status.completed", dot: "bg-success", bg: "bg-success-soft", text: "text-success-ink", border: "border-success/25" },
  processed: { i18nKey: "returns.status.completed", dot: "bg-success", bg: "bg-success-soft", text: "text-success-ink", border: "border-success/25" },
};
const FALLBACK_STYLE = {
  i18nKey: "returns.status.requested",
  dot: "bg-muted-foreground",
  bg: "bg-muted",
  text: "text-muted-foreground",
  border: "border-border/80",
};
const ALLOWED_TRANSITIONS: Record<string, ReturnStatus[]> = {
  requested: ["approved", "rejected"],
  approved: ["completed", "rejected"],
  rejected: [],
  completed: [],
};

interface ReturnStatusBadgeProps {
  returnId: string;
  status: ReturnStatus | string;
  size?: "default" | "sm";
  disabled?: boolean;
}

/** Return status remains authoritative until the transition commits. */
export function ReturnStatusBadge({
  returnId,
  status,
  size = "default",
  disabled = false,
}: ReturnStatusBadgeProps) {
  const router = useRouter();
  const { t } = useI18n();
  const [isPending, startTransition] = useTransition();
  const style = STATUS_STYLES[status] ?? FALLBACK_STYLE;
  const allowed = ALLOWED_TRANSITIONS[status] ?? [];
  const hasTransitions = allowed.length > 0;

  async function handleChange(newStatus: ReturnStatus) {
    if (newStatus === status || disabled || isPending) return;
    startTransition(async () => {
      try {
        const response = await fetch(`/api/returns/${returnId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: newStatus }),
        });
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.error ?? t("returns.updateFailed"));
        }
        toast.success(t("returns.statusUpdated"));
        await mutatePrefix("/api/returns");
        router.refresh();
      } catch (error) {
        toast.error(
          translateServerError(
            error instanceof Error ? error.message : "",
            t,
            t("returns.updateFailed"),
          ),
        );
      }
    });
  }

  if (disabled || !hasTransitions) {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-control border px-2 py-0.5 text-xs font-medium cursor-default",
          style.bg,
          style.text,
          style.border,
          size === "sm" && "px-1.5 py-0 text-xs",
        )}
      >
        <span className={cn("size-1.5 rounded-full", style.dot)} aria-hidden="true" />
        {t(style.i18nKey)}
      </span>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={isPending}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-control border px-2 py-0.5 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
            style.bg,
            style.text,
            style.border,
            size === "sm" && "px-1.5 py-0 text-xs",
            isPending ? "cursor-wait opacity-80" : "cursor-pointer hover:brightness-95 dark:hover:brightness-110",
          )}
        >
          {isPending ? (
            <Loader2 className="size-3 animate-spin" aria-hidden="true" />
          ) : (
            <span className={cn("size-1.5 rounded-full", style.dot)} aria-hidden="true" />
          )}
          {t(style.i18nKey)}
          {hasTransitions && !disabled && !isPending ? <ChevronDown className="size-3 opacity-60" aria-hidden="true" /> : null}
        </button>
      </DropdownMenuTrigger>
      {hasTransitions && !disabled ? (
        <DropdownMenuContent align="start">
          <DropdownMenuLabel>{t("returns.changeStatus")}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {allowed.map((candidate) => {
            const candidateStyle = STATUS_STYLES[candidate] ?? FALLBACK_STYLE;
            return (
              <DropdownMenuItem
                key={candidate}
                onClick={() => handleChange(candidate)}
                className="gap-2"
              >
                <span className={cn("size-1.5 rounded-full", candidateStyle.dot)} aria-hidden="true" />
                <span className="flex-1">{t(candidateStyle.i18nKey)}</span>
                {candidate === status ? <Check className="size-3 opacity-60" aria-hidden="true" /> : null}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      ) : null}
    </DropdownMenu>
  );
}
