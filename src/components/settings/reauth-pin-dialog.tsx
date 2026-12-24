"use client";

import { useState, type FormEvent } from "react";
import { Loader2, ShieldCheck } from "lucide-react";

import { PinInput } from "@/components/auth/pin-input";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useI18n } from "@/hooks/use-i18n";

export interface ReauthPinDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  description?: string;
  confirmLabel?: string;
  error?: string | null;
  submitting?: boolean;
  onConfirm: (pin: string) => Promise<void> | void;
}

/**
 * Shared owner PIN re-authentication modal used across sensitive Settings
 * operations (Security, Team, Delivery, AI keys, Backup/Restore, Danger Zone).
 */
export function ReauthPinDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  error,
  submitting = false,
  onConfirm,
}: ReauthPinDialogProps) {
  const { t } = useI18n();
  const [pin, setPin] = useState("");
  const [localSubmitting, setLocalSubmitting] = useState(false);
  const busy = submitting || localSubmitting;

  const handleOpenChange = (next: boolean) => {
    if (!next && !busy) {
      setPin("");
    }
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!pin.trim() || busy) return;
    setLocalSubmitting(true);
    try {
      await onConfirm(pin.trim());
    } finally {
      setLocalSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
            {title ?? t("settings.security.reauthTitle")}
          </DialogTitle>
          <DialogDescription>
            {description ?? t("settings.security.reauthDesc")}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="reauth-pin-dialog-input">
              {t("auth.pinLabel")}
            </Label>
            <PinInput
              id="reauth-pin-dialog-input"
              value={pin}
              onChange={(event) => setPin(event.target.value)}
              placeholder="••••••••"
              autoFocus
              disabled={busy}
              aria-invalid={Boolean(error)}
            />
            {error ? (
              <p className="text-caption text-destructive-ink" role="alert">
                {error}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => handleOpenChange(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={busy || !pin.trim()}>
              {busy ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : null}
              {confirmLabel ?? t("common.confirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
