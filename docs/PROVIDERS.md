# Provider verification and authorisations

## Disposable Chatwoot Community environment

The Windows workstation has neither Docker nor a working WSL installation. On the approved server, the pinned image passed this smoke test using a separate Compose project, an internal network and an SSH tunnel. Use a disposable Chatwoot instance on an authorised Docker host. See [verification](evidence/VERIFICATION.md) for the evidence and cleanup status.

1. Copy `infra/.env.chatwoot.example` to `infra/.env.chatwoot.local`. Fill `SECRET_KEY_BASE`, `POSTGRES_PASSWORD` and `REDIS_PASSWORD` with independent random secrets from a local password manager. Mount provider credentials from a secret manager in any future staging setup. Keep credentials and unmasked payloads out of files tracked by Git and out of screenshots and shell transcripts.
2. Start Chatwoot’s dependencies and prepare the database. [Chatwoot Docker guide](https://developers.chatwoot.com/self-hosted/deployment/docker)

   ```powershell
   docker compose -f infra/compose.chatwoot.yml up -d postgres redis
   docker compose -f infra/compose.chatwoot.yml run --rm rails bundle exec rails db:chatwoot_prepare
   docker compose -f infra/compose.chatwoot.yml up -d rails sidekiq
   ```

3. Create a super admin on the disposable instance and create a platform app using the super admin interface. Supply its provisioning token as `CHATWOOT_LOCAL_PLATFORM_TOKEN` to the terminal process through the password manager. Platform permissions are for creating synthetic accounts/users and assigning a user to its own account. The two resulting per-account user tokens are used for API inbox, messages and reads. They expire with disposal of the environment. [Platform API](https://developers.chatwoot.com/api-reference/accounts/create-an-account)

   ```powershell
   $env:CHATWOOT_URL = 'http://127.0.0.1:3200'
   $env:CHATWOOT_ALLOW_LOCAL_FIXTURES = '1'
   npm.cmd run test:chatwoot
   ```

4. Verify the harness creates two separate accounts, creates an API inbox, posts an enquiry, sends a reply and a private note, reads the resulting message state and gets a denial when the other account’s token tries to read it. The harness leaves only synthetic records on the disposable instance. If a write times out, inspect the instance before retrying. The script has no automatic POST retry.
5. The application receives Chatwoot events at `POST /api/webhooks/chatwoot/<workspace>`. With `CRM_CHATWOOT_URL` and `CRM_CHATWOOT_PLATFORM_TOKEN` set, the worker creates the account, teams, inbox and webhook for each business and stores the secrets encrypted. Without them, the workspace owner stores the account ID, its permitted inbox IDs and its webhook secret through `POST /api/integrations`. See [client connections](PRODUCTION.md#client-connections). Register the account-level subscription and deliver synthetic messages to verify the network path and update events. The receiver verifies the timestamp and HMAC of the exact bytes, checks the account and channel, and stores each message once. See [the message path](ARCHITECTURE.md#messages). Test the callback address with the pinned build's SafeFetch rules before approving it.

## Pinned message server

| Part | Pin |
| --- | --- |
| Chatwoot Community | `v4.21.0-ce`, commit `75a09870f9df4f885a09608ade7b6d524aa57c5a`, image digest in `infra/compose.chatwoot.yml` |
| PostgreSQL with pgvector, Redis | Image digests in the same file |
| Licence and notices | [CHATWOOT-LICENSE.txt](CHATWOOT-LICENSE.txt), [REUSE.md](REUSE.md) and [the software list](sbom.cdx.json). No Enterprise source is used, copied or enabled |

To update, read the release notes and licence of the new Community tag, then compare the files listed in [REUSE.md](REUSE.md) for changes to messages, webhooks and inboxes. Restore a copy of the database into a disposable stack on the new digest. Run `npm run test:chatwoot` against it, and correct the stand-in in `tests/fake-chatwoot.ts` where the new source differs. Keep the old volumes and digests until the new version has carried real messages for a week. Going back means restoring the old volumes and digests together. This has not been rehearsed yet.

## Channels and what each provider must grant

**Settings → Channels** keeps the owner, approval state, test account and permissions of every channel. A channel without approval stays listed as not connected.

| Channel | Connected from the app | Permissions | Still needed |
| --- | --- | --- | --- |
| WhatsApp Cloud API | Yes | `whatsapp_business_messaging`, `whatsapp_business_management`, `business_management` | A verified Meta business, app review and an eligible test number |
| Instagram | Yes, with the Facebook Page it is linked to | `instagram_basic`, `instagram_manage_messages`, `instagram_manage_comments`, `pages_show_list`, `pages_manage_metadata`, `pages_read_engagement`, `business_management` | App review and a professional test account that is linked to a Page |
| Messenger | Yes | `pages_messaging`, `pages_show_list`, `pages_manage_metadata`, `pages_read_engagement`, `pages_read_user_content`, `pages_manage_engagement`, `business_management` | App review and a test Page |
| Website chat | Yes. The app shows the code to paste | None | A test site |
| Telegram | Yes | None | A test bot |
| Email | Yes | None | A test mailbox at a provider that lets programs sign in with a password |
| TikTok | No. The card is off and says why | Access to TikTok's Business Messaging API | An approval by TikTok, and an account from a country it allows |

One number, page or mailbox belongs to one business. A second business that tries to connect it is refused, and removing it from one business leaves every other connection alone. One business can have several numbers. Each keeps its own chats, team and live check, and a reply leaves from the number the customer wrote to. The plan sets how many channels a business may have.

### Pending until seen

Every channel says **Pending** until a person has seen it work with a real phone: a message comes in, a reply arrives, a picture arrives, the account name is right, a phone can answer, and a failure says why. The product looks for the message behind each step, and nobody can confirm a step that has none. Each result keeps the person, the time, the message and a note. Another account behind the channel starts the check again, and so can the owner. What was written before stays in the list. The check never stops anybody from working. An Instagram account behind a Page has its own check.

A website visitor cannot be out of reach, so website chat has no failure step. Text messages have no picture step. The test inbox has no check.

### TikTok

Checked on 2026-12-25. The pinned message server has a TikTok channel (`app/models/channel/tiktok.rb`), so this app reads and answers such an inbox once one exists, within TikTok's [48 hours](https://developers.chatwoot.com/self-hosted/configuration/features/integrations/tiktok). It cannot be connected from the product, because TikTok has to approve the operator's app for its Business Messaging API first. Providers report that accounts registered in the European Economic Area, Switzerland and the United Kingdom are left out, and some also name the [United States](https://www.infobip.com/docs/tiktok.md). TikTok's own pages were not readable without an account, so ask TikTok before you promise anything.

An owner can write another reason on the card. The product adds the date.

### Files and refusals

Read on 2026-12-25 in the public source of the pinned build, `v4.21.0`, because no real number is connected yet.

| Channel | What the message server does with one message that has text and several files | Where |
| --- | --- | --- |
| WhatsApp Cloud API | Sends **only the first file** and drops the others without an error. The text becomes its caption, except beside sound or a sticker, where the text is dropped | `app/services/whatsapp/providers/whatsapp_cloud_service.rb`, `send_attachment_message` |
| Instagram | Sends every file, then the text as another message | `app/services/instagram/base_send_service.rb` |
| Messenger | Sends the text, then every file | `app/services/facebook/send_on_facebook_service.rb` |
| Telegram | Sends the text, then the files | `app/services/telegram/send_attachments_service.rb` and the Telegram channel |
| SMS through Twilio | Sends the text and all files together | `app/services/twilio/send_on_twilio_service.rb` |

One state cannot describe several files either, so this app sends one message for each file on every channel but email. It never passes text beside sound to WhatsApp. A reply that was written before this rule and still holds more than its channel would deliver is not sent. Staff are asked to write it again.

This app hands messages over in the order they were written, and gives each to the message server only after it took the one before. The order on the customer's phone is not promised. The message server holds a message with files back for two seconds and passes one without files on at once, and WhatsApp [does not promise the order](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages) either.

A refusal arrives as `code: title` from a WhatsApp status report, `code - message` from Instagram and Twilio, and `code, description` from Telegram. A refusal at the moment of sending on WhatsApp arrives as Meta's words alone, without the code. The app then looks for a number such as `(#131053)` and for the wording of an ended sign-in or a missing template. Anything else shows as a plain refusal.

Limits that the app applies before a file is queued. Its own limit for any file is 16 MB.

| Channel | Types | Pictures up to | Source |
| --- | --- | --- | --- |
| WhatsApp | JPEG, PNG, still WebP. AAC, AMR, MP3, M4A, Ogg with Opus. MP4, 3GP. PDF, Office, plain text | 5 MB | [Media](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/media) |
| Instagram | JPEG, PNG. AAC, M4A, WAV. MP4, MOV, WebM. PDF | 8 MB | [Sending on Instagram](https://developers.facebook.com/docs/messenger-platform/instagram/features/send-message) |
| Messenger | Any type this app accepts | 8 MB | [Send API](https://developers.facebook.com/docs/messenger-platform/reference/send-api/) |
| Telegram | Any type this app accepts | 10 MB | [Bot API](https://core.telegram.org/bots/api#sendphoto) |

The words for each refusal code are in `app/ui/reasons.ts`. The codes come from [WhatsApp](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes), [Messenger and Instagram](https://developers.facebook.com/docs/messenger-platform/error-codes), [Twilio](https://www.twilio.com/docs/api/errors) and [Telegram](https://core.telegram.org/bots/api#making-requests). A code without its own words is shown as it is, so staff can pass it on.

When the message server is updated, read those files again. No file has been sent through a real channel yet.

### What email can and cannot do

The app reads and sends email through the pinned message server. This is what its source does, tried here against the stand-in only. No real mailbox has been connected yet.

| Subject | What happens |
| --- | --- |
| Threads | A letter that names an earlier one in `In-Reply-To` or `References` joins its chat. Any other letter starts a new chat with the same customer. A reply carries both headers, and the subject with one `Re:` |
| Sender | The message server offers two forms of the name in **From**: its own user in front of the business, or the business alone. All replies leave through one service user, so the app sets the business alone (`sender_name_type: professional`). It cannot put the name of each colleague in **From**. Their name stands under the letter instead, above the signature of the business |
| Recipients | A reply goes to the customer's address as the message server knows it. The server would accept another one (`to_emails`), but the app does not use that. Copies go only to the addresses sent with that reply (`cc_emails`). The app offers everybody from the customer's last letter, and staff can remove or add up to 10. When that letter went to more people, the screen says so |
| Body | The app sends its own HTML (`email_html_content`), made from the typed text with every character escaped. Without it, the message server would read the text as Markdown and as a Liquid template. It ignores the HTML when no text stands beside it, so a reply with files alone sends the name and signature as its text |
| Incoming HTML | Turned into plain text here. Nothing in it runs. A link shows the address it really opens. Pictures from other servers are never fetched, because that would tell the sender who opened the letter |
| Files | Both ways. The message server attaches up to 20 MB in total and turns the rest into links. Pictures inside a letter arrive as files |
| Quoted letters | Taken off the message and kept behind **Quoted earlier emails**. When it is not clear where a quote begins, nothing is hidden |
| Not sent | An error from the outgoing server marks the message **Not sent** with its reason, and staff can send it again |
| Came back | A bounce is just another incoming letter for the message server. The app matches it by its references, or by the address it names, marks the message **Came back** and says why. It creates no customer. When some copies came back and others did not, the screen says which. Outside the usual senders of bounces, a letter counts as one only when it is automatic and gives a refusal code such as 5.1.1, so a courier's note about a parcel stays a normal letter. A letter that came back cannot be sent again, because the message server repeats only what never left |
| Read state | Email has none. A letter shows **Sent** and nothing further |
| Automatic answers | Marked, and nobody waits because of them. A note of absence does not stop a planned follow-up, and it does not count as an answer or an enquiry in lists and reports |

Limits to know:

- Sign-in is by password over IMAP and SMTP. Gmail needs an app password. Microsoft 365 no longer accepts passwords for IMAP, so its mailboxes cannot be connected. The message server can sign in to Google and Microsoft with their own apps, but that needs an app approved by each of them and is not built here.
- A reply written in the mailbox itself, outside this app, is not seen here. Only the **Inbox** folder is read.
- The message server cuts a body at 150,000 characters and takes up to 15 files from one letter.
- The webhook accepts 2 MiB. A longer letter arrives with the next catch-up, within about a minute.
- To change the password of a mailbox, connect the same address again. Its chats stay.

### What stays on the WhatsApp phone

[WHATSAPP_NUMBER.md](WHATSAPP_NUMBER.md) has the test, the steps and the way back for a number that is already in use.

A number can keep using the WhatsApp Business app beside the Cloud API. Meta documents these limits. None has been tried on a real number here.

- Group chats, calls, status updates and broadcast lists are not sent to the API. They stay on the phone, and this product makes no promise to show them.
- Disappearing messages, view-once messages and live location are turned off for the connected number's one-to-one chats.
- A reply typed on the phone arrives here as sent from the phone, with no staff name, because Meta does not say who typed it. It does not open the 24-hour reply window.
- Past one-to-one chats, up to 180 days, can be imported once, within 24 hours of connecting, and only if the owner agrees on the phone. Import is a separate choice from connecting. Older chats and refused imports stay on the phone.
- Imported messages are marked as past messages. They start no alert, reply, assignment, report figure or sale.

`CRM_META_APP_SECRET` checks the signature on import deliveries. When the message server holds an app secret for one number, that secret is used first. Whether Meta sends history to a callback set on one number has not been confirmed on a live account.

### Signing in with Facebook

An owner presses **Connect a number with Facebook** under **Settings → Channels**. Meta's window lets them pick or add a number, and the message server trades the answer for that client's own key. The same step renews a number whose sign-in has ended. This is Meta's Embedded Signup, version 4, with numbers from the WhatsApp Business app allowed.

To turn it on:

1. Complete Meta's business verification, Tech Provider access verification and app review for the WhatsApp permissions in the table above.
2. In the Meta app, add Facebook Login for Business. Under its settings turn on the JavaScript SDK sign-in, and list the app's public address under both **Allowed domains** and **Valid OAuth redirect URIs**.
3. Create a login configuration of the type WhatsApp Embedded Signup and copy its ID.
4. Set `CRM_META_APP_ID`, `CRM_META_CONFIG_ID` and `CRM_META_APP_SECRET` for the app, and the same values as `WHATSAPP_APP_ID`, `WHATSAPP_CONFIGURATION_ID` and `WHATSAPP_APP_SECRET` for the message server. Both need a restart.
5. Fill in and show the public pages, and copy the addresses below into the Meta app. [What a review needs](#what-a-review-by-meta-needs) has the list.

Meta's script runs on `/connect/whatsapp` and `/connect/messenger` alone. Those pages show no customer data, have their own security headers, and are left by a full page load. A client who uses their own web address opens them on the shared address, because Meta accepts only listed addresses.

It was tested with stand-ins for Meta's window and the message server. No real number has joined this way yet.

### Connecting a Page and its Instagram account

An owner presses **Connect a Page with Facebook**, signs in, and chooses one of the Pages they manage. An Instagram professional account that is linked to the Page comes along. The same step renews a sign-in that has ended, and the chats stay. The product uses the message server's own calls for this: `callbacks/facebook_pages`, `callbacks/register_facebook_page` and `callbacks/reauthorize_page`. The keys of the Pages stay on the server. Only a sealed ticket goes to the browser, for ten minutes and for that person.

To turn it on, after the steps above:

1. Add the products Messenger and Instagram to the same Meta app, and ask for the permissions in the table above.
2. Create a second login configuration, of the general type, with those permissions. Set its ID as `CRM_META_PAGES_CONFIG_ID`.
3. Set `FB_APP_ID` and `FB_APP_SECRET` for the message server, with the values of the app. Restart both.
4. Under Webhooks, for **Page** and for **Instagram**, enter `/api/webhooks/meta` and its verify token. For Page subscribe to `messages`, `message_deliveries`, `message_echoes`, `message_reads`, `standby`, `messaging_handovers`, `messaging_postbacks`, `messaging_referrals` and `feed`. For Instagram subscribe to `messages`, `messaging_postbacks`, `messaging_seen`, `messaging_referral` and `comments`.

**Why this app receives first.** The pinned message server drops the advert, link or story behind most messages. So Meta sends to this app. It checks the signature, holds what belongs to the message, and passes the delivery on as it came: to `/bot` for Pages, to `/webhooks/instagram` for Instagram and to `/webhooks/whatsapp/<number>` for a number without an address of its own. A delivery that was passed on is not passed on again. While the message server does not answer, this app answers 503 and Meta sends again later. Do not enter the message server's own addresses in the Meta app as well.

**What names the campaign.** Meta sends the number of the advert and, on WhatsApp, a click id. It does not send the ad set or the campaign. Those come from a connected [ad account](#ad-accounts-at-meta), from the link tags of a website visit or from a cost file that holds the advert's number.

If Meta refuses to report adverts and links for a Page, messages still work and the card says so.

Not tried yet, because it needs the real app: which events carry the advert on Instagram, how long a link to a story works, and whether the answers of Meta look like the stand-ins in `tests/fake-meta.ts`. An Instagram account without a Page cannot be connected. The message server reads only the first 25 Pages when a sign-in is renewed, so somebody with more Pages may have to allow only that Page in Meta's window.

### Comments on Facebook and Instagram

Read on 2026-12-26 in Meta's public documents. Nothing here was tried on a real Page, because that needs the approvals below. The same two tables stand in the product under **Settings → Comments**, and a test keeps them equal.

The pinned message server cannot carry comments. They are the one thing this app sends to Meta by itself. It uses its own key for the Page, made at the same sign-in, sealed like every other secret, and deleted when the Page is removed.

| Platform | Where | Read | Reply in public | Reply in private | Hide | Delete | Good to know |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Facebook | Post | Yes | Yes | Once, within 7 days | Yes | Yes | Comments on a post that you advertise show as comments on the post |
| Facebook | Advert | Yes | Yes | Once, within 7 days | Yes | Yes | An advert is a post that was never published on the Page |
| Instagram | Post | Yes | Yes | Once, within 7 days | Yes | Yes | Meta does not report when a person deletes a comment |
| Instagram | Advert | Yes | Yes | Once, within 7 days | Yes | Yes | Meta names the advert, so its campaign is known. It does not report deletions |

Each permission needs App Review with Advanced Access before the app may use it for a business that does not own the app.

| Platform | Step | Permissions |
| --- | --- | --- |
| Facebook | Read | `pages_manage_metadata`, `pages_read_engagement`, `pages_read_user_content` |
| Facebook | Reply in public | `pages_manage_engagement` |
| Facebook | Reply in private | `pages_messaging` |
| Facebook | Hide | `pages_manage_engagement` |
| Facebook | Delete | `pages_manage_engagement` |
| Instagram | Read | `instagram_basic`, `instagram_manage_comments`, `pages_read_engagement` |
| Instagram | Reply in public | `instagram_manage_comments` |
| Instagram | Reply in private | `instagram_manage_messages` |
| Instagram | Hide | `instagram_manage_comments` |
| Instagram | Delete | `instagram_manage_comments` |

To turn it on, add these permissions to the login configuration for Pages, and subscribe the app to `feed` for Page and to `comments` for Instagram. A Page that was connected before has to sign in once more. Until then the product says that it is not connected for comments.

- An Instagram account that is connected without a Facebook Page is not served.
- An Instagram comment has no address of its own, so its link opens the post.
- Meta's documents name no special limits for adverts, and do not say whether a private reply works on every kind of advert. Try this first with the real account.
- When Meta refuses, the comment keeps the reason, the missing permission where there is one, and a link to answer on Meta's own page.

Sources: [private replies](https://developers.facebook.com/docs/messenger-platform/discovery/private-replies/), [comments on Pages](https://developers.facebook.com/docs/pages-api/comments-mentions/), [comments on Instagram](https://developers.facebook.com/docs/instagram-platform/comment-moderation/), [Page webhooks](https://developers.facebook.com/docs/graph-api/webhooks/reference/page/).

### What a review by Meta needs

Checked in Meta's documentation on 2026-12-25. Meta changes these pages without notice, so read them again before you send the app in. This product never sends anything to Meta for review. The owner does that, from the owner's own account.

| Meta asks for | Where it goes in the Meta app | What this product gives | Still with the owner |
| --- | --- | --- | --- |
| A privacy policy at a public address that Meta's crawler can read, not limited by country. It says which data is processed, how, why and how to have it deleted ([Platform Terms](https://developers.facebook.com/terms/), section 4, version of 3 February 2026) | App settings, Basic | `/privacy`, in English and Arabic | Fill in the facts, have a lawyer read both languages, show the pages |
| Terms of service | App settings, Basic | `/terms` | The same |
| A data deletion address: instructions, or a [callback](https://developers.facebook.com/docs/development/create-an-app/app-dashboard/data-deletion-callback/) that answers with a status address and a code | App settings, Basic | `/api/meta/data-deletion`, with a status page for each code. `/data-deletion` has the instructions | Copy the address |
| An address that hears when someone removes the app | Facebook Login for Business, Settings | `/api/meta/deauthorize` | Copy the address |
| An address for WhatsApp account events | Webhooks, WhatsApp Business Account, field `account_update` | `/api/webhooks/meta` and its verify token | Copy both, and subscribe to the field |
| An address for messages of Pages and Instagram accounts | Webhooks, Page and Instagram | The same address and token | Copy both, and subscribe to the fields [above](#connecting-a-page-and-its-instagram-account) |
| An icon of 512 to 1024 pixels without Meta's logos, a category, and a data protection contact for business in the EU | App settings, Basic | A place for the contact on the privacy page | All of it |
| [Business verification](https://developers.facebook.com/docs/development/release/business-verification/), access verification for a Tech Provider, and the data handling questions | App review | The answers are in [DATA.md](DATA.md) | All of it |
| A reason and a screen recording for each permission in the table above | App review | The permissions and what each is used for | Record it with a test account |

The addresses, the verify token and what is still missing stand under **Service console → Public pages**. Until every fact is there, visitors read that the pages are not published, and Meta's crawler gets a 404.

**When permission ends at Meta.** The channel stops here at once, its key is deleted from the message server, and every owner gets an email and a notice on **Today** and under **Channels**. Conversations and customers stay. News of it comes three ways, because Meta does not promise one of them for every account:

- the deauthorize or deletion callback, which names the person,
- the events `PARTNER_REMOVED`, `PARTNER_APP_UNINSTALLED` and `ACCOUNT_DELETED` of `account_update`, which name the WhatsApp account,
- a daily look at each key, which Meta refuses with subcode 458 once the app is gone.

**Limits, as of the same date:**

- Meta's pages do not say whether the deauthorize callback also comes for a WhatsApp key that belongs to a business's system user. The other two ways cover it. Test this with a real account before you rely on it.
- A number connected with the client's own keys uses the client's own Meta app. Removals of that app are not reported here. The message server marks the channel when its key stops working.
- About every three weeks Meta can put a list of people to delete in the app's alerts. Each of them also came through the callback, so an unknown number needs no action.
- When a channel ends, the pinned message server also asks Meta to stop sending events for that account. Its source ignores a refusal, which is what a removed app gets.

### Unsubscribing by email

Mail programs show an unsubscribe button when a message has the headers `List-Unsubscribe` and `List-Unsubscribe-Post` and a DKIM signature that covers both ([RFC 8058](https://www.rfc-editor.org/rfc/rfc8058), [Gmail's rules](https://support.google.com/mail/answer/81126), read on 2026-12-25). The morning email to staff has both headers and a link in its text.

Automatic emails to customers leave through the message server, and the pinned version cannot add these headers. They carry the link in the text instead. One press on its page stops them. Opening the link changes nothing, because mail scanners open every link.

### Approved WhatsApp templates

### Seven days for staff on Messenger and Instagram

Meta lets a person, never an automatic reply, answer for seven days after the customer last wrote, once it has approved the
app for **Human Agent**. After that approval, and not before (Meta refuses the sends), switch both halves on:

```sh
echo CRM_META_HUMAN_AGENT=on >> env/app.env
./do.sh production exec chat bundle exec rails runner "%w[MESSENGER INSTAGRAM].each { |c| InstallationConfig.find_or_initialize_by(name: \"ENABLE_#{c}_CHANNEL_HUMAN_AGENT\").update!(value: true) }; GlobalConfig.clear_cache"
```

Then `./do.sh production up -d app worker` so the app reads the setting. Follow-ups, broadcasts and the agent keep the 24-hour limit.

WhatsApp accepts free text only within 24 hours of the customer's last message. After that it needs a template the business has had approved.

- The business writes and submits templates in WhatsApp Manager. This app never creates one.
- The message server keeps the list on each inbox as `message_templates`. The app copies name, language, category, state and wording at each catch-up, which runs every minute.
- A template is sent as `template_params` with `name`, `language`, `category` and `processed_params.body`, whose keys are the gaps in the wording. The message server matches name, language and the state `approved`, and drops empty values.
- Templates with a picture, a changing header or a changing link are listed but cannot be used here.
- Sales messages need a template in the category `MARKETING`: automatic follow-ups, messages planned by staff, and broadcasts. The rating question after a chat may use any category. The lists offer only what may be sent.
- WhatsApp can move a template to another category at any time. The category is checked again just before a message leaves, and when staff press **Send again**. If it no longer fits, a follow-up becomes a task that says why, and a broadcast skips that customer and counts the reason.
- Without a usable template, or on Instagram and Messenger after 24 hours, the follow-up becomes a task that says why.

This follows the pinned Chatwoot source and Meta's public documents. No template has been sent on a real number.

### What WhatsApp charges for

Meta charges for each delivered message by its category and the market of the customer's number. The pinned message server does not pass on the price or the charge that Meta reports with a delivery, so the app counts by the published rules and the client compares the month with the invoice. This stays unproven until one real account has a real invoice:

- the counted messages of one month beside Meta's own analytics for the same number and time zone,
- the headings of a real invoice or export, for the upload,
- the week that is free after an advert, on a number that really had one.

### Ad accounts at Meta

Built from Meta's own pages on the [Insights API](https://developers.facebook.com/docs/marketing-api/insights/), read on 26 December 2026. What the build relies on:

- `act_<number>/insights` with `level=ad` and `time_increment=1` gives one row for each ad and day, in the currency and the time zone of the account. An ad without delivery has no row.
- A breakdown by hour gives the hour in the time zone of the account. It reaches back 13 months, and other figures 37 months. This app stays one month inside both.
- Meta may correct figures for up to 28 days.
- Deleted and archived ads are left out unless the statuses are named, so the request names them.

The token needs `ads_read`, and its system user needs to see the ad account. This stays unproven until one real account has shown it: the list of statuses, the breakdown by hour, the error codes for a request that is too large, and the names of the results Meta claims. The steps are in [OPERATIONS.md](OPERATIONS.md#ad-accounts). The stand-in is in `tests/fake-meta.ts`.

### Sales reported to Meta

Built from Meta's own pages on the [Conversions API](https://developers.facebook.com/documentation/ads-commerce/conversions-api/), read on 26 December 2026: using the API, server events, customer information parameters, and business messaging. The pages carry no date. Their examples use Graph API v27.0, and this app calls the version in `graphVersion` in `src/config.ts`. Read them again before a release. What the build relies on:

- A website event needs `event_source_url` and `client_user_agent`, and something else that identifies the visitor. Meta drops a second event with the same name and ID within 48 hours.
- A chat event needs the click ID and the business account for WhatsApp, or the Page or account with the customer's number there for Messenger and Instagram. Meta does not drop repeated chat events. The purchase must have happened in the chat.
- Emails and phone numbers are hashed with SHA-256 after cleaning. Click IDs, cookies, internet addresses and browsers are not hashed.
- Meta refuses events older than seven days. `test_event_code` shows an event under Test events, and the event still counts.
- `OrderReturned` is documented for chats only, and nothing is documented for a partial refund.

This stays unproven until one real dataset has shown it. The steps are in [OPERATIONS.md](OPERATIONS.md#sales-reported-to-meta). The token needs `whatsapp_business_manage_events` for WhatsApp, `page_events` for Messenger and `instagram_manage_events` for Instagram.

## Linked AI providers (platform pool and client pool)

Since 31 December 2026 the service console has **AI providers** at `/operator/ai`: the operator connects Claude Code,
ChatGPT Codex, OpenCode, Cline and Kilo Code, each by its official CLI sign-in and by API key or gateway token, sets a
platform default (provider, model, reasoning effort), and chooses for every client whether the platform pool or the
client's own accounts serve them. The platform pool counts against the client's plan and caps and is read-only to the
client; the client's own pool is managed entirely by the client in Settings → AI. See [AI providers](AI_PROVIDERS.md)
for the routes, the helper container, the fallback chain, the terms of each provider and what stays unverified live.

## Linked AI accounts (OpenCode)

Under **Settings → AI**, an owner or deputy can link the business's own OpenCode Console account: one account
per workspace, by browser sign-in (the Console device flow) or with a Console API key. The credential is
sealed and never shown again. Go subscription models are sent to `https://opencode.ai/inference/go` and
Console models to `https://opencode.ai/inference`; each call carries a stable `x-opencode-session` and
its reported cost, allowance and billing source are recorded in `linked_usage`. Eight feature rows choose
which pool serves each AI feature, and a workspace switch can fall back to our provision pool when OpenCode
times out, runs out of quota or refuses the credential. Linked usage is not counted in plan `ai_calls` and
is not limited by `text_cap` or `speech_cap`. Voice notes use only chat models whose catalogue entry says
they accept audio. The full design and spike evidence are in [OPENCODE.md](OPENCODE.md).

## Training on customer chats

This app trains no model. What a connected AI provider may do with what it receives depends on its own terms and on the client's account there. The page **AI help** shows the statement for each provider with a link to its source, from `training` and `terms` in `src/ai/providers.ts`. Read on 25 December 2026. Read them again before a release and correct both places.

A linked OpenCode account is shown without a training note or badge and nothing is blocked, by the owner's
decision (26 December 2026). OpenCode's own privacy pages say that requests to Console models are kept for
abuse monitoring (30 days for OpenAI, 30 for Anthropic, 55 for Google, none for models marked zero-retention)
and list Go and free models whose providers train on or keep what is sent, including free models such as Big
Pickle, Tidepool Alpha, Iceman, Flint and Nemotron trial endpoints. Read those pages before sending customer
chats through a linked account: <https://opencode.ai/docs/console/> (models and privacy) and
<https://opencode.ai/docs/console/go/> (Go models, usage limits and privacy).

| Provider | What its terms say about API use | Shown as | Source |
| --- | --- | --- | --- |
| OpenAI | Not used for training unless the account agrees. Abuse logs are kept up to 30 days | Does not train | [Your data](https://developers.openai.com/api/docs/guides/your-data) |
| Anthropic | The commercial terms rule out training on customer content | Does not train | [Commercial terms](https://www.anthropic.com/legal/commercial-terms) |
| Google Gemini | Paid use is not used to improve products. Free use is, and people may read it | Only a paid account | [Gemini API terms](https://ai.google.dev/gemini-api/terms) |
| OpenRouter | Passes requests to other providers. Every request from here carries `data_collection: deny`, which leaves out those that store or train | Routed with that rule | [Provider selection](https://openrouter.ai/docs/guides/routing/provider-selection) |
| Groq | The services agreement does not permit training on customer data | Does not train | [Services agreement](https://console.groq.com/docs/legal/services-agreement) |
| Mistral | Depends on the plan, and on a privacy setting in the account | Check the setting | [Opting out](https://help.mistral.ai/en/articles/455207-can-i-opt-out-of-my-input-or-output-data-being-used-for-training) |
| Microsoft Azure | Not used to train models without permission | Does not train | [Data privacy](https://learn.microsoft.com/en-us/azure/foundry/responsible-ai/openai/data-privacy) |
| DeepSeek | The platform terms do not settle it | Not confirmed, ask first | [Platform terms](https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html) |
| xAI | The page could not be opened by a program, so its text is not confirmed | Not confirmed, ask first | [Enterprise FAQ](https://x.ai/legal/enterprise/faq) |
| NVIDIA and any other address | Whoever runs the service decides | Not confirmed, ask first | None |

`store: false` limits what a provider keeps. It is no promise about training. The settings inside a client's own account can only be checked by somebody who can sign in there.

## Approvals and missing contracts

| Provider | Exact action and minimum access | Affected acceptance | Interim flow and evidence required |
| --- | --- | --- | --- |
| WhatsApp Cloud and coexistence | An authorised business administrator completes Tech Provider access verification or authorises a partner. Get App Review and Advanced Access for the exact WhatsApp business management and messaging permissions required by Embedded Signup. Authorise a dedicated eligible test number and its WABA. Use current Embedded Signup v4, onboarding and history permissions only where the owner opts in. [Tech Provider](https://developers.facebook.com/docs/development/release/tech-providers/) · [Coexistence](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users) | `S1.07`, `S2.06`, `0.02–0.04`, `1.01`, `1.05`, `3.07–3.09` | Use the demo sink. Test both directions and phone echoes, duplicates, non-identifiable senders, reauthorisation, revocation, permission refusal, consent and history rules. Confirm available six-month scope and the 24-hour initiation deadline in the eligible flow. Group messages remain in the phone app. Historical data must be excluded from automations and new-enquiry metrics. |
| Instagram and Messenger | Business authorises only the test professional Instagram account or Page by signing in with Meta from this product. Request messaging, webhook and Page permissions required by the chosen connector and current App Review. [Meta partner access](https://developers.facebook.com/docs/development/release/tech-providers/) · [Messenger setup](https://developers.chatwoot.com/self-hosted/configuration/features/integrations/facebook-channel-setup) | `S1.07`, `0.02`, `1.02`, `3.08` | Use the demo sink. Verify one incoming and outgoing thread for each service and prove revocation in one business leaves the other intact. |
| Web chat, email and Telegram | Use a disposable test site, one local test mailbox and a dedicated test bot. Restrict the mailbox credentials to that inbox and keep the bot token scoped to the test bot. [Chatwoot inbox API](https://developers.chatwoot.com/api-reference/inboxes/create-an-inbox) | `0.02`, `0.05`, `1.02`, `1.08` | Start with the local Chatwoot smoke. Test real round trips, attachments, failed delivery, attribution and routing for each test asset. |
| OET and Fawaterak | Obtain the authorised OET sandbox API base, hashed or signed sample events, read-only access to eligibility and dated offers, scoped checkout rights, order-status reconciliation and an isolated Fawaterak staging merchant identity. [Fawaterak sandbox API](https://fawaterak-api.readme.io/reference/initiate-and-process-payments-step-2) | `0.08–0.09`, `2.01–2.10`, `4.01–4.02` | Use synthetic catalogue and signed fixtures. Agree stable identifiers and event authority for registration, enrolment, regional quote, payment, refund, activation and renewal. Confirm Tutor Book eligibility for enrolled and unenrolled accounts and reconcile after duplicate and reversed event delivery. |
| Retail pilot | Authorise a demo catalogue and read-only stock and fulfilment state, with scoped test checkout permissions if using an existing merchant’s provider. | `S1.10`, `S2.10`, `2.04–2.09` | Use the built-in synthetic catalogue. Test item quantity, stock reservation, shipping, refund and dispatch reconciliation with a retail owner. |
| SaaS billing | Authorise a dedicated Stripe sandbox. Use restricted test permissions for customer and subscription management, hosted checkout, billing portal and webhooks. Keep merchant data and credentials separate. [Stripe Billing webhooks](https://docs.stripe.com/billing/subscriptions/webhooks) · [Stripe customer portal](https://docs.stripe.com/customer-management) | `S2.01–S2.04`, `S2.07`, `S2.10` | No subscription charging in this build. Test signed events, out-of-order subscription updates, retry, grace periods, cancellation, allowances and independence from merchant receipts. |
| AI and transcription | Authorise benchmark audio and knowledge, budget, processing location, retention and a redacted hosted evaluation. Local Whisper has no external service credentials. [Whisper model card](https://github.com/openai/whisper/blob/v20250625/model-card.md) | `0.09`, `4.01–4.10` | Send an editable catalogue-derived draft and transcribe manually while unavailable. Compare Egyptian Arabic, English and mixed speech on validated labels, prices, names, ambiguity, latency and cost. |
| Commercial release | Confirm licence and brand rights, privacy and subprocessors, hosting, backup and support, pilot results and pricing approvals. | `S2.10`, `5.08–5.10` | No public deployment or paid onboarding. Obtain evidence from the two distinct pilots, independent QA and the owner. |
