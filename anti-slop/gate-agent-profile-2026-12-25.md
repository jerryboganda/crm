# Delivery Gate, agent profile, topics and modes, 2026-12-25

Scoped report. Covers the settings screen for the agent profile with its mode, words, trial, versions and topics, the window with a topic's suggestions, and the hand-over button in a suggested reply. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `agent-screens.spec.ts`. The spec walks an owner through every new control in English with the light theme and in Arabic with the dark theme, and keeps a list of the steps. It then opens the screen as a person who leads one team. The screens were looked at in both languages and both themes at 390 and 1440px.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px, also with the topic form or the window open |
| R-24, R-26, R-35 | PASS | The walk saves, publishes, tries, restores and discards words, gives a number its own profile and takes it back, adds, changes and removes topics, hands a chat over, marks suggestions and turns each mode on and off. Each step checks what changed. Automatic answers and approval are absent until a topic has passed its test, because until then they would do nothing |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | No profile yet, no topics yet, no AI service, a service that does not answer, a taken name, a technical label and a colleague's newer draft each say what happened and what to do next. A refused draft leaves the typed words in place |
| R-32 | PASS | Native fields, buttons, details and dialogs. A refused form puts the focus on the first field to correct, and a button that puts in a name returns the focus to its place in the text |
| R-34 | PASS | Both themes and both directions. English and Arabic words each keep their own direction |
| R-39 | PASS | Targets measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow or decoration |
| R-11, R-14 | PASS | Fields, chat bubbles and lines are the ones the other screens use |
| One accent | PASS | Saffron marks nothing new. The mode is said in words, and the panel uses the same tint as the other switches |
| R-19 | PASS | Topics move with the motion of the other lists, and not at all when motion is reduced |

Found by this gate and fixed:

- A greeting that put the customer's name after a comma kept the comma when there was no name, as in "Welcome,.". The comma now goes with the name.
- The name of a topic and of whoever answers it came in the customer's language, so staff working in Arabic read English names under an English reply. They now read their own language.
- The buttons of the mode panel stretched across half of the panel. They now keep their own width.
- A topic described in English stood at the far side of its line on the Arabic screen, next to the buttons. It now starts under the name of the topic.
- The panel said that the agent suggests replies while everything was paused under **AI help**. It now says that the agent is off, with the reason.
- The language setting was named after a customer who has not written yet, and it never applied to one. It now says when it counts: when the customer's own language is not clear.
- Nothing said that a change to a tested topic costs its test and its approval. The form now says so before the change.
- The message after publishing carried the red edge of a refusal. It now looks like every other message that something went well.
