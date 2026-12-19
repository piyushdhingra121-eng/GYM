# Alpha Elite: gym & studio management

A staff dashboard for a gym or studio. It is a **website** only (there is no app to install): it works in
any desktop or phone browser, and the layout adapts to small screens. It is an original product inspired by
modern gym-management tools. The app's name is set in `backend/src/types.ts` (`BRAND`). Internal names such as the
database file `repwise.db` keep their original name on purpose, so existing data keeps working.

## What's in it

| You asked for | Where it is |
| --- | --- |
| Basics: members, plans, profile | **Members** list, profile, add / edit / remove member (see "Adding and removing members") |
| With pics | Member photos: take a photo on a phone camera or upload one |
| Active members | **Active** (plans running for more than another week) |
| Weekly expires | **Weekly expires** (plans ending in the next 7 days, soonest first) |
| Follow-ups | **Follow-ups**: due now / upcoming / done, snooze, outcomes, suggested follow-ups |
| Expired | **Expired**, with filters: last 30 days, 1–3 months, older |
| Revenue by month | **Revenue** page and dashboard chart (new vs renewals, monthly table, CSV export) |
| Memberships edit option | **Plans** page (add/edit/archive plans) and, on each member, Renew / Edit / Freeze / Cancel |
| Connected through WhatsApp or number | Green **WhatsApp** and **Call** buttons on every member row and profile |
| Automatic text 7 days before fees are due | **Reminders** page (needs a messaging account, see below) |
| An email to you (and/or the member) when someone joins, renews or cancels | **Settings → Automatic emails** (needs a mail account, see "Automatic emails" below) |
| Connect the fingerprint attendance machine to the database | **Check-ins** page, a "Gym visits" card on every member, and the small `machine-bridge` program that copies the machine's check-ins into the database (see "Fingerprint machine (check-ins)" below) |
| The fingerprint machine stops members whose plan has expired, with a choice to let one person in anyway | **Settings → Fingerprint machine** (the switch, off until you turn it on), a **Fingerprint entry** card on every member (**Let them in anyway**), and the same `machine-bridge` program (see "Stopping expired members at the machine" below) |
| Select several people and add them to a WhatsApp group | Tick-boxes on the **Members** list, plus the **Groups** page, where every member gets a **Send link** button that turns into **✓ Sent** (how it works, and what WhatsApp doesn't allow, is explained below) |
| Find a member by full name, phone number or member ID | The search box above every members list, in **Groups** and in **Add follow-up** (see "Searching for members") |

Also: enquiries (leads) with "Make member", dashboard, team accounts (owner / manager / front desk),
editable WhatsApp message templates, CSV exports, light/dark theme.

### Getting around: the three-dot menu

Every staff page has a bar along the top with **one button at its right end (three dots)**, on phones and on computers
alike, like the menu button of a browser. Tap it and the menu slides in from the right: Home, Members, Check-ins, Active,
Weekly expires, Follow-ups, Expired, Enquiries, Groups and, for owners and managers, Revenue, Plans, Reminders and Settings,
then **Sign out**. A red dot on the button means some members' plans end this week or some follow-ups are due (the
numbers are next to those names in the menu). The menu is part of the page already (it is only slid out of sight), so
it opens without waiting for the server. Esc, the **X**, or a tap beside the menu closes it; so does choosing a page.
There is no bar along the bottom of the screen any more, and no permanent side menu on computers.

When you tap a page in the menu (or a link or a tab anywhere), the screen answers at once: the menu closes and a thin
line runs along the top edge. If the information takes more than a moment to arrive from the database, a grey outline
of a page covers the old one until it does, so a tap is never followed by silence. The outline is drawn by
`frontend/src/components/skeleton.tsx`; `frontend/src/components/nav.tsx` shows it after a tap and
`frontend/src/app/staff/loading.tsx` shows it for pages that are fetched ahead of time.

### Adding and removing members

- **Add:** the **Add member** button (top right of **Members**, and on the dashboard) opens a form with a photo (take one
  with the phone camera or upload one), contact details, and, if you like, their first plan and the payment received.
  Everyone on the team can add members.
- **Remove:** only the owner and managers can. Front-desk accounts don't see the button, and the server refuses the request
  even if someone forges it. Open the member, scroll to the last card, **Remove member**. A confirmation lists exactly
  what will be deleted (their plans, payments, follow-ups, notes and call/WhatsApp entries, texts on record, places in
  groups, photo, check-ins from the fingerprint machine) and warns you when their plan is still running or when payments
  will disappear from **Revenue**. Removing a member does not remove the person from the fingerprint machine: remove them there too.
  Removing is permanent (there is no undo) and all-or-nothing: if anything fails, nothing is deleted.
  The groups themselves stay, and an enquiry that became this member stays in **Enquiries** as "joined", no longer linked.
- Removing is meant for members added by mistake or entered twice. Someone who simply stopped coming should stay: their
  history keeps the revenue numbers right, and they already show under **Expired**. If you want a copy of the money
  records before removing someone, download the CSV files first (`/api/export/payments` and `/api/export/members`).

### Searching for members

One search is used everywhere: the box above the **Members**, **Active**, **Weekly expires**, **Expired**, **Frozen** and
**No plan** lists, the two search boxes on a group's page (**Add members** and **Search in this group**), and the member
chooser in **Add follow-up**. The rules are in `backend/src/member-search.ts`. You can type:

- **A name, however you remember it.** "Rahul Sharma", "sharma rahul" and "rahul sh" all find Rahul Sharma. Capital
  letters, accents, dots and extra spaces don't matter. A middle name doesn't get in the way ("Rahul Sharma" finds
  "Rahul Kumar Sharma"), and a surname saved as one letter is found too ("Prachi Sharma" finds "Prachi S"). A member saved
  with a first name only ("Priya") is found by "Priya Sharma", listed below the exact matches.
- **A phone number** the way you have it: "98765 43210", "+91 98765 43210", "098765 43210" or just the last 4 digits.
  Their WhatsApp number is searched too.
- **The member ID**: "AE-0007", "ae7", "0007" or just "7" all find AE-0007 first. One digit means that exact ID only, so
  "7" doesn't bring up everyone with a 7 somewhere in their number.
- **A mix**, such as "rahul 3210" (a name and the end of a phone number), or an email address.

When nothing matches exactly it looks for names that are spelled or sound almost the same (Sarma / Sharma, Pooja / Puja,
Sheetal / Shital, Mohd / Mohammad) and says "No exact match … Showing the closest names." On the lists, the best match comes
first (the sort box says **Best match** while you search; pick **Name (A–Z)** or another order if you prefer).

The search looks at **everyone**, whatever tab you are on, so the number on each tab shows how many matches it holds. If the
person is in another list the page says so ("1 more member matches in other lists. Show all"). The **×** inside the box
clears the search. On the lists you press Enter or **Search**; searching on every letter would ask the database on every
keystroke. In **Groups** and **Add follow-up** the list narrows as you type.

To check that the search still works after you change it, run `npx tsx backend/scripts/test-member-search.mjs` in the main
folder. It uses made-up members, needs no database, and ends with "0 failed" when all is well.

### Bringing in members from another gym app (CSV file)

If your old gym app can export its members as a CSV file, `npm run members:import` puts them into this app, with their
plan, dates and payments. It writes straight into the database named in `.env.local` (the one your website uses), so the
members are on the website straight away and there is nothing to upload or deploy afterwards.

- **Run it:** `npm run members:import` in the main folder. It finds the newest `members*.csv` in your Downloads folder
  (or you drag another file into the window), says which database it is looking in, shows what it would do, and **changes
  nothing until you type `yes`**. To only look, add `-- --dry-run`. To name the file yourself: `npm run members:import --
  "C:\path\members.csv"`. When the database holds several gyms, add `--club "Gym name"`.
- **What it needs:** the first line must name the columns, with at least a **Name** and a **Mobile** (or Phone) column.
  Capital letters and order don't matter. It also understands Code / Member no, WhatsApp, Email, Gender, Address, City,
  Package / Plan, Start date, End date, Joined, Amount / Paid, Balance / Due and Remarks / Notes. Anything else (date of
  birth, state, trainer...) is ignored, and the preview lists it. An Excel `.xlsx` file must be saved as CSV first.
- **Members:** the old code is kept as the member number in this gym's style (`AE-1674`). A code that is already taken, or
  appears twice in the file, gets the next free number above the highest one. Names are tidied (stray dots and dashes
  taken out, `PRIYA` becomes `Priya`). Phone numbers lose the country code, and a number a spreadsheet turned into `9.19E+11`
  is refused. Rows with no usable name or phone are not added and are listed.
- **Plans, payments, balances:** one plan is made for each package name in the file (price = what most people paid in
  full, length from the name, for example `M3` = 3 months, otherwise from the dates). A plan you already have under the
  same name is used as it is. Each member gets a membership with the file's start and end dates, a payment for the amount
  paid (dated by the plan's start date and saved as cash, because such files don't say how it was paid), and, when a
  balance is left, an open **Payment** follow-up due today. Dates that cannot be right (unreadable, an end before the
  start, an end more than 5 years away) are not imported as a plan: the person is still added, and what the old file said
  goes into their notes.
- **Safe to run twice:** anyone already in the app with the same name and phone is left alone. So is anyone whose phone
  number is already in the app under a nearly identical name (`Saif` and `Saif K`, `Pragat` and `Pargat`): that is almost
  always the same person typed twice, and the preview lists them so you can fix them by hand if they are not. Two people
  who share a phone but have clearly different names are both kept.
- **All or nothing:** everything is saved in one go, so a failure leaves the database as it was. It sends no texts and no
  emails (it does not go through the Add member screen). Everything from one import carries the same time stamp in its
  `created_at` column, and the command prints it at the end, so it can be found again.

### How the WhatsApp / call buttons work

They open WhatsApp (`wa.me`) with the message already typed, or the phone dialler (`tel:`). Staff
taps Send themselves, so this needs no WhatsApp API account or fees. Each tap is logged on the
member's activity timeline. Edit the message wording in **Settings → WhatsApp messages**.
(Texts that go out by themselves are the **Reminders** feature, further down.)

### WhatsApp groups: select several members and add them

Open **Members** and tick the people you want. The box at the top ticks everyone on the page, and **Select all N**
ticks everyone your search or filter found (changing the search or filter starts a fresh selection). A bar appears at
the bottom: choose a group and press **Add to group**, or choose **New group…** and type a name. Groups live on the
**Groups** page (owners, managers and front desk can all make and fill them; only owners and managers can delete
one), and each member's profile shows which groups they are in.

**What WhatsApp allows, in plain words:** no website or app can put people into a WhatsApp group using their phone
numbers. People have to join with the group's *invite link*. This is true of WhatsApp's official Groups API for
businesses too: it is invite-only, needs an Official Business Account and the WhatsApp Cloud API, and allows 8 people
per group. Some third-party services claim to add people by number; they aren't official, they depend on each
person's privacy settings and they can get your number banned, so this app doesn't use them. What the app does
instead is the part that can be automated: it keeps the list and sends every member the link.

1. In WhatsApp on your phone, create the group, then open **Group info → Invite via link → Copy link**.
2. On the group's page here, press **Add the invite link** and paste it. Pasting the link does not send anything by
   itself: nobody is messaged until someone presses a **Send link** button.
3. Every member now has a green **Send link** button. Press it and that member gets a message with the link. The button
   turns into **✓ Sent 12 Dec**, with a small note saying whether the website sent it or you did by hand, and the top of
   the page counts how many people have been sent the link.
4. When you see someone in the WhatsApp group, press the tick next to their name (**Joined**), so you can see who is
   still missing. The app can't see inside WhatsApp, so **Joined** is something you tick yourself.

**Copy list** copies the names and numbers, if you would rather add people by hand inside WhatsApp (that works for
people saved in your phone's contacts). Deleting a group only removes the list here; your members and the WhatsApp
group itself are not touched.

**Two ways the link goes out.** Which one you get depends on whether a messaging account is connected (see the next
section). The box at the top of the group says which one is on.

- **By hand (the default: no account, no fees).** **Send link** opens WhatsApp with a chat to that member, with the
  message and the link already typed (you can change the wording for each group). You press Send in WhatsApp.
  The **Send next** button at the top (it shows the next person's name) does the same for the next member who hasn't had
  it, so you can go down the list.
  Only one chat can open per tap, because browsers block the rest. The app can't see inside WhatsApp, so the name
  shows **Sent** the moment you tap, whether or not you then pressed Send there. If you didn't, press **Undo** (it is
  shown on hand-sent names only).
- **From the website (needs a messaging account).** The same button sends the message by itself: it shows *Sending…*,
  then **✓ Sent 12 Dec · by the website**, and nobody opens WhatsApp. Owners and managers also get **Send the link to N
  people**: it shows the exact message, warns that your messaging account may charge for every message and that a
  message can't be taken back, and only after you confirm sends it to everyone who hasn't had the link yet, with a
  **Stop** button. Front-desk accounts send to one person at a time (the server refuses bigger batches from them).
  A member whose number the service refuses shows the reason in red, with **Try again** and **Send in WhatsApp
  yourself**.

#### Sending the link from the website

This uses the same messaging account as **Reminders** (see "Automatic texts before a plan ends"), so if that is
connected you only need a little more for WhatsApp. Until an account is connected the Groups page works by hand, and
owners and managers see a note at the top of each group that says what is missing.

- **SMS** (`TWILIO_FROM=+…` or a Messaging Service): nothing more to set up. The message uses the group's own wording
  and goes to the member's phone number (or their WhatsApp number if they have no phone number). Check the SMS rules
  where you live first (in India, registering the sender name and message wording, called DLT).
- **WhatsApp:** WhatsApp only lets a business start a chat with a template that Meta has approved, so the invitation
  needs a template of its own, separate from the reminder one. Create it the same way as the reminder template (step 3
  under Reminders: Twilio Console → Communications → Messaging → Templates, type *Text*, language English) with this
  wording. The group's page also shows it, with a **Copy template wording** button, while it is missing:

  ```
  Hi {{1}}! Join the {{2}} WhatsApp group of {{3}} here: {{4}} See you there!
  ```

  The four blanks are the member's first name, the group's name, your gym's name and the invite link. Keep them in
  this order. Meta rejects a template that begins or ends with a blank, which is why the wording ends with fixed
  text. Submit it for WhatsApp approval, then put its ID in `.env.local` as `TWILIO_WHATSAPP_GROUP_TEMPLATE_SID=HX…`,
  next to the Twilio details from the Reminders section, and restart. The message goes to the member's WhatsApp number
  (or their phone number if they have no separate WhatsApp number). Meta decides a template's category itself, and an
  invitation may be counted as *Marketing*, which usually costs more per message than *Utility*: look at the price
  list in your Twilio account before sending to a whole group. An approved template can't be changed on the fly, so
  the "Invite message" wording of a group is not used for WhatsApp (the page says so when a group has its own wording).
  To try it for free, use the Twilio **WhatsApp sandbox** (see Reminders): with `TWILIO_WHATSAPP_TEMPLATE_SID=sandbox`
  the link goes out as plain text, with the group's own wording, to phones that joined the sandbox in the last 24 hours.
- **Practice mode** (`MESSAGING_PROVIDER=practice`) only pretends to send, so for groups it counts as "no account":
  the buttons work by hand, and nothing is marked as sent by the website.
- **On Netlify**, add the same variable (`TWILIO_WHATSAPP_GROUP_TEMPLATE_SID`) under Environment variables, together
  with your other Twilio settings (step 5 of "Putting it online on Netlify"), and deploy again.

Good to know:

- **Nothing goes out by itself.** The website never sends the link when you paste it, when you add people to the group,
  or on a timer: only a press of a button does. That is on purpose, because every message can cost money and can't be
  taken back, and one mistaken "send to everyone" would be painful. If you want a switch for "send the link as soon as
  someone is added to the group", it can be added.
- **"Sent" means the messaging service accepted the message.** Whether WhatsApp or the carrier then delivers it shows
  in Twilio's Messaging logs, not here. A number the service refuses shows as *Couldn't send*, with the reason.
- **Keep the page open during a bigger send.** The website sends in rounds of 12 people (four messages at a time) so
  that each round fits in the time that hosts such as Netlify allow for one request. If you close the page or press
  **Stop**, the people already sent stay marked and the others are simply still waiting: press the button again later.
  Nobody gets the link twice by accident, not even if two staff members press at the same moment; **Send again** is the
  only way to send it a second time, and it works for one person at a time. If the messaging service is down, or
  refuses your account details, the run stops, says why in plain words, and the people it didn't reach stay as they were.
- **Consent and cost:** make sure your members are happy to be messaged, and check the per-message price for your
  country before sending to a whole group.

### Automatic texts before a plan ends (Reminders)

The **Reminders** page (owners and managers) texts members **7 days before their plan ends**, once per plan,
without anyone tapping anything. You choose the number of days and the wording (a live preview shows the
message). Texts go out between 9 am and 8 pm club time, and a member can be left out from their profile
(**Automatic renewal text → Turn off**). The page lists everyone who is coming up and what each one will be
sent, plus a log of what was sent (or failed, with the reason).

A website can't send texts by itself, so this needs a messaging account. Until one is connected nothing is
sent: the page says so, and the WhatsApp buttons next to each name still work.

1. **Try it first, no account needed:** put `MESSAGING_PROVIDER=practice` in `.env.local` and restart. Turn the
   switch on and press **Send now**. The texts are recorded in the log marked *Practice, not delivered*.
2. **Send for real with Twilio:** create a Twilio account, then in `.env.local` set `MESSAGING_PROVIDER=twilio`,
   `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_FROM` (an SMS-capable number such as `+15550001111`, or
   `whatsapp:+15550001111` for a WhatsApp sender). If you send through a Twilio Messaging Service, set
   `TWILIO_MESSAGING_SERVICE_SID` instead of `TWILIO_FROM`. Restart the app. These details stay in `.env.local`;
   they are never stored in the database.
3. **WhatsApp:** WhatsApp only lets a business start a chat with a message template that Meta has approved ahead of
   time, so for a WhatsApp sender the app fills in the blanks of your template instead of sending free text.
   1. In the Twilio Console go to **Communications → Numbers & Senders → Overview → WhatsApp** and **Create new
      sender**. Use a number that isn't already on WhatsApp, and complete Meta business verification (without it
      you can only text a small number of people per day).
   2. Go to **Communications → Messaging → Templates** and create a template (type *Text*, category **Utility**,
      language English) with the wording shown on the Reminders page. It has five blanks: `{{1}}` first name,
      `{{2}}` plan, `{{3}}` gym name, `{{4}}` end date, `{{5}}` time left. You may add fixed text of your own (such
      as your gym's phone number) as long as the blanks stay in this order and none is at the very start or end.
      **Submit for WhatsApp approval**; that usually takes minutes and at most about two days.
   3. In `.env.local` set `MESSAGING_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`,
      `TWILIO_FROM=whatsapp:+<your sender number>` and `TWILIO_WHATSAPP_TEMPLATE_SID=HX…` (the template's ID).
      Restart the app. The Reminders page then says "Connected: Twilio WhatsApp".

   To try WhatsApp for free first, use Twilio's **WhatsApp sandbox**: join it from your own phone, set `TWILIO_FROM`
   to the sandbox number and `TWILIO_WHATSAPP_TEMPLATE_SID=sandbox`, and give one member your own number. The sandbox
   sends plain text, and only to phones that joined it in the last 24 hours.

   The **Groups** page uses the same account to send WhatsApp group invitations, with a template of its own: see
   "Sending the link from the website" above.

Good to know:

- **Registration and consent:** SMS providers usually make you register your sender name and message wording
  first (in India this is called DLT). WhatsApp needs an approved template instead (no DLT) and requires that
  members have agreed to get WhatsApp messages from you. Check the costs, and make sure your members are OK with
  being texted.
- **"Sent" means the messaging service accepted it.** Whether the carrier or WhatsApp then delivers it (for
  example, the member isn't on WhatsApp) shows in Twilio's Messaging logs, not on the Reminders page. The app
  doesn't read replies either: a member who answers a WhatsApp text is answering your sender number.
- **When it runs:** the app checks every 15 minutes *while it is running* (a timer inside the server). If it was
  switched off at 10 am, the texts go out the next time it is running during sending hours. A plan that has already
  ended is never texted. Each plan end date is texted at most once, even if two checks overlap.
- **Hosting that doesn't keep a server running** (serverless, such as Netlify, Vercel or AWS Lambda): the built-in timer
  switches itself off there, because the program is paused between visits. Set `CRON_SECRET`, and have your host's
  scheduler call `GET /api/cron/reminders` every hour or so with the header `Authorization: Bearer <CRON_SECRET>`.
  On Netlify that is already set up: see "Putting it online on Netlify" below.
- **If sending fails:** a problem on the provider's side is tried again (3 attempts in all); a rejected number is
  marked failed. **Send now** tries the failed ones again.
- **Turning it on for the first time:** members whose plan already ends within the window are texted at the next
  check. The **Coming up** list shows exactly who, before you switch it on.

### Automatic emails (new member, renewal, cancellation)

An email goes out by itself when someone **joins**, when a plan is **renewed or started**, and when a plan is
**cancelled**. It can go to **you** (the gym), to the **member**, or to both. It is easier to scan than a message, and
nobody has to remember to send it. Nothing is sent until you tick who should get an email, so it can't happen by accident.

**Where:** **Settings → Automatic emails**. Tick **Me, the gym** (and type your email address) and/or **The member**,
choose which of the three events you want, press **Save email settings**, then **Send a test email**. **Recent
emails** lists the last ones: *Sent*, *Waiting*, *Trying again* or *Not sent* (with the reason).

**What the emails say.** To you: who joined / renewed / cancelled (name, member number, phone, email), the plan, its
dates, the price, what was paid and who on your team saved it. To the member: a short friendly note with their dates and
"call us on …" (your club's phone number from **Settings → Club profile**). A member only gets one if you saved an
email address for them (the **Email** box on the member form; an enquiry's email address carries over when you press
**Make member**). Without one, only the gym's own copy is sent. The wording is in `backend/src/email-text.ts`.

**One-time set-up: a mail account.** The emails are sent from a mail account of your own, over SMTP. Its password is
**never typed into the app**: it goes into Netlify's or Cloudflare's environment variables (or `.env.local` on your own computer), so it is never
saved in the database, never shown on a screen and never written to the log (the app even blanks it out of error messages).

*Gmail* (free):

1. In your Google account, turn on **2-Step Verification** (Google only offers app passwords when it is on).
2. Open [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords), make an app password (call it
   "Alpha Elite") and copy the 16 letters. Spaces don't matter. If the page isn't there: Google doesn't offer app
   passwords to work or school accounts, to accounts that use only security keys for 2-Step Verification, or to accounts
   with Advanced Protection ([Google: sign in with app passwords](https://support.google.com/accounts/answer/185833)). Use Brevo below instead.
3. Add these four settings:

   | Name | Value |
   | --- | --- |
   | `SMTP_HOST` | `smtp.gmail.com` |
   | `SMTP_PORT` | `465` |
   | `SMTP_USER` | your Gmail address |
   | `SMTP_PASS` | the 16-letter app password (not your normal Google password) |

   **On Netlify:** Site configuration → Environment variables → add them (leave the scopes on "all"), then deploy again
   (Deploys → Trigger deploy), because a new value only reaches the next deploy. **On your computer:** the same four lines
   in `.env.local`, then restart `npm run dev`. Type the password in yourself and never paste it into a chat.
4. Open **Settings → Automatic emails**: the badge should say **Connected**. Tick who should get emails, **Save email
   settings**, and press **Send a test email**.

*Brevo* (free plan: 300 emails a day, no Google account needed): make an **SMTP key** (not the API key) in your Brevo
account, and set `SMTP_HOST=smtp-relay.brevo.com`, `SMTP_PORT=587`, `SMTP_USER` (the login Brevo shows next to the key),
`SMTP_PASS` (the SMTP key) and `SMTP_FROM` (a sender address you have verified in Brevo). See Brevo's own pages:
[free SMTP server](https://www.brevo.com/free-smtp-server) and [SMTP integration](https://developers.brevo.com/docs/smtp-integration).
Any other SMTP service works the same way. `SMTP_FROM` (optional with Gmail) is the address the emails come from, and
`SMTP_SECURE` is `true` or `false`; left out it is `true` for port 465 and `false` for the others, which switch to
encryption by themselves. The app refuses to send a password over a connection that isn't encrypted, apart from a
mail catcher on your own computer.

**Trying it out without a mail account:** set `EMAIL_PROVIDER=practice`. The emails then appear under **Recent emails**
marked *Practice* and nothing is delivered. With no mail settings at all, the app does exactly what it did before, with no
extra work and no extra database questions.

Good to know:

- **Saving never waits for the email.** The change is saved first, and the email is written on a waiting list (the
  `email_log` table) in the same step, so it isn't lost if the host stops the program right afterwards. It is sent right
  after the page has answered. Hosting that pauses the program straight away (Netlify may do this) sends it at the next
  scheduled run instead, which on Netlify and Cloudflare is every 30 minutes: at worst an email is late, not lost.
- **If sending fails** (the mail server is down, or it refuses the password) the email stays on the list and is tried
  again at the next scheduled run, at least 10 minutes after the last try, up to 5 tries in all. Fix the settings and the
  waiting ones go out. An address the mail server says does not exist is not tried again. After 3 days an email is given up
  on (**Not sent**), because "Welcome!" three days late is no use. In the rare case that the program is cut off in the
  middle of sending, the same email can go out twice rather than not at all.
- **"Sent" means the mail server accepted it.** It can still end up in the recipient's spam folder, and the app doesn't
  read replies. The member's reply goes to the address the emails come from (Gmail: yours).
- **Limits:** Google's page on sending limits mentions 500 emails a day for Gmail
  ([Gmail sending limits](https://support.google.com/mail/answer/22839)), Brevo's free plan 300. A gym's few emails a day
  are far below both.
- **Privacy:** the text of each email (names, phone numbers, email addresses) is kept on the **Recent emails** list for
  90 days, then deleted, and removing a member deletes their emails from it too (the confirmation tells you how many).
  Make sure your members are happy to get emails from you.
- **Only owners and managers** can see or change these settings; the server refuses the request from a front-desk account
  even if someone forges it.
- **Where it is in the code:** the mail account and sending are in `backend/src/mailer.ts` (it uses the small
  [nodemailer](https://www.nodemailer.com/) library, version 10.6.3, which has no further dependencies), the waiting list
  and settings in `backend/src/emails.ts`, the form in `frontend/src/components/email-parts.tsx`. The scheduled job
  (`/api/cron/reminders`, and the built-in 15-minute timer when you run it yourself) sends the leftovers too.
- **On Cloudflare** the same `SMTP_*` names go under the Worker's **Settings → Variables and Secrets** (make the password
  a *Secret*). Cloudflare blocks the old mail port 25 ([Cloudflare: TCP sockets](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/)),
  so use 465 or 587 as above (`openEncryptedSocket` in `backend/src/mailer.ts` is a Cloudflare-only helper that makes port
  465 work there). From Cloudflare's own engine on this computer, Gmail's real mail server answered on both ports and
  Brevo's on 587: the connection was opened and closed again, with no sign-in and no email sent. A real email sent from
  Cloudflare's network has not been tried.
- **What has been tried:** everything above against a pretend mail server on the same computer (messages received,
  slow and refusing servers, a wrong password, a refused address, the scheduled job picking them up, front-desk requests
  refused). It has not been tried with a real Gmail or Brevo account, or on Netlify or Cloudflare themselves.

### Fingerprint machine (check-ins)

If the gym has a fingerprint attendance machine, the **Check-ins** page shows who came in today (the latest arrival first),
which of them have an expired, frozen or missing plan, the IDs on the machine that belong to no member, and whether the
machine is being reached. Every member's page gets a **Gym visits** card: their machine ID, the last visit, on how many of
the last 30 days they came, and the most recent days.

**How it works.** The machine cannot talk to a website, and a website on the internet cannot reach into the gym's own
network. So a small program, the **`machine-bridge`** folder, runs on a computer in the gym. Every 30 seconds it connects
to the machine over the gym's network (the machine's standard "PC connection", TCP port 4370), reads the check-ins, and
saves the new ones in the `checkins` table of the same database the website uses. It also keeps one row in `machines`
(when it last reached the machine, why it could not, the machine's clock). The website only reads those two tables.

- **By default it only reads.** Unless you turn on "Stop members whose plan has expired" (see the next part), it never
  changes the machine's settings, people or fingerprints, never clears its log, and never locks the machine while reading.
  Fingerprints (the templates) are never read at all, let alone copied: only the time of each check-in and the User ID and
  name text the machine keeps for the person go into the database.
- **Nothing is lost** while the program, the gym computer or the internet is off: the machine keeps every check-in, and
  the program copies the missed ones next time. Saving the same check-in twice is harmless (it is skipped).
- **No machine ID is stored for a member.** The rule is: a member's machine ID is the number at the end of their member
  number without leading zeros (**AE-0007 is ID 7**, AE-0142 is ID 142). When you add a person on the machine, give them
  that ID. If two members' numbers end in the same number, the machine cannot tell them apart: their check-ins are
  listed under "Not on your member list" with a note, and the member pages say so. Removing a member deletes the
  check-ins under their ID too (unless another member has the same one); the machine itself is not touched.
- **Times are the machine's own clock**, read as the gym's time. The Check-ins page warns when the machine's clock is
  off by more than a minute and a half.

**Setting it up** (about 15 minutes, once): everything is explained step by step, in plain words, in
`machine-bridge/READ-ME-FIRST.txt`. In short: install Node.js on a Windows computer in the gym, copy the `machine-bridge`
folder there, double-click `1-install.bat`, read the machine's IP address, port and Comm Key from its menu (M/OK, COMM.),
double-click `2-setup.bat` (it can also search the network for the machine), `3-test.bat` (a read-only report), and
`4-run.bat` (leave it running; the file explains how to start it with Windows). The program needs your database address and
a key for it: make a **separate Turso token** for that computer, so it can be cancelled alone. The key is kept only in the
file `machine-bridge/.env` on that computer, which is in `.gitignore`. A Turso token can read and write the whole
database, so keep that computer and that file private. The tables (`checkins` and `machines`, and the three for stopping
expired members described below) are created by the website's first visit or by the program's first run, whichever comes
first. Reading check-ins needs nothing to be switched on in the website.

**If the old gym program (Lyfo / GymNexa) is also reading the same machine,** close it while this one runs. There are two
reasons. Some machines talk to one program at a time (then this one is told the machine is busy and tries again in a
minute). And, as far as reading Lyfo's own program file shows (nothing of it was run or copied), Lyfo's `LyfoClient.exe` and
its small `easyreg.exe` ("Lyfo Easy") tool copy the check-ins off the machine every time they connect and then **clear the
machine's saved check-ins**, so anything this program had not copied yet would be lost to it.

#### Stopping expired members at the machine

**Settings → Fingerprint machine → "Stop members whose plan has expired"** (owner and managers; **off** until you turn it
on). With it on, the machine program switches every member whose plan has expired **off** on the machine, so the machine
refuses their finger, and switches them **on** again the moment they renew. A member's page has a **Fingerprint entry** card
that says what the machine does for that person and, for an expired member, offers **Let them in anyway** (today only, 3, 7,
14 or 30 days, or until they renew) and, later, **Stop letting them in**. Everybody on the team can use those two buttons.

How it works, and what protects the machine:

- **"Expired" is the website's own state** (`deriveState` in `backend/src/queries.ts`): the plan's last day is before today and
  the plan is not frozen. A plan that ends today still works today. The program does the same calculation
  (`planKind` in `machine-bridge/lib/access.mjs`), and a test checks that the two always agree.
- **What is changed on the machine:** bit 0 of the permission byte of one person's record (the ZK protocol's "user disabled"
  flag; the other bits are the person's level). The program reads the record, flips that one bit and writes the same record
  back, one person at a time. Fingerprints are never read or written and nobody is deleted.
- **Nobody is switched off before a test has passed.** `5-try-one-person.bat` switches ONE person off, asks you to try
  their finger (the machine must refuse it), switches them on again and asks you to try once more. The result is saved
  for that machine's serial number (`machine_settings.verified_serial`). Until then the website says "Not tested on your
  machine yet" and nothing is switched off; switching people **on** is always allowed. This is the real proof that the
  machine obeys the flag: see "What has been tried" below.
- **Who is touched:** only common users (never an administrator or an enroller), only members whose machine ID belongs to
  exactly one member, never a frozen member or one with no plan. Only people this program switched off itself
  (`machine_stopped`) are ever switched on again by it: somebody switched off by hand at the machine stays as they are.
- **Let in anyway** (`machine_allowed`) belongs to the plan it was given for (`plan_end`) and ends after its last day
  (`until_date`; `9999-12-31` means "until they renew"). Renewing or editing the plan ends it by itself.
- **Checked after every change.** The program asks the machine for its people again and compares every record. If anything
  is not as intended it puts the original records back, tells the website, and leaves the machine alone for 5 minutes. At
  most 100 people are changed per visit, and nothing is changed when this computer's clock is more than 3 hours away from
  the database's clock. When the switch is turned on, the list of people kept from before is read again first.
- **Ways out:** turn the switch off in Settings (everybody the program switched off is switched on again within a minute);
  double-click `6-let-everyone-in.bat` (does that at once, and also works when the website cannot be reached, by writing
  `MACHINE_STOP_EXPIRED=off` into the gym computer's `.env`); or write that line in `.env` yourself (this computer then never
  changes the machine, whatever the website says).
- **It only works while `4-run.bat` is running** on the gym computer. The website warns when the program has not reported
  for ten minutes, on the member's card and in Settings. **Settings** also shows, before you turn it on, how many expired
  members would be stopped, and `3-test.bat` shows the same from the machine's side (it changes nothing).

**Where it is in the code:** `machine-bridge/lib/zk-protocol.mjs` and `zk-client.mjs` speak the machine's protocol (the
publicly documented ZKTeco "ZK protocol", the same one the open-source pyzk library and others use; no vendor software or
files were copied or run), `zk-records.mjs` reads the lists the machine sends back (and flips the one bit), `sync.mjs` is the
long-running job, `db.mjs` writes the tables. For stopping expired members: `access.mjs` (the decision, a pure function),
`access-run.mjs` (the talking and the safety checks), `access-tools.mjs` (`5-try-one-person.bat` and `6-let-everyone-in.bat`).
On the website: `backend/src/checkins.ts` (the matching rule, the questions asked of the database),
`frontend/src/app/staff/checkins/page.tsx` and the "Gym visits" card in `frontend/src/app/staff/members/[id]/page.tsx`;
`backend/src/machine-access.ts` and `backend/src/actions/machine.ts` (the rules, the actions), and the "Fingerprint entry"
card (`frontend/src/components/machine-entry.tsx`, `machine-parts.tsx`). The table definitions (`checkins`, `machines`,
`machine_settings`, `machine_allowed`, `machine_stopped`) are in `backend/src/schema.ts` and, word for word, in
`machine-bridge/lib/db.mjs`.

**What has been tried:** all of it against a *pretend* machine on the same computer that speaks the protocol (several firmware
variations of the record layouts, data handed over in pieces or in tiny odd chunks, a Comm Key needed / wrong / right, a
machine that disappears and comes back, 20,000 saved check-ins, impossible dates, wrong clocks), the pretend machine's
data written through the real program into a throwaway database and then read by the website's own code and pages
(including the member page, the Remove-member screen, and every state of the status card), and the packet checksum
against real packets copied from the protocol's public documentation. It has **not** been tried with the real machine,
so the first `3-test.bat` on the gym computer is the real test: if it prints an error, the message says in plain words
what to check. The Comm Key scrambling (only needed when the machine has a Comm Key set) follows the open-source pyzk
library, but there was no real example to check it against. The program has not been run against Turso's online servers
either: it is the same database library the website already uses, with the usual `libsql://` address.

**What has been tried for stopping expired members:** `npx tsx backend/scripts/test-machine-access.mjs` (run it in the main
folder; 66 checks, a few seconds, throwaway database file and pretend machine only, never your real database or machine).
The pretend machine (`backend/scripts/fake-zk-machine.mjs`) speaks the protocol in both record layouts and can misbehave:
refuse a change, say OK and ignore it, damage the record it was given, switch somebody else as well, refuse the refresh,
hang up half way. The checks cover every one of those, who is and is not touched (administrators, people switched off by
hand, frozen members, shared IDs), renewals, "let in anyway" for the day, the plan and the end date, the switch turned off,
the kill switch, a wrong clock, more than 100 people, both tools (including interruptions), the website's wording for every
situation, and that the website and the program calculate "expired" and "let in" the same way. To see that these checks would
notice a mistake, 18 deliberate mistakes were put into a copy of the program one at a time (wrong byte flipped, switching on
people it did not switch off, skipping the test gate, and so on): every one made at least one check fail. The website half
was also clicked through in a browser on a practice copy (switch, "Let them in anyway", "Stop letting them in", a renewal,
the Check-ins list, phone and computer widths) while the real program loop ran against the pretend machine and the same
practice database: the one-person test, 31 expired members switched off, one let in and stopped again, one renewed and
switched on, and the panic button, all as described. **It has not been tried on the real machine.** Whether an Identix
machine refuses a person whose "disabled" bit is set is exactly what `5-try-one-person.bat` finds out, before anybody is
switched off. Also only the real machine can show whether it hands over its list of people complete: the program writes back
exactly what it read, so a machine that hid something (a password PIN, for example) when handing over the list would lose it
for the people who are switched off or on again. The one-person test is the place to notice that: after it, check on the
machine that the person you chose still works as before. It has also not been run on the gym computer, on Netlify or
Cloudflare, or against Turso.

## How the project is organised

Two folders, one app: you start everything with one command from the main folder.

```
frontend/   the website people see (Next.js)
  src/app/                 the pages, plus the few web addresses the browser calls (/api/...)
  src/components/          the shared screens, forms and charts
  src/instrumentation.ts   when the server starts: starts the reminder timer and prints which database is in use
  custom-worker.ts         Cloudflare only: the website plus the 30-minute job (see "Putting it online on Cloudflare")
  open-next.config.ts      Cloudflare only: settings for the adapter that turns the website into a Cloudflare Worker
backend/    everything behind the scenes
  src/        the database (db.ts, schema.ts, and db-status.ts, which says in plain words which one is in use),
              logins (auth.ts) and the sign-in lock (login-limit.ts),
              finding members by name, phone or ID (member-search.ts),
              creating a gym (club-setup.ts, with the "this computer only" check in setup-guard.ts), a new
              password for an existing login (staff-password.ts), the membership rules and queries, reminders and
              texting, automatic emails (mailer.ts = the mail account and sending, emails.ts = settings, waiting
              list and retries, email-text.ts = the wording), the fingerprint machine's check-ins (checkins.ts) and
              stopping expired members (machine-access.ts), and actions/ (what happens when you press Save)
  scripts/    the setup commands: db:token, db:check, club:create, password:reset, members:import, db:reset, and cloudflare.cjs
              (what the Cloudflare commands under "Commands" run), plus test-member-search.mjs (checks the member search)
              and test-machine-access.mjs with fake-zk-machine.mjs, the pretend fingerprint machine (checks stopping expired members)
  data/       the local database file (repwise.db); not used once you switch to Turso
machine-bridge/     the small program for the fingerprint machine; runs on a computer in the gym, NOT part of the website
                    (see "Fingerprint machine (check-ins)" and "Stopping expired members at the machine"). It has its own
                    package.json and its own .env
netlify.toml         the build settings Netlify reads (main folder, see "Putting it online on Netlify")
netlify/functions/   the job Netlify runs every 30 minutes to send the automatic texts (reminders.mts)
wrangler.jsonc       the settings Cloudflare reads: the Worker's name and the 30-minute job (see "Putting it online on Cloudflare")
.env.local           your settings: one file in the main folder, read by both. Secret: never upload it
.env.example         the same list without any secrets, as a starting point (this one is meant to be uploaded)
```

The backend is not a separate server. It runs inside the website's server (it uses Next.js cookies, redirects and
caching) and the website imports it as `@backend/...`. Each folder has its own `package.json` listing what it needs,
and `npm install` in the main folder installs both.

## Run it

You need Node.js 20.12 or newer.

```powershell
npm install
npm run dev
```

Open <http://localhost:3000> and press the demo sign-in button (**Continue as Noor**). Demo accounts and their password
are defined in `backend/src/demo.ts`. Demo data (150 members, a year of payments) is created
automatically on first start and is always relative to today.

**Which database is it using?** When the server starts, the terminal says so, and whether the database answered. Once
Turso is set up (see "Using a hosted database") the app connects to it by itself every time you run `npm run dev`;
there is nothing to switch on, and you will see:

```
[database] Connecting to the Turso cloud database your-database-yourname.aws-ap-south-1.turso.io ...
[database] Connected to the Turso cloud database your-database-yourname.aws-ap-south-1.turso.io in 450 ms. It holds 1 gym and 0 members.
```

Without Turso settings you see `[database] Using the local file … This is practice data kept on this computer, not your
Turso database.` If something is wrong (a wrong or missing token, no internet) the line says what, in plain words.
The same answer is on **Settings**, in the card **Where your data is kept** (it never shows the token). The check waits
for `AUTO_SEED=false` in `.env.local` before touching a hosted database, so an empty real database is never filled with
demo members; if that line is missing, the terminal tells you to add it. On Netlify and other hosts that run the
website as short-lived functions the message is not printed.

Demo phone numbers are deliberately invalid (they start with 0), so the WhatsApp and Call buttons
can never reach a real person. To try them, edit a member and enter your own number.

### On your phone

The site is responsive, so a phone only needs a browser (there is nothing to install):

1. Put the phone and the computer on the same Wi-Fi, then start the server for the network:
   `npm run dev -- -H 0.0.0.0`
2. Open `http://<your-computer's-IP>:3000` on the phone (find the IP with `ipconfig`).

Phone and computer look the same where it matters: the three-dot button at the top right opens the menu (see "Getting
around: the three-dot menu" above).

A brand-new database has no gym yet. The one-time **Set up your gym** form (see "Using a hosted database") is shown
only on the computer that runs the app, not on the phone, so create your gym on the computer first.

### Commands

Run these from the main folder (the one that holds `frontend` and `backend`).

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server. Connects to your database by itself and says which one in the terminal (Turso if `.env.local` has it, otherwise the local practice file) |
| `npm run dev:demo` | Development server on the built-in demo data (`backend/data/repwise.db`), even while `.env.local` points at a hosted database. Leaves `.env.local` alone. Stop `npm run dev` first: Next.js allows only one development server per project |
| `npm run build` / `npm start` | Production build and server (this is also what Netlify runs) |
| `npm run build:cloudflare` | The build Cloudflare runs: it makes the Worker in `frontend/.open-next`. Not needed on your computer or on Netlify (see "Putting it online on Cloudflare") |
| `npm run preview:cloudflare` | Builds the same way, then runs the result on your computer in Cloudflare's own engine (`wrangler dev`), at <http://localhost:8787>. Reads its settings from a `.dev.vars` file in the main folder (see "Trying it on your own computer") |
| `npm run deploy:cloudflare` | Builds and uploads to Cloudflare from your computer (needs `npx wrangler login` first). Normally you let Cloudflare build from GitHub instead |
| `npm run typecheck` | TypeScript check |
| `npm run db:reset` | Delete the local database and recreate the demo data (stop the dev server first). Only ever touches the local file, never a hosted database |
| `npm run db:token` | Save your Turso token. You paste it into the window (nothing shows on screen), it is checked with the database, and only a token that works is written into `.env.local`. Then it runs `db:check` for you. Never prints the token, and it never goes on a command line (those are saved in your shell history) |
| `npm run db:check` | Test the database the app is set up to use (local file or Turso): can it connect and save, does all-or-nothing saving work, how fast, what's in it. Changes nothing lasting and never prints the token |
| `npm run club:create` | Create your own club and owner account (no demo data). It asks for the gym's name, your name, your email and a password (typed twice, and hidden). You can also give the details up front: `npm run club:create -- --name "My Gym" --email you@mygym.com --password "8+ characters"` (then the password is saved in your shell history). It saves everything or nothing, the same way as the **Set up your gym** form on the sign-in page, and it works from your own computer even when the app itself runs elsewhere, as long as `.env.local` points at the same database |
| `npm run password:reset` | Give a login a new password when you can't remember it (the sign-in page has no "forgot password" button). It says which database it is looking in, finds your account (it asks which one only when there are several), asks you to type yes, then asks for the new password twice, hidden, so it never shows on screen or in the shell history. It can also change the email you sign in with (Enter keeps it). It changes only that one login and forgets its wrong tries, so the sign-in lock does not get in the way. It uses the database named in `.env.local`, the same one your website uses, so the new password works on the website straight away: nothing to upload or deploy. Anyone already signed in stays signed in until their sign-in runs out (14 days). The practice password (the one in `backend/src/demo.ts`) is refused, because it is written in the code |
| `npm run members:import` | Bring members over from another gym app's CSV file (see "Bringing in members from another gym app"). It says which database it is looking in, shows what it would do (add `-- --dry-run` to only look), and saves nothing until you type yes. All-or-nothing, and running it again with the same file adds nobody twice. Sends no texts or emails |

## Settings (environment variables)

Copy `.env.example` to `.env.local` in the main folder, next to `frontend` and `backend`. The website and the backend
commands both read that one file. Restart the app after changing it.

| Variable | Purpose |
| --- | --- |
| `AUTH_SECRET` | Signs login cookies. **Required in production** (sign-in fails without it). |
| `DATABASE_URL`, `DATABASE_AUTH_TOKEN` | Use a hosted libSQL/Turso database instead of the local file `backend/data/repwise.db` (see "Using a hosted database" below) |
| `DEMO_LOGIN=false` | Hide the one-tap demo sign-in button |
| `AUTO_SEED=false` | Don't create demo data in an empty database |
| `MESSAGING_PROVIDER` | `practice` (record the texts, deliver nothing) or `twilio` (send for real). Empty: nothing is sent. |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` or `TWILIO_MESSAGING_SERVICE_SID` | Your Twilio details, used by the Reminders feature |
| `TWILIO_WHATSAPP_TEMPLATE_SID` | WhatsApp only: the ID (`HX…`) of your approved reminder template, or `sandbox` while testing |
| `TWILIO_WHATSAPP_GROUP_TEMPLATE_SID` | WhatsApp only: the ID (`HX…`) of your approved group-invitation template. It lets the **Groups** page send the invite link itself (see "Sending the link from the website"). Not needed for SMS or with `sandbox` |
| `REMINDER_SCHEDULER=false` | Turn off the built-in 15-minute timer (use together with `CRON_SECRET`). On Netlify, Cloudflare, Vercel and AWS Lambda it turns itself off, so you don't need to set it there |
| `CRON_SECRET` | Lets your host's scheduler call `/api/cron/reminders`. Needed on Netlify and on Cloudflare: the 30-minute job uses it |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Your mail account, for the automatic emails (see "Automatic emails"). Gmail: `smtp.gmail.com`, `465`, your Gmail address, a 16-letter app password. The password stays here and is never saved in the database |
| `SMTP_FROM` | The address the emails come from. Left out it is `SMTP_USER`, which is right for Gmail. Brevo and others need it |
| `SMTP_SECURE` | `true` or `false`. Left out: `true` for port 465, `false` for the others (they switch to encryption by themselves) |
| `EMAIL_PROVIDER=practice` | List the emails on the Settings page but deliver nothing, to try it out |
| `SITE_URL` | Netlify only, and only if the reminders job's log says it can't find the website's address: the address itself (`https://…`) |

`.env.local` never goes online (it is not uploaded to GitHub). Online, the same names are set in the host's own settings
instead: Netlify's **Environment variables**, or the Worker's **Variables and Secrets** on Cloudflare.

## Using a hosted database (Turso)

By default the app keeps its data in a file on the computer it runs on. [Turso](https://turso.tech) hosts the same
kind of database (SQLite) in the cloud, so nothing in the app changes: you just give it an address and a key.

1. Sign up at turso.tech (the free plan is plenty for one gym) and create a database. Pick the location closest to
   the people using the app (Mumbai for India).
2. Copy the database's address (it starts with `libsql://`) and create a token for it. Leave "read-only" off.
3. Add these lines to `.env.local` (never commit this file), leaving the token line empty for now:

   ```
   DATABASE_URL=libsql://your-database-yourname.aws-ap-south-1.turso.io
   DATABASE_AUTH_TOKEN=
   AUTO_SEED=false
   DEMO_LOGIN=false
   ```

   Then run `npm run db:token` and paste the token when asked. Nothing shows on screen while you paste, and that is
   normal. The token is checked with the database first and saved into `.env.local` only if it works. (Typing it
   after `DATABASE_AUTH_TOKEN=` yourself works too. Never share the token, and don't paste it into a chat.)
4. `npm run db:token` ends by running `npm run db:check`, which shows where the database is, whether it can connect
   and save, how fast it answers and what is in it, and explains in plain words if something is wrong with the
   address or the token. Run `npm run db:check` again any time.
5. Run `npm run dev` (restart it if it was already running). The terminal should say `[database] Connected to the Turso
   cloud database …` (see "Run it"). Open <http://localhost:3000/login> **on this computer**.
   A new database has no gym in it yet, so the page shows **Set up your gym**: the gym's name and your name come filled
   in ("Alpha Elite Gym" and "Noor", from `BRAND` in `backend/src/types.ts`; change them in the form if you like, and the
   dashboard greets you with that name), then type your email and a password (the eye icon shows what you typed, so
   check it before you press the button: there is no second box). That creates your gym and your owner login and signs
   you in.
   Prefer a command? Run `npm run club:create` instead, answer its questions (see Commands), then sign in at `/login`.

Good to know:

- The **Set up your gym** form is shown only while the database has no gym, and only to a browser on the computer that
  runs the app (an address starting with `http://localhost`). Other devices, and a site on the internet, see a message
  that points to `npm run club:create` instead, which you run on your own computer. It is a safeguard for the first
  minutes, not a lock: someone on your own network who forges the request details by hand could get past it, which is
  why it disappears the moment the first gym exists. So create your gym first, then put the app on the internet.

- The app and the database should be in the same part of the world: every page asks the database several questions.
- To go back to the local demo database, delete (or put a `#` in front of) the `DATABASE_URL` and
  `DATABASE_AUTH_TOKEN` lines, and the `DEMO_LOGIN=false` line if you want the demo sign-in button back. The local
  file is left untouched while you use Turso.
- An address without its token stops with a plain message (in the app, in `db:check` and in `club:create`) instead of
  a bare "HTTP 401".
- To replace the token (for example if it was shared by mistake): create a new one in the Turso dashboard, run
  `npm run db:token` again and paste the new one (the old one stays in place unless the new one works), then delete
  the old token in the dashboard.
- `npm run db:reset` only ever resets the local file. To start over on Turso, delete the database in its dashboard
  and create a new one.
- Backups: Turso can restore a database to an earlier time (how far back depends on your plan). As a second copy,
  owners and managers can download CSV files of members and payments at `/api/export/members` and
  `/api/export/payments`.
- With a hosted database the app no longer needs to write to its own folder, so it can also run on hosts where the
  disk is read-only.

## How it's built

- Next.js 16 (App Router) + React 19, TypeScript, Tailwind CSS 4. No UI or chart library.
- SQLite via libSQL (`backend/src/schema.ts` creates the tables on first start).
- Money is stored as whole paise/cents. Dates are plain `YYYY-MM-DD` in the club's timezone.
- A member's status (Active / Weekly expires / Expired / Frozen / No plan) is worked out from their latest plan's end date, never stored, so it can't go stale.
- Every query is scoped to the signed-in club, so several gyms can share one install.
- Pages are in `frontend/src/app`, data changes in `backend/src/actions`, shared screens in `frontend/src/components`.
- Reminders: `backend/src/reminders.ts` works out who is due and sends once per plan, `backend/src/messaging.ts` talks
  to the provider, and `frontend/src/instrumentation.ts` starts the timer.
- Group invitations: `backend/src/groups.ts` keeps the lists, and `backend/src/group-invites.ts` sends the invite links
  through the same provider. Each person is claimed in the database before their message goes out, so two people
  pressing at once can't send the same message twice.

## Sign-in lock

Wrong passwords are written down in the database (the `login_failures` table) and, when too many pile up, signing in is
paused. A paused sign-in is refused even with the right password, so guessing gets nobody anywhere:

- the same email from the same device: 5 wrong passwords, then a 15 minute pause;
- the same email from anywhere: 20 wrong passwords in an hour, then that email is paused for up to an hour;
- one device trying many emails: 30 wrong passwords in 15 minutes, then that device is paused.

A right password clears that email's earlier mistakes from that device. The numbers are at the top of
`backend/src/login-limit.ts`. "Device" means the address the host reports for the visit (Netlify, Cloudflare and Fly.io report it;
where it isn't known, only the email rule applies). The first time the app starts with this version it adds the small
`login_failures` table to your database; nothing else in the database is touched.

## Putting it online on Netlify

Netlify runs the website only while someone is using it (there is no always-on computer), so a few things work
differently there. The app deals with them itself; this section is what is left for you to do. The steps are written
from Netlify's documentation. On your own computer, a fresh copy of exactly the files that go to GitHub (nothing from
`.gitignore`, so no `.env.local`) was installed from `package-lock.json` and built the way Netlify builds it, with the
settings given through the environment and `NETLIFY=true`, and then started. Nothing has run on a real Netlify account
yet, so the screens below come from Netlify's documentation and may look a little different. If a screen looks
different, or a step fails, copy the message and ask.

What is different on Netlify, and what the app does about it:

- **The automatic texts.** The built-in 15-minute timer can't run there, so it switches itself off. Instead Netlify runs
  `netlify/functions/reminders.mts` (in the main folder) every 30 minutes, which asks the website to send whatever is
  due. You only add `CRON_SECRET` (step 5). Texts still need a messaging account (see Reminders above).
- **The database connection.** The app reaches Turso with plain HTTPS requests instead of a live connection (same
  database, same token), because the program is paused between visits.
- **Where it runs, and why a tap can take a moment.** On the free plan Netlify runs the site in Ohio (USA), and your
  database is in Mumbai, so every question to the database crosses the ocean (about a quarter of a second each, a bit
  more for the first one after the site has been idle). The app keeps this small: most pages ask in two rounds (who is
  signed in, then everything the page shows), the menu opens on the phone itself, and a tap on a page shows its loading
  outline at once. The distance itself is what is left, and there are two ways to take most of it away:
  1. **Put the database next to Netlify.** Turso offers an Ohio location (`aws-us-east-2`,
     [list of Turso locations](https://docs.turso.tech/api-reference/locations/list)). Make a new database there, run
     `npm run db:token` for it, change `DATABASE_URL` (with `https://` instead of `libsql://`) and the token on Netlify,
     deploy again, and make your gym again (**Set up your gym**). A new database starts empty, so do this before you
     have real members; later it means copying the data across.
  2. **Pay for Netlify Pro.** Netlify's documentation says choosing the region of the site's functions is available on
     Pro and Enterprise plans (**Cloud compute → Functions → Region**, then deploy again); Singapore (`sin`) is the
     nearest to India ([Netlify: functions configuration](https://docs.netlify.com/build/functions/configuration/)).
- **Free credits.** The free plan has 300 credits a month. When they run out, **every site on the Netlify account is
  paused** until next month, and the free plan can't be topped up. A production deploy costs 15 credits, so deploy when
  you have something worth putting online, not after every small change. Look at the credit use in Netlify now and then.

Steps:

1. **Make a new Turso token first.** The one that was pasted into a chat must not be used any more. In the Turso
   dashboard create a new token for your database, run `npm run db:token` and paste it (see "Using a hosted
   database"), then delete the old token in the dashboard. Step 5 needs the new token again.
2. **Put the code on GitHub, as a private repository.** Make a free GitHub account, then a new repository, set to
   **Private**, with no README, no `.gitignore` and no licence (the folder already has what it needs). In the main
   folder run these one at a time (use your repository's address):

   ```powershell
   git init
   git add .
   git commit -m "First version"
   git branch -M main
   git remote add origin https://github.com/YOUR-NAME/YOUR-REPOSITORY.git
   ```

   If git says "Please tell me who you are", run these two lines once (your own name and email), then the `commit`
   line again:

   ```powershell
   git config --global user.name "Your Name"
   git config --global user.email "you@example.com"
   ```

   Before pushing, check that your secrets file is not in the list. This should show only `.env.example` (if
   `.env.local` shows up, stop and ask before pushing):

   ```powershell
   git ls-files | Select-String "(^|/)\.env"
   ```

   Then run `git push -u origin main` (the first time, a browser window asks you to sign in to GitHub). The file
   `.gitignore` keeps `.env.local`, the database file, `node_modules` and the build folders at home.

   **Don't drag the project folder into GitHub's website upload box** ("uploading an existing file"): the box knows
   nothing about `.gitignore`, so it would take `.env.local` too (that file holds your database token) and the huge
   `node_modules` and `.next` folders, and it accepts only 100 files at a time while this project has a little over
   100. If you do want to use that box, upload a clean copy that holds only the files Git would take (what
   `git ls-files` lists after the steps above), in two rounds of fewer than 100 files, and check afterwards that
   `.env.local` isn't in the repository. GitHub Desktop is fine (File → Add local repository, then Publish repository
   with "Keep this code private" ticked), as long as `.env.local` isn't in its list of changes.
   Later changes go up with `git add .`, `git commit -m "what changed"` and `git push`; every push to `main` makes
   Netlify deploy (see Free credits above).
3. **Make a Netlify account** at netlify.com (signing in with GitHub is easiest). Choose **Add new project → Import an
   existing project**, pick GitHub and your repository (it is enough to let Netlify see only this one repository).
4. **Build settings.** Netlify looks for sites inside the repository and lists them under **Site to deploy**: choose
   **frontend**. Then check the build settings (on that page, or later under Project configuration → Build & deploy →
   Continuous deployment → Build settings; Netlify renames its menus now and then):

   | Setting | Value |
   | --- | --- |
   | Package directory | `frontend` |
   | Base directory | empty: leave it empty |
   | Build command | `npm run build` |
   | Publish directory | `frontend/.next` |

   If `frontend` isn't listed, choose "Other (configure manually)" and fill in the same four values. The file
   `netlify.toml` in the main folder holds the build command, the publish directory and the Node version (22), so
   Netlify normally fills them in by itself. Leave "Base directory" empty: the install and the build have to start in
   the main folder, where both folders and the lockfile are.
5. **Settings.** Add these as environment variables, before the first deploy (on the same page, under Environment
   variables) or afterwards under Site configuration → Environment variables (then deploy again: a new value only
   reaches the next deploy). Type them in yourself, and never paste them into a chat. Leave the scopes on "all": the
   website reads them while it runs, not only while it is built.

   | Name | Value |
   | --- | --- |
   | `AUTH_SECRET` | a long random text (see below) |
   | `DATABASE_URL` | your Turso address, but starting with `https://` instead of `libsql://` (the rest is the same) |
   | `DATABASE_AUTH_TOKEN` | the **new** Turso token from step 1 (open `.env.local` in Notepad and copy what comes after `DATABASE_AUTH_TOKEN=`, then close it without changing anything) |
   | `AUTO_SEED` | `false` |
   | `DEMO_LOGIN` | `false` |
   | `CRON_SECRET` | another long random text |
   | `REMINDER_SCHEDULER` | `false` (the app also notices Netlify by itself; this makes sure) |

   Once you connect a messaging account (automatic texts, and sending group links from the website), add its settings
   the same way: `MESSAGING_PROVIDER`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` (or
   `TWILIO_MESSAGING_SERVICE_SID`) and, for WhatsApp, `TWILIO_WHATSAPP_TEMPLATE_SID` and
   `TWILIO_WHATSAPP_GROUP_TEMPLATE_SID`. They are described in "Settings (environment variables)".

   For the **automatic emails** (new member, renewal, cancellation), add `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER` and
   `SMTP_PASS` the same way (and `SMTP_FROM` if your mail service needs it), deploy again, then tick who should get
   emails under **Settings → Automatic emails**. The steps for Gmail are in "Automatic emails" above. On Netlify the
   30-minute job from step 7 also sends any email that could not go out straight away.

   To make a random text, run this in the main folder and copy what it prints (run it twice: one text for each secret):

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

   These values stay in Netlify. Values written in `netlify.toml` would only be used while building, not while the
   site runs, and that file goes to GitHub, so secrets never belong there.
6. **Deploy**, then open the address Netlify shows (`something.netlify.app`) and sign in with your own email and password.
   The gym already exists in Turso, so you will see the normal sign-in page. The first start adds the small
   `login_failures` table to the database (see "Sign-in lock"). The first page can take a few seconds to open.
7. **Check the texts job.** In Netlify open **Functions → reminders** and press **Run now**. The log should show
   `[reminders] 200`. If it says it can't find the website's address, add `SITE_URL` with your site's address
   (`https://…`) to the list in step 5, deploy again and run it again. Scheduled jobs run only on the published site,
   never on previews.

If something goes wrong:

- **The build stops and talks about the publish directory or `.next`.** Check the table in step 4: Package directory
  `frontend`, Publish directory `frontend/.next`, Base directory empty.
- **The site opens, but the sign-in page says it can't reach the database.** `DATABASE_URL` must start with `https://`
  (not `libsql://`), and the token must be the new one, with no spaces before or after. Fix it and deploy again.
- **Sign-in says "Wrong email or password for that club".** The practice login only exists in the practice data
  (`npm run dev:demo`), not in your real database. Your real login is the email and password you typed on **Set up your
  gym**. If you can't remember the password, run `npm run password:reset` on your computer: it uses the same
  `.env.local`, so it changes the database your Netlify site uses, and there is nothing to upload or deploy. After 5
  wrong tries from one device the sign-in pauses for 15 minutes (see "Sign-in lock"); the command also clears that.
- **A small Netlify badge floats over the screen.** That is Netlify's **Drawer**, a collaboration tool for previews
  (Netlify's documentation says it is on for Deploy Previews, and for branch deploys only if you turned it on). The app
  keeps its own buttons away from the bottom edge: the menu is at the top, and the bar that appears when you tick
  members floats above the bottom corner. To switch the Drawer off: **Project configuration → Developer settings →
  Continuous deployment → Collaboration tools → Configure**, turn the Netlify Drawer off and save
  ([Netlify: troubleshoot the Drawer](https://docs.netlify.com/deploy/review-deploys/netlify-drawer-for-feedback/troubleshoot-the-netlify-drawer/)).
- **Functions doesn't list `reminders`.** The job is the file `netlify/functions/reminders.mts` in the main folder.
  Copy what the deploy log says about functions and ask. Meanwhile, any free scheduler service can do the same job:
  have it call `https://YOUR-SITE.netlify.app/api/cron/reminders` every 30 minutes with the header
  `Authorization: Bearer <your CRON_SECRET>` (cron-job.org can do that).

## Putting it online on Cloudflare

Cloudflare can run this website as a **Cloudflare Worker**. It is the other way to put the site online: if your Netlify
site works for you, you don't need this. Use one of the two at a time. Nothing that Netlify uses was changed to make
this possible, and the Cloudflare files do nothing unless Cloudflare builds the site.

**Read this first: it needs Cloudflare's paid plan.**

- Signing in checks the password with bcrypt, which is slow on purpose: about 0.07 to 0.08 seconds of processor time on
  the computer used here. Cloudflare's **Free** plan allows a Worker only **10 milliseconds** of processor time per
  request, so on the Free plan I expect every sign-in to be stopped by Cloudflare with a "resource limits" error. The
  **Workers Paid** plan costs a minimum of **$5 a month** for the whole Cloudflare account, allows up to 30 seconds of
  processor time per request by default, and includes 30 million milliseconds of processor time a month, far more than a
  gym's sign-ins and page views use ([Cloudflare: pricing](https://developers.cloudflare.com/workers/platform/pricing/),
  [limits](https://developers.cloudflare.com/workers/platform/limits/)). I could not try a real Free account, so the
  Free-plan part comes from Cloudflare's published limit and my own measurement.
- If $5 a month is not what you want, stay on Netlify, which is free.

**What was tried here, and what wasn't.**

Tried, on a Windows computer, with no real data and no Cloudflare account:

- A clean copy of exactly the files that go to GitHub was installed from `package-lock.json` and built with
  `npm run build:cloudflare`.
- The result was started with `wrangler dev` (and again with `npm run preview:cloudflare`), which runs the same engine
  Cloudflare uses (workerd), next to a pretend Turso database on the same computer. In a browser: **Set up your gym**, signing in and out, wrong passwords and the
  sign-in lock, plans, a member with a payment, every staff page, the CSV downloads, a member photo, the app icons,
  Settings, the automatic emails (sent to a pretend mail server) and the 30-minute job (it ran and answered `200`).
- Gmail's and Brevo's real mail servers answered from that engine (see "Automatic emails").

Not tried: anything on a real Cloudflare account. That means the build on Cloudflare's own build machine (it runs Linux,
the computer here runs Windows), the upload, the Paid plan, the 30-minute trigger, the **Variables and Secrets** screens,
your real Turso database reached from Cloudflare's network, a real text or email, and many people at once. Treat the first
deploy as a first try: if the build log shows an error, copy it and ask.

What is different on Cloudflare, and what the app does about it:

- **The automatic texts and emails.** The built-in 15-minute timer can't run there, so it switches itself off. Instead
  Cloudflare runs the job set in `wrangler.jsonc` (`*/30 * * * *`: every 30 minutes, in UTC time) through
  `frontend/custom-worker.ts`, which asks the website to send whatever is due. You only add `CRON_SECRET` (step 5).
- **The database.** The app reaches Turso with plain HTTPS requests, as on Netlify (same database, same token). A Worker
  has no local file to fall back on, so a missing `DATABASE_URL` shows a message that says so, and demo data is never
  created there.
- **The sign-in lock** goes by the visitor's address that Cloudflare adds to every request (`cf-connecting-ip`).
- **Size.** The finished Worker is about 2.4 MB compressed. Cloudflare's limit is 3 MB on the Free plan and 10 MB on
  Paid ([Cloudflare: limits](https://developers.cloudflare.com/workers/platform/limits/)).

Steps:

1. **Put the new files on GitHub**, the way step 2 under Netlify describes (and with the same warning about
   `.env.local`). The new files are `wrangler.jsonc`, `frontend/custom-worker.ts`, `frontend/open-next.config.ts` and
   `backend/scripts/cloudflare.cjs`. Changed: `package.json`, `frontend/package.json`, `package-lock.json`,
   `frontend/next.config.ts`, `frontend/tsconfig.json`, `.gitignore`, `.env.example`, this README and five files in
   `backend/src` (`runtime.ts`, `login-limit.ts`, `paths.ts`, `db.ts`, `mailer.ts`).
2. **Switch the Cloudflare account to the paid plan.** In the Cloudflare dashboard open the **Workers plans** page and
   choose **Workers Paid**. (I could not check the exact click path; Cloudflare renames its menus now and then.)
3. **Check the Worker's name.** The first setting in `wrangler.jsonc` (main folder) is `"name": "alpha-elite-gym"`.
   It must be **exactly** the name your Worker has in the Cloudflare dashboard (**Workers & Pages**, in the list of
   Workers). If the two differ, the build stops with a message about the name: change that one line to the dashboard's
   name and push again ([Cloudflare: troubleshooting builds](https://developers.cloudflare.com/workers/ci-cd/builds/troubleshoot/)).
   Cloudflare may also offer a pull request on GitHub that fixes the name for you.
4. **Build settings.** Open your Worker, then **Settings → Build** (Cloudflare renames menus now and then), and set:

   | Setting | Value |
   | --- | --- |
   | Build command | `npm run build:cloudflare` |
   | Deploy command | `npx wrangler deploy` (the default: leave it) |
   | Root directory | `/` |

   Only the Build command changes. `npm run build` makes the Netlify version of the site, so the file the Worker needs
   (`frontend/.open-next/worker.js`) would never be made and the deploy step would stop
   ([Cloudflare: build configuration](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)).
5. **Settings the site needs.** In the Worker open **Settings → Variables and Secrets**. This is the place for values the
   running site reads. (The **Build** section has its own "Variables and secrets", but those exist only while the site is
   being built, which is not what you want here.) Add:

   | Name | Type | Value |
   | --- | --- | --- |
   | `AUTH_SECRET` | Secret | a long random text |
   | `DATABASE_URL` | Text | your Turso address, but starting with `https://` instead of `libsql://` |
   | `DATABASE_AUTH_TOKEN` | Secret | your Turso token |
   | `CRON_SECRET` | Secret | another long random text |

   `AUTO_SEED` and `DEMO_LOGIN` are already set to `false` in `wrangler.jsonc`, so you don't add them. For texts and
   emails add `MESSAGING_PROVIDER`, `TWILIO_…` and `SMTP_…` the same way (the names are in "Settings (environment
   variables)", and for Gmail see "Automatic emails"). Make a random text the way Netlify step 5 shows. Type the values
   in yourself and never paste them into a chat. `wrangler.jsonc` has `keep_vars` switched on, so values you add on the
   dashboard are kept when Cloudflare deploys again.
6. **Build and open it.** Push to GitHub (Cloudflare builds again by itself), or retry the failed build from the
   Worker's **Builds** list. The first build installs about 400 packages and can take a few minutes. Then open the
   `….workers.dev` address Cloudflare shows and sign in with your own email and password. The gym already exists in
   your Turso database, so you will see the normal sign-in page.
7. **Check the 30-minute job.** In the Worker open **Settings → Triggers**: it should list a cron trigger
   `*/30 * * * *`. A new trigger can take up to 15 minutes to start
   ([Cloudflare: Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)). After it has run,
   the Worker's logs (**Observability**) should show `[reminders] 200`.

If something goes wrong:

- **The build says the name doesn't match.** Step 3.
- **The build stops after the build command, saying a file is missing.** The Build command is probably still
  `npm run build`. Step 4.
- **Signing in fails with a "resource limits" error.** The account is on the Free plan. Step 2.
- **The site says `DATABASE_URL` is not set.** The values are missing or in the wrong place (the Build section instead of
  **Settings → Variables and Secrets**). Step 5, then build again (step 6).
- **Sign-in says "Wrong email or password for that club".** The practice login only exists in the practice data, not in
  your real database. Your real login is the email and password you typed on **Set up your gym**. If you can't remember
  the password, run `npm run password:reset` on your computer: it uses the same `.env.local`, so it changes the database
  your Cloudflare site uses, and there is nothing to deploy.
- **An email says it could not reach the mail server.** Cloudflare blocks mail port 25: use 465 or 587 (see "Automatic
  emails").
- **npm says "4 moderate severity vulnerabilities".** They sit in a build-time tool inside the Cloudflare adapter
  (terser, which shrinks code while the site is built). It never runs in the live site, and npm's suggested "fix" would
  swap the adapter for a much older version, so I left it alone.
- **A build on Windows says OpenNext is "not fully compatible with Windows".** That is the adapter's own note about
  building on Windows. Cloudflare builds on Linux.

Trying it on your own computer (optional): `npm run preview:cloudflare` builds the Worker and starts it in Cloudflare's
own engine at <http://localhost:8787>. It reads its settings from a file called `.dev.vars` in the main folder, one
`NAME=value` per line (`AUTH_SECRET`, `DATABASE_URL` starting with `https://`, `DATABASE_AUTH_TOKEN`, `CRON_SECRET`).
`.dev.vars` is in `.gitignore`, so it never goes to GitHub. Use a throwaway database for this, not your real one.

## Before you use it for a real gym

- Set `AUTH_SECRET`, `DEMO_LOGIN=false` and `AUTO_SEED=false`, start with an empty database, then make your club and owner account: open `/login` on the computer that runs the app and fill in **Set up your gym**, or run `npm run club:create` (see Commands). Add your plans under **Plans** and you can start adding members. (If you use the command, answer its questions rather than giving `--password` on the command line: a typed-in password stays in your shell history, and if it did, change it in **Settings** after signing in.)
- Don't use the practice email or the practice password for your real owner login: both are written in the code. Use
  your own email and a password only you know. If you already did, `npm run password:reset` changes both.
- Put it behind HTTPS and back up the database (`backend/data/repwise.db`, or your hosted database).
- Sign-in is protected against password guessing (see "Sign-in lock"); there is nothing to switch on.
- To use Reminders for real, connect a messaging account (see above) and check the SMS rules where you live. The same
  account lets the Groups page send invitation links by itself.
- To use the automatic emails, connect a mail account (see "Automatic emails") and tick who should get them in Settings.
- Removing a member (owner and managers only) deletes their payments too, so the **Revenue** totals of past months go
  down by that money. Keep ex-members as they are (they show under **Expired**) unless they were added by mistake.
- Photos are stored in the database (square 400px JPEGs). Move them to file/object storage if you expect many thousands of members.
- Payments are recorded by staff; there is no online payment gateway yet.

## Not built yet

Member-facing app (check-in, booking, own profile), class scheduling and booking, door access,
marketing website, AI assistant, online payments, delivery tracking and reading replies for Reminders.
