"use client";

import { useState } from "react";
import { Check, Copy, Loader2, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { Locale } from "@/lib/i18n";

interface ExtractedVoicePayload {
  ok: boolean;
  transcript?: string;
  extraction?: {
    order?: {
      customerName?: string;
      phone?: string;
      wilaya?: string;
      commune?: string;
      address?: string;
      items?: Array<{ productName: string; quantity: number }>;
    } | null;
    partial?: {
      customerName?: string;
      phone?: string;
      wilaya?: string;
      commune?: string;
    };
  } | null;
  error?: string;
}

interface VoiceNoteExtractActionProps {
  audioUrl: string;
  fileName?: string | null;
  locale: Locale;
}

/**
 * 1-click Darija / Arabic / French Vocal → Order extraction directly under an
 * Inbox voice note. Quiet single button until clicked; never adds noise to
 * normal messages.
 */
export function VoiceNoteExtractAction({
  audioUrl,
  fileName,
  locale,
}: VoiceNoteExtractActionProps) {
  const isAr = locale === "ar";
  const isFr = locale === "fr";
  const ui = (ar: string, fr: string, en: string) => (isAr ? ar : isFr ? fr : en);

  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ExtractedVoicePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function handleExtract() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const audioRes = await fetch(audioUrl, { cache: "no-store" });
      if (!audioRes.ok) {
        throw new Error(
          ui("تعذر قراءة الملف الصوتي", "Impossible de lire l'audio", "Could not load voice note"),
        );
      }
      const blob = await audioRes.blob();
      const mimeType = blob.type || "audio/ogg";
      const file = new File([blob], fileName || "voice-note.ogg", { type: mimeType });
      const form = new FormData();
      form.append("audio", file);

      const res = await fetch("/api/ai/extract-voice", {
        method: "POST",
        body: form,
      });
      const body = (await res.json().catch(() => ({}))) as ExtractedVoicePayload;
      if (!res.ok || !body.ok) {
        setError(
          body.error ||
            ui(
              "تأكد من تفعيل الذكاء الاصطناعي وإضافة مفتاح Groq المجاني من الإعدادات",
              "Activez l'IA et ajoutez votre clé gratuite Groq dans Paramètres",
              "Enable AI consent and add your free Groq key in Settings → AI",
            ),
        );
        return;
      }
      setResult(body);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : ui("فشل استخراج الطلبية", "Échec de l'extraction", "Voice extraction failed"),
      );
    } finally {
      setBusy(false);
    }
  }

  const order = result?.extraction?.order ?? result?.extraction?.partial;

  async function copySummary() {
    if (!result?.transcript) return;
    const lines = [
      result.transcript,
      order?.customerName ? `${ui("العميل", "Client", "Customer")}: ${order.customerName}` : "",
      order?.phone ? `${ui("الهاتف", "Tél", "Phone")}: ${order.phone}` : "",
      order?.wilaya ? `${ui("الولاية", "Wilaya", "Wilaya")}: ${order.wilaya}` : "",
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  }

  return (
    <div className="space-y-2 pt-1">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() => void handleExtract()}
        className="h-7 gap-1.5 text-xs"
      >
        {busy ? (
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
        )}
        {busy
          ? ui("جاري فهم التسجيل الصوتي...", "Transcription Darija...", "Transcribing voice note...")
          : ui("استخراج طلبية من التسجيل", "Extraire commande (Vocal)", "Extract order from vocal")}
      </Button>

      {error ? (
        <p className="rounded-control bg-destructive-soft px-2.5 py-1.5 text-xs text-destructive-ink" role="alert">
          {error}
        </p>
      ) : null}

      {result?.transcript ? (
        <div className="space-y-2 rounded-control border border-primary/25 bg-card/90 p-2.5 text-xs">
          <p className="leading-5 text-foreground" dir="auto">
            {result.transcript}
          </p>
          {order ? (
            <div className="flex flex-wrap gap-x-3 gap-y-1 border-t border-border/60 pt-1.5 text-muted-foreground">
              {order.customerName ? (
                <span>
                  <strong className="text-foreground">{order.customerName}</strong>
                </span>
              ) : null}
              {order.phone ? (
                <span dir="ltr" className="font-mono text-foreground">
                  {order.phone}
                </span>
              ) : null}
              {order.wilaya ? <span>{order.wilaya}</span> : null}
              {"items" in order && Array.isArray(order.items) && order.items.length > 0 ? (
                <span className="text-foreground">
                  {order.items.map((i) => `${i.productName} ×${i.quantity}`).join(" · ")}
                </span>
              ) : null}
            </div>
          ) : null}
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-6 gap-1 px-2 text-xs"
              onClick={() => void copySummary()}
            >
              {copied ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
              {copied
                ? ui("تم النسخ", "Copié", "Copied")
                : ui("نسخ النص والبيانات", "Copier", "Copy")}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
