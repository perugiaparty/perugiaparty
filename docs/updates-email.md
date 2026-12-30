# "Get notified" email: how it works and how to switch it on

Off until `UPDATES_MAIL` is `on`. Matt types every password and secret. Never put one in chat, in a file or on GitHub.

1. No event open (Matt, 30 Dec 2026): someone leaves an email and is on the list at once. No email. The first news sent while the event is OPEN for sign-ups is also their invitation: its button confirms the address (`confirmed_at`) and opens the sign-up. News sent without an open event only goes to confirmed people.
2. An event is open: they get one email with one button, Confirm. Someone who had stopped also has to click in an email first.
   Until they click, nobody gets more than one email. `updates_sent` with `news_id` 0 stands for the sign-up or confirm email.
3. Every email has a "Stop emails" link. Gmail also shows its own unsubscribe link.
4. Who never confirms is deleted 30 days after that one email, or after a year without one. Who stops is deleted after 30 days.

Limits: 3 emails a day per address, 10 tries in 10 minutes per connection, 200 sign-ups a day without an event, 200 emails a day in total (the Gmail part stops at 300, login codes included).

## Test on this computer
- Without Google: `node tools/updates-site.mjs --tryout`. The email shows in the window.
- With the real Gmail: do steps 1 to 6 of part A in `docs/email-login.md` (branch `email-login-test`) once, then run `node tools/updates-site.mjs`. It asks for your own email, the client ID and the secret, and opens Google for one tap on Allow. Mail goes only to that address and info.perugiaparty@gmail.com. Open it on this computer.

## Live, only after Matt's yes
1. Back up the live database and run `migrations/0003_updates_list.sql`.
2. Add the secrets `AUTH_SECRET`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN` and the setting `GMAIL_FROM`. Keep `AUTH_SECRET` the same afterwards: a new one breaks the old stop links.
3. Check that both Turnstile values are filled in. Without them nobody gets an email. The check has not been tried in a real browser yet.
4. Load `/updates.js` on the page and remove the "Mockup" line.
5. Update the privacy page: "If you leave your email for updates, we store it with your language and the time you confirmed, and send you our events through Gmail. You can stop with one tap; we then delete your address within 30 days."
6. Merge, set `UPDATES_MAIL` to `on`, sign up once with a real phone.

## News to everyone
The admin panel writes one row in `updates_news` (query `news_send` in `docs/accounts-admin.sql`). The site then sends it by itself, 20 people a minute, at most 250 emails a day, never twice to the same person. If the day is full, the rest goes out the next day.

## The emails
All in `src/updates.js`, in English and Italian. Each one is a poster (photo with the title in Anton), one line with date and time (Matt took the price out), one button, the same four photos (open bar, dress up, DJs, new people) and a small "Stop emails". Matt found more than that cluttered, so add no other rows or links. No confetti, megaphone, coupon or white ticket: Matt found those not professional (24 Dec 2026).
1. `confirmMail`: no theme out. Now only for someone who had stopped, or when Gmail failed the first time. Big logo, one sentence, Confirm.
2. `signupMail`: a theme is out. Facts from the database, missing ones are left out.
3. `newsMail`: "the next theme is out" to the whole list. The name of the theme, and under it a photo in the colour of that theme (Matt does not want the flyer itself in the email). The colour is read from the flyer. In the admin's browser: `ppTheme("/mail/news.jpg", name, flyer)` from `public/mail-title.js`, saved with `theme_save` (STILL TO BUILD in the real admin panel, and let Matt pick another photo there). `name` is the event name, or the news title when that already holds the name; the Italian title needs its own one. Without it: the name in normal bold letters above the red photo.
4. `discountMail`: 5 euro off, as a friendly thank you with who we are and why (Matt, 24 Dec 2026), see below.

Pictures are inside the email (`src/mail-pictures.js`, made with `node tools/mail-pictures/make.cjs <empty folder>`). The poster with the theme name is drawn in the admin's browser: load `public/mail-title.js`, call `ppPoster("/mail/sign.jpg", name)` (and `ppPoster("/mail/off.jpg", name, "5€ off")` or "5€ sconto") and save it with `poster_save` in `docs/accounts-admin.sql`. STILL TO BUILD in the real admin panel. Without a poster the email shows the photo and the name in normal bold letters.
Gmail on iPhone turns white text black in dark mode. Two extra boxes (`gs`, `gd`) turn it back: hteumeuleu.com, "Fixing Gmail's dark mode issues with CSS Blend Modes".

## Five euro off, once per person
- Decided by Matt, 24 Dec 2026: everyone who ever signed up for an earlier event gets it by itself, once per person. No link needed, no work in the admin panel.
- "Signed up before" means: a request for an earlier event in `guests` with the same Instagram, whatever happened to it, or ticked as "came before". Blocked people cannot sign up at all.
- `giveOffer` runs when someone signs up (form or one tap). The 5 euro belongs to the Instagram, and nobody gets a place without proving that Instagram, so it cannot be passed on. No place in the end: it moves to the next event. Paid and came: gone for good. A free ticket does not use it up.
- A guest that the admin adds by hand does not get it by itself.
- The email goes out by itself, once ever, when an event is open: only to people on the updates list whose email is proven to belong to an earlier guest. The live database had no emails on 24 Dec 2026 (179 people), so this starts empty. The 5 euro does not need the email.
- `guests.price` stays the full ticket. The 5 euro comes off in `payable` and on the ticket page. When checking a payment, use `offer_due`: the current admin panel does not know about it yet.
- The new website must load `/off.js`, like `public/index.html` does now: it shows the note when they come from the email.

On the test site (`tools/updates-site.mjs`), press Enter in the window to get all four as examples.

## No codes
Confirming an email is one click on the link, never a code (Matt, 24 Dec 2026). The mockup shows this for the sign-up and the login too. The branch `email-login-test` still uses codes: change that when it is merged. A login link must work once, for a short time, and only after a tap on the page, because mail programs open links by themselves.
