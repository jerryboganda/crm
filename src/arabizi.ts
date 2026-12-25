/** Words that are common in Arabic chats and mean nothing in English. */
const common = new Set(
  `ezayak ezzayak izayak ezayek ezayko ezay izay gedan bokra bukra bkam bekam bikam mumkin momken mmkn momkn feen fein
  emta imta leeh aywa aywah tamam tmam keda kda kida delwa2ty ayez aayez ayza aayza awez aawez ayzeen 3andko 3ando 3nd
  fih mafish mafeesh mesh msh sa7 kteer kitir wein kifak kifik keefak bidi biddi baddi abgha agdar insha2allah sama7t
  samaht hadretak ustaz ostaz s3r se3r sa3r elsa3r el-se3r`.split(/\s+/),
);
/** People who write English use these too, or they are a name, so they decide only when nothing else was written. */
const borrowed = new Set(
  `salam salamo alaikom alaykom alekom alaikum ahlan marhaba shokran shukran yalla inshallah inshalla habibi habibti
  abi`.split(/\s+/),
);
/** Digits stand for the sounds that Latin has no letter for: 3 for ayn, 7 for ha, 2 for a glottal stop. */
const digitInside = /^[a-z]+[23567][a-z]+[a-z235679]*$/;
const digitFirst = /^[2357][a-z]{3,}[a-z235679]*$/;
const notArabic =
  /^(?:b2[bcg]|p2p|o2o|c2c|h2o|co2\w*|mp[34]\w*|(?:iphone|pixel|galaxy|note|web|covid|gen|ps)\d\w*|[a-z]+20\d\d|\d+(?:am|pm|zip|up|ply|st|nd|rd|th|kg|km|cm|mm|ml|gb|mb|hrs?|mins?|days?|wks?|weeks?|months?|yrs?|years?|pcs?|pieces?|packs?|pairs?|sets?|stars?|beds?|bedrooms?|baths?|doors?|seats?|seaters?|speeds?|wheels?|persons?|people|kids|print(?:er|ing)?|x|d|k))$/;

/** Arabic typed in Latin letters. One such word in a long English message is a borrowed word, so its share decides. */
export function inLatinLetters(text: string) {
  const words = text.toLowerCase().match(/[a-z0-9]+(?:['-][a-z0-9]+)*/g) ?? [];
  const spoken = words.filter((word) => /[a-z]{2}|\d[a-z]|[a-z]\d/.test(word));
  if (spoken.length && spoken.every((word) => borrowed.has(word))) return true;
  const arabic = spoken.filter(
    (word) =>
      common.has(word) || ((digitInside.test(word) || digitFirst.test(word)) && !notArabic.test(word)),
  );
  return (
    arabic.length > 0 &&
    (arabic.length + spoken.filter((word) => borrowed.has(word)).length) * 4 >= spoken.length
  );
}
