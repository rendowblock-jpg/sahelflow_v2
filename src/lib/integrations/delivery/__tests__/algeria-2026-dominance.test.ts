import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";

import {
  ALLOWED_YALIDINE_GROUP_ORIGINS,
  ECOTRACK_CARRIER_PRESETS,
  YALIDINE_GROUP_PRESETS,
} from "../carrier-presets";
import { yalidineAdapter } from "../yalidine";
import { maystroAdapter } from "../maystro";
import { zrExpressAdapter } from "../zr-express";
import { buildDzTariffPreset } from "@/lib/storefront/dz-tariff-presets";
import {
  renderBatchA6LabelsHtml,
  renderCode128Svg,
} from "@/lib/delivery/batch-a6-labels";
import {
  normalizeCloudPhone,
  verifyCloudWebhookSignature,
} from "@/lib/whatsapp/cloud-api-client";
import {
  computeHumanDelayMs,
  evaluateBanRisk,
  normalizeCadenceConfig,
} from "@/lib/whatsapp/anti-ban-cadence";
import {
  normalizePhoneForCapi,
  sendSnapchatServerEvent,
  sendTikTokServerEvent,
} from "@/lib/marketing/ad-capi";
import {
  hashPhoneForSahelShield,
  scoreSahelShieldSignal,
} from "@/lib/risk-engine/sahelshield";
import { transcribeVoiceWithGroq } from "@/lib/ai/extraction/voice-extractor";

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("2026 Algerian Logistics & Carrier Presets", () => {
  it("exposes 4 Yalidine-group presets (including Guepex) and 32 EcoTrack/NOEST presets", () => {
    expect(YALIDINE_GROUP_PRESETS.map((p) => p.id)).toEqual([
      "yalidine",
      "guepex",
      "yalitec",
      "easyandspeed",
    ]);
    expect(ALLOWED_YALIDINE_GROUP_ORIGINS.has("https://api.guepex.app")).toBe(true);
    expect(ECOTRACK_CARRIER_PRESETS.length).toBeGreaterThanOrEqual(30);
    expect(ECOTRACK_CARRIER_PRESETS.some((p) => p.id === "noest")).toBe(true);
    expect(ECOTRACK_CARRIER_PRESETS.some((p) => p.id === "dhd")).toBe(true);
    expect(ECOTRACK_CARRIER_PRESETS.some((p) => p.id === "anderson")).toBe(true);
  });

  it("routes Guepex credentials to api.guepex.app/v1, blocks non-allowlisted SSRF hosts, and syncs /centers/", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          { wilaya_name: "Alger", home_delivery: 500, stopdesk_delivery: 300 },
        ]),
        { status: 200 },
      ),
    );
    const est = await yalidineAdapter.estimateCost(
      {
        wilaya: "Alger",
        weight: 1,
        codAmount: 3500,
        deliveryType: "stopdesk",
        fromWilaya: "Oran",
      },
      {
        apiId: "id-1",
        apiToken: "tok-1",
        carrierName: "Guepex",
        apiBaseUrl: "https://api.guepex.app/v1",
      },
    );
    expect(est.available).toBe(true);
    expect(est.cost).toBe(300);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
      "https://api.guepex.app/v1/deliveryfees/?wilaya_name=Alger&weight=1&from_wilaya_name=Oran",
    );

    // Non-allowlisted host falls back safely to official Yalidine base (SSRF defense)
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [{ center_id: 1601, name: "Centre Hydra", wilaya_name: "Alger" }] }), {
        status: 200,
      }),
    );
    const centers = await yalidineAdapter.listStopDesks?.("Alger", {
      apiId: "id-1",
      apiToken: "tok-1",
      apiBaseUrl: "https://evil.internal.local/v1",
    });
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("https://api.yalidine.app/v1/centers/");
    expect(centers).toEqual([
      { id: "1601", name: "Centre Hydra", address: undefined, wilaya: "Alger", commune: undefined },
    ]);
  });

  it("supports Stop-Desk (delivery_type=2) in Maystro estimateCost", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify([[16, "Alger"]]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{ id: 887, name: "Hydra" }]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ delivery_price: 350 }), { status: 200 }));

    const est = await maystroAdapter.estimateCost(
      { wilaya: "Alger", commune: "Hydra", weight: 1, codAmount: 2000, deliveryType: "stopdesk" },
      { apiToken: "maystro-tok" },
    );
    expect(est.available).toBe(true);
    expect(est.cost).toBe(350);
    expect(String(fetchMock.mock.calls[2]?.[0])).toContain("delivery_type=2");
  });

  it("supports wilayas 49-58 and Stop-Desk pricing in legacy ZR Express", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify([{ IDWilaya: "55", TarifLivraison: 1100, TarifStopDesk: 750 }]),
        { status: 200 },
      ),
    );
    const est = await zrExpressAdapter.estimateCost(
      { wilaya: "Touggourt", weight: 1, codAmount: 4000, deliveryType: "stopdesk" },
      { apiId: "zr-tok", apiKey: "zr-key" },
    );
    expect(est.available).toBe(true);
    expect(est.cost).toBe(750);
  });

  it("builds 138 rules (69 wilayas x 2 modes) and inherits mother-wilaya zones for 59-69", () => {
    const rules = buildDzTariffPreset("algeria-zones");
    expect(rules).toHaveLength(138);
    // 59 Aflou (mother 03 Laghouat = NEAR_SOUTH -> 1000 home / 700 desk)
    const aflouHome = rules.find((r) => r.wilayaCode === "59" && r.deliveryMode === "home");
    expect(aflouHome?.feeDzd).toBe(1000);
  });

  it("renders scannable Code128B SVG and XSS-safe 100x150mm A6 batch bordereaux", () => {
    const svg = renderCode128Svg("YAL-123456");
    expect(svg).toContain("<svg");
    expect(svg).toContain("<rect");
    const html = renderBatchA6LabelsHtml(
      [
        {
          deliveryId: "d1",
          orderNumber: "ORD-1",
          trackingNumber: "YAL-123456",
          carrierName: "GUEPEX",
          customerName: "<script>alert(1)</script>",
          customerPhone: "0550123456",
          wilaya: "Alger",
          commune: "Hydra",
          address: "Rue 1",
          codAmountDzd: 4500,
          deliveryMode: "stopdesk",
          itemsSummary: "Montre ×1",
          createdAtIso: "2026-12-26T10:00:00Z",
        },
      ],
      "Ma Boutique",
    );
    expect(html).toContain("size:100mm 150mm");
    expect(html).toContain("STOP DESK");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });
});

describe("WhatsApp Cloud API (BYOK) & Baileys Anti-Ban Guard", () => {
  it("normalizes Algerian numbers and verifies Meta HMAC-SHA256 webhook signatures", () => {
    expect(normalizeCloudPhone("0550 12 34 56")).toBe("213550123456");
    expect(normalizeCloudPhone("+213661001122")).toBe("213661001122");

    const raw = '{"object":"whatsapp_business_account"}';
    const secret = "test-app-secret";
    const sig = `sha256=${createHmac("sha256", secret).update(raw, "utf8").digest("hex")}`;
    expect(verifyCloudWebhookSignature(raw, sig, secret)).toBe(true);
    expect(verifyCloudWebhookSignature(raw, "sha256=deadbeef", secret)).toBe(false);
  });

  it("computes bounded human jitter and classifies Baileys ban risk", () => {
    const cfg = normalizeCadenceConfig({ enabled: true, minDelayMs: 2500, maxDelayMs: 6500, dailyLimit: 100 });
    expect(computeHumanDelayMs(cfg, () => 0)).toBe(2500);
    expect(computeHumanDelayMs(cfg, () => 1)).toBe(6500);
    expect(evaluateBanRisk(10, cfg).level).toBe("low");
    expect(evaluateBanRisk(60, cfg).level).toBe("medium");
    expect(evaluateBanRisk(90, cfg).level).toBe("high");
  });
});

describe("TikTok Events API, Snapchat CAPI, SahelShield & Darija Voice AI", () => {
  it("dispatches SHA-256 hashed server-side conversions to TikTok v1.3 and Snapchat v3", async () => {
    expect(normalizePhoneForCapi("0770112233")).toBe("+213770112233");
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 0 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ status: "SUCCESS" }), { status: 200 }));

    const payload = {
      orderId: "ord-1",
      orderNumber: "ORD-100",
      phone: "0770112233",
      wilaya: "Alger",
      totalPriceDzd: 4200,
      items: [{ id: "p1", name: "Parfum", quantity: 1, unitPrice: 4200 }],
      eventTimeSec: 1798000000,
      stage: "confirmed" as const,
    };

    const tt = await sendTikTokServerEvent({ pixelId: "TT123", accessToken: "tt-tok" }, payload);
    const sc = await sendSnapchatServerEvent({ pixelId: "SC123", accessToken: "sc-tok" }, payload);
    expect(tt.ok).toBe(true);
    expect(sc.ok).toBe(true);
    // Verify raw phone is never transmitted unhashed
    expect(String(fetchMock.mock.calls[0]?.[1]?.body)).not.toContain("0770112233");
    expect(String(fetchMock.mock.calls[1]?.[1]?.body)).not.toContain("0770112233");
  });

  it("hashes SahelShield phone numbers irreversibly and scores repeat refusers accurately", () => {
    const h1 = hashPhoneForSahelShield("0550123456");
    const h2 = hashPhoneForSahelShield("+213 550 12 34 56");
    expect(h1).toBe(h2);
    expect(h1).toHaveLength(64);
    expect(h1).not.toContain("550123456");

    expect(
      scoreSahelShieldSignal({ deliveredCount: 1, refusedCount: 4, distinctShopsCount: 3 }),
    ).toEqual({ riskDelta: 30, verdict: "high_risk" });
    expect(
      scoreSahelShieldSignal({ deliveredCount: 5, refusedCount: 0, distinctShopsCount: 2 }),
    ).toEqual({ riskDelta: -8, verdict: "trusted" });
  });

  it("transcribes Darija voice notes via Groq Whisper and rejects empty keys cleanly", async () => {
    const noKey = await transcribeVoiceWithGroq(
      { bytes: new Uint8Array([1, 2, 3]), mimeType: "audio/ogg" },
      "",
    );
    expect(noKey.ok).toBe(false);

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ text: "سلام خويا ابعثلي ساعة للجزائر باب الزوار 0550123456" }),
        { status: 200 },
      ),
    );
    const ok = await transcribeVoiceWithGroq(
      { bytes: new Uint8Array([1, 2, 3, 4]), mimeType: "audio/ogg", fileName: "vocal.ogg" },
      "gsk_test_key",
    );
    expect(ok).toEqual({
      ok: true,
      text: "سلام خويا ابعثلي ساعة للجزائر باب الزوار 0550123456",
    });
  });
});
