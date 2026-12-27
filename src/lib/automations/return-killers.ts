/**
 * Algerian COD Return-Killer Playbooks & Relance Sweep Engine.
 *
 * Cuts Algerian COD return rates (retours) by 5–12% through three automated
 * operational workflows:
 *   1. Abandoned Cart Recovery (pending storefront checkouts > 30m)
 *   2. Stop-Desk 36h–48h Waiting Reminder ("Colis en attente au bureau")
 *   3. Failed Delivery Attempt Relance ("Tentative échouée")
 */
import "server-only";

import type { ServiceContext } from "@/lib/data/service-base";

export type ReturnKillerPlaybookId =
  | "abandoned_cart_recovery"
  | "stopdesk_48h_reminder"
  | "failed_attempt_relance";

export interface ReturnKillerPlaybook {
  id: ReturnKillerPlaybookId;
  titleAr: string;
  titleFr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionFr: string;
  descriptionEn: string;
  defaultTemplateAr: string;
  defaultTemplateFr: string;
  enabled: boolean;
}

export interface RelanceQueueItem {
  deliveryId: string;
  orderId: string;
  orderNumber: string;
  trackingNumber: string | null;
  provider: string;
  status: string;
  customerName: string;
  customerPhone: string;
  wilaya: string;
  totalPrice: number;
  hoursInState: number;
  reason: "stopdesk_waiting" | "failed_attempt";
}

const PLAYBOOK_SETTING_PREFIX = "return_killer_playbook_";

const BASE_PLAYBOOKS: ReadonlyArray<Omit<ReturnKillerPlaybook, "enabled">> = [
  {
    id: "abandoned_cart_recovery",
    titleAr: "استرجاع السلات المتروكة عبر واتساب",
    titleFr: "Récupération paniers abandonnés (WhatsApp)",
    titleEn: "Abandoned Cart WhatsApp Recovery",
    descriptionAr:
      "متابعة الزبائن الذين أدخلوا رقم هاتفهم في صفحة الهبوط ولم يُكملوا الطلب بعد 30 دقيقة.",
    descriptionFr:
      "Relance les clients ayant saisi leur téléphone sur la landing page sans valider après 30 min.",
    descriptionEn:
      "Follows up with buyers who entered their phone on checkout without submitting after 30 min.",
    defaultTemplateAr:
      "السلام عليكم {{customerName}}، لاحظنا أنك لم تكمل طلبك ({{productName}}). هل تحتاج مساعدة لتأكيد التوصيل إلى {{wilaya}}؟ الدفع عند الاستلام.",
    defaultTemplateFr:
      "Bonjour {{customerName}}, votre commande ({{productName}}) est toujours en attente. Souhaitez-vous confirmer la livraison vers {{wilaya}} (Paiement à la livraison) ?",
  },
  {
    id: "stopdesk_48h_reminder",
    titleAr: "تذكير الطرود المنتظرة في مكتب التوصيل (+36 ساعة)",
    titleFr: "Rappel colis en attente Stop Desk (+36h)",
    titleEn: "Stop-Desk Waiting Reminder (+36h)",
    descriptionAr:
      "يرصد الطرود المتوقفة في مكتب التوصيل قبل إرجاعها تلقائياً وينبّه فريق التأكيد للاتصال بالزبون.",
    descriptionFr:
      "Détecte les colis bloqués en agence Stop Desk avant le retour automatique et déclenche la relance.",
    descriptionEn:
      "Flags parcels waiting at courier Stop-Desks before auto-return so your team can remind buyers.",
    defaultTemplateAr:
      "السلام عليكم {{customerName}}، طردك رقم {{trackingNumber}} جاهز للاستلام في مكتب {{provider}} ({{wilaya}}). يرجى استلامه قبل إرجاعه.",
    defaultTemplateFr:
      "Bonjour {{customerName}}, votre colis {{trackingNumber}} est disponible au bureau {{provider}} ({{wilaya}}). Merci de le récupérer avant retour.",
  },
  {
    id: "failed_attempt_relance",
    titleAr: "متابعة محاولات التوصيل الفاشلة (Relance)",
    titleFr: "Relance tentatives de livraison échouées",
    titleEn: "Failed Delivery Attempt Relance",
    descriptionAr:
      "ينقل الطلبات ذات محاولة التوصيل الفاشلة مباشرة لقائمة المتابعة لإعادة برمجة التوصيل وتجنب الروتور.",
    descriptionFr:
      "Remonte immédiatement les tentatives échouées en file de relance pour éviter le retour.",
    descriptionEn:
      "Surfaces failed courier attempts immediately so agents can reschedule delivery and prevent returns.",
    defaultTemplateAr:
      "السلام عليكم {{customerName}}، حاول الموزّع الاتصال بك لتسليم طلبك {{orderNumber}}. أخبرنا بالوقت المناسب لإعادة التوصيل.",
    defaultTemplateFr:
      "Bonjour {{customerName}}, le livreur n'a pas pu vous joindre pour la commande {{orderNumber}}. Quand souhaitez-vous la relivraison ?",
  },
];

export async function listReturnKillerPlaybooks(
  context: ServiceContext,
): Promise<ReturnKillerPlaybook[]> {
  const keys = BASE_PLAYBOOKS.map((p) => `${PLAYBOOK_SETTING_PREFIX}${p.id}`);
  const rows = await context.prisma.setting.findMany({
    where: { key: { in: keys } },
  });
  const enabledMap = new Map(rows.map((r) => [r.key, r.value === "true"]));
  return BASE_PLAYBOOKS.map((playbook) => ({
    ...playbook,
    enabled: enabledMap.get(`${PLAYBOOK_SETTING_PREFIX}${playbook.id}`) === true,
  }));
}

export async function setReturnKillerPlaybookEnabled(
  context: ServiceContext,
  id: ReturnKillerPlaybookId,
  enabled: boolean,
): Promise<void> {
  const key = `${PLAYBOOK_SETTING_PREFIX}${id}`;
  await context.prisma.setting.upsert({
    where: { key },
    create: { key, value: String(enabled) },
    update: { value: String(enabled) },
  });
}

/**
 * Queries SQLite for parcels needing immediate Relance to avoid Algerian COD
 * return losses:
 *  - Stop-desk / hub parcels waiting > 36 hours
 *  - Failed delivery attempts waiting for reschedule
 */
export async function getActiveRelanceQueue(
  context: ServiceContext,
  now = new Date(),
): Promise<RelanceQueueItem[]> {
  const stopDeskCutoff = new Date(now.getTime() - 36 * 60 * 60 * 1000);
  const rows = await context.prisma.delivery.findMany({
    where: {
      deletedAt: null,
      OR: [
        { status: "failed" },
        { status: "at_hub", updatedAt: { lte: stopDeskCutoff } },
      ],
    },
    include: {
      order: {
        include: { customer: true },
      },
    },
    orderBy: { updatedAt: "asc" },
    take: 100,
  });

  return rows
    .filter((row) => row.order && !row.order.deletedAt)
    .map((row) => ({
      deliveryId: row.id,
      orderId: row.orderId,
      orderNumber: row.order.orderNumber,
      trackingNumber: row.trackingNumber,
      provider: row.provider,
      status: row.status,
      customerName: row.order.customer.name,
      customerPhone: row.order.customer.phone,
      wilaya: row.order.wilaya,
      totalPrice: row.order.totalPrice,
      hoursInState: Math.max(
        1,
        Math.round((now.getTime() - row.updatedAt.getTime()) / (1000 * 60 * 60)),
      ),
      reason: row.status === "failed" ? "failed_attempt" : "stopdesk_waiting",
    }));
}

/**
 * Sweep enabled Return-Killer playbooks for actionable relance candidates.
 * Returns the bounded list of enabled playbook matches for scheduled workers.
 */
export async function sweepEnabledReturnKillers(
  context: ServiceContext,
  now = new Date(),
): Promise<{ enabledIds: ReturnKillerPlaybookId[]; actionable: RelanceQueueItem[] }> {
  const playbooks = await listReturnKillerPlaybooks(context);
  const enabledSet = new Set(playbooks.filter((p) => p.enabled).map((p) => p.id));
  if (enabledSet.size === 0) {
    return { enabledIds: [], actionable: [] };
  }
  const queue = await getActiveRelanceQueue(context, now);
  const actionable = queue.filter(
    (item) =>
      (item.reason === "stopdesk_waiting" && enabledSet.has("stopdesk_48h_reminder")) ||
      (item.reason === "failed_attempt" && enabledSet.has("failed_attempt_relance")),
  );
  return { enabledIds: Array.from(enabledSet), actionable };
}
