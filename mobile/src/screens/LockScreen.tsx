import React, { useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Fingerprint, Lock } from "lucide-react-native";

import { ActionButton, GlassCard } from "@/components/ui/Primitives";
import { useI18n } from "@/i18n/I18nContext";
import {
  isBiometricHardwareAvailable,
  promptBiometricUnlock,
  verifyPinCode,
} from "@/services/biometrics";
import { useAppStore } from "@/state/AppStoreContext";
import { useTheme } from "@/theme/ThemeContext";
import { radius, spacing } from "@/theme/tokens";

export function LockScreen() {
  const { palette } = useTheme();
  const { t } = useI18n();
  const { unlockApp } = useAppStore();

  const [pin, setPin] = useState("");
  const [error, setError] = useState(false);
  const [bioAvailable, setBioAvailable] = useState(false);

  useEffect(() => {
    void (async () => {
      const ok = await isBiometricHardwareAvailable();
      setBioAvailable(ok);
      if (ok) {
        const authed = await promptBiometricUnlock(t("lock.biometric"));
        if (authed) unlockApp();
      }
    })();
  }, [t, unlockApp]);

  async function handlePinSubmit() {
    const valid = await verifyPinCode(pin);
    if (valid) {
      setError(false);
      unlockApp();
    } else {
      setError(true);
      setPin("");
    }
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]}>
      <View style={styles.center}>
        <View style={[styles.iconWrap, { backgroundColor: palette.primarySoft }]}>
          <Lock size={34} color={palette.primary} />
        </View>
        <Text style={[styles.title, { color: palette.text }]}>{t("lock.title")}</Text>
        <Text style={[styles.sub, { color: palette.textMuted }]}>{t("lock.subtitle")}</Text>

        <GlassCard style={styles.card}>
          {bioAvailable ? (
            <ActionButton
              label={t("lock.biometric")}
              icon={<Fingerprint size={20} color={palette.primaryForeground} />}
              onPress={() => {
                void promptBiometricUnlock(t("lock.biometric")).then((ok) => {
                  if (ok) unlockApp();
                });
              }}
            />
          ) : null}

          <TextInput
            value={pin}
            onChangeText={(v) => {
              setError(false);
              setPin(v.replace(/\D/g, "").slice(0, 8));
            }}
            placeholder={t("lock.pinPlaceholder")}
            placeholderTextColor={palette.textSubtle}
            keyboardType="number-pad"
            secureTextEntry
            style={[
              styles.input,
              {
                backgroundColor: palette.bg,
                borderColor: error ? palette.danger : palette.borderStrong,
                color: palette.text,
              },
            ]}
          />
          {error ? (
            <Text style={{ color: palette.danger, fontSize: 13, fontWeight: "700", textAlign: "center" }}>
              {t("lock.wrongPin")}
            </Text>
          ) : null}
          <ActionButton
            label={t("lock.unlock")}
            variant={bioAvailable ? "secondary" : "primary"}
            disabled={pin.length < 4}
            onPress={() => void handlePinSubmit()}
          />
        </GlassCard>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: spacing.xl,
    gap: 12,
  },
  iconWrap: {
    width: 72,
    height: 72,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  title: { fontSize: 22, fontWeight: "900" },
  sub: { fontSize: 13.5, textAlign: "center", maxWidth: 300 },
  card: { width: "100%", marginTop: 12, gap: 12 },
  input: {
    borderWidth: 1.5,
    borderRadius: radius.md,
    paddingVertical: 14,
    paddingHorizontal: 16,
    fontSize: 18,
    textAlign: "center",
    letterSpacing: 6,
  },
});
