import React, { useEffect, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Building2, Home, Printer, Truck, X } from "lucide-react-native";

import { shareA6BordereauPdf } from "@/autonomous/bordereau";
import { compareCarriers } from "@/autonomous/couriers";
import { ActionButton, StatusPill } from "@/components/ui/Primitives";
import { wilayaByCode } from "@/data/algeria-wilayas";
import { useI18n } from "@/i18n/I18nContext";
import { useAppStore } from "@/state/AppStoreContext";
import type { DeliveryMode, MobileOrder } from "@/storage/types";
import { useTheme } from "@/theme/ThemeContext";
import { radius, spacing } from "@/theme/tokens";

export function SmartDispatchSheet({
  order,
  onClose,
}: {
  order: MobileOrder | null;
  onClose: () => void;
}) {
  const { palette } = useTheme();
  const { t, isRtl, formatDzd } = useI18n();
  const { vault, dispatchOrder } = useAppStore();
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>(order?.deliveryMode ?? "stopdesk");
  const [selectedCarrierId, setSelectedCarrierId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDeliveryMode(order?.deliveryMode ?? "stopdesk");
    setSelectedCarrierId(null);
    setError(null);
    setSubmitting(false);
  }, [order?.id, order?.deliveryMode]);

  const quotes = useMemo(() => {
    if (!order) return [];
    return compareCarriers(vault.carriers, order.wilayaCode, deliveryMode);
  }, [deliveryMode, order, vault.carriers]);

  const activeQuote =
    quotes.find((q) => q.carrierId === selectedCarrierId) ?? quotes[0] ?? null;

  if (!order) return null;
  const wilaya = wilayaByCode(order.wilayaCode);

  async function handleSubmit() {
    if (!order || !activeQuote) return;
    setSubmitting(true);
    setError(null);
    const res = await dispatchOrder({
      orderId: order.id,
      carrier: activeQuote.credential,
      deliveryMode,
      shippingFeeDzd: activeQuote.feeDzd,
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    const updatedOrder: MobileOrder = {
      ...order,
      status: "dispatched",
      deliveryMode,
      shippingFeeDzd: activeQuote.feeDzd,
      totalDzd: order.subtotalDzd + activeQuote.feeDzd,
      carrierId: res.carrierId,
      trackingNumber: res.trackingNumber,
    };
    await shareA6BordereauPdf(updatedOrder, vault.shopName);
    onClose();
  }

  return (
    <Modal visible={Boolean(order)} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            { backgroundColor: palette.bgElevated, borderColor: palette.borderStrong },
          ]}
        >
          <View style={[styles.header, { flexDirection: isRtl ? "row-reverse" : "row" }]}>
            <View style={{ flex: 1 }}>
              <Text
                style={[styles.title, { color: palette.text, textAlign: isRtl ? "right" : "left" }]}
              >
                {t("dispatch.title")}
              </Text>
              <Text
                style={[
                  styles.subtitle,
                  { color: palette.textMuted, textAlign: isRtl ? "right" : "left" },
                ]}
              >
                {t("dispatch.subtitle")}
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={12}>
              <X size={22} color={palette.textMuted} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            <View
              style={[
                styles.orderSummary,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <Text
                style={[
                  styles.orderTitle,
                  { color: palette.text, textAlign: isRtl ? "right" : "left" },
                ]}
              >
                {order.orderNumber} · {order.customerName}
              </Text>
              <Text
                style={[
                  styles.orderMeta,
                  { color: palette.textMuted, textAlign: isRtl ? "right" : "left" },
                ]}
              >
                {wilaya.code} — {isRtl ? wilaya.ar : wilaya.fr} ({order.commune})
              </Text>
            </View>

            <Text
              style={[
                styles.sectionLabel,
                { color: palette.textMuted, textAlign: isRtl ? "right" : "left" },
              ]}
            >
              {t("dispatch.mode")}
            </Text>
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
                      <Building2 size={18} color={active ? palette.primary : palette.textMuted} />
                    ) : (
                      <Home size={18} color={active ? palette.primary : palette.textMuted} />
                    )}
                    <Text
                      style={[
                        styles.modeLabel,
                        { color: active ? palette.primary : palette.text },
                      ]}
                    >
                      {m === "stopdesk" ? t("dispatch.stopdesk") : t("dispatch.home")}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text
              style={[
                styles.sectionLabel,
                { color: palette.textMuted, textAlign: isRtl ? "right" : "left" },
              ]}
            >
              {t("dispatch.carrier")}
            </Text>
            <View style={{ gap: 8 }}>
              {quotes.map((q) => {
                const active = activeQuote?.carrierId === q.carrierId;
                return (
                  <Pressable
                    key={q.carrierId}
                    onPress={() => setSelectedCarrierId(q.carrierId)}
                    style={[
                      styles.carrierRow,
                      {
                        backgroundColor: active ? palette.primarySoft : palette.surface,
                        borderColor: active ? palette.primary : palette.border,
                        flexDirection: isRtl ? "row-reverse" : "row",
                      },
                    ]}
                  >
                    <Truck size={18} color={active ? palette.primary : palette.textMuted} />
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.carrierName,
                          { color: palette.text, textAlign: isRtl ? "right" : "left" },
                        ]}
                      >
                        {q.label}
                      </Text>
                    </View>
                    {q.isCheapest ? (
                      <StatusPill label={t("dispatch.cheapest")} tone="success" />
                    ) : null}
                    <Text style={[styles.carrierFee, { color: palette.primary }]}>
                      {formatDzd(q.feeDzd)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {activeQuote ? (
              <View
                style={[
                  styles.totalBox,
                  { backgroundColor: palette.surfaceSoft, flexDirection: isRtl ? "row-reverse" : "row" },
                ]}
              >
                <Text style={[styles.totalLabel, { color: palette.textMuted }]}>
                  {t("dispatch.totalCod")}
                </Text>
                <Text style={[styles.totalVal, { color: palette.text }]}>
                  {formatDzd(order.subtotalDzd + activeQuote.feeDzd)}
                </Text>
              </View>
            ) : null}

            {error ? (
              <Text style={{ color: palette.danger, fontSize: 13, fontWeight: "700" }}>
                {error}
              </Text>
            ) : null}

            <ActionButton
              label={t("dispatch.submit")}
              loading={submitting}
              icon={<Printer size={18} color={palette.primaryForeground} />}
              onPress={() => void handleSubmit()}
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
    maxHeight: "88%",
    paddingBottom: 24,
  },
  header: {
    padding: spacing.xl,
    paddingBottom: spacing.md,
    alignItems: "flex-start",
    gap: 12,
  },
  title: {
    fontSize: 18,
    fontWeight: "800",
  },
  subtitle: {
    fontSize: 12.5,
    marginTop: 4,
    lineHeight: 18,
  },
  body: {
    paddingHorizontal: spacing.xl,
    gap: 14,
  },
  orderSummary: {
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    gap: 4,
  },
  orderTitle: {
    fontSize: 15,
    fontWeight: "700",
  },
  orderMeta: {
    fontSize: 13,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: "700",
    marginTop: 2,
  },
  modeRow: {
    flexDirection: "row",
    gap: 10,
  },
  modeBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 13,
    borderRadius: radius.md,
    borderWidth: 1.5,
  },
  modeLabel: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  carrierRow: {
    alignItems: "center",
    gap: 10,
    padding: 13,
    borderRadius: radius.md,
    borderWidth: 1.5,
  },
  carrierName: {
    fontSize: 14,
    fontWeight: "700",
  },
  carrierFee: {
    fontSize: 14,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  totalBox: {
    alignItems: "center",
    justifyContent: "space-between",
    padding: 14,
    borderRadius: radius.md,
  },
  totalLabel: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  totalVal: {
    fontSize: 19,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
  },
});
