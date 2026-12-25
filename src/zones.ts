/** A zone that both the browser and this server can show a time in. */
export const isZone = (value: string) => {
  if (!/^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

/** Calling codes that belong to one country. Shared ones, such as +1 and +7, say nothing about the hour. */
const callingCodes: Record<string, string> = Object.fromEntries(
  `20EG 27ZA 30GR 31NL 32BE 33FR 34ES 36HU 39IT 40RO 41CH 43AT 44GB 45DK 46SE 47NO 48PL 49DE 51PE 53CU 54AR 57CO 58VE
   60MY 63PH 65SG 66TH 81JP 82KR 84VN 86CN 90TR 91IN 92PK 93AF 94LK 95MM 98IR 211SS 212MA 213DZ 216TN 218LY 220GM
   221SN 222MR 223ML 224GN 225CI 226BF 227NE 228TG 229BJ 230MU 231LR 232SL 233GH 234NG 235TD 236CF 237CM 238CV 239ST
   240GQ 241GA 242CG 244AO 245GW 248SC 249SD 250RW 251ET 252SO 253DJ 254KE 255TZ 256UG 257BI 258MZ 260ZM 261MG 263ZW
   264NA 265MW 266LS 267BW 268SZ 269KM 291ER 297AW 298FO 350GI 351PT 352LU 353IE 354IS 355AL 356MT 357CY 358FI 359BG
   370LT 371LV 372EE 373MD 374AM 375BY 376AD 377MC 378SM 380UA 381RS 382ME 385HR 386SI 387BA 389MK 420CZ 421SK 423LI
   501BZ 502GT 503SV 504HN 505NI 506CR 507PA 509HT 591BO 592GY 594GF 595PY 596MQ 597SR 598UY 670TL 673BN 674NR 676TO
   677SB 678VU 679FJ 680PW 682CK 683NU 685WS 687NC 688TV 692MH 852HK 853MO 855KH 856LA 880BD 886TW 960MV 961LB 962JO
   963SY 964IQ 965KW 966SA 967YE 968OM 970PS 971AE 972IL 973BH 974QA 975BT 977NP 992TJ 993TM 994AZ 995GE 996KG 998UZ`
    .split(/\s+/)
    .map((entry) => [entry.slice(0, -2), entry.slice(-2)]),
);
const countryOf = (phone: string) =>
  phone.startsWith('+')
    ? [4, 3].map((end) => callingCodes[phone.slice(1, end)]).find((country) => country)
    : undefined;

/** Zones that keep the same time all year, named after the place most people there would expect. */
const usual: Record<string, string> = {
  AR: 'America/Buenos_Aires',
  CY: 'Asia/Nicosia',
  UZ: 'Asia/Tashkent',
};
const offset = (zone: string, at: Date) =>
  new Intl.DateTimeFormat('en', { timeZone: zone, timeZoneName: 'longOffset' }).format(at).split(' ').at(-1);
const found = new Map<string, string | null>();

/** The one time a whole country keeps, or null where the hour depends on the town. */
function zoneOf(country: string) {
  const known = found.get(country);
  if (known !== undefined) return known;
  const zones =
    (new Intl.Locale(`und-${country}`) as { getTimeZones?: () => string[] | undefined }).getTimeZones?.() ??
    [];
  const months = Array.from({ length: 12 }, (_, month) => new Date(Date.now() + month * 30.5 * 86_400_000));
  const kinds = new Set(zones.map((zone) => months.map((at) => offset(zone, at)).join()));
  const zone = kinds.size === 1 ? (usual[country] ?? zones[0]) : null;
  found.set(country, zone);
  return zone;
}

/**
 * Where this customer probably lives, for a person to agree to. The stated country speaks first, and a phone number
 * only when no country is stated. Nothing is said when two numbers disagree or the country spans several times.
 */
export function likelyZone(country: string | null, phones: string[]) {
  if (country) return zoneOf(country);
  const zones = new Set(phones.map(countryOf).map((code) => (code ? zoneOf(code) : null)));
  return zones.size === 1 ? [...zones][0] : null;
}
