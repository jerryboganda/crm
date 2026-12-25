/** Words that are common in Arabic chats and mean nothing in English. */
const common = new Set(
  `salam salamo alaikom alaykom alekom ahlan marhaba ezayak ezzayak izayak ezayek ezayko ezay izay shokran shukran gedan
  bkam bekam bikam mumkin momken mmkn momkn feen fein emta imta leeh aywa aywah tamam tmam keda kda kida delwa2ty
  ayez aayez ayza aayza awez aawez ayzeen 3andko 3ando 3nd fih mafish mafeesh mesh msh sa7 kteer kitir wein
  kifak kifik keefak bidi biddi baddi abi abgha agdar yalla inshallah insha2allah inshalla sama7t samaht hadretak
  habibi habibti ustaz ostaz s3r se3r sa3r elsa3r el-se3r`.split(/\s+/),
);
/** Digits stand for the sounds that Latin has no letter for: 3 for ayn, 7 for ha, 2 for a glottal stop. */
const digitInside = /^[a-z]+[23567][a-z]+[a-z235679]*$/;
const digitFirst = /^[2357][a-z]{3,}[a-z235679]*$/;
const notArabic =
  /^(?:b2[bcg]|p2p|o2o|c2c|h2o|co2\w*|mp[34]\w*|[a-z]+20\d\d|\d+(?:am|pm|zip|up|ply|st|nd|rd|th|kg|km|cm|mm|ml|gb|mb|hrs?|mins?|days?|weeks?|months?|years?|x|d|k))$/;

/** Arabic typed in Latin letters. One such word in a long English message is a borrowed word, so its share decides. */
export function inLatinLetters(text: string) {
  const words = text.toLowerCase().match(/[a-z0-9]+(?:['-][a-z0-9]+)*/g) ?? [];
  const spoken = words.filter((word) => /[a-z]{2}|\d[a-z]|[a-z]\d/.test(word));
  const arabic = spoken.filter(
    (word) =>
      common.has(word) || ((digitInside.test(word) || digitFirst.test(word)) && !notArabic.test(word)),
  );
  return arabic.length > 0 && arabic.length * 4 >= spoken.length;
}
