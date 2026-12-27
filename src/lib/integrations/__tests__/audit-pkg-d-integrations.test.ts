import { describe, expect, it, vi, afterEach } from "vitest";
import { normalizeCloudPhone } from "@/lib/whatsapp/cloud-api-client";
import { sendSnapchatServerEvent, sha256Lower } from "@/lib/marketing/ad-capi";
import { renderBridgeScript } from "@/lib/integrations/google-sheets/bridge-script";
import { renderBatchA6LabelsHtml, renderCode128Svg } from "@/lib/delivery/batch-a6-labels";
import { woocommerceAdapter } from "@/lib/integrations/ecommerce/woocommerce";
import { readableAnswer } from "@/lib/ai/extraction/groq-extractor";

describe("Audit Package D integration regressions", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("normalizes 002130551234567 without keeping the Algerian trunk zero (P0-11/P3)", () => {
    expect(normalizeCloudPhone("002130551234567")).toBe("213551234567");
    expect(normalizeCloudPhone("+213 0551 23 45 67")).toBe("213551234567");
    expect(normalizeCloudPhone("0551234567")).toBe("213551234567");
  });

  it("hashes Snapchat v3 phone digits-only without '+' and sends Bearer header (P1-11)", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ status: "SUCCESS" }), { status: 200 }));

    const res = await sendSnapchatServerEvent(
      { pixelId: "SNAP-1", accessToken: "snap-secret-token" },
      {
        orderId: "ord-snap-1",
        orderNumber: "ORD-1",
        phone: "0551234567",
        wilaya: "Alger",
        totalPriceDzd: 3500,
        items: [{ id: "p1", name: "Item", quantity: 1, unitPrice: 3500 }],
        eventTimeSec: 1798000000,
        stage: "confirmed",
      },
    );
    expect(res.ok).toBe(true);
    const [calledUrl, init] = fetchSpy.mock.calls[0]!;
    expect(String(calledUrl)).toBe("https://tr.snapchat.com/v3/SNAP-1/events");
    expect(String(calledUrl)).not.toContain("access_token=");
    expect((init?.headers as Record<string, string>)?.Authorization).toBe("Bearer snap-secret-token");
    const parsedBody = JSON.parse(String(init?.body)) as {
      data: Array<{ user_data: { ph: string[] } }>;
    };
    expect(parsedBody.data[0]?.user_data.ph[0]).toBe(sha256Lower("213551234567"));
  });

  it("rejects non-HTTPS WooCommerce site URLs (P1-13)", async () => {
    await expect(
      woocommerceAdapter.fetchOrderPage(
        {
          siteUrl: "http://shop.example.com",
          consumerKey: "ck_test",
          consumerSecret: "cs_test",
        },
        { watermark: "2026-01-01T00:00:00.000Z" },
      ),
    ).rejects.toThrow(/https/i);
  });

  it("renders Google Sheets bridge script with formula-injection neutralization and text format (P1-14)", () => {
    const script = renderBridgeScript("a".repeat(40));
    expect(script).toContain("function sahelflowSafeCell_");
    expect(script).toContain('setNumberFormat("@")');
  });

  it("preserves tracking numbers > 32 chars in Code128B and omits inline onclick on A6 labels", () => {
    const longTracking = "TRK-2026-DZ-ALGER-0000000000000000000123";
    const svg = renderCode128Svg(longTracking);
    expect(svg).toContain(`aria-label="${longTracking}"`);
    const html = renderBatchA6LabelsHtml(
      [
        {
          deliveryId: "d1",
          orderNumber: "ORD-1",
          trackingNumber: longTracking,
          carrierName: "YALIDINE",
          customerName: "Amine",
          customerPhone: "0551234567",
          wilaya: "Alger",
          commune: "Hydra",
          address: "Rue 1",
          codAmountDzd: 3000,
          deliveryMode: "home",
          itemsSummary: "Item x1",
          createdAtIso: "2026-12-27T00:00:00.000Z",
        },
      ],
      "Shop",
    );
    expect(html).not.toContain("onclick=");
  });

  it("drops null fields via shared Groq readableAnswer helper (P1-12)", () => {
    const cleaned = readableAnswer({
      customerName: "Sara",
      commune: null,
      items: [{ productName: "Hijab", quantity: 1, unitPrice: null }],
    }) as Record<string, unknown>;
    expect(cleaned.commune).toBeUndefined();
    expect((cleaned.items as Array<Record<string, unknown>>)[0]?.unitPrice).toBeUndefined();
  });
});
