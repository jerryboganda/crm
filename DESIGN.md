# Design direction

Owner's brief: modern, very high quality, full of animation, micro-interactions and interaction, with a wow effect. This file turns that brief into fields the build can follow. `.claude/skills/antislop` is the filter applied on top.

**Design Read:** Reading this as a daily sales workspace for busy bilingual teams, in a vivid, tactile style, dial ENERGY 3 / RHYTHM 2 / MOTION 3.

- ENERGY 3: a night-violet rail, large confident numerals, a visible signature motif.
- RHYTHM 2: work screens share one grid. Landing, setup and payment confirmation break it on purpose.
- MOTION 3: choreographed, always answering an action, a scroll or a state change. Nothing on a work screen loops.

## Personality

Attentive, quick, warm. The product feels like a good shop floor: nobody is ignored and every promise is written down. It never cheers at staff or hides a problem.

## Identity motif: the thread

One continuous line joins an enquiry to its reply, offer, payment and access. Each confirmed stage draws the next length of line. A stage waiting on something outside the workspace stays open and unfilled. The same line appears in the inbox context, customer history, landing page and loading state, so the motif always carries information.

## Colour

The owner chose the colours on 2026-12-28 and asked for an improved version of them: violet on warm cream by day, violet on midnight by night. Violet is the family brand here, not a default. The improvements: neutrals carry a little violet instead of blue-grey, the deeper violet is the action colour so white text on it reaches 7.10:1, and saffron stays as the one accent because it is the opposite of violet and makes the thread impossible to miss.

Core: violet, cream, night ink. One accent: saffron. Green and red are states, never decoration. Every pair was computed with the WCAG formula. The lowest text pair is 5.28:1 and the lowest control edge is 3.13:1.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--canvas` | `#F6F3EC` | `#0D0A1C` | Page |
| `--surface` | `#FFFDF9` | `#181430` | Cards that hold work |
| `--sunken` | `#ECE7DC` | `#120E26` | Wells, incoming messages |
| `--track` | `#E2DBCC` | `#3B3363` | The empty part of a bar or meter, and rows that load |
| `--ink` | `#1A1533` | `#EFEBFA` | Text |
| `--muted` | `#5A5470` | `#AAA3C4` | Secondary text |
| `--edge` | `#857E99` | `#7A7199` | Control borders |
| `--hairline` | `#DED7C9` | `#2C2550` | Card borders and dividers |
| `--brand` | `#6D28D9` | `#B49BFF` | Primary action, links, selection |
| `--brand-strong` | `#561BB5` | `#CDBCFF` | Hover and pressed |
| `--on-brand` | `#FFFFFF` | `#170C38` | Text on brand |
| `--brand-wash` | `#ECE4FB` | `#2C2158` | Selected rows, outgoing messages, icon tiles |
| `--signal` | `#F2A41B` | `#FFB938` | Thread, focus on the rail, one key count |
| `--signal-text` | `#855000` | `#FFC255` | Accent text on a surface |
| `--signal-wash` | `#FDF0D3` | `#33260F` | Private notes, waiting states |
| `--on-signal` / `--signal-strong` | `#1C1438` / `#FFC65C` | same | Text on saffron, and saffron under the pointer |
| `--good` / `--good-wash` | `#0B6B4D` / `#D9EFE3` | `#5FD6A4` / `#0F2E23` | Money confirmed, connected, on time |
| `--danger` / `--danger-wash` | `#B3202A` / `#FBE4E1` | `#FF9B94` / `#3A1520` | Failure and removal, always with words |
| `--rail` / `--rail-raised` | `#1C1438` / `#35286A` | `#090616` / `#2A2054` | Navigation, the one dark panel of a screen |
| `--on-rail` / `--rail-muted` | `#F1EDFB` / `#BDB2DC` | same | Text on the rail |
| `--rail-hover` / `--scrim` | white at 7% / `#090616` at 60% | same | A tab under the pointer, the ground behind a dialog |

Saffron is reserved for the thread and the most urgent item on a screen. Red, amber and green are never the only sign of a state. No gradient is used as a colour treatment and nothing glows.

A private note is saffron wash inside a dashed `--signal-text` edge, in the thread and in the box it is written in. Its save button is `--signal-text`, and `--brand` is left to what a customer receives.

Client branding replaces the four brand tokens and the logo slot only. A client colour that fails 4.5:1 against its text is adjusted before it is saved, and the owner sees the adjusted colour.

Themes: light, dark and follow-system, chosen by each person from three buttons. The new theme opens as a circle from the button that was pressed. Teams work both in bright shops and late evening shifts, so neither theme is imposed.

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

Radii: 10px controls, 16px cards, 24px sheets and the one hero panel of a screen. Pills are reserved for counts and the live status marker. A card is `--surface` with a 1px `--hairline` border and no shadow. Shadow marks something above the page: menus, sheets, dialogs, a card under the pointer or being dragged. Glass is used on one element at most, the phone context sheet handle bar.

One container per group. A card never holds another bordered card: inside it, rows are divided by hairlines.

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
| Press | Control sinks to 97% and darkens | Acknowledges input |
| Open a page | Head first, then its blocks, 20ms apart, once | Gives the eye an order to read in |
| Choose a tab or view | The marker slides to the new choice | Shows what changed |
| Unfold a section | Height opens and the chevron turns | Keeps the place |
| Tick a box | The tick draws itself | Confirms the choice |
| Save | The button shows it is working, then a drawn tick | Ends the doubt whether it was saved |
| Change the theme | The new theme opens as a circle from the button | Ties the change to the press |
| Point at a row that opens | Its chevron moves on | Says it can be opened |
| Phone context | Sheet follows the finger, settles with a spring | Direct manipulation |

- Work-screen motion lasts 120 to 240ms, delays included, can be interrupted, and never delays typing, sending or focus. The one exception is the line under a button that is saving: it shows real waiting, runs once for 1.6s and stops as soon as the answer is here.
- Landing, setup and payment confirmation may use up to 900ms. On the landing page scrolling may drive a movement, and the strands behind the opening follow the pointer and rest when it does.
- Transform and opacity only, with three exceptions: the thread's stroke, a section that unfolds, and the marker of `.switch`. Bars and meters move by translate inside a clipped track.
- `prefers-reduced-motion` removes travel and drawing. State appears at once with the same words.

### Lessons

A lesson shows how to do one thing. It is the third place, beside landing and setup, where movement may take up to 900ms, because the person came to watch.

| Moment | Movement | Purpose |
| --- | --- | --- |
| A scene opens | The camera moves in on the part that matters | Says where to look |
| A press is shown | A pointer travels, the control sinks, the result settles in | Ties the press to its result |
| A right press in practice | The result appears and a tick draws itself | Confirms it |
| A wrong press in practice | The right control pulses once, beside words that say why | Helps, never fails anyone |
| A step is done | The thread draws to the next node | Shows how far it is |
| The real page | The ring moves from one control to the next | Joins the lesson to the work |

- One scene moves for less than 5 seconds, plays once and stops. **Next** starts the following one. Pause and Replay always stand beside it.
- Movement in a scene is CSS alone, so Pause can stop every part of it at the same place.
- With `prefers-reduced-motion` a scene opens on its result, with a ring around the control that was pressed and the same words.
- The words stand before the picture and say everything the picture shows. The picture is hidden from a screen reader while it plays.
- The ground of a stage is `--rail`, the one dark panel of that screen.
- People in a lesson are made up, and the lesson says so. Practice stays in the browser and sends nothing.
- No points, streaks, ranks or confetti. A finished lesson gets one tick.

## Layout

- Desktop work screens: rail, list, work, context. Below 1240px context becomes a drawer. Below 720px one pane shows at a time with bottom navigation and a swipe-up context sheet that also opens from a button.
- On a phone the bar holds Inbox, Tasks, Customers, My shift where shifts are used, and More. Everything else is under More, which is marked as open while one of them shows and carries the sum of their counts.
- In the rail and the bar only the count of the Inbox is saffron. The other counts are quiet.
- Nothing scrolls sideways. On a phone a table of figures becomes one block for each row, with the name of each column beside its figure.
- Each screen has one focal point: the next person to answer on Today, the message thread in Inbox, the history line in Customers.
- Settings are pages, never sections stacked on Today.
- When the connection is lost, one line in the rail's colours stays at the top of the work until it is back. It has no spinner and says what still works.

## The kit

Every screen is built from these. A screen that needs something else adds it here first.

| Piece | Where | Rule |
| --- | --- | --- |
| `Page` | `frame.tsx` | One `h1`, one line that says what the screen is for, the one main action at its end. `back` for a page below another |
| `.panel`, `.panel-head` | `shell.css`, `kit.css` | The card. One panel for one list, rows divided by hairlines. No card in a card |
| `Fold` | `fold.tsx` | An action that opens its form in place, drawn as a button. `primary` once on a page. A native `details`, never one in another. In a row the button keeps its place and the form opens below the whole row. An open pencil becomes a cross |
| `Save` | `save.tsx` | Every button that saves a form. Working, then a drawn tick. Always there, never only after a change |
| `State` | `toolbar.tsx` | A state in words with its icon, no fill. `good` only for what is proven, `wait` while it is not |
| `SearchBox`, `FilterChips` | `toolbar.tsx` | In one `.toolbar` line. A search box from 8 rows. Each filter in force shows as a chip that removes it |
| `Segmented` | `toolbar.tsx` | Two to six choices of which one holds, as buttons |
| `.is-switch` | `base.css` | One on or off that rules other things. Never for lists of rights, people or scopes |
| `Empty` | `empty.tsx` | Why it is empty and at most one action, beside a piece of unfinished thread |
| `LoadFault` | `load-fault.tsx` | Something could not be loaded, with Try again. Never drawn as an empty list |
| `Skeleton` | `empty.tsx` | Only where the shape of the coming rows is known. Otherwise `ThreadLoader` with words |
| `DayList`, `useDayName` | `day-list.tsx` | Rows under Today, Yesterday or their date, by the clock of the business |
| `Meter`, `ShareBar` | `toolbar.tsx` | A limit or a share beside its written number |
| `Rolling`, `RollingIn` | `rolling.tsx` | A number that changes in front of the reader, alone or in a sentence |
| `Tick` | `toolbar.tsx` | One moment that went well, outside a button |
| `CopyButton` | `copy-field.tsx` | Copies and shows a tick |
| `Icon`, `.sign` | `icons.tsx`, `kit.css` | Our own set, 1.8 stroke. Beside words, or with an accessible name. `.sign` once in a panel head, bare icons in rows |
| `.split`, `.foot-bar` | `kit.css` | A form with its result beside it. A bar of actions that stays above the phone navigation |
| `Jump` | `jump.tsx` | Ctrl K or the search button: every page this person may open, customers by name, and lessons |
| `Stage`, `Spot` | `learn/stage.tsx` | One lesson picture: a small screen made of the app's own parts, with a camera and a pointer. `Spot` names a part that a scene looks at or presses |
| `Player` | `learn/player.tsx` | One lesson: watch, try, check, then the real page |
| `Spotlight` | `learn/spotlight.tsx` | Points at up to three real buttons. Never blocks the page |
| `LearnThis` | `learn/learn-this.tsx` | The way from a page to its lessons, in the page head. Not drawn where no lesson is |

The thread is drawn only for a real sequence with confirmed stages: a sale, setup, a live check, a domain, a follow-up path, the history of a customer, the steps of one lesson and the lessons of one path. A lesson counts as confirmed once the person has finished it. Saffron marks at most one thing on a screen besides the thread and whoever waits. As a thin fill on a light ground it is too pale, so a meter uses `--signal-text`.

The words of a screen live in `app/language.ts`. Its styles live in `app/styles/areas/`, and what two areas share belongs in `kit.css`.

## Voice

Short sentences naming the person, item and next step. Buttons say what happens: Send reply, Prepare offer, Remove access. Empty states give the reason and the one action that fills them. English and Arabic are written separately, not translated word for word.

## Assets

The service's own name, logo and colour come from **Service console → Name and look of the service**. Until an operator sets them, a neutral name set in type is shown. Inside a workspace the client's own logo and colour win. People are shown by initials. Demo data is labelled as demo wherever it appears.
