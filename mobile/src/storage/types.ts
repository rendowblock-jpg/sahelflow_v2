export type OrderStatus =
  | "pending"
  | "confirmed"
  | "dispatched"
  | "delivered"
  | "returned"
  | "cancelled";

export type RiskLevel = "low" | "medium" | "high";
export type DeliveryMode = "home" | "stopdesk";
export type CarrierId = "yalidine" | "guepex" | "zr_express" | "ecotrack" | "noest";
export type AppConnectionMode = "demo" | "pc_online" | "autonomous_pc_off";

export interface MobileOrderItem {
  productId: string;
  productName: string;
  variantLabel?: string;
  quantity: number;
  unitPriceDzd: number;
}

export interface MobileOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  wilayaCode: string;
  commune: string;
  address: string;
  status: OrderStatus;
  riskLevel: RiskLevel;
  riskReason?: string;
  items: MobileOrderItem[];
  subtotalDzd: number;
  shippingFeeDzd: number;
  totalDzd: number;
  deliveryMode: DeliveryMode;
  carrierId?: CarrierId;
  trackingNumber?: string;
  dispatchedDirectFromMobile?: boolean;
  source: "storefront" | "whatsapp" | "manual";
  notes?: string;
  callAttempts: number;
  createdAt: string;
  updatedAt: string;
}

export interface MobileProduct {
  id: string;
  name: string;
  sku: string;
  priceDzd: number;
  stock: number;
  active: boolean;
  category: string;
}

export interface AiOrderDraft {
  customerName: string;
  customerPhone: string;
  wilayaCode: string;
  commune: string;
  productName: string;
  quantity: number;
  estimatedTotalDzd: number;
  confidence: number;
}

export interface MobileMessage {
  id: string;
  direction: "in" | "out";
  body: string;
  sentAt: string;
  channel: "cloud_api" | "baileys" | "phone_wa" | "queued_pc";
}

export interface MobileConversation {
  id: string;
  customerName: string;
  customerPhone: string;
  unreadCount: number;
  lastMessageAt: string;
  messages: MobileMessage[];
  aiDraft?: AiOrderDraft;
}

export interface CarrierCredential {
  carrierId: CarrierId;
  label: string;
  enabled: boolean;
  apiUrl: string;
  apiId?: string;
  apiToken: string;
  defaultHomeFeeDzd: number;
  defaultDeskFeeDzd: number;
}

export interface AutonomousVault {
  shopName: string;
  storefrontSlug: string;
  storefrontActive: boolean;
  storefrontReceiptToken?: string;
  carriers: CarrierCredential[];
  whatsappCloudApi?: {
    phoneNumberId: string;
    accessToken: string;
  };
  aiProvider?: {
    provider: "groq" | "gemini";
    apiKey: string;
    model?: string;
  };
}

export type OutboxCommandKind =
  | "command.orders.confirm"
  | "command.orders.reject"
  | "command.orders.create"
  | "command.orders.edit"
  | "command.comments.write"
  | "command.messages.reply"
  | "command.deliveries.dispatch"
  | "command.deliveries.record_direct"
  | "command.returns.scan"
  | "command.products.update_stock"
  | "command.storefront.toggle";

export interface OutboxCommand {
  id: string;
  idempotencyKey: string;
  kind: OutboxCommandKind;
  payload: Record<string, unknown>;
  state: "queued" | "sent" | "committed" | "failed";
  createdAt: string;
  error?: string;
}

export interface DailyOrderPoint {
  label: string;
  orders: number;
  revenueDzd: number;
}

export interface ExecutivePulse {
  netProfitDzd: number;
  codToCollectDzd: number;
  pendingConfirmCount: number;
  confirmedReadyToShipCount: number;
  inDeliveryCount: number;
  deliveryRatePct: number;
  cpdoDzd: number;
  weekTrend: DailyOrderPoint[];
  lastPcSyncAt: string | null;
}

export interface PairingCredentials {
  workspaceId: string;
  deviceId: string;
  deviceToken: string;
  desktopSigningPublicKey: string;
  desktopEncryptionPublicKey: string;
  shopId: string;
  pairedAt: string;
}
