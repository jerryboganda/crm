/** Reads and writes the words of an email. Screens use it too, so it depends on nothing. */

/** So many people can get a copy of one reply. */
export const mostCopies = 10;
const longest = 20_000;
/** What was quoted is mostly in the thread already, so less of it is kept. */
const longestQuote = 10_000;
/** A letter with pictures inside its code can be many times longer than its words. */
const longestHtml = 1_000_000;
/** Far more than is kept, so a letter made to be slow to read is given up early. */
const enough = 100_000;

/** Marks that change the order of letters on the page can make an address read as another one, so they never get in. */
const clean = (text: string) =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[\0-\x08\x0b-\x1f\x7f-\x9f\u00ad\u200b\u2060\u202a-\u202e\u2066-\u2069\ufeff]/g, '');
/** Stand where the text shows a picture. A letter that brings these two signs itself loses them. */
const pictureMark = /\ue000(\d+)\ue001/g;
const unmarked = (text: string) => text.replace(/[\ue000\ue001]/g, '');

const tidy = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** Direction marks and bold stars sit around the words that name a sender. */
const bare = (line = '') => line.replace(/[\u200e\u200f*]/g, '').trim();
const isQuote = (line = '') => /^[\u200e\u200f\s]*>/.test(line);

const answers = /^\s*(?:(?:re|aw|sv|antw|odp|ynt|رد|الرد)\s*(?:\[\d+\])?\s*[:：]\s*)+/i;
const passedOn = /^\s*(?:fwd?|fw|wg|tr|rv|enc|i|إعادة توجيه|اعادة توجيه|تحويل)\s*[:：]/i;

export const withoutRe = (subject: string) => subject.replace(answers, '').trim();

const forwarded =
  /^(?:-{3,}\s*(?:forwarded message|رسالة مُ?عاد توجيهها|رسالة معاد توجيهها|message transféré|weitergeleitete nachricht|mensaje reenviado)\s*-{3,}|begin forwarded message:|بدء الرسالة المعاد توجيهها:)$/i;
const separator =
  /^(?:_{10,}|-{3,}\s*(?:original message|الرسالة الأصلية|message d.origine|ursprüngliche nachricht|mensaje original|messaggio originale|mensagem original|oorspronkelijk bericht)\s*-{3,})$/i;

const senderLabel = /^(?:from|من|المرسل|de|von|da|van|kimden|от)\s*[:：]\s*\S/i;
const otherLabel =
  /^(?:sent|date|to|cc|تاريخ الإرسال|تم الإرسال|أرسلت|الإرسال|التاريخ|إلى|نسخة|نسخة إلى|envoyé|à|gesendet|datum|an|enviado|enviada|enviado el|fecha|para|data|inviato|a|verzonden|aan|gönderildi|tarih|kime)\s*[:：]/i;
const subjectLabel = /^(?:subject|الموضوع|objet|betreff|asunto|assunto|oggetto|onderwerp|konu)\s*[:：]/i;

/**
 * The lines that some programs put above the earlier letter in place of a sentence. A customer who writes where a
 * journey starts and ends uses the same words, but gives neither an address nor a subject.
 */
function isHeader(lines: string[], at: number) {
  if (!senderLabel.test(bare(lines[at]))) return false;
  const below = lines.slice(at + 1, at + 9).map(bare);
  const end = below.indexOf('');
  const block = end < 0 ? below : below.slice(0, end);
  const others = block.filter((line) => otherLabel.test(line)).length;
  const subject = block.some((line) => subjectLabel.test(line));
  return others + Number(subject) >= 2 && (subject || /@/.test(lines[at]));
}

const digit = '[\\d٠-٩]';
const wrote = [
  'on\\s.*\\swrote\\s*',
  '(?:في|بتاريخ)\\s.*(?:كتب|كتبت|كتابة).*',
  'le\\s.*\\sa écrit\\s*',
  'am\\s.*\\sschrieb.*',
  'el\\s.*\\sescribió\\s*',
  'il\\s.*\\sha scritto\\s*',
  'em\\s.*\\sescreveu\\s*',
  'op\\s.*\\sschreef.*',
  '.*<[^<>\\s]+@[^<>\\s]+>\\s*',
].map((form) => new RegExp(`^${form}:$`, 'i'));
const timeOrAddress = new RegExp(`${digit}{1,2}[:.]${digit}{2}|@`);
const hasDigit = new RegExp(digit);

/**
 * How many lines the sentence above an earlier letter takes, or 0. Programs break it wherever it gets long, and always
 * give a time or an address, which somebody who writes "on Monday you wrote" does not.
 */
function sentence(lines: string[], at: number) {
  if (!hasDigit.test(lines[at])) return 0;
  let whole = '';
  for (let count = 1; count <= 4; count++) {
    const line = bare(lines[at + count - 1]);
    whole = `${whole} ${line}`.trim();
    if (!line || isQuote(line) || whole.length > 500) return 0;
    if (!whole.endsWith(':')) continue;
    if (timeOrAddress.test(whole) && wrote.some((form) => form.test(whole))) return count;
    // In any other language: one line with a number and a colon, right above quoted lines.
    return count === 1 && isQuote(lines.slice(at + 1).find((other) => other.trim())) ? 1 : 0;
  }
  return 0;
}

const joined = (lines: string[]) => tidy(lines.join('\n'));

/**
 * Parts what somebody wrote from the letters their mail program repeated below it. When it is not clear which is
 * which everything counts as written, since a repeat does less harm than a hidden sentence.
 */
export function splitQuoted(text: string, subject = ''): { fresh: string; earlier: string | null } {
  const lines = text.split('\n');
  const whole = { fresh: joined(lines).slice(0, longest), earlier: null };
  const parted = (fresh: string, earlier: string) =>
    fresh && earlier ? { fresh: fresh.slice(0, longest), earlier: earlier.slice(0, longestQuote) } : whole;

  for (let at = 0; at < lines.length; at++) {
    const line = bare(lines[at]);
    // Whoever passes a letter on wants it read.
    if (forwarded.test(line)) return whole;
    const header = isHeader(lines, at) || (separator.test(line) && line.startsWith('-'));
    if (header) {
      if (passedOn.test(subject)) return whole;
      let from = at;
      while (from > 0 && !bare(lines[from - 1])) from--;
      if (from > 0 && separator.test(bare(lines[from - 1]))) from--;
      else from = at;
      return parted(joined(lines.slice(0, from)), joined(lines.slice(at)));
    }
    const count = sentence(lines, at);
    if (!count) continue;
    const below = lines.slice(at + count);
    const first = below.findIndex((other) => other.trim());
    if (!isQuote(below[first])) return parted(joined(lines.slice(0, at)), joined(lines.slice(at)));
    const last = below.findLastIndex(isQuote);
    // Answers written between the quoted lines mean nothing without them.
    if (below.slice(first, last).some((other) => other.trim() && !isQuote(other))) return whole;
    const own = joined([...lines.slice(0, at), '', ...below.slice(last + 1)]);
    return parted(own, joined(lines.slice(at, at + count + last + 1)));
  }

  let end = lines.length;
  while (end > 0 && !lines[end - 1].trim()) end--;
  let from = end;
  while (from > 0 && (isQuote(lines[from - 1]) || !lines[from - 1].trim())) from--;
  return from < end ? parted(joined(lines.slice(0, from)), joined(lines.slice(from))) : whole;
}

const latin =
  'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'.split(
    ' ',
  );
const signs: Record<string, string> = {
  ...Object.fromEntries(latin.map((name, index) => [name, String.fromCharCode(160 + index)])),
  ...{ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", euro: '€', hellip: '…', bull: '•', trade: '™' },
  ...{ ndash: '–', mdash: '\u2014', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', sbquo: '‚', bdquo: '„' },
  ...{ ensp: ' ', emsp: ' ', thinsp: ' ', zwnj: '\u200c', zwj: '\u200d', lrm: '\u200e', rlm: '\u200f' },
  ...{ larr: '←', rarr: '→', check: '✓', lsaquo: '‹', rsaquo: '›' },
};
const decode = (text: string) =>
  text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z][a-z0-9]{1,15}));/gi, (sign, ten, sixteen, name) => {
    if (name) return Object.hasOwn(signs, name) ? signs[name] : sign;
    const code = parseInt(ten ?? sixteen, ten ? 10 : 16);
    return code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) ? '' : String.fromCodePoint(code);
  });

/** The address when it is one a person may follow. Anything that runs or hides something is dropped. */
export function safeLink(address: string) {
  if (!/^\s*(?:https?|mailto):/i.test(address)) return null;
  try {
    const { href } = new URL(address.trim());
    return href.length <= 2000 ? href : null;
  } catch {
    return null;
  }
}

const unread = new Set(['style', 'script', 'title', 'template', 'svg']);
const spaced = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'table', 'pre']);
const blocks = new Set(
  'div li tr section article header footer main center address dl dt dd form fieldset body html caption figure figcaption'.split(
    ' ',
  ),
);
const alone = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'wbr']);

const attribute = (inside: string, name: string) => {
  const found = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(inside);
  return found ? decode(found[1] ?? found[2] ?? found[3] ?? '') : '';
};
const side = (inside: string, name: string) => Number.parseInt(attribute(inside, name), 10);

/** Steps through the code of a page and gives its words and tags in order, however broken the code is. */
function* pieces(html: string) {
  /** Every unclosed quote costs a look at the whole rest, so a letter full of them loses the right to quotes. */
  let patience = 20;
  const tagEnd = (from: number) => {
    let quote = '';
    for (let at = from; patience && at < html.length; at++) {
      const sign = html[at];
      if (quote) quote = sign === quote ? '' : quote;
      else if (sign === '"' || sign === "'") quote = sign;
      else if (sign === '>') return at;
    }
    patience = Math.max(0, patience - 1);
    return html.indexOf('>', from);
  };
  for (let at = 0; at < html.length;) {
    const open = html.indexOf('<', at);
    if (open !== at) yield { words: decode(html.slice(at, open < 0 ? undefined : open)) };
    if (open < 0) return;
    if (html.startsWith('<!--', open)) {
      const close = html.indexOf('-->', open + 4);
      if (close < 0) return;
      at = close + 3;
      continue;
    }
    const [, closing, name] = /^<(\/?)([a-z][a-z0-9:]{0,30})/i.exec(html.slice(open, open + 34)) ?? [];
    if (!name && !/[!?]/.test(html[open + 1] ?? '')) {
      yield { words: '<' };
      at = open + 1;
      continue;
    }
    const close = tagEnd(open + 1);
    if (close < 0) return;
    at = close + 1;
    if (!name) continue;
    const tag = name.toLowerCase();
    const inside = html.slice(open + 1 + closing.length + name.length, close);
    if (!unread.has(tag)) yield { tag, closing: !!closing, inside };
    else if (!closing && !inside.endsWith('/')) {
      const end = new RegExp(`</${tag}[^>]*>`, 'gi');
      end.lastIndex = at;
      if (!end.exec(html)) return;
      at = end.lastIndex;
    }
  }
}

/**
 * Turns the code of a letter into the words it shows. Nothing of the code reaches a screen: no style, no script, no
 * picture from outside. A link becomes its words with the whole address behind them, so it cannot pretend.
 * `own` tells which picture addresses the message server keeps itself.
 */
export function readHtml(code: string, own: (address: string) => boolean = () => false) {
  const lines: string[] = [];
  const pictures: string[] = [];
  let line = '';
  /** Inside this many quotes. */
  let depth = 0;
  /** Inside this many blocks whose spaces count. */
  let exact = 0;
  let link: { href: string; from: number } | null = null;
  let hidden: { tag: string; depth: number } | null = null;

  const empty = () => '> '.repeat(depth).trimEnd();
  const endLink = () => {
    if (!link) return;
    const { href, from } = link;
    const label = line.slice(from).replace(pictureMark, '').trim();
    if (!label) return;
    link = null;
    const address = href.replace(/^mailto:/, '');
    const plain = (words: string) =>
      words
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/\/$/, '');
    if (plain(label) !== plain(address)) line = `${line.trimEnd()} (${address})`;
    else line = line.slice(0, from) + line.slice(from).replace(label, () => address);
  };
  let size = 0;
  const end = () => {
    endLink();
    if (link) link.from = 0;
    if (line.trim()) lines.push(`${'> '.repeat(depth)}${exact ? line.trimEnd() : line.trim()}`);
    size += line.length;
    line = '';
  };
  const gap = () => {
    end();
    if (/[^> ]/.test(lines.at(-1) ?? '')) lines.push(empty());
  };
  const say = (words: string) => {
    if (!exact) {
      const flat = words.replace(/[ \t\n\r\f]+/g, ' ');
      line += !line || line.endsWith(' ') ? flat.trimStart() : flat;
      return;
    }
    const [first, ...rest] = words.split('\n');
    line += first;
    for (const other of rest) {
      if (line.trim()) end();
      else lines.push(empty());
      line = other;
    }
  };

  for (const { words, tag, closing, inside = '' } of pieces(
    unmarked(code.slice(0, longestHtml)),
  ) as Iterable<{
    words?: string;
    tag?: string;
    closing?: boolean;
    inside?: string;
  }>) {
    if (size + line.length > enough) break;
    if (hidden) {
      if (tag === hidden.tag) hidden.depth += closing ? -1 : 1;
      if (!hidden.depth) hidden = null;
    } else if (!tag) say(words ?? '');
    else if (!closing && !alone.has(tag) && /display\s*:\s*none/i.test(attribute(inside, 'style')))
      hidden = { tag, depth: 1 };
    else if (tag === 'br') {
      if (line.trim()) end();
      else lines.push(empty());
    } else if (tag === 'hr') {
      end();
      lines.push('_'.repeat(20));
    } else if (tag === 'img') {
      const source = attribute(inside, 'src');
      // The dots and logos of a signature are not what somebody wanted to show.
      if (!(side(inside, 'width') < 40 || side(inside, 'height') < 40) && pictures.length < 10 && own(source))
        line += `\ue000${pictures.push(source) - 1}\ue001`;
      else if (link && !line.slice(link.from).trim()) say(attribute(inside, 'alt'));
    } else if (tag === 'a') {
      endLink();
      const href = closing ? null : safeLink(attribute(inside, 'href'));
      link = href ? { href, from: line.length } : null;
    } else if (tag === 'td' || tag === 'th') say(' ');
    else if (tag === 'blockquote') {
      end();
      depth = Math.max(0, depth + (closing ? -1 : 1));
    } else if (tag === 'li' && !closing) {
      end();
      line = '• ';
    } else if (tag === 'p' && (closing || /msonormal/i.test(attribute(inside, 'class')))) {
      // One program writes every line as a paragraph, and an empty one for the room between them.
      if (closing && !line.trim()) lines.push(empty());
      end();
    } else if (spaced.has(tag)) {
      gap();
      if (tag === 'pre') exact = Math.max(0, exact + (closing ? -1 : 1));
    } else if (blocks.has(tag)) end();
  }
  end();
  return { text: tidy(clean(lines.join('\n'))), pictures };
}

/** The pictures that stand in this part of a letter, and the part without their marks. */
export const takePictures = (text: string) => ({
  text: tidy(text.replace(pictureMark, '').replace(/^[> ]+$/gm, (line) => line.trimEnd())),
  pictures: [...text.matchAll(pictureMark)].map(([, index]) => Number(index)),
});

export const readPlain = (text: string) => tidy(clean(unmarked(text.slice(0, longestHtml))));

/** Direction by the first letter that has one, as a browser would choose it. */
export const directionOf = (text: string) => {
  const first = /[\p{Script=Arabic}\p{Script=Hebrew}]|\p{L}/u.exec(text)?.[0];
  return !first ? null : /[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(first) ? 'rtl' : 'ltr';
};

/** Text in pieces, with the web addresses in it marked as such. */
export function linkParts(text: string): { text: string; href?: string }[] {
  const parts: { text: string; href?: string }[] = [];
  let done = 0;
  for (const { 0: found, index } of text.matchAll(/\bhttps?:\/\/[^\s<>"'“”«»]{1,2000}/gi)) {
    let address = found;
    // A full stop or a bracket after an address belongs to the sentence, unless the address opened it.
    for (let last; (last = /[.,;:!?،؛؟)\]}]$/.exec(address)?.[0]); address = address.slice(0, -1))
      if (last === ')' && address.split('(').length > address.split(')').length - 1) break;
    const href = safeLink(address);
    if (!href) continue;
    if (index > done) parts.push({ text: text.slice(done, index) });
    parts.push({ text: address, href });
    done = index + address.length;
  }
  if (done < text.length) parts.push({ text: text.slice(done) });
  return parts;
}

const escaped = (text: string) =>
  text.replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`).replace(/ {2}/g, ' &#160;');

/** The code of a letter this app sends. Each line says its own direction, because mail programs do not guess it. */
export function letterHtml(text: string, name: string | null, signature: string) {
  let direction = directionOf(text) ?? 'ltr';
  return [text, ...(name ? ['', name] : ['']), signature]
    .join('\n')
    .split('\n')
    .map((line) => {
      direction = directionOf(line) ?? direction;
      const words = linkParts(line)
        .map((part) =>
          part.href ? `<a href="${escaped(part.href)}">${escaped(part.text)}</a>` : escaped(part.text),
        )
        .join('');
      return `<div dir="${direction}">${words || '<br>'}</div>`;
    })
    .join('\n');
}
