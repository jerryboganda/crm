# What is stored, where, and for how long

Facts for the person who checks the privacy notice and writes the processing agreement. This page is not a legal text, and nothing here has been approved by a lawyer.

The service has a public privacy notice, terms and a page about deleting data, in English and Arabic. The fixed sentences are in `app/legal-text.ts` and follow this page, so change both together. The operator fills in the rest under **Service console → Public pages**.

## Who decides

Each client business decides what it does with its customers' data. The operator of this product processes it for them. For staff accounts and invoices, the operator decides.

## What is stored

| Data | About | Kept |
| --- | --- | --- |
| Name, phone, email, country, language, time zone, interests, labels, and the fields the client adds for itself | Customers | Until the client removes them, or by the client's own rule for quiet customers |
| Messages, private notes, files and voice notes with their words, and the name of whoever answered outside this app | Customers and staff | The same. Files can have a shorter rule |
| Unsent replies and private notes | Customers and staff | Only in the writer's browser, until they are sent or the writer signs out |
| Inbox searches and reading places | Customers and staff | Only in that browser tab, until it closes or the person signs out |
| Emails: the subject, the addresses in copy and the earlier letters quoted below them | Customers, and people they put in copy | With the messages. Removing a customer removes them too |
| Offers, orders, payments, refunds, delivery address | Customers | With the customer. Sales figures stay without a name |
| Opportunities: the stage, what the customer wants, and why one is left out of conversion | Customers | With the customer. After the customer is removed, figures without the reason stay |
| Agreement to marketing and follow-ups | Customers | With the customer |
| The advert or link that brought someone, with its click ID | Customers | With the customer |
| The story, advert or link that a message answers, with its address | Customers | With the message. Removing the customer removes it too |
| What Meta reports about an advert, a link or a story before the message is here, with Meta's number for the person | Customers | Emptied when the message arrives, or deleted after 7 days |
| Comments on connected Facebook and Instagram posts and adverts: the text, the writer's name and Meta's number for them, the post, the answers and who wrote them | People who comment, and staff | Until an owner or manager erases the person, the comment is deleted at Meta and Meta says so, or by the client's own rule for quiet customers |
| The key for a connected Page and the permissions Meta gave with it, encrypted | The client | Until the Page is removed |
| A fingerprint of each delivery from Meta, without its content | Nobody | 7 days |
| Live checks of a channel: the step, the result, a note, and who wrote it | Staff | While the business exists. The note goes when the customer in it is removed |
| Who agreed that a WhatsApp number leaves its phone | Staff and the client | While the business exists |
| The number of a connected account at Meta, and the number Meta uses for the person who connected it | Staff and the client | The person's number until the channel is disconnected, the account's number while the business exists |
| Deletion requests and removed permissions that Meta reports: a code, the kind and the time. No name and no Meta number | People who connected an account | With the service, so the status page keeps working |
| Which WhatsApp messages were delivered, when, to which country, of which kind and whether free | Customers | The count stays after a customer is removed, without a name, a number or words |
| WhatsApp prices, monthly limits and the provider's invoices with their reasons | The client | While the business exists |
| Name, email, password hash, authenticator secret, sessions with their IP address and browser | Staff | Until the account is removed |
| Devices with notifications on: the browser's name and its address at the push service, which is encrypted | Staff | Until the person turns it off, signs out, changes the password or loses access, or two weeks after the app was last opened there |
| Which notifications a person wants, and their quiet hours | Staff | As long as the account |
| Who did what | Staff | While the business exists |
| Plan and invoices of the client | The client | After closing: the date, an anonymous number and what was paid |

Card numbers never reach this product. Clients' keys are encrypted with a key that is not in the database.

## Where it goes

| Receiver | What | When |
| --- | --- | --- |
| The operator's server | Everything above | Always |
| The operator's backup space | An encrypted copy of everything | Every night, kept 30 days unless changed |
| The operator's mail provider | Staff names, emails and the subject of an alert | Invitations, sign-in help and alerts |
| The push service of the browser's maker, such as Google, Apple or Mozilla | A notification that only the device can open, and the time it was sent. It names the business and what happened. The customer's name and first words are in it only when the owner allows that | Only for a device where the person turned notifications on |
| Meta | The access key of a connected account, to ask whose it is and whether it still works | Once a day for accounts connected with Facebook sign-in, when Meta reports a removal, and when an owner chooses a Page |
| Meta | Answers to comments, and requests to hide or delete one | Only for a connected Page and its Instagram account |
| Meta, Telegram or the client's mail server | Messages and files of that channel. By email also the name of the colleague who answers, and a copy to the addresses that colleague chose | Only for channels the client connects |
| Facebook sign-in | Meta's script sees the visit of the owner who opens the sign-in page for WhatsApp or for a Facebook Page | Only on those two pages, which show no customer data |
| The client's AI provider | Recent messages, and a comment with the post it stands under, with emails, phone numbers and names taken out where they are recognised, and voice notes as recorded | Only after the client connects one |
| Stripe | The client's billing name and email | Only when the client chooses a paid plan |
| The client's own website | The offer and an opaque reference | Only when connected |

There are no advertising or analytics trackers.

## Rights in practice

- **A copy.** Owners take a full copy under **Settings → Your data**.
- **Removal of one customer.** An owner removes them there. It also reaches the files and the message server.
- **Removal of one person who commented.** An owner or a manager erases them beside one of their comments. The comments themselves stay on Facebook or Instagram until they are deleted there.
- **A request that comes through Meta.** Someone who connected an account can ask Meta to have their data deleted. The channel is disconnected at once. Then the key and the person's number are deleted. They get a code and a page that says how far it is. The conversations stay with the business, and that page says why.
- **No more messages.** A customer answers with a stop word, or presses the link in an email. Staff stop the morning email from the email itself.
- **Closing.** 30 days to change your mind, then the business, its files and its message account are erased.
- **Backups.** Removed data leaves the backups when the copies age out. After a restore, every removal is repeated before work goes on, also a channel whose permission had ended at Meta.
- **Support staff** see totals only, such as how many WhatsApp messages a business had delivered. They see no message costs. Reading a business needs the owner's approval, a reason and an end time, and every page opened is logged.

## To decide before paying clients come in

Under **Public pages**, which stay closed to visitors until every one of these is filled in, in both languages:

1. The operator's legal name, address and contact for privacy questions.
2. The country whose law applies, and where the server and the backup space are.
3. The number of days backups are kept. Enter the same number as `CRM_BACKUP_DAYS`.
4. The companies that process data for the operator.

Outside the app:

5. Terms with each receiver above, and the ground for any transfer abroad.
6. How a leak is reported, by whom and how fast.
7. Support hours and what support may do.
8. A lawyer's reading of both languages of the public pages.
