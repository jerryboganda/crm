# Delivery Gate, targets, commission and the owner of a sale, 2026-12-26

Scoped report. Covers Targets and results, the settings for targets and commission rules, the request for another owner on a paid order with its trace, and the page where a manager decides about it. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `target-screens.spec.ts`. The spec walks an owner, an agent and a manager through the new controls in Arabic with the dark theme and in English with the light theme. The screens were then looked at in both languages at 390 and 1440px.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px. The wide tables scroll in their own frame with the names in view |
| R-24, R-26, R-35 | PASS | The walk sets and ends targets, adds a rule, asks for another owner, approves it, and closes a month. Each step checks what changed, on the other person's screen too |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | Results that cannot be read say so and try again. No target, no rule, no team and no commission each have their own sentence. A wrong figure stays in its field with the reason below |
| R-32 | PASS | Native fields, buttons and details. A target is saved, an owner is asked for and a request is approved with the keyboard alone |
| R-34 | PASS | Both themes and both directions |
| R-39 | PASS | Buttons, links in the lists and summaries measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow or decoration, and no gauge or ring for the share reached |
| R-11, R-14 | PASS | The tables of the reports, the lines of the settings and the panels of Payments to review, as they were |
| One accent | PASS | "Not set" is muted words. Only a waiting request and a closed figure that moved since use the colour for what needs a look |
| R-19 | PASS | Nothing new moves. The last figures stay while the next period loads |

Found by this gate and fixed:

- "Sent to a manager for approval" had the red edge of a failure. It is now shown as done.
- A share of 99.96% read as 100% before the target was reached. Shares are rounded down.
- Requests about owners stood in Payments to review, so a manager without the right to verify payments had a page about payments with none in it. They have their own page now, and its link is there only while something waits.
- Support was led to a page of results that it may not see, and was told that the targets did not load. The link is gone for support, and the page says that it is not theirs.
- Ending a commission rule that had not begun yet said "It ends today". It now says that the rule will not begin.
- "Nobody sees any commission" was untrue once a rule had ended, because earlier months keep theirs. The line speaks of new sales now.
- A target could be worth no more than one order may be, which a whole business passes in a currency with small units. It holds a thousand times that now.

Decided while building:

- With both a number and a value in a target, each share is named. One share for both would have to choose which counts.
- An agent sees one list of figures and no table, because there is only one row.
- The request for another owner says its rule before it is sent: a manager who did not ask for it decides.
