import { GeminiProviderError, requestGemini } from "@/lib/ai/gemini/provider";
import { loadGeminiRuntimePreferences } from "@/lib/ai/gemini/runtime-preferences";
import { db, shopContext } from "@/lib/db";
import {
  EXTRACTION_IMAGE_USER_PROMPT,
  EXTRACTION_SYSTEM_PROMPT,
} from "../prompts/extraction";
import {
  ExtractedOrderSchema,
  canonicalizeOrder,
  responseSchema,
  visibleGeminiText,
} from "./gemini-extractor";
import type { ExtractionImageInput, ExtractionResult } from "./types";

/**
 * Ledger AI-21 — visual extraction bridge for the agents composer.
 *
 * Sellers screenshot conversations when the customer's order details live in
 * an image (WhatsApp, Facebook, Instagram DMs). The extraction result type,
 * the bounded zod schema and the structured-JSON provider contract are shared
 * verbatim with the text extractor, so a screenshot extraction can never
 * produce a shape the rest of the pipeline has not already audited.
 *
 * Container truth: browser declarations never become authority — the image
 * bytes are authenticated by magic-number sniffing in the route before this
 * module is reached, and the provider receives the sniffed MIME type.
 */

/** Screenshot declarations the visual extractor accepts (same set the inbox
 *  image sender ships — JPEG/PNG/WebP are what WebView2 pickers produce). */
export const SAFE_EXTRACTION_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

/** Hard ceiling for one screenshot (WhatsApp screenshots sit far below it). */
export const MAX_EXTRACTION_IMAGE_BYTES = 10 * 1024 * 1024;

const fail = (code: string): ExtractionResult => ({
  order: null,
  method: "none",
  confidence: 0,
  isComplete: false,
  missingFields: [code],
});

export interface GeminiImageExtractorOptions {
  apiKey: string;
  timeoutMs?: number;
}

type GeminiImageResponse = {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string; thought?: boolean }> };
  }>;
};

export async function extractWithGeminiFromImage(
  input: ExtractionImageInput,
  options: GeminiImageExtractorOptions,
): Promise<ExtractionResult> {
  if (!options.apiKey) return fail("GEMINI_KEY_MISSING");
  if (!SAFE_EXTRACTION_IMAGE_TYPES.has(input.mimeType)) {
    return fail("EXTRACTION_IMAGE_TYPE_UNSUPPORTED");
  }
  if (
    input.bytes.byteLength === 0 ||
    input.bytes.byteLength > MAX_EXTRACTION_IMAGE_BYTES
  ) {
    return fail("EXTRACTION_IMAGE_TOO_LARGE");
  }
  try {
    const runtime = await loadGeminiRuntimePreferences({
      prisma: db,
      shop: shopContext,
    });
    const { response, model } = await requestGemini(options.apiKey, {
      timeoutMs: options.timeoutMs ?? 20_000,
      preferredModel: runtime.model,
      body: {
        systemInstruction: { parts: [{ text: EXTRACTION_SYSTEM_PROMPT }] },
        contents: [
          {
            role: "user",
            parts: [
              {
                inline_data: {
                  mime_type: input.mimeType,
                  data: Buffer.from(input.bytes).toString("base64"),
                },
              },
              { text: EXTRACTION_IMAGE_USER_PROMPT(input.fileName) },
            ],
          },
        ],
        generationConfig: {
          // Same output budget as chat. 1024 counted thinking tokens and
          // starved the JSON.
          maxOutputTokens: 8192,
          responseMimeType: "application/json",
          responseJsonSchema: responseSchema,
          thinkingConfig: { thinkingLevel: runtime.thinkingLevel },
        },
      },
    });
    const data = (await response.json()) as GeminiImageResponse;
    const text = visibleGeminiText(data.candidates?.[0]?.content?.parts);
    if (!text) return fail("GEMINI_EMPTY_RESPONSE");
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return fail("GEMINI_INVALID_EXTRACTION");
    }
    const validated = ExtractedOrderSchema.safeParse(parsed);
    if (!validated.success) return fail("GEMINI_INVALID_EXTRACTION");
    const order = canonicalizeOrder(validated.data, {});
    const missingFields: string[] = [];
    if (order.items.length === 0) missingFields.push("items");
    if (!order.wilaya) missingFields.push("wilaya");
    if (!order.phone) missingFields.push("phone");
    return {
      order,
      method: "gemini",
      confidence: 0.9,
      isComplete: missingFields.length === 0,
      missingFields: missingFields.length ? missingFields : undefined,
      raw: { model, source: "screenshot" },
    };
  } catch (error) {
    return fail(
      error instanceof GeminiProviderError
        ? error.code
        : "GEMINI_PROVIDER_UNAVAILABLE",
    );
  }
}

const GROQ_VISION_MODEL = "meta-llama/llama-4-scout-17b-16e-instruct";

/**
 * Fallback screenshot extractor powered by Groq Vision so sellers who only
 * configured a free Groq key can still extract orders from WhatsApp/IG/FB
 * screenshots without needing a separate Gemini key.
 */
export async function extractWithGroqFromImage(
  input: ExtractionImageInput,
  options: { apiKey: string; timeoutMs?: number },
): Promise<ExtractionResult> {
  if (!options.apiKey) return fail("GROQ_KEY_MISSING");
  if (!SAFE_EXTRACTION_IMAGE_TYPES.has(input.mimeType)) {
    return fail("EXTRACTION_IMAGE_TYPE_UNSUPPORTED");
  }
  if (
    input.bytes.byteLength === 0 ||
    input.bytes.byteLength > MAX_EXTRACTION_IMAGE_BYTES
  ) {
    return fail("EXTRACTION_IMAGE_TOO_LARGE");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 20_000);
  try {
    const dataUrl = `data:${input.mimeType};base64,${Buffer.from(input.bytes).toString("base64")}`;
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${options.apiKey.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: GROQ_VISION_MODEL,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: EXTRACTION_SYSTEM_PROMPT },
          {
            role: "user",
            content: [
              { type: "text", text: EXTRACTION_IMAGE_USER_PROMPT(input.fileName) },
              { type: "image_url", image_url: { url: dataUrl } },
            ],
          },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      return fail(res.status === 429 ? "GROQ_QUOTA_EXHAUSTED" : "GROQ_PROVIDER_UNAVAILABLE");
    }
    const payload = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = payload.choices?.[0]?.message?.content?.trim();
    if (!text) return fail("GROQ_EMPTY_RESPONSE");
    const parsed = JSON.parse(text) as unknown;
    const validated = ExtractedOrderSchema.safeParse(parsed);
    if (!validated.success) return fail("GROQ_INVALID_EXTRACTION");
    const order = canonicalizeOrder(validated.data, {});
    const missingFields: string[] = [];
    if (order.items.length === 0) missingFields.push("items");
    if (!order.wilaya) missingFields.push("wilaya");
    if (!order.phone) missingFields.push("phone");
    return {
      order,
      method: "groq",
      confidence: 0.85,
      isComplete: missingFields.length === 0,
      missingFields: missingFields.length ? missingFields : undefined,
      raw: { model: GROQ_VISION_MODEL, source: "screenshot" },
    };
  } catch {
    return fail("GROQ_PROVIDER_UNAVAILABLE");
  } finally {
    clearTimeout(timeout);
  }
}
