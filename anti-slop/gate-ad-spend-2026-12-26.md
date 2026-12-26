# Delivery Gate, ad accounts and costs by campaign, ad set and ad, 2026-12-26

Scoped report. Covers the settings page **Ad accounts**, the campaign report with its three levels and its section **Where the costs come from**, and the days a cost file speaks for. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `live-ad-spend.spec.ts` and `report-screens.spec.ts`. The first walks an owner from an empty page through a refused token, a connected account, the three levels, missing days and a withdrawn token to the removal, in Arabic with the dark theme and in English with the light theme. Screens were then looked at at 390 and 1440px.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | `checkScreen` finds no overflow from 360 to 1440px. The table scrolls in its own frame with the name pinned |
| R-24, R-26, R-35 | PASS | The walk connects, reads now, changes the token, stops, removes and switches the level. Each step checks what changed |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation |
| R-27 | PASS | No account, no cost, no ad set or ad, missing days, a refused token and a failed load each have their own sentence |
| R-32 | PASS | Native fields, buttons and details. The account is connected and the level chosen with the Enter key |
| R-34 | PASS | Both themes and both directions |
| R-39 | PASS | `checkScreen` measures the targets |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow or decoration |
| R-11, R-14 | PASS | The lists, facts, switch and table of the other pages, no new component |
| One accent | PASS | Only a refusal and missing days stand in the warning colour |
| R-19 | PASS | Nothing new moves |

Found by this gate and fixed:

- The comparison with the platform said its numbers cover 2 of 7 days, although the account had been read for all seven. A day without delivery counts as covered now.
- A refused account no longer showed in the report when it was last read. It shows both now.
- One sentence called the access token a key.

Decided while building:

- A cost or a return that cannot be worked out shows its reason in the same cell, never a dash or a zero.
- Costs that belong to no ad set or ad stand in a sentence below the table, so the levels can be compared.
- The return comes first in the table, and the cost per customer beside the cost.

Found by a second look and fixed:

- "Days without a cost" stood beside a cost of 50.00 and could be read as days that cost nothing. A figure now says "Cost incomplete", and the list says "Days whose cost is not known".
- A removed account was still named in the report beside another one.
- A form with a half-typed token was emptied when the state of its account changed.
