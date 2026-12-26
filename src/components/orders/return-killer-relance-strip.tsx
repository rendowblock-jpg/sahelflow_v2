"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronDown, ExternalLink, MessageCircle } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/lib/i18n";
import { formatDZD } from "@/lib/utils";

interface RelanceItem {
  deliveryId: string;
  orderId: string;
  orderNumber: string;
  trackingNumber: string | null;
  provider: string;
  status: string;
  customerName: string;
  customerPhone: string;
  wilaya: string;
  totalPrice: number;
  hoursInState: number;
  reason: "stopdesk_waiting" | "failed_attempt";
}

function buildWhatsappRelanceUrl(item: RelanceItem, locale: Locale): string {
  const digits = item.customerPhone.replace(/\D/g, "");
  const intl = digits.startsWith("0") ? `213${digits.slice(1)}` : digits.startsWith("213") ? digits : `213${digits}`;
  const text =
    locale === "fr"
      ? item.reason === "stopdesk_waiting"
        ? `Bonjour ${item.customerName}, votre colis (${item.trackingNumber || item.orderNumber}) vous attend au bureau ${item.provider.toUpperCase()} (${item.wilaya}). Merci de le récupérer avant retour.`
        : `Bonjour ${item.customerName}, le livreur ${item.provider.toUpperCase()} n'a pas pu vous joindre pour votre commande ${item.orderNumber}. Quel créneau vous convient ?`
      : item.reason === "stopdesk_waiting"
        ? `السلام عليكم ${item.customerName}، طردك رقم (${item.trackingNumber || item.orderNumber}) ينتظرك في مكتب ${item.provider.toUpperCase()} بولاية ${item.wilaya}. يرجى استلامه قبل إرجاعه.`
        : `السلام عليكم ${item.customerName}، حاول موزع ${item.provider.toUpperCase()} الاتصال بك بخصوص طلبيتك (${item.orderNumber}). متى يناسبك استلام الطرد؟`;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}

/**
 * Calm, zero-noise Return-Killer follow-up strip for the Confirmation Queue.
 * Renders nothing when there are 0 urgent parcels at risk of return.
 */
export function ReturnKillerRelanceStrip({ locale }: { locale: Locale }) {
  const isAr = locale === "ar";
  const isFr = locale === "fr";
  const ui = (ar: string, fr: string, en: string) => (isAr ? ar : isFr ? fr : en);

  const [items, setItems] = useState<RelanceItem[]>([]);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/automations/return-killers", { cache: "no-store" });
      if (!res.ok) return;
      const body = (await res.json()) as { relanceQueue?: RelanceItem[] };
      setItems(body.relanceQueue ?? []);
    } catch {
      // Quiet non-blocking enhancement
    }
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(id);
  }, [load]);

  if (items.length === 0) return null;

  const stopDeskCount = items.filter((i) => i.reason === "stopdesk_waiting").length;
  const failedCount = items.filter((i) => i.reason === "failed_attempt").length;

  return (
    <details className="group rounded-surface border border-warning/35 bg-warning-soft/50">
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm select-none">
        <span className="flex items-center gap-2 font-medium text-foreground">
          <AlertTriangle className="size-4 shrink-0 text-warning-ink" aria-hidden="true" />
          <span>
            {ui(
              `${items.length} طرود معرضة للروتور تحتاج متابعة سريعة`,
              `${items.length} colis à risque de retour à relancer`,
              `${items.length} parcels at risk of return need quick follow-up`,
            )}
          </span>
          {stopDeskCount > 0 ? (
            <Badge variant="warning" className="text-xs">
              {ui(`مكتب +36سا: ${stopDeskCount}`, `Stop-Desk +36h : ${stopDeskCount}`, `Stop-Desk +36h: ${stopDeskCount}`)}
            </Badge>
          ) : null}
          {failedCount > 0 ? (
            <Badge variant="destructive" className="text-xs">
              {ui(`محاولة فاشلة: ${failedCount}`, `Échec livraison : ${failedCount}`, `Failed attempt: ${failedCount}`)}
            </Badge>
          ) : null}
        </span>
        <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
          {ui("عرض قائمة المتابعة", "Voir la liste", "View follow-ups")}
          <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
        </span>
      </summary>
      <div className="divide-y divide-border/60 border-t border-warning/25 bg-card/85">
        {items.slice(0, 12).map((item) => (
          <div key={item.deliveryId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/orders/${item.orderId}`} className="font-semibold text-foreground hover:underline">
                  {item.orderNumber}
                </Link>
                <span className="text-foreground">{item.customerName}</span>
                <span className="text-muted-foreground">{item.wilaya}</span>
                <span className="font-medium tabular-nums">{formatDZD(item.totalPrice, locale)}</span>
              </div>
              <p className="text-muted-foreground">
                {item.reason === "stopdesk_waiting"
                  ? ui(
                      `ينتظر في مكتب ${item.provider.toUpperCase()} منذ ${item.hoursInState} ساعة`,
                      `En attente Stop-Desk (${item.provider.toUpperCase()}) depuis ${item.hoursInState}h`,
                      `Waiting at ${item.provider.toUpperCase()} Stop-Desk for ${item.hoursInState}h`,
                    )
                  : ui(
                      `محاولة توصيل فاشلة عبر ${item.provider.toUpperCase()}`,
                      `Tentative échouée via ${item.provider.toUpperCase()}`,
                      `Failed delivery attempt via ${item.provider.toUpperCase()}`,
                    )}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <Button size="sm" variant="outline" asChild className="h-7 gap-1 text-xs">
                <a
                  href={buildWhatsappRelanceUrl(item, locale)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle className="size-3.5 text-success" aria-hidden="true" />
                  {ui("متابعة واتساب", "Relancer WhatsApp", "WhatsApp Relance")}
                </a>
              </Button>
              <Button size="sm" variant="ghost" asChild className="h-7 px-2 text-xs">
                <Link href={`/orders/${item.orderId}`} aria-label={item.orderNumber}>
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </div>
        ))}
      </div>
    </details>
  );
}
