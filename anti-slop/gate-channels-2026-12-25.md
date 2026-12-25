# Delivery Gate, connecting and proving channels, 2026-12-25

Scoped report. Covers the live check, the question about a number on a phone, the TikTok card, the greeting and the Telegram token under **Settings → Channels**, the page that connects a Facebook Page, and the account and story shown in a chat. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `live-channels.spec.ts`, once in English with the light theme and once in Arabic with the dark theme, against stand-ins for Meta and the message server. The pictures at 390px and 1440px, and once more with the themes swapped at 360px and 1280px, were then looked at.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at the widths that `checkScreen` measures, from 360px to 1440px |
| R-24, R-26, R-35 | PASS | The number question shows its approval fields only for a move. TikTok offers nothing to press, because nothing would work. The step cannot be confirmed before a message shows it |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation on the six screens |
| R-27 | PASS | A failed step needs a note. A window that closes early, no Page, a Page of another business and an old sign-in each say what to do |
| R-32 | PASS | Native summary, radio, checkbox and buttons. The first step is confirmed by keyboard in the spec |
| R-34 | PASS | Both themes and both directions. Numbers and account names keep their own direction inside Arabic lines |
| R-39 | PASS | Targets measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow or decoration |
| R-11, R-14 | PASS | Existing radii and tokens. The number question and the list of Pages use the choices that exist |
| One accent | PASS | **Pending** uses the text colour of things that need somebody |
| R-19 | PASS | No new motion |

Found by this gate and fixed:

- The words about moving a number said that its chats stay on the phone. Meta says they are lost with the account, so the words now ask for a backup.
- The answer about the number was lost when Meta refused the sign-in. The form now stays in the page.
- A channel that had stopped still said that it can be used meanwhile. It no longer does.
- Nobody could see who had agreed to move a number. The card now names the person and the time.
