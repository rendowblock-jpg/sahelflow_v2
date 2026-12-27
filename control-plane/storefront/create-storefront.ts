import { ID, authorizeDesktop, json, validRsaJwk } from "./shared";
import { isReservedStoreSlug } from "./slugs";
import type { StorefrontWorkerEnvironment } from "./types";

export async function createStorefront(
  request: Request,
  environment: StorefrontWorkerEnvironment,
): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const input = body as {
    workspaceId?: unknown;
    storefrontId?: unknown;
    shopId?: unknown;
    slug?: unknown;
    receiptEncryptionPublicKey?: unknown;
  };
  const workspaceId = String(input.workspaceId ?? "");
  const storefrontId = String(input.storefrontId ?? "");
  const shopId = String(input.shopId ?? "");
  const slug = String(input.slug ?? "");
  if (
    !ID.test(workspaceId) ||
    !ID.test(storefrontId) ||
    !ID.test(shopId) ||
    !/^[a-z0-9][a-z0-9-]{2,62}$/.test(slug) ||
    !validRsaJwk(input.receiptEncryptionPublicKey)
  ) {
    return json({ error: "invalid_request" }, 400);
  }
  if (isReservedStoreSlug(slug)) return json({ error: "slug_reserved" }, 400);
  const authority = await authorizeDesktop(request, environment, workspaceId);
  if (!authority) {
    return json({ error: "unauthorized" }, 401);
  }
  try {
    const result = await environment.DB.prepare(
      `INSERT INTO storefront
        (storefront_id, workspace_id, shop_id, slug, receipt_encryption_public_key)
       SELECT ?1, ?2, ?3, ?4, ?5
        WHERE EXISTS (
          SELECT 1 FROM storefront
           WHERE storefront_id = ?1 AND workspace_id = ?2 AND shop_id = ?3
             AND receipt_encryption_public_key = ?5
        ) OR (
          SELECT COUNT(*) FROM storefront WHERE workspace_id = ?2
        ) < ?6
       ON CONFLICT(storefront_id) DO UPDATE SET
         slug = excluded.slug,
         updated_at = CURRENT_TIMESTAMP
       WHERE storefront.workspace_id = excluded.workspace_id
         AND storefront.shop_id = excluded.shop_id
         AND storefront.receipt_encryption_public_key = excluded.receipt_encryption_public_key`,
    )
      .bind(
        storefrontId,
        workspaceId,
        shopId,
        slug,
        input.receiptEncryptionPublicKey,
        authority.shopSlots,
      )
      .run();
    if (!result.success) return json({ error: "storefront_unavailable" }, 503);
    if (result.meta?.changes !== 1) {
      const collision = await environment.DB.prepare(
        "SELECT workspace_id FROM storefront WHERE storefront_id = ?1",
      )
        .bind(storefrontId)
        .first<{ workspace_id: string }>();
      if (collision) return json({ error: "storefront_conflict" }, 409);
      return json({ error: "storefront_limit_reached" }, 403);
    }
  } catch {
    return json({ error: "storefront_conflict" }, 409);
  }
  return json({ storefrontId, status: "ready" }, 201);
}
