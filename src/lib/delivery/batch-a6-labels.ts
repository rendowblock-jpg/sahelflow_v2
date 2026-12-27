/**
 * Print-ready 100mm × 150mm (A6 Thermal) Batch Bordereau Generator.
 *
 * Works across ALL 50+ Algerian carriers with zero external dependencies and
 * includes a genuine scannable Code128B SVG barcode for every tracking ID so
 * warehouse packing & return scanners work out of the box.
 */

import { formatDZD } from "@/lib/utils";

export interface BatchLabelItem {
  deliveryId: string;
  orderNumber: string;
  trackingNumber: string;
  carrierName: string;
  customerName: string;
  customerPhone: string;
  wilaya: string;
  commune: string;
  address: string;
  codAmountDzd: number;
  deliveryMode: "home" | "stopdesk";
  itemsSummary: string;
  notes?: string | null;
  createdAtIso: string;
}

// Standard ISO/IEC 15417 Code128B bar-width patterns (indices 0..106)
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

function escHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Encodes ASCII printable text as a scannable Code128B SVG barcode. */
export function renderCode128Svg(raw: string): string {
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

  let x = 10;
  const rects: string[] = [];
  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code] ?? "";
    for (let i = 0; i < pattern.length; i += 1) {
      const w = Number(pattern[i]);
      if (i % 2 === 0) {
        rects.push(`<rect x="${x}" y="0" width="${w}" height="44" fill="#000"/>`);
      }
      x += w;
    }
  }
  const totalWidth = x + 10;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} 44" preserveAspectRatio="none" style="width:100%;height:48px;display:block" aria-label="${escHtml(clean)}">${rects.join("")}</svg>`;
}

export function renderBatchA6LabelsHtml(
  items: readonly BatchLabelItem[],
  shopName: string,
): string {
  const safeShop = escHtml(shopName || "SahelFlow");
  const pages = items
    .map((item) => {
      const codFormatted = formatDZD(Math.round(item.codAmountDzd), "fr");
      const modeBadge =
        item.deliveryMode === "stopdesk"
          ? `<span class="badge badge--desk">STOP DESK</span>`
          : `<span class="badge badge--home">DOMICILE</span>`;
      const barcode = renderCode128Svg(item.trackingNumber || item.orderNumber);
      const dateStr = item.createdAtIso.slice(0, 10);
      return `<article class="label">
  <header class="hdr">
    <div>
      <div class="shop">${safeShop}</div>
      <div class="meta">${escHtml(item.carrierName)} · ${escHtml(dateStr)}</div>
    </div>
    ${modeBadge}
  </header>
  <section class="barcode-box">
    ${barcode}
    <div class="trk" dir="ltr">${escHtml(item.trackingNumber || item.orderNumber)}</div>
  </section>
  <section class="dest">
    <div class="wilaya">${escHtml(item.wilaya)}</div>
    <div class="commune">${escHtml(item.commune)}</div>
    <div class="addr">${escHtml(item.address)}</div>
  </section>
  <section class="client">
    <div><strong>Client:</strong> ${escHtml(item.customerName)}</div>
    <div><strong>Tél:</strong> <span dir="ltr" class="phone">${escHtml(item.customerPhone)}</span></div>
    <div><strong>Cmd:</strong> <span dir="ltr">${escHtml(item.orderNumber)}</span></div>
  </section>
  <section class="items">
    <div class="items-lbl">Contenu / المنتجات</div>
    <div class="items-val">${escHtml(item.itemsSummary)}</div>
    ${item.notes ? `<div class="notes">Note: ${escHtml(item.notes)}</div>` : ""}
  </section>
  <footer class="cod">
    <span>À ENCAISSER (COD)</span>
    <strong>${escHtml(codFormatted)}</strong>
  </footer>
</article>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<title>Bordereaux A6 (${items.length}) — ${safeShop}</title>
<style>
  *{box-sizing:border-box}
  html,body{margin:0;padding:0;background:#e5e7eb;color:#000;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
  .toolbar{position:sticky;top:0;z-index:10;display:flex;align-items:center;justify-content:space-between;padding:10px 16px;background:#0f172a;color:#fff}
  .toolbar button{padding:8px 16px;border:0;border-radius:8px;background:#10b981;color:#022c22;font-weight:700;cursor:pointer;font-size:14px}
  .sheet{display:grid;gap:14px;padding:16px;justify-items:center}
  .label{width:100mm;min-height:148mm;background:#fff;border:1.5px solid #000;padding:4mm;display:flex;flex-direction:column;justify-content:space-between;gap:2.5mm;page-break-after:always;break-after:page}
  .hdr{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:1.5px solid #000;padding-bottom:2mm}
  .shop{font-size:14pt;font-weight:900;line-height:1.1}
  .meta{font-size:8.5pt;color:#333;margin-top:1mm}
  .badge{padding:1.5mm 3mm;font-size:8.5pt;font-weight:900;border:1.5px solid #000;border-radius:3px}
  .badge--desk{background:#000;color:#fff}
  .badge--home{background:#fff;color:#000}
  .barcode-box{text-align:center;border:1px solid #000;padding:2mm}
  .trk{font-family:ui-monospace,Consolas,monospace;font-size:11pt;font-weight:800;letter-spacing:.08em;margin-top:1mm}
  .dest{border:1.5px solid #000;padding:2.5mm;background:#f8fafc}
  .wilaya{font-size:15pt;font-weight:900;text-transform:uppercase}
  .commune{font-size:11pt;font-weight:700;margin-top:.5mm}
  .addr{font-size:9pt;margin-top:1mm;line-height:1.3}
  .client{font-size:10pt;line-height:1.45;border-bottom:1px dashed #000;padding-bottom:2mm}
  .phone{font-size:11.5pt;font-weight:900;letter-spacing:.04em}
  .items{flex:1;font-size:9pt;line-height:1.35}
  .items-lbl{font-size:7.5pt;font-weight:800;text-transform:uppercase;color:#444;margin-bottom:1mm}
  .notes{margin-top:1.5mm;padding:1.5mm;background:#f1f5f9;border-left:2px solid #000;font-size:8.5pt}
  .cod{display:flex;justify-content:space-between;align-items:center;border:2px solid #000;background:#000;color:#fff;padding:2.5mm 3.5mm}
  .cod span{font-size:9pt;font-weight:700}
  .cod strong{font-size:16pt;font-weight:900}
  @media print{
    @page{size:100mm 150mm;margin:0}
    html,body{background:#fff}
    .toolbar{display:none!important}
    .sheet{display:block;padding:0;gap:0}
    .label{width:100mm;height:150mm;min-height:150mm;border:0;margin:0}
  }
</style>
</head>
<body>
  <div class="toolbar">
    <span>SahelFlow A6 Thermal Labels (${items.length})</span>
    <button type="button" id="sf-print-a6-btn">Print / طباعة A6</button>
  </div>
  <main class="sheet">${pages}</main>
  <script>document.getElementById("sf-print-a6-btn")?.addEventListener("click",function(){window.print();});</script>
</body>
</html>`;
}
