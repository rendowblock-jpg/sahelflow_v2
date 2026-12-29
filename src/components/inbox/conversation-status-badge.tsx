"use client";

import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { Circle, Clock, CheckCircle2, BellOff } from "lucide-react";
import { useI18n } from "@/hooks/use-i18n";

const STATUS_CONFIG = {
  open: { icon: Circle, className: "bg-info-soft text-info-ink border-info/20" },
  pending: { icon: Clock, className: "bg-warning-soft text-warning-ink border-warning/25" },
  resolved: { icon: CheckCircle2, className: "bg-success-soft text-success-ink border-success/20" },
  snoozed: { icon: BellOff, className: "bg-muted text-muted-foreground border-border/80" },
} as const;

export function ConversationStatusBadge({ status, trailing }: { status: string; trailing?: ReactNode }) {
  const { t } = useI18n();
  const config = STATUS_CONFIG[status as keyof typeof STATUS_CONFIG] ?? STATUS_CONFIG.open;
  const Icon = config.icon;
  const labelKey = `inbox.convStatus.${status}`;
  const fallback = status.charAt(0).toUpperCase() + status.slice(1);
  return (
    <Badge variant="outline" className={cn("inline-flex items-center gap-1.5", config.className)}>
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      <span>{t(labelKey) || fallback}</span>
      {trailing}
    </Badge>
  );
}
