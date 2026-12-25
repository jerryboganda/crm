# Delivery Gate, roles, rights and teams, 2026-12-25

Scoped report. Covers the form under **Change** on Team access, handing over ownership, archived teams, and what a manager of single teams, an agent with extra rights and a second admin find on the existing screens. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `staff-screens.spec.ts`. It works through all of it in English with the light theme and in Arabic with the dark theme, and sends the refused requests straight to the server as well. The screenshots at 390 and 1440px were then looked at, and once more at 360 and 1280px with the themes swapped.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px on ten screens |
| R-24, R-26, R-35 | PASS | What a person may not do is not offered. The right to change targets has no checkbox, because no screen sets targets yet. A wrong business name, a used team name and a page without permission each answer in words |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | Each role says what it does before it is saved. Changing somebody to finance says where their customers go. Archiving says what stays and what is hidden |
| R-32 | PASS | Native select, checkbox and details. The spec opens the form, ticks a team, takes a right away and saves by keyboard alone |
| R-34 | PASS | Both themes and both directions |
| R-39 | PASS | Targets measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow, pill or decoration |
| R-11, R-14 | PASS | Existing lists, sections and radii. One spacing rule was added, between the name of a group and a choice that has a hint |
| One accent | PASS | Green saves. Red is kept for removing access and for handing the business over |
| R-19 | PASS | No new motion |

Found by this gate and fixed:

- Nobody could change a role without removing the person and inviting them again. Role, teams and rights now sit together under the person, and the Teams page still sets what each manager sees.
- A manager of one team who opened a conversation lent to another team saw the shared queue preselected, so one press would have taken it from its holder. The form now names who has it.
- The campaign report showed a manager of one team empty cost and return columns. The columns are gone and one sentence says why.
- "Only their own teams" could be chosen in a business without teams. It is offered once there is a team.
- The activity log said that somebody's rights, teams or reach had changed, and not to what. It now says what the person may see and do from then on.
- A manager of single teams was offered to put an inbox view in everybody's list. Only somebody who sees the whole business is offered that now, and the server refuses it from others.
