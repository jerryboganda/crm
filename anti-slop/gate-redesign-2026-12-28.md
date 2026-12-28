# Delivery Gate, redesign of the app, 2026-12-28

Scoped report. Covers every signed-in screen under `app/(work)`, the operator console, sign-in, the payment and legal pages, and what they share: `app/styles/`, the shell and the kit. The landing page has its own report, `gate-landing-2026-12-28.md`. The plan for each screen is `docs/REDESIGN.md`.

Evidence comes from the browser specs, run on PostgreSQL, from the live chat specs and from the specs of the production build. Beside them, 81 addresses were opened in English with the light theme and Arabic with the dark theme, measured at 360, 390, 720, 768, 1100, 1280, 1366 and 1440px, and photographed at 390 and 1440px. Three of these were legal pages with nothing published.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-01, R-29 | PASS | Midnight, violet, cream and one saffron, from `DESIGN.md`. The only gradient draws the arrow of a select box |
| R-02, R-16 | PASS | No em dash in the app, the tests or the design documents. Headings say what the screen is for |
| R-03 | PASS | Nothing overflows at the eight widths, and nothing scrolls sideways at 360px |
| R-04, R-08, R-22 | PASS | One set of icons, drawn for the app. An arrow stands only where a button leads on. No stock illustration |
| R-05, R-14 | PASS | The layout follows the work: a split view for chats, a line of steps for a sale, tables for figures, rows for lists |
| R-06 | PASS | Readex Pro for both scripts |
| R-07, R-10, R-13 | PASS | Plain backgrounds, no blur and no glow |
| R-09 | PASS | A coloured word names a state or a label that staff gave. None is decoration |
| R-11, R-12 | PASS | Radii and the one shadow come from the tokens. The shadow marks what lies above the page |
| R-15 | PASS | A screen leads with one filled button. Lists with a decision in each row have one in each row |
| R-17, R-18, R-36, R-38 | PASS | Every figure is counted from records. The demo says that its data is made up |
| R-19 | PASS | Movement on work screens stays within 240ms and shows what changed. The one exception is the line that confirms a save, named in `DESIGN.md`. Reduced motion is respected |
| R-20, R-30, R-31, R-37 | PASS | The thread that joins enquiry, offer, payment and delivery is the app's own. The reasons are in `DESIGN.md` and `docs/REDESIGN.md` |
| R-21, R-34 | PASS | Both themes and both directions |
| R-24, R-26, R-35 | PASS | `walkthrough.spec.ts` works the controls of the app in both languages |
| R-25, R-39 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports nothing at 390 and 1440px. Targets are at least 44px |
| R-27 | PASS | Loading, failed, empty and refused each have their own look and say what to do next |
| R-28 | N/A | No questions block |
| R-32 | PASS | The specs reach the main work with the keyboard |
| R-33 | PASS | All of it is in the source. No script changes the look afterwards |
| R-40 | PASS | Movement uses transform and opacity. No outside script or picture |

Found by this gate and fixed:

- An open chat could stop following new messages, because a message that slid in made the thread too tall for a moment.
- A card that left the list slid past the edge of a small phone, and long stage names did not wrap.
- Printed reports without a logo did not name the business.
- The head of the sheet on a phone was a blurred strip. It is plain now.
- After an approved answer, link, picture or comment topic was saved, the list and the empty form waited for the rest of the app to catch up, and a form opened again at that moment was cleared. Both now follow the save at once, and `ai-screens.spec.ts` holds the rest back to prove it.
- In Arabic the time left for a reply had the wrong case ending.

Open, and not proved by a test:

- The QR code for the authenticator has not been scanned with a real phone.
- **Customer says they paid** cannot be taken back, because the server has no such step.
- A native speaker has not read the new Arabic words.
- In one run of the reminder screens, on a crowded computer, two requests were answered with 404. It did not come back, and its address is unknown. The spec now names the address.
