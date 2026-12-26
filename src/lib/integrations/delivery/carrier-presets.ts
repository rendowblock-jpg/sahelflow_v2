/**
 * Curated 1-click Algerian courier presets for SahelFlow's canonical transport
 * protocols (Yalidine Group v1 + EcoTrack / NOEST white-label network).
 *
 * Adding a new Algerian courier brand requires zero new adapter boilerplate:
 * pick the preset in Settings → Delivery Integrations and paste the seller's
 * API token.
 */

export interface YalidineGroupPreset {
  id: string;
  carrierName: string;
  apiBaseUrl: string;
  regionHint: string;
}

export const YALIDINE_GROUP_PRESETS: readonly YalidineGroupPreset[] = [
  {
    id: "yalidine",
    carrierName: "Yalidine Express",
    apiBaseUrl: "https://api.yalidine.app/v1",
    regionHint: "National (69 wilayas via 58 hubs)",
  },
  {
    id: "guepex",
    carrierName: "Guepex",
    apiBaseUrl: "https://api.guepex.app/v1",
    regionHint: "National Express & Stop-Desk",
  },
  {
    id: "yalitec",
    carrierName: "Yalitec",
    apiBaseUrl: "https://api.yalitec.app/v1",
    regionHint: "Fulfillment & COD Express",
  },
  {
    id: "easyandspeed",
    carrierName: "Easy & Speed",
    apiBaseUrl: "https://api.easyandspeed.app/v1",
    regionHint: "National COD Network",
  },
] as const;

export const ALLOWED_YALIDINE_GROUP_ORIGINS = new Set<string>(
  YALIDINE_GROUP_PRESETS.map((preset) => new URL(preset.apiBaseUrl).origin),
);

export interface EcoTrackCarrierPreset {
  id: string;
  carrierName: string;
  dialect: "ecotrack-v1" | "noest-profile";
  createOrderUrl: string;
  validateOrderUrl?: string;
  trackingsUrl?: string;
  feesUrl?: string;
}

function v1Preset(id: string, carrierName: string, origin: string): EcoTrackCarrierPreset {
  const base = origin.replace(/\/+$/, "");
  return {
    id,
    carrierName,
    dialect: "ecotrack-v1",
    createOrderUrl: `${base}/api/v1/create/order`,
  };
}

export const ECOTRACK_CARRIER_PRESETS: readonly EcoTrackCarrierPreset[] = [
  {
    id: "noest",
    carrierName: "NOEST Express",
    dialect: "noest-profile",
    createOrderUrl: "https://app.noest-dz.com/api/public/create/order",
    validateOrderUrl: "https://app.noest-dz.com/api/public/validate/order",
    trackingsUrl: "https://app.noest-dz.com/api/public/get/trackings/info",
    feesUrl: "https://app.noest-dz.com/api/public/fees",
  },
  v1Preset("dhd", "DHD Livraison", "https://platform.dhd-dz.com"),
  v1Preset("anderson", "Anderson Logistics", "https://anderson-ecommerce.ecotrack.dz"),
  v1Preset("worldexpress", "World Express", "https://worldexpress.ecotrack.dz"),
  v1Preset("conexlog", "Conexlog", "https://conexlog.ecotrack.dz"),
  v1Preset("msmgo", "MSM Go", "https://msmgo.ecotrack.dz"),
  v1Preset("48hexpress", "48H Express", "https://48hr.ecotrack.dz"),
  v1Preset("ecorapid", "EcoRapid", "https://ecorapid.ecotrack.dz"),
  v1Preset("golivri", "Golivri", "https://golivri.ecotrack.dz"),
  v1Preset("zimou", "Zimou Express", "https://zimou.ecotrack.dz"),
  v1Preset("kazitour", "Kazitour Livraison", "https://kazitour.ecotrack.dz"),
  v1Preset("osen", "Osen Express", "https://osen.ecotrack.dz"),
  v1Preset("packers", "Packers DZ", "https://packers.ecotrack.dz"),
  v1Preset("elogistia", "Elogistia", "https://elogistia.ecotrack.dz"),
  v1Preset("ecomdelivery", "E-com Delivery", "https://ecom-delivery.ecotrack.dz"),
  v1Preset("mdmexpress", "MDM Express", "https://mdmexpress.ecotrack.dz"),
  v1Preset("terminal", "Terminal Delivery", "https://terminal.ecotrack.dz"),
  v1Preset("speedy", "Speedy Express DZ", "https://speedy.ecotrack.dz"),
  v1Preset("navex", "Navex Delivery", "https://navex.ecotrack.dz"),
  v1Preset("bpost", "B-Post DZ", "https://bpost.ecotrack.dz"),
  v1Preset("khadamat", "Khadamat Express", "https://khadamat.ecotrack.dz"),
  v1Preset("flash", "Flash Delivery DZ", "https://flash.ecotrack.dz"),
  v1Preset("sama", "Sama Express", "https://sama.ecotrack.dz"),
  v1Preset("amana", "Amana Express", "https://amana.ecotrack.dz"),
  v1Preset("atlasdelivery", "Atlas Delivery", "https://atlas.ecotrack.dz"),
  v1Preset("saharaexpress", "Sahara Express", "https://sahara.ecotrack.dz"),
  v1Preset("vitesse", "Vitesse DZ", "https://vitesse.ecotrack.dz"),
  v1Preset("rocket", "Rocket Delivery", "https://rocket.ecotrack.dz"),
  v1Preset("arexpress", "AR Express", "https://arexpress.ecotrack.dz"),
  v1Preset("rexpress", "R-Express DZ", "https://rexpress.ecotrack.dz"),
  v1Preset("djamila", "Djamila Express", "https://djamila.ecotrack.dz"),
  v1Preset("prodelivery", "Pro Delivery DZ", "https://prodelivery.ecotrack.dz"),
] as const;
