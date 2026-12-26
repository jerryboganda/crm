import { aboutThisFile } from './csv.ts';
import { currencyDigits } from './money.ts';
import { shareOf, type Report, type Value, wallTime } from './sheets.ts';
import { zipWriter } from './zip.ts';

const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relations = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const types = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

const marks: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
/** What XML 1.0 cannot hold goes. `_x0041_` means the letter A to Excel, so a text that says so is spelt out. */
const xml = (text: string) =>
  text
    .toWellFormed()
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/_(?=x[0-9a-f]{4}_)/gi, '_x005F_')
    .replace(/[&<>"]/g, (mark) => marks[mark]);
/** The most one cell can hold. */
const cellLength = 32_767;

const letters = (index: number): string =>
  (index >= 26 ? letters(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + (index % 26));

/** Days since the last day of 1899, which is how a workbook keeps a date. */
const serial = (wall: string) => Date.parse(`${wall.replace(' ', 'T')}Z`) / 86_400_000 + 25_569;

/** Names of sheets are short, unlike each other, and free of a few marks. */
function sheetNames(titles: string[]) {
  const taken = new Set<string>();
  return titles.map((title) => {
    const clean =
      title
        .replace(/[\\/?*[\]:]/g, ' ')
        .replace(/^'+|'+$/g, '')
        .trim() || 'Sheet';
    for (let next = 1; ; next++) {
      const tail = next === 1 ? '' : ` ${next}`;
      const name =
        [...clean]
          .slice(0, 31 - tail.length)
          .join('')
          .trim() + tail;
      if (taken.has(name.toLowerCase())) continue;
      taken.add(name.toLowerCase());
      return name;
    }
  });
}

type Look = 'plain' | 'head' | 'total';
/** Each way to show a cell is written once, and cells name it by its place. */
function styles() {
  const formats: string[] = [];
  const looks: string[] = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  const places = new Map<string, number>();
  const own = {
    plain: 'fontId="0" fillId="0" borderId="0"',
    head: 'fontId="1" fillId="2" borderId="1"',
    total: 'fontId="1" fillId="0" borderId="2"',
  };
  return {
    of(format: string, look: Look, wraps = false) {
      const key = `${look} ${wraps} ${format}`;
      let place = places.get(key);
      if (place === undefined) {
        // 49 is text. A cell that holds text stays text, also when somebody edits it.
        const id = format === '@' ? 49 : format === '' ? 0 : 164 + (formats.push(format) - 1);
        place =
          looks.push(
            `<xf numFmtId="${id}" ${own[look]} xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"${format === '' ? ' quotePrefix="1"' : ''}><alignment vertical="top"${wraps ? ' wrapText="1"' : ''}/></xf>`,
          ) - 1;
        places.set(key, place);
      }
      return place;
    },
    file: () =>
      `${head}<styleSheet xmlns="${main}">${
        formats.length
          ? `<numFmts count="${formats.length}">${formats
              .map((format, index) => `<numFmt numFmtId="${164 + index}" formatCode="${xml(format)}"/>`)
              .join('')}</numFmts>`
          : ''
      }<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE6E6E6"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color auto="1"/></bottom><diagonal/></border><border><left/><right/><top style="thin"><color auto="1"/></top><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${looks.length}">${looks.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
  };
}

/** A workbook with what it holds on its first sheet. Only numbers, dates and text go in, and never a formula. */
export function workbook({ title, locale, zone, names: titles, about, sheets }: Report) {
  const style = styles();
  const text = (at: string, value: string, look: Look, wraps = false) => {
    const kept = xml(value.slice(0, cellLength));
    // Excel shows a long text as #### when the cell is marked as text.
    const format = value.length > 255 ? '' : '@';
    return `<c r="${at}" s="${style.of(format, look, wraps)}" t="inlineStr"><is><t${/^\s|\s$|\s\s|\n/.test(kept) ? ' xml:space="preserve"' : ''}>${kept}</t></is></c>`;
  };
  const cell = (at: string, value: Value, look: Look): string => {
    if (value === null || value === '') return '';
    if (typeof value === 'string') return text(at, value, look, look === 'head');
    const number = (amount: number, format: string) =>
      `<c r="${at}" s="${style.of(format, look)}"><v>${amount}</v></c>`;
    if (typeof value === 'number') return number(value, Number.isInteger(value) ? '#,##0' : '#,##0.00');
    if ('money' in value) {
      const digits = currencyDigits(value.currency);
      return number(
        Number((value.money / 10 ** digits).toFixed(digits)),
        `#,##0${digits ? `.${'0'.repeat(digits)}` : ''}\\ [$${value.currency}]`,
      );
    }
    if ('micros' in value) return number(value.micros / 1_000_000, `#,##0.00####\\ [$${value.currency}]`);
    if ('at' in value) return number(serial(wallTime(value.at, zone)), 'yyyy\\-mm\\-dd\\ hh:mm');
    // A workbook believes in a 29 February 1900, so every date before it would show the wrong day.
    if ('day' in value && value.day < '1900-03-01') return text(at, value.day, look);
    if ('day' in value) return number(serial(`${value.day} 00:00:00`), 'yyyy\\-mm\\-dd');
    if ('seconds' in value) return number(Math.round(value.seconds) / 86_400, '[h]:mm:ss');
    if ('share' in value) return number(shareOf(value.share), '0.0%');
    return text(at, value.word, look);
  };

  const direction = locale === 'ar' ? ' rightToLeft="1"' : '';
  const sheetFile = (widths: number[], lines: { cells: Value[]; look: Look }[], table: boolean) => {
    const parts = [
      Buffer.from(
        `${head}<worksheet xmlns="${main}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView${direction} workbookViewId="0">${
          table ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : ''
        }</sheetView></sheetViews><cols>${widths
          .map(
            (width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`,
          )
          .join('')}</cols><sheetData>`,
      ),
    ];
    const names = widths.map((_, index) => letters(index));
    // A thousand rows at a time, because one string for a hundred thousand would need all of it twice.
    for (let start = 0; start < lines.length; start += 1000)
      parts.push(
        Buffer.from(
          lines
            .slice(start, start + 1000)
            .map(({ cells, look }, index) => {
              const row = start + index + 1;
              return `<row r="${row}">${cells.map((value, place) => cell(`${names[place]}${row}`, value, look)).join('')}</row>`;
            })
            .join(''),
        ),
      );
    parts.push(
      Buffer.from(
        `</sheetData><pageSetup orientation="${widths.length > 6 ? 'landscape' : 'portrait'}" fitToHeight="0"/><headerFooter><oddFooter>&amp;C&amp;P / &amp;N</oddFooter></headerFooter></worksheet>`,
      ),
    );
    return Buffer.concat(parts);
  };

  const zip = zipWriter();
  const names = sheetNames([aboutThisFile[locale], ...sheets.map((sheet) => sheet.title)]);
  const list = <T>(each: (place: number) => T) => names.map((_, index) => each(index + 1));
  zip.add(
    '[Content_Types].xml',
    Buffer.from(
      `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${types}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${types}.styles+xml"/>${list(
        (place) =>
          `<Override PartName="/xl/worksheets/sheet${place}.xml" ContentType="${types}.worksheet+xml"/>`,
      ).join('')}</Types>`,
    ),
  );
  zip.add(
    '_rels/.rels',
    Buffer.from(
      `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${relations}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
  );
  zip.add(
    'xl/workbook.xml',
    Buffer.from(
      `${head}<workbook xmlns="${main}" xmlns:r="${relations}"><sheets>${list(
        (place) => `<sheet name="${xml(names[place - 1])}" sheetId="${place}" r:id="rId${place}"/>`,
      ).join('')}</sheets></workbook>`,
    ),
  );
  zip.add(
    'xl/_rels/workbook.xml.rels',
    Buffer.from(
      `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list(
        (place) =>
          `<Relationship Id="rId${place}" Type="${relations}/worksheet" Target="worksheets/sheet${place}.xml"/>`,
      ).join(
        '',
      )}<Relationship Id="rId${names.length + 1}" Type="${relations}/styles" Target="styles.xml"/></Relationships>`,
    ),
  );
  zip.add(
    'xl/worksheets/sheet1.xml',
    sheetFile(
      [32, 60],
      [
        { cells: [title], look: 'total' },
        ...[...titles, ...about].map((cells) => ({ cells, look: 'plain' as const })),
      ],
      false,
    ),
  );
  sheets.forEach(({ columns, rows, totals = [] }, index) => {
    const widthOf = (value: Value) =>
      typeof value === 'string'
        ? value.length
        : value !== null && typeof value === 'object'
          ? 'word' in value
            ? value.word.length
            : 'share' in value
              ? 7
              : 18
          : 8;
    const widths = columns.map(({ label }, place) =>
      Math.min(
        50,
        Math.max(
          Math.min(label.length, 20) + 2,
          ...[...rows.slice(0, 200), ...totals].map((row) => widthOf(row[place]) + 2),
        ),
      ),
    );
    zip.add(
      `xl/worksheets/sheet${index + 2}.xml`,
      sheetFile(
        widths,
        [
          { cells: columns.map(({ label }) => label), look: 'head' },
          ...rows.map((cells) => ({ cells, look: 'plain' as const })),
          ...totals.map((cells) => ({ cells, look: 'total' as const })),
        ],
        true,
      ),
    );
  });
  // The styles are known once every cell is written.
  zip.add('xl/styles.xml', Buffer.from(style.file()));
  return zip.finish();
}
