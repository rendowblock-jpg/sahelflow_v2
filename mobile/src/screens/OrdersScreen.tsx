import React, { useMemo, useState } from "react";
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  AlertTriangle,
  Check,
  MessageCircle,
  Phone,
  PhoneMissed,
  Plus,
  Printer,
  Search,
  Truck,
  X,
} from "lucide-react-native";

import { shareA6BordereauPdf } from "@/autonomous/bordereau";
import {
  buildConfirmationMessage,
  callCustomerPhone,
  openPhoneWhatsApp,
} from "@/autonomous/whatsapp";
import { CreateOrderSheet } from "@/components/CreateOrderSheet";
import { SmartDispatchSheet } from "@/components/SmartDispatchSheet";
import { ActionButton, GlassCard, StatusPill } from "@/components/ui/Primitives";
import { wilayaByCode } from "@/data/algeria-wilayas";
import { useI18n } from "@/i18n/I18nContext";
import { useAppStore } from "@/state/AppStoreContext";
import type { MobileOrder } from "@/storage/types";
import { useTheme } from "@/theme/ThemeContext";
import { radius, spacing } from "@/theme/tokens";

type OrdersLane = "confirm" | "all" | "deliveries";

export function OrdersScreen() {
  const { palette } = useTheme();
  const { t, isRtl, formatDzd } = useI18n();
  const { orders, vault, confirmOrder, cancelOrder, markNoAnswer } = useAppStore();

  const [lane, setLane] = useState<OrdersLane>("confirm");
  const [query, setQuery] = useState("");
  const [dispatchTarget, setDispatchTarget] = useState<MobileOrder | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders.filter((o) => {
      if (lane === "confirm" && o.status !== "pending") return false;
      if (
        lane === "deliveries" &&
        o.status !== "dispatched" &&
        o.status !== "delivered" &&
        o.status !== "returned"
      ) {
        return false;
      }
      if (!q) return true;
      const w = wilayaByCode(o.wilayaCode);
      return (
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.includes(q) ||
        o.orderNumber.toLowerCase().includes(q) ||
        w.ar.includes(q) ||
        w.fr.toLowerCase().includes(q) ||
        (o.trackingNumber?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [lane, orders, query]);

  const pendingCount = orders.filter((o) => o.status === "pending").length;
  const parcelsCount = orders.filter(
    (o) => o.status === "dispatched" || o.status === "delivered" || o.status === "returned",
  ).length;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={["top"]}>
      <View style={styles.topArea}>
        <View style={[styles.headRow, { flexDirection: isRtl ? "row-reverse" : "row" }]}>
          <Text style={[styles.title, { color: palette.text }]}>{t("tabs.orders")}</Text>
          <ActionButton
            label={t("orders.newOrder")}
            size="sm"
            icon={<Plus size={15} color={palette.primaryForeground} />}
            onPress={() => setCreateOpen(true)}
          />
        </View>

        <View
          style={[
            styles.segments,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          {(
            [
              { id: "confirm", label: `${t("orders.laneConfirm")} (${pendingCount})` },
              { id: "all", label: `${t("orders.laneAll")} (${orders.length})` },
              { id: "deliveries", label: `${t("orders.laneDeliveries")} (${parcelsCount})` },
            ] as const
          ).map((seg) => {
            const active = lane === seg.id;
            return (
              <Pressable
                key={seg.id}
                onPress={() => setLane(seg.id)}
                style={[
                  styles.segBtn,
                  active && { backgroundColor: palette.primary },
                ]}
              >
                <Text
                  style={{
                    color: active ? palette.primaryForeground : palette.textMuted,
                    fontSize: 12.5,
                    fontWeight: "800",
                  }}
                  numberOfLines={1}
                >
                  {seg.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View
          style={[
            styles.searchBox,
            {
              backgroundColor: palette.surface,
              borderColor: palette.border,
              flexDirection: isRtl ? "row-reverse" : "row",
            },
          ]}
        >
          <Search size={16} color={palette.textSubtle} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t("orders.searchPlaceholder")}
            placeholderTextColor={palette.textSubtle}
            style={[
              styles.searchInput,
              { color: palette.text, textAlign: isRtl ? "right" : "left" },
            ]}
          />
        </View>
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <GlassCard style={{ alignItems: "center", paddingVertical: 32 }}>
            <Text style={{ color: palette.textMuted, fontSize: 14, fontWeight: "600" }}>
              {lane === "confirm"
                ? t("orders.emptyConfirm")
                : lane === "deliveries"
                  ? t("orders.emptyDeliveries")
                  : t("orders.emptyAll")}
            </Text>
          </GlassCard>
        }
        renderItem={({ item }) => {
          const w = wilayaByCode(item.wilayaCode);
          return (
            <GlassCard style={{ gap: 11 }}>
              <View style={[styles.cardHead, { flexDirection: isRtl ? "row-reverse" : "row" }]}>
                <View style={{ flex: 1 }}>
                  <Text
                    style={[
                      styles.custName,
                      { color: palette.text, textAlign: isRtl ? "right" : "left" },
                    ]}
                  >
                    {item.customerName}
                  </Text>
                  <Text
                    style={[
                      styles.metaText,
                      { color: palette.textMuted, textAlign: isRtl ? "right" : "left" },
                    ]}
                  >
                    {item.orderNumber} · {w.code} {isRtl ? w.ar : w.fr} ({item.commune})
                  </Text>
                </View>
                <View style={{ alignItems: isRtl ? "flex-start" : "flex-end", gap: 4 }}>
                  <Text style={[styles.price, { color: palette.primary }]}>
                    {formatDzd(item.totalDzd)}
                  </Text>
                  <StatusPill
                    label={t(`orders.status.${item.status}`)}
                    tone={
                      item.status === "delivered"
                        ? "success"
                        : item.status === "pending"
                          ? "warning"
                          : item.status === "cancelled" || item.status === "returned"
                            ? "danger"
                            : "info"
                    }
                  />
                </View>
              </View>

              {item.riskLevel === "high" ? (
                <View
                  style={[
                    styles.riskBox,
                    {
                      backgroundColor: palette.dangerSoft,
                      flexDirection: isRtl ? "row-reverse" : "row",
                    },
                  ]}
                >
                  <AlertTriangle size={15} color={palette.danger} />
                  <Text
                    style={{
                      flex: 1,
                      color: palette.danger,
                      fontSize: 12,
                      fontWeight: "700",
                      textAlign: isRtl ? "right" : "left",
                    }}
                  >
                    {item.riskReason ?? t("orders.risk.high")}
                  </Text>
                </View>
              ) : null}

              <View style={[styles.badgeRow, { flexDirection: isRtl ? "row-reverse" : "row" }]}>
                <StatusPill
                  label={`${item.items[0]?.quantity ?? 1}× ${item.items[0]?.productName ?? ""}`}
                />
                {item.dispatchedDirectFromMobile ? (
                  <StatusPill label={t("orders.directBadge")} tone="info" />
                ) : item.source === "storefront" ? (
                  <StatusPill label={t("orders.storefrontBadge")} tone="primary" />
                ) : null}
              </View>

              {item.trackingNumber ? (
                <Text
                  style={[
                    styles.trackingLine,
                    { color: palette.textMuted, textAlign: isRtl ? "right" : "left" },
                  ]}
                >
                  {(item.carrierId ?? "COD").toUpperCase()} · {item.trackingNumber}
                </Text>
              ) : null}

              {/* Thumb-first action bar */}
              <View style={styles.actionsRow}>
                <ActionButton
                  label={t("orders.call")}
                  size="sm"
                  variant="secondary"
                  icon={<Phone size={14} color={palette.text} />}
                  onPress={() => void callCustomerPhone(item.customerPhone)}
                  style={{ flex: 1 }}
                />
                <ActionButton
                  label={t("orders.whatsapp")}
                  size="sm"
                  variant="success"
                  icon={<MessageCircle size={14} color={palette.success} />}
                  onPress={() =>
                    void openPhoneWhatsApp(
                      item.customerPhone,
                      buildConfirmationMessage(item, vault.shopName, "confirm"),
                    )
                  }
                  style={{ flex: 1 }}
                />
              </View>

              {item.status === "pending" ? (
                <View style={styles.actionsRow}>
                  <ActionButton
                    label={t("orders.confirm")}
                    size="sm"
                    icon={<Check size={15} color={palette.primaryForeground} />}
                    onPress={() => void confirmOrder(item.id)}
                    style={{ flex: 1.4 }}
                  />
                  <ActionButton
                    label={t("orders.relance")}
                    size="sm"
                    variant="secondary"
                    icon={<PhoneMissed size={14} color={palette.warning} />}
                    onPress={() => void markNoAnswer(item.id)}
                    style={{ flex: 1 }}
                  />
                  <ActionButton
                    label={t("orders.cancel")}
                    size="sm"
                    variant="danger"
                    icon={<X size={14} color={palette.danger} />}
                    onPress={() => void cancelOrder(item.id)}
                  />
                </View>
              ) : item.status === "confirmed" ? (
                <ActionButton
                  label={t("orders.dispatch")}
                  size="sm"
                  icon={<Truck size={15} color={palette.primaryForeground} />}
                  onPress={() => setDispatchTarget(item)}
                />
              ) : item.trackingNumber ? (
                <ActionButton
                  label={t("orders.bordereau")}
                  size="sm"
                  variant="secondary"
                  icon={<Printer size={15} color={palette.text} />}
                  onPress={() => void shareA6BordereauPdf(item, vault.shopName)}
                />
              ) : null}
            </GlassCard>
          );
        }}
      />

      <SmartDispatchSheet
        order={dispatchTarget}
        onClose={() => setDispatchTarget(null)}
      />
      <CreateOrderSheet visible={createOpen} onClose={() => setCreateOpen(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topArea: { padding: spacing.lg, paddingBottom: spacing.sm, gap: 10 },
  headRow: { alignItems: "center", justifyContent: "space-between" },
  title: { fontSize: 22, fontWeight: "900" },
  segments: {
    flexDirection: "row",
    borderRadius: radius.md,
    borderWidth: 1,
    padding: 3,
    gap: 4,
  },
  segBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: radius.sm,
    alignItems: "center",
  },
  searchBox: {
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    height: 44,
  },
  searchInput: { flex: 1, fontSize: 14 },
  list: { padding: spacing.lg, paddingTop: spacing.sm, gap: 12, paddingBottom: 32 },
  cardHead: { alignItems: "flex-start", justifyContent: "space-between", gap: 10 },
  custName: { fontSize: 16, fontWeight: "800" },
  metaText: { fontSize: 12.5, marginTop: 2 },
  price: { fontSize: 16, fontWeight: "900", fontVariant: ["tabular-nums"] },
  riskBox: {
    alignItems: "center",
    gap: 8,
    padding: 10,
    borderRadius: radius.sm,
  },
  badgeRow: { flexWrap: "wrap", gap: 6 },
  trackingLine: { fontSize: 12.5, fontWeight: "700", fontVariant: ["tabular-nums"] },
  actionsRow: { flexDirection: "row", gap: 8 },
});
