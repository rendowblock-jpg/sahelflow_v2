import type { ExpoConfig, ConfigContext } from "expo/config";

const APP_VERSION = "1.0.0";
const ANDROID_VERSION_CODE = 1;

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "SahelFlow",
  slug: "sahelflow-mobile",
  version: APP_VERSION,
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
    versionCode: ANDROID_VERSION_CODE,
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
      "https://github.com/rendowblock-jpg/sahelflow_v2/releases/latest/download/latest-android.json",
    supportsRtl: true,
  },
});
