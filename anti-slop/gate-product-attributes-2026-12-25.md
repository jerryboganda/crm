# Delivery Gate, product attributes, 2026-12-25

Scoped report. Covers the Product attributes page with its form, the details of an item in the catalogue form and list, the catalogue file, the details of an item that comes from the website, and what the offer form says about each item. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `attribute-screens.spec.ts`, which goes through every step in English with the light theme and in Arabic with the dark theme. The screenshots were then looked at in both languages with both themes: the pages at 360, 390 and 1440px, and the offer form on a desktop. The offer form in the phone sheet was looked at in English light and Arabic dark at 360px.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px. The offer form in the phone sheet fits 360px |
| R-24, R-26, R-35 | PASS | Every control works. Loading, empty and failed each have their own words. So does a business without a customer field to match |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px, nor in the open offer form |
| R-27 | PASS | A refused file names the row and the attribute. A choice that no customer can match is named before the attribute is saved |
| R-32 | PASS | Native inputs, selects, checkboxes and buttons. Moving an attribute keeps the focus, and closing its form returns it |
| R-34 | PASS | Light and dark in both languages, left to right and right to left |
| R-39 | PASS | Targets measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow or decoration |
| R-11, R-14 | PASS | Attributes are rows in a list, as on the other settings pages. Reasons are lines of text. No cards |
| One accent | PASS | Saffron is not used. A reason against an item uses the red that marks late things elsewhere, and says so in words |
| R-19 | PASS | No new motion |
| R-17, R-36 | PASS | Counts come from the records. An item with a missing value is called not certain, never suitable |

Found by this gate and fixed:

- The preview of a catalogue file pushed the page past 720px in English and 360px in Arabic once it had a column with details. The table now scrolls inside its own frame.
- The kind "One or more choices from a list" was cut off in its box at 1440px. It is shorter.
- In Arabic, the start of an address was shown with its slashes in front. It now reads from left to right.
- "Matches the customer: Lasts" did not say what matched. It now names how long the item lasts.
- An item that does not suit was chosen by itself when nothing else was left. The form now says that nothing suits and leaves the choice open.
- An item that is sold out stood under Does not suit. It now stands under Cannot be sold now.
- The open offer form kept asking for an answer that was already on the profile. It now follows the profile.
