export interface WilayaEntry {
  code: string;
  ar: string;
  fr: string;
  homeFee: number;
  deskFee: number;
}

/**
 * Complete 69 Algerian wilayas (01–58 classic + 59–69 administrative reform).
 * Used offline for manual orders, Darija AI extraction, and autonomous courier tariff lookup.
 */
export const ALGERIA_WILAYAS: readonly WilayaEntry[] = [
  { code: "01", ar: "أدرار", fr: "Adrar", homeFee: 1100, deskFee: 700 },
  { code: "02", ar: "الشلف", fr: "Chlef", homeFee: 700, deskFee: 450 },
  { code: "03", ar: "الأغواط", fr: "Laghouat", homeFee: 850, deskFee: 550 },
  { code: "04", ar: "أم البواقي", fr: "Oum El Bouaghi", homeFee: 750, deskFee: 450 },
  { code: "05", ar: "باتنة", fr: "Batna", homeFee: 750, deskFee: 450 },
  { code: "06", ar: "بجاية", fr: "Béjaïa", homeFee: 650, deskFee: 400 },
  { code: "07", ar: "بسكرة", fr: "Biskra", homeFee: 800, deskFee: 500 },
  { code: "08", ar: "بشار", fr: "Béchar", homeFee: 1000, deskFee: 650 },
  { code: "09", ar: "البليدة", fr: "Blida", homeFee: 500, deskFee: 350 },
  { code: "10", ar: "البويرة", fr: "Bouira", homeFee: 600, deskFee: 400 },
  { code: "11", ar: "تمنراست", fr: "Tamanrasset", homeFee: 1400, deskFee: 950 },
  { code: "12", ar: "تبسة", fr: "Tébessa", homeFee: 800, deskFee: 500 },
  { code: "13", ar: "تلمسان", fr: "Tlemcen", homeFee: 750, deskFee: 450 },
  { code: "14", ar: "تيارت", fr: "Tiaret", homeFee: 750, deskFee: 450 },
  { code: "15", ar: "تيزي وزو", fr: "Tizi Ouzou", homeFee: 600, deskFee: 400 },
  { code: "16", ar: "الجزائر", fr: "Alger", homeFee: 400, deskFee: 300 },
  { code: "17", ar: "الجلفة", fr: "Djelfa", homeFee: 800, deskFee: 500 },
  { code: "18", ar: "جيجل", fr: "Jijel", homeFee: 700, deskFee: 450 },
  { code: "19", ar: "سطيف", fr: "Sétif", homeFee: 650, deskFee: 400 },
  { code: "20", ar: "سعيدة", fr: "Saïda", homeFee: 750, deskFee: 450 },
  { code: "21", ar: "سكيكدة", fr: "Skikda", homeFee: 700, deskFee: 450 },
  { code: "22", ar: "سيدي بلعباس", fr: "Sidi Bel Abbès", homeFee: 750, deskFee: 450 },
  { code: "23", ar: "عنابة", fr: "Annaba", homeFee: 700, deskFee: 450 },
  { code: "24", ar: "قالمة", fr: "Guelma", homeFee: 750, deskFee: 450 },
  { code: "25", ar: "قسنطينة", fr: "Constantine", homeFee: 650, deskFee: 400 },
  { code: "26", ar: "المدية", fr: "Médéa", homeFee: 600, deskFee: 400 },
  { code: "27", ar: "مستغانم", fr: "Mostaganem", homeFee: 700, deskFee: 450 },
  { code: "28", ar: "المسيلة", fr: "M'Sila", homeFee: 750, deskFee: 450 },
  { code: "29", ar: "معسكر", fr: "Mascara", homeFee: 750, deskFee: 450 },
  { code: "30", ar: "ورقلة", fr: "Ouargla", homeFee: 950, deskFee: 600 },
  { code: "31", ar: "وهران", fr: "Oran", homeFee: 650, deskFee: 400 },
  { code: "32", ar: "البيض", fr: "El Bayadh", homeFee: 900, deskFee: 550 },
  { code: "33", ar: "إليزي", fr: "Illizi", homeFee: 1450, deskFee: 1000 },
  { code: "34", ar: "برج بوعريريج", fr: "Bordj Bou Arréridj", homeFee: 650, deskFee: 400 },
  { code: "35", ar: "بومرداس", fr: "Boumerdès", homeFee: 500, deskFee: 350 },
  { code: "36", ar: "الطارف", fr: "El Tarf", homeFee: 750, deskFee: 450 },
  { code: "37", ar: "تندوف", fr: "Tindouf", homeFee: 1400, deskFee: 950 },
  { code: "38", ar: "تيسمسيلت", fr: "Tissemsilt", homeFee: 750, deskFee: 450 },
  { code: "39", ar: "الوادي", fr: "El Oued", homeFee: 900, deskFee: 550 },
  { code: "40", ar: "خنشلة", fr: "Khenchela", homeFee: 800, deskFee: 500 },
  { code: "41", ar: "سوق أهراس", fr: "Souk Ahras", homeFee: 750, deskFee: 450 },
  { code: "42", ar: "تيبازة", fr: "Tipaza", homeFee: 500, deskFee: 350 },
  { code: "43", ar: "ميلة", fr: "Mila", homeFee: 700, deskFee: 450 },
  { code: "44", ar: "عين الدفلى", fr: "Aïn Defla", homeFee: 650, deskFee: 400 },
  { code: "45", ar: "النعامة", fr: "Naâma", homeFee: 900, deskFee: 550 },
  { code: "46", ar: "عين تموشنت", fr: "Aïn Témouchent", homeFee: 750, deskFee: 450 },
  { code: "47", ar: "غرداية", fr: "Ghardaïa", homeFee: 900, deskFee: 550 },
  { code: "48", ar: "غليزان", fr: "Relizane", homeFee: 700, deskFee: 450 },
  { code: "49", ar: "تيميمون", fr: "Timimoun", homeFee: 1150, deskFee: 750 },
  { code: "50", ar: "برج باجي مختار", fr: "Bordj Badji Mokhtar", homeFee: 1450, deskFee: 1000 },
  { code: "51", ar: "أولاد جلال", fr: "Ouled Djellal", homeFee: 850, deskFee: 550 },
  { code: "52", ar: "بني عباس", fr: "Béni Abbès", homeFee: 1050, deskFee: 700 },
  { code: "53", ar: "عين صالح", fr: "In Salah", homeFee: 1300, deskFee: 850 },
  { code: "54", ar: "عين قزام", fr: "In Guezzam", homeFee: 1450, deskFee: 1000 },
  { code: "55", ar: "تقرت", fr: "Touggourt", homeFee: 900, deskFee: 600 },
  { code: "56", ar: "جانت", fr: "Djanet", homeFee: 1450, deskFee: 1000 },
  { code: "57", ar: "المغير", fr: "El M'Ghair", homeFee: 900, deskFee: 550 },
  { code: "58", ar: "المنيعة", fr: "El Meniaa", homeFee: 1000, deskFee: 650 },
  { code: "59", ar: "آفلو", fr: "Aflou", homeFee: 850, deskFee: 550 },
  { code: "60", ar: "بريكة", fr: "Barika", homeFee: 750, deskFee: 450 },
  { code: "61", ar: "قصر الشلالة", fr: "Ksar Chellala", homeFee: 800, deskFee: 500 },
  { code: "62", ar: "مسعد", fr: "Messaad", homeFee: 850, deskFee: 550 },
  { code: "63", ar: "عين وسارة", fr: "Aïn Oussera", homeFee: 750, deskFee: 450 },
  { code: "64", ar: "بوسعادة", fr: "Bou Saâda", homeFee: 750, deskFee: 450 },
  { code: "65", ar: "الأبيض سيدي الشيخ", fr: "El Abiodh Sidi Cheikh", homeFee: 950, deskFee: 600 },
  { code: "66", ar: "القنطرة", fr: "El Kantara", homeFee: 800, deskFee: 500 },
  { code: "67", ar: "بئر العاتر", fr: "Bir El Ater", homeFee: 850, deskFee: 550 },
  { code: "68", ar: "قصر البخاري", fr: "Ksar El Boukhari", homeFee: 650, deskFee: 400 },
  { code: "69", ar: "العريشة", fr: "El Aricha", homeFee: 850, deskFee: 550 },
];

const BY_CODE = new Map(ALGERIA_WILAYAS.map((w) => [w.code, w]));

export function wilayaByCode(code: string): WilayaEntry {
  const padded = code.trim().padStart(2, "0");
  return BY_CODE.get(padded) ?? ALGERIA_WILAYAS[15]!;
}

export function findWilayaInText(input: string): WilayaEntry | null {
  const norm = input.toLowerCase();
  for (const w of ALGERIA_WILAYAS) {
    if (norm.includes(w.ar) || norm.includes(w.fr.toLowerCase())) {
      return w;
    }
  }
  const aliasMap: Record<string, string> = {
    algiers: "16",
    dzayer: "16",
    wahran: "31",
    qsentina: "25",
    setif: "19",
    bejaia: "06",
    blida: "09",
    tizi: "15",
    annaba: "23",
    batna: "05",
    tlemcen: "13",
    tipaza: "42",
    boumerdes: "35",
  };
  for (const [alias, code] of Object.entries(aliasMap)) {
    if (norm.includes(alias)) return wilayaByCode(code);
  }
  return null;
}
