"use client";

import { useState } from "react";
import { Eye, EyeOff, Lock } from "lucide-react";

import { Input } from "@/components/ui/input";
import { useI18n } from "@/hooks/use-i18n";
import { cn } from "@/lib/utils";

type PinInputProps = Omit<React.ComponentProps<typeof Input>, "type">;

/** Numeric secret entry with a reveal toggle; used by every entry surface. */
export function PinInput({ className, disabled, ...props }: PinInputProps) {
  const { t } = useI18n();
  const [revealed, setRevealed] = useState(false);
  return (
    <div className="relative">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 start-0 flex w-10 items-center justify-center text-muted-foreground/75"
      >
        <Lock className="size-4" />
      </span>
      <Input
        {...props}
        type={revealed ? "text" : "password"}
        inputMode="numeric"
        dir="ltr"
        disabled={disabled}
        className={cn(
          "h-11 bg-surface-1/80 pe-11 ps-10 text-start font-mono text-base font-medium tracking-[0.35em] tabular-nums transition-colors placeholder:font-sans placeholder:tracking-normal focus-visible:border-primary/60",
          className,
        )}
      />
      <button
        type="button"
        onClick={() => setRevealed((value) => !value)}
        disabled={disabled}
        aria-label={revealed ? t("auth.hidePin") : t("auth.showPin")}
        aria-pressed={revealed}
        className="absolute inset-y-0 end-0 flex w-10 items-center justify-center rounded-control text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      >
        {revealed ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
      </button>
    </div>
  );
}
