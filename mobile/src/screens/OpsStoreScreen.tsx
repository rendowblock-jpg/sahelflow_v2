import React, { useEffect, useState } from "react";
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Constants from "expo-constants";
import {
  Download,
  Fingerprint,
  Globe,
  Link2,
  Lock,
  LogOut,
  Package,
  ScanBarcode,
  Store,
  X,
} from "lucide-react-native";

import { QrBarcodeScannerModal } from "@/components/QrBarcodeScannerModal";
import { ActionButton, GlassCard, StatusPill } from "@/components/ui/Primitives";
import { useI18n } from "@/i18n/I18nContext";
import {
  clearLockConfig,
  getLockConfig,
  isBiometricHardwareAvailable,
  isValidPinFormat,
  savePinLock,
  updateBiometricPreference,
} from "@/services/biometrics";
import {
  checkForApkUpdate,
  downloadAndVerifyApk,
  type AndroidReleaseManifest,
} from "@/services/updater";
import { useAppStore } from "@/state/AppStoreContext";
import { useTheme } from "@/theme/ThemeContext";
import { radius, spacing, type AccentTheme, type ThemeMode } from "@/theme/tokens";

export function OpsStoreScreen() {
  const { palette, mode, setMode, accent, setAccent } = useTheme();
  const { t, locale, setLocale, isRtl, formatDzd } = useI18n();
  const {
    connectionMode,
    vault,
    products,
    scanReturnBarcode,
    adjustProductStock,
    toggleProductActive,
    toggleStorefrontActive,
    exitDemoMode,
    unpairAndWipe,
  } = useAppStore();

  const [returnScannerOpen, setReturnScannerOpen] = useState(false);
  const [lockEnabled, setLockEnabled] = useState(false);
  const [bioLock, setBioLock] = useState(false);
  const [bioHardware, setBioHardware] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinDraft, setPinDraft] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);

  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [downloadingUpdate, setDownloadingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<AndroidReleaseManifest | null>(null);
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);

  useEffect(() => {
    void Promise.all([getLockConfig(), isBiometricHardwareAvailable()]).then(([cfg, hw]) => {
      setLockEnabled(Boolean(cfg));
      setBioLock(Boolean(cfg?.biometricEnabled));
      setBioHardware(hw);
    });
  }, []);

  async function handleToggleAppLock(next: boolean) {
    if (!next) {
      await clearLockConfig();
      setLockEnabled(false);
      setBioLock(false);
      return;
    }
    setPinDraft("");
    setPinConfirm("");
    setPinError(null);
    setPinModalOpen(true);
  }

  async function handleSaveNewPin() {
    if (!isValidPinFormat(pinDraft) || pinDraft !== pinConfirm) {
      setPinError(t("lock.pinMismatch"));
      return;
    }
    await savePinLock(pinDraft, bioHardware);
    setLockEnabled(true);
    setBioLock(bioHardware);
    setPinModalOpen(false);
  }

  async function handleToggleBiometrics(next: boolean) {
    const ok = await updateBiometricPreference(next);
    if (ok) setBioLock(next);
  }

  async function handleCheckUpdates() {
    setCheckingUpdate(true);
    setUpdateStatus(null);
    const extra = (Constants.expoConfig?.extra ?? {}) as {
      releasesApiUrl?: string;
      versionCode?: number;
    };
    const res = await checkForApkUpdate({
      manifestUrl:
        extra.releasesApiUrl ??
        "https://api.github.com/repos/rendowblock-jpg/sahelflow_v2/releases?per_page=20",
      currentVersion: Constants.expoConfig?.version ?? "1.1.0",
      currentVersionCode: extra.versionCode ?? 2,
    });
    setCheckingUpdate(false);
    if (res.available && res.release) {
      setUpdateInfo(res.release);
      setUpdateStatus(t("ops.updateReady"));
    } else {
      setUpdateStatus(t("ops.upToDate"));
    }
  }

  async function handleDownloadVerifiedApk() {
    if (!updateInfo) return;
    setDownloadingUpdate(true);
    const res = await downloadAndVerifyApk({ release: updateInfo });
    setDownloadingUpdate(false);
    setUpdateStatus(res.ok ? t("ops.updateVerified") : t("ops.updateFailed"));
  }

  const themeLabels: Record<ThemeMode, string> = {
    dark: t("ops.themeDark"),
    light: t("ops.themeLight"),
    system: t("ops.themeSystem"),
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Text
          style={[
            styles.title,
            { color: palette.text, textAlign: isRtl ? "right" : "left" },
          ]}
        >
          {t("ops.title")}
        </Text>

        {/* Camera Barcode Return Scanner */}
        <GlassCard style={{ gap: 10 }}>
          <View style={[styles.row, { flexDirection: isRtl ? "row-reverse" : "row" }]}>
            <View style={[styles.iconBox, { backgroundColor: palette.warningSoft }]}>
              <ScanBarcode size={20} color={palette.warning} />
            </View>
            <View style={{ flex: 1 }}>
              <Text
                style={[
                  styles.cardTitle,
                  { color: palette.text, textAlign: isRtl ? "right" : "left" },
                ]}
              >
                {t("ops.scanReturn")}
              </Text>
              <Text
                style={[
                  styles.cardSub,
                  { color: palette.textMuted, textAlign: isRtl ? "right" : "left" },
                ]}
              >
                {t("ops.scanReturnDesc")}
              </Text>
            </View>
          </View>
          <ActionButton
            label={t("ops.scanReturn")}
            icon={<ScanBarcode size={17} color={palette.primaryForeground} />}
            onPress={() => setReturnScannerOpen(true)}
          />
        </GlassCard>

        {/* Cloud Storefront Live Toggle */}
        <GlassCard>
          <View style={[styles.row, { flexDirection: isRtl ? "row-reverse" : "row" }]}>
            <View style={[styles.iconBox, { backgroundColor: palette.primarySoft }]}>
              <Store size={20} color={palette.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text
                style={[
                  styles.cardTitle,
                  { color: palette.text, textAlign: isRtl ? "right" : "left" },
                ]}
              >
                {t("ops.storefront")}
              </Text>
              <Text
                style={[
                  styles.cardSub,
                  { color: palette.textMuted, textAlign: isRtl ? "right" : "left" },
                ]}
              >
                {vault.storefrontActive ? t("ops.storefrontLive") : t("ops.storefrontPaused")}
              </Text>
            </View>
            <Switch
              value={vault.storefrontActive}
              onValueChange={() => void toggleStorefrontActive()}
              trackColor={{ true: palette.primary, false: palette.surfaceSoft }}
            />
          </View>
        </GlassCard>

        {/* Products & Stock Quick Control */}
        <GlassCard style={{ gap: 12 }}>
          <View style={[styles.row, { flexDirection: isRtl ? "row-reverse" : "row" }]}>
            <Package size={18} color={palette.primary} />
            <Text style={[styles.cardTitle, { color: palette.text }]}>{t("ops.catalog")}</Text>
          </View>
          {products.map((p) => (
            <View
              key={p.id}
              style={[
                styles.prodRow,
                { borderColor: palette.border, flexDirection: isRtl ? "row-reverse" : "row" },
              ]}
            >
              <Pressable onPress={() => void toggleProductActive(p.id)} style={{ flex: 1 }}>
                <Text
                  style={[
                    styles.prodName,
                    {
                      color: p.active ? palette.text : palette.textSubtle,
                      textAlign: isRtl ? "right" : "left",
                    },
                  ]}
                  numberOfLines={1}
                >
                  {p.name}
                </Text>
                <View style={{ flexDirection: isRtl ? "row-reverse" : "row", gap: 8, marginTop: 3 }}>
                  <Text style={{ color: palette.primary, fontWeight: "800", fontSize: 12.5 }}>
                    {formatDzd(p.priceDzd)}
                  </Text>
                  <StatusPill
                    label={p.stock > 0 ? `${p.stock} ${t("ops.inStock")}` : t("ops.outOfStock")}
                    tone={p.stock > 5 ? "success" : p.stock > 0 ? "warning" : "danger"}
                  />
                </View>
              </Pressable>

              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Pressable
                  onPress={() => void adjustProductStock(p.id, -1)}
                  style={[styles.stepBtn, { backgroundColor: palette.surfaceSoft }]}
                >
                  <Text style={{ color: palette.text, fontSize: 16, fontWeight: "900" }}>−</Text>
                </Pressable>
                <Pressable
                  onPress={() => void adjustProductStock(p.id, 1)}
                  style={[styles.stepBtn, { backgroundColor: palette.primarySoft }]}
                >
                  <Text style={{ color: palette.primary, fontSize: 16, fontWeight: "900" }}>+</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </GlassCard>

        {/* Security, Themes & Verified APK Updater */}
        <GlassCard style={{ gap: 14 }}>
          <Text
            style={[
              styles.cardTitle,
              { color: palette.text, textAlign: isRtl ? "right" : "left" },
            ]}
          >
            {t("ops.security")}
          </Text>

          <View style={[styles.row, { flexDirection: isRtl ? "row-reverse" : "row" }]}>
            <Lock size={18} color={palette.primary} />
            <Text style={{ flex: 1, color: palette.text, fontWeight: "700", textAlign: isRtl ? "right" : "left" }}>
              {t("ops.appLock")}
            </Text>
            <Switch
              value={lockEnabled}
              onValueChange={(next) => void handleToggleAppLock(next)}
              trackColor={{ true: palette.primary, false: palette.surfaceSoft }}
            />
          </View>

          {lockEnabled && bioHardware ? (
            <View style={[styles.row, { flexDirection: isRtl ? "row-reverse" : "row" }]}>
              <Fingerprint size={18} color={palette.primary} />
              <Text style={{ flex: 1, color: palette.text, fontWeight: "700", textAlign: isRtl ? "right" : "left" }}>
                {t("ops.biometricLock")}
              </Text>
              <Switch
                value={bioLock}
                onValueChange={(next) => void handleToggleBiometrics(next)}
                trackColor={{ true: palette.primary, false: palette.surfaceSoft }}
              />
            </View>
          ) : null}

          {/* Language */}
          <View style={{ gap: 6 }}>
            <View style={[styles.row, { flexDirection: isRtl ? "row-reverse" : "row" }]}>
              <Globe size={15} color={palette.textMuted} />
              <Text style={{ color: palette.textMuted, fontSize: 12.5, fontWeight: "700" }}>
                {t("ops.language")}
              </Text>
            </View>
            <View style={styles.chipRow}>
              {(["ar", "fr", "en"] as const).map((l) => (
                <Pressable
                  key={l}
                  onPress={() => setLocale(l)}
                  style={[
                    styles.optChip,
                    {
                      backgroundColor: locale === l ? palette.primary : palette.surfaceSoft,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: locale === l ? palette.primaryForeground : palette.text,
                      fontWeight: "800",
                      fontSize: 12.5,
                    }}
                  >
                    {l === "ar" ? "العربية" : l === "fr" ? "Français" : "English"}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>

          {/* Theme Mode */}
          <View style={{ gap: 6 }}>
            <Text
              style={{
                color: palette.textMuted,
                fontSize: 12.5,
                fontWeight: "700",
                textAlign: isRtl ? "right" : "left",
              }}
            >
              {t("ops.themeMode")}
            </Text>
            <View style={styles.chipRow}>
              {(["dark", "light", "system"] as ThemeMode[]).map((m) => (
                <Pressable
                  key={m}
                  onPress={() => setMode(m)}
                  style={[
                    styles.optChip,
                    { backgroundColor: mode === m ? palette.primary : palette.surfaceSoft },
                  ]}
                >
                  <Text
                    style={{
                      color: mode === m ? palette.primaryForeground : palette.text,
                      fontWeight: "800",
                      fontSize: 12,
                    }}
                  >
                    {themeLabels[m]}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>

          {/* Accent Color */}
          <View style={{ gap: 6 }}>
            <Text
              style={{
                color: palette.textMuted,
                fontSize: 12.5,
                fontWeight: "700",
                textAlign: isRtl ? "right" : "left",
              }}
            >
              {t("ops.accent")}
            </Text>
            <View style={styles.chipRow}>
              {(
                [
                  { id: "emerald", hex: "#10B981" },
                  { id: "sky", hex: "#0284C7" },
                  { id: "ruby", hex: "#BE123C" },
                  { id: "slate", hex: "#334155" },
                ] as Array<{ id: AccentTheme; hex: string }>
              ).map((a) => (
                <Pressable
                  key={a.id}
                  onPress={() => setAccent(a.id)}
                  style={[
                    styles.swatch,
                    {
                      backgroundColor: a.hex,
                      borderColor: accent === a.id ? palette.text : "transparent",
                    },
                  ]}
                />
              ))}
            </View>
          </View>

          <ActionButton
            label={
              updateInfo
                ? `${t("ops.updateReady")} (v${updateInfo.version})`
                : t("ops.checkUpdates")
            }
            variant="secondary"
            loading={checkingUpdate || downloadingUpdate}
            icon={<Download size={16} color={palette.text} />}
            onPress={() => {
              if (updateInfo) void handleDownloadVerifiedApk();
              else void handleCheckUpdates();
            }}
          />
          {updateStatus ? (
            <Text style={{ color: palette.primary, fontSize: 12.5, fontWeight: "700", textAlign: "center" }}>
              {updateStatus}
            </Text>
          ) : null}

          {connectionMode === "demo" ? (
            <ActionButton
              label={t("mode.exitDemo")}
              variant="primary"
              icon={<Link2 size={16} color={palette.primaryForeground} />}
              onPress={exitDemoMode}
            />
          ) : (
            <ActionButton
              label={t("ops.unpair")}
              variant="danger"
              icon={<LogOut size={16} color={palette.danger} />}
              onPress={() => {
                Alert.alert(t("ops.unpair"), t("ops.unpairConfirm"), [
                  { text: t("common.cancel"), style: "cancel" },
                  {
                    text: t("common.confirm"),
                    style: "destructive",
                    onPress: () => void unpairAndWipe(),
                  },
                ]);
              }}
            />
          )}
        </GlassCard>
      </ScrollView>

      <Modal
        visible={pinModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setPinModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.pinCard,
              { backgroundColor: palette.bgElevated, borderColor: palette.borderStrong },
            ]}
          >
            <View style={[styles.row, { justifyContent: "space-between", flexDirection: isRtl ? "row-reverse" : "row" }]}>
              <Text style={[styles.cardTitle, { color: palette.text }]}>{t("lock.setupTitle")}</Text>
              <Pressable onPress={() => setPinModalOpen(false)} hitSlop={10}>
                <X size={20} color={palette.textMuted} />
              </Pressable>
            </View>
            <Text style={{ color: palette.textMuted, fontSize: 12.5, textAlign: isRtl ? "right" : "left" }}>
              {t("lock.setupHint")}
            </Text>
            <TextInput
              value={pinDraft}
              onChangeText={(v) => {
                setPinError(null);
                setPinDraft(v.replace(/\D/g, "").slice(0, 8));
              }}
              placeholder={t("lock.pinPlaceholder")}
              placeholderTextColor={palette.textSubtle}
              keyboardType="number-pad"
              secureTextEntry
              style={[
                styles.pinInput,
                { backgroundColor: palette.surface, borderColor: palette.borderStrong, color: palette.text },
              ]}
            />
            <TextInput
              value={pinConfirm}
              onChangeText={(v) => {
                setPinError(null);
                setPinConfirm(v.replace(/\D/g, "").slice(0, 8));
              }}
              placeholder={t("lock.confirmPlaceholder")}
              placeholderTextColor={palette.textSubtle}
              keyboardType="number-pad"
              secureTextEntry
              style={[
                styles.pinInput,
                { backgroundColor: palette.surface, borderColor: palette.borderStrong, color: palette.text },
              ]}
            />
            {pinError ? (
              <Text style={{ color: palette.danger, fontSize: 12.5, fontWeight: "700", textAlign: "center" }}>
                {pinError}
              </Text>
            ) : null}
            <ActionButton
              label={t("common.save")}
              disabled={pinDraft.length < 6 || pinConfirm.length < 6}
              onPress={() => void handleSaveNewPin()}
            />
          </View>
        </View>
      </Modal>

      <QrBarcodeScannerModal
        visible={returnScannerOpen}
        mode="return_barcode"
        onClose={() => setReturnScannerOpen(false)}
        onScanned={(code) => {
          setReturnScannerOpen(false);
          void scanReturnBarcode(code);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: spacing.lg, gap: 14, paddingBottom: 36 },
  title: { fontSize: 22, fontWeight: "900" },
  row: { alignItems: "center", gap: 12 },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  cardTitle: { fontSize: 15.5, fontWeight: "800" },
  cardSub: { fontSize: 12.5, marginTop: 2, lineHeight: 18 },
  prodRow: {
    alignItems: "center",
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  prodName: { fontSize: 14, fontWeight: "700" },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  chipRow: { flexDirection: "row", gap: 8 },
  optChip: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: radius.sm,
    alignItems: "center",
  },
  swatch: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    borderWidth: 3,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.65)",
    justifyContent: "center",
    padding: spacing.xl,
  },
  pinCard: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.xl,
    gap: 12,
  },
  pinInput: {
    borderWidth: 1.5,
    borderRadius: radius.md,
    paddingVertical: 12,
    paddingHorizontal: 14,
    fontSize: 16,
    textAlign: "center",
    letterSpacing: 4,
  },
});
