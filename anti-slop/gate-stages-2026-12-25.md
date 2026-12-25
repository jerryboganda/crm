# Delivery Gate, sales stages and qualified opportunities, 2026-12-25

Scoped report. Covers the settings screen for sales stages, the opportunity in the side panel and on the board, and the figures for qualified and left out opportunities on the overview, the team page and the record list. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `stage-screens.spec.ts`. The spec walks an owner and an agent through the new controls in Arabic with the dark theme and in English with the light theme, and keeps a list of the owner's main steps. The screens were then looked at in both languages and both themes at 390 and 1440px, and the opportunity in its sheet at 360px.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px, and none in the sheet at 360px. The wide team table scrolls inside its own frame, as before |
| R-24, R-26, R-35 | PASS | The walk renames, adds, moves, hides and shows a stage, marks and unmarks an opportunity, filters by a stage and opens the lists behind both figures. Each step checks what changed. A reader without the right sees no button that would refuse |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | A name that is taken, a stage that somebody filled in the meantime and a list that did not load each say what happened and what to do next |
| R-32 | PASS | Native fields, buttons, details and dialog. A stage is moved with the keyboard alone and the focus stays on the moved stage |
| R-34 | PASS | Both themes and both directions |
| R-39 | PASS | Targets measure at least 44px, in the sheet as well |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow or decoration |
| R-11, R-14 | PASS | Stages are plain lines with a rule between them, like the other settings lists |
| One accent | PASS | Saffron keeps marking progress. A left out opportunity is said in words, not in a colour |
| R-19 | PASS | A moved stage slides to its place with the motion the other lists use, and not at all when motion is reduced |

Found by this gate and fixed:

- Moving a stage to the first place switched off the pressed button and lost the keyboard's place. The focus now goes to the other button of the same stage.
- The buttons of the open stages stood at a different distance on every line. They now line up at the end of the line, with shorter words.
- The four name and step fields broke as three and one. They now stand as names above and steps below.
- In Arabic the reason for leaving out an opportunity ran into the sentence before it. It now has its own line.
- A long column heading pushed the team table further past the edge. The heading is now short and the line above the table explains it.

A second look, with names of 60 letters that have no space, eleven open stages and the marks on the board, found and fixed:

- A long stage name pushed the sales list past the edge at 360px, and squeezed the name of the opportunity into a narrow column on its card. The label now breaks, and goes below the name when it is long.
- With many stages, the places to drop a card shrank until their names broke. They now take a second row.
- The button of a new opportunity said "Mark interested" after the business had renamed that stage. It now says the name of the stage.
- What the customer wants could be noted only while an opportunity was new. It can now be changed until the opportunity is closed.
- The card asked staff to check the activation of a sale that had been refunded in full.
