import React from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import * as Haptics from "expo-haptics";
import { CloudLightning, Link2, RefreshCw, Wifi } from "lucide-react-native";

import { useI18n } from "@/i18n/I18nContext";
import type { AppConnectionMode } from "@/storage/types";
import { useTheme } from "@/theme/ThemeContext";
import { radius, spacing } from "@/theme/tokens";

export function GlassCard({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { palette } = useTheme();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: palette.surface,
          borderColor: palette.border,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function StatusPill({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "success" | "warning" | "danger" | "info" | "primary";
}) {
  const { palette } = useTheme();
  const colors = {
    neutral: { bg: palette.surfaceSoft, fg: palette.textMuted },
    success: { bg: palette.successSoft, fg: palette.success },
    warning: { bg: palette.warningSoft, fg: palette.warning },
    danger: { bg: palette.dangerSoft, fg: palette.danger },
    info: { bg: palette.infoSoft, fg: palette.info },
    primary: { bg: palette.primarySoft, fg: palette.primary },
  }[tone];

  return (
    <View style={[styles.pill, { backgroundColor: colors.bg }]}>
      <Text style={[styles.pillText, { color: colors.fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export function ActionButton({
  label,
  onPress,
  variant = "primary",
  size = "md",
  icon,
  loading = false,
  disabled = false,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "ghost" | "danger" | "success";
  size?: "sm" | "md";
  icon?: React.ReactNode;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { palette } = useTheme();
  const bg =
    variant === "primary"
      ? palette.primary
      : variant === "danger"
        ? palette.dangerSoft
        : variant === "success"
          ? palette.successSoft
          : variant === "secondary"
            ? palette.surfaceSoft
            : "transparent";
  const fg =
    variant === "primary"
      ? palette.primaryForeground
      : variant === "danger"
        ? palette.danger
        : variant === "success"
          ? palette.success
          : palette.text;
  const borderColor = variant === "ghost" ? palette.borderStrong : "transparent";

  return (
    <Pressable
      disabled={disabled || loading}
      onPress={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
        onPress();
      }}
      style={({ pressed }) => [
        styles.btn,
        size === "sm" ? styles.btnSm : styles.btnMd,
        {
          backgroundColor: bg,
          borderColor,
          borderWidth: variant === "ghost" ? 1 : 0,
          opacity: disabled ? 0.45 : pressed ? 0.82 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        <>
          {icon}
          <Text style={[styles.btnText, size === "sm" && styles.btnTextSm, { color: fg }]}>
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

export function ModeBanner({
  mode,
  queuedCount,
  conflictCount = 0,
  syncing,
  onSync,
  onExitDemo,
}: {
  mode: AppConnectionMode;
  queuedCount: number;
  conflictCount?: number;
  syncing: boolean;
  onSync: () => void;
  onExitDemo?: () => void;
}) {
  const { palette } = useTheme();
  const { t, isRtl } = useI18n();

  const isAutonomous = mode === "autonomous_pc_off";
  const isOnline = mode === "pc_online";
  const isDemo = mode === "demo";
  const bg = isOnline
    ? palette.successSoft
    : isAutonomous
      ? palette.warningSoft
      : palette.primarySoft;
  const fg = isOnline ? palette.success : isAutonomous ? palette.warning : palette.primary;
  const label = isOnline
    ? t("mode.pcOnline")
    : isAutonomous
      ? t("mode.autonomous")
      : t("mode.demo");

  return (
    <View style={{ gap: 8 }}>
      <View
        style={[
          styles.banner,
          {
            backgroundColor: bg,
            borderColor: fg,
            flexDirection: isRtl ? "row-reverse" : "row",
          },
        ]}
      >
        {isOnline ? <Wifi size={15} color={fg} /> : <CloudLightning size={15} color={fg} />}
        <View style={{ flex: 1 }}>
          <Text
            style={[
              styles.bannerText,
              { color: fg, textAlign: isRtl ? "right" : "left" },
            ]}
            numberOfLines={2}
          >
            {label}
          </Text>
          {queuedCount > 0 ? (
            <Text
              style={[
                styles.bannerSub,
                { color: palette.textMuted, textAlign: isRtl ? "right" : "left" },
              ]}
            >
              {queuedCount} {t("mode.pendingOutbox")}
            </Text>
          ) : null}
          {conflictCount > 0 ? (
            <Text
              style={[
                styles.bannerSub,
                { color: palette.danger, fontWeight: "800", textAlign: isRtl ? "right" : "left" },
              ]}
            >
              {conflictCount} {t("mode.conflictOutbox")}
            </Text>
          ) : null}
        </View>
        <Pressable
          onPress={onSync}
          disabled={syncing}
          style={[styles.syncBtn, { backgroundColor: palette.surface }]}
        >
          {syncing ? (
            <ActivityIndicator size="small" color={fg} />
          ) : (
            <RefreshCw size={15} color={fg} />
          )}
        </Pressable>
      </View>

      {isDemo && onExitDemo ? (
        <ActionButton
          label={t("mode.exitDemo")}
          size="sm"
          variant="secondary"
          icon={<Link2 size={14} color={palette.primary} />}
          onPress={onExitDemo}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.lg,
  },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    alignSelf: "flex-start",
  },
  pillText: {
    fontSize: 11.5,
    fontWeight: "800",
  },
  btn: {
    borderRadius: radius.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  btnMd: {
    paddingVertical: 13,
    paddingHorizontal: 16,
  },
  btnSm: {
    paddingVertical: 9,
    paddingHorizontal: 12,
  },
  btnText: {
    fontSize: 14.5,
    fontWeight: "800",
  },
  btnTextSm: {
    fontSize: 12.5,
  },
  banner: {
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: "center",
    gap: 10,
  },
  bannerText: {
    fontSize: 12.5,
    fontWeight: "800",
    lineHeight: 17,
  },
  bannerSub: {
    fontSize: 11.5,
    marginTop: 2,
  },
  syncBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
});
