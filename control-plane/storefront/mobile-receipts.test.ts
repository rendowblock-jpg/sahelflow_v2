import { describe, expect, it } from "vitest";
import connectedWorker from "../connected/worker";
import { createWorld, RSA_JWK, WORKSPACE_ID } from "../connected/__tests__/harness";
import { d1 as storefrontD1, openDatabase } from "./test-d1";
import type { StorefrontWorkerEnvironment } from "./types";
import storefrontWorker from "./worker";

const INTERNAL_SECRET = "internal-shared-secret-test-001";
const SHOP_ID = "shop_mobile_01";

function buildStorefrontEnv(
  connectedEnv: Parameters<typeof connectedWorker.fetch>[1],
) {
  const sqlite = openDatabase();
  const db = storefrontD1(sqlite);
  const env: StorefrontWorkerEnvironment = {
    DB: db,
    INTERNAL_SERVICE_SECRET: INTERNAL_SECRET,
    CONTROL: {
      fetch: (input: RequestInfo | URL, init?: RequestInit) => {
        const req = input instanceof Request ? input : new Request(input, init);
        return connectedWorker.fetch(req, {
          ...connectedEnv,
          INTERNAL_SERVICE_SECRET: INTERNAL_SECRET,
        });
      },
    },
    CHECKOUT_RATE_LIMITER: { limit: async () => ({ success: true }) },
  };
  return { env, sqlite, db };
}

describe("authenticated read-only mobile storefront receipt pull (Package G1 / P0-7)", () => {
  it("accepts a paired X25519 mobile device and returns receipts strictly read-only", async () => {
    const world = await createWorld();
    // Enable storefront entitlement on the test workspace.
    world.d1.sqlite
      .prepare("UPDATE connected_workspace SET features_json = ?1 WHERE workspace_id = ?2")
      .run(JSON.stringify(["sahelflow.connected", "sahelflow.storefront"]), WORKSPACE_ID);

    const x25519Jwk = JSON.stringify({
      kty: "OKP",
      crv: "X25519",
      x: "D6poTtKIZ7l_Smot7l34zpdOdrcBjj8iocTPJnhXDyA",
    });

    // Pair mobile device with X25519 encryption key on connected worker.
    const created = await world.createPairing("device_mobile_01", "member_owner");
    expect(created.response.status).toBe(201);
    const exchanged = await world.call("/v1/pairings/exchange", {
      method: "POST",
      body: {
        pairingId: created.body.pairingId,
        pairingToken: created.body.pairingToken,
        signingPublicKey: Buffer.alloc(32, 9).toString("base64"),
        encryptionPublicKey: x25519Jwk,
      },
    });
    expect(exchanged.status).toBe(201);
    const exchangedBody = (await exchanged.json()) as { deviceToken: string };
    const deviceToken = exchangedBody.deviceToken;

    const { env, sqlite } = buildStorefrontEnv(world.env);
    // Seed storefront -> release -> allocation -> receipt -> receipt_line.
    sqlite
      .prepare(
        `INSERT INTO storefront (storefront_id, workspace_id, shop_id, slug, receipt_encryption_public_key, state)
         VALUES ('sf_00000001', ?1, ?2, 'alger-shop', ?3, 'active')`,
      )
      .run(WORKSPACE_ID, SHOP_ID, RSA_JWK);
    sqlite
      .prepare(
        `INSERT INTO storefront_release (release_id, storefront_id, parent_release_id, template_id, locale, artifact_json, artifact_digest)
         VALUES ('rel_00000001', 'sf_00000001', NULL, 'sahara', 'fr', '{}', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb')`,
      )
      .run();
    sqlite
      .prepare(
        `INSERT INTO storefront_allocation (release_id, item_key, unit_price_dzd, delegated_quantity, remaining_quantity)
         VALUES ('rel_00000001', 'sku_01', 3500, 10, 10)`,
      )
      .run();
    sqlite
      .prepare(
        `INSERT INTO storefront_receipt
          (receipt_id, storefront_id, release_id, idempotency_key, request_digest,
           encrypted_customer, wrapped_customer_key, wilaya_code, delivery_mode,
           subtotal_dzd, discount_dzd, shipping_dzd, total_dzd, state)
         VALUES
          ('rcpt_00000001', 'sf_00000001', 'rel_00000001', 'idem_00000001',
           'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
           'ZW5jcnlwdGVk', 'd3JhcHBlZA==', '16', 'home', 3500, 0, 500, 4000, 'received')`,
      )
      .run();
    sqlite
      .prepare(
        `INSERT INTO storefront_receipt_line (receipt_id, release_id, item_key, quantity, unit_price_dzd)
         VALUES ('rcpt_00000001', 'rel_00000001', 'sku_01', 1, 3500)`,
      )
      .run();

    // 1. Valid paired mobile device can pull receipts read-only.
    const okRes = await storefrontWorker.fetch(
      new Request(
        `https://storefront.test/v1/mobile/storefront/receipts?workspaceId=${WORKSPACE_ID}&shopId=${SHOP_ID}&deviceId=device_mobile_01&after=0&limit=20`,
        { method: "GET", headers: { Authorization: `Bearer ${deviceToken}` } },
      ),
      env,
    );
    expect(okRes.status).toBe(200);
    const okBody = (await okRes.json()) as {
      readOnly: boolean;
      receipts: Array<{ receiptId: string; totalDzd: number; lines: unknown[] }>;
      nextCursor: number;
    };
    expect(okBody.readOnly).toBe(true);
    expect(okBody.receipts).toHaveLength(1);
    expect(okBody.receipts[0]?.receiptId).toBe("rcpt_00000001");
    expect(okBody.receipts[0]?.totalDzd).toBe(4000);
    expect(okBody.receipts[0]?.lines).toHaveLength(1);

    // Confirm receipt remained untouched ('received') in D1.
    const row = sqlite
      .prepare("SELECT state FROM storefront_receipt WHERE receipt_id = 'rcpt_00000001'")
      .get() as { state: string } | undefined;
    expect(row?.state).toBe("received");

    // 2. Invalid bearer token is rejected (401).
    const badRes = await storefrontWorker.fetch(
      new Request(
        `https://storefront.test/v1/mobile/storefront/receipts?workspaceId=${WORKSPACE_ID}&shopId=${SHOP_ID}&deviceId=device_mobile_01`,
        { method: "GET", headers: { Authorization: "Bearer wrong-token" } },
      ),
      env,
    );
    expect(badRes.status).toBe(401);

    // 3. Direct public call to connected /v1/mobile/authority without internal secret is rejected (403).
    const publicAuthorityRes = await connectedWorker.fetch(
      new Request(
        `https://relay.test/v1/mobile/authority?workspaceId=${WORKSPACE_ID}&deviceId=device_mobile_01`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${deviceToken}`,
            "CF-Connecting-IP": "198.51.100.7",
          },
        },
      ),
      { ...world.env, INTERNAL_SERVICE_SECRET: INTERNAL_SECRET },
    );
    expect(publicAuthorityRes.status).toBe(403);
  });
});
