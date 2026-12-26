/**
 * Delivery integration types shared by every courier transport.
 *
 * EcoTrack-backed courier brands are profile data below the `ecotrack`
 * transport. Historical `noest` persistence is accepted only through explicit
 * one-way compatibility helpers; new shipment/provider writes are `ecotrack`.
 */

export type DeliveryStatus =
  | "pending"
  | "created"
  | "picked_up"
  | "in_transit"
  | "at_hub"
  | "out_for_delivery"
  | "delivered"
  | "returned"
  | "refused"
  | "failed";

export interface ShipmentRequest {
  orderId: string;
  orderNumber: string;
  customer: {
    name: string;
    phone: string;
    wilaya: string;
    commune: string;
    address: string;
  };
  items: Array<{
    name: string;
    quantity: number;
    unitPrice: number;
  }>;
  totalPrice: number;
  weight: number;
  notes?: string;
  isExchange?: boolean;
  /**
   * Optional carrier-collected delivery fee. When set, the COD the courier
   * collects = totalPrice + deliveryFee (CodFlow merchant decision 2026-09:
   * the carrier collects product price + delivery fee in one amount).
   */
  deliveryFee?: number;
  /** Optional stop-desk (pickup center) id — presence books a stopdesk delivery. */
  stopDeskId?: string;
  /** Optional sender wilaya name override (Yalidine from_wilaya_name). */
  fromWilaya?: string;
}

export interface ShipmentResult {
  success: boolean;
  trackingId: string;
  labelUrl?: string;
  estimatedDelivery?: string;
  cost: number;
  error?: string;
}

export interface TrackingEvent {
  status: DeliveryStatus;
  timestamp: string;
  location?: string;
  details: string;
}

export interface TrackingInfo {
  trackingId: string;
  status: DeliveryStatus;
  events: TrackingEvent[];
  estimatedDelivery?: string;
  deliveryCompany: string;
}

export interface DeliveryCostEstimate {
  provider: string;
  cost: number;
  estimatedDays?: string;
  available: boolean;
  error?: string;
}

export interface DeliveryCredentials {
  apiId?: string;
  apiToken?: string;
  apiKey?: string;
  [key: string]: string | undefined;
}

export interface CancelShipmentResult {
  success: boolean;
  error?: string;
  cancelled?: boolean;
  action?: "open_dashboard";
  dashboardUrl?: string;
  message?: string;
}

export interface TestConnectionResult {
  ok: boolean;
  message: string;
}

export interface StopDeskCenter {
  id: string;
  name: string;
  address?: string;
  wilaya: string;
  commune?: string;
}

export interface DeliveryAdapter {
  readonly id: string;
  readonly name: string;
  readonly logo: string;
  estimateCost(
    params: {
      wilaya: string;
      commune?: string;
      weight: number;
      codAmount: number;
      deliveryType?: "home" | "stopdesk";
      fromWilaya?: string;
    },
    credentials: DeliveryCredentials,
  ): Promise<DeliveryCostEstimate>;
  createShipment(
    request: ShipmentRequest,
    credentials: DeliveryCredentials,
  ): Promise<ShipmentResult>;
  syncTracking(
    trackingId: string,
    credentials: DeliveryCredentials,
  ): Promise<TrackingInfo>;
  listStopDesks?(
    wilaya: string,
    credentials: DeliveryCredentials,
  ): Promise<StopDeskCenter[]>;
  cancelShipment?(
    trackingId: string,
    credentials: DeliveryCredentials,
  ): Promise<CancelShipmentResult>;
  testConnection?(
    credentials: DeliveryCredentials,
  ): Promise<TestConnectionResult>;
}

export const DELIVERY_PROVIDERS = [
  "yalidine",
  "maystro",
  "zrexpress",
  "ecotrack",
] as const;
export type DeliveryProvider = (typeof DELIVERY_PROVIDERS)[number];

export function normalizeDeliveryProvider(
  provider: string,
): DeliveryProvider | null {
  if (provider === "noest") return "ecotrack";
  return DELIVERY_PROVIDERS.includes(provider as DeliveryProvider)
    ? (provider as DeliveryProvider)
    : null;
}

/**
 * Old clients may still submit `provider: noest` to the pre-Wave-3 credential
 * endpoint. Those writes are redirected into the canonical EcoTrack namespace
 * instead of creating new NOEST secrets.
 */
export function deliverySecretKey(provider: string, field: string): string {
  if (provider === "noest") {
    if (field.startsWith("delivery_ecotrack_")) return field;
    return `delivery_ecotrack_${field}`;
  }
  return `delivery_${provider}_${field}`;
}

function canonicalEcoTrackSecretKeys(): string[] {
  return [
    "carrierName",
    "apiToken",
    "userGuid",
    "createOrderUrl",
    "validateOrderUrl",
    "trackingsUrl",
    "feesUrl",
  ].map((field) => deliverySecretKey("ecotrack", field));
}

/** Raw pre-Wave-3 keys, read/deleted for migration only. */
export function legacyNoestSecretKeys(): string[] {
  return [
    "carrierName",
    "apiToken",
    "userGuid",
    "createOrderUrl",
    "validateOrderUrl",
    "trackingsUrl",
    "feesUrl",
  ].map((field) => `delivery_noest_${field}`);
}

export function deliverySecretKeys(provider: string): string[] {
  switch (provider) {
    case "yalidine":
      return [
        deliverySecretKey("yalidine", "apiId"),
        deliverySecretKey("yalidine", "apiToken"),
        deliverySecretKey("yalidine", "apiBaseUrl"),
        deliverySecretKey("yalidine", "carrierName"),
      ];
    case "maystro":
      return [deliverySecretKey("maystro", "apiToken")];
    case "zrexpress":
      // Legacy/Procolis dialect: apiId (token) + apiKey (key).
      // New api.zrexpress.app dialect (FD-061 EX-2): apiToken ("API Key")
      // + tenant ("Tenant ID"). The adapter picks the dialect from the
      // credential shape; both stay storable side by side.
      return [
        deliverySecretKey("zrexpress", "apiId"),
        deliverySecretKey("zrexpress", "apiKey"),
        deliverySecretKey("zrexpress", "apiToken"),
        deliverySecretKey("zrexpress", "tenant"),
      ];
    case "ecotrack":
      return canonicalEcoTrackSecretKeys();
    case "noest":
      // Compatibility shape for the old credential API: short old field names
      // remain accepted, while canonical full-key fields permit newer clients.
      return [...canonicalEcoTrackSecretKeys(), ...legacyNoestSecretKeys()];
    default:
      return [];
  }
}
