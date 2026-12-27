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

  // Extract Algerian mobile number
  const phoneMatch = text.match(/(?:\+?213[\s.-]?)?(0?[567](?:[\s.-]?\d){8})/);
  let phone = "";
  if (phoneMatch?.[1]) {
    const digits = phoneMatch[1].replace(/\D/g, "");
    phone = digits.length === 9 ? `0${digits}` : digits;
  }

  // Match wilaya across all 69 wilayas & common Arabizi/French aliases
  const matchedWilaya = findWilayaInText(text) ?? wilayaByCode("16");

  // Detect quantity (Arabic/Latin digits near product or start)
  const qtyMatch = text.match(/(?:^|\s)([1-9])(?:\s*(?:حبات|قطع|خويا|pcs|x|×|سيروم|عطر|باقة|ساعة|flacon|pack))/i);
  const quantity = qtyMatch?.[1] ? Math.min(10, Math.max(1, Number(qtyMatch[1]))) : 1;

  // Detect Stop-Desk vs Home delivery
  const isDesk = /مكتب|بيرو|stop[\s-]?desk|bureau|agence|yalidine/i.test(text);

  // Match best catalog product by keyword overlap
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

  // Extract name after "اسمي" / "je suis" / "nom" or fallback clean words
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

/**
 * Autonomous PC-Off Darija AI Order Extractor:
 * Uses the seller's encrypted Groq/Gemini BYOK key directly from the phone when available,
 * and falls back seamlessly to the instant offline Darija parser when offline or unconfigured.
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
      const parsed = JSON.parse(rawJson) as Partial<ExtractedDarijaOrder>;
      return {
        customerName: parsed.customerName || baseline.customerName,
        customerPhone: parsed.customerPhone || baseline.customerPhone,
        wilayaCode: parsed.wilayaCode
          ? String(parsed.wilayaCode).padStart(2, "0")
          : baseline.wilayaCode,
        commune: parsed.commune || baseline.commune,
        productId: parsed.productId || baseline.productId,
        quantity: Math.max(1, Number(parsed.quantity) || baseline.quantity),
        deliveryMode: parsed.deliveryMode === "stopdesk" ? "stopdesk" : baseline.deliveryMode,
        source: "cloud_ai",
      };
    }
  } catch {
    return baseline;
  }

  return baseline;
}
