# Delivery Gate, alerts, 2026-12-26

Scoped report. Covers the settings page **Alerts**, the line on **Today** that names who has a problem, and in the service console the lines about copies, **The service itself**, **Needs attention** and **Who takes the alerts**. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `alert-screens.spec.ts` and `care-screens.spec.ts`, in English with the light theme and in Arabic with the dark theme. Screenshots at 390 and 1440px were then looked at.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px |
| R-24, R-26, R-35 | PASS | Nothing wrong with the service, no copy outside, no test restore and a server without mail each say so in words. A refused save shows its reason |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | Each alert says what it means, what to do first and who has it |
| R-32 | PASS | Native select, checkbox and number field with visible labels. The spec opens the page with the keyboard |
| R-34 | PASS | Both themes and both directions |
| R-39 | PASS | Targets measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow, pill or decoration |
| R-11, R-14 | PASS | The sections, lines and forms of the app. No new style rule |
| One accent | PASS | No new colour. One filled button on the settings page, none in the console form |
| R-19 | PASS | No new motion |

Found by this gate and fixed:

- The lines about the worker, the copies and the test restore touched each other in the console. They now have a gap.
- The reason of a failed backup stood on the left of an Arabic page, away from its own line. It now starts on the same side, and `alert-screens.spec.ts` measures it.
- Late background work said "You do not need to do anything" and "This one is with you" in one line. It now names nobody in the business, on Today and in the letter.
- The card of a channel that lost its connection did not say who has it. It now does, and `live-channels.spec.ts` checks it in both languages.

Untouched blocks: N/A.
