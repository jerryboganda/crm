# Delivery Gate, exports and pages to print, 2026-12-26

Scoped report. Covers the Export control on the reports, the lists behind their numbers, customers, deals, targets, the attendance of a team and message costs, the choices on Downloads, the page to print with its paper version, and the list of lost deals. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `export-screens.spec.ts` and `report-screens.spec.ts`. They ask for files, open the workbook again, and open the page to print, in English with the dark theme and in Arabic with the light one. The screens were then looked at in both languages at 390 and 1440px, and the PDFs page by page.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px. The wide table of the page to print scrolls in its own frame |
| R-24, R-26, R-35 | PASS | Each of the three buttons makes its file from each place that offers it. The workbook is downloaded and read, and the page opens and prints |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | Waiting, ready, too many rows, too long for paper, deleted, not allowed and not loaded each have their own sentence. A list without rows says so on the page |
| R-32 | PASS | Native details, buttons and links. The choices open with the keyboard. The page to print has one heading, table heads and a language and direction of its own |
| R-34 | PASS | Both themes and both directions. On paper it is black on white whatever the theme |
| R-39 | PASS | Buttons, selects and summaries measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow or decoration |
| R-11, R-14 | PASS | The folded part, the lines and the facts are those of the other pages |
| One accent | PASS | Only the button to print uses it. A failed file has the colour for what needs a look |
| R-19 | PASS | Nothing new moves |

Found by this gate and fixed:

- An Arabic page called the first of three pages "3 / 1". The numbers keep one direction now.
- Headings of narrow columns broke inside words on paper, such as "Ite m". Words stay whole.
- The page named the business and the report twice, in its heading and again below it.
- The sums of the customer list lost their word, because the column that held it is left off the page.
- The page said that columns were left out where only the currency was, which each amount shows anyway.
- The ring of the keyboard lay over the first line under Export.
- The file of customers shortens their numbers and the list on the screen does not. The control says so before the file is asked for.

Decided while building:

- Three buttons with the same word stand under Export, one for each kind of file, and each has its own name for a screen reader. A menu would hide what the kinds are for.
- The page to print keeps the language it was made in, so a colleague who reads the other language prints the same sheet.
- A page holds at most 5,000 rows. Longer lists say so and point to Excel. Nothing is cut off.
