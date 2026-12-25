# Delivery Gate, approved answers, links and pictures, 2026-12-25

Scoped report. Covers the pages **Approved links** and **Picture library**, the new fields and versions on **Approved answers**, the version line in the catalogue, the picker **Pictures and links** in the reply box, the sources, times and picture of a suggested reply, the training statement on **AI help** and the choice **This is about buying** on a topic. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `knowledge-screens.spec.ts`. The spec walks an owner through every new control in English with the light theme and in Arabic with the dark theme, and keeps a list of the steps. The screens were looked at in both languages and both themes at 390 and 1440px.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px, with the forms, the picker and the suggestion open |
| R-24, R-26, R-35 | PASS | The walk adds, changes and retires a picture and a link, plans a version for later, puts a picture and a link in a reply and sends it, and turns a topic away from buying. Each step checks what changed. A person who may only read sees no form |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | Nothing approved yet, nothing for sale yet, a file that is no picture, no item chosen, crossed dates, a second link for one purpose and contradicting sources each say what happened and what to do next. A refused form keeps what was typed |
| R-32 | PASS | Native fields, buttons, details and dialogs. Every repeated button names what it acts on |
| R-34 | PASS | Both themes and both directions. Addresses run left to right in Arabic too |
| R-39 | PASS | Targets measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow or decoration |
| R-11, R-14 | PASS | Fields, lines and pictures are the ones the other screens use. Answers, links and pictures share one form for source, language and dates |
| One accent | PASS | Saffron marks nothing new |
| R-19 | PASS | Lines move with the motion of the other lists, and not at all when motion is reduced |

Looked at again after a review, with the themes the other way round and at 360px as well.

Found by this gate and fixed:

- An English title on the Arabic page stood at the far left, away from its own details. It now starts with them.
- The training statement was red for a service that works, as if something had broken. It is now plain text under the name of the provider.
- The statement for an address of the client's own named "the terms of OpenAI-compatible", which is no company. It now speaks of whoever runs the service.
- The picture in a suggested reply filled the panel and pushed the sources out of sight. It is smaller now and keeps its own shape.
- When two answers disagreed on a price, the panel said that the suggestion broke a rule. It now says that the sources contradict each other, and names them.
