import type { StorefrontTemplateId } from "./presentation-types";

export interface StorefrontTemplatePreset {
  primaryColor: string;
  accentColor: string;
  backgroundColor: string;
  surfaceColor: string;
  textColor: string;
}

export const STOREFRONT_TEMPLATE_PRESETS: Readonly<Record<StorefrontTemplateId, StorefrontTemplatePreset>> = {
  sahara: {
    primaryColor: "#7C3F22",
    accentColor: "#F0A35E",
    backgroundColor: "#FFF8F1",
    surfaceColor: "#FFFFFF",
    textColor: "#211A17",
  },
  atlas: {
    primaryColor: "#155E75",
    accentColor: "#22A06B",
    backgroundColor: "#F5F8FA",
    surfaceColor: "#FFFFFF",
    textColor: "#111827",
  },
  oasis: {
    primaryColor: "#2F6B4F",
    accentColor: "#D97706",
    backgroundColor: "#F4F7F2",
    surfaceColor: "#FFFFFF",
    textColor: "#17201B",
  },
  // PRIME: the product alone on a lit stage. Forest-black page, brass for the one action, bone for text.
  prime: {
    primaryColor: "#C8A25B",
    accentColor: "#ECD29A",
    backgroundColor: "#07120E",
    surfaceColor: "#0E1F17",
    textColor: "#EFEAE0",
  },
  // SOUK: modern flagship multi-product boutique. Crisp porcelain page, midnight slate hero & ink, emerald craft accent.
  souk: {
    primaryColor: "#0F172A",
    accentColor: "#059669",
    backgroundColor: "#FFFFFF",
    surfaceColor: "#F8FAFC",
    textColor: "#0F172A",
  },
  // NOIR: midnight luxury maison. Deep obsidian velvet, champagne gold action, silk ivory text.
  noir: {
    primaryColor: "#D8C39E",
    accentColor: "#B58E52",
    backgroundColor: "#09090B",
    surfaceColor: "#131210",
    textColor: "#F5F0E6",
  },
  // LUMEN: titanium pearl precision hardware showcase. Soft studio paper, obsidian ink, sapphire cobalt precision accent.
  lumen: {
    primaryColor: "#0B0F17",
    accentColor: "#2563EB",
    backgroundColor: "#F5F7FA",
    surfaceColor: "#FFFFFF",
    textColor: "#0B0F17",
  },
  // ATELIER: Parisian warm ivory editorial lookbook. Warm alabaster linen, espresso ink, burnt terracotta action, sage accent.
  atelier: {
    primaryColor: "#7C3218",
    accentColor: "#596643",
    backgroundColor: "#F7F3EC",
    surfaceColor: "#FFFFFF",
    textColor: "#1F1915",
  },
  // PULSE: obsidian velocity COD drop. Deep carbon stage, luminous ruby crimson conversion action, amber velocity highlight.
  pulse: {
    primaryColor: "#C81E45",
    accentColor: "#F59E0B",
    backgroundColor: "#090B10",
    surfaceColor: "#121620",
    textColor: "#F8FAFC",
  },
  // BLOOM: botanical velvet couture. Deep velvet burgundy hero stage flowing into luminous porcelain rose & deep rose primary.
  bloom: {
    primaryColor: "#8F1739",
    accentColor: "#E5A0B8",
    backgroundColor: "#FCF8FA",
    surfaceColor: "#FFFFFF",
    textColor: "#220B14",
  },
  // REEL: black cinema. No accent colour of its own: the product's colourways are the colour.
  reel: {
    primaryColor: "#F1EFEA",
    accentColor: "#D9D4C7",
    backgroundColor: "#09090A",
    surfaceColor: "#141416",
    textColor: "#F1EFEA",
  },
};
