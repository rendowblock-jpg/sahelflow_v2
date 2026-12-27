import { describe, expect, it } from "vitest";

import { buildA6BordereauHtml } from "@/autonomous/bordereau";
import { compareCarriers, dispatchParcelDirect } from "@/autonomous/couriers";
import { parseDarijaOrderOffline } from "@/autonomous/darija-ai";
import { normalizeDzWhatsAppPhone } from "@/autonomous/whatsapp";
import {
  computeKeyFingerprint,
  generateDeviceKeyBundle,
  openSealedJson,
  parsePairingInput,
  sealJsonForPeer,
  signPayload,
  verifySignature,
} from "@/crypto/e2ee";
import { ALGERIA_WILAYAS, findWilayaInText, wilayaByCode } from "@/data/algeria-wilayas";
import { compareSemver } from "@/services/updater";
import { DEMO_ORDERS, DEMO_PRODUCTS, DEMO_VAULT } from "@/storage/demo-seed";
import type { PairingCredentials } from "@/storage/types";
import { pullLiveStorefrontOrders } from "@/sync/storefront-pull";

describe("SahelFlow Mobile E2EE cryptography", () => {
  it("generates Ed25519 + X25519 keys, seals/opens JSON, and verifies signatures", () => {
    const phone = generateDeviceKeyBundle();
    const desktop = generateDeviceKeyBundle();

    const fp = computeKeyFingerprint(desktop.signingPublicKey);
    expect(fp).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);

    const secretPayload = { orderId: "ord_101", carrierToken: "yalidine-live-secret" };
    const box = sealJsonForPeer(secretPayload, phone.encryptionPublicKey);
    const opened = openSealedJson<typeof secretPayload>(box, phone.encryptionPrivateKey);
    expect(opened).toEqual(secretPayload);

    const sig = signPayload("command-envelope-bytes", phone.signingPrivateKey);
    expect(verifySignature("command-envelope-bytes", sig, phone.signingPublicKey)).toBe(true);
    expect(verifySignature("tampered", sig, phone.signingPublicKey)).toBe(false);
  });

  it("parses both QR URLs and grouped typing codes cleanly", () => {
    const qr = parsePairingInput("https://app.sahelflow.com/#p=pair123.tok456.a1b2c3d4e5f60789");
    expect(qr).toEqual({
      pairingId: "pair123",
      pairingToken: "tok456",
      desktopPin: "A1B2-C3D4-E5F6-0789",
    });

    const typed = parsePairingInput("pair 123 / tok 456 / A1B2 C3D4 E5F6 0789");
    expect(typed).toEqual(qr);
    expect(parsePairingInput("invalid-code")).toBeNull();
  });
});

describe("Autonomous PC-Off Engine (Zero Lost Sales)", () => {
  it("covers all 69 Algerian wilayas including reform wilayas 59-69", () => {
    expect(ALGERIA_WILAYAS).toHaveLength(69);
    expect(wilayaByCode("31").fr).toBe("Oran");
    expect(wilayaByCode("64").ar).toBe("بوسعادة");
    expect(findWilayaInText("ابعثلي لوهران خويا")?.code).toBe("31");
    expect(findWilayaInText("livraison wahran stopdesk")?.code).toBe("31");
  });

  it("ranks Algerian couriers by lowest rate and dispatches with zero-duplicate reconciliation payload", async () => {
    const quotes = compareCarriers(DEMO_VAULT.carriers, "31", "stopdesk");
    expect(quotes.length).toBeGreaterThanOrEqual(4);
    expect(quotes[0]?.isCheapest).toBe(true);
    expect(quotes[0]!.feeDzd).toBeLessThanOrEqual(quotes[quotes.length - 1]!.feeDzd);

    const res = await dispatchParcelDirect({
      order: DEMO_ORDERS[2]!,
      carrier: quotes[0]!.credential,
      deliveryMode: "stopdesk",
      shippingFeeDzd: quotes[0]!.feeDzd,
      shopName: DEMO_VAULT.shopName,
      isDemoMode: true,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.trackingNumber.length).toBeGreaterThan(6);
      expect(res.reconciliationPayload.orderId).toBe(DEMO_ORDERS[2]!.id);
      expect(res.reconciliationPayload.provider).toBe(quotes[0]!.carrierId);
      expect(res.reconciliationPayload.expectedVersion).toBe(1);
      expect(res.reconciliationPayload.trackingNumber).toBe(res.trackingNumber);
    }
  });

  it("generates a 100x150mm A6 COD bordereau with genuine Code128B SVG barcode", () => {
    const html = buildA6BordereauHtml(DEMO_ORDERS[3]!, DEMO_VAULT.shopName);
    expect(html).toContain("100mm 150mm");
    expect(html).toContain(DEMO_ORDERS[3]!.trackingNumber!);
    expect(html).toContain("<svg");
  });

  it("extracts Darija/Arabic customer orders offline with zero API latency", () => {
    const extracted = parseDarijaOrderOffline(
      "سلام خويا ابعثلي 2 سيروم النضارة للمكتب في وهران، اسمي أمين بن عمر 0551234567",
      DEMO_PRODUCTS,
    );
    expect(extracted.customerPhone).toBe("0551234567");
    expect(extracted.wilayaCode).toBe("31");
    expect(extracted.quantity).toBe(2);
    expect(extracted.deliveryMode).toBe("stopdesk");
    expect(extracted.productId).toBe("prod_serum_01");
  });

  it("pulls and decrypts live storefront receipts via canonical /v1/mobile/storefront/receipts", async () => {
    const phone = generateDeviceKeyBundle();
    const sealed = sealJsonForPeer(
      {
        orderNumber: "WEB-9001",
        customerName: "سليم دحماني",
        customerPhone: "0661223344",
        wilayaCode: "16",
        commune: "بئر مراد رايس",
        deliveryMode: "home",
        productId: "prod_serum_01",
        productName: "سيروم النضارة الملكي بالذهب 24K",
        quantity: 2,
        unitPriceDzd: 3900,
        shippingFeeDzd: 400,
      },
      phone.encryptionPublicKey,
    );

    let capturedUrl = "";
    const mockFetch: typeof fetch = async (input) => {
      capturedUrl = String(input);
      return new Response(
        JSON.stringify({
          receipts: [
            {
              relaySequence: 12,
              receiptId: "rcpt_99001122",
              storefrontId: "sf_01",
              storefrontSlug: "maison-atlas-dz",
              shopId: "shop_default",
              wilayaCode: "16",
              deliveryMode: "home",
              subtotalDzd: 7800,
              shippingDzd: 400,
              totalDzd: 8200,
              createdAt: "2026-12-27T02:00:00Z",
              sealedBox: sealed,
            },
          ],
          nextCursor: 12,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const creds: PairingCredentials = {
      workspaceId: "0123456789abcdef0123456789abcdef",
      memberId: "abcdef0123456789abcdef0123456789",
      deviceId: "device_android_01",
      installationId: "fedcba9876543210fedcba9876543210",
      deviceToken: "tok_device_live_12345678",
      desktopSigningPublicKey: phone.signingPublicKey,
      desktopEncryptionPublicKey: phone.encryptionPublicKeyJwk,
      revocationEpoch: 1,
      shopId: "shop_default",
      pairedAt: "2026-12-27T00:00:00Z",
    };

    const orders = await pullLiveStorefrontOrders({
      storefrontBaseUrl: "https://shop.sahelflow.com",
      credentials: creds,
      vault: DEMO_VAULT,
      encryptionPrivateKey: phone.encryptionPrivateKey,
      existingOrderIds: new Set(),
      fetchImpl: mockFetch,
    });
    expect(capturedUrl).toContain("/v1/mobile/storefront/receipts?");
    expect(capturedUrl).toContain("workspaceId=0123456789abcdef0123456789abcdef");
    expect(capturedUrl).toContain("deviceId=device_android_01");
    expect(orders).toHaveLength(1);
    expect(orders[0]?.orderNumber).toBe("WEB-9001");
    expect(orders[0]?.totalDzd).toBe(8200);
  });

  it("normalizes DZ WhatsApp numbers and compares APK semver accurately", () => {
    expect(normalizeDzWhatsAppPhone("0552 48 19 20")).toBe("213552481920");
    expect(normalizeDzWhatsAppPhone("+213 661-94-02-81")).toBe("213661940281");
    expect(compareSemver("1.1.0", "1.0.0")).toBeGreaterThan(0);
    expect(compareSemver("1.0.0", "1.0.0")).toBe(0);
    expect(compareSemver("1.0.0", "1.0.2")).toBeLessThan(0);
    expect(compareSemver("1.1.0", "1.1.0-beta.1")).toBeGreaterThan(0);
  });
});
