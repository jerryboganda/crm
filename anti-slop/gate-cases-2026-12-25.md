# Delivery Gate, reported payments and cases, 2026-12-25

Scoped report. Covers "Customer says they paid" on the order and beside the reply, the claims at the top of Payments to review, the order's number, reference and owner on the card and in Sales, the cases in the side panel, on the customer's page and on their own page, and the settings for case categories. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `case-screens.spec.ts`. The spec walks an agent, a finance user and an owner through the new controls in Arabic with the dark theme and in English with the light theme. The screens were then looked at in both languages and both themes at 360, 390 and 1440px, with their forms open.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px |
| R-24, R-26, R-35 | PASS | The walk reports a payment, adds a picture, fails to find it, finds it, opens a case, gives it away, updates, closes and reopens it, and names, hides and shows a category. Each step checks what changed, on the other person's open screen too |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | A list that cannot be read says so and tries again. Empty lists say why they are empty. Words in a form stay when a colleague changes the case meanwhile |
| R-32 | PASS | Native fields, buttons and details. A payment is reported, one is marked as not found and a case is closed with the keyboard alone |
| R-34 | PASS | Both themes and both directions |
| R-39 | PASS | Buttons, links in the lists and summaries measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | One new icon, a flag, for the new place in the menu. No gradient, shadow or decoration |
| R-11, R-14 | PASS | Cases use the panels of Payments to review on their own page, and plain lines with a rule between them beside a chat |
| One accent | PASS | A reported payment, a case without a person and the hold are said in words, in the colour the inbox uses for unowned chats. A late case also says when it was due |
| R-19 | PASS | A closed case fades from the list, as a settled payment does. Nothing else moves, and reduced motion is respected |

Found by this gate and fixed:

- The field for a case's owner lists the people a supervisor may choose. A case held by somebody outside the team showed "Nobody", and saving it would have taken it away from them. The field now keeps that person.
- The search field of finance in English no longer said "Opportunity name", the words people knew it by. It starts with them again.
- Checking a claim, somebody who may open the chat saw the codes for invisible characters around the customer's name.
- Two unpaid offers for the same thing at the same price had the same button. The button now has the order number.
- On an Arabic page, a customer with a Latin name stood on the wrong side of their case.
- Saving an update put back what a colleague had changed since the form was opened. It now sends only what was changed.
- The first pictures of the customer's page showed it while it was still loading, so nothing on it had been measured. The spec now waits for the page, and it was checked again.

Decided while building:

- The tap passes the payment on by itself, and the picture comes after it. Asking for the picture first would have made one tap three.
- On a phone Cases is under More, because the menu there holds five places. Today shows how many wait.
