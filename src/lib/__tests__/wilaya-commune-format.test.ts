import { describe, expect, it } from "vitest";
import { formatWilayaCommune } from "@/lib/wilaya-display";

describe("formatWilayaCommune (UX-P1-09)", () => {
  it("deduplicates chief-town communes matching the wilaya across Arabic and Latin", () => {
    expect(formatWilayaCommune("Skikda", "Skikda", "ar")).toBe("سكيكدة");
    expect(formatWilayaCommune("21", "Skikda", "ar")).toBe("سكيكدة");
    expect(formatWilayaCommune("سكيكدة", "سكيكدة", "ar")).toBe("سكيكدة");
    expect(formatWilayaCommune("Alger", "Alger", "ar")).toBe("الجزائر");
    expect(formatWilayaCommune("Oran", "Oran", "fr")).toBe("Oran");
  });

  it("preserves distinct communes separated by a middle dot", () => {
    expect(formatWilayaCommune("Alger", "Bab Ezzouar", "ar")).toBe(
      "الجزائر · Bab Ezzouar",
    );
    expect(formatWilayaCommune("16", "Hydra", "fr")).toBe("Alger · Hydra");
  });

  it("returns null when wilaya is empty and bare wilaya when commune is empty", () => {
    expect(formatWilayaCommune(null, "Hydra", "ar")).toBeNull();
    expect(formatWilayaCommune("Setif", null, "ar")).toBe("سطيف");
  });
});
