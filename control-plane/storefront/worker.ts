import { checkout } from "./checkout";
import { createStorefront } from "./create-storefront";
import { listReleases } from "./list-releases";
import { checkMedia, deleteMedia, putMedia, sweepOrphanMedia } from "./media";
import { pauseStorefront } from "./pause-storefront";
import { publicStorefront } from "./public-storefront";
import { publishRelease } from "./publish-release";
import { completeReceipt, pollReceipts, pollReceiptsForMobile, receiptStatus } from "./receipts";
import { rollbackRelease } from "./rollback-release";
import { json } from "./shared";
import type { StorefrontWorkerEnvironment } from "./types";
import type { PageContext } from "./web/page-route";

async function health(environment: StorefrontWorkerEnvironment): Promise<Response> {
  try {
    await environment.DB.prepare("SELECT storefront_id FROM storefront LIMIT 1")
      .first<{ storefront_id: string }>();
    await environment.DB.prepare("SELECT receipt_id FROM storefront_receipt LIMIT 1")
      .first<{ receipt_id: string }>();
    await environment.DB.prepare("SELECT operation_id FROM storefront_pause_operation LIMIT 1")
      .first<{ operation_id: string }>();
    return json({ status: "ok" });
  } catch {
    return json({ status: "unavailable" }, 503);
  }
}

export async function handleStorefrontRequest(
  request: Request,
  environment: StorefrontWorkerEnvironment,
  context?: PageContext,
): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "GET" && url.pathname === "/healthz") {
    return health(environment);
  }
  if (request.method === "POST" && url.pathname === "/v1/desktop/storefronts") {
    return createStorefront(request, environment);
  }
  if (request.method === "GET" && url.pathname === "/v1/desktop/storefront/receipts") {
    return pollReceipts(request, environment, url);
  }
  if (request.method === "GET" && url.pathname === "/v1/mobile/storefront/receipts") {
    return pollReceiptsForMobile(request, environment, url);
  }

  const releaseMatch =
    /^\/v1\/desktop\/storefronts\/([A-Za-z0-9][A-Za-z0-9_-]{7,127})\/releases$/.exec(
      url.pathname,
    );
  if (request.method === "POST" && releaseMatch?.[1]) {
    return publishRelease(request, environment, releaseMatch[1]);
  }
  if (request.method === "GET" && releaseMatch?.[1]) {
    return listReleases(request, environment, releaseMatch[1], url);
  }
  const mediaCheckMatch =
    /^\/v1\/desktop\/storefronts\/([A-Za-z0-9][A-Za-z0-9_-]{7,127})\/media\/check$/.exec(url.pathname);
  if (request.method === "POST" && mediaCheckMatch?.[1]) {
    return checkMedia(request, environment, mediaCheckMatch[1]);
  }
  const mediaPutMatch =
    /^\/v1\/desktop\/storefronts\/([A-Za-z0-9][A-Za-z0-9_-]{7,127})\/media\/([0-9a-f]{24})\/(640|1280)$/.exec(url.pathname);
  if (request.method === "PUT" && mediaPutMatch?.[1]) {
    return putMedia(request, environment, mediaPutMatch[1], mediaPutMatch[2] as string, mediaPutMatch[3] as string, url);
  }
  if (request.method === "DELETE" && mediaPutMatch?.[1]) {
    return deleteMedia(request, environment, mediaPutMatch[1], mediaPutMatch[2] as string, mediaPutMatch[3] as string, url);
  }
  const rollbackMatch =
    /^\/v1\/desktop\/storefronts\/([A-Za-z0-9][A-Za-z0-9_-]{7,127})\/rollback$/.exec(
      url.pathname,
    );
  if (request.method === "POST" && rollbackMatch?.[1]) {
    return rollbackRelease(request, environment, rollbackMatch[1]);
  }
  const pauseMatch =
    /^\/v1\/desktop\/storefronts\/([A-Za-z0-9][A-Za-z0-9_-]{7,127})\/pause$/.exec(
      url.pathname,
    );
  if (request.method === "POST" && pauseMatch?.[1]) {
    return pauseStorefront(request, environment, pauseMatch[1]);
  }
  const completeMatch =
    /^\/v1\/desktop\/storefront\/receipts\/([A-Za-z0-9][A-Za-z0-9_-]{7,127})\/result$/.exec(
      url.pathname,
    );
  if (request.method === "POST" && completeMatch?.[1]) {
    return completeReceipt(request, environment, completeMatch[1]);
  }

  const publicMatch = /^\/v1\/storefront\/([a-z0-9][a-z0-9-]{2,62})$/.exec(
    url.pathname,
  );
  if (request.method === "GET" && publicMatch?.[1]) {
    return publicStorefront(environment, publicMatch[1]);
  }
  const checkoutMatch =
    /^\/v1\/storefront\/([a-z0-9][a-z0-9-]{2,62})\/checkout$/.exec(url.pathname);
  if (request.method === "POST" && checkoutMatch?.[1]) {
    return checkout(request, environment, checkoutMatch[1]);
  }
  const receiptMatch =
    /^\/v1\/storefront\/receipts\/([A-Za-z0-9][A-Za-z0-9_-]{7,127})$/.exec(url.pathname);
  if (request.method === "GET" && receiptMatch?.[1]) {
    return receiptStatus(environment, receiptMatch[1], request);
  }
  // The published store itself: GET /<slug>. Loaded on first use so the page
  // renderer is never initialised by a checkout or a desktop call.
  const pageMatch = /^\/([a-z0-9][a-z0-9-]{2,62})\/?$/.exec(url.pathname);
  const productMatch = /^\/([a-z0-9][a-z0-9-]{2,62})\/p\/([A-Za-z0-9][A-Za-z0-9._-]{1,127})\/?$/.exec(url.pathname);
  if ((request.method === "GET" || request.method === "HEAD") && (pageMatch?.[1] || productMatch?.[1])) {
    const { servePublicStorePage } = await import("./web/serve-page");
    return productMatch?.[1]
      ? servePublicStorePage(request, environment, productMatch[1], context, productMatch[2] ?? null)
      : servePublicStorePage(request, environment, pageMatch?.[1] as string, context);
  }
  // The store's legal pages: GET /<slug>/legal/<kind>. Any lowercase kind is routed so an unknown one gets the store's own calm notice, not bare JSON.
  const legalMatch = /^\/([a-z0-9][a-z0-9-]{2,62})\/legal\/([a-z]{1,24})\/?$/.exec(url.pathname);
  if ((request.method === "GET" || request.method === "HEAD") && legalMatch?.[1] && legalMatch[2]) {
    const { servePublicStorePage } = await import("./web/serve-page");
    return servePublicStorePage(request, environment, legalMatch[1], context, null, legalMatch[2]);
  }
  return json({ error: "not_found" }, 404);
}

const worker = {
  fetch: (request: Request, environment: StorefrontWorkerEnvironment, context?: PageContext) =>
    handleStorefrontRequest(request, environment, context),
  scheduled: (_controller: unknown, environment: StorefrontWorkerEnvironment, context?: PageContext) => {
    const task = sweepOrphanMedia(environment);
    if (context) context.waitUntil(task);
    return task;
  },
};

export default worker;
