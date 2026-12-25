import { unzip } from './unzip';

export type Cell = { value: string | number; format: string; formula: boolean };
const plain = (text: string) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/_x005F_/g, '_');
const column = (letters: string) =>
  [...letters].reduce((place, letter) => place * 26 + letter.charCodeAt(0) - 64, 0) - 1;

/** Opens a workbook the way a spreadsheet does, by its own list of sheets and styles. */
export function openWorkbook(bytes: Uint8Array) {
  const files = Object.fromEntries(
    Object.entries(unzip(Buffer.from(bytes))).map(([name, file]) => [name, file.toString('utf8')]),
  );
  const styles = files['xl/styles.xml'];
  const formats = new Map(
    [...styles.matchAll(/<numFmt numFmtId="(\d+)" formatCode="([^"]*)"/g)].map(([, id, code]) => [
      id,
      plain(code),
    ]),
  );
  const looks = [...styles.split('<cellXfs')[1].matchAll(/<xf numFmtId="(\d+)"/g)].map(
    ([, id]) => formats.get(id) ?? id,
  );
  const targets = new Map(
    [...files['xl/_rels/workbook.xml.rels'].matchAll(/Id="(\w+)" Type="[^"]+" Target="([^"]+)"/g)].map(
      ([, id, target]) => [id, target],
    ),
  );
  return {
    files,
    sheets: [...files['xl/workbook.xml'].matchAll(/<sheet name="([^"]*)" sheetId="\d+" r:id="(\w+)"/g)].map(
      ([, name, id]) => {
        const xml = files[`xl/${targets.get(id)}`];
        const rows = [...xml.matchAll(/<row r="\d+">(.*?)<\/row>/gs)].map(([, row]) => {
          const cells: Cell[] = [];
          for (const [, at, style, text, inside] of row.matchAll(
            /<c r="([A-Z]+)\d+" s="(\d+)"( t="inlineStr")?>(.*?)<\/c>/gs,
          ))
            cells[column(at)] = {
              value: text
                ? plain(/<t[^>]*>(.*)<\/t>/s.exec(inside)![1])
                : Number(/<v>(.*)<\/v>/.exec(inside)![1]),
              format: looks[Number(style)],
              formula: inside.includes('<f'),
            };
          return cells;
        });
        return { name: plain(name), xml, rows, rightToLeft: xml.includes('rightToLeft="1"') };
      },
    ),
  };
}
export const values = (rows: Cell[][]) => rows.map((row) => Array.from(row, (cell) => cell?.value ?? null));
