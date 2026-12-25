# Delivery Gate, message costs and the invoice, 2026-12-25

Scoped report. Covers **Settings → Message costs**, **Settings → Compare with the invoice**, the two lines about costs on Today, the messages section of the service console and the line on **Settings → Broadcasts** that says why messages wait. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `message-charges-screens.spec.ts`. The spec measures every state below in English with the light theme and in Arabic with the dark theme. The pictures at 390 and 1440px were then looked at in both languages.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px. The tables scroll inside their own named region |
| R-24, R-26, R-35 | PASS | Loading, failed load with a retry, no messages, no prices, no free replies, no AI use and no invoice each say what is so and what comes next |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | A refused cap says that a price is missing. A refused sheet names the row and the column. An invoice line that cannot be read keeps what was typed |
| R-32 | PASS | Native selects, inputs, checkboxes, `details` and buttons with a visible label each |
| R-34 | PASS | Both themes and both directions. Codes and amounts keep their own direction |
| R-39 | PASS | Targets measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow or decoration |
| R-11, R-14 | PASS | Existing radii, sections and list rows. No card was added |
| R-19 | PASS | No new motion |
| One accent | PASS | Saffron marks the limit only once the chosen share is passed. Words say the same beside it |
| Real figures | PASS | Every number comes from the counted messages. The screens show no price that the business did not enter |

Found by this gate and fixed:

- The table of delivered messages had seven columns. On a phone the price and the cost were out of sight, and the reason why a message was free was cut. Kind, way of sending and number now stand under the country, so the four columns that remain fit at 390px.
- The heading about free messages in the service console broke over six lines on a phone. It is short now, the month stands under the name, and the line above the table says what counts as free.
- The lines of an invoice stood in one narrow column on a wide screen. Their boxes now share the full width.

Found when the screens were checked a second time, and fixed:

- The help for the limit said that follow-ups wait for the next month. They are dropped after three days, and every text about waiting says so now.
- A provider's whole price list stood open on the page and pushed the rest far down. Prices are grouped by the day they start, a long list stays folded, and one saved with the wrong day is taken back in one step.
- A line with fewer messages on the invoice listed reasons that can only explain more of them. Each line shows the reasons that fit its direction.
- A number that stands on no invoice was not named, and a broadcast held back by the limit gave no reason. Both are said in words.
