import { wilayaByCode } from "@/data/algeria-wilayas";
import type { MobileOrder } from "@/storage/types";

function escHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Deterministic visual 1D barcode bars (SVG) for A6 thermal labels.
 * Encodes tracking characters into crisp high-contrast vertical modules.
 */
function buildBarcodeSvg(code: string): string {
  const safe = code.trim() || "SAHELFLOW";
  let x = 8;
  const rects: string[] = [];
  // Start guard
  rects.push(`<rect x="${x}" y="4" width="2" height="44" fill="#000"/>`);
  x += 4;
  rects.push(`<rect x="${x}" y="4" width="1" height="44" fill="#000"/>`);
  x += 3;

  for (let i = 0; i < safe.length; i += 1) {
    const ch = safe.charCodeAt(i);
    for (let bit = 0; bit < 6; bit += 1) {
      const wide = ((ch >> bit) & 1) === 1;
      const w = wide ? 2.6 : 1.3;
      if (bit % 2 === 0) {
        rects.push(`<rect x="${x.toFixed(1)}" y="4" width="${w}" height="44" fill="#000"/>`);
      }
      x += w + 1.1;
    }
  }
  // End guard
  rects.push(`<rect x="${x.toFixed(1)}" y="4" width="2" height="44" fill="#000"/>`);
  const width = Math.ceil(x + 10);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 52" width="100%" height="52">${rects.join("")}</svg>`;
}

/**
 * Generates an Algerian 100x150mm A6 COD thermal shipping label HTML.
 */
export function buildA6BordereauHtml(order: MobileOrder, shopName: string): string {
  const wilaya = wilayaByCode(order.wilayaCode);
  const tracking = order.trackingNumber ?? order.orderNumber;
  const modeLabel = order.deliveryMode === "stopdesk" ? "STOP-DESK" : "DOMICILE";
  const carrierLabel = (order.carrierId ?? "COD").toUpperCase().replace("_", " ");
  const itemsHtml = order.items
    .map(
      (i) =>
        `<div class="item"><span>${escHtml(i.productName)}</span><b>×${i.quantity}</b></div>`,
    )
    .join("");

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8"/>
<style>
  @page { size: 100mm 150mm; margin: 4mm; }
  * { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }
  body { margin: 0; color: #000; background: #fff; font-size: 11px; }
  .sheet { border: 2px solid #000; border-radius: 6px; padding: 8px; }
  .head { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #000; padding-bottom: 6px; margin-bottom: 8px; }
  .brand { font-size: 14px; font-weight: 900; }
  .badge { background: #000; color: #fff; padding: 3px 8px; font-weight: 800; border-radius: 4px; font-size: 10px; }
  .wilaya-row { display: flex; align-items: center; justify-content: space-between; background: #f1f5f9; border: 1.5px solid #000; border-radius: 4px; padding: 6px 8px; margin-bottom: 8px; }
  .wilaya-code { font-size: 24px; font-weight: 900; }
  .wilaya-name { font-size: 13px; font-weight: 800; text-align: right; }
  .box { border: 1px solid #000; border-radius: 4px; padding: 6px 8px; margin-bottom: 7px; }
  .label { font-size: 9px; text-transform: uppercase; color: #475569; font-weight: 700; margin-bottom: 2px; }
  .val { font-size: 12px; font-weight: 800; }
  .phone { font-size: 14px; font-weight: 900; letter-spacing: 0.5px; }
  .item { display: flex; justify-content: space-between; padding: 2px 0; border-bottom: 1px dashed #cbd5e1; }
  .cod { background: #000; color: #fff; border-radius: 5px; padding: 8px; text-align: center; margin: 8px 0; }
  .cod small { display: block; font-size: 9px; letter-spacing: 1px; opacity: 0.85; }
  .cod strong { font-size: 20px; font-weight: 900; }
  .barcode { text-align: center; padding-top: 4px; }
  .barcode code { display: block; font-size: 12px; font-weight: 800; letter-spacing: 1px; margin-top: 2px; }
</style>
</head>
<body>
  <div class="sheet">
    <div class="head">
      <div>
        <div class="brand">${escHtml(shopName)}</div>
        <div>Ref: <b>${escHtml(order.orderNumber)}</b></div>
      </div>
      <div class="badge">${escHtml(carrierLabel)} · ${modeLabel}</div>
    </div>

    <div class="wilaya-row">
      <div class="wilaya-code">${escHtml(wilaya.code)}</div>
      <div class="wilaya-name">
        <div>${escHtml(wilaya.fr)} — ${escHtml(wilaya.ar)}</div>
        <div style="font-size:11px;font-weight:600;">${escHtml(order.commune)}</div>
      </div>
    </div>

    <div class="box">
      <div class="label">Destinataire / الزبون</div>
      <div class="val">${escHtml(order.customerName)}</div>
      <div class="phone">${escHtml(order.customerPhone)}</div>
      <div style="margin-top:3px;">${escHtml(order.address || order.commune)}</div>
    </div>

    <div class="box">
      <div class="label">Contenu / المحتوى</div>
      ${itemsHtml}
    </div>

    <div class="cod">
      <small>MONTANT À ENCAISSER (COD)</small>
      <strong>${order.totalDzd.toLocaleString("fr-DZ")} DA</strong>
    </div>

    <div class="barcode">
      ${buildBarcodeSvg(tracking)}
      <code>${escHtml(tracking)}</code>
    </div>
  </div>
</body>
</html>`;
}

/**
 * Renders the 100x150mm A6 bordereau to PDF on Android and opens the native share/print sheet.
 */
export async function shareA6BordereauPdf(
  order: MobileOrder,
  shopName: string,
): Promise<{ ok: boolean; uri?: string }> {
  try {
    const Print = await import("expo-print");
    const Sharing = await import("expo-sharing");
    const html = buildA6BordereauHtml(order, shopName);
    const { uri } = await Print.printToFileAsync({
      html,
      width: 283,
      height: 425,
    });
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(uri, {
        mimeType: "application/pdf",
        dialogTitle: `Bordereau ${order.trackingNumber ?? order.orderNumber}`,
      });
    }
    return { ok: true, uri };
  } catch {
    return { ok: false };
  }
}
