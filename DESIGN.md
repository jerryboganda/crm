# Design direction

Owner's brief: modern, very high quality, full of animation, micro-interactions and interaction, with a wow effect. This file turns that brief into fields the build can follow. `.claude/skills/antislop` is the filter applied on top.

**Design Read:** Reading this as a daily sales workspace for busy bilingual teams, in a vivid, tactile style, dial ENERGY 3 / RHYTHM 2 / MOTION 3.

- ENERGY 3: strong ink-green rail, large confident numerals, a visible signature motif.
- RHYTHM 2: work screens share one grid. Landing, setup and payment confirmation break it on purpose.
- MOTION 3: choreographed, always answering an action or a state change. Nothing loops.

## Personality

Attentive, quick, warm. The product feels like a good shop floor: nobody is ignored and every promise is written down. It never cheers at staff or hides a problem.

## Identity motif: the thread

One continuous line joins an enquiry to its reply, offer, payment and access. Each confirmed stage draws the next length of line. A stage waiting on something outside the workspace stays open and unfilled. The same line appears in the inbox context, customer history, landing page and loading state, so the motif always carries information.

## Colour

Core: ink green, leaf green, neutral. One accent: saffron, the colour of the thread. Every pair below was computed with the WCAG formula. The lowest text pair is 5.24:1 and the lowest control edge is 3.17:1.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--canvas` | `#EDF2EC` | `#071A16` | Page |
| `--surface` | `#FFFFFF` | `#0E2822` | Panels that hold work |
| `--sunken` | `#E3EBE3` | `#0A211C` | Lists and wells |
| `--ink` | `#0B2A24` | `#E8F3ED` | Text |
| `--muted` | `#4A615A` | `#A3BDB2` | Secondary text |
| `--edge` | `#6F877E` | `#64867A` | Control borders |
| `--leaf` | `#0B6B4D` | `#4CC795` | Primary action, links |
| `--on-leaf` | `#FFFFFF` | `#06201A` | Text on leaf |
| `--signal` | `#F2A41B` | `#F7B53C` | Thread, focus on the rail, one key count |
| `--signal-text` | `#8A5200` | `#F7B53C` | Accent text on a surface |
| `--danger` | `#A62B17` | `#FF9A85` | Failure and removal, always with words |
| `--rail` | `#0B2A24` | `#051410` | Navigation |

Ink green is kept from the first build because staff already know it. Saffron is reserved for the thread and the most urgent item on a screen. Red, amber and green are never the only sign of a state.

A private note is saffron wash inside a dashed `--signal-text` edge, in the thread and in the box it is written in. Its save button is `--signal-text`, and `--leaf` is left to what a customer receives.

Client branding replaces `--leaf` and the logo slot only. A client colour that fails 4.5:1 against its text is adjusted before it is saved, and the owner sees the adjusted colour.

Themes: light, dark and follow-system, chosen by each person. Teams work both in bright shops and late evening shifts, so neither theme is imposed.

## Type

Readex Pro Variable, self-hosted, OFL-1.1. It was drawn for reading ease and covers Latin and Arabic in one design, so mixed messages share weight and rhythm. Tabular figures for money and time.

| Step | Size | Weight |
| --- | --- | --- |
| Display | `clamp(1.75rem, 1.2rem + 2vw, 2.75rem)` | 620 |
| Title | 1.25rem | 600 |
| Body | 1rem | 400 |
| Label | 0.875rem | 550 |
| Meta | 0.8125rem | 420 |

Negative letter-spacing applies to Latin display text only. Arabic keeps natural joining.

## Shape and depth

Radii: 6px controls, 14px panels, 20px sheets. Pills are reserved for the live status marker. Panels sit flat, separated by tone. Shadow marks something above the page: menus, sheets, dialogs. Glass is used on one element at most, the phone context sheet handle bar.

## Spacing

4px base: 4, 8, 12, 16, 24, 40, 64. Work screens use 8 to 24. Public pages use 40 and 64. Phones step down one level.

## Motion

| Moment | Movement | Purpose |
| --- | --- | --- |
| Open a conversation | Row name and avatar move into the thread header | Keeps the person's place |
| Send a reply | Text travels from composer to timeline, then shows delivery state | Confirms what was sent |
| Attach an offer | Card slides into the composer | Shows where the price came from |
| Stage confirmed | Thread draws to the next node | Makes progress visible |
| Payment confirmed | Full thread runs once, amount counts up | The one celebration |
| Queue changes | Rows reorder in place | Prevents losing an item |
| Counts change | Digits roll | Draws the eye to change |
| Press | Control moves 1px and darkens | Acknowledges input |
| Phone context | Sheet follows the finger, settles with a spring | Direct manipulation |

- Work-screen motion lasts 120 to 240ms, can be interrupted, and never delays typing, sending or focus.
- Landing, setup and payment confirmation may use up to 900ms.
- Transform and opacity only, except the thread's stroke.
- `prefers-reduced-motion` removes travel and drawing. State appears at once with the same words.

## Layout

- Desktop work screens: rail, list, work, context. Below 1100px context becomes a drawer. Below 720px one pane shows at a time with bottom navigation and a swipe-up context sheet that also opens from a button.
- On a phone the bar holds Inbox, Tasks, Customers, My shift where shifts are used, and More. Everything else is under More.
- Nothing scrolls sideways. On a phone a table of figures becomes one block for each row, with the name of each column beside its figure.
- Each screen has one focal point: the next person to answer on Today, the message thread in Inbox, the history line in Customers.
- Settings are pages, never sections stacked on Today.
- When the connection is lost, one line in the rail's colours stays at the top of the work until it is back. It has no spinner and says what still works.

## Voice

Short sentences naming the person, item and next step. Buttons say what happens: Send reply, Prepare offer, Remove access. Empty states give the reason and the one action that fills them. English and Arabic are written separately, not translated word for word.

## Assets

The service's own name, logo and colour come from **Service console → Name and look of the service**. Until an operator sets them, a neutral name set in type is shown. Inside a workspace the client's own logo and colour win. People are shown by initials. Demo data is labelled as demo wherever it appears.
