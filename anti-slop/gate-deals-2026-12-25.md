# Delivery Gate, deals and follow-ups, 2026-12-25

Scoped report. Covers the opportunity in the side panel and on the customer's page, the follow-ups with and without an opportunity, the new filters and lines of the sales list and board, the report of open deals, the splits of lost deals, and giving several follow-ups to one person from the record list. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `deal-screens.spec.ts`. The spec walks an owner and an agent through the new controls in Arabic with the dark theme and in English with the light theme. The screens were then looked at in both languages and both themes at 390 and 1440px.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px. The table of open deals scrolls inside its own frame, with the stage names in place |
| R-24, R-26, R-35 | PASS | The walk adds, completes, moves and cancels follow-ups, corrects a source, changes an owner, filters the list and the board, and opens the list behind the figures. Each step checks what changed. An agent sees no button to change the owner |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | A follow-up that somebody closed meanwhile, a time that has passed and a person who cannot open every chat each say what happened. Nothing is moved unless all of it can be |
| R-32 | PASS | Native fields, buttons and details. A follow-up is added and completed, and one is chosen from the list, with the keyboard alone |
| R-34 | PASS | Both themes and both directions |
| R-39 | PASS | Buttons and rows measure at least 44px. The box of a row has a 44px target beside the link and is not part of it |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow or decoration |
| R-11, R-14 | PASS | The facts of an opportunity are the plain list the order card uses. Follow-ups are lines with a rule between them |
| One accent | PASS | A follow-up or an opportunity without an owner is said in words, in the colour the inbox uses for the same thing. Nothing depends on the colour |
| R-19 | PASS | No new motion |

Found by this gate and fixed:

- The next follow-up stood twice on the same card, in the facts and in the line under them. The facts now give only its date there.
- After a new date was saved, a moment later the part somebody had just opened closed itself. Only the form for the date starts again now.
- With five ways to split lost deals the row of buttons ran past the edge at 360px. It now takes a second line.
- The record list named only the opportunity, so two follow-ups of one opportunity could not be told apart. It now says what has to be done first.
- In the sales list "Not known" stood alone on a line. The line now says what is not known.
- In Arabic the headings of the open deals broke after every word on a phone. They now have room for two.
- The box that chooses every follow-up stood above its own label, and the field for the new owner said "Remind".
- A follow-up that a colleague added to the same chat closed the form somebody else was writing one in, and the words were lost. The form now closes only when its own follow-up is saved.
- Open screens did not hear of a follow-up that was added, moved or closed, or of a corrected source. They do now.
- In Arabic a Latin name stood at the far edge of its row in the sales list, away from the lines under it, and so did the reason in the history of a follow-up. Both start at the same edge as the rest.
- The item filter of Sales and the reports said "Offered item", but it also finds lost deals whose item was chosen without an offer. It now says "Item".
