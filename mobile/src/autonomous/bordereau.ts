import { wilayaByCode } from "@/data/algeria-wilayas";
import type { MobileOrder } from "@/storage/types";

// Standard ISO/IEC 15417 Code128B bar-width patterns (indices 0..106) — exact Desktop parity
const CODE128_PATTERNS: readonly string[] = [
  "212222","222122","222221","121223","121322","131222","122213","122312","132212","221213",
  "221312","231212","112232","122132","122231","113222","123122","123221","223211","221132",
  "221231","213212","223112","312131","311222","321122","321221","312212","322112","322211",
  "212123","212321","232121","111323","131123","131321","112313","132113","132311","211313",
  "231113","231311","112133","112331","132131","113123","113321","133121","313121","211331",
  "231131","213113","213311","213131","311123","311321","331121","312113","312311","332111",
  "314111","221411","431111","111224","111422","121124","121421","141122","141221","112214",
  "112412","122114","122411","142112","142211","241211","221114","413111","241112","134111",
  "111242","121142","121241","114212","124112","124211","411212","421112","421211","212141",
  "214121","412121","111143","111341","131141","114113","114311","411113","411311","113141",
  "114131","311141","411131","211412","211214","211232","2331112",
];

function escHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Genuine ISO/IEC 15417 Code128B SVG barcode encoder (Audit P2-4) —
 * scannable by commercial 1D laser/camera warehouse & carrier return scanners.
 */
export function buildCode128BSvg(raw: string): string {
  const stripped = raw.replace(/[^\x20-\x7E]/g, "").trim();
  const clean = stripped.length > 0 ? stripped.slice(0, 64) : "SAHELFLOW";
  const codes: number[] = [104]; // Start Code B
  let checksum = 104;
  for (let i = 0; i < clean.length; i += 1) {
    const code = clean.charCodeAt(i) - 32;
    codes.push(code);
    checksum += code * (i + 1);
  }
  codes.push(checksum % 103);
  codes.push(106); // Stop pattern

  let x = 10; // Quiet zone (10X)
  const rects: string[] = [];
  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code] ?? "";
    for (let i = 0; i < pattern.length; i += 1) {
      const w = Number(pattern[i]);
      if (i % 2 === 0) {
        rects.push(`<rect x="${x}" y="0" width="${w}" height="48" fill="#000"/>`);
      }
      x += w;
    }
  }
  const totalWidth = x + 10;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} 48" preserveAspectRatio="none" width="100%" height="52" aria-label="${escHtml(clean)}">${rects.join("")}</svg>`;
}

/**
 * Generates an Algerian 100x150mm A6 COD thermal shipping label HTML with scannable Code128B barcode.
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
      ${buildCode128BSvg(tracking)}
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
