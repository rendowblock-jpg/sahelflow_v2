import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import createExpoConfig, {
  DEFAULT_ANDROID_VERSION_CODE,
  DEFAULT_APP_VERSION,
  resolveMobileReleaseMetadata,
} from "../../app.config";

const REPO_ROOT = path.resolve(__dirname, "../../..");

describe("mobile/app.config.ts release metadata resolution (P0-10)", () => {
  it("falls back to default version and versionCode when env vars are unset or blank", () => {
    expect(resolveMobileReleaseMetadata({})).toEqual({
      version: DEFAULT_APP_VERSION,
      versionCode: DEFAULT_ANDROID_VERSION_CODE,
    });
    expect(
      resolveMobileReleaseMetadata({
        SF_MOBILE_VERSION: "   ",
        SF_MOBILE_VERSION_CODE: "",
      }),
    ).toEqual({
      version: DEFAULT_APP_VERSION,
      versionCode: DEFAULT_ANDROID_VERSION_CODE,
    });
  });

  it("injects validated SF_MOBILE_VERSION and SF_MOBILE_VERSION_CODE into ExpoConfig", () => {
    const prevVersion = process.env.SF_MOBILE_VERSION;
    const prevCode = process.env.SF_MOBILE_VERSION_CODE;
    try {
      process.env.SF_MOBILE_VERSION = "1.2.3";
      process.env.SF_MOBILE_VERSION_CODE = "17";
      const expoConfig = createExpoConfig({
        config: {},
        projectRoot: path.resolve(REPO_ROOT, "mobile"),
        staticConfigPath: null,
        packageJsonPath: null,
      });
      expect(expoConfig.version).toBe("1.2.3");
      expect(expoConfig.android?.versionCode).toBe(17);
    } finally {
      if (prevVersion === undefined) delete process.env.SF_MOBILE_VERSION;
      else process.env.SF_MOBILE_VERSION = prevVersion;
      if (prevCode === undefined) delete process.env.SF_MOBILE_VERSION_CODE;
      else process.env.SF_MOBILE_VERSION_CODE = prevCode;
    }
  });

  it("rejects malformed SF_MOBILE_VERSION values", () => {
    for (const bad of ["v1.1.0", "1.1", "1.1.0-rc.1", "1.1.0; rm -rf /", "abc"]) {
      expect(() => resolveMobileReleaseMetadata({ SF_MOBILE_VERSION: bad })).toThrow(
        /Invalid SF_MOBILE_VERSION/,
      );
    }
  });

  it("rejects non-positive, non-integer, or out-of-range SF_MOBILE_VERSION_CODE values", () => {
    for (const bad of ["0", "-1", "01", "1.5", "abc", "2100000001"]) {
      expect(() => resolveMobileReleaseMetadata({ SF_MOBILE_VERSION_CODE: bad })).toThrow(
        /Invalid SF_MOBILE_VERSION_CODE/,
      );
    }
  });
});

describe("mobile release & CI workflow supply-chain invariants (P0-1, P0-10, P3-CI)", () => {
  const releaseWorkflow = fs.readFileSync(
    path.join(REPO_ROOT, ".github/workflows/mobile-release.yml"),
    "utf8",
  );
  const ciWorkflow = fs.readFileSync(
    path.join(REPO_ROOT, ".github/workflows/mobile-ci.yml"),
    "utf8",
  );

  it("never promotes Android releases as /releases/latest and refuses to delete/overwrite existing tags", () => {
    expect(releaseWorkflow).toContain("--latest=false");
    expect(releaseWorkflow).not.toContain("gh release delete");
    expect(releaseWorkflow).toContain("gh release view");
    expect(releaseWorkflow).toContain('- "sahelflow-mobile-v*"');
    expect(releaseWorkflow).not.toContain('- "mobile-v*"');
  });

  it("fails closed on missing keystore secrets without ephemeral key generation or CLI/GITHUB_ENV password exposure", () => {
    expect(releaseWorkflow).not.toContain("keytool -genkeypair");
    expect(releaseWorkflow).not.toContain("sahelflow2026");
    expect(releaseWorkflow).not.toContain("ephemeral-internal-keystore");
    expect(releaseWorkflow).not.toContain("-Pandroid.injected.signing.");
    expect(releaseWorkflow).not.toContain("GITHUB_ENV");
    expect(releaseWorkflow).toContain("ANDROID_KEYSTORE_BASE64");
    expect(releaseWorkflow).toContain("chmod 600");
    expect(releaseWorkflow).toContain("shred -u");
  });

  it("avoids raw GitHub expression interpolation inside run scripts and builds latest-android.json via JSON.stringify", () => {
    expect(releaseWorkflow).toContain("JSON.stringify(manifest");
    const lines = releaseWorkflow.split(/\r?\n/);
    let inRunBlock = false;
    let runIndent = 0;
    for (const line of lines) {
      const trimmed = line.trim();
      const indent = line.length - line.trimStart().length;
      if (inRunBlock && trimmed.length > 0 && indent <= runIndent) {
        inRunBlock = false;
      }
      if (/^run:\s*\|/.test(trimmed)) {
        inRunBlock = true;
        runIndent = indent;
        continue;
      }
      if (inRunBlock) {
        expect(line).not.toMatch(/\$\{\{\s*(inputs|github|steps)\./);
      }
    }
  });

  it("pins all GitHub Actions uses references to 40-char commit SHAs in mobile workflows", () => {
    for (const [label, content] of [
      ["mobile-release.yml", releaseWorkflow],
      ["mobile-ci.yml", ciWorkflow],
    ] as const) {
      const usesMatches = [...content.matchAll(/^\s*-?\s*uses:\s*([^\s#]+)/gm)];
      expect(usesMatches.length, `expected uses entries in ${label}`).toBeGreaterThan(0);
      for (const match of usesMatches) {
        const ref = match[1] ?? "";
        expect(ref, `unpinned action in ${label}: ${ref}`).toMatch(/@[0-9a-f]{40}$/);
      }
    }
  });
});
