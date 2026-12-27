import React, { useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Building2, Home, Search, Sparkles, X } from "lucide-react-native";

import { extractOrderFromDarijaText } from "@/autonomous/darija-ai";
import { ActionButton } from "@/components/ui/Primitives";
import { ALGERIA_WILAYAS } from "@/data/algeria-wilayas";
import { useI18n } from "@/i18n/I18nContext";
import { useAppStore } from "@/state/AppStoreContext";
import type { DeliveryMode } from "@/storage/types";
import { useTheme } from "@/theme/ThemeContext";
import { radius, spacing } from "@/theme/tokens";

export function CreateOrderSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { palette } = useTheme();
  const { t, isRtl, formatDzd } = useI18n();
  const { products, vault, createOrder } = useAppStore();

  const [darijaInput, setDarijaInput] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [wilayaCode, setWilayaCode] = useState("16");
  const [wilayaSearch, setWilayaSearch] = useState("");
  const [commune, setCommune] = useState("");
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [quantity, setQuantity] = useState(1);
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>("stopdesk");

  const filteredWilayas = useMemo(() => {
    const q = wilayaSearch.trim().toLowerCase();
    if (!q) return ALGERIA_WILAYAS;
    return ALGERIA_WILAYAS.filter(
      (w) =>
        w.code.includes(q) ||
        String(Number(w.code)).includes(q) ||
        w.fr.toLowerCase().includes(q) ||
        w.ar.includes(q),
    );
  }, [wilayaSearch]);

  async function handleAiExtract() {
    if (!darijaInput.trim()) return;
    setExtracting(true);
    const extracted = await extractOrderFromDarijaText({
      text: darijaInput,
      products,
      vault,
    });
    if (extracted.customerName) setCustomerName(extracted.customerName);
    if (extracted.customerPhone) setCustomerPhone(extracted.customerPhone);
    setWilayaCode(extracted.wilayaCode);
    setCommune(extracted.commune);
    if (extracted.productId) setProductId(extracted.productId);
    setQuantity(extracted.quantity);
    setDeliveryMode(extracted.deliveryMode);
    setExtracting(false);
  }

  async function handleSave() {
    if (!customerName.trim() || !customerPhone.trim()) return;
    await createOrder({
      customerName,
      customerPhone,
      wilayaCode,
      commune,
      address: commune,
      productId: productId || products[0]?.id || "",
      quantity,
      deliveryMode,
      source: "manual",
    });
    setDarijaInput("");
    setCustomerName("");
    setCustomerPhone("");
    setWilayaSearch("");
    setCommune("");
    setQuantity(1);
    onClose();
  }

  const inputStyle = [
    styles.input,
    {
      backgroundColor: palette.surface,
      borderColor: palette.borderStrong,
      color: palette.text,
      textAlign: isRtl ? ("right" as const) : ("left" as const),
    },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            { backgroundColor: palette.bgElevated, borderColor: palette.borderStrong },
          ]}
        >
          <View style={[styles.header, { flexDirection: isRtl ? "row-reverse" : "row" }]}>
            <Text style={[styles.title, { color: palette.text }]}>{t("create.title")}</Text>
            <Pressable onPress={onClose} hitSlop={12}>
              <X size={22} color={palette.textMuted} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            <View
              style={[
                styles.aiBox,
                { backgroundColor: palette.primarySoft, borderColor: palette.primary },
              ]}
            >
              <View style={[styles.aiHead, { flexDirection: isRtl ? "row-reverse" : "row" }]}>
                <Sparkles size={15} color={palette.primary} />
                <Text style={[styles.aiLabel, { color: palette.primary }]}>
                  {t("create.aiBanner")}
                </Text>
              </View>
              <TextInput
                value={darijaInput}
                onChangeText={setDarijaInput}
                placeholder={t("create.aiPlaceholder")}
                placeholderTextColor={palette.textSubtle}
                multiline
                style={[inputStyle, { minHeight: 68 }]}
              />
              <ActionButton
                label={t("create.aiExtract")}
                size="sm"
                loading={extracting}
                icon={<Sparkles size={14} color={palette.primaryForeground} />}
                onPress={() => void handleAiExtract()}
              />
            </View>

            <TextInput
              value={customerName}
              onChangeText={setCustomerName}
              placeholder={t("create.customerName")}
              placeholderTextColor={palette.textSubtle}
              style={inputStyle}
            />
            <TextInput
              value={customerPhone}
              onChangeText={setCustomerPhone}
              placeholder={t("create.phone")}
              placeholderTextColor={palette.textSubtle}
              keyboardType="phone-pad"
              style={inputStyle}
            />

            {/* All 69 Searchable Algerian Wilayas (Audit P2-4) */}
            <View
              style={[
                styles.wilayaSearchRow,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.borderStrong,
                  flexDirection: isRtl ? "row-reverse" : "row",
                },
              ]}
            >
              <Search size={15} color={palette.textSubtle} />
              <TextInput
                value={wilayaSearch}
                onChangeText={setWilayaSearch}
                placeholder={t("create.wilayaSearch")}
                placeholderTextColor={palette.textSubtle}
                style={{
                  flex: 1,
                  color: palette.text,
                  fontSize: 13.5,
                  textAlign: isRtl ? "right" : "left",
                }}
              />
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {filteredWilayas.map((w) => {
                const active = w.code === wilayaCode;
                return (
                  <Pressable
                    key={w.code}
                    onPress={() => {
                      setWilayaCode(w.code);
                      if (!commune) setCommune(isRtl ? w.ar : w.fr);
                    }}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? palette.primary : palette.surface,
                        borderColor: active ? palette.primary : palette.border,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: active ? palette.primaryForeground : palette.text,
                        fontSize: 12,
                        fontWeight: "700",
                      }}
                    >
                      {w.code} {isRtl ? w.ar : w.fr}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {/* Delivery Mode Toggle (Home vs Stop-Desk) */}
            <View style={styles.modeRow}>
              {(["stopdesk", "home"] as const).map((m) => {
                const active = deliveryMode === m;
                return (
                  <Pressable
                    key={m}
                    onPress={() => setDeliveryMode(m)}
                    style={[
                      styles.modeBtn,
                      {
                        backgroundColor: active ? palette.primarySoft : palette.surface,
                        borderColor: active ? palette.primary : palette.border,
                      },
                    ]}
                  >
                    {m === "stopdesk" ? (
                      <Building2 size={16} color={active ? palette.primary : palette.textMuted} />
                    ) : (
                      <Home size={16} color={active ? palette.primary : palette.textMuted} />
                    )}
                    <Text
                      style={{
                        color: active ? palette.primary : palette.text,
                        fontSize: 12.5,
                        fontWeight: "700",
                      }}
                    >
                      {m === "stopdesk" ? t("dispatch.stopdesk") : t("dispatch.home")}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <TextInput
              value={commune}
              onChangeText={setCommune}
              placeholder={t("create.commune")}
              placeholderTextColor={palette.textSubtle}
              style={inputStyle}
            />

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {products.map((p) => {
                const active = (productId || products[0]?.id) === p.id;
                return (
                  <Pressable
                    key={p.id}
                    onPress={() => setProductId(p.id)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? palette.primarySoft : palette.surface,
                        borderColor: active ? palette.primary : palette.border,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: active ? palette.primary : palette.text,
                        fontSize: 12.5,
                        fontWeight: "700",
                      }}
                    >
                      {p.name} ({formatDzd(p.priceDzd)})
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <View style={[styles.qtyRow, { flexDirection: isRtl ? "row-reverse" : "row" }]}>
              <Text style={{ color: palette.text, fontWeight: "700" }}>{t("create.quantity")}</Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <Pressable
                  onPress={() => setQuantity((q) => Math.max(1, q - 1))}
                  style={[styles.qtyBtn, { backgroundColor: palette.surfaceSoft }]}
                >
                  <Text style={{ color: palette.text, fontSize: 18, fontWeight: "800" }}>−</Text>
                </Pressable>
                <Text style={{ color: palette.text, fontSize: 17, fontWeight: "800" }}>
                  {quantity}
                </Text>
                <Pressable
                  onPress={() => setQuantity((q) => Math.min(20, q + 1))}
                  style={[styles.qtyBtn, { backgroundColor: palette.surfaceSoft }]}
                >
                  <Text style={{ color: palette.text, fontSize: 18, fontWeight: "800" }}>+</Text>
                </Pressable>
              </View>
            </View>

            <ActionButton
              label={t("create.save")}
              disabled={!customerName.trim() || !customerPhone.trim()}
              onPress={() => void handleSave()}
            />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.62)",
    justifyContent: "flex-end",
  },
  sheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    maxHeight: "90%",
    paddingBottom: 26,
  },
  header: {
    padding: spacing.xl,
    paddingBottom: spacing.md,
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: { fontSize: 18, fontWeight: "800" },
  body: { paddingHorizontal: spacing.xl, gap: 12 },
  aiBox: {
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    gap: 10,
  },
  aiHead: { alignItems: "center", gap: 6 },
  aiLabel: { fontSize: 12.5, fontWeight: "800" },
  input: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14.5,
  },
  wilayaSearchRow: {
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    height: 42,
  },
  modeRow: { flexDirection: "row", gap: 8 },
  modeBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1.5,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  qtyRow: {
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 4,
  },
  qtyBtn: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
});
