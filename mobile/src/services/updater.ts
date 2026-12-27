import { fromBase64, sha256Hex } from "@/crypto/e2ee";

/**
 * Verified Android APK Auto-Updater (Audit P1-24):
 * - Queries dedicated mobile releases (never repo `/releases/latest/`, which belongs to Desktop).
 * - Strictly pins `apkUrl` and `latest-android.json` origin + path prefix to
 *   `https://github.com/rendowblock-jpg/sahelflow_v2/releases/download/sahelflow-mobile-v...`.
 * - Enforces strict semver + prerelease comparison AND monotonic `versionCode`.
 * - Downloads APK bytes locally and verifies exact SHA-256 against `manifest.sha256`
 *   before permitting Android installation / sharing (fail closed on mismatch).
 */

export interface AndroidReleaseManifest {
  version: string;
  versionCode: number;
  apkUrl: string;
  sha256: string;
  notes?: string;
}

const PINNED_RELEASE_PREFIX =
  "https://github.com/rendowblock-jpg/sahelflow_v2/releases/download/sahelflow-mobile-v";
const MOBILE_TAG_REGEX = /^sahelflow-mobile-v([0-9]+\.[0-9]+\.[0-9]+)$/;
const SHA256_HEX = /^[0-9a-f]{64}$/i;
const STRICT_SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

export function isPinnedApkUrl(url: string): boolean {
  if (!url.startsWith(PINNED_RELEASE_PREFIX)) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === "github.com" &&
      /^\/rendowblock-jpg\/sahelflow_v2\/releases\/download\/sahelflow-mobile-v\d+\.\d+\.\d+\/SahelFlow-Mobile-\d+\.\d+\.\d+\.apk$/.test(
        parsed.pathname,
      )
    );
  } catch {
    return false;
  }
}

export function isPinnedManifestAssetUrl(url: string): boolean {
  if (!url.startsWith(PINNED_RELEASE_PREFIX)) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === "github.com" &&
      /^\/rendowblock-jpg\/sahelflow_v2\/releases\/download\/sahelflow-mobile-v\d+\.\d+\.\d+\/latest-android\.json$/.test(
        parsed.pathname,
      )
    );
  } catch {
    return false;
  }
}

export function compareSemver(a: string, b: string): number {
  const ma = STRICT_SEMVER.exec(a.trim());
  const mb = STRICT_SEMVER.exec(b.trim());
  if (!ma || !mb) return 0;
  for (let i = 1; i <= 3; i += 1) {
    const diff = Number(ma[i]) - Number(mb[i]);
    if (diff !== 0) return diff;
  }
  const preA = ma[4];
  const preB = mb[4];
  if (!preA && !preB) return 0;
  if (!preA && preB) return 1; // Stable > prerelease
  if (preA && !preB) return -1;
  const partsA = preA!.split(".");
  const partsB = preB!.split(".");
  const len = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < len; i += 1) {
    const segA = partsA[i];
    const segB = partsB[i];
    if (segA === undefined) return -1;
    if (segB === undefined) return 1;
    const numA = /^\d+$/.test(segA) ? Number(segA) : null;
    const numB = /^\d+$/.test(segB) ? Number(segB) : null;
    if (numA !== null && numB !== null) {
      if (numA !== numB) return numA - numB;
    } else if (segA !== segB) {
      return segA < segB ? -1 : 1;
    }
  }
  return 0;
}

function validateManifest(raw: Partial<AndroidReleaseManifest>): AndroidReleaseManifest | null {
  if (
    typeof raw.version !== "string" ||
    !STRICT_SEMVER.test(raw.version) ||
    typeof raw.apkUrl !== "string" ||
    !isPinnedApkUrl(raw.apkUrl) ||
    typeof raw.sha256 !== "string" ||
    !SHA256_HEX.test(raw.sha256.trim()) ||
    !Number.isSafeInteger(Number(raw.versionCode)) ||
    Number(raw.versionCode) < 1
  ) {
    return null;
  }
  return {
    version: raw.version.trim(),
    versionCode: Number(raw.versionCode),
    apkUrl: raw.apkUrl.trim(),
    sha256: raw.sha256.trim().toLowerCase(),
    notes: typeof raw.notes === "string" ? raw.notes : undefined,
  };
}

interface GithubReleaseEntry {
  tag_name?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: Array<{ name?: string; browser_download_url?: string }>;
}

export async function checkForApkUpdate(params: {
  manifestUrl: string;
  currentVersion: string;
  currentVersionCode?: number;
  fetchImpl?: typeof fetch;
}): Promise<{ available: boolean; release?: AndroidReleaseManifest; error?: string }> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const currentVersionCode = params.currentVersionCode ?? 1;

  try {
    const parsedUrl = new URL(params.manifestUrl);
    if (parsedUrl.protocol !== "https:") {
      return { available: false, error: "INSECURE_MANIFEST_URL" };
    }
    const res = await fetchImpl(params.manifestUrl, {
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return { available: false, error: `HTTP_${res.status}` };
    const body = (await res.json()) as unknown;

    let manifestRaw: Partial<AndroidReleaseManifest> | null = null;
    if (Array.isArray(body)) {
      // GitHub Releases API feed — select highest non-draft mobile release tag
      const candidates = (body as GithubReleaseEntry[])
        .filter(
          (r) =>
            !r.draft &&
            !r.prerelease &&
            typeof r.tag_name === "string" &&
            MOBILE_TAG_REGEX.test(r.tag_name),
        )
        .sort((a, b) => {
          const va = MOBILE_TAG_REGEX.exec(a.tag_name!)?.[1] ?? "0.0.0";
          const vb = MOBILE_TAG_REGEX.exec(b.tag_name!)?.[1] ?? "0.0.0";
          return compareSemver(vb, va);
        });
      const latest = candidates[0];
      const manifestAsset = latest?.assets?.find(
        (a) =>
          a.name === "latest-android.json" &&
          typeof a.browser_download_url === "string" &&
          isPinnedManifestAssetUrl(a.browser_download_url),
      );
      if (!manifestAsset?.browser_download_url) {
        return { available: false };
      }
      const mRes = await fetchImpl(manifestAsset.browser_download_url, {
        headers: { Accept: "application/json" },
      });
      if (!mRes.ok) return { available: false, error: `MANIFEST_HTTP_${mRes.status}` };
      manifestRaw = (await mRes.json()) as Partial<AndroidReleaseManifest>;
    } else if (body && typeof body === "object") {
      manifestRaw = body as Partial<AndroidReleaseManifest>;
    }

    if (!manifestRaw) return { available: false };
    const manifest = validateManifest(manifestRaw);
    if (!manifest) return { available: false, error: "INVALID_MANIFEST" };

    const isNewerSemver = compareSemver(manifest.version, params.currentVersion) > 0;
    const isNewerCode = manifest.versionCode > currentVersionCode;
    if (isNewerSemver && isNewerCode) {
      return { available: true, release: manifest };
    }
    return { available: false };
  } catch {
    return { available: false, error: "NETWORK_ERROR" };
  }
}

export async function downloadAndVerifyApk(params: {
  release: AndroidReleaseManifest;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; localUri?: string; sha256: string } | { ok: false; error: string }> {
  const { release } = params;
  if (!isPinnedApkUrl(release.apkUrl) || !SHA256_HEX.test(release.sha256)) {
    return { ok: false, error: "UNTRUSTED_RELEASE_MANIFEST" };
  }

  // Test/Node path when fetchImpl is injected
  if (params.fetchImpl) {
    try {
      const res = await params.fetchImpl(release.apkUrl);
      if (!res.ok) return { ok: false, error: `DOWNLOAD_HTTP_${res.status}` };
      const bytes = new Uint8Array(await res.arrayBuffer());
      const actual = sha256Hex(bytes);
      if (actual !== release.sha256.toLowerCase()) {
        return { ok: false, error: "SHA256_MISMATCH" };
      }
      return { ok: true, sha256: actual };
    } catch {
      return { ok: false, error: "DOWNLOAD_FAILED" };
    }
  }

  // Native Android path via expo-file-system + expo-sharing
  try {
    const FileSystem = await import("expo-file-system");
    const Sharing = await import("expo-sharing");
    const baseDir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
    if (!baseDir) return { ok: false, error: "STORAGE_UNAVAILABLE" };
    const targetUri = `${baseDir}SahelFlow-Mobile-${release.version}.apk`;

    const download = await FileSystem.downloadAsync(release.apkUrl, targetUri);
    if (download.status !== 200) {
      await FileSystem.deleteAsync(targetUri, { idempotent: true });
      return { ok: false, error: `DOWNLOAD_HTTP_${download.status}` };
    }

    const base64Body = await FileSystem.readAsStringAsync(targetUri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    const actualSha256 = sha256Hex(fromBase64(base64Body));
    if (actualSha256 !== release.sha256.toLowerCase()) {
      await FileSystem.deleteAsync(targetUri, { idempotent: true });
      return { ok: false, error: "SHA256_MISMATCH" };
    }

    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(targetUri, {
        mimeType: "application/vnd.android.package-archive",
        dialogTitle: `Install SahelFlow Mobile v${release.version}`,
      });
    }
    return { ok: true, localUri: targetUri, sha256: actualSha256 };
  } catch {
    return { ok: false, error: "DOWNLOAD_FAILED" };
  }
}
