# Delivery Gate, where a sale came from, 2026-12-26

Scoped report. Covers the new sections of the Campaigns report, the page with the evidence of one order, the form for choosing a source by hand, the new columns of the cost file, and the choice of a deal for a registration link. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `attribution-screens.spec.ts`. The spec walks an owner from the report to an order and back in Arabic with the dark theme and in English with the light theme. Screens were then looked at at 390 and 1440px.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | `checkScreen` finds no overflow. Wide tables scroll in their own frame |
| R-24, R-26, R-35 | PASS | The walk imports results, changes the days, opens a count, reads the evidence, chooses a source and takes it back. Each step checks what changed |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation |
| R-27 | PASS | No results of a platform, no visit before a payment and an order that cannot be found each have their own sentence |
| R-32 | PASS | Native fields, buttons and details. The choice is taken back with the Enter key |
| R-34 | PASS | Both themes and both directions |
| R-39 | PASS | `checkScreen` measures the targets |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow or decoration, and no funnel drawing |
| R-11, R-14 | PASS | The lists and tables of the other reports, no new card |
| One accent | PASS | An unknown source is plain words, not a warning |
| R-19 | PASS | Nothing new moves |

Found by this gate and fixed:

- The cost file with platform results could not be imported: its check called the file outdated because the columns came back in another order.
- A deal counted as brought by an ad when the ad was opened only after the deal had qualified.

Decided while building:

- "Unknown source" and "Proven without an ad" are separate counts. A link without tags proves neither.
- The evidence says what is missing at each step instead of leaving the step out.
- What a platform claims has its own table with the reasons below it, and is never added to the counts here.

Second look, same day, in both languages and both themes at 360 and 1440px. Found and fixed:

- The orders of a campaign that nobody has claimed could not be opened from the table.
- The evidence did not say whether an id, a name or a person joins a visit to its campaign.
- A campaign on another platform than Meta, Google or TikTok could not be named by hand.
- A website opened without any tag counted as a known source.
