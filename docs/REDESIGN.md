# Redesign plan, screen by screen

Made from a reading of every screen against `docs/scope-requirements.json`, then checked as a whole. The rules of the design are in `DESIGN.md`. Where a decision below differs from the plan of a screen, the decision counts.

## Decisions

### Owners of what no plan covered

1. app/ui/shell.tsx (rail, phone bar, More and Account menus, Toast, offline line) and app/ui/jump.tsx: no plan owns them, yet settings-people says 'decide with the shell plan'. DECIDE: the kit owner owns both. The rail's Settings link stays /settings.
2. .plan-standing.is-urgent (app/styles/work.css 1238-1241) keeps a 6px signal stripe and no plan names it. The systems area replaces it with the alert icon plus the words. Stripes also still to be removed when I read the file: .thread-row[aria-current], .attached, .replying, .offer, .setup-prompt, .one-time.
3. app/ui/dialog.tsx (every question, the Lost dialog, checkout) and app/ui/leaving.tsx: no look or motion is planned. Kit owner. Cancel keeps the first focus; the filled danger button exists only here.
4. app/ui/thread-line.tsx: every plan uses the thread, nobody owns its sizes, node states or its look on --rail. Kit owner, before any screen starts.
5. / (app/page.tsx, landing) is excluded by plan-entry and is in no other plan. It is being rebuilt now under app/ui/landing/ (landing.tsx, flip.tsx, layers.tsx, strands.tsx). Name that person as its owner; the entry area does not touch it.
6. Visible components nobody names. Give files.tsx, several.tsx and time-left.tsx to inbox; moves.tsx (LossReasons, six or more equal buttons, also used by the board) to customers-sales; quality-rules.tsx to settings-people; currency-options.tsx to settings-people; wordmark.tsx to entry.
7. Logic-only files need no plan: agent-test-words, choices, clock, conversion-words, fault, features, install, keyboard, live, meta-window, now, reasons, refused, seen, title-count, use-stages. preferences.tsx needs no visual work either.
8. The user guides are uncovered. tests/guides.spec.ts requires every bold word in docs/guides/{staff,owner,admin}.{en,ar}.md and docs/DEMO.md to equal a value in app/language.ts, and forbids 'press **X**' where X is only a heading. Any area that renames or removes a label changes those files in the same step.

### Where plans disagreed

1. EIGHT AREAS WRITE THE SAME FILES (work.css, language.ts, walkthrough.spec.ts, DESIGN.md). DECIDE: only the kit owner edits tokens, base, kit, shell and motion.css and DESIGN.md. Each area gets its own style file. Each area adds its new words as one block in en and one in ar, after a grep for an existing key.
2. THE SUMMARY DRAWN AS A BUTTON has six forms: daily '.actions' + 'summary.button', inbox 'summary.is-action/.is-lead', customers 'details.tool', reports and people 'summary.button', chat 'details.adder', systems 'details.is-action'. DECIDE: one component Fold (see sharedApi). It stays a native details/summary because the specs open folds through 'summary'.
3. /overview/results, /overview/results/[person], /list and /saved are planned by customers-sales (its 11 to 14) and by reports (its 4 to 7). DECIDE: reports owns all four. Customers' period control has four choices and forgets Day; reports has five. Build one PeriodBar with five, made by reports and reused on /sales/targets.
4. SETTINGS WIDTH: people wants 60rem, chat 46rem plus 'wide' 68rem, systems a split from a 1100px viewport. By arithmetic from the present CSS the settings column is only about 840px at 1440, 723 at 1280 and 554 at 1100. So 68rem changes nothing, chat's 'from 900px of container' never fires, and the split leaves about 200 to 270px for the main column at 1100. DECIDE: no width variants; text fields at most 40rem; every split is a container query from 46rem with an 18rem aside.
5. .setup-prompt is solved five ways and can stand on Today many times at once. DECIDE: a hairline row with icon, words and chevron, no wash and no edge. Only the first prompt that stops work gets the signal sign. Only SetupPrompt itself may show the thread. Keep the class name: tests/screens.ts measures a.setup-prompt. '.one-time' becomes --signal-wash with a 1px hairline and the key icon.
6. FAILED LOADING: LoadFault (chat), Empty icon='alert' (inbox, people), an alert panel (reports), EntryState (entry). A failure is not an empty list. DECIDE: LoadFault everywhere in the app, EntryState only on entry pages. LoadFault ALREADY EXISTS in app/ui/approval.tsx as {label, onRetry}, used by answers, approved-links, approved-material and picture-library: move it to its own file, keep those props, and use it in today.tsx, which builds the same thing by hand.
7. /settings/views: planned by inbox and by systems. DECIDE: systems owns it (Toolbar + DayList) and drops its head link 'How long to keep this list', which repeats the heading. Inbox drops its section 6.
8. /settings/alerts: people puts the troubles first, systems the form first. DECIDE: people owns it, troubles first, trouble_channel shown once.
9. /settings/targets: customers wants the forms always open in two panels, people a head action. DECIDE: people owns it. Fold is open when there are no targets and stays open after a save, because tests/target-screens.spec.ts fills the commission form several times in a row (101, 7.5, 9) without reopening anything.
10. Customer import on /settings/fields: people owns the page and its Fold, customers owns the three steps inside. tests/field-screens.spec.ts uses the file input as soon as the page opens, twice more after a check, and never opens a fold, so that Fold must be open by default or the spec must change.
11. WHEN A LIST IS EMPTY: people puts the action into Empty over a closed form, chat opens the form and shows no Empty. DECIDE: where a spec types at once (replies, answers, links, library, targets, ad accounts, prices, free replies) the Fold is open and its first line says why the list is empty. Elsewhere Empty carries the action and the page head shows none.
12. CHIP: a status label in daily, a removable button in inbox, customers and reports, while systems has Status. DECIDE: Status for a state, Chip only for a filter that can be removed.
13. FILTER ROWS: .toolbar, .report-bar, .filter-bar and hand-made rows. DECIDE: one Toolbar with SearchBox and FilterChips. Show a search box from 8 rows (plans say 6, 8 and 12).
14. WORDS FOR FILTERS differ: 'Remove filter {name}' / 'Remove filter: {name}', 'Show everything' / 'Show all', الفلتر / التصفية. DECIDE: 'Remove filter: {name}'; reuse the existing key clearChoices ('Clear filters', 'مسح الفلاتر') and noDealsMatch-style sentences; Arabic uses الفلتر / الفلاتر. Create removeFilter, nothingMatches and yesterday once; none of them exists yet.
15. FOOT BARS: .stick-bar, .save-bar, chat's bars, customers' phone bar. DECIDE: one .foot-bar that sits above the phone navigation.
16. TASKS BESIDE A CHAT: daily makes Complete primary, inbox makes three equal quiet steps. DECIDE: daily owns tasks.tsx; TaskSteps is quiet beside a chat, because the deal there has the one primary button.
17. HandedOver, agent-chat.tsx and agent-notes.tsx: inbox changes nothing, chat redesigns them. DECIDE: chat owns the content, inbox only the place it stands in. Each file is edited once.
18. Entry's SetupPrompt above the composer is not in the inbox plan and takes height from the timeline that the phone spec measures. DECIDE: it is the last block inside the scrolling timeline.
19. ITEM FORM: entry asks for a 'ProductForm brief' prop, people folds it by itself, with two keys for one phrase (moreAboutItem, itemMore; neither exists yet). DECIDE: no prop. A new item always folds the rest, open when the business has attributes. The key is moreAboutItem.
20. SHORTCUTS: '/' is defined separately by customers and inbox. DECIDE: one useShortcuts in the shell with one off switch and one help sheet.
21. SETTINGS ICONS: the systems list gives one icon to several neighbours (check, megaphone, target, draft). DECIDE: attributes filter, fields note, ad accounts chart, conversions send, support shield, data download, activity edit, costs coins, invoices file, plus three new drawings for rates, AI help and accuracy. Archiving is one new 'archive' icon, not 'box'.
22. PHONE SUB-NAVIGATION: reports uses a select that navigates on change, the console a button that unfolds links. DECIDE: the button with aria-expanded for both. A select that moves the page surprises keyboard users.
23. EXPORT: an anchored menu in reports, a full-width body in customers. DECIDE: the menu from 720px, in place below that, everywhere. The trigger stays a summary with exactly the words of t.fileExport (tests/export-screens.spec.ts).
24. SAVE WEIGHT: chat wants the button quiet until something changed, others do not. DECIDE: always present; primary when it is the only saved form of the page, otherwise quiet. Do not track changes.
25. SWITCHES: systems refuses is-switch where nothing happens at once, yet uses it for cvOn; people uses it in saved forms. DECIDE: is-switch for one on/off that rules other things, also inside a saved form. Never for lists of rights, people or scopes.
26. OPEN THREAD ROW: brand wash (daily) or wash plus a brand hairline (inbox). DECIDE: inbox's version in both places.
27. OUT OF DATE: the inbox and systems plans still remove stripes from .toast and .new-notice. Those are already gone from shell.css; drop these tasks.

### What must not get weaker

1. PH-H6a, PH-W8 (faults must be seen): daily folds everything on Today after three stopping prompts. A lost channel, a failed delivery or a Removals panel must never be folded. Fold only the lower tier.
2. PH-D2 (owner, source and next follow-up of each opportunity): the planned sales row and board card drop the source, and the board shows the owner as initials only. Today both print all three through DealTrail. Keep owner name, source and next follow-up with its date as text.
3. PH-Q6: daily moves CostPrompts to 'When you have a minute'. When spending.level is above 0 (near or over the cap) the prompt belongs in the upper tier; only the invoice line may go down.
4. PH-H1: channels and connections must not show a tick, 'good' or 'working' for a line that is connected but not proven. Use the clock icon and Pending until the live check passed. The group is called 'Your lines'.
5. PH-Q4, PH-B01: inbox folds the sources of a suggested reply. Skip that change. Source and version stay visible, in one compact line if space is short. This also saves a spec change.
6. PH-AI13, PH-AI15: limits may be folded only when the summary sentence outside the fold states the real quiet hours, the caps and the consent rule. A refused template stays visible outside its fold.
7. PH-AI16: a new handover always opens. Remembering 'closed' may count only for that same handover.
8. PH-W1: a waiting support request has an end time and may not stand last in Today's side column. Put it first there.
9. PH-C7: the placeholders 'Search customers' and 'Search sales' hide that an order number works. Use 'Name, phone or order number', as the inbox does.
10. PH-D10: order rows in the sales list keep the order number, the payment reference and the owner (OrderName).
11. PH-S6: .message.joins and the quiet time labels must keep the elapsed time and the name of the colleague on every reply.
12. PH-B04: 'What Meta allows' may be folded only if the sentence naming the missing permissions stays outside the fold.
13. PH-S4: active time keeps the word 'estimate' when it moves to the smaller figures.

### Held back

1. THE THREAD IS OVERUSED: the plans draw it on task rows, case history, invoice reasons, missing test parts, answer versions, avatars, closing a business, the settings overview and small channel cards. Allow it only for a real sequence with confirmed stages: the sale and its stages, setup, a channel's live check, the own domain, follow-up and reminder paths, history. Everything else is a plain row.
2. SAFFRON SPREADS the same way (ReplyDue, late times, stalled columns, attention, handover, meters). At most one signal item per screen besides the thread and the waiting wash.
3. CONTRAST: --signal as a fill on the light surface reaches only about 2.05:1 (figure from the reports plan). The late segment and progress.meter from 80% use --signal-text.
4. .tile rows that open nothing: four equal tiles on /sales/targets, accuracy, operator plans and the import check. DESIGN.md says a tile opens its list. Use one large figure and a dl of the rest.
5. CARDS IN CARDS: plan choices as label.panel inside a panel, .verdict as a panel in the topic dialog, broadcast cards in one panel, operator rows as panels in a panel. Use a hairline choice row (.choice) or plain rows.
6. MOTION TOO LONG for work screens (limit 240ms): customers 480, 600 and 700, reports 420, chat 300 and 400, and the present .threadline-reveal 420 and .history::before 600. Set 240. Up to 900 stays only on landing, setup and payment confirmed.
7. DESIGN.md contradicts itself: 'transform and opacity only', but folds animate height and the .switch marker animates inset. Name exactly three exceptions: the thread's stroke, unfolding, the .switch marker. Bars and meters use translate in a clipped track.
8. /settings/overview as planned lists every settings page again: a second menu. Show only the pages whose state the snapshot already knows, with that state.
9. An icon in its own tinted square on every row (attention list, catalogue). Use .sign once per panel head and bare icons in rows. .sign has 12px corners; DESIGN.md allows 10, 16 and 24, so use 10.
10. GRADIENTS still used as line fills: work.css .guide (about line 1280) and .flow-path (about line 1438). Replace them with a plain border or an svg line.
11. The systems plan's Status uses --ink-soft, which does not exist. Use --muted.

### Shared pieces

1. RULE: each new piece enters the kit table of DESIGN.md before a screen uses it. Group with <div role='group'>, not with an extra outer <section>, because specs count sections, 'summary', '.line' and '.lines > li'.
2. Fold({label, icon?, look?: 'quiet'|'primary'|'text', name?, open?, onToggle?, panel?: 'below'|'menu', children}): native <details class='fold'><summary class='button ...'>. The label is a direct text node, the svg is aria-hidden, no bare chevron in front, --brand-wash when open, 44px high. Never a Fold inside a Fold.
3. Segmented({label, value, options: [{value, label, icon?, count?}], onChange}) in app/ui/segmented.tsx (does not exist yet): role='group' with <button aria-pressed>. value may be undefined. The count is aria-hidden so that names stay exact. Two to six options; wraps with .is-fitted; reuses the CSS marker of .switch. Radios remain only in ThemeChoice and in forms that send a name.
4. Page({title, note?, actions?, back?: {href, label}, children}): add only 'back'. No width prop. ConsoleFrame uses it too.
5. Empty({title, text?, icon?, action?}): keep as built. Why it is empty plus at most one action. Never for a failure. No border of its own inside .panel.
6. LoadFault({label, onRetry}): keep the present props and role='alert'; move from approval.tsx to its own file. Skeleton({rows=4, label}): keep as built; it has role='status', so not where a spec expects one status (setup form, invitation), and its rows never carry the class 'line'.
7. Save({working?, failed?, ...button props}): today it calls useWorkspace(), which throws when no workspace is open, so it cannot be used in the console or on entry pages. Read useSession() instead; without a session the caller passes working and failed. No status role. The accessible name stays the same while working and done.
8. Status({tone: 'good'|'wait'|'bad'|'off', icon?, children}): a span with icon and words, no fill. Chip({name, onRemove, children}): 44px, 10px corners, accessible name 'Remove filter: {name}'. FilterChips({items: [{key, name, clear}], onClear}).
9. Toolbar({children}) with SearchBox({label, placeholder, value, onChange}): the present label stays as the accessible name, visually hidden; search icon and placeholder are visible. The bar wraps and never scrolls sideways (tests/screens.ts checks 360px).
10. Icon: add 'users', 'up', 'down' and 'archive' (none exists; customers and reports already ask for icon='users'), plus drawings for exchange, dials and gauge. Use 'help' for the shortcut sheet instead of a keyboard icon.
11. .split (container query from 46rem, 18rem aside) and .foot-bar (sticky, above the phone navigation) are classes, not components.
12. DayList({days: [{name, rows}]}) with one useDayName(zone) that gives Today, Yesterday or the date. Rows keep their present classes.
13. Meter({value, max, label}): native <progress> with the written numbers beside it. ShareBar({share, tone?}): translate in a clipped track, mirrored in Arabic, aria-hidden. PeriodBar: Segmented with five periods plus the date fields, owned by reports.
14. CopyButton({value, name?, text?, look: 'primary'|'quiet'|'icon'}): add 'icon' and a drawn tick. It already contains a hidden role='status', which matters on the invitation and authenticator screens. ThemeChoice({look?: 'full'|'icons'}). Tick({size: 24|48}) for use outside a button.
15. Sheet({label, icon?, fresh?, children(close)}): add only 'icon'. Rolling({value, text?}): 'text' is the formatted money shown and read out. A small helper splits a sentence at {count} so that the number can roll inside it.
16. useShortcuts(map) in the shell: ignores fields, open dialogs, modifiers and key repeat; matches letters by event.code so that it works on an Arabic keyboard; one off switch stored on the device.
17. EntryFrame and EntryState as in plan-entry, without useSession. Only for pages before sign-in and setup.

## Entry, setup and public pages

### SHARED FRAME for all entry routes (build first)

**Job.** Know whose page this is, read it in your own language and theme, and see the result of what you pressed.

**First thing to see.** The one card in the middle; the frame stays quiet.

Wrong before:

- Seven different page frames exist. KeepAuthenticator, both connect pages, error and not-found have no name, logo or language button, so an emailed link opens an unsigned page.
- No theme buttons on any entry page except the landing page.
- Status is the last line of every form, under the links, in plain coloured text, far from the button that caused it.
- Paid, expired, failed, waiting and wrong link all look the same: a heading and a sentence.
- Content sits in the top half at 1440x900 and the lower half is empty.

Change:

- New EntryFrame({business?, name?, width: single|wide|read, foot?, lang?, style?, children}): header with Wordmark, LanguageSwitch and ThemeChoice compact; main; optional footer. It must NOT call useSession, because pay, unsubscribe, connect, legal, error and not-found have no SessionProvider. Gate passes flags.place and the LegalLinks footer.
- name prints a plain name in the wordmark place (unsubscribe only knows the business name). lang sets lang and dir on the wrapper for pay and unsubscribe. style carries accent tokens on pay.
- Move LanguageSwitch from legal.tsx to entry.tsx with Icon language; delete Language in pay.tsx and the button in gate's Entry. Accessible name stays t.language.
- New EntryState({icon, tone: brand|good|wait|danger, title, children, actions}): 48px icon tile on the matching wash, h1, text, actions. tone good draws a tick.
- New SecretField({name, label, autoComplete, minLength}): the show button is a sibling of the label, never inside it, and its name must not contain the word password in either language (use t.showTyping / t.hideTyping), because getByLabel('Password') matches substrings and other specs use exact.
- Status moves directly above the submit button, on a wash with an icon; the word Loading while busy goes into sr-only text.
- CSS: .entry becomes a grid of auto 1fr auto rows with main centred; width read and every width under 720px start at the top.
- Delete gate's Entry, both Frame components and pay's two headers.

Motion:

- First arrival: blocks rise 480ms, 40ms apart, once.
- Change of form: opacity and 6px for 180ms (today every child replays 480ms at the same time).

Serves PH-W5, PH-M11.

### /today signed out (sign in, create account, forgot password, new password)

**Job.** Get to work with an email and a password, usually on a phone or a shared shop computer.

**First thing to see.** The form.

Wrong before:

- The slogan is 68px and the form is a small card beside it. On a phone the slogan, lead and thread push the form below the fold for people who sign in daily.
- A password cannot be shown, although at least 12 characters are required.
- After Create account or Send reset link the form silently turns back into Sign in with one small line at the bottom; the next step is in the mailbox.
- Create account and Forgot password have equal weight and do not say who they are for.
- An invited person sees who invited them as one plain sentence.

Change:

- Desktop: .entry-grid becomes two halves of one height. The story sits on a --rail panel with --r-sheet corners and --on-rail text (the one dark panel), h1 clamp(2rem, 1.4rem + 2vw, 3rem). The form is a plain .panel, 26rem wide. No gradient or pattern.
- Under 720px the story is only the h1 at 1.5rem; lead and thread are hidden. Email, password and button fit in the first 640px at 360px width.
- Use SecretField for the password. For signUp and reset, t.passwordRule gets a thin aria-hidden line that fills by typed length up to 12 (scaleX) and a drawn tick at 12.
- New local state sent {kind, email}: after sign-up with mail or a reset request, the sign-in form opens with a brand-wash block on top (mail icon, t.checkMail, the existing sentence once, the address) and the email field already filled in. Do not replace the form with a message, because auth-verified line 50 signs in on the same page.
- Foot of the form: one line above a hairline, t.newHere + text button t.signUp, or t.haveAccount + t.signIn. Forgot password moves to the end of the password row, outside the label.
- Invitation or owner link: brand-wash strip at the top with a building icon and the existing sentence; the read-only email gets a lock icon and keeps t.linkEmailHint.
- When the person changes the form, focus the first empty field. Never on first load, which would open a phone keyboard.
- Submit button shows working, then the drawn tick; the workspace appears without a wait.
- Do NOT use a segmented Sign in / Create account control: it would put two buttons with the same name on the page.

Motion:

- Story lines enter 60ms apart; the thread draws once in 900ms and each stage name appears as the line passes.
- A refused sign-in moves the message, never the form.

Serves S1.01, S1.04, PH-S1, PH-W5.

### /today with mfa set (authenticator: code, set up, sign in again)

**Job.** Prove it is you with a code, or set that up once without losing the recovery codes.

**First thing to see.** The code field; the QR code while setting up.

Wrong before:

- Setting up means typing a 32-character key by hand. The server returns the full totpURI and the screen throws away everything but the key.
- The recovery codes, which cannot be shown again, look like a footnote and cannot be copied in one press.
- The challenge step has no way back: someone who signed in to the wrong account is stuck until they reload.
- mfaSignIn shows a heading and a Sign out button with no reason.

Change:

- Keep totpURI in enrolment. New Qr component uses uqr (MIT, no dependencies, 0.1.3): encode(value) gives a 2D boolean array drawn as one SVG path. No inner HTML, no outside request. Always dark on white with a quiet zone in both themes. Run npm run notices.
- Setup is one ol of three parts divided by hairlines, all in the page at once: 1 QR code, link t.mfaOpenApp with href=totpURI for this phone, existing sentence and the key with a copy button; 2 recovery codes with Copy codes and Download as a file; 3 code field and button.
- Steps use ol and the codes keep ul: auth-verified reads 'form ul li' and expects only the codes. Do not hide the codes behind a tick box; the test fills the code at once.
- Copy key button uses text={t.mfaCopyKey}, not name={t.mfaKey}, and the QR name must not contain those words, so getByLabel(t.mfaKey) finds the code element alone.
- Code field: 1.5rem, wide tracking, ltr, centred. Keep ONE input with label t.mfaCode because recovery codes use it too. A text button switches inputMode between numeric and text and changes only the hint.
- No automatic sending at six digits: specs press Verify code after filling, and ten wrong codes lock the account.
- challenge: quiet button t.useAnother calls setMfa(undefined), plus the line t.mfaLost. mfaSignIn: explain with t.mfaAgain.

Motion:

- The three parts enter 60ms apart.
- After a right code the tick draws, then the workspace opens.

Serves S1.04, PH-H6b.

### /today#invite= and #owner= (invitation, signed in) and InvitedTo

**Job.** Know which business this is and in what role, then join.

**First thing to see.** The Join button.

Wrong before:

- When link.about is missing the card is a heading and two buttons, with no word about what is being joined.
- The role is a bare word, although a sentence for each role already exists (roleAgentHelp and so on).
- Nobody is told which account will join, although the link works for one address only.

Change:

- Invitation uses EntryState icon building: t.invitedAs, then the help sentence of that role. h1 text t.accept or t.ownerLinkTitle stays.
- When about is unknown, show t.invitationNotice instead of nothing.
- New hook useSignedInAs() reads the address once from the existing GET /api/auth/get-session and shows t.signedInAs; on failure it shows nothing. Also used on no-business and setup.
- InvitedTo rows: initials of the business, the sentence, role help as muted text, the button. Keep aria-label t.joinBusiness.
- ThreadLoader while the link is read stays, but inside the panel so the card does not jump.

Motion:

- One 240ms rise.
- A joined row fades out and the others move up in place.

Serves S1.01, PH-A01.

### any work route while the business is suspended

**Job.** Learn why work stopped, that nothing is lost, and whom to write to.

**First thing to see.** The reason.

Wrong before:

- The words are already right; the reason is drawn in red as if something had failed.
- The facts are three bare bullets, and every action sits in one row with similar weight.

Change:

- EntryState icon lock, tone wait; the reason stands in a --signal-wash block.
- The facts become rows with icons: check for records kept, check for messages still arriving, pause for nothing going out.
- When about.contact exists it becomes a mail button beside Check again (still primary), with the address visible. Other businesses, the console link and Sign out move under a hairline as quiet buttons.

Motion:

- The refresh icon turns once per press; the answer appears beside the button.

Serves PH-W1.

### /today and /setup/new for a person who may not open a business

**Job.** Find out how to get in.

**First thing to see.** The address the owner has to invite.

Wrong before:

- A dead end: it says to have 'the email address you signed in with' invited, but does not say which one, and the only button signs out.

Change:

- EntryState with the three existing headings.
- Show the address from useSignedInAs() with a CopyButton.
- New primary button t.holdCheck runs refresh(''), so an invitation appears without a reload. Sign out becomes quiet.

Motion:

- An invitation that arrives rises in above (240ms).

Serves PH-A01.

### /setup/new (and signed in without a business)

**Job.** Open a business in under a minute.

**First thing to see.** The business name.

Wrong before:

- Starting point is a bare list; nothing says that it adds an example customer and item and decides how a sale ends.
- All four fields weigh the same, but only the name needs thought.
- With an invitation waiting, Join and Create workspace are both primary, and the two cards touch because nothing puts space between them.
- Half-typed answers are lost on reload although the brief asks for autosave.

Change:

- Name first, larger text, with a live initials tile that updates while typing.
- Starting point becomes three .choice radio cards (icons plus, file, tag) with templateBlankHelp, templateEducationHelp, templateRetailHelp; the facts come from src/fixtures.ts and workspace.ts line 589. SPEC CHANGE: walkthrough 57 and live-second-business 113 use selectOption and become getByRole('radio').check(). If specs may not change, keep the select and show the sentence of the chosen option under it.
- Currency and time zone share one .fields row under a hairline; the hint t.zoneFromDevice explains the chosen zone.
- onChange writes the fields and the same request id to sessionStorage crm:create; started() already restores them.
- With invitations waiting, InvitedTo comes first and the form folds into details t.ownBusinessInstead. Without invitations the form stays open. Wrap both in a stack.
- Cancel, Sign out and console link become one quiet row under a hairline.

Motion:

- Initials roll in 180ms when they change.
- A chosen card fills its wash and its tick draws.

Serves S1.01, S1.03, S1.09.

### /setup and the SetupPrompt on /today

**Job.** Get from an empty workspace to a first practice reply without help.

**First thing to see.** The open step.

Wrong before:

- The first step shows the whole product form with every optional field, about ten fields to add one item.
- After an invitation the team step rightly stays open to show the link, but nothing leads on to the next step.
- Open practice conversation is the only action of its step and is drawn as a secondary button.
- The practice reply ends in the Inbox and nothing there leads back.
- The right half of a wide screen is empty, and nothing shows what the work so far has made.
- When everything is done, the result stands below the whole list.
- .setup-prompt and .one-time use a thick coloured edge as decoration.

Change:

- From 1100px two columns: the guide (46rem) and SetupSoFar, a sticky .panel with rows that exist only once true, read from the snapshot: last three items with prices, how a sale ends, practice conversation, invited people. Empty shows t.soFarEmpty. Hidden under 1100px. No invented counts.
- Step heads get an icon (tag, flag, chat, customers, send). Keep details, summary, data-step, .guide-head, is-done, is-skipped and the exact state words. Only the open step stands in a .panel; closed ones are plain rows.
- ProductForm gets a prop brief: price until, inclusions, extra details and both toggles fold into details t.moreAboutItem. The file import is already folded; keep it.
- Channel step: link t.connectReal to /settings/channels under the practice button.
- Team step: after an invitation a primary button t.nextStep calls setOpen(next). Do NOT put the next step's title in it: setup.spec finds steps by title text and would match two.
- InviteForm: show the help sentence of the chosen role under the select; keep the select.
- Reply step: Open practice conversation becomes primary with a chat icon. In conversation.tsx show SetupPrompt above the composer when the chat is setup.testConversation, setup.reply is true and setup is unfinished (agree with the Inbox plan).
- When all steps are settled, .guide-finish renders ABOVE the list on --rail with --on-rail text and a light button; use a ref for the focus effect instead of parentElement.
- Replace the background-size animation of .guide > li::after with a span.guide-line using scaleY; a finished ring fills and draws a tick.
- Finish later becomes a quiet link button in Page actions, same name. SetupPrompt becomes .panel.is-link with ThreadStroke reached={done/total}, the same texts and a chevron, keeping the class .setup-prompt.

Motion:

- A finished step closes, its line grows to the next node (240ms), the next opens and takes focus.
- New rows in the right column enter in 220ms.
- The finish thread draws once in 900ms.

Serves S1.09, PH-A01.

### /settings/team, PendingInvitations

**Job.** See who has not joined yet and send the link again.

**First thing to see.** The rows whose invitation failed.

Wrong before:

- Three br tags stack address, state and expiry into one block, so rows cannot be scanned.
- A red Cancel invitation button on every row is the strongest thing in the list.

Change:

- Grid: address and role on the first line; state and expiry as one muted line.
- State icon: check sent, clock sending, alert failed. A failure stays red with words.
- Cancel becomes quiet with a trash icon; red belongs to the confirmation. Keep both aria-labels.

Motion:

- Rows already reorder in place; keep that.

Serves S1.01.

### /settings and /operator, AuthenticatorSettings

**Job.** Turn the second step on, move it to a new phone, or turn it off.

**First thing to see.** Whether it is on.

Wrong before:

- On and off look the same.
- The Replace and Turn off forms are the same twenty lines twice, and both have the same primary weight.

Change:

- A .panel with a shield icon and a state word beside the title; good wash and tick when on.
- One CodeForm({title, help, onDone, danger}) with SecretField for both. Turn off uses .danger.
- Keep both details and their words: rare, second-level work.

Motion:

- Height opens and the chevron turns, from the kit.

Serves PH-H6b, S1.04.

### /keep-authenticator

**Job.** Stop a reset you did not ask for.

**First thing to see.** I still have it.

Wrong before:

- No name, logo or language button, so it looks like the scam it warns about.
- Success, a used link and a failure look the same.
- A disabled button flashes before the address has been read.

Change:

- EntryFrame and EntryState in a .panel: ready = shield brand; keepDone = good with tick and t.keepAdvice; resetClosed = wait with clock; linkIncomplete = wait with link; unavailable = danger above the button, which stays.
- While token is undefined show the text without the button.

Motion:

- The tick draws in 240ms after a kept authenticator.

Serves S1.04.

### /connect/whatsapp

**Job.** Connect the number customers already write to without breaking it on somebody's phone.

**First thing to see.** The question about how the number is used today, then the Facebook button.

Wrong before:

- Bare page, all text the same size; the question that prevents a real loss reads like the rest.
- After pressing the button nothing says where in the process you are.
- Cancelled, blocked and not allowed look alike.

Change:

- EntryFrame with one .panel and a three-node line drawn with ThreadStroke: t.stepUse, t.stepFacebook, t.stepJoined. It follows the real step: ready 0, waiting 0.5, connecting 0.85. Leave out the first node when asks is false.
- waPhone and waBill become rows with phone and card icons.
- waiting: --signal-wash block with an open icon and t.waWaiting above the button, which turns quiet.
- problem stands above the form with an alert icon. closed = EntryState lock with Back to channels as primary. blocked = EntryState plug danger with Try again.
- Back to channels moves to the top as a text link with the back icon; it stays a plain a element (full page load). Keep the form mounted while connecting.

Motion:

- The line moves to the next node in 240ms when the step changes.

Serves PH-W8.

### /connect/messenger

**Job.** Choose the Facebook Page customers write to.

**First thing to see.** The Facebook button, then the list of Pages.

Wrong before:

- The same faults as the WhatsApp page, copied.
- The Page list is plain text; someone with many Pages has to read them all.

Change:

- Use the same ConnectFrame: steps, waiting block, problem block.
- Page rows: initials tile, name, Instagram account or its absence, state in words. A Page connected elsewhere stays visible and disabled with its reason.
- If exactly one Page can be chosen, choose it already.
- With more than eight Pages show a filter field (t.findPage) that works in the browser only.

Motion:

- The list rises once in 240ms; the chosen row fills its wash.

Serves PH-W8.

### /pay/[ref]

**Job.** A customer on a phone decides whether to trust this page, and pays.

**First thing to see.** The total and Continue to payment while open; the confirmation once paid.

Wrong before:

- The one celebration hardly ever runs: confirmed is true only if the page was open and polled to paid. A customer normally pays elsewhere and returns to a fresh load that is already paid.
- Risk of paying twice: back from the payment page and not confirmed yet, Continue to payment is still the strongest thing and 'Already paid?' is small grey text beneath it.
- The thread stands above the price, although a buyer cares about price first.
- The deadline and the 'business's own payment page' line are grey text where they reassure nobody.
- Expired, closed, refunded and paid look the same.

Change:

- EntryFrame business, lang and accent style. Keep class pay, and checkout is-confirmed when confirmed.
- pay() sets sessionStorage['crm:pay:'+reference] before leaving. An effect on load: if the state is paid or done and the mark is there, remove it and set confirmed. Keep the existing polled case. The screen-reader amount is always the true total.
- While open: title, card, thread. Otherwise: status, thread, card.
- Open card: lines, delivery, hairline, total at --display, full-width 52px button with a lock icon, then t.payLeaving with a shield icon. The deadline stands beside the total with a clock icon, without a running countdown.
- When page.opened: t.payWaiting moves above the button into a --signal-wash block with a clock, and the button becomes quiet with the same name.
- States through EntryState inside the existing role=status: paid, shipped, delivered and active good; expired, closed and refunded wait.
- Tracking number gets a quiet CopyButton. Errors stand directly above the button, still role=alert. t.payDemo becomes a small label with an info icon.
- PayMissing uses EntryState icon link, tone wait.

Motion:

- Once, on confirmation: tick 240ms, full thread 900ms, amount counts up 800ms. No confetti.
- Reduced motion shows the end state at once.

Serves S2.04, PH-D10, PH-W5, PH-M11.

### ?checkout= dialog in the workspace

**Job.** Rehearse a verified payment in the demo.

**First thing to see.** The amount.

Wrong before:

- Already good: one amount, one line, count-up on confirmation.

Change:

- Show the drawn tick beside the title once paid, and make Close the primary button then.

Motion:

- Keep the existing count-up and thread.


### /unsubscribe/[token]

**Job.** Stop automatic messages with one press.

**First thing to see.** The stop button.

Wrong before:

- The header names the service, which a customer has never heard of, instead of the business that wrote to them.
- Done looks the same as the question.
- The button disappears after the press and the keyboard focus is lost.

Change:

- EntryFrame name={view.business}; one .panel with EntryState: bell before, good with the drawn tick after. h1 words and role=status stay.
- The error stands above the button, inside main, with only t.leaveFailed as text.
- The button shows its working state; after success focus moves to the heading (tabIndex -1).
- Keep it one press without sign-in or reason. Do not add undo: no endpoint exists.

Motion:

- Tick draws in 240ms.

Serves PH-AI13.

### /privacy, /terms, /data-deletion, /data-deletion/[code]

**Job.** Find the one part that answers the question, or see how far a deletion request has come.

**First thing to see.** The text; on a request, its state.

Wrong before:

- A long column with no way to jump.
- The request status is plain text that must be reloaded by hand although it says 'usually a few minutes'.
- The lookup form has the weight of a paragraph.

Change:

- EntryFrame width read. From 1100px LegalPage gets a sticky list of section titles. LegalWords writes ids part-1, part-2 only when a new prop linked is set, because the operator preview uses it too.
- The list is a nav named t.onThisPage, NOT t.legalNav, which tests count and use. The current section is marked by weight and aria-current through one IntersectionObserver.
- Lookup stands in a .panel with a search icon. Names stay.
- DeletionStatus: EntryState clock wait, check good or info, plus a two-node line from received to deleted. While waiting, a quiet t.holdCheck button calls router.refresh(). No timer, because the address is rate limited.
- LegalAbsent and DeletionUnknown use EntryState with the same words. Printing hides header, list and footer.

Motion:

- None in the text; only the list marker moves (180ms).

Serves PH-W8.

### app/error.tsx (any route)

**Job.** Get going again after a fault.

**First thing to see.** Reload the page.

Wrong before:

- It also catches faults on /pay and /unsubscribe, where a customer would read 'Your drafts are saved on this device'.
- A page that breaks on every reload has no other way out.

Change:

- EntryFrame with EntryState alert danger, keeping role=alert.
- usePathname(): on /pay/ and /unsubscribe/ show t.unavailable instead of t.crashedHelp.
- Inside the workspace add a quiet plain a element to /today.
- No motion import here: this page must work when the feature bundle did not load.

Motion:

- None.


### app/not-found.tsx

**Job.** See that the address is wrong and leave.

**First thing to see.** Go to Today.

Wrong before:

- Bare page without frame; 'the address may be mistyped' does not show the address.

Change:

- EntryFrame with Empty (its unfinished thread fits), same words and link.
- Show the current address in a muted bdi through a tiny client component; the page stays a server component.

Motion:

- The unfinished thread draws once.


### first load (session.tsx, .entry-wait)

**Job.** Know that the workspace is loading, or why it is not.

**First thing to see.** The thread loader.

Wrong before:

- Already good: name, thread, words and a retry.

Change:

- The failed state uses EntryState icon plug, tone danger, with the same words and Try again.

Motion:

- Unchanged.


## Reports, downloads, quality

### Shared report frame (all /overview pages; Export also on customers, sales, attendance, costs, targets)

**Job.** Choose the period and filters, take the result away, and always know what is being counted.

**First thing to see.** The content below the bar; the frame itself stays quiet and takes one line.

Wrong before:

- About 200px of controls stand before the first figure, each on its own line.
- Filter and export, the two most used actions, are bare chevrons.
- A chosen filter is invisible while More filters is closed, so a filtered figure looks like the whole business.
- Every tab is titled Overview with the business name as its note, so nothing says which question the page answers.
- Bars animate height and width for 420ms, against the motion rules.
- On phones eight tab links wrap into four rows.

Change:

- ReportPage: keep title t.overview; replace note={active.name} with the question of the open tab through a new 'ask' key in the tabs array. New strings EN/AR: repAskWhole 'How far did this period's customers get, and who still needs an answer?' / 'إلى أين وصل عملاء هذه الفترة، ومن ما زال ينتظر ردًا؟'; repAskTeam 'Who replied, how quickly, and what did they sell?' / 'من ردّ، وبأي سرعة، وماذا باع؟'; repAskResults 'Is everyone answering in time and reaching their target?' / 'هل يرد الجميع في الوقت ويبلغون أهدافهم؟'; repAskCampaigns 'What did the ads cost, and what came back?' / 'كم كلّفت الإعلانات، وماذا عاد منها؟'; repAskStalled 'Where are open deals standing still?' / 'أين تتوقف الصفقات المفتوحة؟'; repAskLosses 'Why do we lose deals, and where?' / 'لماذا نخسر الصفقات، وأين؟'.
- export.tsx: keep details/summary with the exact text fileExport, draw the summary as a quiet button with the download icon, and place it in the Page actions beside Print (print icon). From 720px it opens an anchored 22rem menu; below, inline full width. Escape and an outside press close it. Three format rows keep their button names; the made file goes from working to a drawn tick to Download in the same place.
- One .report-bar: Segmented period (rep7, rep30, rep90, repOwnDates), compare as .toggle.is-switch, summary repMore drawn as a button with the filter icon and an aria-hidden count badge outside the text, and 'Counted {time}, {zone}' at the end with the clock icon.
- Chosen filters always visible as 44px chip buttons with a cross, named repRemoveFilter 'Remove filter: {name}' / 'إزالة التصفية: {name}', plus clearChoices.
- PeriodChoice on the results pages uses the same bar: its five choices stay a wrapping .switch.is-fitted, then a joined stepper with chevron buttons named targetBack and targetOn around the dates, Now, and the channel select.
- Below 720px hide the tab nav and show a native select repChooseReport 'Report' / 'التقرير' that calls router.push; delete showTab.
- Replace the pseudo-element bars of .plot, .spread and .reason-bars with a clipped track and a full-size bar moved by translate, mirrored in RTL.
- NumberTable stands in a .panel; pinned column background becomes --surface instead of --canvas; add an optional text-free 3px share bar for one column and a shaded-cell form (brand wash by share, number always printed).
- States: load failure is an alert panel with icon and Retry above the old figures; denied is Empty with the lock icon and the single denied text; loading again keeps the old figures dimmed (already good).

Motion:

- Segmented marker and tab line slide in 220ms.
- Export menu appears by opacity and 6px in 180ms.
- Bars slide 240ms with 12ms between them, 160ms of delay at most.
- Chips leave by opacity in 140ms.

Serves PH-R2, PH-R3, PH-D11.

### /overview

**Job.** See in one look how far customers got and what needs a hand now.

**First thing to see.** The path panel from enquiry to payment, its thread drawn to the last step reached.

Wrong before:

- Steps 1 to 3 are small while an empty EGP 0.00 is the largest thing on the page.
- Needs attention is full width, with counts about 900px from their labels.
- The chart is called Activity, has no scale, and its bars cannot be opened.
- First-reply bands are drawn against the largest band, so the longest bar always looks like all replies.
- In a quiet period five grey sentences are stacked.

Change:

- Path: the one hero panel (24px radius). Thread with four nodes above, all four values at the same large size, zero steps muted. Keep section[aria-label=repPath], ol with four li, and the dl with qualified first and left out last. No rates between steps, because they are not one group.
- From 1100px two columns: Activity two thirds, Needs attention one third. On phones Needs attention comes first.
- Attention: rows with icon (chat, clock, user, eye, star, card), label, note and the count beside it. Only the first row uses signal wash. Empty with check icon when clear. Keep the repPlanned link at the foot.
- Activity: h2 is the question of the chosen series: repWhenEnquiries 'When did customers write?' / 'متى راسلنا العملاء؟'; repWhenOpportunities 'When did new opportunities open?' / 'متى فُتحت فرص جديدة؟'; repWhenOrders 'When were orders paid?' / 'متى دُفعت الطلبات؟'; repWhenFollowups 'When were follow-ups due?' / 'متى حان موعد المتابعات؟'.
- Series choice becomes Segmented with aria-label repShow (2 by 2 on phones). Add a hairline at the top value with its number, and names under at most six bars.
- Pressing a bar pins it and shows the link repSeeRecords 'See the records ({count})' / 'عرض السجلات ({count})' beside .reading (not inside it, because .reading is aria-hidden). The table stays the keyboard way in.
- FirstReply: h2 repAskFirst 'How long did customers wait for the first reply?' / 'كم انتظر العملاء الرد الأول؟'; typical wait as the one large figure, other measures as facts with all hints kept, bands as a share of all first replies with count and percent.
- Receipts: with one currency show Paid minus Refunded equals Net as a line of links; with several keep the table.
- Quality and ratings as two separate panels: figure, thin meter, sentence with the numbers behind it, repSmall with the alert icon.
- When there are no enquiries, opportunities or receipts, show the path at zero, Needs attention, and one Empty: repQuiet 'Nothing happened in this period.' / 'لم يحدث شيء في هذه الفترة.' with a button rep90, instead of five empty sections.
- How we count stays last and closed: already good.

Motion:

- Thread draws once to the reached step in 420ms (thread exception in DESIGN.md).
- Digits roll on change (already there).
- Bars rise 240ms and slide to a new series in 220ms.
- Reading line fades 140ms.

Serves PH-R2, PH-R3, PH-R7.

### /overview/team

**Job.** Compare people fairly on replies, sales and quality.

**First thing to see.** The column the table is sorted by.

Wrong before:

- Eleven columns of equal weight overflow even at 1440px.
- Two paragraphs stand above the first name.
- Nothing shows which columns belong together.

Change:

- Put the table in a panel directly under the bar.
- Add a grouped heading row with scope=colgroup: repGroupReplies 'Replies' / 'الردود', repGroupSales 'Sales' / 'المبيعات', repGroupQuality 'Quality' / 'الجودة'. NumberTable takes phone labels from the last heading row, so cards keep working.
- Cell padding 8px and two-line headings so all columns fit at 1440; between 720 and 1280 the table scrolls in its panel with the name pinned.
- Only the sorted column gets a brand-wash background and the 3px share bar. No good or bad colour.
- Initials (aria-hidden) beside each name; rows of nobody credited and people who left are muted.
- Move the paragraphs into the closed How we count at the foot; keep repAsideHelp as a hint directly under the table.
- Phone cards lead with the name and the sorted figure; keep the repSort control.
- No work: Empty with users icon and repNoTeamWork.

Motion:

- Rows move to their new place in 220ms (m.tr layout=position, off above 30 rows).
- Sort arrow turns in 140ms.

Serves PH-R2, PH-R5.

### /overview/results (team) 

**Job.** See who answers in time and who reaches the target for a shift, day, week or month.

**First thing to see.** One bar split into in time, late and not answered.

Wrong before:

- Four stacked rows of controls before the first figure.
- The three-way split the client asked for in words exists only as three columns.
- No target stands as a hint far from the target itself.

Change:

- Shared bar with stepper and channel in one line.
- New TeamSplit panel from report.total, heading resSplit 'Answered in time, late or not at all' / 'رُدّ عليها في الوقت أو متأخرًا أو بلا رد': a 16px bar with 2px gaps. In time filled good, late filled signal, not answered hollow with a danger outline, because it is an absence and because the pale dark-mode signal and danger tones fail separation when adjacent (13.5, minimum 15).
- Under the bar a legend with word, count and share, each a link to its list; beside it the share in time and the deals of the target, or Not set with the reason from NoTarget.
- Table keeps its column order. A text-free mini split bar in the share column and a thin bar under target reached.
- Saved days link gets the history icon.
- No waits: words repNone, no bar. No shift: Empty with clock icon and resNoShift, or resShiftsOff with a link to /settings/shifts for those who may open it.

Motion:

- Segments slide to their share by transform in 220ms.
- Digits roll on change.

Serves PH-R4, PH-R6.

### /overview/results/[person] and own results

**Job.** Read one person's shift or month: hours, replies, waits, follow-ups and quality.

**First thing to see.** The split bar of this person with their target beside it.

Wrong before:

- Seven identical blocks with no order of importance.
- Reply times carry long labels with 'first' and 'later' in brackets six times.

Change:

- Page title becomes the person's name once loaded, note resPerson, and the h2 with the name is removed so the name stays a single heading. Own results keep resMine.
- Back link at the start of the header.
- Hero panel: split bar and deals of target.
- Two-column grid of panels with icons: Attendance, Customers and messages, Reply times, Follow-ups, Reviewed replies. Keep .tally > div with the exact labels.
- Reply times become a small table: rows First replies and Later replies, columns count, median, mean.
- Overdue follow-ups in danger with an icon only above zero. No quality score: leave the panel out, as now.

Motion:

- Split bar slides in 220ms. Nothing else moves.

Serves PH-R4, PH-R5, PH-Q5.

### /overview/results/list

**Job.** See the exact waits or deals behind one figure.

**First thing to see.** The rows, with the time or amount at the end.

Wrong before:

- Empty and unknown figures give a blank page with one line.
- The applied period and filters are grey text.

Change:

- Back link at the header start.
- Applied period and filters as dl.facts drawn as chips, total beside them; not a ul, so the first list item stays the first row.
- Rows in one panel: initials, customer, when, figure at the end; late and not answered carry a word chip; a chat the reader cannot open stays plain text with a lock icon.
- Empty or unknown: Empty with search icon, recNone and the back link.

Motion:

- None beyond the page change.

Serves PH-R3.

### /overview/results/saved

**Job.** Compare what was saved for a day with what it is now, and why it moved.

**First thing to see.** The rows that changed.

Wrong before:

- Changed and unchanged figures look the same.
- What changed stands far below the figures it explains.

Change:

- Day stepper and channel in the shared bar; 'Saved {time}' on top with the lock icon.
- Table in a panel: changed rows on signal wash with the existing word 'changed', unchanged rows muted.
- What changed directly below in a panel, one row per change with an icon (chat, card, user, clock) and was/now.
- Shifts of the day stay details, one panel each.
- Today, missing and none yet: Empty with history icon and a link to the live results. No change: one line with a check icon.

Motion:

- Details unfold as now. Nothing else.

Serves PH-R1, PH-R6.

### /overview/campaigns

**Job.** Find out which ads earn their money, and how sure that is.

**First thing to see.** The return: '{back} came back for every {one} spent'.

Wrong before:

- Nine sections of the same weight.
- The first thing on the page is a grey sentence saying there is no return, and the import that would fix it is folded at the very bottom.
- Cost sources use notice blocks in a row.

Change:

- Return as the hero panel, one large figure with repReturnFrom. Without costs: Empty with megaphone icon and repNoReturn whose action opens and focuses the import. Cost sources become rows in this panel with last read or last file and missing days.
- SpendImport moves directly under the hero, still a closed details.section with the exact summary spendTitle drawn as a button with the plus icon. Steps: choose the file (drop area around the real input), match columns, check, save; only the current step open.
- Campaigns table stays the first table on the page. Level choice as Segmented, share bar only in the Return column, matched-by chips with check or alert icons, missing results in words as now.
- FromAds: three equal figures side by side, no arrows and no rates, because the server counts each apart. Proof of paid orders as bars on one scale, keeping dl > div with exact labels and links.
- Journeys with a share bar in the orders column; then Joins as rows with name, count, select and Join; then Ends and Platforms side by side from 1100px.
- A manager of one team sees repSpendWhole in the hero, no cost column and no import, as now. No campaign: Empty with repNoCampaigns.

Motion:

- Bars 240ms.
- Import steps fade and move 8px in 180ms.
- Saved tick drawn once.

Serves PH-T1, PH-T2, PH-T3, PH-T6, PH-T7, PH-T8.

### /overview/stalled

**Job.** Find the deals nobody is moving.

**First thing to see.** The last column: open deals without a follow-up.

Wrong before:

- Dozens of numbers of equal weight; the unattended deals look like the rest.

Change:

- Grid in a panel, age cells shaded by count, every number still a link.
- Set the Without a follow-up column apart with a hairline, and use signal text with the alert icon above zero.
- One sentence above the grid, only above zero: repIdleNow '{count} open deals have no follow-up.' / '{count} صفقات مفتوحة بلا متابعة.' (use the existing plural handling), linked to that list.
- Keep repStalledHelp as the hint. Empty with target icon and repNoOpenDeals.
- Phone cards: last column first, ages at zero hidden.

Motion:

- None on the cells.

Serves PH-S6, PH-R3.

### /overview/losses

**Job.** See the main reason deals are lost and where it happens.

**First thing to see.** The reason bars, largest first.

Wrong before:

- A lone total stands far from the reasons it sums up.
- Three links in a row look like body text.
- The split table has no visual link to the bars.

Change:

- One panel: total as .figure with reopened and recovered under it at the start, reason bars at the end with name above, count at the bar end and 'Before' under it. Bars in brand, not danger.
- fileAllLost becomes a quiet button-link with the eye icon.
- Second panel: five splits as a wrapping .switch.is-fitted, then the table with shaded cells and the reasons in the same order as the bars.
- Empty with target icon and repNoLosses, no split under it; still show the earlier period's reasons when comparing.

Motion:

- Bars 240ms; table body fades 140ms when the split changes.

Serves PH-S5.

### /overview/records

**Job.** Open the chats or orders behind a figure, and hand on follow-ups.

**First thing to see.** The rows.

Wrong before:

- Filters and total are loose text.
- The controls for handing on follow-ups stand away from the chosen rows.
- An unknown figure gives a blank page.

Change:

- Back link at the header start; measure stays the h1; filters as dl.facts chips with the total beside them.
- Rows in one panel: initials, customer, what it is about, time or amount at the end.
- GiveAway: choose-all stays above the list; once something is chosen, one sticky bar at the bottom holds the count, the person, the reason and recGive, above the phone navigation and the safe area.
- After giving, focus moves to the list heading and recGiven is announced.
- eviOpen keeps one link per row and gets the target icon. Unknown measure: Empty with recNone and recBack.

Motion:

- Given rows leave in 180ms by opacity and 8px, mirrored in RTL.
- Sticky bar rises 12px in 220ms.

Serves PH-R3, PH-S6.

### /overview/evidence

**Job.** Check why this sale is credited to this source.

**First thing to see.** The verdict and its one-sentence reason.

Wrong before:

- The verdict and a list of technical rows have the same weight.

Change:

- Hero panel: verdict as heading with its exact text, reason, amount and customer.
- Steps as a vertical thread with a node per step: filled when it happened, hollow when it did not; the credited visit has the signal node and the words eviCredited.
- Technical ids stay behind eviDetails. Decisions as a short list with initials and time.
- The form stays closed under eviMatch, its summary drawn as a button with the edit icon.
- Not found: Empty with search icon, eviGone and the back link.

Motion:

- Thread draws once in 420ms, nodes fade in 140ms.

Serves PH-T1, PH-T3, PH-T7.

### /downloads

**Job.** Take data away as a file, and find files made before.

**First thing to see.** The primary button of the form.

Wrong before:

- Full-width radio cards touch each other.
- Dates have to be typed even for the usual periods.
- File rows do not show at a glance what they are or whether they are ready.

Change:

- From 1100px two panels: new file and your files. On phones, files first when one is ready.
- Kinds as spaced card radios with icons (user, tag, users), same names and still real radios.
- Quick buttons rep7, rep30, rep90 that fill From and To; the fields stay visible.
- Format as Segmented aria-pressed buttons with a hidden input 'format', default csv, never radios.
- Full contacts as .toggle.is-switch with the lock icon, only for those who may.
- File rows: format icon, name, period and filters, size, time left, state in words with an icon. Download is the primary button of its row, Open and Delete are quiet.
- Empty with download icon and filesNone; load failure as an alert row with Retry.

Motion:

- A file that becomes ready while you watch draws its tick once.
- A deleted row leaves in 180ms.

Serves PH-D11, PH-D12.

### /downloads/[id] (paper)

**Job.** Read or print a report as a finished sheet.

**First thing to see.** The sheet.

Wrong before:

- Already good: language and direction, repeated heads, page numbers, black on white, landscape for wide sheets.
- A gone file is a bare line.

Change:

- On screen the sheet lies in a panel with a readable maximum width; in print the panel disappears.
- Icons on Print and Download, back link at the start.
- Gone or expired: Empty with alert icon, keeping role=alert and the text filePageGone.
- Add print rules for all reports: .panel without border and padding, break-inside avoid, .report-bar and menus hidden.

Motion:

- None.

Serves PH-D11.

### /review

**Job.** Supervisors settle one reply after another, fairly and quickly; staff read confirmed errors and answer them.

**First thing to see.** The first reply waiting.

Wrong before:

- 'Reply checks are off' is written in the error colour though nothing is broken.
- Grey sentences and two full-width selects push the first reply below the fold.
- Six views in one switch mix three lists of work with three of records.
- Saying a sample reply is fine and reporting an error look like unrelated folds.
- The .finding surface box becomes a card in a card once each reply is a panel.
- The quality figure counts up, which DESIGN.md reserves for confirmed payments.

Change:

- From 1100px a queue up to 56rem and a sticky 20rem side panel; on phones the side panel is a short block above the queue. No two-pane reader: the whole reply must stay in view.
- Standing: the one .figure, a thin meter, qualityCount and qualityWaiting; coverage, shares and exclusions in a closed details; reviewTrial, qualityNone and qualityFew stay visible; link to the guide.
- Checks off: neutral panel with eye icon and a link to /settings/ai for owners. Paused: signal text with alert icon.
- One role=group named view: To settle, Sample, Answered, a hairline, then Settled, Nothing found, My replies. Exact names with counts kept.
- The two selects become compact and stand in the same bar.
- Each .verdict becomes the panel: writer's initials, name, time, chips, link to the conversation, question, reply with mark, findings divided by hairlines.
- Decide: reason field, then two equal buttons with check icon and quiet style; disabled with findingListen until the recording is heard, as now.
- Read: 'Nothing wrong here' and 'Report an error' side by side as two ways out, keeping summary reviewReport and button reviewClear.
- After a decision, focus moves to the next reply's heading and reviewSettled is announced. Empty with check icon per view.
- Own replies: what it should say first, calm tone, findingAnswer as a button-like summary with the chat icon.
- Replace useCountUp with a plain figure. Keep .compare and its thread: already good.

Motion:

- A settled reply leaves in 200ms by opacity and 32px, mirrored in RTL (x: 48 is not mirrored today).
- The queue closes the gap in 220ms.
- Counts in the view buttons roll.

Serves PH-B02, PH-Q5, PH-B05b, PH-B05c.

## Settings: conversations and the agent

### /settings/channels

**Job.** Connect a line that customers write to, and see at once whether it works.

**First thing to see.** The channel that needs attention; else the connected ones; on a new workspace the Connect WhatsApp row.

Wrong before:

- Seven identical blocks, each 'Not connected' with a chevron, so a broken line looks like one never used
- Connect is a grey chevron with the same weight as 'Approval and test account'
- When the message server is not connected nothing can be connected, and the reason is one small line on top
- The live two-way test is only 'done / all' behind a fold, although it decides whether a channel counts as working

Change:

- Channels(): split value.access into two groups with new keys channelsWorking ('Your lines', a channel or linked page exists, attention first) and channelsMore ('Add another line'). Hide an empty group. Every kind keeps its own <section aria-label={label}> and heading
- Connected kind = one .panel: channel icon, name, address, state word with check or alert, then the one thing to do now as a visible button (renew sign-in, open the phone, finish the test), then live check, number, details and access divided by hairlines
- Kinds not connected share one .panel of rows: icon, name, state sentence, and the connect <summary> drawn as a quiet button at the end of the line; Access is a second-level summary below. TikTok keeps reason and date and has no connect button
- !value.ready: .flow-state panel with plug icon, t.channelsAbsent and a primary link to /settings/connections; keep class 'stack tight' on the wrapper
- LiveCheck: draw the ol as the thread: filled node = confirmed, ring = waiting, danger ring with alert = failed, line filled up to the last confirmed step; a small aria-hidden copy stands beside CheckMark on the closed card
- ConnectForm for WhatsApp keys: three legends in Meta's order: number, ids, secrets
- History import: progress drawn as the thread, count with Rolling
- Already good: NumberQuestion, copy buttons, focus handling, confirm before Remove

Motion:

- A kind that gets connected moves from the second group to the first (layout, 220ms)
- A confirmed step fills its node and the line reaches it (thread stroke, 240ms)
- State word cross-fades in place, 160ms

Serves PH-C3, PH-C4, PH-C5, PH-C6, PH-C14, PH-H1, PH-H6a, PH-W2, PH-W8, PH-A01.

### /settings/replies

**Job.** Keep the short texts that the team inserts into a reply.

**First thing to see.** The list of replies, with the search over it.

Wrong before:

- Archive takes a text away from everybody with one press, with no question and no way back on the page
- No search and no language filter
- The add form is always open below the list, so the heaviest thing on the page is also the farthest down
- The page does not say what it is for

Change:

- Replies() in settings.tsx: note={t.manageRepliesHelp} (new key: 'Texts your team can put into a reply with one press.')
- From six replies on: toolbar with search (icon, placeholder, aria-label; matches title and body) and Segmented All / English / Arabic; no match shows Empty with 'Clear the search'
- Move the add form into <details class='adder'> under the page head, open on mount when there are no replies; text field five lines high with a live count against the limit already checked
- Row: title at 600, language as text at the end of the line, body clamped to three lines; Edit with edit icon, Archive with box icon
- archive(): call ask({title, detail, confirm}) first, with new words in the file's own copy object
- Show the saved tick on the row itself and keep the role=status text
- Save needs working and failed props here, because this file has its own busy state

Motion:

- New row enters in place 200ms, archived row leaves 180ms, neighbours close up (layout)
- Adder unfolds 220ms

Serves PH-C9, PH-W2.

### /settings/answers

**Job.** Keep the facts that the agent and the team may use, and see which ones customers get today.

**First thing to see.** The answers in force, grouped by kind, under a search.

Wrong before:

- Nine fields of equal weight for one question and one answer; only two are needed
- No search, though this list grows most
- In use, about to start or ended is a sentence in small grey type under the body
- An ended answer looks like the others

Change:

- AnswerForm: Kind, Question or title, Answer; then a button with aria-expanded and new key approvalMore ('Where it comes from, dates and other words') that shows a fieldset with product, other words and ApprovalFields. Not a <details>, because the spec counts one summary per row. Use the hidden attribute so FormData keeps the fields
- Open that group at once when the item has a source, an end, a start still to come, words or a product, and when the server refuses one of its fields (datesCrossed)
- Under the closed button one sentence: 'Language is read from the text. Counts from now, with no end.' (new key)
- ApprovalLines: first a state word with icon: In use (check), Starts (clock), Ended (alert, warning), Replaced on (history); version, approver, language and source on one muted line as now
- Page: .adder open while the list is empty for an editor; from six answers a toolbar with search and Segmented All / In use / Ended; each group in one .panel with a count beside its heading
- Place a version that takes over later right under the one in force, joined by the thread; both stay visible rows
- Reader: no adder, no Change, a line says who can change answers

Motion:

- ApprovedRow already enters and leaves well: keep
- Hidden group unfolds 200ms, state word cross-fades 160ms

Serves PH-Q4, PH-B01, PH-W2, PH-W5, PH-AI8.

### /settings/links

**Job.** Approve the web addresses that the team and the agent may send.

**First thing to see.** The list of links.

Wrong before:

- The same long form, with the address, the most important field, third
- A row shows a bare address with no way to try or copy it
- No grouping by what a link is for

Change:

- LinkForm: Name and Address in one row from 640px, then What it is for and What the customer needs; the rest behind approvalMore
- Row: link icon, name (h2), the full address in <bdi dir='ltr'> at weight 550, Open (open icon, new tab, rel noreferrer) and the shared copy button; purpose and item on the muted line, what the customer needs below, state word from ApprovalLines
- Group by the three purposes that exist once two of them are used; search from six links
- Same .adder, .panel and Skeleton as Answers

Motion:

- As Answers; Copy shows a drawn tick 160ms

Serves PH-AI4, PH-AI8, PH-AI10, PH-Q4.

### /settings/library

**Job.** Approve the pictures that may be sent, with a caption and the items they show.

**First thing to see.** The pictures.

Wrong before:

- Pictures stand one under another at 280 by 200, so four fill a screen
- The native file control speaks the browser's language and shows no picture before saving
- With an empty catalogue the form still shows and the way out is a line of text

Change:

- Page wide; ul.lines gets an extra class is-grid: repeat(auto-fill, minmax(min(16rem,100%),1fr)); each li a 4:3 picture box with object-fit contain on --sunken, caption, items, state word, Change; no hairlines in the grid
- Change opens in its own cell, and that cell takes the whole row with :has(details[open])
- Picture field: keep the input and its label, laid over a 160px drop area ('Choose a picture or drop it here. JPEG or PNG, up to 5 MB.'); after choosing show a preview from URL.createObjectURL (revoked on change and unmount), name, size and 'Choose another'
- Items as choices with a check, with a search from twelve items on
- No products: Empty icon box with title t.libraryEmpty, text t.libraryNoProducts and an action to Catalogue; no adder then

Motion:

- Preview enters from 0.98 scale and opacity, 200ms
- Cells close up after retiring one (layout, 220ms)

Serves PH-AI4, PH-Q4.

### /settings/comments

**Job.** Decide which public comments get an automatic answer, and see whether each page delivers its comments.

**First thing to see.** Automatic answers.

Wrong before:

- Half the page is 'What Meta allows': two always open tables with permission codes, looked up once
- 'Add a topic' is a chevron between other blocks
- A page that delivers nothing has the same weight as one that works

Change:

- Order: pages with a problem, Automatic answers, pages that work, What Meta allows
- Lines: one .panel; row = platform icon, name, state word with icon, last comment, and 'Go to Channels' as a button for an owner when there is a problem; none: Empty icon plug with an action for an owner, words only for a manager
- Topics: .adder under the heading; row = name, trigger words, where it applies, English and Arabic answers side by side in .bubble from 640px, state word, count sent; Approve is primary only while the topic is off, Pause is quiet
- TopicForm: two legends: 'When somebody writes' (name, words, platform, where) and 'We answer' (English and Arabic side by side, the price warning under its field)
- Support(): put both tables into one <details> with t.supportTitle as summary; outside it one sentence naming permissions that are missing, only from the state of the lines

Motion:

- Approve: state word changes in place with a drawn tick 200ms; rows do not change order

Serves PH-B04, PH-W2.

### /settings/followups

**Job.** Turn on messages that go out by themselves, inside the business's own limits.

**First thing to see.** The state on top: how many follow-ups are on, or paused, with the emergency stop.

Wrong before:

- 2300px long: six flows, all 'Off' in equal weight, then four more sections
- The limits that hold for every flow, and that stop messages without recorded consent, are below all flows
- The preview of a message is under the fields, not beside them
- Templates, which nobody can change here, take a full section

Change:

- State stays the hero panel; Pause all gets the pause icon
- Limits directly under it as <details class='panel'>, closed, inside its labelled region; its summary is one sentence with the real values: quiet hours, per day, per week, per offer, consent rule (new key)
- Flow rows in one .panel, on ones first; an off flow shows only name, state word, path and 'Set it up'; totals only when there are any
- work.css .flow-path: replace the linear-gradient fill and animated background-size by a pseudo element with scaleX from the inline start; same picture, no RTL exception
- FlowForm: from 900px of container width two columns, words at the start and sticky Bubble previews at the end; both languages stay visible; foot bar with Check first as primary, which becomes Turn on after the check; Turn off at the far end
- Rehearsal: first the number that would get it at 1.75rem, then names, then reasons for the others
- Sources: .panel rows with channel icon and Pause or Resume; Templates: <details> with the count in the summary and an alert icon when one is refused

Motion:

- Turning on draws the thread through the three nodes once, 300ms (exists)
- Rehearsal rises 8px and fades in 200ms
- Pause all: ground of the panel changes 200ms and every state word follows

Serves PH-AI13, PH-AI15, PH-Q7, PH-D9.

### /settings/reminders

**Job.** Send a message, or give a task, a number of days before or after a date.

**First thing to see.** The list of reminders; when there is none, the Empty with its one action.

Wrong before:

- An empty page is one grey line, a chevron and a large void
- The steps, which say when what happens, are small text
- The form shows every field of every step in both languages, one under another

Change:

- .adder with t.reminderAdd; none yet: Empty icon bell, t.remindersNone, a text that names the date fields this workspace has, the adder right under it
- Rule: steps as an ol time line in time order with the day itself as a ring in signal colour ('7 days before, 18:30, message' ... the day ... '2 days after, task'); horizontal from 640px, vertical on a phone; filled when on, hairline when off
- RuleForm part 1 'What it counts from', part 2 the steps; each step reads as one sentence: [7] days [before] at [18:30] [send a message]; its words in English and Arabic side by side from 720px with bubbles
- Add a step with plus, Remove with trash and the step's number in its name
- Preview: date and time first, then name and step; left-out reasons as counted lines
- Foot bar: Check first, then Turn on; the Turn on and Turn off buttons keep the reminder's name

Motion:

- An added step enters 8px and moves the next ones (layout, 200ms); focus goes to its days field
- Turning on fills the line, 300ms

Serves PH-B03, PH-AI13, PH-AI14, PH-D9.

### /settings/broadcasts

**Job.** Send one message to a chosen group, after somebody checked who gets it.

**First thing to see.** What is leaving now, with its stop; else 'Write a broadcast'.

Wrong before:

- The number of people it reaches, the figure that decides, is a heading inside a box at the end of the form
- About twenty fields in one column with no parts
- The main button stands alone above an empty page
- Draft, waiting and sent broadcasts look the same until one reads the word

Change:

- Move the t.broadcastNew button into Page actions with the megaphone icon; keep it mounted and hidden while the form is open, and focus it by ref on cancel
- Empty icon megaphone with t.broadcastsNone and text only, so there is one button by that name; no channel: Empty icon plug with a link to Channels for an owner
- Small headings where the state group changes (Waiting for approval, Leaving now, Drafts, Done; new keys, not the words of t.broadcastWaiting); server order stays
- Card li.flow: name, state word with icon (draft, clock, send, check, stop), path with data-reached, one line of facts, message bubble, then sent, delivered, read, answered on one line (dl.tally) and the held reasons
- BroadcastForm: four legends on one page, no wizard: Who gets it, What it says, When it leaves, Check; from 900px two columns with a sticky aside inside the same form element: bubble and the result of the check
- Sticky foot bar: Check first (primary), Save draft, Cancel; after the check the reach at 1.75rem with Rolling, then the reasons for the others
- Decide keeps the number in its button and is the only primary while open; Trial stays folded with the eye icon; Moving stays the hero while something can leave

Motion:

- Form unfolds 240ms
- Path fills as messages leave (scaleX), figures roll
- Approve: the box closes and the state word changes, 200ms

Serves PH-AI15, PH-D4, PH-D5, PH-Q6, PH-W2.

### /settings/history

**Job.** Find out why a customer did or did not get an automatic message.

**First thing to see.** The list, by day.

Wrong before:

- 'Not sent' and its reason, the point of the page, has the weight of 'Sent'
- Every entry repeats its date in small grey text; there are no day groups
- The select has a large label and the switch hangs beside it

Change:

- Toolbar: select beside a filter icon with the label as accessible name, and Segmented Finished / Waiting in the same row and height
- Group rows that follow each other by day in the workspace's time zone, day heading sticky, rows show only the time; server order stays
- Row: state icon (check, alert, stop, tasks, clock), name link, kind and channel, then state word and reason at normal size, text clamped to two lines
- Three empty cases: Finished (icon history, link to Follow-ups), Waiting (icon clock), filter on ('Nothing of this kind' with 'Show all', new keys)
- Skeleton while loading, shared LoadFault on error

Motion:

- Marker of the switch slides 180ms, list fades 140ms
- Rows from Show more enter once, 30ms apart, at most eight

Serves PH-AI13, PH-B03, PH-D9.

### /settings/costs

**Job.** See what the messages of a month cost and stop before the limit.

**First thing to see.** The cost of the month and how much of the limit is used.

Wrong before:

- Three open forms with three main buttons, and the figure that matters is no bigger than the others
- Prices, set once a year, take more room than costs
- The month select is as wide as the page

Change:

- Page wide; MonthChoice compact in Page actions with the calendar icon and a label for readers
- Standing: one hero panel with the cost at display size, the limit as a line under it (used part, a tick at warnShare, the limit at the end), the three other figures as a dl line in the same panel; near: alert and warning colour; full: danger colour with the number of messages that wait
- Unpriced messages: a line with alert and a link to the price section
- Limits: 'Paid follow-ups' as .toggle.is-switch, then limit, currency and warning in one row; Save is quiet until the form changed
- Prices: .adder (not primary, open while there is no price) first in the DOM, then the upload details, then the list in a .panel
- FreeReplies: .adder open while there is none; AiUse: one line with figure and link
- From 1000px limits and free replies stand beside each other

Motion:

- Figure rolls when the month changes
- Used part of the limit grows with scaleX, 240ms; table fades 140ms

Serves PH-Q6, PH-Q7.

### /settings/invoices

**Job.** Compare the provider's invoice with what was delivered and settle it.

**First thing to see.** The two totals and what lies between them.

Wrong before:

- The difference is never said; one must subtract
- Entering a line takes two rows because the fourth field wraps
- What is left to do is a grey sentence after the buttons

Change:

- Month in Page actions; Page wide
- Compared: .panel with three figures: On the invoice, Counted here, Difference (amount minus expected from the two sums already on the page, same currency); zero shows check and t.invoiceAllAgree
- Reasons as thread: one node per differing line, filled when it has a reason, with '{done} of {count} explained' (new key); above twelve lines only words and a progress. Nodes are not li inside .line-field
- Difference row: market and kind, both numbers side by side, hints as a list, reason field with its own save; a saved reason is text with name
- Entry lines: grid 2fr 1.4fr 1fr 1fr 44px from 720px of container width with one header row and sr-only labels; a block per line on a phone; Remove as icon button with a name
- Foot: Close is primary, disabled with its reason beside it; Remove at the far end; closed state with lock icon, who and when, Reopen quiet

Motion:

- A saved reason fills its node 200ms
- When the last reason is in, Close changes from quiet to primary, 160ms

Serves PH-Q7.

### /settings/agent

**Job.** Decide what the agent is called, how it speaks and which topics it may answer by itself.

**First thing to see.** The state on top: off, drafts or automatic, and what is still missing.

Wrong before:

- Fourteen fields in one column, and what customers read is far below them
- Topics decide whether automatic is possible, yet they are at the very end and the state does not say so
- Publish, Save as a draft, Discard and the versions stand together without order

Change:

- AgentMode: hero panel; under the help sentence an ol.flow-path of three facts: Answer service (connected), Name and words (a version is in use), Topics ('{done} of {count} approved'), each a link to its place. Pass profile as a second prop. The server keeps deciding which modes are offered
- Mode buttons stay buttons with their words; the next step up is primary, the way back is quiet
- Who: Page wide; from 960px of container width fields at the start and a sticky aside at the end with Preview as a chat and TryOut under it; on a phone fields, preview, try
- Fields under three legends: Name (English and Arabic beside each other), Words, Manner; same fields and names
- Foot bar: version state at the start, Publish primary, Save as a draft quiet; Discard and Share again on a second line; versions stay folded
- Topics: rows in a .panel with name, what it covers, who answers (draft, users or link icon), state word, Examples button with its count, Change; Withdraw and Archive stay outside Change, quiet, with icons; the adder stays the last details of the section; none: Empty icon tag
- Examples dialog: question and answer as bubbles, Right and Wrong of the same size (Wrong stays a summary), '3 of 5 read' as progress, Approve primary when all are read

Motion:

- Publishing: the draft line becomes the version line with a drawn tick, 200ms
- Mode: ground of the panel 200ms and the thread fills to the next fact
- No movement in the preview while typing

Serves PH-W6, PH-AI1, PH-AI3, PH-AI7, PH-Q1, PH-Q3.

### /settings/agent-tests

**Job.** Play the 50 conversations and judge the answers before the agent writes by itself.

**First thing to see.** The result of the last run; while it runs, how far it is; when answers wait, the next one to judge.

Wrong before:

- Before the first run a panel says 'never' and the one useful thing, what is missing, is a second section below
- Conversations to judge are a long list in which Right is a button and Wrong a chevron of another weight
- The case groups are six bare chevrons

Change:

- State: put value.missing into the panel as an unfinished thread of open nodes, each with icon and its Open link (only the missing ones, which is all the API gives)
- Running: full-width progress, the heading that exists, Stop quiet with the stop icon
- Result: passed = check, score at display size, link to the topics as primary; failed = alert, score, critical mistakes first, what to do next; due again = warning line with Test again as primary
- To read: Conversation in a .panel with bubbles, what was expected on one muted line, Right (check) and Wrong (close) of the same width; after Right the next one comes into view and takes the focus only after a keyboard press
- Wrong ones open by themselves with the reason and 'critical' as text; group summaries add '{right} of {count} right' from the loaded results (new key)
- Earlier: rows with date, model, score, state word; Show opens under the row
- TestCases: number, first line of the customer, 'your own' word when changed, Edit and Reset with icons; Editor: says and expected beside each other from 720px

Motion:

- Progress moves with scaleX, 240ms at each new number
- A judged conversation leaves 180ms and the next moves up (layout)
- Passing the gate: the thread runs through once, 400ms

Serves PH-Q2, PH-Q3, PH-AI7, PH-AI10, PH-AI12, PH-AI16.

### /inbox/[id] (agent cards inside a conversation)

**Job.** Take over a chat knowing what the customer wants, what was said and what to do next.

**First thing to see.** The next step in the handover card.

Wrong before:

- 'The agent is paused' is small grey text, though it decides whether a person must write
- The save button of the notes form has no primary class, so the form ends in a control of no weight
- Facts and the links to their messages run together as one text

Change:

- AgentState: draft icon with t.agentAnswers, user icon with t.agentPaused, words unchanged
- HandedOver: signal wash; first row the next step at 1rem/600, then the last question as a quote, why, then the facts as a two-column dl; the fold stays
- Origin: reply icon with the name that exists and a 44px target on touch
- AgentPart: Restart agent with the refresh icon, help under it
- NotesForm: Save as primary, two-column form, Add a detail with plus, Remove with trash and a name; unknown facts stay 'not known'

Motion:

- The handover card enters once, 200ms, and the timeline gives the room, so text being typed does not move
- Restart: state word cross-fades 160ms

Serves PH-AI3, PH-AI6, PH-AI12, PH-AI16, PH-M2, PH-M14.

## Inbox

### /inbox (list, nothing open)

**Job.** See who to answer first and open them with one tap.

**First thing to see.** The first row: the customer who has waited longest.

Wrong before:

- About 450px of controls (heading, availability sentence, long select label, three-line search label, filters) stand above the first customer.
- With no chat open, two thirds of the screen is a grey box with one sentence, so a new employee is not told where to start.
- Waiting and answered customers are one undivided list, although the server already sorts waiting customers first.
- Active filters are invisible once the panel is closed, so a narrowed list looks like an empty business.
- The open row is marked with a 3px saffron side stripe, which DESIGN.md does not allow as decoration.
- Loading and empty states are one grey line without an action.

Change:

- InboxFrame + Availability: h1 and the availability button on one line; the sentence becomes a small status line with a dot and words. Keep role=group, role=status, goAway/comeBack words and the shift sentences inside .inbox-now.
- InboxFrame: .inbox-now link keeps t.needReply with <Rolling> at the {count} place as the only saffron figure; caughtUp gets the check icon.
- InboxQueue: search becomes an icon field with aria-label={t.search} and new key searchShort (en 'Name, phone or order number', ar 'الاسم أو الهاتف أو رقم الطلب').
- Narrow: the summary becomes a 44px filter icon button beside the search from 18rem of list width; its words stay as a direct clipped text node plus title and count badge, never an .sr-only span, because specs click getByText(t.filters). Full row with visible words below 18rem and on phones.
- queue.tsx: new ActiveFilters row of removable chips, one per filter, new key removeFilter (en 'Remove filter {name}', ar 'إزالة الفلتر {name}'); lift pick() out of Narrow.
- InboxFrame: <Segmented> All / To answer / Mine above the rows, driven by show() and snapshot.counts, hidden under 17rem by container query; keep the labelled queue select with all 11 lists below it.
- thread-row: name + waiting time on line 1, subject and preview on line 2, channel, agent and closed/shared state on line 3; saffron only for late or the first waiting row; keep .reason, .why and the word 'Waiting'.
- Open row: --brand-wash fill and 1px --brand hairline; delete both [aria-current] stripe rules.
- For all, mine and unassigned only: li.rows-group headings 'Waiting for a reply' / 'ينتظرون الرد' and 'Nothing to answer' / 'لا رد مطلوب', split where waitingSince becomes null. Order comes from src/urgency.ts; never sort on the client.
- States: Skeleton rows=6 for loading; Empty for no match (t.clearFilters), empty list, empty business (owner also gets a link to /settings/channels with t.channelsTitle), and failure (t.retry, role=alert kept).
- InboxEmpty becomes a start pane: h2 t.choose, help, row 0 of useInboxRows('unanswered') as plain text, one primary link with its own words (en 'Open the longest wait', ar 'افتح الأطول انتظارًا'), a line with keys J K R ?; when nobody waits, caughtUp and a link to /tasks. The customer name must stay outside the link.

Motion:

- Rows keep layout=position, 200ms, when the order changes
- Rolling digits for the waiting count
- Segment marker slides 180ms
- Chips enter with opacity and 8px of x (mirrored in Arabic), leave with opacity
- The person travels from row to header (exists, keep)

Serves PH-M1, PH-M2, PH-M14, PH-C3.

### /inbox/[id] (head and messages)

**Job.** Know in two seconds who this is, how long is left and what they said last.

**First thing to see.** The last message of the customer.

Wrong before:

- After an answer or a close nothing leads to the next waiting customer; the person goes back to the list each time.
- No keyboard shortcuts exist except Ctrl Enter, which is never mentioned.
- Channel, account, time left, reply due, local time, owner and colleagues run together in one grey line, so the deadline does not stand out.
- Every message shows its full date, so the thread reads as a log.
- When somebody scrolls up there is no way back to the newest message and no sign that one arrived.
- Head actions are words of equal weight without icons.

Change:

- thread-head: owner, ReplyDue (clock pill in --signal-wash) and TimeLeft on the name's line; channel, account, local time, agent and colleagues on a second muted line. Change visual order in CSS only, so .thread-facts > .muted stays the channel.
- Sheet gets an optional icon prop. Take: user (primary), Summary: history, Follow-up: calendar, Close: check, Customer and offers: user. Icons hidden under 720px so all four stay visible at 360px.
- New NextWaiting button in .thread-acts from 1100px and in ClosedNote at every width; loads /api/inbox?queue=unanswered only when pressed, opens the first row that is not this chat, else notifies caughtUp. New key nextWaiting (en 'Next waiting', ar 'التالي في الانتظار').
- Timeline: li.day before the first message of each day, without data-message; messages show time only with the full date in title and dateTime; 4px gap between consecutive messages of the same side and author.
- Timeline: 44px 'Go to the newest message' button with the count of new messages when scrolled up, in a relative wrapper around ol.timeline that takes over its min-height; state changes only when atEnd changes.
- EventLine: one small icon by kind (user, route, check, undo, tag); text unchanged.
- Missing and taken states: <Empty icon=lock> with a link back to the list; failed: <Empty icon=alert> with retry; role=alert kept.
- New useShortcuts hook called in InboxFrame plus a help sheet: J/K next and previous, R reply, N note, F follow-up, T take, / search, ? help. It focuses or clicks elements marked data-key, so it cannot exceed permissions. Match letters by event.code; ignore fields, modifiers, open dialogs and repeats; an off switch in localStorage 'crm:keys' (WCAG 2.1.4).
- Already good, leave: scroll memory, sought message, delivery line with words, undelivered steps, story and advert context, summary content, open handover card.

Motion:

- Sent text rises 72px, customer text 16px (exists, keep)
- Jump button: opacity and scale 0.9 to 1, 160ms; scrolling is instant with reduced motion
- ReplyDue changes by opacity only and never pulses

Serves PH-M8, PH-M9, PH-M10, PH-M12, PH-C4, PH-C7, PH-AI15.

### /inbox/[id] (composer)

**Job.** Answer in seconds with the right words on the right channel, and never send a private note by mistake.

**First thing to see.** The text box and its Send button.

Wrong before:

- Saved replies, pictures and links, and private files look like small bare chevrons although they are the fastest way to answer.
- The saved reply panel lists every full text, has no search and stays open after Insert, so it covers the thread.
- A closed window, a stale draft, another owner and a channel that is off each look different and mostly offer no next step.
- Attachments, offers and quoted replies use 3px side stripes.
- Send gives no sign that it is working or done, and Ctrl Enter is never shown.
- A suggestion puts sources and timings between the text and its button.

Change:

- composer-tools: all five tools as equal quiet 44px buttons with icon and words (draft, coins, chat, image, lock); the three summaries get summary.is-action, words and elements stay; details name='reply-tools' so one opens at a time; panel full width, max 40dvh.
- Box: label words sr-only from 720px with a placeholder; the visible label line stays on phones because Reply tools sits on it; focus ring on the composer.
- Private note: same checkbox and words as .toggle.is-switch with the lock icon; it must stay the only checkbox in .composer.
- Attach and Record get attach and mic icons; words sr-only with title between 720 and 1279px, visible otherwise.
- Send and Save private note use <Save> (working line, tick) with the send icon; Ctrl Enter calls .click() on the button through a ref, because Save reacts to clicks only; kbd hint from 1100px, aria-hidden.
- SavedReplies: two-line previews, replies in the customer's script first, search only above 6 replies, close and focus the box after Insert; '/' in an empty reply opens the panel, Escape returns, a second '/' writes the character. Add props to ReplyList, because the settings screen uses it too.
- ApprovedMaterial: grid of 96px pictures, then links; stays open after a pick; Skeleton while loading.
- Suggestion: text first, then the buttons; sources and timings in one closed details with the existing words t.reviewDraftSources; suggestNoSources stays visible with the alert icon.
- Chip: no stripe, --sunken fill, icon by type, ellipsis, close icon button with the present accessible name, exactly one button in .attached. .replying loses its stripe and gets the reply icon.
- New local Hold notice for channel off, window closed, somebody else and changed, one at a time in that order, with icon and one action; a closed window offers t.writeLater and opens Planned; the owner gets a link to channels when the channel is off.
- Already good, leave: separate drafts for note and reply, paste and drop, uncertain delivery, recorder level, note wash and dashed edge.

Motion:

- Tool panel opens with opacity and 8px of y, 160ms
- Offer and file chips slide in from their side (exists)
- Note wash fades 180ms; the box does not move
- Send sinks to 97%, shows a line while working, then draws a tick once

Serves PH-M3, PH-M9, PH-M13, PH-C8, PH-C9, PH-C10, PH-AI3, PH-AI6, PH-AI16.

### /inbox/[id] (customer beside the chat; sheet below 1240px)

**Job.** See where this sale stands and do its one next step without leaving the chat.

**First thing to see.** The thread line of the open deal and the one primary action under it.

Wrong before:

- Prepare an offer, the main sales action, is one of up to eight identical chevrons.
- About 17 flat sections of the same weight; a new employee cannot tell the sale from the paperwork.
- No stage says what to do next as a button; paid and unpaid orders look alike.
- The hand over form is always open and as loud as the sale.
- Empty sections take a heading, a grey sentence and a chevron each.
- Order cards always show two full-width copy buttons; the offer card has a side stripe.

Change:

- Context: three div.panel.context-group with role=group and aria-label. Sale: labels, deals, other tasks, planned, cases. Person: contact card, same person, accounts, how they found us, other conversations, record link. This chat: priority, agent, notes, waiting time, hand over, consent. Use div and not section, because transfer-screens needs exactly one .context section with .transfer.
- Sticky <Segmented> jump bar (Sale / Person / This chat; البيع / الشخص / هذه المحادثة) that scrolls to a group; the marker follows by IntersectionObserver. Nothing is hidden.
- DealCard order: name and stage, ThreadLine, next action, facts. next = use checkout (after a quote), prepare offer (no awaiting order), record payment (awaiting), deliver, dispatch or activate (paid), none (closed). Pass lead to OrderCard. Only that control looks primary.
- Staff reminder, Close as lost, Give, Correct source and Leave out stay visible summary rows with icons in a quiet .deal-more block, with name=deal-{id} so one form is open at a time; do not wrap them in another details.
- Intent and stage selects side by side from 17rem; .deal and .order lose their own card look inside the panel.
- Offer card: --brand-wash, tag icon, name and price on one line; no stripe.
- No opportunity: one line t.noOffer and addDeal as a primary-looking summary with plus.
- OrderCard: copy buttons become copy icons beside the number and reference with the present accessible names; late facts keep is-late plus the alert icon.
- TaskLine: Complete, Reschedule, Cancel as three small is-action summaries in one row.
- HandOver stays open but stands last but one in This chat; empty sections put heading and action in one row, keeping labelsNone, transfersNone and handlingNone.
- Below 1100px: the same groups in the sheet; CloseConversation moves to a sticky foot and stays the only one there.
- Already good, leave: label taps, offer form, one-tap lost reason, likely double payment question, two-tap follow-up sheet, sheet drag.

Motion:

- ThreadLine draws to the new stage (exists), the one reward here
- Jump marker 180ms; group scroll is instant with reduced motion
- New task or order line: opacity and 8px of y, 180ms
- Count up only for a confirmed payment (exists)

Serves PH-D2, PH-D3, PH-D7, PH-D8, PH-D9, PH-D10, PH-D11, PH-S6, PH-S7, PH-S9, PH-C13, PH-H4, PH-B05a.

### /inbox (finance role, SalesOnly)

**Job.** Understand that this page is not for finance and where to go.

**First thing to see.** The link to Today.

Wrong before:

- Already good: says why and where to go.

Change:

- Only add the lock icon through <Empty>, keeping the h1 and the link.


### /settings/views (who looked at what)

**Job.** An owner checks who opened a customer, a file or an export.

**First thing to see.** The first day of the list.

Wrong before:

- This is an audit page and not saved inbox views; saved views live in queue.tsx.
- The fourth filter drops alone to a second row.
- All kinds of access look the same, although an export matters most.
- Loading and empty states are bare, and the keep-for select is as wide as the page.

Change:

- Four filters in one row from 900px, two columns below; a text button t.clearChoices when one is on.
- Each day in a .panel with its date as h2 and hairline rows.
- Kind icon per row: user, chat, file, eye, download; export words in weight 600.
- Skeleton rows=6, Empty icon=eye with viewsNone, Empty icon=alert with viewsError and retry.
- Keep form as a last panel, select at most 16rem wide beside <Save>; the question before a shorter time stays.

Motion:

- Rows added by Show more fade in, 160ms; nothing else moves

Serves PH-W7.

## Settings: business and team

### /settings/* (frame and menu)

**Job.** Find the right page among 45 in a few seconds, on a desktop or a phone.

**First thing to see.** The open page; on a phone, the search field and the menu.

Wrong before:

- The menu search that has just landed only knows the exact label, in the current language: 'holiday', 'VAT' or 'two-step' find nothing.
- Nothing in the menu shows which page has a problem, although the snapshot knows it (care.troubles).
- Icons repeat, so they do not help to scan: tag (attributes, labels), draft (agent, AI), file (fields, invoices), coins (rates, costs), history, help, target.
- On a phone the menu is one long flat list without groups of its own.
- Good already, keep: sticky menu with its own scroll, icons, settingsFind, settingsNone, showOpen, the back link.

Change:

- Section gets about: keyof typeof en, one short line per page (45 lines, EN and AR), shared by search, overview and Jump. Words that are searched but never shown go in settings-words.ts by slug.
- Add finds(section, typed) in settings-menu.ts: matches label, group, about and extra words in both languages, dropping Arabic vowel marks and folding alef, ya and ta marbuta. Use it in SettingsFrame and in Jump. Show the about line under each name while something is typed.
- Keyboard: Enter opens the first result, Down moves to it, Escape clears; clear the field after a page opens from a search.
- Give every page its own icon (seven need another).
- Current link: a marker behind it, m.span layoutId='settings-here' in --brand-wash, in place of the plain background.
- Alert icon at the end of a link only where the snapshot proves trouble; the words 'Needs attention' are tied with aria-describedby so the link name stays exact.
- Phone below 720px, menu page only: each group is one .panel with 52px rows of icon, name and chevron; .settings-title and search stay on top.
- Refused page: keep the h1, show Empty with the lock icon and t.denied as its title.
- .settings .page max width from 46rem to 60rem; text fields stop at 40rem.

Motion:

- The marker slides to the new link, 200ms.
- Phone rows sink to 97% on press.
- Search results change without movement, because somebody is typing.

Serves PH-W2, PH-W4, PH-M11.

### /settings/overview (new)

**Job.** See what is set up, what is missing and what is broken, and open the page that fixes it.

**First thing to see.** One panel with the single next step.

Wrong before:

- No screen says what is missing: logo, colleagues, hours, channel. The client already has all of it in the snapshot.
- It cannot stand on /settings: a second link with the same exact name breaks about 15 specs, and specs expect My preferences there.

Change:

- New first entry in groups: slug 'overview', label settingsOverview ('What is set up' / 'ما تم إعداده'), owner and manager. No new API.
- Head panel shows the first that applies: an open trouble with a button to its page; unfinished setup as a ThreadLine with 'Continue setup'; how many pages are 'Not set up yet' with a button to the first; else 'The basics are set up.'
- Below, one panel per menu group with only allowed pages. Row is a link: icon, name, one fact, state in words, chevron.
- Facts from the snapshot: items, attributes, open stages, categories, people and open invitations, teams, sharing on or off, days open, shifts on or off, authenticator on or off, logo.
- 'Not set up yet' only when: no products; no active.logo_id; staff.length 1 and no invitations; no escalationPolicy or no days; setup.pipeline or setup.channel false. Attributes, teams and shifts at zero read 'Not used'. A skipped step reads 'Skipped'.
- Troubles map to alerts, channels, connections, AI and developers as 'Needs attention'.
- Pages the snapshot does not know show their about line and no state. A manager gets no state for owner-only data.
- Rail link stays /settings; opening the overview from the rail is better for owners but changes walkthrough 205, so decide it with the shell plan.

Motion:

- The setup thread draws once, 240ms.
- Rows lift 2px and the chevron moves on hover.

Serves PH-W2, PH-A01, PH-H6a.

### /settings (My preferences)

**Job.** Set my language, theme, reply languages and sign-in protection.

**First thing to see.** The Display panel, whose result shows at once.

Wrong before:

- Four headings of equal weight for a handful of controls.
- Language, a choice of two, is hidden in a select.
- Nothing says whether the account is protected by an authenticator.

Change:

- Panel 'Display': .switch with radios for English and العربية (each with its lang), beside the existing ThemeChoice.
- Panel 'My work': MyLanguages and MorningEmail (is-switch) as two rows.
- Panel 'Sign-in security': status row from rights.enrolled (shield 'on', or alert with the advice and its button), then signOutOthers with the device icon.
- Replace and turn off of the authenticator stay folded.

Motion:

- Marker slides between languages; the theme opens as a circle.

Serves PH-H6b, PH-H5d, PH-W2.

### /settings/device

**Job.** Hear about new work on this device and install the app.

**First thing to see.** Whether notifications are on here, with the one button that changes it.

Wrong before:

- The state is a plain sentence of body weight.
- Where push is not available the page is nearly blank.
- Steps look like ordinary text.

Change:

- First panel: bell icon tile, state sentence at Title size (role=status kept), one button. Off: primary; on: check and quiet button; blocked: lock and the steps; unsupported or no server: the sentence and what still works.
- Install panel: download icon, installNow or the steps with numbers from a CSS counter, never as text.
- Kinds as tick boxes; quiet hours as is-switch that unfolds the two times.
- Device rows: device icon, 'This device' as a word, last use, remove last.

Motion:

- The bell becomes a drawn tick once when notifications turn on.
- Quiet hours unfold, 200ms.

Serves PH-M4, PH-M5, PH-M6, PH-M7.

### /settings/workspace

**Job.** Keep the name, language, currency and time zone of the business right.

**First thing to see.** The business name.

Wrong before:

- Five full-width fields in one column with equal weight.
- The time zone list is hundreds of names without groups and does not show the time there.

Change:

- One form in two panels: 'Name' (business, sender) and 'Region' (language as .switch, currency, time zone), one Save.
- Group time zones by region with optgroup, values unchanged; show the current time in the chosen zone.
- NamesInNotices in its own panel as is-switch, showing the matching notice text.

Motion:

- The notice text crossfades when the switch changes, 160ms.

Serves PH-W2, PH-W5, PH-A01.

### /settings/look

**Job.** Make the workspace look like my business.

**First thing to see.** The live preview, light and dark.

Wrong before:

- The preview is two small boxes that do not look like the product.
- The browser's raw file button is the first thing on the page.
- Logo and colour are judged apart.

Change:

- Preview first: two miniatures from the real tokens with rail, logo, selected row, outgoing message and button, following the picked colour before it is saved. aria-hidden, with one sentence that describes it.
- Logo: dashed drop area around a visually hidden, focusable file input labelled chooseLogo/replaceLogo, current logo on white inside; removeLogo quiet and last. Dropping uses the same handler.
- Colour: 56px swatch input with its hex value, colourAdjusted below, saveColour, standardColour.
- States kept: no logo, too large, wrong kind, uploading, adjusted colour, standard colour.

Motion:

- A new logo fades in, 200ms; preview colours change at once.

Serves PH-W5, PH-A01.

### /settings/address

**Job.** Give the team its own sign-in address.

**First thing to see.** How far the domain has come.

Wrong before:

- The usual state is one sentence on a blank page.
- For an own domain, waiting, DNS records and the check form one long column without order.

Change:

- Not available: Empty with globe and addressesUnavailable as its title.
- Service address panel: a link with copy and remove, or the form with the fixed suffix inside the field.
- Own domain as a ThreadLine of the states the API gives: added, records found, ready. The open step holds the two record groups, checkNow and the last check.
- domainMissing and domainTaken stand as an alert line at their step.

Motion:

- The thread draws to the next node when a check finds the records.

Serves PH-W5.

### /settings/alerts

**Job.** Know what is broken now and who is told.

**First thing to see.** What is open now.

Wrong before:

- The watched list looks like a menu and opens nothing; places in the same file knows the repair page.
- Settings stand above the state.
- Nothing says that something is fine.

Change:

- Move 'What raises an alert' to the top; each row has an icon, the trouble in words, then alertsOpen with a link to places[code].href, or a muted 'Fine'. Open rows first.
- Panel for who hears: contact with avatar, alertsLate as is-switch with the count under it, Save; alertsNoMail inside it.

Motion:

- The count unfolds when the switch turns on.

Serves PH-H6a, PH-S9.

### /settings/catalogue

**Job.** Look up an item, and add, price or count it.

**First thing to see.** The list, with the price at the end of each row.

Wrong before:

- The add form is always open with up to 12 fields.
- No search, although an import can bring hundreds of items.
- The approval line weighs as much as price and stock.
- Import is a bare chevron at the very bottom.

Change:

- Head: new note and the addProduct button with plus (owner). It opens ProductForm in a panel under the head, focus on the name; the form stays open after a save; cancel closes it.
- ProductForm for a new item: name, code, price, then details 'More about this item' (price end, inclusions, DetailInputs, dispatch, stock), open from the start when the business has attributes. Changing an item shows everything. The setup guide gets the short form too.
- Search from 8 items by name or code over snapshot.products, with the number found and a no-match state.
- Row: box tile, name and code, stock and facts, price in tabular figures; version line moves into the opened row; notCounted keeps its own element.
- change becomes summary.button with edit; inside, stock count first.
- Import as summary.button with upload beside the search; mapping and preview in a panel, blocks on a phone.
- Empty: catalogueEmpty with add and import. Keep the managed-item, manager-only-count, read-only, wrong-price and import failure states.

Motion:

- A new row opens its height once.
- A changed stock figure rolls.
- The fold opens in 200ms.

Serves PH-Q4, PH-W5, PH-A01.

### /settings/attributes

**Job.** Say what makes an item suit a customer.

**First thing to see.** The ordered list of attributes.

Wrong before:

- Four bordered buttons per row.
- The add button is below the list.
- The matching rule is three controls whose result is never put in words.

Change:

- Lift adding out of Definitions into the page so Page carries the add button; while the list is empty, Empty carries it instead. After a save, focus returns to the button.
- Row: type icon, name, facts, then up and down icon buttons, edit with its word, archive icon. All five accessible names and the focus after a move stay.
- Above the matching settings, a live sentence: 'Suits a customer when Frame size is at most their Height.'
- Lasting in its own panel with calendar; without a date field it keeps the link to customer fields.
- Keep the select for the kind, the no-twin notice and the states read only, changed by a colleague, repeated choice, archived and load failed.

Motion:

- Rows trade places with layout='position', 200ms.

Serves PH-AI9, PH-W5.

### /settings/fields

**Job.** Choose what the team records about a customer.

**First thing to see.** The ordered list of fields.

Wrong before:

- Same loud rows and misplaced add button as attributes.
- The file import weighs as much as the fields.

Change:

- Same head, Empty and row pattern as attributes (shared through Definitions).
- A required field says 'Required' in its row.
- CustomerImport in a panel with title and one line; its steps behind a summary.button with upload.

Motion:

- Rows trade places, 200ms; the import unfolds.

Serves PH-D5, PH-B03, PH-W5.

### /settings/stages

**Job.** Shape the path from first message to paid in the business's own words.

**First thing to see.** The pipeline drawn as one line.

Wrong before:

- The heart of the product reads as three lists of boxes.
- Up to four bordered buttons per row.
- Adding a stage is a bare chevron under the list.

Change:

- Draw the open stages on the thread, a node per row and a line that runs on into the closed stages; 'Lost' stands off the line.
- Row: name, other language, next step, number of opportunities, which links to the board only when above zero.
- Arrows as icon buttons, hide quiet, stageEdit as summary.button with edit.
- stageAdd as summary.button with plus on the line of the 'Open stages' heading.
- Hidden stages in a muted panel. A stage that must stay says why. Keep retry, reader view, taken name and both hide dialogs.

Motion:

- Rows trade places and the line redraws, 200ms.

Serves PH-D3, PH-W2.

### /settings/cases

**Job.** Name what customers need help with.

**First thing to see.** The categories in use.

Wrong before:

- Two actions per row weigh more than the name.
- Add is a bare chevron.
- Which category late orders open is small grey text.

Change:

- Rows in one panel: name, other language, quiet hide, stageEdit as summary.button.
- categoryAdd as summary.button with plus beside the 'In use' heading.
- Clock icon beside categoriesLate.
- Hidden categories in a muted panel.

Motion:

- A hidden row fades out of one list and into the other, 160ms.

Serves PH-D11.

### /settings/labels

**Job.** Make labels the team recognises at a glance.

**First thing to see.** The labels as they look in use.

Wrong before:

- The page about colour shows no colour until a label exists.
- The colour is picked in a bare system field.
- Add sits below the list.

Change:

- labelAdd in the head, or in Empty while there are none.
- Row: the chip at full size, then edit and archive.
- LabelForm on one line: name, labelColours as 44px swatch buttons that set the one colour input, and the chip drawn live on light and dark.

Motion:

- The live chip changes colour at once; the chosen swatch draws its tick.

Serves PH-D7.

### /settings/rates

**Job.** Give a rate to every currency that totals need.

**First thing to see.** The currency without a rate, or the statement that none is needed.

Wrong before:

- With one currency the page says no rate is needed and shows an open form.
- The missing currency is only bold text.
- Which rate is in force is not marked.

Change:

- Missing: panel on --signal-wash with alert, ratesMissing and the form open in it.
- Not needed: Empty with ratesNotNeeded and, for the owner, 'Add a rate'.
- Rates grouped by currency, newest first, the one in force marked 'In use now'; remove as an icon with its present name.
- A live line under the rate built from what is typed.
- Manager: list and ratesOwner.

Motion:

- The form unfolds, 200ms.

Serves PH-T6.

### /settings/team

**Job.** Let someone in with the right role, and change or end access.

**First thing to see.** The invitation, then the people.

Wrong before:

- The loudest thing is a red bordered 'Remove access' once per person.
- Inviting, the main action, is at the bottom.
- What a role may do is shown only after it was given.
- The link to share has a stripe on its side.

Change:

- InviteForm first in a panel, always open (two fields), with roleHelp of the chosen role under it.
- PendingInvitations directly below: mail icon, address, role, state in words, invite again, cancel.
- Row: avatar, name, role in .small, teams and extra rights in words; at the end change (summary.button) and revoke, quiet, red only on hover and in the dialog.
- Password link and authenticator reset move into the opened row under 'If they cannot sign in'.
- MemberForm: role with help, access, teams, 'May also' in two columns.
- .one-time: saffron wash, 1px border, key icon, copy button that draws a tick.
- HandBusiness stays last and folded; it is right as it is.

Motion:

- A new invitation opens its height once; its state word crossfades from sending to sent.

Serves PH-W2, PH-W3, PH-W4, PH-B06, PH-H5d, PH-H6b.

### /settings/teams

**Job.** Group people into teams and limit what a manager sees.

**First thing to see.** The teams with their people.

Wrong before:

- A team is a name behind a chevron; its people are hidden.
- Add team is the last chevron.
- The empty sentence points 'below'.

Change:

- One panel; each details row shows the name in its own bdi, up to five initials, the number of people and a chevron.
- addTeam as summary.button with plus at the top.
- Inside: name, members in two columns with initials, Save, archive quiet and last.
- Managers: avatar, name and select on one line. Archived teams muted and last.
- Empty with teamsNone reworded: 'No teams yet. Add the first one.' / 'لا توجد فرق بعد. أضف الفريق الأول.'

Motion:

- Unfold 200ms with the chevron turning.

Serves PH-W2, PH-W3.

### /settings/sharing

**Job.** Decide who gets a new conversation and see that it works.

**First thing to see.** Who would get the next one.

Wrong before:

- The live answer is buried under the longest form of the area.
- People and their load come last.
- Two empty texts for closed hours are open while that reply is off.
- The rule and its explanation cannot be seen together.

Change:

- Order: Next, people, rules, subjects.
- Next: avatar and answer at Title size, subject below, filters on one line, full order folded; alert icon when nobody can take it.
- People in one panel: avatar, state in words, open chats of the limit with a thin bar, languages, busy button, shareChange as summary.button.
- Rules and Explained side by side from 1100px, the explanation sticky.
- autoAssign, sharePassOn and awayReplyOn as is-switch; the two texts use the hidden attribute while off, so they are still sent.
- Subjects in a panel, subjectAdd as summary.button, pointers with their kind icon.
- Keep: manager reads the explanation only; load failure with retry; share off; nobody free.

Motion:

- A new answer crossfades, 160ms.
- A rule line that changed is washed once.

Serves PH-C12, PH-S9.

### /settings/targets

**Job.** Set what the business, a team or a person should reach, and the commission.

**First thing to see.** The targets in force.

Wrong before:

- Two forms with eight fields surround the few lines people come for.
- Targets are not grouped by business, team and person.

Change:

- Head action 'Set a target' with the target icon; the link to results becomes the quiet second one.
- The form starts open when there is no target and stays open after a save on this visit; otherwise folded.
- Period as .switch: day, week, month (no spec uses the select).
- List grouped by business, teams, people, with avatar or team icon, amounts in words, first day, remove icon.
- Commission in its own panel (#commission kept), rules first, form behind 'Add a rule' once one exists.

Motion:

- Form unfolds 200ms; a new target opens its height once.

Serves PH-R6, PH-R9.

### /settings/quality

**Job.** Read the rules a reply is judged by, and set how many are read.

**First thing to see.** The guide, as something to read.

Wrong before:

- Three number boxes with long hints outweigh the guide.
- The red sentence about AI has its link far below.

Change:

- Guide panel: numbered rules at a 65-character measure, version and day in one line, guideChange with edit.
- Empty: guideNone with guideWrite; guideNoneYet for a reader.
- Shares as three rows, words then number with %; the paused notice and its link to AI help stand in the AI row.
- Older versions stay folded; 'Replies to review' is the quiet head action.

Motion:

- A new rule opens its height; publish ends in a drawn tick.

Serves PH-Q5, PH-B02.

### /settings/hours

**Job.** Say when the business is open and how fast customers get an answer.

**First thing to see.** The week.

Wrong before:

- Closed days show active time fields that are ignored.
- One change for the whole week takes up to 14 edits.
- Holidays must be typed as YYYY-MM-DD.
- Reply times are lost between the week and the holidays.

Change:

- Panel 'The week': switch, day, two times, and from 720px a 24-hour track with the open part filled (aria-hidden, logical insets for Arabic). A closed day says 'Closed' and hides its times.
- 'Opens at' and 'Closes at' once as column heads and as aria-label per field; visible per row on a phone.
- 'Use these times for every open day' under the first open day.
- Panel for the two reply times, replyTargetHelp and replyReassign.
- Holidays: date input and Add, chosen days as removable words in the reader's date style; the same holidays value is sent from a hidden input.
- One Save for these; DelayLimit in its own panel with its own save.

Motion:

- The filled part of the track scales, 200ms; row height never changes.

Serves PH-S9, PH-W2.

### /settings/shifts

**Job.** Decide whether staff record shifts, and by which limits.

**First thing to see.** The one switch.

Wrong before:

- Three settings without effect are shown while shifts are off.

Change:

- shiftUse as a large is-switch row with its hint.
- The three numbers unfold only when on, each with its unit; when off, one line says what staff would see.
- When on, a link to the team's hours.
- Keep the dialog when turning off.

Motion:

- The numbers unfold, 200ms.

Serves PH-S1, PH-S4, PH-S8.

## Settings: systems, account, and the service console

### /settings/connections

**Job.** See whether the message inbox and the website work, and connect the one that does not.

**First thing to see.** The first system that is not connected; when all work, the website panel.

Wrong before:

- A new signing key is shown once, at the very bottom below two forms, so an owner who just saved the addresses can miss it for good.
- Up to three primary buttons compete: set up messages, save addresses, create a signing key.
- No state per system; the page opens with a grey line and has no page note.
- The address for signed events is a full-width field that looks editable.

Change:

- Page note={t.connectionsHelp} (new: 'Your message inbox and your website, and whether each one works.' / 'صندوق رسائلك وموقعك، وهل يعمل كل منهما.').
- Two section.panel in fixed order, Message inbox (Icon chat) and Your website or shop (Icon globe), keeping today's aria-labels. Head row: icon, h2, <Status> at the end.
- State from real fields only. Inbox: connected good, waiting wait, failed bad, absent off. Website: no commerce off; problem or compareFailed bad; siteReached good; neverCompared wait.
- Inbox panel keeps messagesAbsent/Waiting/Failed and its one button (setUpMessages or retry), primary only while not connected.
- Website panel holds in order: the one-time key if any, SiteForm, hairline, Signing key (created, old key until, stopOldKey, newCommerceKey as quiet once commerce exists). Delete the separate form at the page end.
- One-time key: .one-time as the first thing in the website panel; an effect on loaded.key focuses it and scrolls it to the centre. It stays an input labelled t.copyKeyNow.
- Event address stays a read-only input, styled as code on the canvas colour with the copy button on its line.
- Disconnect becomes the panel's last row: danger text with Icon plug, same question dialog.
- SiteForm: saveSite through Save; checkSite quiet with Icon refresh; saveSite is primary only while no address is saved.
- Loading is <Skeleton rows={2} label={t.loading}>; failure keeps its alert with t.retry; 'unavailable' keeps t.noConnections as the inbox sentence.

Motion:

- The one-time key fades and rises 6px in 200ms.
- The state icon cross-fades in 160ms when polling turns waiting into connected.

Serves PH-W2, PH-H8, PH-B07.

### /settings/ad-accounts

**Job.** Check that advertising costs are being read, and repair the account that stopped.

**First thing to see.** The account with a failure, otherwise the list of accounts.

Wrong before:

- The connect form is always open and longer than any account.
- A refused token shows a notice, but its repair hides behind the row's fold.
- Refresh, Stop and Remove have the same weight.

Change:

- Each account stays li.rehearsal-row, drawn as .panel: h3 plus Status (costRead good; costReading, adNever wait; failure bad; costEnded off). Keep role=status and role=alert on the same text.
- Facts (number, currency, zone, from) on one wrapping line of dt/dd pairs; adShifted and the rates link stay as small notes.
- The change fold gets open when failure is the refused token, so the new-token field is already there. Keep exactly one summary per row.
- Refresh quiet with Icon refresh; Stop and Remove at the far end as danger text.
- The connect form becomes details.is-action with summary t.adAdd, open when there are no accounts, with <Empty icon="megaphone" title={t.adNone}> above it and no second button. Submit through Save.

Motion:

- The refresh icon turns once per press (240ms), never while reading.

Serves PH-T6.

### /settings/conversions

**Job.** Know that Meta hears about each sale once, and see which sales it did not take.

**First thing to see.** The state panel: on or off, and who tells Meta.

Wrong before:

- The switch that turns everything on is the last of eight controls, under the test code.
- A working connection still shows the full form above the log, so the daily job starts a screen lower.
- Failed and sent rows look the same; only a sentence differs.

Change:

- Now becomes .panel at the top: Status beside h2 cvWho, the website and chat lines with Icon globe and chat, the failure notice, then cvTry quiet with Icon send and its answer.
- Setup field order: cvOn first as is-switch with its help, then dataset and token, who reports website sales, the three choices, and the test code last.
- Setup becomes a details with summary t.cvSetup: open when nothing is set up, when reporting is off, or when value.failure is set; closed when on and healthy. cvRemove stays inside.
- Log: the cvShow select stays a select, in a .filter-bar on the heading's line. Rows start with an icon and the state word: sent check good, waiting clock, unsure help, failed alert danger, not sent minus. cvArrived, cvNotArrived and cvAgain stay visible.
- Empty log: <Empty icon="target" title={t.cvNone}>. Filtered empty: new nothingMatches ('Nothing matches this choice.' / 'لا شيء يطابق هذا الاختيار.') with showEverything ('Show everything' / 'اعرض الكل') that sets 'all'. Today's noMatches talks about conversations.

Motion:

- State icon of a row cross-fades in 160ms.
- Save shows working, then the drawn tick.

Serves PH-T4, PH-T5, PH-T9.

### /settings/ai

**Job.** Choose what AI may do in this business, and see what it costs.

**First thing to see.** The list of features with their switches.

Wrong before:

- The page is about 3,000px tall and the switches start in the last third, after provider forms, prices and limits.
- Every feature shows a full-width Source select even when only one source is possible.
- Two separate connect areas (providers, linked accounts) both answer 'where does the AI run'.
- Limits and spending are two sections about the same two numbers.

Change:

- New order: State, then FeatureRouting, then a div id="ai-services" around the existing sections aiYourProviders and aiLinkedTitle, then Spending meters with the two limit fields right under them and the table last.
- State keeps its words and pause/resume. With nothing connected its action is a link to #ai-services: new aiConnectFirst ('Connect a service' / 'اربط خدمة').
- Split featureOrder into four groups with an h3: draft_reply, draft_comment, check_reply under aiGroupReplies ('Replies to customers' / 'الردود على العملاء'); agent_reply, profile_trial under aiGroupAgent ('The AI agent' / 'المساعد الآلي'); transcribe_voice under aiSpeech; agent_test, calibration under aiGroupTests ('Tests' / 'الاختبارات').
- Feature row: name and help at the start, .choice.is-switch at the end. The checkbox stays before the selects in the DOM.
- Show the Source select only when value.account exists or row.source is not 'provision'. It stays a native select with aria-label 'Source: name', visible while the feature is off. Source, model and mode sit on the row's second line, 44px high, at most 16rem wide.
- The fallback toggle is the last line of the list and shows only with a linked account. mayEdit false adds one line, aiOwnerOnly ('Only an owner can change this.' / 'المالك وحده يمكنه تغيير هذا.').
- Provider rows: Status, provider and model, end of the key, date, then the existing fold (open when text is not connected). One primary at a time: aiFindModels until models are known, then aiConnectNow.

Motion:

- Switch knob slides in 160ms.
- A row's second line unfolds with the standard details motion.

Serves PH-W5, PH-Q4, PH-Q6.

### /settings/accuracy

**Job.** Decide whether the model may check replies for real.

**First thing to see.** The verdict.

Wrong before:

- 'No model has been tested yet.' is one line above a button.
- The figures that decide pass or fail look like any other list.
- Three open tables have the same weight as the verdict.

Change:

- Never tested: <Empty icon="check" title={t.accuracyNever} text={t.accuracyRunHelp} action={run button}>; no button when mayRun is false, and the help is not repeated.
- Verdict keeps .flow-state and gets check or alert before the heading. Run again moves to its end as quiet, primary only after a failure.
- Critical missed, false alarms and drafts wrong become .tile cards without is-link or chevron; unanswered and mean time become one small line.
- The three tables go in one .panel and stay open. Do not fold them.
- Running: progress.meter with the written count.

Motion:

- The tick of a passed test draws once in 240ms.
- The bar moves only when the count does.

Serves PH-Q3, PH-B01.

### /settings/developers

**Job.** Give another program a key, or tell it when something changes.

**First thing to see.** 'Make a key' when there are none, otherwise the list of keys.

Wrong before:

- The two actions of the page are bare chevron folds.
- Rows are text only; state and expiry do not stand out.
- The sample command cannot be copied with one press.

Change:

- Two section.panel: Keys (Icon key) and Updates (Icon send). In each, the existing fold becomes details.is-action at the end of the head line. Empty titles devKeysNone and devUpdatesNone have no button of their own, because the fold beside them is the action.
- Key row: name, what it may do in words, expiry with Icon clock (danger when late), Revoke as danger text at the end.
- Scope ticks in two columns, read and write. Keep tick boxes, not switches, because nothing happens until the key is made.
- The one-time secret uses .one-time with today's label and focus.
- Address row: address as left-to-right code, Status of the last delivery if there is one, Try first, then new secret, then Remove as danger text.
- Guide: CopyButton beside the sample with its own name, devCopySample ('Copy the example' / 'انسخ المثال'), so the exact name devCopy stays unique.

Motion:

- The plus turns into a cross in 160ms.
- A new key row rises in once.

Serves PH-T4, PH-H8.

### /settings/plan

**Job.** See what is paid for, whether it is enough, and change it.

**First thing to see.** The standing panel.

Wrong before:

- Standing, use, choice, extra, history, invoices and leaving all have the same weight.
- Plans are radio lines, and the total stands away from the choice.

Change:

- Standing: .panel with the 24px title, Status for late, ended or ending, figures below, and one primary only when something must be done (planResume, or planCard when late). planCard gets Icon card.
- Use: progress.meter rows in fixed order. A spent row gets Icon alert and its words; a measure without a limit shows the number and planNoLimit, no bar.
- Choose: radio cards (label.panel) in a grid of minmax(15rem,1fr) with name first, seat price and contents; the chosen one has a 2px brand border and a tick. .page-split with a sticky total and button; the preview notice (planDueNow, planPayAmount, cancel) replaces the total in the same place.
- Extra: is-switch per measure, the cap field unfolds under it.
- Terms and Invoices as one .panel each; invoice rows end with Icon open or download and keep their accessible names.
- Leaving stays last, one quiet line with danger text. By-hand plans keep hiding Choose; handHelp in Standing says why.

Motion:

- The total keeps its rolling digits.
- Radio border cross-fades in 140ms.
- After ?paid=1 the tick in Standing draws once.

Serves PH-W9, PH-B06.

### /settings/support

**Job.** Let support in for a reason and a time, or keep them out.

**First thing to see.** A waiting request; otherwise the sentence that nobody is in.

Wrong before:

- With no request the page is one grey line where it should reassure.
- Declined, ended and lapsed requests differ only in words.

Change:

- Nothing open: new supportShut ('Nobody from support can open your chats or customers now.' / 'لا يستطيع أحد من الدعم فتح محادثاتك أو عملائك الآن.') as Empty with icon shield and text supportNone; with earlier requests, one line with Icon lock above the list. Never show it while a grant is live.
- Waiting: .panel with who, why and how long; supportApprove primary, supportDecline quiet.
- Live: the same panel with Status, the end time, supportEnd as danger, and 'What they opened' as a closed fold.
- Earlier rows start with check, close or clock for ended, declined, lapsed.
- SupportBanner, SupportPrompt and LinkNotices are good; add Icon shield.

Motion:

- Approving cross-fades the panel to live in place, 200ms.

Serves PH-W1, PH-C2.

### /settings/activity

**Job.** Find who changed something and when.

**First thing to see.** The list, newest day first.

Wrong before:

- Two large selects dominate the page.
- Every row is the same grey text.
- An empty log and an empty filter say the same sentence.

Change:

- .filter-bar with Icon filter, topic, person. The topic select stays the first select in main.
- DayList with a sticky h2 per day; rows stay li.line. Icon at the start from entry.by: user person, shield support, globe website, code program, refresh service. Not by topic, because an entry does not carry its topic.
- Row: what was done in bold, who and about whom under it, the change as from and to, time at the end in tabular figures.
- No filter and empty: new activityEmpty ('Nothing has been changed yet.' / 'لم يتغير شيء بعد.'). Filtered: activityNone plus showEverything, which clears both.
- First load <Skeleton rows={6}>. A filter change keeps the old rows at 60% opacity until the new ones come.

Motion:

- A new page of rows fades in 160ms, no stagger.

Serves PH-C2, PH-W7.

### /settings/views

**Job.** Prove who opened a customer's record or file.

**First thing to see.** The list; with a customer chosen, that customer's sentence.

Wrong before:

- Four large filters come before the first row.
- The retention form hangs under a list that grows.
- Never opened and filtered away read the same.

Change:

- .filter-bar with person, kind, from, through; the two dates share a line at 360px.
- A chosen customer is one line: Icon user, viewsCustomer, and viewsCustomerAll as the way out.
- DayList rows with an icon by kind: file, user, chat, download; programs get code, support gets shield. Rows stay .line.
- Unfiltered empty: new viewsEmpty ('Nobody has opened a record yet.' / 'لم يفتح أحد سجلًا بعد.') with icon eye. Filtered: viewsNone plus showEverything, which resets the URL.
- Keep becomes a .panel at the foot with id="keep", always visible; Page actions get a quiet link viewsKeep to it.

Motion:

- Rows fade in 160ms after a filter change.

Serves PH-W7, PH-C2.

### /settings/data

**Job.** Take a copy, limit how long things are kept, or close the business.

**First thing to see.** 'Take a copy'; while closing, the closing panel with Reopen.

Wrong before:

- Copying, keeping and closing have the same weight.
- The dates of closing (today, during, after) are a plain list although they are a real sequence.

Change:

- Three section.panel with Icon download, clock, lock. Copy keeps the only primary; dataKeepSave becomes quiet through Save; dataCloseNow stays danger.
- Draw the existing closing dl as three stops on a static thread with its real dates.
- The name field stays visible; question dialog and nameDiffers stay.
- dataClosing is the first panel, on --danger-wash, with one primary dataReopen.
- A deputy sees dataCloseOwner with Icon lock.

Motion:

- None beyond the page entry; a page that closes a business stays calm.

Serves PH-W7, PH-H8.

### /settings/alerts

**Job.** Decide who hears when something breaks.

**First thing to see.** What is wrong now, if anything; otherwise who takes the alerts.

Wrong before:

- An open trouble is one small word in a list of eight equal lines, with no way to its repair.

Change:

- Form in a .panel: contact, late toggle as is-switch, number unfolds under it, Save.
- Watched list stays one list: open troubles first with Icon alert, danger words and a link from the existing places table; the rest with Icon check. Do not add a second list.
- alertsNoMail as a notice with Icon mail above the contact field.
- TroublePrompts on Today get Icon alert and a chevron. CareBanner, MorningEmail and ChannelSteps are good; leave them.

Motion:

- The number field unfolds with the details motion.

Serves PH-H6a, PH-B07.

### /operator (frame of all console pages and refused state)

**Job.** Move between the console pages, and leave when this account may not be here.

**First thing to see.** The page title; when refused, the reason and the way back.

Wrong before:

- Six pages have no way between them except back to the first, and the links to them are the last thing on the longest page.
- The refused state is a red sentence on an empty page under a title the person may not see.
- No light or dark choice, and no page transition, because ConsoleFrame does not use Page.
- The new Save button throws 'No workspace is open' for an operator without a business.

Change:

- New ConsoleNav in ConsoleFrame, outside main, aria-label consolePages ('Pages of the console' / 'صفحات اللوحة'): operatorConsole steps, bizTitle building, opsPlans coins, pagesTitle globe, platformLook palette, examplesTitle check, thisDevice bell; aria-current and a sliding marker.
- From 1000px a sticky 14rem column and .console at 80rem. Below, one 44px button with the current page's name and aria-expanded that unfolds the links. Not a sideways strip (checkScreen refuses it at 360px) and not a details (specs count them).
- Remove the back prop and button and the six link sections at the end of /operator. Each nav name may be a link only once per page.
- Head: Wordmark, backToWork with Icon back, ThemeChoice as icons with its names kept, language, signOut with Icon leave.
- New prop denied: <Empty icon="lock" title={t.operatorDenied}> with backToWork when there is a business, else sign out; no nav.
- main renders <Page title note>; operatorHelp, bizHelp, opsPlansHelp, pagesHelp, platformLookHelp, examplesHelp, consoleDeviceHelp become the notes.
- save.tsx: use useSession() instead of useWorkspace().
- layout.tsx is right; leave it.

Motion:

- Nav marker slides in 200ms.
- Page entry as everywhere: head first, then blocks 30ms apart, once.

Serves PH-W1, PH-M11.

### /operator

**Job.** Know within five seconds whether the service is well, and whom to help.

**First thing to see.** 'Needs attention' when something is wrong, otherwise the health panel.

Wrong before:

- Seventeen sections in one column; 'Nothing has stopped' takes as much room as a broken backup.
- Message delay tables stand above businesses in trouble.
- Getting people back in is split into three parts between unrelated sections.

Change:

- Order: authenticator advice when needed; Health; attention; Clients; Closing beside Paused work from 1100px; sign-in help; Message delay and alert contact last.
- Health as one .panel: each p.health row gets check or alert with no text. Keep class, is-bad, order and exact words.
- Attention: a div.panel holding the existing sections ServiceTrouble, Attention, Stopped. Those with rows come first; an empty one is a single line with its heading, its 'nothing' sentence and Icon check.
- Clients: search from six businesses on over the loaded names; Status for a waiting or live grant; askAccess as details.is-action.
- newOwners, forgottenPasswords, lostAuthenticators as three .panel sections in a two-column grid with their exact headings.
- Group only with div, never with an outer section.

Motion:

- A solved row leaves in 180ms and neighbours close up; a new trouble fades in without a flash.
- The 15-second refresh keeps layout="position" and never clears an open form.

Serves PH-H6b, PH-H1, PH-W1.

### /operator/businesses

**Job.** Open a business for a client, and keep its limits right.

**First thing to see.** 'Create a business' when there is none, otherwise the list.

Wrong before:

- Creating is behind a bare 'Enter the details' chevron.
- The long form has no steps.
- Up to seven figures per client are equal text; a full limit is a small grey word.

Change:

- Create stays a details (the spec reads its open attribute) as is-action. Three numbered parts, all visible: business, plan, limits (bizStepLimits 'Limits' / 'الحدود').
- After creation the link stands above the list in .one-time, focused, with its hint.
- Search: Icon search with bizFind as placeholder and aria-label; no visible label. No match: bizNoMatch with showEverything.
- Row as .panel: name and Status from the existing standing words. Figures with a limit get a progress.meter, others only the number; bizFull with Icon alert.
- Actions in one row: bizNewLink while waiting, bizCaps, bizSuspend last as danger; bizRestore primary. Keep summary texts and named aria-labels.
- Empty: <Empty icon="building" title={t.clientsNone}> with the create fold already open.

Motion:

- Rows move to their new place while searching, 180ms.

Serves PH-A01, PH-W1, PH-B06.

### /operator/plans

**Job.** Record what clients agreed and paid, and see whether the service earns.

**First thing to see.** Money this month.

Wrong before:

- Eight stacked sections of equal weight with no way to jump.
- Plans, which rarely change, stand above clients, who change weekly.
- Renewal, history, payment and refund are folds within folds without icons.

Change:

- Four in-page links under the head, nav aria-label opsPlansParts ('Parts of this page' / 'أقسام هذه الصفحة'): Money, Plans, Clients, Costs. Anchors, not tabs, because specs fill the forms directly. Two by two on a phone.
- Order: Totals and Money, Accounts, Offers with HandPlans, Delivered, Costs, Income.
- Totals as .tile without lift; opsLate in danger only above zero. Money stays one row per currency, never added up.
- Client row: Status paid, open, late or ended; handRenew stands out when the period ends within 30 days; handHistory with Icon history, payRecord coins, payRefund undo.
- Costs form stays visible, four fields on one line on wide screens.

Motion:

- Smooth scroll to a part, only without reduced motion.

Serves PH-W9, PH-B06.

### /operator/pages

**Job.** Fill in the company facts and put the legal pages up.

**First thing to see.** What is still missing, then 'Save and show the pages'.

Wrong before:

- Fourteen language fields in one run without progress.
- The missing facts are plain text, far from their fields.
- The save buttons are only at the very end.

Change:

- Status line: shown or hidden, and new pagesFilled ('{done} of {all} facts are filled in.' / 'اكتمل {done} من {all} من البيانات.') from the list that makes #pages-missing.
- Each missing name becomes a button that focuses its field; the li text stays the name alone.
- Three groups: company, contacts, data. English and Arabic side by side from 720px, each with its own dir; fieldset legends stay.
- .save-bar: pagesShow primary, saveDraft quiet, pagesHide as danger text only while shown.
- .page-split: the three previews beside the form from 1100px, still details with .legal-preview.
- Meta addresses as rows with code and CopyButton.

Motion:

- A finished fact leaves the missing list in 180ms.

Serves PH-W5, PH-W7.

### /operator/look

**Job.** Give the service its name, colour and logo.

**First thing to see.** The live preview.

Wrong before:

- The live preview is good but stands in the form's flow, away from the colour field on a phone.
- The logo control is a bare file field.

Change:

- .page-split: form at the start, light and dark Preview sticky at the end, above the form on a phone.
- Colour: 44px swatch with its hex text, standardColour quiet; colourAdjusted under the preview.
- Logo: dashed drop area around the same file input and label, Icon upload, the current logo on a light and a dark square.
- platformSave through Save.

Motion:

- Preview colours cross-fade in 160ms.

Serves PH-W5.

### /operator/examples

**Job.** Confirm the right answer for each example, one after the other.

**First thing to see.** The one example on the card.

Wrong before:

- One card at a time is the right form and stays.
- Progress is weak, and after confirming it is not clear that a new example came.

Change:

- progress.meter with the written count, examplesLeft as is-switch beside it.
- After confirming, focus goes to the new card's heading. Customer bubbles at the start, business at the end, as in the inbox.
- Choices as 44px label rows; exampleConfirm primary at the foot of the card.
- Finished: <Empty icon="check" title={t.examplesFinished}>, with a link to accuracy only when the person has a business.

Motion:

- The card leaves 12px towards the end edge while the next one enters, 200ms.

Serves PH-Q3, PH-B01.

### /operator/device

**Job.** Turn on trouble notices for this device without working in a business.

**First thing to see.** The turn-on button of the device area.

Wrong before:

- The content belongs to the device area. Only the frame is in scope here, and it lacks navigation.

Change:

- The console frame gives it the nav and the note consoleDeviceHelp. Nothing else.

Motion:

- Page entry only.

Serves PH-M6, PH-M7.

## Today, tasks, shifts, cases, comments

### /today

**Job.** See who needs me now and answer them.

**First thing to see.** The next person to answer (.next-up), the only dark panel on the page.

Wrong before:

- Up to about 15 prompts in two different looks stack above the work, so on a bad day the next customer is below the fold.
- Ten queue counts have the same weight: a zero is as loud as an overdue reply.
- For you, escalations and reminders are three separate alert lists.
- The lower left half is empty while the right column is long.
- The note under the title repeats the business name already shown in the rail.
- The waiting time on the next person does not move by itself.

Change:

- Today: split prompts into two tiers. Above the work, one section.panel.prompts (heading promptsStop) with hairline rows for Removals, TroublePrompts, the reader's own forgotten shift and PlanPrompt; show at most three, the rest in one details (promptsMore). Render nothing when empty.
- Today side column, last block (heading promptsLater): InvitedTo, LinkNotices, SupportPrompt, BroadcastPrompt, team shifts to decide, CostPrompts, SetupPrompt.
- Each prompt component returns rows instead of its own panel and keeps its h2, links, buttons, .steps list and .setup-prompt class. Export a small 'is there anything' hook from each so the wrapper can count.
- SetupPrompt: draw its existing done/total as a short thread, real data only.
- NextUp: keep exactly one link; add channel name and reason tags from row.why (export reasonLabels from the inbox row), a clock svg before .wait, and useEachMinute(). Replace the literals #1c1438 and #ffc65c with tokens.
- Layout: row 1 NextUp beside For you and alerts (NextUp full width when the side is empty); row 2 Also waiting as a panel; row 3 Work to do as one full-width panel.
- Work to do in three labelled groups inside one panel (3 columns from 1100px): Replies, Follow-ups, Money and problems. It stays a list of links with icon, words and count, not stat cards. Zero muted, above zero strong, late in danger with alert icon and the existing words.
- Merge escalationAlerts and reminderAlerts into one side panel, keeping their rows, words and links.
- CaughtUp: finished thread drawn once; the button goes to /tasks (goToTasks) when overdue or due follow-ups exist, otherwise to the inbox.
- Page note becomes the local date in the business zone (finance keeps financeToday). Availability gets a chip with icon beside the same words and button.
- Loading uses Skeleton; the error state gets the alert icon with the same words and Try again. NewNotice is already good: add only the bell icon.

Motion:

- Next person: old leaves, new enters from 12px below in 160ms, keyed by row.key.
- Counts roll through Rolling.
- A read notice fades and the list closes up.
- Head first, then blocks 30ms apart.

Serves 1.10, 3.02, PH-M14, PH-S9, PH-H6a, PH-D8.

### /tasks (and follow-ups in chats, deals and customers)

**Job.** Clear the follow-ups I promised, most overdue first.

**First thing to see.** The first overdue row.

Wrong before:

- Completing a follow-up, the reason to open the page, hides behind a chevron.
- An empty day is one grey line on a blank page.
- Moving a promise means leaving the list and finding it again in the chat.
- Later is a flat list; the day is only in small text.
- In a chat, Complete, Reschedule and Cancel are three equal chevrons on three lines.

Change:

- TaskDone: keep details/summary and words; draw the summary as a 44px button with a check icon. Inside, the optional note, then the four outcomes as a 2x2 grid of icon buttons that still submit at once.
- Work list: add Reschedule beside Complete, using the reschedule form extracted from TaskSteps as MoveTask. It posts the existing followup action with task=row.key, note=row.detail, due and reason, without assignedTo. Checked in src/inbox.ts: detail is the full note for the three task queues. No server change.
- From 1100px: Overdue and Today in the main column, Later in a side column grouped by day with h3. One column below that. Region names stay.
- Row: customer (the only link), note under it, due chip with clock (danger plus words when late), owner or Nobody. Rows sit on a vertical thread.
- Page note tasksNote. Empty with title tasksNoneTitle, text tasksNone and Open the inbox. Hide a list that is empty while others are not. Skeleton for loading, alert icon for the error.
- TaskSteps: use the shared action row, one open at a time: Complete primary, Reschedule quiet, Cancel as plain text.
- TaskForm, WhenFields and FollowupFields keep native selects; when and who side by side from 480px.
- Do not add a client-side 'mine' filter: lists are paged, so it would hide work.

Motion:

- An outcome draws a tick, then the row fades in 160ms and the rest close up with layout position.
- A rescheduled row fades out of one list and into the other.

Serves 3.01, 3.02, PH-D8, PH-M13, PH-M14, PH-B03.

### /shift

**Job.** Start, pause and end my shift, and see that my hours are right.

**First thing to see.** The Now panel with the time worked, the one dark panel here.

Wrong before:

- The running time and the shift buttons look like any other panel.
- Each day shows four equal figures although Worked is the one that matters, and nothing shows when the breaks were.
- Taking a break and ending the shift look alike and stand together.
- The correction form is a panel inside a panel, and typed times have nothing to be compared with by eye.

Change:

- Now: --rail panel with state chip and h2, large tabular worked time, a DayLine of the current shift, then Taps. Start and Return (play) are the one primary; Break (pause) is quiet; End (stop) is quiet at the far end and still acts at once.
- New DayLine: the shift as a thread, solid while working, a gap per break, an open ring while running, a dashed end when no end is recorded. Data from summary.startedAt, endedAt and breaks. aria-hidden; the words stay.
- OneShift: one panel per day with date, large Worked, DayLine, then Breaks, Disconnected and Active smaller in the same dl.tally. Log icons are svg inside the first span.
- From 1100px, FiguresHelp and the still-folded shiftWhat go to a side column.
- AskCorrection: sunken area in the day's panel; a live DayLine of the typed times over the recorded one once both times are valid; focus returns to the button on cancel.
- Compared: two DayLines on one scale (Recorded, Requested) above the same dl.facts.
- Shifts off and no permission: Page plus Empty with the same words; settings link for the owner only.
- ShiftStrip and the tabs are already good; add only a state icon to the strip.
- shift-is-good uses --good instead of --brand.

Motion:

- Digits of the worked time roll.
- A state change swaps chip, heading and primary button in 140 to 160ms.
- The line grows once with scaleX on opening; no loop.

Serves PH-S1, PH-S2, PH-S3, PH-S4, PH-S8.

### /shift/team

**Job.** Decide corrections and see who was here when.

**First thing to see.** Corrections to decide; when there are none, the day of the team.

Wrong before:

- A decision means comparing two lines of times in the head.
- Eight columns of figures do not answer whether the team was covered at a given hour.
- Changing the day needs the date picker every time.
- A good state is drawn in the brand colour.

Change:

- Decide: person with avatar, Compared with two lines, their reason, the always visible decision reason, Approve (check, primary) and Refuse (close, quiet).
- New panel shiftWhoWhen above the table: one row per person with a DayLine on a shared axis from the first start to the last end (now on today) and hour marks. aria-hidden, the table is its text version. Name above the line at 360px. Not shown when nobody started a shift.
- Day toolbar: Earlier, date input, Later (disabled on today), Today, with Export at the end. Same day query. Visible text only: no new aria-label may contain 'day' or 'اليوم'.
- Table: avatar beside the name, state as a chip with icon and the same word, Worked strong. Columns unchanged because the exported file matches them.
- Shifts left open: one panel whose rows link to the person.
- Nobody: Empty with shiftNobody; Skeleton for loading; alert icon for the error.

Motion:

- Changing the day fades the lines in 160ms.
- A decided correction draws a tick and leaves.

Serves PH-S3, PH-S4, PH-S8, PH-W3, PH-R1, PH-R11.

### /shift/team/[person]

**Job.** Check the hours of one person.

**First thing to see.** The newest day.

Wrong before:

- There is no way back except the tab.
- An unknown person gives one bare line.

Change:

- PersonShifts: back link shiftTeamBack with the back icon above the title.
- Use the same day panels and DayLine as /shift.
- Unknown person: Empty with the existing missing words and the back link.

Motion:

- Same as /shift; nothing extra.

Serves PH-S3, PH-S8.

### /inbox/[id] (presence only)

**Job.** Avoid two people answering the same customer.

**First thing to see.** None of its own: a warning beside the reply box.

Wrong before:

- The warning that somebody is writing relies on a 3px coloured stripe.
- Who else is here is plain text that is easy to miss.

Change:

- AlsoHere: up to three small initials before the same sentence.
- WhoIsWriting: remove the stripe; signal wash, edit icon, same words and role.

Motion:

- Enter and leave with a 160ms fade. No looping dots.


### /cases (and Cases in a chat and on a customer)

**Job.** Solve the problem a customer waits on, latest first.

**First thing to see.** The first overdue case.

Wrong before:

- Bug: CaseCard works out late with Date.now(), so a computer with a wrong clock marks cases wrongly.
- The due time, which orders the page, is small grey text in a line of four facts.
- Update, Close and History are equal chevrons stacked under each other.
- The update form opens with five fields although most updates are one sentence.
- Empty views are one grey line on a blank page.

Change:

- CaseCard: use serverNow() from now.ts instead of Date.now().
- Listed card: person link first, category as h2, status chip and due chip with clock (danger plus the words when late) at the end side, last note in full strength, owner and order in one muted line. From 720px facts and actions stand at the end side.
- Shared action row, one open at a time: Close the case (primary, check), Update the case (quiet, edit), History (quiet, history). Closed cases: Reopen and History.
- UpdateForm: note first, then status, category, owner and due in a two-column .fields. It still sends only what changed.
- Segmented for the three views with the same words and URL state. Count only on For me from snapshot.cases.count, outside the button's accessible name.
- Empty: casesMineNone and casesOpenNone with Open the inbox; casesClosedNone without an action.
- In a chat or on a customer: held notice with lock icon on signal wash, Open a case as a button with plus, history on a vertical thread.

Motion:

- Closing draws a tick, then the card fades out through the existing AnimatePresence.
- The view marker slides.

Serves PH-D11, PH-AI11.

### /comments

**Job.** Find the person under a post or advert who has waited longest for an answer.

**First thing to see.** The oldest unanswered comment in the list.

Wrong before:

- Three stacked selects take about 240px before the first comment.
- A row shows platform and campaign before what the person wrote.
- Filtered to nothing speaks of a conversation and a search and offers no way out.
- The large right pane holds one line.

Change:

- View becomes Segmented (To answer, Mine, All comments), with the count on To answer from snapshot.comments.waiting.
- Platform and Where stay native selects, side by side in one compact row.
- Row: person and time, then the comment in ink on two lines, then platform, place and campaign muted. In To answer, row.at is when the wait began (checked in src/comments.ts), so show waitingFor with a clock; in the other views it is the last activity, so keep the date.
- Selected row uses brand wash instead of the inset stripe, together with Inbox.
- Filtered to nothing: new words commentsNoMatch and button commentsClear that resets platform and place but not the view.
- Empty with commentsNone, or commentsNoneYet with a link to /settings/comments for owner and manager only.
- Right pane: Empty with comments icon, commentsChoose and commentsHelp, without a dashed frame. Skeleton with label queueLoading.

Motion:

- Rows already reorder in place.
- The view marker slides.
- An answered row fades from To answer.

Serves PH-B04.

### /comments/[id]

**Job.** Answer this person, in public or in private.

**First thing to see.** Their comment together with the answer box.

Wrong before:

- Public and private look the same until read, and a mistake is public.
- Head, subject and facts take three lines before the comment.
- Hide, Delete and Forget are plain words of equal weight.

Change:

- Head: person, one-line .thread-subject with an open-icon link to the post, Take over, Mark as answered with check.
- Comment: Answer this (reply), Hide (eye) and open on Meta (open) as quiet icon and word buttons; Delete (danger, trash) and Forget stay folded under More details. The comment being answered gets a brand hairline ring.
- Entry: the same 'kind: state' words with an icon (clock, check, alert); stuck entries on danger wash.
- Answer: the two radios become two choice boxes on one row, globe for public and lock for private, each with its hint. Private uses brand wash, never the dashed saffron of a staff note. The send button carries the matching icon and uses Save.
- Suggest a reply gets the draft icon; Ctrl+Enter and stored drafts stay as they are.
- Access off, token, gone and missing permission: one notice above the box with icon, words and the existing link.
- Missing, failed and loading use Empty, alert and Skeleton.

Motion:

- A new answer enters from 12px below in 160ms.
- Hiding dims the comment and says so in words.
- A sent state draws its tick.

Serves PH-B04.

## Customers, sales, targets

### /customers

**Job.** Find one person fast, or see who wrote last.

**First thing to see.** The list of people, grouped by day.

Wrong before:

- A 90 character label sits above the search box; Export and Filter are bare chevrons.
- One flat list with a full date on every row and no grouping.
- The 'Possibly the same person' suggestions are as quiet as a filter.
- Each new search blanks the list, because useList has no rows for a new path.
- Empty and no-match are one grey line without an action.

Change:

- Replace .fields and the two details with the shared toolbar: SearchBox (sr-only label t.searchCustomers, placeholder 'Search customers' / 'ابحث عن عميل'), LabelFilter, Filters summary (exact text t.customersNarrow, only when the business has fields), Export summary at the end (exact text t.fileExport).
- Chips for the chosen label and each customer field, with accessible name 'Remove filter: {name}' / 'إزالة الفلتر: {name}'; t.customersShowAll ends the chips.
- SamePeople: keep the summary text and '(n+)', draw it as one --signal-wash bar with .sign.is-signal and Icon join above the list. Open rows show both names with initials, the reason and the Compare link with its present name. Not rendered when there is nothing.
- List in one .panel, one section with h2 and ul.lines per day of row.at (already sorted by the server). No day headings while there is search text.
- Row as one link of at least 64px: avatar; name; phone and labels; channel names; clock time for today, otherwise the date, full date in time[title]; chevron. Phone width uses two text lines.
- Keep the last rows on screen with aria-busy and a 2px progress bar while a new search loads. Do not fade the text, axe measures contrast then.
- States: Skeleton on first load; Empty icon customers (connect a channel for whoever may, else t.openInbox); no match Empty icon search with clear; alert with t.retry while rows stay; finance SalesOnly drawn with Empty and a link to Sales; support visitor unchanged; Show more centred at the foot.

Motion:

- First eight rows enter once with a 30ms stagger, opacity and 8px.
- Chevron moves 4px on hover, 120ms.
- Chips enter in 140ms and leave in 120ms, neighbours move with layout.
- Existing travel of avatar and name into the record, and existing row reorder, stay.

Serves PH-D1, PH-D4, PH-D6, PH-R10, PH-B05b.

### /customers/[id]

**Job.** Know who this is and what already happened, then act.

**First thing to see.** The history thread; the primary action is Open conversation in the head.

Wrong before:

- Nine sections of equal weight run about 1600px down the right while the left column holds one event.
- No visible way to reply near the name; the conversations are far down.
- The red Remove this customer button stands at the level of everyday actions.
- Consent reads the same for yes, no and unknown.
- Phone and email are plain text next to folded forms.

Change:

- Head .panel.record-head: 64px avatar, h1 name, facts that exist with icons (phone, email, local time, country), ContactLabels, primary link t.openConversation to /inbox/<conversations[0].id> with class 'button primary' (not .line), quiet 'Add follow-up' that opens the existing t.taskForCustomer summary and focuses its first field. On a phone the primary action sits in a bar above the tab bar.
- From 1000px two columns: 1.6fr offers then history; 1fr details, next steps, conversations, consent, more. One column below that.
- Offers: one .panel, deals split by hairlines, amount at the end, ThreadLine below; not rendered when there is none.
- History: .panel grouped by day, an icon per kind (chat, draft, card, key, undo, box, close) on the thread, amount at the end. Empty with t.noHistory and Open conversation when there is one.
- Details (contact.tsx, also shown beside the chat): Edit details stays in the head of region t.profile; empty facts are left out while reading; editing in place in two columns from 560px with sticky Save and Cancel; the conflict message and typed values stay. Phone and email rows with icon, copy, Verified with shield, Remove as trash icon button with its full name; add phone and add email summaries drawn as plus tools.
- Next steps: regions t.cases and t.otherTasks in one panel, split by a hairline.
- Consent: per chat three rows with icon and the exact present words: check on good-wash, close on danger-wash, minus plain. Recording answers stays folded.
- More about this record: linked accounts, how they found us, same person, and for the owner the views link. SamePerson moves to the top of the right column while it holds an open suggestion.
- Remove this customer goes last after a hairline, with one sentence and a quiet button in danger text. The dialog is unchanged.
- States: Skeleton head and two panels; error with and without a stored copy; unavailable as Empty with a link to Customers; erased with lock icon, t.forgotten and sales figures only; redirect of a joined record unchanged; support visitor without the actions hidden today.

Motion:

- Avatar and name travel from the list (exists).
- The history thread draws once, 480ms.
- A live event enters with opacity and 8px, 200ms.
- Details unfold in 200ms with the chevron turn; Save shows working, then the drawn tick.
- A copied phone turns its icon into a drawn tick for 1.1s.

Serves PH-M8, PH-D1, PH-D2, PH-D4, PH-D6, PH-W7.

### /customers/[id]/compare/[other]

**Job.** Decide safely whether two records are one person.

**First thing to see.** The facts that disagree.

Wrong before:

- Conflicts, equal facts and counts share one table at one weight.
- The buttons are below everything, and nothing says how many choices are left.
- The reasons for the suggestion are a loose list.

Change:

- Head: two people face each other with avatar, name and newest contact, joined by a short thread; the whySuggested sentences below with phone, mail or link icon.
- Keep the one form.two-sides table, split into two tbody groups: 'Choose what to keep' / 'اختر ما تريد الاحتفاظ به' with the radio rows, then 'Everything else is kept' / 'يبقى كل ما عدا ذلك'.
- Radio cells become full-cell labels of at least 44px; the chosen cell gets --brand-wash, a 1px brand border and a check. Nothing is chosen beforehand.
- Sticky foot bar: t.mergeMeans, '{n} left to choose' / 'بقي اختيار {n}' counted from the form, primary Merge, quiet Not the same person. Merge stays enabled so the browser points to the missing choice.
- Phone: each conflict is a block with two choices side by side.
- States: Skeleton; compareGone as Empty with backToCustomer; recordError with retry; undo after joining stays.

Motion:

- Chosen check draws in 160ms.
- After Merge the leaving avatar moves onto the staying one in 240ms, then the record opens; reduced motion opens it directly.

Serves PH-D1, PH-D6.

### /sales

**Job.** See the money on its way and pick the deal to move next.

**First thing to see.** The money thread.

Wrong before:

- Three underlined links stand where the actions belong.
- Payments to review is an ordinary link until something waits, then gets a banned 6px stripe.
- Rows do not say at a glance what to do next.
- Seven filters hide behind one chevron with no sign of which are in force.
- Empty money and empty deals are grey lines.

Change:

- Head actions as quiet buttons with icons: t.targetsLink (target), t.resMine or t.resTitle (chart), t.filesTitle (download). Same names and permissions.
- MoneyThread in one .panel: drawn thread and the three existing .money-steps in the same order, received at 1.75rem and the others at 1.25rem, counts in words. Empty icon coins with t.noMoney and Open the inbox.
- ToReview and OwnersWaiting as .panel.is-link side by side with .sign, the real count and an arrow while something waits; ToReview then has .sign.is-signal. With nothing waiting it is a quiet link in the head. Always exactly one a[href='/sales/review'].
- Toolbar: SearchBox (label t.searchDeals, finance t.searchOrders; placeholder 'Search sales' / 'ابحث في المبيعات'), Segmented List and Board, Filters summary (text t.dealFilters plus count), Export. A chip per URL filter; t.clearChoices ends the chips.
- The seven fields in three groups: who and what; where it stands; when. Two columns from 560px.
- Rows in one panel: name and Stage; customer, owner, date; next follow-up with clock; amount at the end; late access with alert and words; no owner says t.nobody. Icons stand in their own column outside strong and .small.
- States: Skeleton; none yet Empty with Open the inbox; no match Empty with clear; retry; finance without customer names or chat links; support visitor as now.

Motion:

- The thread draws once on arrival, 700ms, never on a refetch.
- Digits roll when a figure changes while the page is open.
- The Segmented marker slides 200ms; list to board shares layoutId for the first 12 deals, otherwise a 160ms fade.

Serves PH-D2, PH-D3, PH-D10, PH-R10, PH-B05b, PH-B05c.

### /sales?view=board

**Job.** Move a deal one step without opening it.

**First thing to see.** The lanes, with the first open stage first.

Wrong before:

- Always four columns, so a fifth stage starts a second row at any width.
- Every card shows a text button and a select that weigh more than the deal.
- Empty lanes are blank and lane names do not stand out.

Change:

- Columns repeat(auto-fit, minmax(min(14rem, 100%), 1fr)). No sideways scroller: it would cut off a card dragged to the fixed tray, and checkScreen refuses it at 360px.
- Lane head: name and the real count from overview.placed. No sum, because the server sends none and the cards are capped at 30 per lane.
- Card: name, customer, amount, next step with clock, owner initials. Foot row under a hairline: the native select as a small quiet control and Leave out as an icon button (minus) with the same aria-label, both 44px. Count again and the left-out words stay visible text.
- Empty lane: 'Nothing here' / 'لا شيء هنا' at 44px, still a drop target.
- Tray and dialogs keep their behaviour; the dialogs use Save.
- Phone: lanes stacked with a stage jump row on top; moving is by select.

Motion:

- Lifted card 1.03 with --lift (already done), existing settle.
- A lane that can take the card washes in 140ms; the tray place lifts 4px.
- The lane count rolls; a confirmed stage draws the thread on that card once.

Serves PH-D2, PH-D3, PH-D12, PH-R7.

### /sales/review

**Job.** Say yes or no to each payment that waits.

**First thing to see.** The amount and proof of the first waiting payment.

Wrong before:

- The answer to a claim is folded behind a bare chevron.
- The picture the customer sent is only a text link.
- Amount, order and person share one sentence.
- Three kinds of work look the same; empty is one sentence on a blank page.

Change:

- Head: jump links with the real count per group, only above zero; page action t.compareSite with refresh icon and the last compared time.
- Entry in two columns from 700px: amount at 1.75rem, order number with copy, customer or owner, who said so and when; proof at the end. In ProofLink show a 96px lazy thumbnail for image/* from the existing address(file.id), alt empty, link text kept; other files or a failed picture show the file icon.
- t.claimFound and t.claimNotFound stay summaries: the first drawn as primary button with check, the second quiet with close. Give both details the same name so opening one closes the other (ReasonForm takes an optional name prop). The form opens full width below.
- Recorded by hand keeps its visible primary Confirm with an icon; Refuse becomes a quiet summary.
- Website reports: one line with alert sign on what is wrong, then the actions; DealPicker uses SearchBox.
- States: Empty icon check with t.nothingToReview, compare button and last time; t.denied with lock; Skeleton; retry.

Motion:

- After a yes the thread runs once and the amount counts up, up to 900ms, then the card leaves. This is the one celebration of the area.
- After a no the card leaves in 160ms. Remaining cards move with layout in 200ms.
- If focus was inside, it goes to the first action of the next card.

Serves PH-D10, PH-D12, PH-W4.

### /sales/owners (and the owner request inside an order)

**Job.** Approve or refuse that a sale moves to another person.

**First thing to see.** From whom to whom.

Wrong before:

- The move is told in a sentence, with approve and refuse close in weight.
- Empty is one line on a blank page.

Change:

- Card: two people with initials joined by a short thread with an arrow; order and amount; the reason in words with who asked and when.
- Primary t.ownerApprove with check; refuse stays a quiet summary.
- States: Empty icon users with a link back to Sales; Skeleton; denied with lock; retry.
- order-owner.tsx stays folded in the order as second-level work; draw its history as rows From, To, date.

Motion:

- On approval the first avatar moves onto the end of the thread in 240ms, then the card leaves.

Serves PH-R8.

### /sales/targets

**Job.** See how far the period is, for me or for the team.

**First thing to see.** The share of the target reached.

Wrong before:

- Switch, buttons, dates and Export take four rows.
- Seven equal columns; 'Not set' repeats without a way to set a target.
- An agent sees a plain list.

Change:

- One period bar with Export: Segmented, back and forward icon buttons with aria-label t.targetBack and t.targetOn, dates, t.targetNow. Link t.targetsSet as quiet button for those who have it.
- Leader: .tiles from the server's own Everyone row (sales, net revenue, reached, still to go). t.targetNotSet where the server says so; never work out a share.
- Team table in a panel: avatar beside the name, reached cell with its words and a 4px aria-hidden bar. Cell order and texts unchanged. Teams as a second table.
- Agent: tiles in place of the list, reached first with a wide bar; keep the visible text '{t.targetDeals}: {share}' and t.targetsOwnHelp.
- Commission panel: line, state, amount, total last; closing the month still asks first. How this is counted stays folded and last.
- States: no target yet Empty icon target with Set targets for those who may; Skeleton; retry; support visitor denied as now.

Motion:

- Bars grow once with scaleX from the start side, 240ms, 30ms stagger, mirrored in Arabic.
- Figures roll and the dates slide 8px in the direction of travel, 160ms.

Serves PH-R3, PH-R4, PH-R6, PH-R9, PH-R10.

### /settings/targets

**Job.** Set or remove a target or a commission rule.

**First thing to see.** The targets in force.

Wrong before:

- Two long open forms stand before what is already set.
- All fields have full width and equal weight.

Change:

- Two panels, Targets and Commission, side by side from 1100px; in each the rules in force first, the form below a hairline.
- Form in two columns from 560px with short fields for short values; Save with working and tick.
- Row: person or team icon, name, period, figures, from date, Remove as trash icon button with its full accessible name.
- Keep the forms open: the specs focus the save button without unfolding.
- States: no target yet Empty with one sentence and no button; denied; Skeleton; retry.

Motion:

- A saved rule enters at the top of its list in 200ms; a removed one leaves in 160ms.

Serves PH-R6, PH-R9, PH-W2, PH-W4.

### /overview/results

**Job.** Compare how people worked and sold in one period.

**First thing to see.** The team table.

Wrong before:

- The period controls repeat the four-row block of the targets page.
- Work and sales columns run together without a break.

Change:

- The shared period bar and Export in one row under the report tabs; own dates open two fields inline with the error beside them.
- Table in a panel; avatar beside the linked name with aria-hidden initials; a hairline before the first sales column; reached cell with the bar; Everyone last in bold.
- States keep their sentences: no shift, own dates without target, denied for finance, failed with t.retry, loading Skeleton.

Motion:

- Rows reorder with layout and figures roll when the period changes.

Serves PH-R3, PH-R4, PH-R6, PH-R10.

### /overview/results/[person]

**Job.** Read the period of one person; an agent reads their own.

**First thing to see.** The share of target reached, else sales.

Wrong before:

- Every figure has the same weight, and nothing shows which figures open a list.

Change:

- Keep .tally > div with dt and dd; draw Sales, Replies and Attendance as panels and the first figure of each at 1.75rem.
- A figure with a list behind it shows an arrow on hover and focus.
- Quality stays hidden from the agent as now.
- States: gone or not allowed, no shift, no target, Skeleton, retry.

Motion:

- Figures roll on a new period; the arrow moves 4px in 120ms.

Serves PH-R4, PH-R6.

### /overview/results/list

**Job.** See the orders or conversations behind one figure.

**First thing to see.** The total, then its rows.

Wrong before:

- Facts, total and rows share one weight; an empty result is one line.

Change:

- Back link t.recBack; head with figure, person, period and channel as facts with icons; t.recTotal at 1.75rem; rows in one panel.
- Empty with the present sentence and the back link as action, also when the page is opened without a figure.
- Skeleton and retry states.

Motion:

- Rows enter once with a 30ms stagger, the first eight.

Serves PH-R3.

### /overview/results/saved

**Job.** See what changed since a day or shift was saved.

**First thing to see.** The changed figures.

Wrong before:

- The first view is an empty date box and a grey line.
- Changed and unchanged rows look the same.

Change:

- Day field with back and forward icon buttons ('Day before' / 'اليوم السابق', 'Day after' / 'اليوم التالي'); channel select beside it.
- Changed rows get an up or down icon and the signed number, with no judging colour; unchanged rows stay in muted text and are not folded.
- Shift rows: name, times, chevron; the details nesting and order stay.
- Empty icon calendar before a day is chosen, and a separate sentence for a day that was not saved.

Motion:

- Details unfold in 200ms; the tables cross-fade in 160ms when the day changes.

Serves PH-R3, PH-R4.

### /settings/fields (import from a file)

**Job.** Fill in customer fields from a file without surprises.

**First thing to see.** The current step.

Wrong before:

- File choice, problems, preview and saving stand below each other without a sense of order.

Change:

- Three real steps in one panel: choose a file, check, save.
- A dashed target of 7rem takes a dropped file and holds the existing input with its label.
- Check: tiles only from the server's answer (rows, changes, problems), problems first, preview as blocks on a phone.
- Save with the exact number in its text as now; a refused file says why beside the file.

Motion:

- Step change 200ms, opacity and 8px.

Serves PH-D4, PH-W5.

### No own route: words.tsx, by-hand.tsx, Sales block on Today

**Job.** Parts shown inside screens that other plans own.

**First thing to see.** None of its own; it must not compete with the host screen.

Wrong before:

- words.tsx is used in the inbox and quality review, by-hand.tsx in the operator's plans.
- The Sales block on Today is good as content but lies loose on the page.

Change:

- words.tsx: mic icon and correction in place; the inbox plan decides.
- by-hand.tsx: the operator plan decides.
- sales.tsx: one panel with the money thread, the five newest paid orders and the link to Sales; the Today plan decides its place.

Motion:

- No motion of its own beyond the shared details unfold.

