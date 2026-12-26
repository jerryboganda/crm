# Delivery Gate, team results and saved days, 2026-12-26

Scoped report. Covers the Waits and deals tab with its period choice, the results of one person, the lists behind their figures, Saved days, and the new links in the business, team and campaign reports. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `result-screens.spec.ts` and `report-screens.spec.ts`. The first goes through a shift, a sale, the report, a list, a person's results and a saved shift, in English with the light theme and in Arabic with the dark one. The screens were then looked at in both languages at 390 and 1440px.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px. The wide table scrolls in its own frame with the names pinned |
| R-24, R-26, R-35 | PASS | Every figure that is a link opens a list with the same number of rows, which `results.spec.ts` proves for each one. A nought is no link |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | Loading, failed, denied, no shift, shifts turned off, no target, nothing saved yet, not saved for this day, still running and unchanged each have their own sentence |
| R-32 | PASS | Native tables, details, buttons, links and date fields. The figure, the period and the saved shift open with the keyboard |
| R-34 | PASS | Both themes and both directions |
| R-39 | PASS | Buttons, selects and summaries measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow or decoration |
| R-11, R-14 | PASS | Tables, tallies, facts and lines are those of the other reports |
| One accent | PASS | Only links and the chosen period use it |
| R-19 | PASS | Nothing new moves |

Found by this gate and fixed:

- Dates that make no period left the last report on the screen, faded and hard to read, as if it belonged to them. It is taken away now.
- The heading of one person's saved shift said Everyone. It says the name.
- On a phone the present value stood outside the saved table. The three values now fit beside their name.
- A report of one day read "from" and "to" the same date.

- Saved days had no way to choose a channel. It has the same choice as the report now.
- A saved day said that nothing had changed while two of its people were marked as changed.
- Net receipts in one currency opened the orders of every currency.
- The figures of Targets and results, and each line of commission, opened nothing. They open their sales now.

Decided while building:

- The tab is called Waits and deals, because Team already names the table of first replies and conversion.
- The place of quality scores is not shown empty. It appears with the first score.
- A chat that somebody answered and may no longer open stays in their count, as a line without a name or a link.
