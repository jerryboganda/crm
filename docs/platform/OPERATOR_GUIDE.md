# Operator guide

Every screen named here is in the service console.

## Before the first client

1. **Set up your authenticator.** It is not compulsory; a pop-up offers it at every sign-in until it is on. Use it, because this account reaches every client. A decision that opens a door asks for your password, and for a code if you have an authenticator.
2. **Rules and costs.** Write the six client rules in English and Arabic ([RULES_TEMPLATE.md](RULES_TEMPLATE.md)), save, then confirm the version. Set how long an approval lasts, the longest trial, the monthly ceiling for each currency, the support contact and hours, the incident lead and who they escalate to. Enter your costs and mark estimates.
3. **Connected assistants.** Add one assistant for each program ([CONNECTORS.md](CONNECTORS.md)).
4. Run the acceptance cases on staging, then turn on **Allow approved changes** there, and only later in production.

## Bringing in a client

1. **Approvals and payments → Owner contacts.** Add the person who will own the business and write how you know they may. A chat message is not proof.
2. **Prepare a change**, or read the proposal an assistant drafted.
3. Under **Waiting for your answer**, check the company, recipient, amount and currency, period, limits, what happens and every warning. A change of plan also shows the credit for the time left, what is due now and what the new plan includes. Choose who submits it and approve. The approval works once, for that version, that executor and that environment, and lapses if the proposal changes.
4. The client accepts the order by a link you send them. A paid order also needs checked money.
5. Under **Operations**, follow it to **Done**. If the invitation email cannot be sent, hand the link over yourself and press **I handed the invitation over**. **Try again** runs only the step that did not finish.

## Payments

- Approval is not payment. An order stays unpaid until money is checked.
- A card payment is confirmed by the provider's signed message. Events that do not match an order are set aside for you to read.
- For bank, cash or online money, record the amount, date and proof. A second operator confirms it: nobody checks their own entry. A screenshot from a chat is not proof.
- A refund is made at your bank or provider and recorded here.

## Costs and margins

**Rules and costs → Cost and margin by client** lists each business that has a price: revenue a month, each cost, and the margin. It says which figures are estimates or missing, and which margin is at risk. No business is charged for use beyond its plan without a ceiling it agreed to.

## Handing over

**Client delivery** shows each step with who is responsible and when it was last seen. **Invited**, **accepted** and **live** are different: a client is live only after the owner has signed in and accepted the handover.

1. Record what you have seen work yourself, including a test enquiry through assignment, reply, follow-up and a test checkout.
2. Offer reusable content if it helps. It copies settings, never customers or chats, and the client chooses what to take.
3. Send the handover link. Print the receipt. It holds no password, key or reusable link.

## Support access

To look inside a client's business, ask for access from **Service console** with a reason and a number of hours from 1 to 24. The owner approves or refuses. Access reads only, shows the owner when it starts and ends, and the owner can end it at once. It never passes to an assistant.

## Suspension, cancellation and deletion

| Action | What happens | What is kept |
| --- | --- | --- |
| Suspend | Staff lose access and nothing is sent, until restored | Everything |
| Cancel at period end | The plan runs to its end date, then the business is restricted | Everything |
| Close and delete | The owner asks. The data is erased after the notice period shown to them | The record of the deletion, and backups until they age out |

Before a client leaves, have them export their records, disconnect their channels and domain, and note the dates.

## When something looks wrong

Press **Stop everything** under **Connected assistants**. It blocks new changes and holds waiting ones; you can still do everything yourself, and the record stays. Then follow [REVOKE_AND_RECOVER.md](REVOKE_AND_RECOVER.md).

Alerts appear there for many refusals from one assistant, several failed operations, work waiting more than 10 minutes, approved amounts over a ceiling, and a record of actions that no longer checks out.
