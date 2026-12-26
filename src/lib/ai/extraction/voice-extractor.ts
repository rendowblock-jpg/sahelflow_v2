/**
 * Darija / Arabic / French Voice-Note (Vocal) → Structured COD Order Extractor.
 *
 * Pipeline:
 *  1. Validates audio size (<= 15 MB) and allowed MIME type (WhatsApp OGG/Opus,
 *     M4A, MP3, WAV, WebM).
 *  2. Transcribes using the seller's BYOK Groq Whisper (`whisper-large-v3-turbo`)
 *     with an Algerian Darija + French + Arabic COD vocabulary prompt hint.
 *  3. Pipes the transcript directly into SahelFlow's `extractOrder()` router
 *     (offline Darija/Arabizi regex + catalog matcher → AI fallback), returning
 *     both the readable transcript and a ready-to-confirm structured COD order.
 */
import "server-only";

import { extractOrder, type SmartRouterOptions } from "./smart-router";
import type { ExtractionCatalogEntry, ExtractionResult } from "./types";

export const GROQ_WHISPER_URL =
  "https://api.groq.com/openai/v1/audio/transcriptions";
export const GROQ_WHISPER_MODEL = "whisper-large-v3-turbo";

export const MAX_VOICE_BYTES = 15 * 1024 * 1024; // 15 MB

export const SAFE_VOICE_MIME_TYPES = new Set([
  "audio/ogg",
  "audio/opus",
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/wav",
  "audio/x-wav",
  "audio/webm",
]);

const DARIJA_WHISPER_PROMPT =
  "طلبية توصيل في الجزائر بالدارجة الجزائرية والعربية والفرنسية. " +
  "الاسم، رقم الهاتف 05 أو 06 أو 07، الولاية (الجزائر، وهران، قسنطينة، سطيف، بجاية، عنابة، تلمسان، البليدة...)، " +
  "البلدية، مكتب التوصيل Stop Desk أو للمنزل، الكمية والمنتج.";

export interface VoiceOrderExtractionInput {
  bytes: Uint8Array;
  mimeType: string;
  fileName?: string;
  customerPhone?: string;
  customerName?: string;
  catalog?: ExtractionCatalogEntry[];
}

export interface VoiceOrderExtractionResult {
  ok: boolean;
  transcript: string;
  model: string;
  extraction: ExtractionResult | null;
  errorCode?: string;
  error?: string;
}

function extensionForMime(mimeType: string): string {
  const clean = mimeType.toLowerCase().split(";")[0]?.trim() ?? "";
  switch (clean) {
    case "audio/ogg":
    case "audio/opus":
      return "ogg";
    case "audio/mp4":
    case "audio/m4a":
    case "audio/x-m4a":
      return "m4a";
    case "audio/mpeg":
    case "audio/mp3":
      return "mp3";
    case "audio/wav":
    case "audio/x-wav":
      return "wav";
    case "audio/webm":
      return "webm";
    default:
      return "ogg";
  }
}

export async function transcribeVoiceWithGroq(
  input: Pick<VoiceOrderExtractionInput, "bytes" | "mimeType" | "fileName">,
  groqApiKey: string,
  timeoutMs = 25_000,
): Promise<{ ok: true; text: string } | { ok: false; code: string; error: string }> {
  const cleanMime = input.mimeType.toLowerCase().split(";")[0]?.trim() ?? "";
  if (!groqApiKey.trim()) {
    return {
      ok: false,
      code: "GROQ_KEY_MISSING",
      error: "Groq API key is required for Darija voice-note transcription.",
    };
  }
  if (!SAFE_VOICE_MIME_TYPES.has(cleanMime)) {
    return {
      ok: false,
      code: "VOICE_TYPE_UNSUPPORTED",
      error: `Unsupported audio format: ${cleanMime || "unknown"}`,
    };
  }
  if (input.bytes.byteLength === 0 || input.bytes.byteLength > MAX_VOICE_BYTES) {
    return {
      ok: false,
      code: "VOICE_SIZE_INVALID",
      error: "Audio file is empty or exceeds the 15 MB limit.",
    };
  }

  const ext = extensionForMime(cleanMime);
  const fileName = input.fileName?.trim() || `voice-note.${ext}`;
  const form = new FormData();
  const blob = new Blob([Uint8Array.from(input.bytes)], { type: cleanMime });
  form.append("file", blob, fileName);
  form.append("model", GROQ_WHISPER_MODEL);
  form.append("prompt", DARIJA_WHISPER_PROMPT);
  form.append("response_format", "json");
  form.append("temperature", "0");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(GROQ_WHISPER_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${groqApiKey.trim()}`,
      },
      body: form,
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as {
      text?: string;
      error?: { message?: string };
    };
    if (!res.ok) {
      return {
        ok: false,
        code: res.status === 429 ? "GROQ_QUOTA_EXHAUSTED" : "GROQ_STT_FAILED",
        error: body.error?.message || `Groq Whisper returned HTTP ${res.status}.`,
      };
    }
    const transcript = (body.text ?? "").trim();
    if (!transcript) {
      return {
        ok: false,
        code: "VOICE_EMPTY_TRANSCRIPT",
        error: "No speech detected in the voice note.",
      };
    }
    return { ok: true, text: transcript };
  } catch (error) {
    return {
      ok: false,
      code: "GROQ_STT_UNAVAILABLE",
      error: error instanceof Error ? error.message : "Groq Whisper request failed.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function extractOrderFromVoiceNote(
  input: VoiceOrderExtractionInput,
  options: SmartRouterOptions,
): Promise<VoiceOrderExtractionResult> {
  const stt = await transcribeVoiceWithGroq(
    input,
    options.groqApiKey ?? "",
    options.timeoutMs ?? 25_000,
  );
  if (!stt.ok) {
    return {
      ok: false,
      transcript: "",
      model: GROQ_WHISPER_MODEL,
      extraction: null,
      errorCode: stt.code,
      error: stt.error,
    };
  }

  const extraction = await extractOrder(
    {
      body: stt.text,
      channel: "whatsapp",
      knownPhone: input.customerPhone,
      catalog: input.catalog,
    },
    options,
  );

  return {
    ok: true,
    transcript: stt.text,
    model: GROQ_WHISPER_MODEL,
    extraction,
  };
}
