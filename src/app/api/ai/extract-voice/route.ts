import { NextRequest, NextResponse } from "next/server";

import { withErrorHandler } from "@/lib/api/with-error-handler";
import { requireAuth } from "@/lib/auth/server";
import { db, shopContext } from "@/lib/db";
import { getSecret } from "@/lib/secrets";
import { GROQ_API_KEY_SECRET } from "@/lib/ai/providers/groq/catalog";
import { getBool, getSetting, SETTING_KEYS } from "@/lib/settings";
import {
  extractOrderFromVoiceNote,
  MAX_VOICE_BYTES,
  SAFE_VOICE_MIME_TYPES,
} from "@/lib/ai/extraction/voice-extractor";
import { listExtractionCatalog } from "@/lib/orders/canonical-named-items";
import {
  AI_PROVIDER_ORDER_SETTING,
  parseProviderOrderSetting,
  providerOrderFor,
} from "@/lib/ai/providers/provider-order";

export const dynamic = "force-dynamic";

/**
 * POST /api/ai/extract-voice
 *
 * Accepts a WhatsApp voice note (multipart/form-data field `audio`) and runs:
 *   Groq Whisper (`whisper-large-v3-turbo`) Darija/AR/FR transcription
 *   → SahelFlow offline + AI order extraction against the seller's live catalog.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  await requireAuth(["ai.use", "customers.contact.read"]);
  const context = { prisma: db, shop: shopContext };

  const consent = await getBool(context, SETTING_KEYS.geminiConsentAccepted, false);
  if (!consent) {
    return NextResponse.json(
      {
        ok: false,
        errorCode: "AI_CONSENT_REQUIRED",
        error: "Enable AI processing consent in Settings → AI before transcribing voice notes.",
      },
      { status: 403 },
    );
  }

  const formData = await req.formData();
  const audio = formData.get("audio");
  const customerPhone = String(formData.get("customerPhone") ?? "").trim() || undefined;
  const customerName = String(formData.get("customerName") ?? "").trim() || undefined;

  if (!(audio instanceof File)) {
    return NextResponse.json(
      { ok: false, error: "Audio file field 'audio' is required." },
      { status: 400 },
    );
  }
  const cleanMime = audio.type.toLowerCase().split(";")[0]?.trim() || "audio/ogg";
  if (!SAFE_VOICE_MIME_TYPES.has(cleanMime)) {
    return NextResponse.json(
      { ok: false, error: `Unsupported audio type: ${cleanMime}` },
      { status: 400 },
    );
  }
  if (audio.size === 0 || audio.size > MAX_VOICE_BYTES) {
    return NextResponse.json(
      { ok: false, error: "Audio file must be between 1 byte and 15 MB." },
      { status: 400 },
    );
  }

  const [groqApiKey, geminiApiKey, storedOrder, catalog, buffer] =
    await Promise.all([
      getSecret(context, GROQ_API_KEY_SECRET),
      getSecret(context, "gemini_api_key"),
      getSetting(context, AI_PROVIDER_ORDER_SETTING).catch(() => null),
      listExtractionCatalog({ prisma: db }),
      audio.arrayBuffer(),
    ]);

  const providerOrder = providerOrderFor(parseProviderOrderSetting(storedOrder));

  const result = await extractOrderFromVoiceNote(
    {
      bytes: new Uint8Array(buffer),
      mimeType: cleanMime,
      fileName: audio.name,
      customerPhone,
      customerName,
      catalog: catalog.map((entry) => ({ name: entry.name })),
    },
    {
      groqApiKey: groqApiKey ?? undefined,
      geminiApiKey: geminiApiKey ?? undefined,
      providerOrder,
    },
  );

  return NextResponse.json(result, { status: result.ok ? 200 : 422 });
}, "POST /api/ai/extract-voice");
