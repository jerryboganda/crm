# Delivery Gate, labels, 2026-12-25

Scoped report. Covers the Labels page with its form, the labels beside a conversation and on the customer's page, the label filter on the inbox and the customer list, the labels in the audience of a broadcast, and the labels in the file import. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `label-screens.spec.ts`, which goes through every step in English with the light theme and in Arabic with the dark theme. The screens were then looked at in both at 390 and 1440px, and the phone sheet at 360px. A second look had the themes swapped, so each language was seen in both.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px. The labels in the phone sheet fit 360px |
| R-24, R-26, R-35 | PASS | Every control works. Loading, no labels yet, failed and nothing found each have their own words. Staff read who can add labels, and owners get the way there |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px, with a bright yellow and a near-black blue among the colours |
| R-27 | PASS | A taken name, a name that files could not hold, a full list and an archived label are each refused in words. A refused tap goes back |
| R-32 | PASS | Native buttons with a pressed state, selects, details and colour input. A tap and a saved name keep the focus where it was |
| R-34 | PASS | Both themes and both directions |
| R-39 | PASS | Targets measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | No icon font, gradient or shadow. The square before a name carries the colour and turns into the tick |
| R-11, R-14 | PASS | Existing radii, no pill. Labels are rows in a list on the settings page. No cards |
| One accent | PASS | Saffron is not used by the product here. The other colours belong to the business and stay inside its labels. State is a tick and never colour alone |
| R-19 | PASS | No new motion |
| R-17, R-36 | PASS | Counts come from the records |

Found by this gate and fixed:

- On a phone the labels stood under the whole history of the customer. They now stand right under the name.
- The name and the colour in the form stood on two different lines. The two boxes now have one height.
- A label on the settings page stretched to the width of the line under it. It is now as wide as its name.
- With many labels, the search box ran across the whole page at 1440px. It now has a readable width.
