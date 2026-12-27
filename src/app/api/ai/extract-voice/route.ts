import { NextRequest, NextResponse } from "next/server";

import { withErrorHandler } from "@/lib/api/with-error-handler";
import { getCurrentUserKey, requireAuth } from "@/lib/auth/server";
import { checkRateLimit } from "@/lib/ai/rate-limit";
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
const MAX_VOICE_MULTIPART_BYTES = MAX_VOICE_BYTES + 256 * 1024;

function matchesAudioMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  // OGG ("OggS")
  if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) return true;
  // WAV ("RIFF....WAVE")
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45
  ) return true;
  // MP3 ("ID3" or MPEG frame sync 0xFF 0xE0..0xFF)
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return true;
  if (bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0) return true;
  // MP4 / M4A ("....ftyp")
  if (
    bytes.length >= 8 &&
    bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70
  ) return true;
  // WebM / EBML (0x1A 0x45 0xDF 0xA3)
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return true;
  // FLAC ("fLaC")
  if (bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43) return true;
  return false;
}

function sanitizeVoiceFileName(raw: string | undefined, mimeType: string): string {
  const extFromMime =
    mimeType === "audio/mpeg" || mimeType === "audio/mp3"
      ? "mp3"
      : mimeType === "audio/wav" || mimeType === "audio/x-wav"
        ? "wav"
        : mimeType === "audio/mp4" || mimeType === "audio/m4a" || mimeType === "audio/aac"
          ? "m4a"
          : mimeType === "audio/webm"
            ? "webm"
            : "ogg";
  const base = (raw ?? "voice-note")
    .split(/[\\/]/)
    .pop()
    ?.replace(/[^A-Za-z0-9._-]/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 80);
  if (!base) return `voice-note.${extFromMime}`;
  return /\.(ogg|opus|mp3|wav|m4a|mp4|webm|aac|flac)$/i.test(base)
    ? base
    : `${base}.${extFromMime}`;
}

export const POST = withErrorHandler(async (req: NextRequest) => {
  await requireAuth(["ai.use", "customers.contact.read"]);
  const userKey = await getCurrentUserKey();
  const rate = checkRateLimit("extraction-voice", userKey);
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, error: rate.reason ?? "Rate limit exceeded" },
      {
        status: 429,
        headers: rate.retryAfterMs
          ? { "Retry-After": String(Math.ceil(rate.retryAfterMs / 1000)) }
          : undefined,
      },
    );
  }
  const declaredLength = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_VOICE_MULTIPART_BYTES) {
    return NextResponse.json(
      { ok: false, error: "Audio upload payload exceeds maximum allowed size." },
      { status: 413 },
    );
  }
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

  const bytes = new Uint8Array(buffer);
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_VOICE_BYTES) {
    return NextResponse.json(
      { ok: false, error: "Audio file must be between 1 byte and 15 MB." },
      { status: 413 },
    );
  }
  if (!matchesAudioMagicBytes(bytes)) {
    return NextResponse.json(
      { ok: false, error: "Uploaded file bytes do not match a supported audio container." },
      { status: 400 },
    );
  }
  const providerOrder = providerOrderFor(parseProviderOrderSetting(storedOrder));

  const result = await extractOrderFromVoiceNote(
    {
      bytes,
      mimeType: cleanMime,
      fileName: sanitizeVoiceFileName(audio.name, cleanMime),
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
