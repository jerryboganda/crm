# Protecting a WhatsApp number that is already in use

Read this before a business connects a number that customers write to today, above all when adverts lead to it. The rules of Meta below were read on 2026-12-25 in its pages for [numbers from the WhatsApp Business app](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users), [moving a number](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/migrate-existing-whatsapp-number-to-a-business-account) and [reconnecting one](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/reconnect-offboarded-coexistence-clients/). Read them again on the day.

**No real number has joined this service yet.** Everything here was tried against stand-ins only. Until the test below has passed on a spare number, do not touch the number the business lives on.

## The two ways

| | It stays on the phone (coexistence) | It moves here |
| --- | --- | --- |
| The app on the phone | Goes on working | Stops working with this number |
| Chats that are on the phone | Stay. Up to 180 days of one-to-one chats can be copied here once, within 24 hours | Meta says they are lost with the account. Back them up first |
| Answers from the phone | Show here as sent from the phone, without a name | Only through this service, which also runs on a phone |
| Groups and calls | On the phone only | Gone |
| Way back | Disconnect in the app | Take the number off the platform, then set up the app again |
| Choose it when | The number is in use | Nobody needs the app any more, and somebody with the right to decide has agreed |

Coexistence needs the WhatsApp Business app, version 2.24.17 or newer. The ordinary WhatsApp app has to be changed to the Business app first.

## What the product does

- Before Meta's window opens, and before keys are saved, the owner says how the number is used on a phone. Without an answer nothing happens.
- A number that moves needs the name of the person who agreed and a tick that they know what stops. This is stored with the date and the person who wrote it, and in the activity log, before the number is touched. It stays on record when connecting fails.
- When the owner said that the number stays, and Meta's window is about to take it off its phone, the product stops. Nothing has been registered at that point.
- The channel is **Pending** until a person has seen every step of the live check work. The check for a number that stays asks for an answer typed in the app on the phone.

## The test, on a spare number

Use a number that is not in any advert, on a phone with the WhatsApp Business app, and a second phone that plays the customer. Write each result under **Settings → Channels**, in the live check of that number, with a note when something failed. The messages behind each step are kept with it.

1. Connect the number with Facebook and choose the number of the app. The phone still opens WhatsApp Business.
2. The customer writes. The message shows on the phone and here.
3. Answer here with words, then with a picture. Both reach the customer and show in the app on the phone.
4. Answer in the app on the phone. The answer shows here as sent from the phone.
5. Write five messages quickly from both sides. None is missing and none is there twice, in either place.
6. Import past chats, if the owner agrees on the phone. They show as past messages and start nothing.
7. Run one small advert that opens a chat with the spare number. Tap it on the customer's phone and write at once. The message says that it came from an advert, and the advert is listed with that customer. Meta can report such a first message as unsupported for some seconds (error 131060). Then look at the phone.
8. Block the number on the customer's phone and send a message. The chat says why it did not arrive.
9. Stop the message server for five minutes while the customer writes twice. Start it again. Both messages arrive once.
10. Do the way back below. The phone goes on receiving.

**Go** only when all ten worked on the same day. One failure means no. Write what failed, fix it, press **Start the check again** and do all ten again.

### Record of the test

Copy this table for each try and keep it with your own papers. No try has been made yet, so it is empty. The product keeps the messages behind its own check, and this table holds the whole of the ten steps and the decision.

| Step | What has to happen | Passed or failed | Time | What was seen |
| --- | --- | --- | --- | --- |
| 1 | The number is connected and the phone still works | | | |
| 2 | A message shows on the phone and here | | | |
| 3 | Words and a picture from here reach the customer and the phone | | | |
| 4 | An answer from the phone shows here | | | |
| 5 | Five quick messages: none missing, none twice | | | |
| 6 | Past chats come over, if wanted | | | |
| 7 | The advert is known, and the phone shows the message | | | |
| 8 | A message that cannot arrive says why | | | |
| 9 | Both messages arrive after the message server was stopped | | | |
| 10 | The way back works and the phone goes on | | | |

| Decision | Name | Date |
| --- | --- | --- |
| Go or No-go | | |
| Person who approved the change of the real number, in writing | | |
| Person who holds the phone during the change | | |
| Person who decides to go back | | |

## Connecting the real number

1. Get the approval in writing from the person who decides about the number. Record it here when the number moves.
2. Write down every advert, website button, printed code and profile that leads to the number.
3. Back up the chats on the phone.
4. Choose a quiet hour, and have somebody hold the phone for the whole time.
5. For coexistence, connect as in the test. To move the number, delete its account in the app on the phone (**Settings → Account**), wait about three minutes until the number is free, then connect it here as a number that moves.
6. Do steps 2 to 5, 7 and 8 of the test at once. Look at the phone and here for the first day.

## The way back

Go back when messages are missing or doubled, when answers do not arrive, or when nobody can say why something fails within 30 minutes.

**From coexistence.** On the phone open **Settings → Account → Business Platform → Disconnect Account**. The app goes on with its chats. Meta tells this service, which disconnects the channel, deletes the key and keeps the conversations that are here. Nothing written on the phone is lost.

**From a moved number.** The business removes the number from its WhatsApp account in WhatsApp Manager. Then somebody sets it up in the WhatsApp Business app with the code Meta sends, and restores the backup of the chats. Meta does not promise how long this takes, so customers may get no answer meanwhile. Conversations from the time here stay here.

Afterwards remove the channel under **Settings → Channels**, then write to the number from another phone and look where the message arrives.

## Adverts

- Adverts that open a WhatsApp chat go on working with coexistence.
- An advert belongs to the number and to the WhatsApp account that is linked to the Facebook Page. After a move, open each advert from your list, check that the number is still chosen and linked, and tap it once from a phone.
- Pause the adverts before a move and turn them on again after the first real message has arrived here.
- The advert stays known for the first message after the tap. An advert tapped while the number is disconnected is lost to the reports, also when the customer writes later.

## What can end coexistence by itself

- A new phone, a new installation of the app or a new registration of the number. Meta then takes the service off and joins it again when the box for this stays ticked during set-up on the phone. A number that joined with Facebook then says **Needs attention** under **Channels** until Meta reports it back. When it does not come back by itself, sign in again there. A number connected with your own keys shows nothing, because Meta tells only the app that owns the keys: when no message arrives after a change of phone, connect it again.
- About 14 days in which the phone is not used.
- Somebody else who connects the same number to another service.

## Limits

- An answer from the phone does not open the 24 hours in which free replies are possible. Only the customer does.
- Both together send at most 20 messages a second.
- What the phone does not pass on stands in [PROVIDERS.md](PROVIDERS.md#what-stays-on-the-whatsapp-phone).
