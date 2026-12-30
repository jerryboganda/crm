# Calls and spoken answers

**Staff answer and place WhatsApp calls in the browser. AI never speaks to a customer.** The owner decided on 30 December 2026 that AI sends no audio of any kind, so live AI calls and AI voice notes are not built and will not be. Nothing is recorded.

The public facts and prices were read on 26 December 2026 at the linked pages. They change, some leave out taxes, and none is an offer to you. Read them again before you decide.

## Three different things

| | Human calls | Live AI calls | AI voice notes |
| --- | --- | --- | --- |
| Who speaks | A customer and a member of staff | A customer and a program | Nobody live. The customer gets a recording |
| When | Both at the same time | Both at the same time | Whenever each has time |
| What a mistake does | A person can put it right at once | It has been said before anybody can check it | It can be checked before it leaves |
| What it needs from the product | A telephone in the app, records, routing | All of that, and a voice service with strict limits | One step after the written answer |
| State | Built for WhatsApp | Not allowed | Not allowed |

What exists already is the other direction: a voice note from a customer can be turned into words by the business's own AI service, and staff can correct them.

The two other columns stay here as a record of what was considered.

## Human calls

**State: built for WhatsApp, and not yet tried with Meta.** A customer and a member of staff talk in the browser, and the call stands in the conversation. An owner switches it on for a number under **Settings, Channels**; [OPERATIONS.md](OPERATIONS.md) says what Meta needs first.

- An incoming call rings the person who has the chat for 20 seconds, then everyone on shift who may read it.
- A call that nobody takes waits for a reply like a message does, and is shared out the same way.
- Staff call back from the chat. Meta requires the customer's permission first, and the chat offers to ask for it.
- Not built: hold and hand over, several numbers per call, ringing a phone while the app is closed, call costs under the monthly limit, and ordinary phone numbers.

### Interfaces

- **From the call provider to us:** signed events for ringing, answered, ended, missed and recording ready, each with an ID that never repeats. They would be received like the events of a connected website: check the signature, store once, then work.
- **From us to the provider:** answer, hang up, hand over, start a call, and a short-lived pass for one member of staff.
- **Sound:** WebRTC in the browser, or SIP to a telephone system the business already has.

### Providers

| Way | What is public | Not known yet |
| --- | --- | --- |
| WhatsApp calls through Meta's Calling API | Works with numbers on the Cloud API, over WebRTC or SIP. A number that also stays in the WhatsApp Business app is left out: its calls stay in that app. [Meta, numbers from the app](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users) Meta asks for a daily limit of at least 2,000 people the number may write to. The customer has to permit calls from the business, which may ask once a day and twice a week. Business numbers from the United States, Canada, Egypt, Vietnam and Nigeria cannot start them. [Meta, Calling API](https://developers.facebook.com/documentation/business-messaging/whatsapp/calling/) | How well it works from a browser on the phones and lines that staff really use |
| Ordinary phone numbers through a provider such as Twilio | Numbers, browser calls, SIP, recording and conference by API. [Twilio Voice](https://www.twilio.com/en-us/voice/pricing/us) | Which countries sell numbers to foreign companies, and which papers they ask for |
| The calls of the message server | Chatwoot 4.21.0 has calls through Twilio and WhatsApp. The server part stands in its [`enterprise` folder](https://github.com/chatwoot/chatwoot/tree/v4.21.0/enterprise), and its [list of functions](https://github.com/chatwoot/chatwoot/blob/v4.21.0/config/features.yml) marks the voice channel as premium | What the paid licence costs for this use. The Community build that runs here does not include it |

### Effort

About 6 to 10 weeks for one developer and a tester, for one provider. This is the estimate of whoever wrote this page, not a quote. Approval by Meta and numbers in each country come on top, and nobody here controls that time.

### Running cost

- WhatsApp: calls that the customer starts are free. Calls that the business starts are charged by length in steps of six seconds, by the country of the customer and by the minutes of the month. The amounts are in Meta's own lists. Recording and writing down a call cost nothing extra at the moment, and Meta plans a price for both. [Meta, prices of calls](https://developers.facebook.com/documentation/business-messaging/whatsapp/calling/pricing/)
- Phone numbers, as an example for the United States only: $0.0085 a minute to receive, $0.0140 to call, $0.0040 for the side in the browser, and $1.15 a month for a local number. Recording costs $0.0025 a minute and its storage $0.0005 a minute each month. [Twilio, United States](https://www.twilio.com/en-us/voice/pricing/us)
- Space for recordings, on the server and in every backup.

### What has to change

1. A table of calls for each business: provider, ID of the call, direction, customer, conversation, person, times, outcome, and where the recording is.
2. A telephone in the app: ringing in every open tab until one person answers, mute, hold, hand over, and a card with the customer beside it.
3. Sharing out by the rules that share out chats: subject, team, shift, busy. A person on a call counts as busy for other calls.
4. Missed calls as waiting customers, with the same reply target and alerts.
5. Consent to record, asked at the start, with a way to say no. The law differs by country, so the owner asks a lawyer first.
6. Recordings in the private file store, with a right of their own, a time after which they go, and removal together with the customer.
7. Costs of calls beside the costs of messages, with the same monthly limit.
8. On a phone, a call must ring while the app is closed. A web app can show a notification but does not ring like a phone app. **This is the largest open question** and has to be tried on real devices first.

## Live AI calls

**State: not allowed.** The owner's rule of 30 December 2026: AI never sends audio to a customer. What follows is kept only as a record.

### Interfaces

- Everything under human calls.
- A stream of sound in both directions between the call and a voice service, over WebSocket, WebRTC or SIP.
- The rules of the written agent as tools: find the item, read the price, make the payment link, open a case, hand over. The voice service may only say what a tool returned. Prices still come from the catalogue and never from the model.

### Providers

| Way | What is public | Not known yet |
| --- | --- | --- |
| A model that listens and speaks itself, such as OpenAI's live models | Charged by the minute or by token, depending on the model. [OpenAI, prices](https://developers.openai.com/api/docs/pricing) | How it understands dialects of Arabic on a bad line. Only a test with real speech can show it |
| A finished voice agent, such as ElevenLabs Agents | Takes calls from Twilio or a SIP line. The language model and the line are billed apart. [ElevenLabs, agents](https://elevenlabs.io/pricing/agents) | The same, and whether it can be held to the approved answers as strictly as the written agent |
| Speech to text, then our own agent, then text to speech | Twilio offers the middle piece ready-made as ConversationRelay. [Twilio](https://www.twilio.com/en-us/voice/pricing/us) | The delay before each answer, which callers notice |

The last way keeps the present checks between hearing and speaking, so it should be tried first.

### Effort

About 8 to 14 weeks after human calls work, for one developer, a tester and people who judge the speech in each language. An estimate like the one above.

### Running cost

These come on top of the call itself:

- $0.05 a minute of active sound for one of OpenAI's live models, `gpt-live-1.2`. [OpenAI, prices](https://developers.openai.com/api/docs/pricing)
- $0.08 a minute for an ElevenLabs agent beyond the minutes in its plan, without the language model and the phone line. [ElevenLabs, agents](https://elevenlabs.io/pricing/agents)
- $0.07 a minute for ConversationRelay at Twilio, without the language model. [Twilio, United States](https://www.twilio.com/en-us/voice/pricing/us)

### What has to change

1. A test of its own, like the fifty written conversations but spoken, with noise, interruptions and both languages. No topic goes live without it.
2. The greeting says that a program is speaking, and that the call is recorded if it is.
3. A person can be asked for at any moment. When nobody is free, the caller is told and called back.
4. Limits on the length of a call, on calls at the same time and on the cost of a month.
5. One switch for the owner that ends it at once, apart from the written agent.
6. What was said, in words, beside the conversation, with the source of each price.

## AI voice notes

**State: not allowed.** The owner's rule of 30 December 2026: AI never sends audio to a customer. What follows is kept only as a record.

### Interfaces

- From us to a voice service: a text, a voice and a language. Back comes a sound file.
- To the customer: the way recordings of staff already leave, through the message server. WhatsApp shows a voice note when the file is Ogg with Opus and one channel.

### Providers

| Way | What is public | Not known yet |
| --- | --- | --- |
| The AI service a business already connected, if it makes speech | OpenAI lists speech with its other prices. [OpenAI, prices](https://developers.openai.com/api/docs/pricing) | Which voice staff and customers accept in Arabic |
| A service for speech alone, such as ElevenLabs | Several models at two prices. [ElevenLabs, API](https://elevenlabs.io/pricing/api) | The same, and the terms for using a voice in business on each plan |

### Effort

About 2 to 3 weeks for one developer. An estimate like the ones above.

### Running cost

- $0.04 or $0.08 for 1,000 characters at ElevenLabs, by model, before taxes. [ElevenLabs, API](https://elevenlabs.io/pricing/api)
- What the channel charges for the message, as for any other file.

### What has to change

1. The written answer passes every present check first. Only then is it spoken, and the text is kept beside the sound.
2. Links, prices in digits and order numbers are also sent as text, because nobody can press a spoken link.
3. A voice for each language in the agent's profile. No voice of a real person without that person's written agreement.
4. A note that says it was made by a program.
5. Used only when the customer sends voice notes too, or asks for them. Off until the owner turns it on.
6. The cost counts towards the monthly limit under **AI help**.

## How a call finds the customer and the person

The parts for this exist, because written messages need them too.

1. **The business.** The number that was called belongs to one channel of one business. A call to an unknown number is refused, never guessed.
2. **The customer.** The number of the caller is brought to the international form and looked up in `contact_identities`, among the phone numbers of that business only. One match opens that customer. Several matches show all of them, and a person chooses. No match makes a new customer with that number. A hidden number makes a call without a customer, to be joined by hand.
3. **The conversation.** An open conversation of that customer on the same channel takes the call. Otherwise a new one starts, and Inbox shows it.
4. **The person.** Whoever has the conversation hears it first, if that person is on shift, not busy and has room. Otherwise the rules in `src/routing.ts` choose the next one, and `changeHands` writes down why. If nobody can take it, it waits in the queue and the supervisors are told.
5. **The sale.** The call stands in the thread with time, length and person. It never counts as a payment, and it never changes who is credited with a sale.

Each new table also joins the row rules of each business, the copy an owner takes, the return from a backup, removal of a customer and the merge of two profiles. The tests of isolation fail when a table is missing there.

## Before anybody starts

| Decision for the owner | Answer |
| --- | --- |
| Which of the three, and for which country and language first | |
| Which provider, after a trial with real speech | |
| For WhatsApp calls: a second number, or taking the present one off its phone | |
| Whether calls are recorded, and for how long | |
| The most to spend each month | |
| Who approves the wording a customer hears | |
