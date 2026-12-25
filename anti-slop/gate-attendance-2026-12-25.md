# Delivery Gate, shifts and attendance, 2026-12-25

Scoped report. Covers **My shift**, **Team attendance**, the record of one person, the settings page for shifts, the strip above each page on a computer, the prompts on Today, and the words that Availability and the staff lists use while shifts are on. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `attendance-screens.spec.ts`. It works through start, break, return, end, asking and approving in English with the light theme and in Arabic with the dark theme, on a phone and a computer of the same person at once. The screenshots at 390 and 1440px were then looked at.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px on six screens. The table of a team scrolls in its own box on a phone |
| R-24, R-26, R-35 | PASS | Times that did not load, no days yet, a business without shifts and a page without permission each answer in words. A person who does not lead others is not offered Team |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | Switching shifts off says that running shifts end now. The setting says who gets new conversations from then on |
| R-32 | PASS | Native date and time fields, checkbox and details. The spec takes a break and approves a correction by keyboard alone |
| R-34 | PASS | Both themes and both directions |
| R-39 | PASS | Targets measure at least 44px. On a phone the taps of a shift are 56px high and as wide as the panel |
| R-01, R-04, R-07, R-10 | PASS | One new icon in the existing set, for the bottom bar. No gradient, shadow, pill or decoration |
| R-11, R-14 | PASS | Existing panels, lists, tabs, figures and radii. The strip keeps the same height in each state, so nothing jumps |
| One accent | PASS | Green starts a shift and returns from a break. Taking a break and ending a shift are quiet buttons. Red is kept for a shift that was left open |
| R-19 | PASS | No new motion. The line under the tabs is the one that the reports use |

Found by this gate and fixed:

- The two sentences that explain Disconnected and Active stood under every shift, up to fourteen times on one page. They now stand once above the days.
- A break on the day of its own shift repeated the date twice when the day shown was another one. A time now carries its date only when the day changes.
- "The time runs up to the last sign of life" was our word, not theirs. It now says "the last contact with the app".
- My shift showed the running time twice, a minute apart. The running shift in the list leaves its figure to the one at the top.
- A forgotten break was filled in with the last moment the app was heard, as if it had ended then. The field is now empty and has to be answered.
- A computer with a wrong clock showed waiting times and hours by that clock. Both now count from the server's clock.
