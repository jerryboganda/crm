# When an inbox loses its connection

Two uses: what to do when it happens, and a rehearsal to do on purpose. `tests/disconnected-inbox.spec.ts` goes through the same steps against a stand-in message server. The first part is also [in Arabic](RUNBOOK_DISCONNECTED_INBOX.ar.md). The card of the channel and **Today** show it in short.

## When it happens

The person under **Settings → Alerts** gets an email and a notification. **Today** shows **A channel lost its connection** to everyone who leads the business, with that person's name.

1. Open **Settings → Channels**. The channel says that it needs attention, and who has it.
2. An owner connects **the same** channel again, with the button on its card or with new keys for the same number. Do not add it as a new channel, because then its history stays behind.
3. Wait about two minutes. The app reads the message server from where it stopped. Messages that arrived twice are kept once.
4. The alert ends by itself, and the same person gets one message that it is over.
5. Look at **Inbox** for customers who wrote meanwhile, and answer them. Replies marked as not sent can be sent again from the chat.

Customers' messages may also wait at the provider. How long Meta or another provider keeps trying is its decision. What never reached the message server cannot be read back, so compare with the phone or the provider's own page if the break was long.

If the alert does not end after ten minutes, whoever runs the service looks at the logs of `chat`, `chat-jobs` and `worker`.

## The rehearsal

Do this with a test number or a quiet channel, and with the person who takes the alerts. It takes about half an hour.

| Step | Do | Expect |
| --- | --- | --- |
| 1 | Check that this channel had no alert in the last day, because a second one is told only after an hour. Write one message to the channel. Note how many messages and chats there are | It appears in **Inbox**. **Today** shows no problem |
| 2 | Remove the app's permission at the provider | The card of the channel says that it needs attention within a few minutes |
| 3 | Write two messages from the first customer and one from another | They do not appear |
| 4 | Wait up to ten minutes | The named person has one email and one notification. **Today** names that person |
| 5 | Connect the same channel again | The card says connected. **Today** is clear, and the named person has one message that it is over |
| 6 | Compare **Inbox** with what you wrote | Each message that reached the message server is there once, in order, in the old chats. One new chat for the new customer. Note every message that is missing |
| 7 | Answer one customer | The answer arrives on the phone once |

Write down the date, the channel, who took the alert, the times of steps 2, 4 and 5, and the counts before and after. The automated test proves this against a stand-in only. Each kind of channel still needs one rehearsal with a real account.
