// Country search for the currency picker. Pure: no DOM, no storage.

// ISO-3166 alpha-2 region -> the single currency usually used there (ISO-4217).
// Euro area incl. microstates, Croatia (2023), Bulgaria (2026-01-01), Montenegro and Kosovo.
export const REGION_CURRENCY = {
  AD: 'EUR', AE: 'AED', AF: 'AFN', AG: 'XCD', AI: 'XCD', AL: 'ALL', AM: 'AMD', AO: 'AOA', AR: 'ARS', AS: 'USD',
  AT: 'EUR', AU: 'AUD', AW: 'AWG', AX: 'EUR', AZ: 'AZN',
  BA: 'BAM', BB: 'BBD', BD: 'BDT', BE: 'EUR', BF: 'XOF', BG: 'EUR', BH: 'BHD', BI: 'BIF', BJ: 'XOF', BL: 'EUR',
  BM: 'BMD', BN: 'BND', BO: 'BOB', BQ: 'USD', BR: 'BRL', BS: 'BSD', BT: 'BTN', BV: 'NOK', BW: 'BWP', BY: 'BYN', BZ: 'BZD',
  CA: 'CAD', CC: 'AUD', CD: 'CDF', CF: 'XAF', CG: 'XAF', CH: 'CHF', CI: 'XOF', CK: 'NZD', CL: 'CLP', CM: 'XAF',
  CN: 'CNY', CO: 'COP', CR: 'CRC', CU: 'CUP', CV: 'CVE', CW: 'XCG', CX: 'AUD', CY: 'EUR', CZ: 'CZK',
  DE: 'EUR', DJ: 'DJF', DK: 'DKK', DM: 'XCD', DO: 'DOP', DZ: 'DZD',
  EC: 'USD', EE: 'EUR', EG: 'EGP', EH: 'MAD', ER: 'ERN', ES: 'EUR', ET: 'ETB',
  FI: 'EUR', FJ: 'FJD', FK: 'FKP', FM: 'USD', FO: 'DKK', FR: 'EUR',
  GA: 'XAF', GB: 'GBP', GD: 'XCD', GE: 'GEL', GF: 'EUR', GG: 'GBP', GH: 'GHS', GI: 'GIP', GL: 'DKK', GM: 'GMD',
  GN: 'GNF', GP: 'EUR', GQ: 'XAF', GR: 'EUR', GS: 'GBP', GT: 'GTQ', GU: 'USD', GW: 'XOF', GY: 'GYD',
  HK: 'HKD', HM: 'AUD', HN: 'HNL', HR: 'EUR', HT: 'HTG', HU: 'HUF',
  ID: 'IDR', IE: 'EUR', IL: 'ILS', IM: 'GBP', IN: 'INR', IO: 'USD', IQ: 'IQD', IR: 'IRR', IS: 'ISK', IT: 'EUR',
  JE: 'GBP', JM: 'JMD', JO: 'JOD', JP: 'JPY',
  KE: 'KES', KG: 'KGS', KH: 'KHR', KI: 'AUD', KM: 'KMF', KN: 'XCD', KP: 'KPW', KR: 'KRW', KW: 'KWD', KY: 'KYD', KZ: 'KZT',
  LA: 'LAK', LB: 'LBP', LC: 'XCD', LI: 'CHF', LK: 'LKR', LR: 'LRD', LS: 'LSL', LT: 'EUR', LU: 'EUR', LV: 'EUR', LY: 'LYD',
  MA: 'MAD', MC: 'EUR', MD: 'MDL', ME: 'EUR', MF: 'EUR', MG: 'MGA', MH: 'USD', MK: 'MKD', ML: 'XOF', MM: 'MMK',
  MN: 'MNT', MO: 'MOP', MP: 'USD', MQ: 'EUR', MR: 'MRU', MS: 'XCD', MT: 'EUR', MU: 'MUR', MV: 'MVR', MW: 'MWK',
  MX: 'MXN', MY: 'MYR', MZ: 'MZN',
  NA: 'NAD', NC: 'XPF', NE: 'XOF', NF: 'AUD', NG: 'NGN', NI: 'NIO', NL: 'EUR', NO: 'NOK', NP: 'NPR', NR: 'AUD',
  NU: 'NZD', NZ: 'NZD',
  OM: 'OMR',
  PA: 'PAB', PE: 'PEN', PF: 'XPF', PG: 'PGK', PH: 'PHP', PK: 'PKR', PL: 'PLN', PM: 'EUR', PN: 'NZD', PR: 'USD',
  PS: 'ILS', PT: 'EUR', PW: 'USD', PY: 'PYG',
  QA: 'QAR',
  RE: 'EUR', RO: 'RON', RS: 'RSD', RU: 'RUB', RW: 'RWF',
  SA: 'SAR', SB: 'SBD', SC: 'SCR', SD: 'SDG', SE: 'SEK', SG: 'SGD', SH: 'SHP', SI: 'EUR', SJ: 'NOK', SK: 'EUR',
  SL: 'SLE', SM: 'EUR', SN: 'XOF', SO: 'SOS', SR: 'SRD', SS: 'SSP', ST: 'STN', SV: 'USD', SX: 'XCG', SY: 'SYP', SZ: 'SZL',
  TC: 'USD', TD: 'XAF', TF: 'EUR', TG: 'XOF', TH: 'THB', TJ: 'TJS', TK: 'NZD', TL: 'USD', TM: 'TMT', TN: 'TND',
  TO: 'TOP', TR: 'TRY', TT: 'TTD', TV: 'AUD', TW: 'TWD', TZ: 'TZS',
  UA: 'UAH', UG: 'UGX', UM: 'USD', US: 'USD', UY: 'UYU', UZ: 'UZS',
  VA: 'EUR', VC: 'XCD', VE: 'VES', VG: 'USD', VI: 'USD', VN: 'VND', VU: 'VUV',
  WF: 'XPF', WS: 'WST',
  XK: 'EUR',
  YE: 'YER', YT: 'EUR',
  ZA: 'ZAR', ZM: 'ZMW', ZW: 'ZWG',
};

// Names Israelis use that Intl does not give. Alias -> region.
export const HE_ALIASES = {
  'ארה"ב': 'US', 'ארהב': 'US', 'אמריקה': 'US',
  'אנגליה': 'GB', 'סקוטלנד': 'GB', 'לונדון': 'GB',
  'גרוזיה': 'GE',
  'אמירויות': 'AE', 'דובאי': 'AE',
  'הולנד': 'NL',
  'צכיה': 'CZ',
  'תורכיה': 'TR',
  'בלגיה': 'BE',
  'שוויץ': 'CH', 'שווייץ': 'CH',
};

// Lowercase, drop geresh/gershayim and quotes, collapse spaces, trim.
export function normalizeSearch(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[׳״'"`‘’“”]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const cache = new Map();

// Map<currency, string[]> of country names (per locale, plus aliases). Built once per locale list.
export function countryIndex(locales = ['he', 'en']) {
  const key = locales.join(',');
  if (cache.has(key)) return cache.get(key);
  const index = new Map();
  const add = (cur, name) => {
    if (!name) return;
    const arr = index.get(cur) ?? [];
    if (!arr.includes(name)) arr.push(name);
    index.set(cur, arr);
  };
  let namers = [];
  try {
    namers = locales.map((l) => new Intl.DisplayNames(l, { type: 'region' }));
  } catch { namers = []; }
  for (const [region, cur] of Object.entries(REGION_CURRENCY)) {
    for (const n of namers) {
      try {
        const name = n.of(region);
        if (name && name !== region) add(cur, name);
      } catch { /* unknown region in this runtime */ }
    }
  }
  for (const [alias, region] of Object.entries(HE_ALIASES)) add(REGION_CURRENCY[region], alias);
  cache.set(key, index);
  return index;
}

// If `name` is one of HE_ALIASES, its region's canonical Hebrew (Intl) name; otherwise null.
export function aliasCanonicalName(name) {
  const n = normalizeSearch(name);
  const key = Object.keys(HE_ALIASES).find((a) => normalizeSearch(a) === n);
  if (!key) return null;
  try { return new Intl.DisplayNames('he', { type: 'region' }).of(HE_ALIASES[key]) ?? null; } catch { return null; }
}
