const { withAndroidManifest } = require("@expo/config-plugins");

/**
 * Expo config plugin (Audit P1-27):
 * Hardens AndroidManifest.xml so Google Drive AutoBackup and device-to-device
 * backup NEVER extract local SQLite databases or app files.
 */
function withDisableAndroidBackup(config) {
  return withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    if (!manifest.$) manifest.$ = {};
    if (!manifest.$["xmlns:tools"]) {
      manifest.$["xmlns:tools"] = "http://schemas.android.com/tools";
    }
    const app = manifest.application?.[0];
    if (app) {
      if (!app.$) app.$ = {};
      app.$["android:allowBackup"] = "false";
      app.$["android:fullBackupContent"] = "false";
      const existingReplace = String(app.$["tools:replace"] ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      for (const attr of ["android:allowBackup", "android:fullBackupContent"]) {
        if (!existingReplace.includes(attr)) {
          existingReplace.push(attr);
        }
      }
      app.$["tools:replace"] = existingReplace.join(",");
    }
    return modConfig;
  });
}

module.exports = withDisableAndroidBackup;
