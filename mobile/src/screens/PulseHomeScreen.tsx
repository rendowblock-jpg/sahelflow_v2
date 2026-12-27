import React from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  ArrowUpRight,
  CheckCircle2,
  CloudDownload,
  Package,
  PhoneCall,
  TrendingUp,
  Truck,
} from "lucide-react-native";

import { GlassCard, ModeBanner, StatusPill } from "@/components/ui/Primitives";
import { wilayaByCode } from "@/data/algeria-wilayas";
import { useI18n } from "@/i18n/I18nContext";
import { useAppStore } from "@/state/AppStoreContext";
import { useTheme } from "@/theme/ThemeContext";
import { radius, spacing } from "@/theme/tokens";

export function PulseHomeScreen({
  onJumpToOrders,
}: {
  onJumpToOrders: () => void;
}) {
  const { palette } = useTheme();
  const { t, isRtl, formatDzd } = useI18n();
  const { connectionMode, outbox, pulse, orders, syncing, syncNow, exitDemoMode, vault } =
    useAppStore();

  const queuedCount = outbox.filter((c) => c.state === "queued").length;
  const conflictCount = outbox.filter((c) => c.state === "conflict").length;
  const maxWeekOrders = Math.max(1, ...pulse.weekTrend.map((d) => d.orders));

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={syncing} onRefresh={() => void syncNow()} tintColor={palette.primary} />
        }
      >
        <View style={[styles.topHeader, { flexDirection: isRtl ? "row-reverse" : "row" }]}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.shopName, { color: palette.text, textAlign: isRtl ? "right" : "left" }]}>
              {vault.shopName}
            </Text>
            <Text style={[styles.greeting, { color: palette.textMuted, textAlign: isRtl ? "right" : "left" }]}>
              {t("pulse.greeting")}
            </Text>
          </View>
          <StatusPill
            label={vault.storefrontActive ? t("pulse.live") : t("pulse.paused")}
            tone={vault.storefrontActive ? "success" : "warning"}
          />
        </View>

        <ModeBanner
          mode={connectionMode}
          queuedCount={queuedCount}
          conflictCount={conflictCount}
          syncing={syncing}
          onSync={() => void syncNow()}
          onExitDemo={connectionMode === "demo" ? exitDemoMode : undefined}
        />

        {/* Executive Hero Profit + COD Card */}
        <View
          style={[
            styles.heroCard,
            { backgroundColor: palette.heroGradStart, borderColor: palette.borderStrong },
          ]}
        >
          <View style={[styles.heroTop, { flexDirection: isRtl ? "row-reverse" : "row" }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.heroLabel, { textAlign: isRtl ? "right" : "left" }]}>
                {t("pulse.netProfit")}
              </Text>
              <Text style={[styles.heroNumber, { textAlign: isRtl ? "right" : "left" }]}>
                {formatDzd(pulse.netProfitDzd)}
              </Text>
            </View>
            <View style={styles.heroIconBadge}>
              <TrendingUp size={22} color="#34D399" />
            </View>
          </View>
          <View style={styles.heroDivider} />
          <View style={[styles.heroBottom, { flexDirection: isRtl ? "row-reverse" : "row" }]}>
            <View>
              <Text style={styles.heroSubLabel}>{t("pulse.codCollect")}</Text>
              <Text style={styles.heroSubVal}>{formatDzd(pulse.codToCollectDzd)}</Text>
            </View>
            <View style={{ alignItems: isRtl ? "flex-start" : "flex-end" }}>
              <Text style={styles.heroSubLabel}>{t("pulse.cpdo")}</Text>
              <Text style={styles.heroSubVal}>{formatDzd(pulse.cpdoDzd)}</Text>
            </View>
          </View>
        </View>

        {/* 2x2 Operational KPI Grid */}
        <View style={styles.kpiGrid}>
          {[
            {
              label: t("pulse.toConfirm"),
              val: String(pulse.pendingConfirmCount),
              icon: PhoneCall,
              tone: pulse.pendingConfirmCount > 0 ? palette.warning : palette.success,
              soft: pulse.pendingConfirmCount > 0 ? palette.warningSoft : palette.successSoft,
            },
            {
              label: t("pulse.inDelivery"),
              val: String(pulse.inDeliveryCount),
              icon: Truck,
              tone: palette.info,
              soft: palette.infoSoft,
            },
            {
              label: t("pulse.deliveryRate"),
              val: pulse.deliveryRatePct === null ? "—" : `${pulse.deliveryRatePct}%`,
              icon: CheckCircle2,
              tone: palette.success,
              soft: palette.successSoft,
            },
            {
              label: t("pulse.dispatchNow"),
              val: String(pulse.confirmedReadyToShipCount),
              icon: Package,
              tone: palette.primary,
              soft: palette.primarySoft,
            },
          ].map(({ label, val, icon: Icon, tone, soft }, idx) => (
            <GlassCard key={idx} style={styles.kpiTile}>
              <View style={[styles.kpiIcon, { backgroundColor: soft }]}>
                <Icon size={17} color={tone} />
              </View>
              <Text style={[styles.kpiVal, { color: palette.text }]}>{val}</Text>
              <Text style={[styles.kpiLabel, { color: palette.textMuted }]} numberOfLines={1}>
                {label}
              </Text>
            </GlassCard>
          ))}
        </View>

        {/* Zero-Loss Priority Strip */}
        <GlassCard style={{ gap: 10 }}>
          <Text
            style={[
              styles.sectionTitle,
              { color: palette.text, textAlign: isRtl ? "right" : "left" },
            ]}
          >
            {t("pulse.urgentTitle")}
          </Text>
          <View style={styles.quickRow}>
            <Pressable
              onPress={onJumpToOrders}
              style={[styles.quickBtn, { backgroundColor: palette.primarySoft }]}
            >
              <PhoneCall size={16} color={palette.primary} />
              <Text style={[styles.quickBtnText, { color: palette.primary }]} numberOfLines={1}>
                {t("pulse.confirmNow")} ({pulse.pendingConfirmCount})
              </Text>
            </Pressable>
            <Pressable
              onPress={() => void syncNow()}
              style={[styles.quickBtn, { backgroundColor: palette.surfaceSoft }]}
            >
              <CloudDownload size={16} color={palette.text} />
              <Text style={[styles.quickBtnText, { color: palette.text }]} numberOfLines={1}>
                {t("pulse.pullStorefront")}
              </Text>
            </Pressable>
          </View>
        </GlassCard>

        {/* 7-Day Velocity Bar Chart (Real Order Aggregates) */}
        <GlassCard style={{ gap: 12 }}>
          <Text
            style={[
              styles.sectionTitle,
              { color: palette.text, textAlign: isRtl ? "right" : "left" },
            ]}
          >
            {t("pulse.weekChart")}
          </Text>
          <View style={styles.chartWrap}>
            {pulse.weekTrend.map((pt, i) => {
              const h = pt.orders === 0 ? 8 : Math.max(16, Math.round((pt.orders / maxWeekOrders) * 86));
              const isLast = i === pulse.weekTrend.length - 1;
              return (
                <View key={pt.label} style={styles.barCol}>
                  <Text style={[styles.barNum, { color: palette.textMuted }]}>{pt.orders}</Text>
                  <View
                    style={[
                      styles.barFill,
                      {
                        height: h,
                        backgroundColor: isLast ? palette.primary : palette.primarySoft,
                      },
                    ]}
                  />
                  <Text style={[styles.barLabel, { color: palette.textSubtle }]}>{pt.label}</Text>
                </View>
              );
            })}
          </View>
        </GlassCard>

        {/* Latest Orders */}
        <GlassCard style={{ gap: 10 }}>
          <View style={[styles.sectionHead, { flexDirection: isRtl ? "row-reverse" : "row" }]}>
            <Text style={[styles.sectionTitle, { color: palette.text }]}>
              {t("pulse.recentActivity")}
            </Text>
            <Pressable onPress={onJumpToOrders} hitSlop={8}>
              <ArrowUpRight size={18} color={palette.primary} />
            </Pressable>
          </View>
          {orders.slice(0, 4).map((o) => {
            const w = wilayaByCode(o.wilayaCode);
            return (
              <Pressable
                key={o.id}
                onPress={onJumpToOrders}
                style={[
                  styles.recentRow,
                  {
                    borderColor: palette.border,
                    flexDirection: isRtl ? "row-reverse" : "row",
                  },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text
                    style={[
                      styles.recentName,
                      { color: palette.text, textAlign: isRtl ? "right" : "left" },
                    ]}
                    numberOfLines={1}
                  >
                    {o.customerName} · {o.orderNumber}
                  </Text>
                  <Text
                    style={[
                      styles.recentSub,
                      { color: palette.textMuted, textAlign: isRtl ? "right" : "left" },
                    ]}
                    numberOfLines={1}
                  >
                    {w.code} {isRtl ? w.ar : w.fr} — {o.items[0]?.productName}
                  </Text>
                </View>
                <View style={{ alignItems: isRtl ? "flex-start" : "flex-end", gap: 4 }}>
                  <Text style={[styles.recentPrice, { color: palette.text }]}>
                    {formatDzd(o.totalDzd)}
                  </Text>
                  <StatusPill
                    label={t(`orders.status.${o.status}`)}
                    tone={
                      o.status === "delivered"
                        ? "success"
                        : o.status === "pending"
                          ? "warning"
                          : o.status === "cancelled" || o.status === "returned"
                            ? "danger"
                            : "info"
                    }
                  />
                </View>
              </Pressable>
            );
          })}
        </GlassCard>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: spacing.lg, gap: 14, paddingBottom: 32 },
  topHeader: { alignItems: "center", justifyContent: "space-between", gap: 12 },
  shopName: { fontSize: 20, fontWeight: "900" },
  greeting: { fontSize: 12.5, marginTop: 2 },
  heroCard: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.xl,
    gap: 14,
  },
  heroTop: { alignItems: "center", justifyContent: "space-between" },
  heroLabel: { color: "rgba(226,232,240,0.8)", fontSize: 12.5, fontWeight: "700" },
  heroNumber: {
    color: "#FFFFFF",
    fontSize: 31,
    fontWeight: "900",
    marginTop: 4,
    fontVariant: ["tabular-nums"],
  },
  heroIconBadge: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: "rgba(52, 211, 153, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  heroDivider: { height: 1, backgroundColor: "rgba(255,255,255,0.12)" },
  heroBottom: { justifyContent: "space-between" },
  heroSubLabel: { color: "rgba(226,232,240,0.72)", fontSize: 11.5 },
  heroSubVal: {
    color: "#F8FAFC",
    fontSize: 16,
    fontWeight: "800",
    marginTop: 2,
    fontVariant: ["tabular-nums"],
  },
  kpiGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  kpiTile: {
    width: "48.3%",
    padding: spacing.md,
    gap: 6,
  },
  kpiIcon: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  kpiVal: { fontSize: 22, fontWeight: "900", fontVariant: ["tabular-nums"] },
  kpiLabel: { fontSize: 12, fontWeight: "600" },
  sectionTitle: { fontSize: 15, fontWeight: "800" },
  sectionHead: { alignItems: "center", justifyContent: "space-between" },
  quickRow: { flexDirection: "row", gap: 8 },
  quickBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: radius.md,
  },
  quickBtnText: { fontSize: 12.5, fontWeight: "800" },
  chartWrap: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    height: 128,
    paddingTop: 12,
  },
  barCol: { flex: 1, alignItems: "center", gap: 5 },
  barNum: { fontSize: 11, fontWeight: "700", fontVariant: ["tabular-nums"] },
  barFill: { width: 22, borderRadius: 8 },
  barLabel: { fontSize: 10.5, fontWeight: "600" },
  recentRow: {
    alignItems: "center",
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  recentName: { fontSize: 14, fontWeight: "700" },
  recentSub: { fontSize: 12, marginTop: 2 },
  recentPrice: { fontSize: 14, fontWeight: "800", fontVariant: ["tabular-nums"] },
});
