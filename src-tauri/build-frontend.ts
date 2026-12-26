/**
 * SahelFlow — Tauri production frontend build (cross-platform)
 *
 * Run by Tauri's `beforeBuildCommand`. Produces:
 *   1. Next.js standalone server (.next/standalone/) + arranges static assets
 *   2. Resources bundle (src-tauri/resources/standalone/) for Tauri to package
 *   3. Compiled WhatsApp sidecar binary (src-tauri/binaries/sahelflow-whatsapp-<triple>)
 *
 * Cross-platform: works on Windows, macOS, and Linux (uses Bun, not bash).
 */

import { execFileSync, execSync } from "child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "fs";
import { resolve } from "path";
import { prepareDesktopBuildContext } from "../scripts/desktop-build-context";
import { writeBootSetForTree } from "../scripts/boot-set-nft";
import { writeStandaloneManifest } from "../scripts/standalone-manifest";

const ROOT = process.cwd();
const GREEN = "\x1b[0;32m";
const YELLOW = "\x1b[0;33m";
const NC = "\x1b[0m";
const PINNED_BUN_VERSION = "1.3.14";
const RUNTIME_BOOTSTRAP_MARKER = "// SahelFlow desktop runtime bootstrap";
const APP_VERSION = (
  JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")) as {
    version?: unknown;
  }
).version;
if (typeof APP_VERSION !== "string") {
  throw new Error("package.json version is missing during desktop build");
}

function ok(msg: string) { console.log(`${GREEN}✅ ${msg}${NC}`); }
function step(msg: string) { console.log(`${YELLOW}── ${msg} ──${NC}`); }

function hardenStandaloneServer(source: string): string {
  if (source.includes(RUNTIME_BOOTSTRAP_MARKER)) return source;

  let insertionOffset = 0;
  if (source.startsWith("#!")) {
    const lineEnd = source.indexOf("\n");
    if (lineEnd < 0) {
      throw new Error("Standalone server contains an invalid unterminated shebang");
    }
    insertionOffset = lineEnd + 1;
  }

  const afterShebang = source.slice(insertionOffset);
  const strictDirective = /^(?:["']use strict["'];?\r?\n)/.exec(afterShebang);
  if (strictDirective) insertionOffset += strictDirective[0].length;

  const bootstrap = `${RUNTIME_BOOTSTRAP_MARKER}\nprocess.env.NEXT_TELEMETRY_DISABLED ??= "1";\n`;
  return `${source.slice(0, insertionOffset)}${bootstrap}${source.slice(insertionOffset)}`;
}

if (process.platform !== "win32" || process.arch !== "x64") {
  throw new Error("The SahelFlow internal candidate build supports Windows x64 only");
}
if (process.versions.bun !== PINNED_BUN_VERSION) {
  throw new Error(
    `Build Bun must be ${PINNED_BUN_VERSION}, found ${process.versions.bun ?? "not Bun"}`,
  );
}

// Keep the generated lockfile's root package identity synchronized with the
// committed Cargo.toml version before any later --locked Rust proof or Tauri
// packaging step. The helper is fail-closed: it reparses both states and allows
// only the local sahelflow package version to change.
step("0a. Synchronize generated Cargo root package identity");
execSync("bun run scripts/sync-cargo-root-lock.ts", {
  stdio: "inherit",
  cwd: ROOT,
});
ok("Cargo root lock identity synchronized");

// The installed candidate must never depend on a developer PATH runtime.
step("0. Prepare pinned Windows runtime");
execSync("bun run scripts/prepare-runtime.ts", {
  stdio: "inherit",
  cwd: ROOT,
});
ok("Pinned runtime prepared");

// ── 1. Next.js standalone build ──────────────────────────────────────────────
step("1. Next.js standalone build");
// The canonical package build explicitly selects Webpack. Next.js imports
// server route modules while collecting build metadata, so provide a complete,
// disposable ShopContext that lives below the OS temporary directory. The
// installed server receives its real authority tuple from Tauri at runtime.
const buildContext = prepareDesktopBuildContext();
try {
  execSync("bun run build", {
    stdio: "inherit",
    cwd: ROOT,
    env: {
      ...process.env,
      ...buildContext.env,
      NODE_OPTIONS: "--max-old-space-size=4096",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  });
} finally {
  buildContext.cleanup();
}
ok("Next.js build complete");

// ── 2. Arrange static + public into standalone ──────────────────────────────
step("2. Arrange static + public into standalone");
const standaloneDir = resolve(ROOT, ".next", "standalone");
const staticDir = resolve(ROOT, ".next", "static");
const publicDir = resolve(ROOT, "public");

if (!existsSync(standaloneDir)) {
  console.error("❌ .next/standalone not found. Build may have failed.");
  process.exit(1);
}

// Copy .next/static → .next/standalone/.next/static
if (existsSync(staticDir)) {
  const standaloneStaticDir = resolve(standaloneDir, ".next", "static");
  mkdirSync(resolve(standaloneDir, ".next"), { recursive: true });
  cpSync(staticDir, standaloneStaticDir, { recursive: true });
  ok("Copied .next/static → standalone");
}

// Copy public/ → .next/standalone/public/
if (existsSync(publicDir)) {
  const standalonePublicDir = resolve(standaloneDir, "public");
  cpSync(publicDir, standalonePublicDir, { recursive: true });
  ok("Copied public → standalone");
}

// Copy control-plane storefront edge assets (fonts, template CSS, 69-wilaya communes, JS)
// so Store Studio renders pixel-for-pixel production storefronts 100% offline.
const storefrontAssetsDir = resolve(ROOT, "control-plane", "storefront", "public", "_sf");
if (existsSync(storefrontAssetsDir)) {
  const standaloneSfDir = resolve(standaloneDir, "public", "_sf");
  mkdirSync(resolve(standaloneDir, "public"), { recursive: true });
  cpSync(storefrontAssetsDir, standaloneSfDir, { recursive: true });
  ok("Copied storefront _sf assets → standalone/public/_sf");
}

// Copy src/lib/i18n/locales → .next/standalone/src/lib/i18n/locales.
//
// i18n-server.ts resolves the seller dictionaries at runtime via
// `resolve(process.cwd(), "src/lib/i18n/locales", "<locale>.json")` and the
// standalone server.js chdir()s to the standalone root at boot, so the
// packaged artifact must carry the JSONs at that exact relative path.
// `outputFileTracingIncludes` in next.config.ts normally places them through
// route tracing; this copy is the deterministic belt-and-suspenders so the
// installed server can never depend on tracing heuristics alone. A missing
// source directory is a broken checkout — fail the build closed instead of
// shipping an artifact whose server components would render dotted keys.
const localesDir = resolve(ROOT, "src", "lib", "i18n", "locales");
const requiredLocales = ["ar.json", "en.json", "fr.json"] as const;
for (const localeFile of requiredLocales) {
  if (!existsSync(resolve(localesDir, localeFile))) {
    throw new Error(
      `Server locale dictionary is missing from the checkout: ${resolve(localesDir, localeFile)}`,
    );
  }
}
const standaloneLocalesDir = resolve(standaloneDir, "src", "lib", "i18n", "locales");
mkdirSync(standaloneLocalesDir, { recursive: true });
cpSync(localesDir, standaloneLocalesDir, { recursive: true });
ok("Copied src/lib/i18n/locales → standalone");

// The installed desktop intentionally gives the mandatory server a tiny,
// deterministic environment with no user-profile variables. Next telemetry
// otherwise tries to discover profile state that is irrelevant to this local
// application server and differs from the direct packaged-runtime smoke. Make
// the standalone artifact self-contained instead of weakening the launcher
// environment boundary. Preserve any shebang and strict-mode directive prologue.
const standaloneServer = resolve(standaloneDir, "server.js");
if (!existsSync(standaloneServer)) {
  throw new Error(`Standalone server entry is missing: ${standaloneServer}`);
}
const serverSource = readFileSync(standaloneServer, "utf8");
writeFileSync(standaloneServer, hardenStandaloneServer(serverSource), "utf8");
ok("Hardened standalone runtime bootstrap");

const rotationWorker = resolve(standaloneDir, "sahelflow-rotate-master-key.cjs");
execFileSync(
  process.execPath,
  [
    "build",
    "scripts/rotate-master-key.ts",
    "--target=node",
    // Bun's Node target defaults to ESM. The installed worker has a .cjs
    // authority name, so make the emitted module format explicit instead of
    // asking Node to parse an ESM bundle as CommonJS.
    "--format=cjs",
    // This is a separate installed entrypoint, so Next's standalone tracer has
    // not proven that its package imports are present. Bundle the worker's
    // ordinary JavaScript dependencies and leave only Prisma external: Prisma
    // must resolve its generated client beside the exact packaged native
    // engine selected by PRISMA_QUERY_ENGINE_LIBRARY at runtime.
    "--external=@prisma/client",
    "--conditions=react-server",
    `--outfile=${rotationWorker}`,
  ],
  { stdio: "inherit", cwd: ROOT },
);
if (!existsSync(rotationWorker)) {
  throw new Error(`Protected rotation worker is missing: ${rotationWorker}`);
}
ok("Bundled protected installation-root rotation worker");

// boot-set.json lists the files the first page opens, in order, so the shell can warm
// exactly those. It must exist BEFORE the tree hash below or the installed-tree check
// would see an unlisted file. Derived from Next's own file traces: no Windows trace needed.
const bootSet = writeBootSetForTree(standaloneDir, { buildRoot: ROOT });
if (bootSet.written) {
  ok(`Boot set: ${bootSet.manifest.fileCount} files; ${bootSet.manifest.totalBytes} bytes`);
} else {
  console.warn(
    `Boot set skipped: ${bootSet.manifest.fileCount} files / ${bootSet.manifest.totalBytes} bytes is over the limit; the shell will use the old walk`,
  );
}
const standaloneManifest = writeStandaloneManifest(standaloneDir, APP_VERSION);
ok(
  `Standalone manifest: ${standaloneManifest.fileCount} files; ${standaloneManifest.treeSha256}`,
);

// ── 3. Copy standalone → src-tauri/resources/standalone ─────────────────────
step("3. Copy standalone → src-tauri/resources/standalone");
const resDir = resolve(ROOT, "src-tauri", "resources", "standalone");
const placeholderPath = resolve(resDir, ".gitkeep");
if (!existsSync(placeholderPath)) {
  throw new Error(`Tracked standalone placeholder is missing before build: ${placeholderPath}`);
}
const placeholderBytes = readFileSync(placeholderPath);
if (existsSync(resDir)) {
  rmSync(resDir, { recursive: true, force: true });
}
mkdirSync(resDir, { recursive: true });
cpSync(standaloneDir, resDir, { recursive: true });
// Restore the exact existing working-tree bytes, including its current checkout
// line endings, so replacing generated resources never dirties the placeholder.
writeFileSync(placeholderPath, placeholderBytes);
ok("Copied standalone → src-tauri/resources/standalone");

// ── 4. Compile WhatsApp sidecar (Bun → standalone binary) ───────────────────
step("4. Compile WhatsApp sidecar");
try {
  execSync("bun run build:sidecar", { stdio: "inherit", cwd: ROOT });
  ok("Sidecar compiled");
} catch (err) {
  console.error("❌ Sidecar compilation failed — Tauri build cannot proceed.");
  console.error("   The externalBin is required for the production bundle.");
  console.error("   Fix the compilation error above and re-run.");
  process.exit(1);
}

ok("Frontend build complete");
