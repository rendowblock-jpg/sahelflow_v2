import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CloudLightning, KeyRound, QrCode, ShieldCheck, Sparkles, Truck } from "lucide-react-native";

import { QrBarcodeScannerModal } from "@/components/QrBarcodeScannerModal";
import { ActionButton, GlassCard, StatusPill } from "@/components/ui/Primitives";
import { useI18n } from "@/i18n/I18nContext";
import { useAppStore } from "@/state/AppStoreContext";
import { useTheme } from "@/theme/ThemeContext";
import { radius, spacing } from "@/theme/tokens";

export function WelcomePairScreen() {
  const { palette } = useTheme();
  const { t, locale, setLocale, isRtl } = useI18n();
  const { enterDemoMode, pairFromCode } = useAppStore();

  const [scannerOpen, setScannerOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const [pairing, setPairing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handlePair(raw: string) {
    setPairing(true);
    setError(null);
    const res = await pairFromCode(raw);
    setPairing(false);
    if (!res.ok) {
      setError(res.error ?? "PAIRING_FAILED");
    }
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={[styles.langRow, { flexDirection: isRtl ? "row-reverse" : "row" }]}>
          <Text style={[styles.brand, { color: palette.text }]}>SahelFlow</Text>
          <View style={[styles.langPills, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            {(["ar", "fr", "en"] as const).map((code) => {
              const active = locale === code;
              return (
                <Pressable
                  key={code}
                  onPress={() => setLocale(code)}
                  style={[
                    styles.langBtn,
                    active && { backgroundColor: palette.primary },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? palette.primaryForeground : palette.textMuted,
                      fontSize: 12,
                      fontWeight: "800",
                    }}
                  >
                    {code.toUpperCase()}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View
          style={[
            styles.heroCard,
            { backgroundColor: palette.heroGradStart, borderColor: palette.borderStrong },
          ]}
        >
          <StatusPill label={t("welcome.badge")} tone="primary" />
          <Text
            style={[
              styles.heroTitle,
              { textAlign: isRtl ? "right" : "left" },
            ]}
          >
            {t("welcome.title")}
          </Text>
          <Text
            style={[
              styles.heroSub,
              { textAlign: isRtl ? "right" : "left" },
            ]}
          >
            {t("welcome.subtitle")}
          </Text>
        </View>

        <GlassCard style={{ gap: 14 }}>
          {[
            { icon: CloudLightning, text: t("welcome.feature1") },
            { icon: Truck, text: t("welcome.feature2") },
            { icon: ShieldCheck, text: t("welcome.feature3") },
          ].map(({ icon: Icon, text }, idx) => (
            <View
              key={idx}
              style={[styles.featureRow, { flexDirection: isRtl ? "row-reverse" : "row" }]}
            >
              <View style={[styles.featureIcon, { backgroundColor: palette.primarySoft }]}>
                <Icon size={18} color={palette.primary} />
              </View>
              <Text
                style={[
                  styles.featureText,
                  { color: palette.text, textAlign: isRtl ? "right" : "left" },
                ]}
              >
                {text}
              </Text>
            </View>
          ))}
        </GlassCard>

        {error ? (
          <View style={[styles.errBox, { backgroundColor: palette.dangerSoft, borderColor: palette.danger }]}>
            <Text style={{ color: palette.danger, fontWeight: "700", fontSize: 13 }}>{error}</Text>
          </View>
        ) : null}

        <View style={{ gap: 10 }}>
          <ActionButton
            label={t("welcome.scanQr")}
            loading={pairing}
            icon={<QrCode size={19} color={palette.primaryForeground} />}
            onPress={() => setScannerOpen(true)}
          />
          <ActionButton
            label={t("welcome.manualCode")}
            variant="secondary"
            icon={<KeyRound size={17} color={palette.text} />}
            onPress={() => setManualOpen((v) => !v)}
          />
          {manualOpen ? (
            <GlassCard style={{ gap: 10 }}>
              <TextInput
                value={codeInput}
                onChangeText={setCodeInput}
                placeholder={t("welcome.manualPlaceholder")}
                placeholderTextColor={palette.textSubtle}
                multiline
                style={[
                  styles.codeInput,
                  {
                    backgroundColor: palette.bg,
                    borderColor: palette.borderStrong,
                    color: palette.text,
                  },
                ]}
              />
              <ActionButton
                label={t("welcome.connectNow")}
                loading={pairing}
                disabled={!codeInput.trim()}
                onPress={() => void handlePair(codeInput)}
              />
            </GlassCard>
          ) : null}
          <ActionButton
            label={t("welcome.tryDemo")}
            variant="ghost"
            icon={<Sparkles size={17} color={palette.primary} />}
            onPress={() => void enterDemoMode()}
          />
        </View>
      </ScrollView>

      <QrBarcodeScannerModal
        visible={scannerOpen}
        mode="pair_qr"
        onClose={() => setScannerOpen(false)}
        onScanned={(data) => {
          setScannerOpen(false);
          void handlePair(data);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: spacing.xl, gap: 18, paddingBottom: 40 },
  langRow: { alignItems: "center", justifyContent: "space-between" },
  brand: { fontSize: 22, fontWeight: "900", letterSpacing: -0.5 },
  langPills: {
    flexDirection: "row",
    borderRadius: radius.pill,
    borderWidth: 1,
    padding: 3,
    gap: 4,
  },
  langBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  heroCard: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.xl,
    gap: 12,
  },
  heroTitle: {
    color: "#F8FAFC",
    fontSize: 24,
    fontWeight: "900",
    lineHeight: 33,
  },
  heroSub: {
    color: "rgba(226, 232, 240, 0.85)",
    fontSize: 14,
    lineHeight: 22,
  },
  featureRow: {
    alignItems: "center",
    gap: 12,
  },
  featureIcon: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  featureText: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: "600",
    lineHeight: 20,
  },
  errBox: {
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  codeInput: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: 12,
    minHeight: 72,
    fontSize: 13,
  },
});
