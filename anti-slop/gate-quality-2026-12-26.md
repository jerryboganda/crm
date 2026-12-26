# Delivery Gate, quality guide and reply review, 2026-12-26

Scoped report. Covers the settings page **Quality guide**, **Replies to review** with its new lists and forms, **My reviewed replies**, and the lines about shares in **AI help**. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `quality-screens.spec.ts`. An owner writes the guide, a supervisor judges two drawn replies and the writer answers, in English with the light theme and in Arabic with the dark theme. Screenshots at 390 and 1440px were then looked at.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px |
| R-24, R-26, R-35 | PASS | No guide, no share, an empty sample and no answer each say so in words. A guide that does not load says so and can be asked for again |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | No decision is saved without a reason, and no error without the rule it breaks or the words that no rule covers it. A guide that somebody else changed meanwhile is not overwritten |
| R-32 | PASS | Native inputs, selects and details with visible labels. The spec writes a rule with the keyboard, and a new rule takes the focus |
| R-34 | PASS | Both themes and both directions |
| R-39 | PASS | Targets measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow, pill or decoration |
| R-11, R-14 | PASS | The sections, lines, switch and comparison of the app. New style rules only for the numbered list and the line between two rules in the form |
| One accent | PASS | No new colour, and one filled button in each form |
| R-19 | PASS | No new motion |

Found by this gate and fixed:

- People refer to a rule by its number, and the list showed none. It is now numbered.
- An error that a supervisor reported said twice why it is one. The correction now stands beside the words, and the reason once, with the decision.
- Two links in the head of the review page stood far apart. They now stand together.
- English rules on an Arabic page had their name on one side and their text on the other. Both now start on the same side.

Found by a second look and fixed:

- A reply that was only a picture stood there empty. Pictures and files now stand beside the words.
- "Against the quality guide" could be chosen where no guide existed, and then nothing could be saved.
- A check that ended while the page was open showed up only after a reload.
- One line said that nobody writes an answer to a comment. The reason is gone.
- Arabic called the business "عملك" on these screens and "نشاطك" everywhere else.

Untouched blocks (outside this edit): N/A
