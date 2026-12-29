import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const read = (path: string) =>
  readFileSync(resolve(process.cwd(), "src", path), "utf8").replace(/\r\n/g, "\n");

describe("Slice 5 UX Polish settings contracts", () => {
  it("gives the Settings sidebar generous bottom scroll padding so the last item never clips (UX-P0-06)", () => {
    const ws = read("components/settings/settings-workspace.tsx");
    expect(ws).toContain("overflow-y-auto px-3 pb-8 pt-1");
  });

  it("renders a Store icon instead of raw 'store' text in ShopsPanel (UX-P0-10)", () => {
    const shops = read("components/settings/shops-panel.tsx");
    expect(shops).toContain('rawIcon.toLowerCase() === "store"');
    expect(shops).toContain("<Store className=");
  });

  it("does not expose raw crontab or x-cron-secret instructions in DailyReportPanel (UX-P0-10)", () => {
    const reports = read("components/settings/daily-report-panel.tsx");
    expect(reports).not.toContain("x-cron-secret");
    expect(reports).not.toContain("0 9 * * *");
  });

  it("keeps raw workspace and device IDs behind a collapsed support details disclosure (UX-P0-10)", () => {
    const sec = read("components/settings/security-authority-panel.tsx");
    expect(sec).toContain('data-security-support-details="true"');
    expect(sec).toContain("<details");
  });

  it("removes the stranded floating Database icon tile from DemoDataPanel (UX-P2-09)", () => {
    const demo = read("components/settings/demo-data-panel.tsx");
    expect(demo).not.toContain("IconTile");
  });

  it("enforces dir='ltr' on API key and pixel token inputs (UX-P0-11)", () => {
    const ai = read("components/settings/ai-key-panel.tsx");
    const pixel = read("components/settings/meta-pixel-panel.tsx");
    expect(ai).toContain('dir="ltr"');
    expect(pixel).toContain('dir="ltr"');
  });
});
