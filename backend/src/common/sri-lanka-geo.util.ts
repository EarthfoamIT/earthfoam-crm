export interface SriLankaCityEntry {
  city: string;
  district: string;
  province: string;
}

export const SL_DISTRICTS_TO_PROVINCE: Record<string, string> = {
  Colombo: 'Western',
  Gampaha: 'Western',
  Kalutara: 'Western',
  Kandy: 'Central',
  Matale: 'Central',
  'Nuwara Eliya': 'Central',
  Galle: 'Southern',
  Matara: 'Southern',
  Hambantota: 'Southern',
  Jaffna: 'Northern',
  Kilinochchi: 'Northern',
  Mannar: 'Northern',
  Mullaitivu: 'Northern',
  Vavuniya: 'Northern',
  Batticaloa: 'Eastern',
  Ampara: 'Eastern',
  Trincomalee: 'Eastern',
  Kurunegala: 'North Western',
  Puttalam: 'North Western',
  Anuradhapura: 'North Central',
  Polonnaruwa: 'North Central',
  Badulla: 'Uva',
  Monaragala: 'Uva',
  Ratnapura: 'Sabaragamuwa',
  Kegalle: 'Sabaragamuwa',
};

const CITY_DEFS: Array<[string, string]> = [
  // Western - Colombo
  ['Colombo', 'Colombo'],
  ['Colombo 01', 'Colombo'],
  ['Colombo 02', 'Colombo'],
  ['Colombo 03', 'Colombo'],
  ['Colombo 04', 'Colombo'],
  ['Colombo 05', 'Colombo'],
  ['Colombo 06', 'Colombo'],
  ['Colombo 07', 'Colombo'],
  ['Colombo 08', 'Colombo'],
  ['Colombo 09', 'Colombo'],
  ['Colombo 10', 'Colombo'],
  ['Colombo 11', 'Colombo'],
  ['Colombo 12', 'Colombo'],
  ['Colombo 13', 'Colombo'],
  ['Colombo 14', 'Colombo'],
  ['Colombo 15', 'Colombo'],
  ['Dehiwala', 'Colombo'],
  ['Mount Lavinia', 'Colombo'],
  ['Nugegoda', 'Colombo'],
  ['Rajagiriya', 'Colombo'],
  ['Battaramulla', 'Colombo'],
  ['Sri Jayawardenepura Kotte', 'Colombo'],
  ['Kotte', 'Colombo'],
  ['Nawala', 'Colombo'],
  ['Maharagama', 'Colombo'],
  ['Pannipitiya', 'Colombo'],
  ['Kottawa', 'Colombo'],
  ['Homagama', 'Colombo'],
  ['Moratuwa', 'Colombo'],
  ['Ratmalana', 'Colombo'],
  ['Boralesgamuwa', 'Colombo'],
  ['Malabe', 'Colombo'],
  ['Kaduwela', 'Colombo'],
  ['Piliyandala', 'Colombo'],
  ['Kesbewa', 'Colombo'],
  ['Kolonnawa', 'Colombo'],
  ['Wellawatta', 'Colombo'],
  ['Bambalapitiya', 'Colombo'],
  ['Kollupitiya', 'Colombo'],
  ['Thalawathugoda', 'Colombo'],
  ['Kohuwala', 'Colombo'],
  ['Athurugiriya', 'Colombo'],
  ['Padukka', 'Colombo'],
  ['Hanwella', 'Colombo'],
  ['Avissawella', 'Colombo'],
  // Western - Gampaha
  ['Gampaha', 'Gampaha'],
  ['Negombo', 'Gampaha'],
  ['Katunayake', 'Gampaha'],
  ['Seeduwa', 'Gampaha'],
  ['Ja-Ela', 'Gampaha'],
  ['Wattala', 'Gampaha'],
  ['Kelaniya', 'Gampaha'],
  ['Kiribathgoda', 'Gampaha'],
  ['Kadawatha', 'Gampaha'],
  ['Ragama', 'Gampaha'],
  ['Kandana', 'Gampaha'],
  ['Minuwangoda', 'Gampaha'],
  ['Nittambuwa', 'Gampaha'],
  ['Veyangoda', 'Gampaha'],
  ['Mirigama', 'Gampaha'],
  ['Divulapitiya', 'Gampaha'],
  ['Peliyagoda', 'Gampaha'],
  ['Delgoda', 'Gampaha'],
  ['Kochchikade', 'Gampaha'],
  // Western - Kalutara
  ['Kalutara', 'Kalutara'],
  ['Panadura', 'Kalutara'],
  ['Wadduwa', 'Kalutara'],
  ['Horana', 'Kalutara'],
  ['Bandaragama', 'Kalutara'],
  ['Beruwala', 'Kalutara'],
  ['Aluthgama', 'Kalutara'],
  ['Matugama', 'Kalutara'],
  ['Ingiriya', 'Kalutara'],
  // Central - Kandy
  ['Kandy', 'Kandy'],
  ['Peradeniya', 'Kandy'],
  ['Katugastota', 'Kandy'],
  ['Gampola', 'Kandy'],
  ['Nawalapitiya', 'Kandy'],
  ['Kundasale', 'Kandy'],
  ['Digana', 'Kandy'],
  ['Pilimathalawa', 'Kandy'],
  ['Kadugannawa', 'Kandy'],
  ['Akurana', 'Kandy'],
  // Central - Matale
  ['Matale', 'Matale'],
  ['Dambulla', 'Matale'],
  ['Sigiriya', 'Matale'],
  ['Galewela', 'Matale'],
  ['Ukuwela', 'Matale'],
  // Central - Nuwara Eliya
  ['Nuwara Eliya', 'Nuwara Eliya'],
  ['Hatton', 'Nuwara Eliya'],
  ['Talawakelle', 'Nuwara Eliya'],
  ['Nanu Oya', 'Nuwara Eliya'],
  ['Maskeliya', 'Nuwara Eliya'],
  // Southern - Galle
  ['Galle', 'Galle'],
  ['Hikkaduwa', 'Galle'],
  ['Unawatuna', 'Galle'],
  ['Ahangama', 'Galle'],
  ['Koggala', 'Galle'],
  ['Habaraduwa', 'Galle'],
  ['Ambalangoda', 'Galle'],
  ['Bentota', 'Galle'],
  ['Elpitiya', 'Galle'],
  ['Baddegama', 'Galle'],
  ['Karapitiya', 'Galle'],
  // Southern - Matara
  ['Matara', 'Matara'],
  ['Weligama', 'Matara'],
  ['Mirissa', 'Matara'],
  ['Dikwella', 'Matara'],
  ['Akuressa', 'Matara'],
  ['Deniyaya', 'Matara'],
  ['Kamburugamuwa', 'Matara'],
  // Southern - Hambantota
  ['Hambantota', 'Hambantota'],
  ['Tangalle', 'Hambantota'],
  ['Tissamaharama', 'Hambantota'],
  ['Yala', 'Hambantota'],
  ['Ambalantota', 'Hambantota'],
  ['Beliatta', 'Hambantota'],
  // North Western - Kurunegala
  ['Kurunegala', 'Kurunegala'],
  ['Kuliyapitiya', 'Kurunegala'],
  ['Pannala', 'Kurunegala'],
  ['Narammala', 'Kurunegala'],
  ['Wariyapola', 'Kurunegala'],
  ['Mawathagama', 'Kurunegala'],
  ['Polgahawela', 'Kurunegala'],
  // North Western - Puttalam
  ['Puttalam', 'Puttalam'],
  ['Chilaw', 'Puttalam'],
  ['Marawila', 'Puttalam'],
  ['Wennappuwa', 'Puttalam'],
  ['Kalpitiya', 'Puttalam'],
  ['Dankotuwa', 'Puttalam'],
  ['Nattandiya', 'Puttalam'],
  // North Central
  ['Anuradhapura', 'Anuradhapura'],
  ['Kekirawa', 'Anuradhapura'],
  ['Habarana', 'Anuradhapura'],
  ['Polonnaruwa', 'Polonnaruwa'],
  ['Kaduruwela', 'Polonnaruwa'],
  ['Hingurakgoda', 'Polonnaruwa'],
  // Uva
  ['Badulla', 'Badulla'],
  ['Bandarawela', 'Badulla'],
  ['Ella', 'Badulla'],
  ['Haputale', 'Badulla'],
  ['Welimada', 'Badulla'],
  ['Mahiyanganaya', 'Badulla'],
  ['Monaragala', 'Monaragala'],
  ['Wellawaya', 'Monaragala'],
  ['Buttala', 'Monaragala'],
  // Sabaragamuwa
  ['Ratnapura', 'Ratnapura'],
  ['Balangoda', 'Ratnapura'],
  ['Embilipitiya', 'Ratnapura'],
  ['Pelmadulla', 'Ratnapura'],
  ['Eheliyagoda', 'Ratnapura'],
  ['Kegalle', 'Kegalle'],
  ['Mawanella', 'Kegalle'],
  ['Warakapola', 'Kegalle'],
  ['Rambukkana', 'Kegalle'],
  // Eastern
  ['Trincomalee', 'Trincomalee'],
  ['Nilaveli', 'Trincomalee'],
  ['Kinniya', 'Trincomalee'],
  ['Batticaloa', 'Batticaloa'],
  ['Pasikudah', 'Batticaloa'],
  ['Kalkudah', 'Batticaloa'],
  ['Ampara', 'Ampara'],
  ['Kalmunai', 'Ampara'],
  ['Arugam Bay', 'Ampara'],
  ['Pottuvil', 'Ampara'],
  // Northern
  ['Jaffna', 'Jaffna'],
  ['Chavakachcheri', 'Jaffna'],
  ['Point Pedro', 'Jaffna'],
  ['Kilinochchi', 'Kilinochchi'],
  ['Mannar', 'Mannar'],
  ['Vavuniya', 'Vavuniya'],
  ['Mullaitivu', 'Mullaitivu'],
];

export const SL_CITIES: SriLankaCityEntry[] = CITY_DEFS.map(([city, district]) => ({
  city,
  district,
  province: SL_DISTRICTS_TO_PROVINCE[district],
}));

const CITY_LOOKUP = new Map<string, SriLankaCityEntry>();
for (const entry of SL_CITIES) {
  CITY_LOOKUP.set(entry.city.toLowerCase(), entry);
}

export function resolveSriLankaLocation(
  rawCity?: string | null,
  rawAddress?: string | null,
): { city: string | null; district: string | null; province: string | null } {
  const cleanCity = String(rawCity || '').trim();
  const normalizedCity = cleanCity.toLowerCase() === 'please select' ? '' : cleanCity;

  const tryMatchText = (text: string): SriLankaCityEntry | null => {
    const low = text.toLowerCase().trim();
    if (!low) return null;
    if (CITY_LOOKUP.has(low)) return CITY_LOOKUP.get(low)!;

    // Normalize "Colombo 3" -> "Colombo 03", "Mt Lavinia" -> "Mount Lavinia", etc.
    const colNum = low.match(/^colombo\s*-?\s*0?(\d{1,2})$/);
    if (colNum) {
      const padded = `colombo ${colNum[1].padStart(2, '0')}`;
      if (CITY_LOOKUP.has(padded)) return CITY_LOOKUP.get(padded)!;
    }
    if (low.includes('mt lavinia') || low.includes('mt. lavinia')) {
      return CITY_LOOKUP.get('mount lavinia')!;
    }
    if (low.includes('kollupitiya') || low.includes('colpetty')) {
      return CITY_LOOKUP.get('kollupitiya')!;
    }
    if (low.includes('wellawatte')) {
      return CITY_LOOKUP.get('wellawatta')!;
    }

    // Substring match against known cities (longest match first)
    const sorted = [...SL_CITIES].sort((a, b) => b.city.length - a.city.length);
    for (const entry of sorted) {
      const re = new RegExp(`\\b${entry.city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      if (re.test(text)) return entry;
    }

    // District name fallback
    for (const [dist, prov] of Object.entries(SL_DISTRICTS_TO_PROVINCE)) {
      const re = new RegExp(`\\b${dist.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      if (re.test(text)) return { city: normalizedCity || dist, district: dist, province: prov };
    }

    return null;
  };

  const fromCity = normalizedCity ? tryMatchText(normalizedCity) : null;
  if (fromCity) {
    return {
      city: normalizedCity || fromCity.city,
      district: fromCity.district,
      province: fromCity.province,
    };
  }

  const addrStr = String(rawAddress || '').trim();
  const fromAddr = addrStr ? tryMatchText(addrStr) : null;
  if (fromAddr) {
    return {
      city: normalizedCity || fromAddr.city,
      district: fromAddr.district,
      province: fromAddr.province,
    };
  }

  return {
    city: normalizedCity || null,
    district: null,
    province: null,
  };
}
