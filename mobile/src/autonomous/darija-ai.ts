import { findWilayaInText, wilayaByCode } from "@/data/algeria-wilayas";
import type { AutonomousVault, MobileProduct } from "@/storage/types";

export interface ExtractedDarijaOrder {
  customerName: string;
  customerPhone: string;
  wilayaCode: string;
  commune: string;
  productId: string;
  quantity: number;
  deliveryMode: "home" | "stopdesk";
  source: "cloud_ai" | "offline_heuristic";
}

/**
 * Instant zero-network Algerian Darija / Arabic / French order parser.
 * Extracts DZ phone (05/06/07), wilaya (69 wilayas + aliases), quantity, Stop-Desk hint,
 * best-matching catalog product, and customer name — works 100% offline!
 */
export function parseDarijaOrderOffline(
  rawText: string,
  products: readonly MobileProduct[],
): ExtractedDarijaOrder {
  const text = rawText.trim();

  const phoneMatch = text.match(/(?:\+?213[\s.-]?)?(0?[567](?:[\s.-]?\d){8})/);
  let phone = "";
  if (phoneMatch?.[1]) {
    const digits = phoneMatch[1].replace(/\D/g, "");
    phone = digits.length === 9 ? `0${digits}` : digits;
  }

  const matchedWilaya = findWilayaInText(text) ?? wilayaByCode("16");

  const qtyMatch = text.match(
    /(?:^|\s)([1-9])(?:\s*(?:حبات|قطع|خويا|pcs|x|×|سيروم|عطر|باقة|ساعة|flacon|pack))/i,
  );
  const quantity = qtyMatch?.[1] ? Math.min(10, Math.max(1, Number(qtyMatch[1]))) : 1;

  const isDesk = /مكتب|بيرو|stop[\s-]?desk|bureau|agence|yalidine/i.test(text);

  const lower = text.toLowerCase();
  let bestProduct = products[0];
  let bestScore = -1;
  for (const p of products) {
    const tokens = p.name
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 3);
    let score = 0;
    for (const tok of tokens) {
      if (lower.includes(tok)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestProduct = p;
    }
  }

  let customerName = "";
  const nameMatch = text.match(/(?:اسمي|الاسم|nom\s*:?|je suis|انا)\s+([^\d,،.\n]{3,28})/i);
  if (nameMatch?.[1]) {
    customerName = nameMatch[1].replace(/(?:ورقمي|رقمي|tel|phone).*$/i, "").trim();
  }

  return {
    customerName,
    customerPhone: phone,
    wilayaCode: matchedWilaya.code,
    commune: matchedWilaya.ar,
    productId: bestProduct?.id ?? "",
    quantity,
    deliveryMode: isDesk ? "stopdesk" : "home",
    source: "offline_heuristic",
  };
}

function mergeParsedAiResult(
  rawJson: string,
  baseline: ExtractedDarijaOrder,
): ExtractedDarijaOrder {
  const parsed = JSON.parse(rawJson) as Partial<ExtractedDarijaOrder>;
  return {
    customerName: parsed.customerName || baseline.customerName,
    customerPhone: parsed.customerPhone || baseline.customerPhone,
    wilayaCode: parsed.wilayaCode
      ? String(parsed.wilayaCode).replace(/\D/g, "").slice(0, 2).padStart(2, "0")
      : baseline.wilayaCode,
    commune: parsed.commune || baseline.commune,
    productId: parsed.productId || baseline.productId,
    quantity: Math.max(1, Number(parsed.quantity) || baseline.quantity),
    deliveryMode: parsed.deliveryMode === "stopdesk" ? "stopdesk" : baseline.deliveryMode,
    source: "cloud_ai",
  };
}

/**
 * Autonomous PC-Off Darija AI Order Extractor (Audit P2-4):
 * Supports BOTH Groq Chat Completions AND Google Gemini `generateContent` using
 * the seller's encrypted BYOK key, falling back cleanly to offline heuristics.
 */
export async function extractOrderFromDarijaText(params: {
  text: string;
  products: readonly MobileProduct[];
  vault: AutonomousVault | null;
  fetchImpl?: typeof fetch;
}): Promise<ExtractedDarijaOrder> {
  const baseline = parseDarijaOrderOffline(params.text, params.products);
  const ai = params.vault?.aiProvider;
  if (!ai?.apiKey || ai.apiKey.startsWith("demo-")) {
    return baseline;
  }

  const fetchImpl = params.fetchImpl ?? fetch;
  const catalogList = params.products
    .map((p) => `${p.id}: ${p.name} (${p.priceDzd} DA)`)
    .join("\n");
  const systemPrompt =
    "Extract an Algerian COD e-commerce order from Darija/Arabic/French text. Return strict JSON with keys: customerName, customerPhone (10 digits starting with 05/06/07), wilayaCode (01-69), commune, productId, quantity (int), deliveryMode ('home' or 'stopdesk').";

  try {
    if (ai.provider === "groq") {
      const res = await fetchImpl("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ai.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: ai.model ?? "llama-3.3-70b-versatile",
          temperature: 0,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: `${systemPrompt}\nProducts:\n${catalogList}` },
            { role: "user", content: params.text },
          ],
        }),
      });
      if (!res.ok) return baseline;
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const rawJson = data.choices?.[0]?.message?.content;
      if (!rawJson) return baseline;
      return mergeParsedAiResult(rawJson, baseline);
    }

    if (ai.provider === "gemini") {
      const model = (ai.model ?? "gemini-2.0-flash").replace(/[^a-zA-Z0-9._-]/g, "");
      const res = await fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": ai.apiKey,
          },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: `${systemPrompt}\nProducts:\n${catalogList}` }],
            },
            contents: [{ role: "user", parts: [{ text: params.text }] }],
            generationConfig: {
              temperature: 0,
              responseMimeType: "application/json",
            },
          }),
        },
      );
      if (!res.ok) return baseline;
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawJson = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawJson) return baseline;
      return mergeParsedAiResult(rawJson, baseline);
    }
  } catch {
    return baseline;
  }

  return baseline;
}
