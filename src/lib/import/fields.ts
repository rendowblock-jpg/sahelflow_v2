/**
 * Import field configs — expected fields + aliases for auto-detecting column
 * mappings. Aliases cover French, English, and Arabic common column names.
 */
import { toAsciiDigits } from "@/lib/phone-patterns";

export interface FieldConfig {
  key: string;
  i18nKey: string;
  aliases: string[];
  required: boolean;
}

export const PRODUCT_FIELDS: FieldConfig[] = [
  {
    key: "name",
    i18nKey: "products.name",
    aliases: ["nom", "produit", "product", "designation", "title", "article", "الاسم", "المنتج", "اسم المنتج", "السلعة"],
    required: true,
  },
  {
    key: "sku",
    i18nKey: "products.sku",
    aliases: ["ref", "reference", "code", "barcode", "ean", "sku", "رمز المنتج", "كود", "المرجع"],
    required: false,
  },
  {
    key: "price",
    i18nKey: "products.price",
    aliases: ["prix", "price", "montant", "amount", "prix_vente", "السعر", "الثمن", "سعر البيع"],
    required: true,
  },
  {
    key: "cost",
    i18nKey: "products.cost",
    aliases: ["cout_achat", "cout", "cost", "achat", "wholesale", "prix_achat", "التكلفة", "سعر الشراء", "تكلفة"],
    required: false,
  },
  {
    key: "stock",
    i18nKey: "products.stock",
    aliases: ["quantite", "qty", "quantity", "inventory", "stock", "المخزون", "الكمية", "العدد"],
    required: false,
  },
  {
    key: "category",
    i18nKey: "products.category",
    aliases: ["categorie", "category", "type", "التصنيف", "الفئة", "الصنف"],
    required: false,
  },
  {
    key: "lowStockThreshold",
    i18nKey: "products.lowStockThreshold",
    aliases: ["seuil", "min_stock", "reorder", "حد التنبيه", "الحد الأدنى"],
    required: false,
  },
];

export const CUSTOMER_FIELDS: FieldConfig[] = [
  {
    key: "name",
    i18nKey: "customers.name",
    aliases: ["nom", "nom_complet", "nom et prenom", "prenom", "client", "customer", "name", "fullname", "full_name", "client_name", "الاسم", "الاسم الكامل", "العميل", "الزبون", "اسم العميل", "اسم الزبون"],
    required: true,
  },
  {
    key: "phone",
    i18nKey: "customers.phone",
    aliases: ["tel", "telephone", "telephone_1", "phone", "mobile", "gsm", "numero", "num_tel", "whatsapp", "الهاتف", "رقم الهاتف", "هاتف", "الجوال", "تليفون", "تلفون", "الرقم"],
    required: true,
  },
  {
    key: "phone2",
    i18nKey: "customers.phone2",
    aliases: ["tel2", "tel_2", "telephone_2", "phone2", "phone_2", "mobile2", "gsm2", "هاتف 2", "الهاتف 2", "رقم الهاتف 2"],
    required: false,
  },
  {
    key: "wilaya",
    i18nKey: "customers.wilaya",
    aliases: ["wilaya", "wilaya_name", "to_wilaya_name", "state", "province", "region", "الولاية", "ولاية"],
    required: false,
  },
  {
    key: "commune",
    i18nKey: "customers.commune",
    aliases: ["commune", "commune_name", "to_commune_name", "baladiya", "baladia", "city", "ville", "البلدية", "بلدية", "المدينة"],
    required: false,
  },
  {
    key: "address",
    i18nKey: "customers.address",
    aliases: ["adresse", "adresse_complete", "address", "rue", "street", "العنوان", "عنوان"],
    required: false,
  },
  {
    key: "notes",
    i18nKey: "customers.notes",
    aliases: ["note", "notes", "commentaire", "comment", "remarque", "ملاحظة", "ملاحظات"],
    required: false,
  },
];

/**
 * Convert a string to a number, stripping non-digit chars. Arabic-Indic digits
 * become 0-9 and U+066B (Arabic decimal separator) becomes "."; the Arabic
 * thousands marks (U+066C, U+060C) and "," are dropped with the other symbols.
 */
export function parseNumber(value: string): number {
  const cleaned = toAsciiDigits(value).replace(/\u066B/g, ".").replace(/[^\d.-]/g, "");
  const number = Number(cleaned);
  return Number.isFinite(number) ? number : 0;
}

/**
 * Clean a phone number to 0XXXXXXXXX format. Arabic-Indic digits become 0-9
 * first because /\D/ would strip them as separators.
 */
export function normalizePhone(value: string): string {
  let digits = toAsciiDigits(value).replace(/\D/g, "");
  if (digits.startsWith("213")) digits = `0${digits.slice(3)}`;
  if (digits.startsWith("00")) digits = `0${digits.slice(2)}`;
  return digits;
}

export const ORDER_FIELDS: FieldConfig[] = [
  {
    key: "orderNumber",
    i18nKey: "orders.orderNumber",
    aliases: ["order_number", "n_commande", "num_commande", "order_id", "commande", "numero", "order", "ref", "tracking", "رقم الطلب", "رقم الطلبية", "الطلبية"],
    required: false,
  },
  {
    key: "customerName",
    i18nKey: "customers.name",
    aliases: ["customer_name", "nom_complet", "nom et prenom", "full_name", "fullname", "destinataire", "client", "nom", "prenom", "customer", "name", "buyer", "الاسم الكامل", "اسم العميل", "اسم الزبون", "الاسم", "العميل", "الزبون", "المستلم", "اسم"],
    required: true,
  },
  {
    key: "phone",
    i18nKey: "customers.phone",
    aliases: ["contact_phone", "telephone_1", "phone_number", "num_tel", "numero_telephone", "telephone", "tel", "phone", "mobile", "gsm", "whatsapp", "رقم الهاتف", "رقم الجوال", "الهاتف", "هاتف", "الجوال", "تليفون", "تلفون", "نيميرو", "الرقم"],
    required: true,
  },
  {
    key: "wilaya",
    i18nKey: "customers.wilaya",
    aliases: ["to_wilaya_name", "wilaya_name", "to_wilaya_id", "wilaya_id", "shipping_province", "wilaya", "state", "province", "الولاية", "ولاية"],
    required: true,
  },
  {
    key: "commune",
    i18nKey: "customers.commune",
    aliases: ["to_commune_name", "commune_name", "shipping_city", "commune", "baladiya", "baladia", "city", "ville", "البلدية", "بلدية", "المدينة", "الدائرة"],
    required: false,
  },
  {
    key: "address",
    i18nKey: "customers.address",
    aliases: ["adresse_complete", "shipping_address1", "shipping_address", "adresse", "address", "rue", "stopdesk", "عنوان التوصيل", "العنوان", "عنوان"],
    required: false,
  },
  {
    key: "productSku",
    i18nKey: "products.sku",
    aliases: ["product_sku", "lineitem_sku", "reference_produit", "product_ref", "code_produit", "sku", "رمز المنتج", "كود المنتج"],
    required: false,
  },
  {
    key: "productName",
    i18nKey: "products.productName",
    aliases: ["product_list", "product_name", "nom_produit", "lineitem_name", "produit", "product", "article", "designation", "item", "اسم المنتج", "المنتج", "منتج", "السلعة", "المنتوج"],
    required: false,
  },
  {
    key: "variantSku",
    i18nKey: "products.variantSku",
    aliases: ["variant_sku", "sku_variante", "option_sku", "reference_variante"],
    required: false,
  },
  {
    key: "variantName",
    i18nKey: "products.variant",
    aliases: ["lineitem_variant", "variant", "variante", "option", "taille", "size", "couleur", "color", "المقاس", "اللون", "الخيار", "النوع"],
    required: false,
  },
  {
    key: "quantity",
    i18nKey: "orders.quantity",
    aliases: ["lineitem_quantity", "quantite", "quantity", "qty", "qte", "nombre", "pcs", "pieces", "الكمية", "كمية", "العدد", "عدد"],
    required: true,
  },
  {
    key: "unitPrice",
    i18nKey: "orders.price",
    aliases: ["lineitem_price", "prix_unitaire", "prix_total", "price_total", "montant_cod", "prix", "price", "montant", "amount", "total", "cod", "السعر", "سعر", "الثمن", "المبلغ", "المجموع"],
    required: false,
  },
  {
    key: "deliveryCost",
    i18nKey: "orders.deliveryCost",
    aliases: ["frais_livraison", "prix_livraison", "cout_livraison", "delivery_cost", "livraison", "shipping", "delivery", "frais", "سعر التوصيل", "مصاريف التوصيل", "التوصيل", "توصيل"],
    required: false,
  },
  {
    key: "status",
    i18nKey: "orders.status",
    aliases: ["statut", "status", "etat", "حالة الطلب", "الحالة"],
    required: false,
  },
];

export const EXPENSE_FIELDS: FieldConfig[] = [
  {
    key: "date",
    i18nKey: "accounting.expenseDate",
    aliases: ["date", "jour", "التاريخ", "اليوم"],
    required: true,
  },
  {
    key: "category",
    i18nKey: "accounting.expenseCategory",
    aliases: ["categorie", "category", "type", "التصنيف", "الفئة", "النوع"],
    required: true,
  },
  {
    key: "description",
    i18nKey: "accounting.expenseNotes",
    aliases: ["description", "notes", "libelle", "label", "الوصف", "ملاحظات", "البيان"],
    required: false,
  },
  {
    key: "amount",
    i18nKey: "accounting.expenseAmount",
    aliases: ["montant", "amount", "prix", "total", "المبلغ", "القيمة", "المجموع"],
    required: true,
  },
];

export const ECOMANAGER_CUSTOMER_MAPPING: Record<string, string> = {
  Nom: "name",
  Téléphone: "phone",
  "Téléphone 2": "phone2",
  Wilaya: "wilaya",
  Commune: "commune",
  Adresse: "address",
  Notes: "notes",
};

export const ECOMANAGER_ORDER_MAPPING: Record<string, string> = {
  "N° Commande": "orderNumber",
  Client: "customerName",
  Téléphone: "phone",
  Wilaya: "wilaya",
  Commune: "commune",
  Adresse: "address",
  Produit: "productName",
  Référence: "productSku",
  Variante: "variantName",
  "Référence variante": "variantSku",
  Quantité: "quantity",
  Prix: "unitPrice",
  Livraison: "deliveryCost",
  Statut: "status",
};

export const ECOMANAGER_PRODUCT_MAPPING: Record<string, string> = {
  Nom: "name",
  Référence: "sku",
  Prix: "price",
  Coût: "cost",
  Stock: "stock",
  Catégorie: "category",
};

export const SHOPIFY_ORDER_MAPPING: Record<string, string> = {
  Name: "orderNumber",
  "Customer Name": "customerName",
  Phone: "phone",
  "Shipping Province": "wilaya",
  "Shipping City": "commune",
  "Shipping Address1": "address",
  "Lineitem sku": "productSku",
  "Lineitem name": "productName",
  "Lineitem variant": "variantName",
  "Lineitem quantity": "quantity",
  "Lineitem price": "unitPrice",
  Status: "status",
};
