# SahelFlow Mobile Companion (Android APK)

Standalone, native **React Native (Expo Prebuild Android)** mobile companion engineered for Algerian COD e-commerce sellers — completely isolated from the Windows desktop build, dependencies, and CI workflows.

## Key Capabilities
- **Autonomous PC-Off Engine (Zero Lost Sales):**
  - Direct cloud storefront receipt ingestion from `shop.sahelflow.com` decrypted inside Android Keystore.
  - Direct native HTTP courier dispatch (**Yalidine, Guepex, ZR Express, EcoTrack, NOEST**) with Smart Carrier Comparator + idempotent `command.deliveries.record_direct` reconciliation so the Windows PC never creates duplicate shipments when it wakes.
  - Built-in **100×150mm A6 COD Bordereau PDF** generator with inline barcode + native Android share/print.
  - Direct **Meta WhatsApp Cloud API (BYOK)** sending + 1-tap `wa.me/213...` fallback + offline/BYOK **Darija AI Order Extraction**.
- **Native Hardware & Security:**
  - Audited `@noble/curves` Ed25519 + X25519 + AES-256-GCM E2EE vault backed by Android Keystore (`expo-secure-store`).
  - Fingerprint / Face biometric unlock (`expo-local-authentication`) + PIN fallback.
  - Native Camera scanner (`expo-camera`) for both **2-second PC QR Pairing** and **Warehouse Return Barcode Scanning**.
  - Local SQLite operational mirror (`expo-sqlite`) + idempotent offline outbox.
  - Signed GitHub Releases APK auto-updater (`latest-android.json`).

## Local Commands
```bash
cd mobile
npm ci --legacy-peer-deps
npm run typecheck
npm test
npx expo prebuild --platform android --clean
```

## Isolated GitHub Actions Workflows
- **CI:** `.github/workflows/mobile-ci.yml` — runs only on `mobile/**` changes (TypeScript, unit tests, real Android Gradle APK build).
- **Signed APK Release:** `.github/workflows/mobile-release.yml` — manual dispatch or `mobile-v*` tag; builds, signs, and publishes `SahelFlow-Mobile-vX.Y.Z.apk` + `latest-android.json`.
  - Production signing secrets (optional; falls back to ephemeral internal signing key if unset):
    - `ANDROID_KEYSTORE_BASE64`
    - `ANDROID_KEYSTORE_PASSWORD`
    - `ANDROID_KEY_ALIAS`
    - `ANDROID_KEY_PASSWORD`
