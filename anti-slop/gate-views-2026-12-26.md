# Delivery Gate, who looked at what, 2026-12-26

Scoped report. Covers the page Who looked at what in the settings with its filters and the choice of how long the list is kept, and the link to it on a customer. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `view-screens.spec.ts`, which goes through every step in English with the light theme and in Arabic with the dark theme. The list was looked at at 390px in English and at 1440px in Arabic.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1100, 1280, 1366 and 1440px, and nothing to push sideways at 360px |
| R-24, R-26, R-35 | PASS | Every filter changes the list. Loading, nothing found and failed each have their own words, and a failure offers another try |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | A shorter time deletes lines at once, so it asks first and says so. A longer time does not ask |
| R-32 | PASS | Native selects, date fields, buttons and links. No order or focus is changed |
| R-34 | PASS | Both themes and both directions. Names of people and files keep their own direction |
| R-39 | PASS | Buttons and selects measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | No icon, gradient or shadow |
| R-11, R-14 | PASS | The page uses the rows of the activity log. No new cards or radii |
| One accent | PASS | Leaf on the one button that saves |
| R-19 | PASS | No new motion |
| R-38 | PASS | Every line comes from a record. The page says that a quarter of an hour counts once |

Found by this gate and fixed:

- Opening the list of customers added a line about possible doubles, although none was shown. It is now noted only when names are shown.
- After a shorter time was saved, the form was drawn again and lost a choice made meanwhile. It now keeps it.
- A removed customer kept a link to an empty page. The line now stands without a name and without a link.
- With many chats the page took minutes, so nobody would have seen it. It now finds its fifty lines first.
- What support opened could not be picked out. **Who looked** now offers it.
- A printed report showed the menus, and pale letters when the screen was dark. A button now prints the report alone, with the names of the service and the business.

Decided while building:

- The list is for owners only, because it says where colleagues have been. Opening it is itself noted in the activity log.
- It always has an end, between 1 and 24 months.

Untouched blocks (outside this edit): N/A
