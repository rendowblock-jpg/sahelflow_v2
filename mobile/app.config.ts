import type { ExpoConfig, ConfigContext } from "expo/config";

export const DEFAULT_APP_VERSION = "1.1.0";
export const DEFAULT_ANDROID_VERSION_CODE = 2;
export const MAX_ANDROID_VERSION_CODE = 2_100_000_000;

const SEMVER_PATTERN = /^[0-9]+\.[0-9]+\.[0-9]+$/;
const POSITIVE_INT_PATTERN = /^[1-9][0-9]*$/;

export interface MobileReleaseMetadata {
  version: string;
  versionCode: number;
}

export function resolveMobileReleaseMetadata(
  env: Readonly<Record<string, string | undefined>> = process.env,
): MobileReleaseMetadata {
  const rawVersion = env.SF_MOBILE_VERSION?.trim();
  const version = rawVersion && rawVersion.length > 0 ? rawVersion : DEFAULT_APP_VERSION;
  if (!SEMVER_PATTERN.test(version)) {
    throw new Error(
      `Invalid SF_MOBILE_VERSION "${version}": expected strict X.Y.Z semver (e.g. 1.1.0).`,
    );
  }

  const rawVersionCode = env.SF_MOBILE_VERSION_CODE?.trim();
  let versionCode = DEFAULT_ANDROID_VERSION_CODE;
  if (rawVersionCode && rawVersionCode.length > 0) {
    if (!POSITIVE_INT_PATTERN.test(rawVersionCode)) {
      throw new Error(
        `Invalid SF_MOBILE_VERSION_CODE "${rawVersionCode}": expected a positive integer (e.g. 2).`,
      );
    }
    const parsed = Number.parseInt(rawVersionCode, 10);
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_ANDROID_VERSION_CODE) {
      throw new Error(
        `Invalid SF_MOBILE_VERSION_CODE "${rawVersionCode}": must be between 1 and ${MAX_ANDROID_VERSION_CODE}.`,
      );
    }
    versionCode = parsed;
  }

  return { version, versionCode };
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const { version, versionCode } = resolveMobileReleaseMetadata(process.env);
  return {
    ...config,
    name: "SahelFlow",
    slug: "sahelflow-mobile",
    version,
    orientation: "portrait",
    scheme: "sahelflow",
    userInterfaceStyle: "automatic",
    icon: "./assets/icon.png",
    splash: {
      image: "./assets/splash-icon.png",
      resizeMode: "contain",
      backgroundColor: "#0A0F1A",
    },
    android: {
      package: "com.sahelflow.mobile",
      versionCode,
      adaptiveIcon: {
        foregroundImage: "./assets/adaptive-icon.png",
        backgroundColor: "#0A0F1A",
      },
      permissions: [
        "android.permission.CAMERA",
        "android.permission.USE_BIOMETRIC",
        "android.permission.USE_FINGERPRINT",
        "android.permission.VIBRATE",
        "android.permission.POST_NOTIFICATIONS",
        "android.permission.INTERNET",
        "android.permission.ACCESS_NETWORK_STATE",
      ],
    },
    ios: {
      bundleIdentifier: "com.sahelflow.mobile",
      supportsTablet: false,
      infoPlist: {
        NSCameraUsageDescription:
          "SahelFlow uses the camera to scan your PC pairing QR code and delivery return barcodes.",
        NSFaceIDUsageDescription:
          "SahelFlow uses biometrics to protect your store orders and carrier credentials.",
      },
    },
    plugins: [
      "./plugins/withDisableAndroidBackup",
      [
        "expo-camera",
        {
          cameraPermission:
            "Allow SahelFlow to scan PC pairing QR codes and return parcel barcodes.",
        },
      ],
      [
        "expo-local-authentication",
        {
          faceIDPermission:
            "Allow SahelFlow to unlock your encrypted business vault with biometrics.",
        },
      ],
      "expo-secure-store",
      "expo-sqlite",
      [
        "expo-notifications",
        {
          color: "#10B981",
        },
      ],
    ],
    extra: {
      relayBaseUrl: process.env.EXPO_PUBLIC_RELAY_URL ?? "https://connect.sahelflow.com",
      storefrontBaseUrl: process.env.EXPO_PUBLIC_STOREFRONT_URL ?? "https://shop.sahelflow.com",
      releasesApiUrl:
        process.env.EXPO_PUBLIC_MOBILE_RELEASES_URL ??
        "https://api.github.com/repos/rendowblock-jpg/sahelflow_v2/releases?per_page=20",
      versionCode,
      supportsRtl: true,
    },
  };
};
