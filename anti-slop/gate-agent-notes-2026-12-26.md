# Delivery Gate, what the agent noted, 2026-12-26

Scoped report. Covers the notes of the agent beside a conversation: the card, its form, the links to the messages, and a payment that the agent passed on to the people who check payments. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `agent-notes-screens.spec.ts`. It runs in English with the light theme and in Arabic with the dark theme. The screens were looked at in both languages at 390 and 1440px.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px with the card and with the form open |
| R-24, R-26, R-35 | PASS | The spec follows a link to its message, opens the form, adds a detail, renews outdated notes and saves. Each step checks what changed. Whoever may only read sees no button |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | An empty card says what will appear there, and an unknown part says that it is unknown. Notes that changed meanwhile say so, and what was typed stays |
| R-32 | PASS | Native fields and buttons. The link and the form open from the keyboard, and the form takes the focus |
| R-34 | PASS | Both themes and both directions. What the customer wrote keeps its own direction |
| R-39 | PASS | Buttons and fields measure at least 44px. Links inside a line are at least 24px high |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow or decoration |
| R-11, R-14 | PASS | The card looks like the sections around it and has no box of its own |
| One accent | PASS | Saffron marks the message that was looked for, as before |
| R-19 | PASS | Nothing new moves |

Found by this gate and fixed:

- On a phone the sheet stayed over the chat after **Show the message**, so nobody saw the message. The sheet now closes.
- The heading of the details touched the first label in the form. It now has room.
