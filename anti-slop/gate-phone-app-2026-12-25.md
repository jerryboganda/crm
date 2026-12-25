# Delivery Gate, the installed app and notifications on phones, 2026-12-25

Scoped report. Covers **Settings → This device**, the same page in the service console, the section about phones under Business details, the line on Today when a device is silent, the link in the account menu, the app icons and the page shown without a connection. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `phone-app.spec.ts`. The spec measures each screen in English with the light theme and in Arabic with the dark theme, as an iPhone, as a browser that blocks notifications, with notifications on, with quiet hours open, with quiet hours from another time zone, in the service console, and Today with its line. The pictures at 390 and 1440px were then looked at.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-01, R-10 | PASS | One new drawing: the thread wave of the product with one knot, as the app icon. `scripts/icons.mjs` draws it. No other icon, gradient or shadow |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px |
| R-11, R-14 | PASS | Existing sections, lines, buttons and radii. The only new style is the spacing of numbered steps |
| R-19 | PASS | No new motion |
| R-24 | PASS | Every choice changes what the server sends. A person whose role gets no notices sees no switch, and an operator who answers no chats is offered only the kind that reaches them. Quiet hours that start and end at the same time are refused with words |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | Loading, failed to load, no devices, blocked, not supported, not on the Home Screen yet and a server without keys each have words of their own, and a next step where there is one |
| R-32 | PASS | Native buttons, checkboxes, time fields and lists |
| R-34 | PASS | Both themes and both directions. The offline page follows the language and theme of the device |
| R-39 | PASS | Targets measure at least 44px. Each Remove button names its device |
| One accent | PASS | The one filled button of a section is the next step: Turn on notifications, or Save choices |
| Copy | PASS | Steps use the words of each browser in the order of its screen. Nothing claims that a phone will ring for certain |

Found by this gate and fixed:

- The note under the title spoke of the Home Screen on a desktop too. It now says what the page is for on any device.
- A due follow-up stood twice on Today, under For you and under Follow-up alerts. It stands once.
- A link to a business that did not load left a loader for ever once its message was closed. A retry button stays now.
- The steps to allow notifications spoke of an address bar in the installed app, which has none, and did not fit Safari on a Mac. Each has its own steps now.
- Quiet hours showed the time zone of the device in hand, and not the one in force. Both show now when they differ.
- Remove did nothing for this device once the browser had dropped its address. The line goes now.

Not checked here: a real iPhone and a real Android phone.
