# Delivery Gate, Learn, 2026-12-30

Full report. Covers the welcome of every role, the Learn page, all 153 lessons, the question that comes back later, the page for leads, the pointer on real pages, the console path and the card for a support visitor. Mode: during. Direction: `DESIGN.md`, section Lessons. It takes the place of the report on the working sample.

Evidence comes from the `learning*.spec.ts` tests, in English with the light theme and Arabic with the dark theme. Every lesson was then looked at as pictures of each scene in English, and a part of them in Arabic on a phone.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-01, R-07, R-10, R-29 | PASS | Colours, one shadow and radii from the tokens. No gradient, glow or blur |
| R-02 | PASS | A search finds no em dash in the lessons, the code or the tests |
| R-03 | PASS | `LEARN-28` measures each scene of all 153 lessons at 360 and 1180px. No part is wider than the picture and nothing scrolls sideways |
| R-04, R-08 | PASS | One new icon, an open book, drawn like the others |
| R-05, R-14 | PASS | The picture is a small copy of the app's own screen, not a card grid |
| R-17, R-18, R-38 | PASS | Customers in a lesson are made up, and the line under the picture says so. The only counts are lessons finished |
| R-19 | PASS | Each movement has its reason in `DESIGN.md`. A scene ends within 5 seconds, never loops, and can be paused and played again |
| R-24, R-26, R-35 | PASS | `LEARN-28` works every lesson to its end. `LEARN-27` opens the real page of every lesson and finds its first control, except the twelve named below |
| R-25, R-39 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports nothing in the first scene, the practice and the question of each lesson. Targets are at least 44px on the pages that `LEARN-7` to `LEARN-10` measure |
| R-27 | PASS | Loading, failed, not for this person, not on screen yet and all finished each have their own words |
| R-32 | PASS | The focus goes to each new heading and to **Next** after practice. Escape closes the pointer |
| R-34 | PASS | Both themes and both directions |
| R-40 | PASS | Movement uses transform and opacity. A lesson loads when it is opened |

Nothing is left out by accident. `LEARN-16` to `LEARN-18` fail when a page has no lesson, or a role is offered one it cannot use. `LEARN-25` holds 872 features to their lessons. `LEARN-26` compares 344 things a person can make the server do with the lessons that teach them. Twelve have no lesson, and each stands in `src/learning/features.ts` with its reason.

Found by this gate and fixed:

- On a phone, half of the board and of the shared-out chats lay outside the picture.
- The pointer lit the menu **Learn this page** in place of the real button for three lessons.
- Managers were offered the lesson on setting commission, which only an owner or an admin can do.
- The pointer missed buttons whose words come with a count or a hint.

Open, and not proved by a test:

- A native speaker has not read the Arabic lessons.
- Nobody who is new to the product has tried them. `docs/USABILITY.md` has the six tasks for five people.
- Twelve lessons point at a control that the test business does not have: eight need a connected channel, and four need a connected AI service, an ad account, two customers who look alike or a colleague who asks for a sale. The pointer says what is missing there.
