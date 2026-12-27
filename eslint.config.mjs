import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

// ════════════════════════════════════════════════════════════════════════════
// SahelFlow ESLint config — AAA engineering standards
// (Design system Section 12.2: "No AI Slop" — strict types, no console.log,
//  exhaustive switches, prefer const)
// ════════════════════════════════════════════════════════════════════════════

const eslintConfig = [
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    rules: {
      // AAA: zero `any` in production code
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-non-null-assertion": "warn",
      // No console.log in production paths (use structured logger)
      "no-console": ["warn", { allow: ["warn", "error"] }],
      // Stale closures/effects are a real defect class in inbox/socket/queue
      // hooks. Warn-only: surfaces in Actions logs without failing the gate.
      "react-hooks/exhaustive-deps": "warn",
      // Prefer const
      "prefer-const": "error",
      // Next.js: no typo warnings suppressed
      "@next/next/no-html-link-for-pages": "off",
    },
  },
  // Server routes must use the structured logger (`src/lib/logger.ts`) —
  // never bare console. Verified zero console.* in src/app/api at introduction.
  // NOTE: flat-config merges rule options index-wise, so the base allow-list
  // must be restated here. The sentinel matches no real console method, which
  // bans every console.* call in server routes (`allow: []` is schema-invalid).
  {
    files: ["src/app/api/**/*.ts", "src/app/api/**/*.tsx"],
    rules: {
      "no-console": ["error", { allow: ["__use_structured_logger__"] }],
    },
  },
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
      "src-tauri/**",
      "playwright-report/**",
      "test-results/**",
      "coverage/**",
      "prisma/migrations/**",
      "data/**",
      "scripts/**",
      "sidecars/**",
      // Storefront public files: minified build output of scripts/storefront-public-build.ts (page, Noir and Reel scripts, hashed styles, fonts).
      // The source they are built from stays linted; web/public-build.test.ts pins both halves.
      "control-plane/storefront/public/**",
      // CommonJS files: the rule block above names react-hooks/exhaustive-deps for every file, but eslint-config-next
      // defines the react-hooks plugin only for js/jsx/mjs/ts/tsx/mts/cts, so ONE .cjs file makes `eslint .` stop with
      // "could not find plugin react-hooks" for the whole repository. tests/eslint-cjs-contract.test.ts pins this.
      "**/*.cjs",
      // Static marketing site (sahelflow.com): plain build script + assets
      "marketing/**",
      // Standalone SahelFlow Mobile Companion APK workspace (isolated CI & lint)
      "mobile/**",
      // Agent tooling (standalone bun scripts, not app code)
      "sf-audit/**",
      "sf-browser/**",
      "sf-seed/**",
      "sf-db/**",
      "sf-license/**",
      "sf-port/**",
      "sb-db/**",
    ],
  },
];

export default eslintConfig;
