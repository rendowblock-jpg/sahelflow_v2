import type { StorefrontShippingRule } from "@/lib/storefront/presentation-types";
import wilayasData from "../../../data/wilayas.json";

const WILAYA_CODES = (wilayasData as Array<{ code: number }>).map((w) =>
  String(w.code).padStart(2, "0"),
);

const CAPITAL_RING = new Set(["09", "16", "35", "42"]);
const NORTH_COASTAL = new Set([
  "02", "06", "10", "13", "15", "18", "19", "21", "22", "23",
  "25", "27", "29", "31", "34", "36", "44", "46", "48",
]);
const NEAR_SOUTH = new Set(["03", "11", "30", "39", "47", "51", "55", "57", "58"]);
const DEEP_SOUTH = new Set(["01", "08", "33", "37", "49", "50", "52", "53", "54", "56"]);

export type DzTariffPresetId = "algeria-zones" | "flat-600-400" | "free-all";

export interface DzTariffPreset {
  id: DzTariffPresetId;
  titleAr: string;
  titleFr: string;
  titleEn: string;
  summaryAr: string;
  summaryFr: string;
  summaryEn: string;
}

export const DZ_TARIFF_PRESETS: readonly DzTariffPreset[] = [
  {
    id: "algeria-zones",
    titleAr: "تسعيرة الجزائر الذكية (58 ولاية)",
    titleFr: "Zones Algérie (Yalidine / ZR)",
    titleEn: "Algeria Smart Zones (58 Wilayas)",
    summaryAr: "العاصمة 450 · الشمال 600 · الهضاب 750 · الجنوب 1000–1350 دج",
    summaryFr: "Alger 450 · Nord 600 · Plateaux 750 · Sud 1000–1350 DA",
    summaryEn: "Algiers 450 · North 600 · Plateaus 750 · South 1000–1350 DZD",
  },
  {
    id: "flat-600-400",
    titleAr: "سعر موحّد وطني",
    titleFr: "Tarif unique national",
    titleEn: "National Flat Rate",
    summaryAr: "600 دج للمنزل · 400 دج لمكتب التوصيل (كل الولايات)",
    summaryFr: "600 DA domicile · 400 DA Stop Desk (58 wilayas)",
    summaryEn: "600 DZD Home · 400 DZD Stop Desk (all 58)",
  },
  {
    id: "free-all",
    titleAr: "توصيل مجاني لكل الولايات",
    titleFr: "Livraison gratuite 58 wilayas",
    titleEn: "Free Shipping (58 Wilayas)",
    summaryAr: "0 دج للمنزل والمكتب · مثالي لصفحات الهبوط",
    summaryFr: "0 DA partout · idéal pour les landing pages COD",
    summaryEn: "0 DZD Home & Desk · highest COD conversion",
  },
];

/**
 * Generates a complete, ready-to-publish 116-rule (58 Home + 58 Stop Desk)
 * Algerian COD shipping table in one click.
 */
export function buildDzTariffPreset(preset: DzTariffPresetId): StorefrontShippingRule[] {
  const rules: StorefrontShippingRule[] = [];
  for (const wilayaCode of WILAYA_CODES) {
    let home = 600;
    let desk = 400;
    if (preset === "free-all") {
      home = 0;
      desk = 0;
    } else if (preset === "algeria-zones") {
      if (CAPITAL_RING.has(wilayaCode)) {
        home = 450;
        desk = 300;
      } else if (NORTH_COASTAL.has(wilayaCode)) {
        home = 600;
        desk = 400;
      } else if (NEAR_SOUTH.has(wilayaCode)) {
        home = 1000;
        desk = 700;
      } else if (DEEP_SOUTH.has(wilayaCode)) {
        home = 1350;
        desk = 950;
      } else {
        // High Plateaus & Interior
        home = 750;
        desk = 500;
      }
    }
    rules.push({ wilayaCode, deliveryMode: "home", feeDzd: home });
    rules.push({ wilayaCode, deliveryMode: "desk", feeDzd: desk });
  }
  return rules;
}
