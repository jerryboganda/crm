# Delivery Gate, businesses, limits and agreed plans, 2026-12-26

Scoped report. Covers **Businesses and limits** in the service console, **Plans agreed by hand** with periods and payments under **Plans and income**, the page staff read while their business is suspended, and the agreed plan on the owner's **Plan** page. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `operator-screens.spec.ts`. It works through the screens in English with the light theme and in Arabic with the dark theme. Screenshots at 390 and 1440px were then looked at, not every one of them.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px |
| R-24, R-26, R-35 | PASS | The spec creates a business, sends the link, joins with it, changes limits, suspends, checks again, restores, renews with more seats, and records a payment and a refund. Ending a plan is covered by the services spec only |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | Loading, a failed load with a button, no business yet, no match and a refused account each say so |
| R-32 | PASS | Native links, details, radios and forms. The spec opens the page by keyboard |
| R-34 | PASS | Both themes and both directions |
| R-38 | PASS | Every number is counted from the database. Seats taken and people at work are two figures |
| R-39 | PASS | Targets measure at least 44px. Buttons in a row are read out with the name of the business |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow, pill or decoration |
| R-11, R-14 | PASS | The lists, fields and disclosures of the app |
| One accent | PASS | No new colour. Suspend and End now use the colour for danger |
| R-19 | PASS | No new kind of motion. Rows settle as they do in the console |

Found by this gate and fixed:

- A wide empty gap stood between the name of a business and its figures, and the figures ran down one column. Each business has its own grid now.
- UTC was missing from the list of time zones.
- A plan that starts today was refused when the client's day had not begun yet. It starts at once now.
- **Create a business** stood three times above each other. The form opens with **Enter the details**.
- The dates of an agreed period followed the operator's time zone, so a period from 1 January could read 31 December. They follow the business now.
- A reply that a suspension stopped said that something had changed. It names the suspension now and can be sent again.
- A list of more than 500 businesses hid the rest, and the search did not find them. It asks the server now.

Untouched blocks (outside this edit): N/A
