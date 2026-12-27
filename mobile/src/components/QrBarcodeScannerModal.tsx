import React, { useRef } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Haptics from "expo-haptics";
import { ScanLine, X } from "lucide-react-native";

import { ActionButton } from "@/components/ui/Primitives";
import { useI18n } from "@/i18n/I18nContext";
import { useTheme } from "@/theme/ThemeContext";
import { radius, spacing } from "@/theme/tokens";

export function QrBarcodeScannerModal({
  visible,
  mode,
  onScanned,
  onClose,
}: {
  visible: boolean;
  mode: "pair_qr" | "return_barcode";
  onScanned: (data: string) => void;
  onClose: () => void;
}) {
  const { palette } = useTheme();
  const { t } = useI18n();
  const [permission, requestPermission] = useCameraPermissions();
  const lockedRef = useRef(false);

  if (!visible) return null;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.container, { backgroundColor: "#05070D" }]}>
        <View style={styles.topBar}>
          <Text style={styles.title}>
            {mode === "pair_qr" ? t("scanner.pairTitle") : t("scanner.returnTitle")}
          </Text>
          <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={12}>
            <X size={22} color="#FFF" />
          </Pressable>
        </View>

        {!permission?.granted ? (
          <View style={styles.permBox}>
            <ScanLine size={46} color={palette.primary} />
            <Text style={styles.permText}>{t("scanner.permission")}</Text>
            <ActionButton
              label={t("scanner.grant")}
              onPress={() => void requestPermission()}
              style={{ minWidth: 220 }}
            />
          </View>
        ) : (
          <View style={styles.cameraWrap}>
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              barcodeScannerSettings={{
                barcodeTypes:
                  mode === "pair_qr"
                    ? ["qr"]
                    : ["code128", "code39", "ean13", "qr"],
              }}
              onBarcodeScanned={({ data }) => {
                if (lockedRef.current || !data) return;
                lockedRef.current = true;
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
                  () => undefined,
                );
                onScanned(data);
                setTimeout(() => {
                  lockedRef.current = false;
                }, 1200);
              }}
            />
            <View style={styles.reticleWrap} pointerEvents="none">
              <View
                style={[
                  styles.reticle,
                  mode === "return_barcode" && styles.reticleWide,
                  { borderColor: palette.primary },
                ]}
              />
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: {
    paddingTop: 54,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: { color: "#FFF", fontSize: 16, fontWeight: "800", flex: 1 },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  permBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xxl,
    gap: 18,
  },
  permText: { color: "#CBD5E1", fontSize: 15, textAlign: "center", lineHeight: 22 },
  cameraWrap: { flex: 1, position: "relative" },
  reticleWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  reticle: {
    width: 240,
    height: 240,
    borderRadius: 24,
    borderWidth: 3,
    backgroundColor: "transparent",
  },
  reticleWide: {
    width: 300,
    height: 150,
    borderRadius: 16,
  },
});
