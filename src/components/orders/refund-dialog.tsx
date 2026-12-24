"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { DollarSign, Loader2 } from "lucide-react";
import { useI18n } from "@/hooks/use-i18n";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { mutatePrefix } from "@/lib/swr/mutate";
import { formatDZD } from "@/lib/utils";

interface RefundDialogProps {
  orderId: string;
  orderNumber: string;
  maxAmount: number;
  /** Already-refunded total (to show remaining). */
  alreadyRefunded?: number;
}

export function RefundDialog({ orderId, orderNumber, maxAmount, alreadyRefunded = 0 }: RefundDialogProps) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(maxAmount - alreadyRefunded));
  const [method, setMethod] = useState("cash");
  const [reason, setReason] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  const mutation = useApiMutation({
    successMessage: t("refund.success"),
    onSuccess: async () => {
      await mutatePrefix("/api/orders");
      router.refresh();
      setOpen(false);
      setAmount(String(maxAmount - alreadyRefunded));
      setReason("");
      setIdempotencyKey(crypto.randomUUID());
    },
  });

  const refundAmount = parseInt(amount) || 0;
  const remaining = maxAmount - alreadyRefunded;
  const isValid = refundAmount > 0 && refundAmount <= remaining;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setIdempotencyKey(crypto.randomUUID());
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <DollarSign className="h-4 w-4 me-1.5" />
          {t("refund.title")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <DollarSign className="h-5 w-5" />
            {t("refund.title")} — {orderNumber}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="rounded-surface bg-muted p-3 text-sm space-y-1">
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t("refund.orderTotal")}</span>
              <span className="font-medium">{formatDZD(maxAmount, locale)}</span>
            </div>
            {alreadyRefunded > 0 && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("refund.alreadyRefunded")}</span>
                <span className="font-medium text-warning">{formatDZD(alreadyRefunded, locale)}</span>
              </div>
            )}
            <div className="flex justify-between border-t pt-1">
              <span className="text-muted-foreground">{t("refund.refundableRemaining")}</span>
              <span className="font-bold">{formatDZD(remaining, locale)}</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`refund-amount-${orderId}`}>{t("refund.amount")}</Label>
            <div className="relative">
              <Input
                id={`refund-amount-${orderId}`}
                type="number"
                min="1"
                max={remaining}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="pe-12 tabular-nums"
              />
              <span className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-xs font-medium text-muted-foreground">
                DA
              </span>
            </div>
            {!isValid && refundAmount > 0 && (
              <p className="text-xs text-destructive">{t("refund.exceedsRemaining")}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`refund-method-${orderId}`}>{t("refund.method")}</Label>
            <Select value={method} onValueChange={setMethod}>
              <SelectTrigger id={`refund-method-${orderId}`} className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="cash">{t("refund.method.cash")}</SelectItem>
                <SelectItem value="credit">{t("refund.method.credit")}</SelectItem>
                <SelectItem value="bank">{t("refund.method.bank")}</SelectItem>
                <SelectItem value="courier_deduction">{t("refund.method.courier")}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`refund-reason-${orderId}`}>{t("refund.reason")}</Label>
            <Input
              id={`refund-reason-${orderId}`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("refund.reason")}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            {t("common.cancel")}
          </Button>
          <Button
            disabled={!isValid || mutation.isSubmitting}
            onClick={() =>
              mutation.submit(`/api/orders/${orderId}/refund`, {
                method: "POST",
                body: JSON.stringify({
                  amount: refundAmount,
                  method,
                  reason: reason || undefined,
                  idempotencyKey,
                }),
              })
            }
          >
            {mutation.isSubmitting ? (
              <><Loader2 className="h-4 w-4 me-1.5 animate-spin" />{t("common.processing")}</>
            ) : (
              t("refund.title")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
