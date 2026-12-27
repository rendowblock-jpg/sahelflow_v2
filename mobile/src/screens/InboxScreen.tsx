import React, { useState } from "react";
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  MessageSquare,
  Send,
  Sparkles,
} from "lucide-react-native";

import { ActionButton, GlassCard, StatusPill } from "@/components/ui/Primitives";
import { wilayaByCode } from "@/data/algeria-wilayas";
import { useI18n } from "@/i18n/I18nContext";
import { useAppStore } from "@/state/AppStoreContext";
import { useTheme } from "@/theme/ThemeContext";
import { radius, spacing } from "@/theme/tokens";

export function InboxScreen() {
  const { palette } = useTheme();
  const { t, isRtl, formatDzd } = useI18n();
  const { conversations, replyConversation, approveAiDraft, vault } = useAppStore();

  const [activeId, setActiveId] = useState<string | null>(null);
  const [draftReply, setDraftReply] = useState("");
  const activeConv = conversations.find((c) => c.id === activeId) ?? null;

  if (activeConv) {
    const hasCloudApi = Boolean(vault.whatsappCloudApi?.accessToken);
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={["top"]}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View
            style={[
              styles.threadHead,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
                flexDirection: isRtl ? "row-reverse" : "row",
              },
            ]}
          >
            <Pressable onPress={() => setActiveId(null)} hitSlop={12}>
              {isRtl ? (
                <ArrowRight size={22} color={palette.text} />
              ) : (
                <ArrowLeft size={22} color={palette.text} />
              )}
            </Pressable>
            <View style={{ flex: 1 }}>
              <Text
                style={[
                  styles.threadName,
                  { color: palette.text, textAlign: isRtl ? "right" : "left" },
                ]}
              >
                {activeConv.customerName}
              </Text>
              <Text
                style={[
                  styles.threadPhone,
                  { color: palette.textMuted, textAlign: isRtl ? "right" : "left" },
                ]}
              >
                {activeConv.customerPhone}
              </Text>
            </View>
          </View>

          <ScrollView contentContainerStyle={styles.threadBody}>
            {activeConv.aiDraft ? (
              <GlassCard
                style={{
                  backgroundColor: palette.primarySoft,
                  borderColor: palette.primary,
                  gap: 8,
                }}
              >
                <View style={[styles.aiHead, { flexDirection: isRtl ? "row-reverse" : "row" }]}>
                  <Sparkles size={16} color={palette.primary} />
                  <Text style={{ color: palette.primary, fontWeight: "800", fontSize: 13 }}>
                    {t("inbox.aiDetected")} ({Math.round(activeConv.aiDraft.confidence * 100)}%)
                  </Text>
                </View>
                <Text
                  style={{
                    color: palette.text,
                    fontSize: 13.5,
                    fontWeight: "700",
                    textAlign: isRtl ? "right" : "left",
                  }}
                >
                  {activeConv.aiDraft.quantity}× {activeConv.aiDraft.productName} ·{" "}
                  {wilayaByCode(activeConv.aiDraft.wilayaCode).ar} ·{" "}
                  {formatDzd(activeConv.aiDraft.estimatedTotalDzd)}
                </Text>
                <ActionButton
                  label={t("inbox.approveOrder")}
                  size="sm"
                  onPress={() => void approveAiDraft(activeConv.id)}
                />
              </GlassCard>
            ) : null}

            {activeConv.messages.map((m) => {
              const isOut = m.direction === "out";
              return (
                <View
                  key={m.id}
                  style={[
                    styles.bubble,
                    {
                      alignSelf: isOut ? "flex-end" : "flex-start",
                      backgroundColor: isOut ? palette.primary : palette.surface,
                      borderColor: isOut ? palette.primary : palette.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: isOut ? palette.primaryForeground : palette.text,
                      fontSize: 14.5,
                      lineHeight: 21,
                    }}
                  >
                    {m.body}
                  </Text>
                </View>
              );
            })}
          </ScrollView>

          <View
            style={[
              styles.composerWrap,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6, marginBottom: 8 }}
            >
              {[
                {
                  label: t("inbox.quickConfirm"),
                  text: "السلام عليكم، هل تؤكد طلبك لنرسله اليوم إن شاء الله؟",
                },
                {
                  label: t("inbox.quickRelance"),
                  text: "حاولنا الاتصال بك لتأكيد الطلب، يرجى الرد علينا هنا.",
                },
                {
                  label: t("inbox.quickShipped"),
                  text: "تم شحن طلبك بنجاح وسيصلك قريباً بإذن الله.",
                },
              ].map((q) => (
                <Pressable
                  key={q.label}
                  onPress={() => setDraftReply(q.text)}
                  style={[styles.quickChip, { backgroundColor: palette.surfaceSoft }]}
                >
                  <Text style={{ color: palette.text, fontSize: 12, fontWeight: "700" }}>
                    {q.label}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            <View style={styles.inputRow}>
              <TextInput
                value={draftReply}
                onChangeText={setDraftReply}
                placeholder={t("inbox.replyPlaceholder")}
                placeholderTextColor={palette.textSubtle}
                style={[
                  styles.replyInput,
                  {
                    backgroundColor: palette.bg,
                    borderColor: palette.borderStrong,
                    color: palette.text,
                    textAlign: isRtl ? "right" : "left",
                  },
                ]}
              />
              <Pressable
                onPress={() => {
                  const text = draftReply.trim();
                  if (!text) return;
                  setDraftReply("");
                  void replyConversation(activeConv.id, text, "auto");
                }}
                style={[styles.sendBtn, { backgroundColor: palette.primary }]}
              >
                <Send size={18} color={palette.primaryForeground} />
              </Pressable>
              <Pressable
                onPress={() => {
                  const text = draftReply.trim() || "السلام عليكم";
                  setDraftReply("");
                  void replyConversation(activeConv.id, text, "phone_wa");
                }}
                style={[styles.sendBtn, { backgroundColor: palette.successSoft }]}
              >
                <ExternalLink size={17} color={palette.success} />
              </Pressable>
            </View>
            <Text style={{ color: palette.textSubtle, fontSize: 11, marginTop: 6 }}>
              {hasCloudApi ? t("inbox.sendCloud") : t("inbox.sendPhoneWa")}
            </Text>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={["top"]}>
      <View style={styles.listHead}>
        <Text
          style={[
            styles.title,
            { color: palette.text, textAlign: isRtl ? "right" : "left" },
          ]}
        >
          {t("inbox.title")}
        </Text>
      </View>

      <FlatList
        data={conversations}
        keyExtractor={(c) => c.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <GlassCard style={{ alignItems: "center", paddingVertical: 32 }}>
            <Text style={{ color: palette.textMuted }}>{t("inbox.empty")}</Text>
          </GlassCard>
        }
        renderItem={({ item }) => {
          const last = item.messages[item.messages.length - 1];
          return (
            <Pressable onPress={() => setActiveId(item.id)}>
              <GlassCard style={{ gap: 8 }}>
                <View style={[styles.convRow, { flexDirection: isRtl ? "row-reverse" : "row" }]}>
                  <View style={[styles.avatar, { backgroundColor: palette.primarySoft }]}>
                    <MessageSquare size={18} color={palette.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        styles.convName,
                        { color: palette.text, textAlign: isRtl ? "right" : "left" },
                      ]}
                    >
                      {item.customerName}
                    </Text>
                    <Text
                      style={[
                        styles.convPreview,
                        { color: palette.textMuted, textAlign: isRtl ? "right" : "left" },
                      ]}
                      numberOfLines={2}
                    >
                      {last?.body ?? ""}
                    </Text>
                  </View>
                  {item.unreadCount > 0 ? (
                    <StatusPill label={String(item.unreadCount)} tone="primary" />
                  ) : null}
                </View>
                {item.aiDraft ? (
                  <StatusPill label={`✨ ${t("inbox.aiDetected")}`} tone="success" />
                ) : null}
              </GlassCard>
            </Pressable>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  listHead: { padding: spacing.lg, paddingBottom: spacing.sm },
  title: { fontSize: 22, fontWeight: "900" },
  list: { padding: spacing.lg, paddingTop: spacing.sm, gap: 10 },
  convRow: { alignItems: "center", gap: 12 },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  convName: { fontSize: 15.5, fontWeight: "800" },
  convPreview: { fontSize: 13, marginTop: 2, lineHeight: 19 },
  threadHead: {
    alignItems: "center",
    gap: 12,
    paddingHorizontal: spacing.lg,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  threadName: { fontSize: 16, fontWeight: "800" },
  threadPhone: { fontSize: 12.5, marginTop: 1 },
  threadBody: { padding: spacing.lg, gap: 10 },
  aiHead: { alignItems: "center", gap: 6 },
  bubble: {
    maxWidth: "84%",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  composerWrap: {
    padding: spacing.md,
    borderTopWidth: 1,
  },
  quickChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  inputRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  replyInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
});
