import { Linking } from "react-native";

export interface AndroidReleaseManifest {
  version: string;
  versionCode: number;
  apkUrl: string;
  sha256: string;
  notes?: string;
}

export function compareSemver(a: string, b: string): number {
  const pa = a.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export async function checkForApkUpdate(params: {
  manifestUrl: string;
  currentVersion: string;
  fetchImpl?: typeof fetch;
}): Promise<{ available: boolean; release?: AndroidReleaseManifest }> {
  const fetchImpl = params.fetchImpl ?? fetch;
  try {
    const res = await fetchImpl(params.manifestUrl, {
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return { available: false };
    const manifest = (await res.json()) as Partial<AndroidReleaseManifest>;
    if (!manifest.version || !manifest.apkUrl) return { available: false };
    if (compareSemver(manifest.version, params.currentVersion) > 0) {
      return {
        available: true,
        release: {
          version: manifest.version,
          versionCode: Number(manifest.versionCode) || 1,
          apkUrl: manifest.apkUrl,
          sha256: String(manifest.sha256 ?? ""),
          notes: manifest.notes,
        },
      };
    }
    return { available: false };
  } catch {
    return { available: false };
  }
}

export async function openApkDownload(apkUrl: string): Promise<void> {
  if (!/^https:\/\//i.test(apkUrl)) return;
  await Linking.openURL(apkUrl);
}
