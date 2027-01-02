# 🪺 Roost

**Commission & residual intelligence for insurance agents — 100% local, zero dependencies.**

Roost turns a folder of weekly commission-statement PDFs into an interactive
dashboard: earnings over time, new business vs. recurring residual, carrier and
policy breakdowns, downline overrides, convention-trip progress, retention
analytics, and forward projections. It runs entirely on your own machine as a
small Node server — no accounts, no `npm install`, and your statement PDFs never
leave your computer.

Three ways to use it, all running the same code and showing the same numbers:

| | What it is | Get it |
|---|---|---|
| **Windows app** | Roost in its own window, with a tray icon, Start-with-Windows and automatic updates. No Node install. | [`Roost-Setup.exe`](https://github.com/lostak/roost/releases/tag/desktop) |
| **Android app** | Roost on your phone, synced from your computer through a cloud folder. No Claude or Google sign-in needed. | [`Roost.apk`](https://github.com/lostak/roost/releases/tag/android) |
| **Local server** | `Start-Roost.bat` / `node server.js`, viewed in your browser. For development. | this repo |

![Roost home: book value, residual and money-on-the-table cards](docs/screenshot-welcome.png)

<sub>Screenshots use a made-up demo book (`docs/demo-data.js`), not real client data.</sub>

---

## Table of contents

- [Why Roost](#why-roost)
- [Features](#features)
- [Screenshots](#screenshots)
- [Quick start](#quick-start)
- [Adding statements](#adding-statements)
- [Roost on your phone](#roost-on-your-phone)
- [Configuration](#configuration)
- [Convention points](#convention-points)
- [Folder layout](#folder-layout)
- [How it works](#how-it-works)
- [The dashboard, view by view](#the-dashboard-view-by-view)
- [Excel export](#excel-export)
- [Releases & updates](#releases--updates)
- [Privacy & security](#privacy--security)
- [Troubleshooting](#troubleshooting)
- [Design principles](#design-principles)
- [Testing](#testing)
- [License](#license)
- [Setup from scratch](#setup-from-scratch)

---

## Why Roost

Carriers and FMOs hand you commission statements one PDF at a time. Individually
they tell you what you got paid this week; together they tell you how your book
is actually doing — but nobody gives you that view. Spreadsheets go stale, and
portals only show their own slice.

Roost reads **every statement you've ever saved**, understands the structure of
each one (new business, residual, chargebacks, pending, writing agents), and
rolls them up into a single picture of your business that updates the moment you
drop in a new statement. Because it's a self-contained local app, it works
offline, costs nothing to run, and keeps sensitive client and commission data on
your machine.

## Features

- **Reads statement PDFs directly** — a custom, dependency-free PDF text
  extractor pulls the data out of each statement; no copy-paste, no manual entry.
  Handles both the older single-line statement layout and the newer (2026) ASB
  column layout, and the parser reads each statement's own column header so it
  adapts if the grid shifts in a future format.
- **In-browser upload** — drag statement PDFs onto the page and they're dated,
  named, and filed into the right year folder automatically. Duplicates are
  detected and skipped.
- **Lists from any company** — drop in the CSV or Excel file from a company's own site (UnitedHealthcare, Humana, Aetna,
  Devoted, anyone's) and Roost finds the client, the policy, the plan, the pay date and the money by itself, then shows you
  how it reads before anything counts: its total against the list's own, a line of each kind, every line it leaves out and
  why. Chargebacks written without a minus are taken off, a list that pays policies your other statements already pay says so,
  and the next list like it needs no answers. Dates of birth, Medicare and Social Security numbers are never kept
  (`sheetread.js`). It's filed as a plain PDF with the others. Same as HiStak.
- **Statements from a mail on the phone** — share the PDF to Roost for Android: it's in the book on the phone at once, and
  filed on the desktop as soon as it answers.
- **File organizer** — the Review page can re-read every statement and rename /
  re-file any that were named wrong or dropped in by hand (e.g. a Nov-2024
  statement saved as `11-14-25.pdf`), filing each as `<year>/M-D-YY - Agent Name.pdf` from the
  date inside the PDF. Preview first, then apply; true duplicates are removed and
  nothing else is deleted.
- **Sample numbers** — with no statements yet, "Look around with sample numbers" opens the whole app on a made-up agent's
  book set around today (`samplebook.js`): for that tab only, with nothing saved or sent, until "Use my own statements"
- **Guided tour** — a short, skippable walkthrough teaches the app once the first statements are in
  and can be reopened anytime from the **?** button in the top bar.
- **Color themes** — six hand-tuned accent themes (picker in the top bar), each
  readable in both light and dark; the logo adopts the chosen theme.
- **Policy type drill-down** — every policy is classified by line of business
  (Medicare Advantage, Med Supp, Annuity, Life/Final Expense, etc.); click a type
  or product in the Policies view to see all policies of that kind.
- **Find it, keep your place, take it with you** — every view has its own address
  (`#/policies`, `#/client/<name>`), so a refresh keeps you where you were, a view
  can be bookmarked, and Back/Forward (including the Android back button) step
  through the views you visited. Press `/` to jump to the page's search box
  (Ctrl/⌘-K for everything else). The Policies and Clients tables download as CSV
  with your search and filter applied (all matching rows, not just the first
  page), and say plainly when nothing matches, with a one-click way back.
- **Client search** — tap **Search** in the top bar from any view (Ctrl/⌘-K on the desktop) and
  type a client's name, a policy number (the last few digits are enough), a carrier or a product.
  Typos are forgiven (`smaple alcie` finds *Sample, Alice*). The top matches show whether the client's
  policies are still paying and their latest payment; pick one to open the client, with the policy
  that matched highlighted. Clients you opened lately are listed before you type, and on the phone
  the back button closes the search.
- **Client history** — a client's page shows everything their policies did, newest first and grouped
  by year: when each policy was written and for how much, residual as runs ("10 payments of $22.25",
  *still paying*), amounts that went up or down (*down from $20.67*), gaps where residual didn't come in,
  chargebacks, residual that stopped, rewrites into a newer policy (one tap shows that policy), and a
  Medicare Advantage policy waiting for its first residual in January. Above it, *Coming up & to check*
  lists the client's next policy anniversaries and anything Carrier Check flagged on their policies. Tap
  a policy (a chip, or its row in the Policies table) to see just that policy; the history downloads as
  CSV, ready for a client call or a carrier dispute.
- **Grow, in dollars** — `#/grow`: what is worth doing next from your own book, the biggest first. What carriers owe you
  (missed, short or late) counts whole; clients to keep count at the rate your own policies stop or are taken back; a new
  sale counts what one usually pays you in its first year, times the yeses you expect (1 in 20, 10 or 5; your own record
  once five are settled). Each line says how it was counted and makes the call list or opens the page with the names. Home
  shows the first three. Same as HiStak.
- **Time range for the graphs** — one tap above the pages whose graphs run over time: all, the last 12 months,
  one of the newest three years, or dates of your own, by week, month, quarter or year. One switch for every page;
  each graph has one scale. Empty periods show as gaps, a pick moves along with new
  statements, and a refresh keeps it. Tables, figures, goals and reports keep their own periods. Same as HiStak.
- **The year ahead**: once every statement of a year is in, Forecast shows where the next one is heading at your pace,
  with the same figure as the Income planner: what comes from the policies you have and what from new ones. What
  you write in the month you are in is counted too, as it pays the month after: a made-up book whose year is known
  to the dollar comes out within 2.5% of it, whatever day of the year you look. The fall
  is counted as the fall (how many times as many Medicare Advantage and Part D you write from October to December, and
  whether your carriers pay those at once or in January), and renewals from the January they start. `known-future.test.js`
  cuts made-up books off on any day and holds Forecast, Goals, the planner and Projections against what the next years paid.
- **Statement-quality warning** — every statement is checked as it's read: line items that don't add up
  to the printed net pay, no date, nothing readable (an unrecognized layout or a scanned image), or mostly
  unrecognized carriers. A statement that reads with low or medium confidence is still filed, but the
  upload list flags it ("parsed with low confidence — review it") and an amber banner above the dashboard
  lists each one with what looked off, until it's fixed. The same checks feed the Review page. Same as HiStak.
- **Fits a phone and a laptop** — on a phone every wide table (Clients, a client's policies, Policies,
  Cash Flow, Retention, Chargebacks, Downline, Convention, Audit, the Overview years...) shows each row as a
  small card: the name and headline number on top, then labelled values three across, so nothing scrolls
  sideways. The phone top bar is one row: menu, Search, Upload, and **⋯** for the rest,
  each with its name. A page opens on its figures: one line says what it is for, and **More** opens the whole text. On a 1280px laptop
  the same tables fit their card: long carrier names are cut with the full name on hover, product-line chips
  wrap, and a client's page says "All written by ..." once above the table instead of repeating it on every
  row. Same layout as HiStak.
- **A menu that stays short** — Home, Overview, Review and Follow-ups, then three sections: **Money** (Pay:
  month summary, pay calendar, Carrier Check, disputes, pay rates, chargeback watch; Production; Taxes & costs:
  taxes, Year-End & 1099, expenses, cash flow), **Book** (Book: value, retention, carrier scorecard, policies, audit; Outlook, with
  goals, AEP & OEP, Ready to sell and the convention trip; Analysis) and **Clients** (clients, annual reviews, referrals, Turning 65, prospects, plan changes, always
  showing). One group is open at a time, on the phone too, and each has an overview page with a card per page.
  Search shows where each page sits ("Money › Pay") and finds pages by their group ("taxes"). Home's *Dig
  deeper* follows the same three sections. Old addresses still work (`#/cat-records` opens Book). Same as HiStak.
- **Standard keys, right-click and rows that line up** — Ctrl+C / X / V / A / Z / Y work in every field and on any
  selected text, and right-clicking a field or selected text gives Cut, Copy, Paste and Select all (greyed out when they
  can't apply; the Windows app draws the same menu, as a browser does). **F5** or **Ctrl+R** (and the Refresh button)
  fetch your numbers again and redraw them where you are: the same page, the same client, the same scroll and what's
  typed in a search box, with no full reload (Ctrl+Shift+R still reloads everything). **Esc** closes the open dialog or
  menu, **Enter** submits a one-line form, **Ctrl+F** or **/** goes to the page's search box (or Search where a page has
  none), and none of these fire while you type in a field. On a phone **Back** does the same: it closes the open sheet, box or menu, and turns the page only when nothing is open. Every row of a table or list is the same height as its
  neighbours: long names and notes are cut with an ellipsis (full text on hover) instead of making some rows taller,
  on a phone too. `hotkeys.js` and the row-height rules are the same as HiStak's.
- **Little things** — download any chart as a PNG (hover the chart), click a
  summary KPI to jump to its detail section, a mobile back-to-top button, and a
  Contact / feedback form (bug reports & feature requests).
- **What changed this month** — the Overview explains why this month's pay is up or down from
  last month: how much came from new business, residual, chargebacks and bonuses, then the
  policies behind it. Residual that started paying, residual that didn't come in (marked *paid
  again later* when it was just timing, *charged back*, or *no payment since* when it's worth a
  call), every clawback, and new business by carrier with the application count. Step back
  through the last year of months; a month still filling in is compared against the same number
  of statements from the month before, so half a month never looks like a crash. Home sums it up in
  one line ("October pay up $412 vs September: 3 new MA apps, 1 chargeback") that opens the card, and
  the card has its own address: `#/changes` for the latest finished month, `#/changes/2026-08` for
  another, so a bookmark, the weekly digest or the phone can link straight to it.
- **Getting started** — a checklist at the top of Home takes a new book from its first statements to a
  dashboard worth trusting: add your past statements (a year makes retention and trends reliable), clear the
  Review list, set your convention level and set this year's goal. Each step ticks itself off from what Roost
  already has; the optional ones can be skipped ("That's all I have", "Not with ASB"), and the card can be
  hidden (Search → "Getting started" brings it back). The same checklist as HiStak's.
- **Agenda: everything with a day on it, on one list** — `#/agenda`, under Follow-ups in the menu, and **The week
  ahead** card at the top of Home. Every dated thing the other pages know, by day, the late ones first: reviews booked
  and call backs, prospects' next steps, birthdays and client anniversaries, Medicare Advantage passing its 90 days,
  Turning 65 windows opening and closing (and the day to sign up by), commissions due on Applications, disputes to
  chase, each carrier's residual (due, expected, late), estimated tax payments, licenses and E&O that run out, the days
  advances stop being at risk, and the Medicare calendar (OEP, ANOCs, AEP). A to-do past its day stays as late for 30
  days (90 for money owed and licenses); a day only worth knowing goes once it's passed. Two weeks of day chips to jump
  by, a To do / Everything switch, kinds to hide (remembered), a badge in the menu for what's late or due today, and a
  tap opens the row where it lives. **Add to calendar** saves the list as an .ics file with a reminder the morning
  before each to-do; saved again later, the same events update instead of doubling. CSV and Print/PDF too. Nothing
  another page knows is typed twice; `agenda.js` and its test are the same file in Roost and HiStak.
- **Your own to-dos, typed in plain words** — **+ To-do** on the Agenda, Home's week ahead, a client's page, Call mode
  and Search. One line, "call Alice Sample Thursday 2pm about her dental card", is read as you type: the day, the time,
  how often ("every 3 months") and which client (two with the name: it asks which). They sit on the Agenda with
  everything else, stay until marked done however late, and a repeating one moves to its next day; Undo on every
  change. One with a time goes into the calendar file at that time. Each client can also have a **Good to know** note
  ("prefers mornings"), shown on their page and in Call mode as you call. Saved in the profile, with a coded id where
  the client's name was typed. `todos.js`, its page block and its test are the same in Roost and HiStak.
  One with a time can remind you when it comes (*Remind me at 2:15 PM* in its box; off until turned on, per device),
  with Call, Done and *In 10 min*: on the phone also with Roost closed or after a restart (`Reminders.kt`; a locked
  phone doesn't show whom it is about), on a computer while Roost is open.
- **Appointments, confirmed before you drive there** — **+ Appointment** on the Agenda, on a prospect's row, in Search and
  in Call mode. One line, "meet Alice Sample Thursday 2pm at 12 Oak St", is read as you type: who, when, how (their
  home, your office, by phone, on video, elsewhere) and where. The place opens in maps and goes in the calendar file.
  It offers a text to confirm the time, in your own words if you like; **Confirm** and **They said yes** show who still
  has to answer, and moving it to another time asks again. The reminder comes an hour before. Once its time has come
  it asks *How did it go?*: a no-show brings the text for a new time, and puts a prospect back on the call list, and
  one that was kept offers to log the drive there, with the miles it was the last time. The
  card on the Agenda says how many were kept in the last 90 days. Each has a **meeting sheet**: one page to print or read on the phone, with what they have, the Scope of Appointment, open to-dos, what to ask, which details are missing and lines to write on, and nothing about pay (any client has one on their page). **To my calendar** saves one or all of them as a calendar file (`test/meetsheet.test.js`). A prospect's next step is their appointment, so
  nobody is told to call them before it. Nothing is sent by the app itself. `test/appts.test.js`; the same in Roost
  and HiStak.
- **A page to give a client** — *On paper* on their page: what they have, when to call you first, the dates that matter and
  how to stay safe, in large letters, in English or Spanish (a label that says Spanish picks it). For one, or for a whole
  list from its letters. No pay, no numbers, and nothing about January to March (`test/coverage.test.js`).
- **Clients who prefer Spanish**: with a label that says Spanish, the ready-made texts, emails, letters and appointment
  messages are written to them in Spanish. Each can be reworded in both languages (Keep in touch, a call list, a letter,
  an appointment).
- **A handover file** — on Book value, *If you couldn't work*: what the book pays a month, whom to call, the first week's
  steps, each carrier with what its contract says about the pay, licenses, what's promised in the next 30 days and the
  clients, printed for your family or the agent who would step in. Most of it comes from the statements; the rest you type
  once. It asks where the passwords are, never for them (`ready.js`, `test/handover.test.js`).
- **Offer times in one text** — in an appointment's box when there is no time yet, and after a no-show: three free hours of
  your week (*My hours*, Monday to Friday 9 to 5 until changed), an hour and a half clear of your appointments, never on
  a holiday, never one you offered someone else. **Another** swaps one for the next free hour. Sent, it waits on
  tomorrow's Agenda; a tap on the one they picked makes the appointment, already confirmed. `todos.js` (`freeTimes`),
  `test/appts.test.js`; the same in Roost and HiStak.
- **Drives and costs in one line** — Expenses, `#/expenses` (also Home, Search, a client's page, and *Log a drive or cost* under a long press on
  Roost's Android icon). Type it the way
  you'd text it: "34 miles to Alice Sample and back", "41,200 to 41,234 to the bank", "lunch with Bo 38.50", "Facebook
  ads $120 yesterday". Miles count at the IRS standard rate of their day (76.5¢ in 2027, 76¢ from July 1, 2026; a drive
  you've made before fills in its miles), a business meal counts half on taxes, and gas and repairs are kept but not
  added, because the rate per mile already holds them. The year's log adds to what you typed as totals, and Taxes,
  Estimated tax and Year-End read both. It marks a cost of $75 or more (and any hotel) with no receipt, works out the
  share of the car's miles that were for work, and saves a mileage log (day, where, why, miles) and a list of costs as
  CSV for whoever does your taxes. Undo on every change. Saved in the profile, a client by a coded id. `costs.js`, its page
  block and its test (`test/costs.test.js`) are the same in Roost and HiStak.
- **Costs that log themselves** — in the same box: "dialer $89 every month since August", "E&O $540 every year on Mar 3",
  "leads $250 every 2 weeks", or pick Repeats. It's saved once and counted on each of its days, so nothing has to run (or
  be on) that day; a cost for the 31st falls on the last day of a shorter month. Expenses says how many there are and what
  they come to in a month, with the next of each. Change one from that day on (a new price) or only that one (its receipt),
  skip one, or stop; what's logged stays, and every change has Undo. Typing one by hand that already logs itself says so.
- **Costs from a bank or card statement** — Expenses, *From a bank or card statement*: pick the file your bank's site gives
  you (CSV, QFX, OFX or QBO) and tick what was for work. It's read on the device and sent nowhere; only what's ticked is
  logged. Charges stand by place ("Zoom, 3 times, $89.97"), the ones logged before are ticked already with their kind, and
  what's in the log, payments, transfers and refunds are left out, so the same file twice adds nothing twice. Open a place
  to take only some of its charges or change the kind. One Undo takes them all out again. `bankread.js` knows the columns
  and signs of Chase, American Express, Citi, Capital One, Discover, Apple Card, Bank of America, Wells Fargo and US Bank,
  works out the rest from what the lines say, and is held to all of them by `test/bankread.test.js`.
- **Tax time** — Year-end, *On your Schedule C*: the year's income and costs on the lines of the form (advertising, car, contract
  labor, insurance, licenses, half of the meals…), to the same cent as Expenses and Taxes. It says what's still missing: a
  receipt, the car's miles, a 1099-NEC you owe someone you paid. A room at home used only for work goes on by its square
  feet (Expenses; the IRS's $5 each, up to 300, for the months it was used) and lowers the tax estimates too. *Everything for your tax preparer* makes one ZIP on the
  device: a summary to open or print, income, costs and the mileage log as spreadsheets, and every receipt photo. The lines
  and the 1099-NEC limit ($600 through 2025, $2,000 for 2026) are in `costs.js` and `coOwe1099`; `test/schedulec.test.js`
  holds 400 made-up years to the cent.
- **Did the pay arrive?** — Monthly summary, *Did it arrive?*: pick your bank's list of deposits (CSV, QFX or OFX) and every
  paycheck on your statements is looked up in it, a few days either side. It names the ones that never came, came as another
  amount, or came with no statement here, and leaves the newest ones time to land. Who pays you is learned from the exact
  amounts; two paychecks sent as one count as both. The file stays on the device.
- **Record a drive as you go** — in the same box on a phone. The miles are counted from where the phone is and wait in a
  strip at the top of every page until they're logged: say where to, or tap one of today's clients. Standing still adds
  nothing, a wrong reading is left out, and a stretch without a signal counts as the straight line (and it says so).
  On Android the phone counts with the screen off too (`DriveService.kt`, `DriveMeter.kt`; a notification shows the
  miles, with *Stop and log*), and a restart loses nothing. Only the miles are kept, never the way, and nothing
  about the place leaves the phone. `costs.js` and `DriveMeter.kt` are held to the same made-up drives
  (`test/fixtures/drive-cases.json`).
- **The answer first, the form under it** — Taxes opens on what to pay and by when, Expenses on what you kept. What they are
  worked out from stands below, folded to one line that says what is in it ("Single · $139,087 income · 4.4% state tax");
  press it to change something. A figure you typed that no longer fits your statements is said above the payment.
- **Each tax year with its own figures** — Taxes, Estimated tax, Year-End and Cash Flow use the IRS's brackets and
  standard deduction and Social Security's wage base of the year they are about (2025, 2026 and 2027 are in; a year without
  its own takes the nearest and says so). Every November the next year's go into `TAX_YEARS` in both repos;
  `test/taxes.test.js` checks each table against the tax the IRS prints beside it.
- **A photo of the receipt with its cost** — take it or pick one in the same box; it is there again when the cost is
  opened. The device makes it small first and leaves out the place and time a camera writes into its pictures. Expenses
  counts the costs that still need one and shows them, and *Receipts (ZIP)* saves a year's photos named by day, cost and
  amount for whoever does your taxes (they are in the export ZIP too). On Android the photo is kept in the app
  (`ReceiptBox.kt`) and goes to the desktop when it answers; one added there comes over when you look at it. The desktop
  keeps them in `receipts/` beside the settings. One no cost has any more goes after 30 days. `receipts.js`,
  `test/receipts.test.js`, `test/phone-twoway.test.js`.
  The photo is read on the device (`receiptread.js`, Tesseract in `vendor/ocr-7.0.0`): place, total, day and kind fill in,
  marked "Read from the photo. Is it right?", what is typed wins, and a total in another money is asked for in dollars.
  `test/receiptread.test.js` (made-up receipts, and the real reader on pictures of paper).
  A receipt that came as a PDF works the same way (*Its PDF*; pdf.js in `vendor/pdf-5.7.284`, on the device): its words are
  taken as they stand in the file, a scan inside it is read like a photo, and its first two pages are the picture that is
  kept. Shared from a mail or the phone's pictures (Share, then Roost) it opens a new cost by itself, and one dropped
  where statements go is offered as a cost. `test/receiptpdf.test.js`.
- **Can they change plans?** — Clients › Enrollment Periods, `#/periods`, or the button on a client's page. What somebody
  has now, their state, birthday and what happened (a move, employer cover ending, Medicaid, a plan not renewed, ten more)
  in; out come the Medicare Advantage and Part D periods and the Medigap ones with no health questions that are open
  today, coming up or just over, each with its days and when a plan applied for today would start, the birthday rules of
  sixteen states among them. Under it, what Part B and Part D cost a month at an income, and what the next step costs;
  with the months they signed up late put in, Medicare's late penalty for Part B and Part D too (`epLate`). And the year's own numbers, the ones clients ask
  about on the phone: the Part A, B and D deductibles, what a day in the hospital costs, the most they can pay for drugs or in a
  Medicare Advantage plan, high deductible G, K and L, each with the year before (`mednum.js`; Ask answers "part b deductible").
  Nothing typed is kept or sent but the state. The rules and their sources are named at the top of the ENROLLMENT PERIODS
  block: **check the states every fall, and add a year to `EP_COST` every November**. `test/enrollperiods.test.js`.
- **Scope of Appointment log** — Clients › Scope of Appt, `#/soa`. Log each scope when it's signed (from the page, a
  client's page or the coming-up list): what it covers, how it was signed, the plan year if it names one, where the form
  is kept. It shows until when each is good (12 months from the day signed, or the end of the plan year it names), who
  is coming up for a review, a prospect's next step or a Turning 65 appointment with none good for that day, and which
  ones run out soon. Once you log them, the Agenda and Call mode say who still needs one. CSV and Print/PDF, Undo on
  every change. It follows the 2027 rules (no 48-hour wait; keep 10 years) and is a log, not the form. Saved in
  the profile, a client by a coded id. `soa.js`, its page and its test are the same in Roost and HiStak.
- **Your year, one thing at a time** — on Home from mid-December to the end of January, and *The year's story* on Year-End & 1099
  for any year. Full screen, a page each: policies written, what you earned, what your book pays a month without a sale, your
  carriers, new clients, your calls. A year is held against the same stretch of the year before, only when your statements go
  back that far. Tap, swipe or use the arrow keys. The last page saves a picture to keep or send: no client in it, and no
  money unless you tick it.
- **Close out the year**: Home in January and February lists what's left of the year that just ended (last statements, the 4th
  estimated payment, 1099s to check and send, miles and costs) and the new year's goal. Each step ticks itself off.
- **Call lists: make your own** — Clients › Call Lists, `#/lists`. Say who should be on it (what they have or don't, carrier, not
  in touch for so long, how long they've been with you, birthday or plan month, policies, phone, your own labels), see how
  many that is as you tap, write the text to send, and work through them: Call, Text, one tap for how it went, with Undo. A
  list is its rules, so it keeps itself up to date; someone already called stays on it. Call backs return on their day (and on
  the Agenda), a voicemail after 3 days, no answer the next day, a text with no reply after 5. Call mode works any list.
  Labels go on a client's card or page, and "Do not call" keeps someone out of every list and out of Call mode. Lists to
  start from come with their counts. In their weeks, a wish for Thanksgiving, the holidays or the New Year is first. CSV with each person's text for a mail merge, and a printed call sheet. People who left a
  Medicare Advantage or Part D plan are pointed out: they have to ask for the call (42 CFR 422.2264 and 423.2264). Saved in
  the profile, each client by a coded id. `lists.js`, its page and its test are the same in Roost and HiStak.
- **New clients: the first 90 days** — Clients › New Clients, `#/newclients`. Everyone in the first three months of a plan or
  about to start one, from your applications and from new policies on your statements, one line a person. Each check-in
  call has a stretch of days, what to ask for that line, and one tap for how it went (all good, needs help and when to
  look again, voicemail, no answer, skip), with Undo. Medicare Advantage gets four calls, Part D and Medicare Supplement
  three, the rest two. The page says how many calls a workday reach everyone in time, the commission still at risk, and
  how many stayed past 90 days. Call mode works the list; the calls are on the Agenda, Home and the client's page; a call
  logged on Keep in touch counts, and a good one here takes the client off Follow-ups' 90-day call for 30 days. CSV and
  Print/PDF. No question or message brings up switching plans (42 CFR 422.2263(b)(7)). Saved in
  the profile, each person by a coded id. `newclients.js`, its page and its test are the same in Roost and HiStak.
- **Follow-ups: who to call** — a call list built from your statements, with a red badge in the menu for
  the calls that can't wait: new Medicare Advantage still inside the 90-day rapid-disenrollment window
  (a drop reverses the whole initial commission; days left counted down), fresh chargebacks with no
  replacement policy (a rewrite earns a fresh commission), residual that stopped with nothing written to
  replace it (about a year of it at stake), and active clients missing an obvious line (Medicare with no
  dental). Mark a call **Done** or **Snooze** it for two weeks (with **Undo**); marks are saved in your
  settings, so the phone and desktop agree after a sync. Filter by kind, show done and snoozed, or
  download the list as CSV. A client's page lists their open follow-ups, and Home leads *Money on the
  table* with "N clients to call · $X at stake". A call on a policy Carrier Check also flags says so on the row
  (and in the CSV's *Carrier Check* column): a residual that didn't come in may be the carrier's late payment, not
  the client leaving, so check with the carrier first, one tap from **Open Carrier Check**. The same list as
  HiStak's (`fucheck.js`, the same file in both, decides the note).
- **Policy anniversaries, as a call list** — Retention lists the in-force policies whose
  anniversary falls in the next 30, 60 or 90 days, soonest first, with what to talk about: Med Supp
  premiums usually go up on the anniversary (call first; re-shop if it jumps), annuity rates renew
  and the free-withdrawal window opens, life is due an annual review. Each row shows the client
  (one click to their page), carrier, policy year and the residual it paid in the last 12 months,
  and the list downloads as CSV. Medicare Advantage and Part D renew in January, so they're left
  out. Home flags the next 30 days under *Money on the table*. The start date is the policy's first
  initial commission, so policies written before your earliest statement aren't listed. If your
  newest statement is more than three weeks old, the list starts at that statement instead of today
  and says so: anniversaries that went by since then stay on it, first and marked, because nobody has
  called about them yet (in-force status is as of that statement until you add newer ones).
- **Month summary, for your books** — under Money › Pay, one page per month for your bookkeeper: net paid,
  new business, residual and chargebacks for the month next to the year to date, the same split by
  carrier, and every statement in the month (weeks with a statement but no check say why: chargebacks
  bigger than the pay, or under the payout minimum). **Print / PDF** prints just the summary on white
  paper; **CSV** downloads it for a spreadsheet. It opens on the last finished month; a month still
  filling in says how many statements it has and when the next is due (or that it's overdue). Every
  month has an address (`#/month/2026-10`), and **What changed** links to the same month's summary.
- **Carrier check: pay to chase** — under Money › Pay, what each carrier should have paid you against what it
  did, judged from each policy's own history on your statements. Three kinds of thing to check: residual
  that was paying on a rhythm and didn't come in when due (up to three payments; longer than that it shows
  on Retention as a lapse), a payment well under the policy's usual (marked *rate cut* when the commission
  rate fell on the same premium), and a new policy whose residual hasn't started after the wait that
  carrier and line usually take in your book (Medicare Advantage: by mid-February of the year after it was
  written). Each carrier gets a card with *should have paid*, *paid* and *short*, and every policy links to
  the client's page. When most of a carrier's residual misses at once, the card says it's more likely a late
  carrier payment than clients leaving, so you ask the carrier before calling anyone. Charged-back and
  rewritten policies, drops on a policy anniversary (renewal rates step down) and drops the premium explains
  are left out. Filter by kind, download a CSV, and link to a carrier (`#/check/Humana`); Home shows the total
  under *Money on the table*.
- **Carrier disputes: pay you've raised with a carrier** — under Money › Pay, a log of every short, late or missing payment
  you asked a carrier about: the carrier, the policy (optional: a whole statement or a bonus works too), what went wrong
  (residual didn't come in, paid less, wrong rate, residual hasn't started, advance not paid, a chargeback to reverse),
  the amount, the date you raised it, the carrier's case number and a note. Roost keeps it moving: a dispute nobody has
  chased in two weeks is **due a chase** (**Chased** logs what they said and sets the next one), **Fixing it** records the
  carrier's promise and brings it back on the date it gave, and **Close** marks it paid, part paid, denied or dropped
  (with **Undo**, and **Reopen**). A dispute on a policy is checked against every later statement: what that policy paid
  since you raised it, and when that covers what you asked for it's flagged **Looks paid**, one tap from closed; Carrier
  Check's note shows while it still flags the policy. Above the list: what's in dispute, what's to do, what you recovered
  this year, and how often carriers paid up and how fast. **Not raised yet** lists what Carrier Check flags without a
  dispute (a carrier that missed most of its policies at once as one dispute) with **Raise it**, which fills in the form;
  **By carrier** shows each carrier's record. Carrier Check rows say *Disputed* or offer **Raise it**, a client's page lists
  their open disputes, Home flags the ones to chase or mark paid, and the list downloads as CSV with each dispute's history.
  Disputes are saved with your settings (the phone keeps its own); a policy is kept only as a code, not its number.
  `disputes.js` is the same file in HiStak.
- **Applications: every one you wrote, and whether it was paid** — under Money › Pay (`#/apps`), a statement only
  shows what a carrier paid, so an application it never paid on shows nowhere. Log each application as you write it (the
  client, picked from your statements or typed as a new client; the carrier, the line, the day written; the day it takes
  effect, filled in as Jan 1 for Medicare Advantage and Part D written in AEP and the first of the next month otherwise;
  what you expect, or nothing to expect what that carrier usually advances you for the line). Each is matched to the
  first policy for the same client, carrier and line paid after it was written (a new client by the words of the name),
  and shows as *Paid*, *Waiting* (due 45 days after it takes effect), *Not paid* (nothing by the due day, as of the newest
  statement), *Paid short* (under 90% of what you expected, or under 60% of the carrier's usual; a like-plan change often
  pays the renewal rate, and *Paid in full* accepts it), *Charged back* or *Not going ahead*. When a statement spells the
  carrier differently, the client's new policies are offered to link by hand. **Ask the carrier** starts a dispute
  filled in. *Expected and paid, month by month* lays each month's applications out carrier by carrier: expected, paid
  and short. To chase / Waiting / Paid / All, Find, Edit, Remove, Undo on every change, *Save and add another* for a busy
  AEP day, CSV and Print / PDF; Home's **Applications to chase** card lists the ones not paid or paid short. Saved in
  your profile (a client on your statements by a coded id, a linked policy by a key), on the desktop and the phones.
  `apps.js` is the same file in HiStak.
- **Pay calendar: when each carrier pays** — under Money › Pay, each carrier's residual rhythm, learned from your
  statements: on every statement, once or twice a month on the same days (*Once a month, usually the 8th–14th*),
  every quarter or once a year. For the month in progress: how much residual is in, what's still to come and by when
  (*Wellcare: once a month, usually the 24th–30th; due by Nov 30, about $263*), and which carrier is **late** (its
  usual days plus a statement's grace went by with nothing, or nothing on its last statements), with when it last paid
  and its usual month, so you ask the carrier (or your FMO) before you worry about clients. A month-by-month calendar
  lays the last twelve months, this one and next out for every carrier: paid, *low* (well under the months before it),
  *missed*, *moved* (came in the month after), due and expected; a carrier with nothing for three of its cycles has
  stopped and isn't expected. Four numbers on top: in this month, still to come, late, and expected next month. The
  statements themselves too: the ones on file each month, the ones missing (the same gaps as Review) and the ones still
  to come, with a note when one should be out by now and isn't added. CSV of the calendar; Home flags a late carrier
  (unless Carrier Check already does), and the Overview digest sums up the month. `paycal.js` is the same file in HiStak.
- **Pay rates: your schedule with each carrier** — under Money › Pay, what each carrier pays you, learned from
  your statements: for each carrier and line of business, what a new policy pays on its first statement and
  what each renewal pays, year by year. Where the statements show a commission percent (or the premium) the
  rate is a percent of premium; on Medicare Advantage and Part D it's the flat dollars per member, counted by
  plan year (sales from Oct 15 count toward the next one). Three things to act on: **rate changes** (a
  carrier that cut or raised a line from one year to the next, e.g. *Wellcare: $70 → $35 on new Part D for
  the 2026 plan year*), **paid under your rate** (new business in the last 120 days whose first payment came
  in under what that carrier pays you on its other new policies of the line, with *should have paid*, *paid*
  and *short*, and early renewals paid under the carrier's renewal rate), and the schedule itself to check
  against your contracts. Medicare enrollments outside AEP and OEP (usually a prorated first year) don't set
  or break the flat rate, and a different mix of premiums isn't read as a rate change. Carrier Check compares
  each policy with its own history; Pay rates compares it with the carrier's other policies. CSV for the
  schedule and for the list; Home flags pay under the rate or a cut for this plan year. `rates.js` is the
  same file in HiStak.
- **Ask your book** — type a question in Search (or on AI Insights) and get the answer, on a phone or a computer: "How much
  did Aetna pay me in June?", "Am I up or down from last year?", "Who got charged back this year?", "Which clients have no
  dental?", "When does Humana pay next?". Money by date, carrier and product; counts and names; best and worst; this year
  against the same weeks of last year; one client's pay, policies, phone and birthday; who is late; what the year is on track
  for. Your own work too: what you spent and on what, miles, what you can deduct, the next appointment,
  prospects to call, your win rate, which source paid the most and what a sale costs you.
  Also: workdays left and the next holiday, whether one client can change plans now, how long a carrier takes to pay a new
  application, your biggest sale, what one policy of a kind is worth over five years, and what next week should bring.
  It is worked out on the device from your own statements, with no AI and no key. Every word has to be understood: one it
  doesn't know is named, never skipped, so it doesn't answer a different question. `askbook.js` is the same file in Roost and
  HiStak; `test/askbook.test.js` checks it against answers worked out by hand and against every line of the demo statements.
  "What if I lose 10 clients" and "what if I write 5 more a month" are worked out from your own averages, and "take me to
  pay rates" offers the page. "How do I add a birthday" says how, and **Show me** opens the page with a ring around the
  button; "help" lists all of them. What Medicare lets an agent do (calls in OEP, gifts, recordings, when next year's
  plans may be talked about) is answered too: look those rules over every spring and every January (`RULES`).
- **Ask on from an answer**: after an answer, ask just what changes, "and Aetna?", "what about last year?", "and
  the month before?", "and for Med Supp in March?". It says what it read your question as.
- **A steady paycheck**: on Cash Flow, what you can pay yourself every month after taxes and costs, what has to be in
  the account before the lean months, and when it is at its lowest, from your last 12 full months.
- **Add from Search**: type what there is to do, "call Alice Friday at 2", "lunch 24.50", "34 miles to Bo and back", "note Alice: prefers
  mornings", "new lead Jane Doe 303-555-0142", and its own form opens filled in; nothing is saved before Save. A question or a name
  stays a search. `quickadd.js`, the same file in both apps; `test/quickadd.test.js`.
- **Continuing education**: the hours a license needs, the courses taken, and what is left (ethics apart), on Ready to sell, on
  Home from four months before and in Ask. `ready.js`; `test/ce.test.js`.
- **What time it is where they live**: Call mode, a client's page, a call list and a new client's check-in say when it is too
  early or too late to call there (sales calls go from 8 AM to 9 PM on the clock of the person called), from the ZIP code of
  their address or else the area code. Nothing is looked up online. `theirtime.js`; `test/theirtime.test.js`.
- **Lines that pay nothing** — on Carrier check, when a carrier ends commissions on a whole line (every policy of it stops at one
  time while other statements go on), one tap says so. Its clients stay in your book and on your lists, marked *Pays nothing*;
  nobody is chased, counted as lost or expected to pay, and persistency holds. An application with `0` as its expected commission
  is never late. `nopay.js` (the same file in Roost and HiStak), settings key `no_pay`; `test/nopay.test.js`.
- **Your contracts** — on Pay rates, type the rates of your own commission schedules once (a percent of the premium, dollars, or the
  most CMS allows; new and renewals, another rate after some years, only some plans) and every payment of two years is held
  against them. A carrier that paid you under your contract from the first day looks right in the usual rates; here it shows, by
  policy and to the cent, and *Raise it* makes a dispute of it. Shared policies and a downline's are left out, and it says when a
  statement shows too little to judge. `contract.js` (the same file in Roost and HiStak), settings key `contract`; `test/contract.test.js`.
- **Premiums that went up** — on Retention: whose Medicare Supplement, dental or hospital plan got dearer in the last year, by how
  much and by which carrier, with one tap to a call list (*Premium went up* is also a way to choose clients on Call lists), a line
  on the client's page and a card on Home while it is new. Read from the premium on the statements; where they don't show it, from
  a pay that rose with it and stayed there. A policy that stopped within half a year of an increase shows *Left after a price
  increase* as its likely reason, the Carrier scorecard says for how many the price went up, and Ask answers "why do clients
  leave" and "who left because of price". `premiums.js` (the same file in Roost and HiStak); `test/premiums.test.js`.
- **Most likely to leave** — on Retention: who to call first so they stay. Every policy is followed month by month over three years,
  and how often they ended, by line, by how long they were held, for clients with one policy, by carrier and after a price increase,
  gives each client the chance that a policy of theirs ends within a year; the ones with the most to lose come first. Small groups
  are pulled toward the whole, so a few endings say little. It is put to the test on your own book: the same sum with only what was
  known a year ago, against who left since. One tap makes the call list; Ask knows it too. `keep.js` (the same file in Roost and
  HiStak); `test/keep.test.js` holds it against made-up books whose clients leave at known rates.
- **Your book against a carrier's own list** — on Carrier check, choose the list of clients a carrier's site gives you
  (Book of Business, Active Members; Excel or CSV) and see who it counts as yours and never paid you for, whose pay stopped
  while it still has them as active, who is ending or has ended, and whom it pays you for and doesn't list. Clients are
  matched by number, then by name and kind of plan. Each one opens a dispute filled in, or all of them are copied for an
  email; phones and birthdays on the list can be kept. It is read on the device, and nothing in it is sent or kept
  (`test/booklist.test.js`, the same in Roost and HiStak). A list dropped on Upload offers it too.
- **Put money away, pay less tax** — on Taxes: how much a SEP-IRA or a Solo 401(k) takes on this year's profit, what any amount
  takes off the tax (drag the slider), and until which day it can still go in. Until the return is filed that is last year's
  too, so it is also a step of *Close out the year*, and *Ask your book* answers "how much can I put into a SEP-IRA". One tap
  counts it in the estimate. The 20% QBI deduction is worked out as the law has it in a good year: above $201,750 of taxable
  income in 2026 ($403,500 married) it shrinks to half of the wages you pay, which for an agent with no employees is nothing.
  The limits are in `TAX_YEARS`, to add to every November; `test/taxes.test.js`, `test/putaway.test.js`.
- **What to say before Medicare plans** — somebody who sells Medicare Advantage or Part D for more than one company has to
  say how many companies and plans they offer before they talk about what a plan covers (42 CFR 422.2267(e)(41); since
  October 1, 2026 before the benefits, no longer in the first minute, and without the State Health Insurance Program). Put the
  two numbers on My card once: the words are one tap away in Call mode, on the meeting sheet, and to copy for under an
  email. `Todos.medicareWords` in `todos.js`; check the wording there when CMS changes it.
- **Medicare pay against the most CMS allows** — on Pay rates, what each carrier pays you on Medicare Advantage and Part D
  beside the most CMS lets it pay for that plan year (2021 to 2027 are in; $725 new and $363 a renewal for 2027 in most
  states, and the California, New Jersey, Connecticut, Pennsylvania, DC and Puerto Rico amounts when your pay matches
  them). Each carrier shows its share of the most allowed, year by year, so one that starts keeping more stands out.
  From July it says what January's raise should add to your renewals; from mid February, which carriers still pay last
  year's amount, and Home says so too. January payments are left out of that check, as they're usually for December.
  Add a year to `CMS_MAX` in `cmsmax.js` when CMS publishes it (May to July). The same file in Roost and HiStak.
- **True-ups: the other half of a first plan** — carriers pay a new Medicare Advantage member at the renewal amount first,
  about half, and the rest once CMS's report says it was their first plan: in January for plans that start January 1, within
  about two months for the others. Pay rates lists every new plan paid at half and asks the one thing a statement doesn't
  say (their first one, had Part D, or had one before), works out what is still due, and says when it is late, with the
  dispute filled in. Earlier plans on your own statements answer it by themselves, and a carrier whose other half your
  agency keeps can be left out. Home says so too, and the search answers "who owes me a true-up". `trueups.js` and
  `test/trueups.test.js` are the same in Roost and HiStak. Every fall, check `BY_MONTH` there: the carriers that pay a first
  plan by the month instead of the whole year (Humana, since April 2026).
- **Carrier scorecard: which carriers are good to you** — under Book, each carrier you write with marked out of 100 on
  what happens after the sale, from your own statements: **Clients stay** (the share of its policies still paying
  residual; a client who moved to a new plan isn't lost), **Advances kept** (the share of the advances paid at least
  90 days ago that it charged back), **Pays right** (Carrier Check's residual to chase against the policies paying
  now), **Pays on time** (the Pay calendar's missed, late and low months over the last year) and **Answers
  disputes** (the share of your disputes it paid, less for slow answers). Carriers with three or more policies get
  a grade (A 85+, B 70+, C 55+, D) and a verdict (Strong, Fine, Watch), with what each pays you (residual a year and
  its share of yours, new business this year against last, the average advance), what could still come back, notes
  on the best and worst of it (and a warning when one carrier is half your residual), and links to the pages
  behind it. All / Strong / Watch, a side-by-side table on a desktop, CSV. `scorecard.js` is the same file in HiStak.
  Home's **Carriers to watch** card lists the carriers marked Watch, weakest first, each with the mark that put it
  there (for example *Pays right: 27 payments to chase on Carrier Check*) and the residual riding on it; a carrier
  opens the scorecard on Watch. Hidden when no carrier is marked Watch.
- **Ready to sell: licenses, AHIP and carrier certifications** — under Book › Outlook, what you need to keep
  selling. The plan year you certify for now (from July, next year's; before July, this year's), ready by October 1
  when marketing opens: AHIP for that year, and a row for each carrier you wrote Medicare Advantage or Part D with in
  the last two years (from your statements), each one you certified for last year and any you add, with *Mark done*
  (on a date) or *Not selling* this year. Then your state licenses, E&O cover and anything else with a date, soonest
  first, due soon within 60 days, with *Renewed* to put in the new date. Undo on every change, CSV. Home's **Ready to
  sell** card shows anything expired or due within two months and, from August 1, the year's AHIP and certifications
  still to do; hidden when nothing is. Saved in your profile with no license or policy numbers. `ready.js` is the
  same file in HiStak.
- **Chargeback watch: advances a carrier could still take back** — under Money › Pay, every policy whose initial
  commission isn't fully earned yet, as of your newest statement. Medicare Advantage and Part D: all of it for the
  first three months of the plan (rapid disenrollment; AEP sales count from January), then the months left in the
  plan year. Annuities: all of it for six months, half until month twelve. Med Supp, dental / vision, hospital, life
  and final expense: the unearned part, pro rata over the first twelve months. (The usual contract terms; yours can
  differ.) Four numbers on top: what could still come back, what's showing trouble, the chargebacks to expect, and
  how much is earned in the next 30 and 90 days. **Showing trouble** lists the policies to call first: residual
  that stopped with nothing replacing it, a policy replaced by a newer one (the first carrier usually takes back
  what wasn't earned), and what Carrier Check flagged (a missed residual, unless the whole carrier was late, or one
  that hasn't started). **3-month window** lists the Medicare members whose drop would reverse the whole advance;
  **All** every policy still in a window. Each row says how much could come back, when it's all earned, and why.
  *When it's earned* shows what's still unearned at each month's end for the next year; *By carrier* and *Each
  line's window, and your record* show how many of your policies past the window were charged back (your own
  chargeback rate, which sets the expected chargebacks) and how long after the sale they usually come. A client's
  page lists their advances still in a window under *Coming up & to check*, Home flags the policies showing trouble
  under *Money on the table*, and the list downloads as CSV. `cbwatch.js` is the same file in HiStak.
- **Plan changes: what a client's switch did to your pay** — under Clients, every time a client moved from
  one policy to a newer one: a new Medicare Advantage plan at AEP, a new carrier, Medicare Advantage to a Med Supp, a
  rewritten annuity. Policies come from the statements themselves, so a new plan that only ever paid renewal is found
  too. For each: the new policy's own initial commission or only renewal, any chargeback on the old one, and the residual a year before and after
  (each policy's average payment times how often it paid). A change is a policy that ended (charged back, or its
  residual stopped) and a newer one for the same client in the same line that started from five months before the
  old one's last payment to six months after; Medicare Advantage and Med Supp count as one line, and a new number for
  the same plan and carrier with no new commission is a renumbering, not a change. Pick a year (or All): plan
  changes, what came in up front after chargebacks, the residual a year gained or lost, and **May be adjusted**: a
  like-plan change (Medicare Advantage to Medicare Advantage, Part D to Part D) paid as new business, which under CMS
  rules usually earns renewal, so the carrier may take back the difference. *To check* lists those, the changes that
  cost a chargeback and clients on their second change in a year; *New carrier* the moves between carriers. Then
  carrier to carrier (how many clients moved and what it did to your pay) and by carrier (clients in and out, and the
  residual a year that went with them). Each client opens their page (Back returns here); CSV. `switches.js` is the same file in HiStak.
  A move found here is the replacement everywhere else too: the client isn't "residual stopped, nothing has replaced
  it" on Follow-ups (they're listed under **Moved, not lost** with a note like "Moved to Med Supp with Aetna — not
  lost"), Chargeback watch says where they went, and they don't count against persistency or as a lapse.
- **Turning 65: Medicare enrollment windows** — under Clients, the people about to come onto Medicare that you know
  of: a client's spouse, family, a referral. Add a name and the month and year they were born (no full date of birth,
  no Medicare number) and Roost works out their windows by Medicare's rules: Medicare from the 1st of the month they
  turn 65 (the month before when the birthday is on the 1st); the seven-month Initial Enrollment Period, and the date
  to sign up by for cover from the first day; Medigap open enrollment, six months from Part B, with no health
  questions; the windows after an employer's cover when Part B is put off; the year's trial right after joining
  Medicare Advantage at 65; and, once they've passed, the next AEP. Each person shows where they are (*In their
  window*, *Medigap window*, *Talk now* from six months out, *Later*, *On employer cover*, *Windows closed*), the date
  that matters, the next step in words and a twelve-month strip of their windows. *Log a call*, a stage (contacted,
  appointment, enrolled in Medicare Advantage / a Supplement / Part D, not going ahead), Edit, Undo; someone in or
  near a window with no call for 30 days is *due a call*. Act now / Later / Done / All, the year ahead month by
  month, CSV, Print / PDF. The client they came through links to the client's page. **On Home**, a *Turning 65*
  card lists who's in a window (closing soonest first) and who to talk to now; hidden when no one is. Saved in your
  profile, on the desktop and the phones. `t65.js` is the same file in HiStak.
- **Annual reviews: every Medicare client, once a year, before AEP** — under Clients, every client with a Medicare
  Advantage, Part D or Medicare Supplement policy in force on your statements, for the season's reviews (July 1 to June
  30, for next year's plans; best done before AEP opens on October 15, at the latest before it closes on December 7; a
  Medicare Advantage member can still switch once in OEP). Medicare Advantage and Part D members first (their plans change
  every January), most residual first, each with what to bring up: the Annual Notice of Change, a Supplement renewing in
  the next six months (when its rate usually goes up), the lines they don't have with you, a first review with you, and
  what happened last year. **Log review** records what happened, on a date: staying on their plan, changing plan (a new
  plan, a new carrier, to a Supplement, to Medicare Advantage, a new Part D plan), adding cover, not this year, a review
  booked for a day, asked to call back on a day, or no answer (one tap). A review ticks off the **call script**: an opening
  line, then Scope of Appointment, the ANOC, doctors, prescriptions, hospital stays, Extra Help and Medicaid, dental /
  vision / hearing, contact details and a referral. Each client is *To do*, *Booked*, *Call back*, *No answer yet*,
  *Reviewed* or *Not this year*; To do / Booked / Done / All, Find a client, the client's log with Remove, Undo on every
  change, CSV and Print / PDF (the whole list as a call sheet). Above it: how many are reviewed and how many a week finish
  the rest in time, a bar of the outcomes and the reviews month by month. A booked review or a call back comes up on its
  day, a client who didn't answer comes up again three days later, and a plan change a week later (to check it went
  through): on **Follow-ups** as *Annual review* calls, each opening the client's review. **On Home**, an *Annual reviews*
  card shows the season's count and pace from July to AEP's close and the review calls due; hidden otherwise. Saved in
  your profile (each client by a coded id, not their name; the note asks for no health details), on the desktop and the
  phones. `reviews.js` is the same file in HiStak.
- **Keep in touch: birthdays, years with you, and clients you haven't heard from** — under Clients (`#/touch`, after
  Annual Reviews). Every client with a policy in force: their **birthday** (the month and day only, added one at a time
  or by pasting a list from your CRM or a carrier's book of business, each line matched to a client by name in any
  order; the preview says what's new, what changes and what's left out before anything is saved), the day they **became
  your client** (the first initial commission on any of their policies; a client whose first policy is older than your
  statements has none) and when you were **last in touch**. *Coming up* lists the birthdays and client anniversaries
  (*5 years with you*) for the next week, 30 or 90 days: today's first, then any missed in the last two weeks (a
  belated card still counts), then the days ahead, each with its message filled in for that client. **Copy message**
  puts it on the clipboard; **Mark done** records a card, a call, a text, an email or a visit (or *Skip* for this year).
  *Not in touch* lists the clients with no touch for a year, the most residual first: a logged touch, an annual review
  that reached them or a new policy each count. *Med Supp windows*
  lists clients whose state lets them change a Med Supp around their birthday with no health questions (16 states, read off
  the area code of their number): open now or within 60 days, with a message ready. A client can also have the **name they go by** (every message greets Robert as Bob, and Search finds him by it) and a
  **second number** with whose it is (*daughter Ann*), on their page, on the call card and in Search's "who's calling". An **email** opens in your own mail app
  with the same message and a subject written in, and **Labels** prints the addresses of the list on screen on Avery 5160 (30 to a
  sheet). A contacts file (Google, iPhone, Outlook, a CRM's CSV) fills in emails and addresses along with birthdays and numbers; an
  address also says which state somebody lives in, for the Med Supp windows and *Can they change plans?*
  **Letters** prints real ones, a page each, for the list on screen, a call list, everyone who left a Medicare plan and may not be
  called (Retention), or one client: seven to start from, yours to reword, your name and address on top (*My card*), and the
  address where a #10 window envelope shows it once the page is folded in thirds. Somebody who changed plans at AEP gets none
  until April 1. *Mark as mailed* logs it on each (on a call list they come back ten days later), with Undo. `test/letters.test.js`.
  **Addresses at work**: an appointment at somebody's home fills in where they live, with the way there; it and the client's page
  say how many clients are nearby (same ZIP code, then same town, the longest not in touch first), to call, write to or make a
  list of. A call list can be by town, and Search finds *Boulder*, *80301* or *12 Oak St*. A new ZIP code asks whether they moved:
  until when they can change plans, the plan-change page filled in, or a to-do. All worked out here, no map service.
  `test/near.test.js`.
  The three messages (birthday, anniversary, check-in) are yours to word,
  with `{first}`, `{name}`, `{years}` and `{since}` filled in and an example as you type. The year ahead month by month,
  Find, Undo on every change, CSV and Print / PDF (the list as a call sheet). **On Home**, a *Keep in touch* card lists
  the week's birthdays and anniversaries (today's first) and any missed; a line opens the list at it; hidden when there
  are none. Not on Follow-ups, so a birthday never turns the badge red. Saved in your profile (each client by a coded
  id, not their name; no year of birth), on the desktop and the phones. `touch.js` is the same file in HiStak.
- **Prospects: the people who aren't clients yet** — under Clients (`#/prospects`), everyone you're working on before
  they're a client: where each came from (a referral, Turning 65, an event or seminar, an inbound call, the web, a mailer)
  and who or which event, what they're looking at, the stage (*New*, *Contacted*, *Appointment*, *Application sent*,
  *Won*, or *Lost* with the reason: price, kept their plan, another agent, couldn't reach them, not ready, not eligible),
  the next step and its day, and a note. **Quick add** takes a name, the source and the next call in one line; the full
  form takes the rest. *Log a call* marks the contact and asks for the next step. A next step whose day has come is on
  **Follow-ups** (its own *Prospects* filter) and **Home**; an open prospect with no next step and nothing logged for two
  weeks is flagged. A won prospect is **matched to the client** when their policy shows on a statement (the same name, in
  any order, initials left out, first seen no more than 45 days before they came in); with two matches, or none, the row
  offers the likely clients and you pick, and a win with no policy a month on comes up on Follow-ups to check the
  application went through. **Where your clients come from**: the open pipeline by stage, then by source (prospects, won,
  lost, win rate, days to close, what you lose on) and the last 12 months (came in, won, the win rate and days to close).
  Each has a **phone number**, with Call and Text on the row; Find and Search know them by it, so a call from a prospect
  is recognized. **Call mode** calls the ones due (and new ones not called yet) one after the other: Reached, Appointment
  set, Call back later (both ask for the day), Left a voicemail (again in 3 days), No answer (tomorrow, and it counts the
  tries), Not interested, and Don't call again, which closes them and remembers the number. **From a message or list**:
  paste a lead company's mail, a text message or rows of a spreadsheet, pick a CSV, take a photo of a card, or share it
  from another app; everyone in it is shown first, ticked unless they're already a prospect or a client, or asked not to
  be called, and one tap adds them, with one Undo. It's read on the device (`leadread.js`); a date of birth, a Medicare
  number and health details are left out.
  **Turning 65** adds a person to Prospects in one tap and shows who's there already; on **Referrals** a client you asked
  can start a prospect, and a won referral can be credited to whoever sent it. Open / Won / Lost / All, a source filter,
  Find, Undo on every change, CSV and Print / PDF. Saved in your profile (a name, a phone number, the source and your notes; no date of
  birth, no Medicare number, no health details; the client a prospect became by a coded id), on the desktop and the
  phones. `prospects.js` is the same file in HiStak.
- **My card, as a code on your phone** — *My card* on Prospects and in Search: your name, agency, number, email and website as
  a QR code. Someone points their phone's camera at it and saves you as a contact; it works with no signal, since the code
  holds the contact itself. Then *Got their number? Add them* starts a prospect. Once it's filled in, the texts you send about
  an appointment say who they're from. `card.js` (the same file in Roost and HiStak); `test/card.test.js`.
- **What each source pays back** — on Prospects, the money logged for leads, mailers, ads and seminars against what the
  people it brought in have paid so far: what a sale cost, and how many times the money came back, for one year or all of
  them. A cost's own words say its source ("Facebook ads 200", "postcards 340", "seminar dinner 180"); one that doesn't is
  asked for with one tap, and any can be changed in its box. Only the policies bought since count, not a client's older ones.
  The people of a year stand against that year's spending. `perSource` in `costs.js`; `test/sources.test.js`.
- **Lapses: who left, why, what it cost, and how each month's business holds** — on Retention (`#/retention`, under
  Book), above the persistency charts. **Lapses to work** lists every policy a client really left in the last year
  (charged back, or its residual stopped, with nothing replacing it; a client who moved to a new plan with you, found by
  Plan changes, or a rewrite isn't one), newest first, each with the likely reason read from the statements and what to
  ask: *inside 90 days* (charged back before any residual), *in the first year*, *changed plan at AEP* (a Medicare plan
  whose last residual came in November to January) or *in OEP*, *everything stopped at once* (every policy the client had
  stopping within two months: often a death, a move into care or onto Medicaid, so call the family first), *stopped
  paying the premium* (a Supplement, dental, hospital or life plan mid-year), *left mid-year*, or an *annuity
  surrendered*; a policy whose price went up within half a year of its last payment says *left after a price increase*, by how
  much and when; and what it cost (the residual a year it paid, and what was clawed back). **Save call** books a call for
  a day, and it comes up on **Follow-ups** (its own *Save calls* filter) that day; **No answer** brings it back three
  days later; **Saved / gone** logs that the client stayed, or that they're gone and why (passed away, another agent,
  cost, changed plan on their own, moved away, Medicaid or Extra Help, employer or VA cover, non-pay). Once a lapse is
  logged, Follow-ups' own *Residual stopped* / *Chargeback* call for it goes, and the ones still there link here. To work /
  Booked / Done / All, a tap on a reason narrows the list, Undo on every change, CSV and Print / PDF (the whole list, as a
  call sheet). **Still paying after 3, 6 and 12 months**: of the policies written each month (the last 18), how many were
  still paying 3, 6 and 12 months later, the same by carrier and by line, coloured from green to red, counting only the
  policies that old (a dash when none are), with the carrier and line that hold worst. **Why clients left**: the last 12
  months by reason, and what lapses cost by the year they were lost. Saved in your profile (each policy by a coded id, not
  the client's name or the policy number), on the desktop and the phones. `lapses.js` is the same file in HiStak. Somebody who left a
  Medicare Advantage or Part D plan gets a letter to copy instead of Text and Call, and nothing from January 1 to March 31
  after a plan change at AEP, unless they ask (42 CFR 422.2263, 422.2264 and 423.2264; `leftRule`).
- **Income planner: what the months ahead pay for what you plan to write** — under Analysis (`#/plan`), put in how many
  new policies of each kind you expect to write a month (Medicare Advantage, Part D, Medicare Supplement, dental / vision,
  hospital, life / final expense, annuity; `+` / `−` or type, half a policy a month is fine), how many times as many
  Medicare Advantage and Part D in AEP (October to December), and see the next **12 or 24 months**: your book's residual
  (falling at your own persistency), the first-year pay on what you write, the residual it starts and the chargebacks to
  expect, as a stacked chart and month by month, with the year's total and how far it gets you toward the year's goal
  (from Goals, or the plan's own), and how many more a month of each line you sell would close the gap. Every figure comes
  from your statements: first-year pay a policy (the median advance), residual a month, the months until residual starts,
  how many are still paying a year on (a client who moved to a new plan isn't lost) and the chargebacks; with fewer than
  three of your own policies behind a figure, a typical one is used and the page says so, and **Your own pay per line**
  takes your carrier's schedule. It opens on your own last 12 months. Labelled an estimate, with the assumptions listed
  under it. Save plans by name to compare (Save changes, Save as new, Delete with Undo), CSV, Print / PDF. The projection
  runs in the page as you type (the page loads `plan.js`); plans are saved in your profile, on the desktop and the phones.
  `plan.js` is the same file in HiStak.
- **Referrals & households** — under Clients, who sends you business and the households with a
  coverage gap. Note who referred a client (another client, or a source such as a doctor's office or a
  seminar) and which clients live together; the rest comes from your statements. **Who sends you business**:
  each referrer with the clients they sent, what those clients have paid you and their residual a year.
  **Say thank you**: referrals from the last year not yet thanked. **Ask for a referral**: your happiest
  clients (with you the longest, the most policies in force, no chargeback in the last year, anyone who has
  referred before); mark one *Asked* and they rest for six months. **Households**: each member's lines in force
  (a Medicare plan, dental / vision, hospital, life), the lines another member has with you and they don't,
  with what that line usually pays up front, and members whose policies have all ended (a win-back). Possible
  households to confirm: same last name, first policies within 30 days. A client's page shows who referred
  them, who they referred and their household. Three CSVs; marks are saved in the profile (clients by a
  coded id, not their name), on the desktop and the phones. `referrals.js` is the same file in HiStak.
  **On Home**, a compact *Worth a call* card picks the few to call now: a referrer to thank (one call for
  everyone they sent), a household member missing a line another member has (biggest first) or a win-back, and
  a client to ask, each person once (a referrer is thanked before they are asked again), with your top source
  and a link to the page. A name opens the client, and *Back* returns to Home. *Thanked* and *Asked* mark it done
  right there (with Undo), as on the page. Before anything is noted it says what the card is for; when everything is
  done, *All caught up*.
- **AEP & OEP season planner** — under Outlook, one page per selling season: the Annual Enrollment Period
  (Oct 15 – Dec 7) and the Medicare Advantage Open Enrollment Period (Jan 1 – Mar 31). Set a target in
  applications and initial commission (one tap fills last year's + 10%) and Roost shows where you stand:
  *25 of 45 apps, 2 ahead of pace; 20 more in 17 days, about 7 a week*. "Expected by now" follows the shape
  of the same season a year earlier (AEP's last weeks are its busiest), and a week-by-week chart lays this
  season over last year's and the path to the target. The season's applications by line and by carrier next
  to last year's, how many were new clients and how many were charged back, and how many members you kept
  through it (AEP: Medicare Advantage and Part D members still paying in February; OEP: last AEP's new MA
  members not charged back or dropped by May). Then who to call: before and during AEP, every Medicare
  member in force for an annual plan review (most residual first, last AEP's sales marked); before OEP, the
  members you wrote in the AEP just gone; after a season, the members it lost. Both lists and the season's
  applications download as CSV. Home shows the pace under *Money on the table* while a season is on, the
  result for two weeks after it closes, and the call list 45 days before one starts. A policy counts toward
  the season its first initial commission is paid in, up to two weeks past the deadline;
  Medicare Advantage and Part D, which start on January 1, until December 31, or until January 31 where the
  statements show that the carriers pay them as they start. Every season has
  an address (`#/season/aep-2026`), and targets are saved with your other Roost settings. Same as HiStak's.
- **Year-end report and 1099 check** — under Money › Taxes & costs (and from Taxes), one page per calendar year for
  filing: net commissions, new business, residual and chargebacks by quarter and by carrier, your
  business expenses and net profit, and any trip awards (taxable, though not paid in cash). Type the
  amount on each carrier's 1099-NEC (or one 1099 from your agency or FMO) and Roost shows the
  difference from what that carrier's lines on your statements add up to, flagging any more than $25
  off. When a difference has a likely cause, it says which: the 1099 reports pay before chargebacks, a
  statement at the turn of the year landed on the other year's 1099, or trip awards were added in. The
  amounts are saved with your other Roost settings (`config.json` on the computer, the app's own storage
  on the phone). **Print / PDF** prints only the report on white paper; **CSV** downloads it. It opens on
  the year you're about to file (January to April, the year that just ended), and a year that isn't over
  says so. Every year has an address (`#/yearend/2025`). Each carrier's pay can be shown by kind or **by
  quarter**. A **Carrier disputes** card lists what each carrier paid back that year on disputes you closed
  (income in the year it's paid: already in the carrier's pay when it came on a statement, on the 1099 but not
  the statements when it came by check, which the 1099 check also suggests), and notes the disputes open at the
  year's end: whatever comes in after Dec 31 is next year's income and on next year's 1099. In the CSV too.
- **Estimated tax, from what you actually earned** — on the Year-End report and the Taxes view, the four
  1040-ES payments by IRS period (Jan–Mar, Apr–May, Jun–Aug, Sep–Dec; due Apr 15, Jun 15, Sep 15 and the
  next Jan 15, moved past weekends and DC holidays the way the IRS moves them). For each: what you earned
  in it (net pay after chargebacks, plus trip awards), the payment suggested from your Taxes settings
  (filing status, S-corp or not, state rate, expenses), split federal and state, and what you paid. The
  suggestion uses the annualized-income method, so a quiet spring and a big AEP fall mean small payments
  early and bigger ones late, without an underpayment penalty; tax on a spouse's W-2 is left to its own
  withholding. Type what you paid (or tap **Mark $X paid**) and anything short rolls into the next
  payment. The top line says what to do next: *Pay $14,505 by Jan 15, 2027*, with how much is federal and
  state. Payments are saved with your other tax settings and in the CSV. An estimate, not tax advice.
  **Add due dates to my calendar** downloads a calendar file (Apple, Google or Outlook) with your next four
  unpaid payments and reminders a week and a day ahead; dates only, no amounts. A month before a payment
  is due, Home says so (*Estimated tax: $14,505 due in 26 days*). **Cash Flow** puts each payment on its
  exact due date with what's still to pay on it (or ✓ if marked paid), payments past your statements at a
  quarter of the year's tax at your pace so far, and starts the tax reserve from the months of set-aside
  already banked toward the next payment, not $0. The same as HiStak's tax calendar.
- **This year's goal in one tap** — a year without a goal opens Goals on three, worked out from your own book as the Income
  planner does: what your pace brings, 10% more and 25% more, each with the new policies a month it takes and how it
  compares with last year. The applications (and calls) a goal still takes are counted after the residual you already have.
- **What your calls come to** — on Goals, from the calls you save in Call mode: this week against a weekly goal you set, the last
  8 weeks, how many people you reach, how many of those become appointments, how many calls it takes to write a policy and what a
  call is worth in first pay (your own statements since the first call), the calls a week the year's goal takes at that rate, and
  the two hours of the day people pick up most, once that is more than chance. Call mode's last card says where the week stands.
  Ask it too: "how many calls did I make this week", "best time to call", "how many calls does it take to write a policy".
  Only the day, the time and how it went are kept, never who; Back takes a call off again, and calls made on the phone and the
  desktop add up. `callStats` in `todos.js`; `test/calls.test.js`.
- **Goals, paced by timeframe** — set a net-paid goal for the year and Goals shows, for the year, this
  quarter, this month and this week, what you've earned against where the goal says you should be by now,
  the full target for each, and how many applications each needs at your average commission per app; then
  how many more applications close the rest of the year, per week, against how many you've been writing.
  The same as HiStak's.
- **Earnings over time** — new business, residual, chargebacks, and net pay by
  week, month, quarter, or year, with a year-to-date running total.
- **New business vs. residual** — separates up-front commissions from the
  recurring renewal income that keeps paying, including automatic reclassification
  of Medicare Advantage initial payments that book inside the residual section.
- **Carrier intelligence** — residual and new business broken out by carrier,
  with 30+ carriers recognized from statement text (UnitedHealthcare, Humana,
  Aetna, Devoted, Cigna, Mutual of Omaha, Americo, Medico, and many more).
- **Per-policy residual tracker** — every policy that pays residual, with its
  client, carrier, product, payment count, and year-by-year totals.
- **Downline / override reporting** — auto-detects your downline from your
  commissions (any writing agent who ever appears at level 100 is flagged as your
  downline) and rolls up all of their production as your override income — over
  time and by carrier, with the date each agent first joined your downline.
- **Chargebacks vs. rewrites** — clawbacks are split into true chargebacks (the
  client is gone) and rewrites (the policy was reissued as a comparable product in
  the same line of business, e.g. a 10-year annuity reissued as a 15-year), so the
  real loss rate is clear. A residual line that stops with no comparable
  replacement is counted as a lapse; one replaced by a fresh initial commission is
  a rewrite. The Chargebacks page lists every rewrite (from → to product/carrier).
- **"Issued but unpaid" weeks** — when a weekly check is negative after
  chargebacks, or a positive amount below the carrier's payout minimum, a statement
  is still issued but nothing is paid. Roost recognizes these, shows them on the
  Review page with the reason, and does **not** flag their week as a missing
  statement.
- **Premium you placed** — on New business: what clients pay a year for what you sold (monthly premiums times twelve, an
  annuity its whole deposit, your share of a split), by line, against the 52 weeks before and year by year.
- **Convention tracker** — personal and combined (personal + downline) points toward the ASB
  incentive trip, scored by the official rules and checked against ASB's own dashboard, with your
  level's targets, the 25-app and 50%-non-MA rules, per-policy credit, and a "what will it take"
  planner. See [Convention points](#convention-points).
- **Windows and Android apps** — the same dashboard as a self-updating Windows app and an Android
  app that syncs from your computer. See [Roost on your phone](#roost-on-your-phone).
- **Projections & insights** — annualized run-rates, retention/persistence
  estimates, book-growth, carrier concentration risk, chargeback drag, AEP
  seasonality, and quarter-over-quarter momentum, surfaced as plain-language
  callouts plus interactive projection sliders.
- **One-click export** — **Export** in the top bar downloads a ZIP: the multi-sheet `.xlsx` workbook of
  everything plus `Clients/<name>/<name>.xlsx`, a workbook for every client (their policies, new business,
  residual, chargebacks, net and whether residual is still paying), ready to hand to a bookkeeper or keep.
  The phone apps save the same ZIP. Built from scratch with no spreadsheet or zip library. The plain
  workbook is still in Ctrl K ("Export to Excel"). Same as HiStak's "Export to device".
- **Take a statement out** — **Review** lists every statement on file by year. One added by mistake, or twice, is taken out
  of every figure and put back the same way; its PDF stays (`aside.js`).
- **Keep a copy, or bring one back** — the export ZIP also holds your statement PDFs, photos of receipts and everything typed in
  (`Backup/settings.json`). On **Review**, on the welcome page of a new computer, or dropped on Upload, Roost opens a ZIP from
  Roost or HiStak: it adds the statements that aren't there yet and, if ticked, puts what was typed back in place, with
  Undo. No key, folder or password is ever in it (`bringback.js`).
- **Fast** — parsed statements are cached by modification time, so only new or
  changed files are re-read.

## Screenshots

| Overview | By Carrier | Book Value |
|---|---|---|
| ![Overview: this week's digest and what changed since last month](docs/screenshot-overview.png) | ![By Carrier: income stacked by carrier](docs/screenshot-carriers.png) | ![Book Value: what the book is worth and why](docs/screenshot-value.png) |

![Carrier scorecard: five of six carriers graded, four Strong, Mutual of Omaha to watch for residual 27 payments behind, each carrier's marks, pay and advances at risk](docs/screenshot-scorecard.png)

![Ready to sell: plan year 2027, AHIP and two carriers certified, Wellcare past due, the Texas license up for renewal in January](docs/screenshot-ready.png)

![Turning 65: four people in an enrollment window, two to talk to now, the year ahead, and each person's windows with the date that matters](docs/screenshot-t65.png)

![Annual reviews: 63% of the Medicare clients reviewed for 2027, the outcomes and the reviews month by month, then the calls due and the clients to review with what to bring up](docs/screenshot-reviews.png)

![Prospects: ten open, three next steps due, the list with what's next for each, then the pipeline, the win rate and days to close by source and month by month](docs/screenshot-prospects.png)

![Lapses on Retention: seven policies lost in the last year and what they cost, the save call due today first, each lapse with its likely reason and what to ask, then each month's business still paying at 3, 6 and 12 months and why clients left](docs/screenshot-retention.png)

![Income planner: a saved plan with a bigger AEP over 24 months, $425,269 projected, 86% of the 2027 goal, the policies a month by line and the months stacked by where the pay comes from](docs/screenshot-plan.png)

![Month summary: a month's pay for your books, by carrier and statement, with the year to date](docs/screenshot-month.png)

![Carrier check: per carrier, what should have been paid vs what was, with the policies to check](docs/screenshot-check.png)

![Carrier disputes: $265 in dispute, $1,000 recovered this year, one dispute that looks paid, one due a chase, one the carrier is fixing, and what Carrier Check flags that isn't raised yet](docs/screenshot-disputes.png)

![Pay calendar: November's residual in, still to come and late, then each carrier month by month](docs/screenshot-paycal.png)

![Pay rates: Wellcare halved its Part D rate for 2026, two new policies paid under the carrier's rate, and each carrier's schedule by year](docs/screenshot-rates.png)

![Chargeback watch: $63,356 of advances could still come back, four policies showing trouble, and how much is earned month by month](docs/screenshot-watch.png)

![Plan changes: eight clients moved to a new plan or carrier in 2026, $2,047 up front after chargebacks, four like-plan changes paid as new that a carrier may adjust](docs/screenshot-switches.png)

![Referrals & households: what referred clients earn you, who to thank, and who to ask next](docs/screenshot-referrals.png)

![Follow-ups: who to call, MA in the 90-day window first, each with Done and Snooze](docs/screenshot-followups.png)

![AEP & OEP: AEP 2026 at 25 of 45 applications, two ahead of pace, about 7 a week to go, then week by week against AEP 2025](docs/screenshot-season.png)

<img src="docs/screenshot-start.png" width="320" alt="Getting started on the phone: three of five steps done (folded into one line), set your convention level and a goal next"> <img src="docs/screenshot-refhome.png" width="320" alt="Home on the phone: Worth a call, with the top referral source, a referrer to thank, a household member missing hospital and life cover, and a client to ask, each with a Thanked or Asked button"> <img src="docs/screenshot-search.png" width="320" alt="Client search on the phone: a misspelled name still finds the clients, with status and latest payment"> <img src="docs/screenshot-history.png" width="320" alt="A client's history on the phone: the next anniversary, then residual runs, a rewrite and an MA policy waiting for January"> <img src="docs/screenshot-yearend.png" width="320" alt="The 1099 check on the phone: two carriers match, one is off by the January statement, one is $1,000 short"> <img src="docs/screenshot-estimated.png" width="320" alt="Estimated tax on the phone: pay $14,505 by Jan 15, 2027, then each 1040-ES payment with what was earned, suggested and paid"> <img src="docs/screenshot-cards.png" width="320" alt="Clients on the phone: the two-row top bar, then each client as a card with net earned, product lines and the cross-sell opening">

All screenshots come from a synthetic demo book: every client, policy and dollar figure is made up.
To regenerate them after a UI change: `node docs/screens.js` (needs Playwright; Chart.js and the fonts
come from `vendor/`, so no internet is needed). Phone shots are taken at 2x so they stay sharp on
high-density screens.

## Quick start

### Windows app (recommended)

1. Download **`Roost-Setup.exe`** from the
   [Roost for Windows release](https://github.com/lostak/roost/releases/tag/desktop) and run it
   (SmartScreen: **More info → Run anyway**, since the installer isn't code-signed).
2. On first launch Roost finds your Roost folder (the one with `config.json` and
   `.parse_cache.json`, e.g. `OneDrive\Desktop\HRG\Commissions\roost`) or asks where it is.
   New to Roost? Choose **Start fresh** and it creates `Documents\Roost`.
3. Right-click its taskbar icon → **Pin to taskbar**. The tray icon's menu has Start with Windows,
   the Statements folder, phone sync setup, and the server log.

It updates itself (see [Releases & updates](#releases--updates)). More in
[`desktop/README.md`](desktop/README.md).

### Android app

Download **`Roost.apk`** on your phone from the
[Roost for Android release](https://github.com/lostak/roost/releases/tag/android) and install it,
then follow [Roost on your phone](#roost-on-your-phone).

### Local server (development)

**Requirements:** [Node.js](https://nodejs.org/) LTS (any recent version). That's
it — Roost uses only Node's built-in modules.

**Windows:** double-click **`Start-Roost.bat`**. It starts the server
and opens the dashboard in your browser.

**Any platform (terminal):**

```bash
cd roost
node server.js
```

Then open <http://127.0.0.1:5000>.

The server scans your statement folders, parses anything new, and serves the
dashboard. Leave the console window open while you use it; closing it stops the
server.

## Adding statements

Three ways to add a statement:

- **In the browser** — click **Upload** in the top bar and drop one or more
  statement PDFs (or browse to them). Each file is read, dated from its contents,
  and filed into the correct `Statements/<year>/` folder as `M-D-YY - Agent Name.pdf`, so the
  name it was downloaded with doesn't matter. Files whose date is already on file
  are reported as duplicates and left untouched, and the dashboard refreshes as
  soon as something new is added.
- **A company's own list** — drop its CSV or Excel file on the same panel. You see how it reads, correct a column if it
  needs it, and **Add it** files it as `M-D-YY - Company.pdf`, one for each pay date in the list.
- **By hand** — drop the PDF straight into the matching year folder under
  `Statements/`, then click **Refresh**. If you're not sure a hand-dropped file is
  named or filed correctly, use **Review → Organize files** to re-file everything
  by the date inside each PDF.

## Roost on your phone

The Android app runs Roost's own dashboard and math on the phone, with no Claude account and no Google
sign-in setup. When the phone and the desktop are both on your Tailscale tailnet, **⇅ → Sync from desktop**
pulls the statements straight from Roost on the desktop (every time the app opens, too); nothing goes
through a cloud service. Setup is in [`android/README.md`](android/README.md). If the desktop can't be
reached, Roost reads a file from a cloud-synced folder instead (steps below).

The desktop answers the phone from a small always-on copy of Roost (`phonesync/run.ps1`, started at sign-in). It
updates itself: every half hour `phonesync/host.js` looks for a newer version, starts it next to the running one, and
moves to it only after it answered a sync with every statement. `status.json` next to `run.ps1` says which version runs.
A statement the desktop can't open at that moment (still being copied, open elsewhere) stays on the phone.

1. **On the computer:** in the Windows app's tray menu choose **Set phone sync auto-save location…** and pick a folder
   in Google Drive for desktop, OneDrive or Dropbox (or set `mobile_sync_dir` in `config.json`). After
   every scan Roost writes `roost-sync.json.gz` there: the statement numbers and the settings the math
   uses, never PDFs, file paths or API keys.
2. **On the phone:** install the same cloud app, open Roost, tap **⇅ → Sync from desktop**, and pick
   `roost-sync.json.gz` in that folder. You pick it once; after that Roost syncs every time it opens.

**Phone sync button.** **⇅ Phone sync** in Roost's top bar offers both ways:
- **Set auto-save location…** sets the same sync folder as the tray menu. Roost rewrites
  `roost-sync.json.gz` there after every scan. A cloud folder keeps the phone current; a local
  folder keeps the file current, and you send it to the phone yourself.
- **Save a one-time copy…** saves a one-time `roost-sync.json.gz` anywhere. Send it to the phone (email,
  USB, Drive in a browser) and pick it from **⇅ → Sync from desktop**. Save a new one after new statements.

Statements live in the app's private storage on the phone. PDFs uploaded on the phone are parsed there
and only their numbers are kept; they don't flow back to the computer. Everything else you enter does, over Tailscale:
a call you log, a to-do, a prospect, a goal is saved on the phone first and sent a moment later (or as soon as the desktop
answers), and what's entered on the computer comes over at the next sync. Both are compared entry by entry with what they
last agreed on (`settingsmerge.js`), so neither writes over the other. **Search** in the top bar finds a
client by name, policy number, carrier or product from any screen. The AI summary/ask isn't
available on the phone (anomaly flags still work). Details in [`android/README.md`](android/README.md).

`mobile/` also builds **Roost Mobile**, the same page as a Claude artifact that syncs through Claude's
Google Drive connector (see [`mobile/README.md`](mobile/README.md)).

## Configuration

All user settings live in **`config.json`** (edit it, then restart the server).
You never have to touch the code.

Roost keeps its own copies in `config-backups/`: the newest good one, and one from the start of each of the last 14 days
the settings changed (without the AI key). If `config.json` is ever damaged, Roost reads the newest copy, says so on the
page, and keeps the damaged file as `config-damaged-<date>.json` before it saves anything.

On a fresh checkout there is no `config.json` — copy the tracked template first:
`cp config.example.json config.json` (Windows: `copy config.example.json config.json`).
`config.json` is gitignored because the app also saves your goals, expenses, tax
figures, and agent names into it; keeping it out of git means that personal data is
never committed or pushed. The server also runs fine with no `config.json` at all,
falling back to the built-in defaults.

| Setting | Default | What it does |
|---|---|---|
| `statements_dir` | `"../Statements"` | Folder holding the year subfolders (`2024/`, `2025/`, …), relative to the `roost/` app folder. Falls back to the parent folder if it has no year folders. |
| `ma_reclass.mult` | `3.5` | Medicare Advantage new-business detection. A residual-section line is treated as new business when its payable is at least this multiple of the policy's typical recurring payment. |
| `ma_reclass.floor_min` | `80` | Floor (in dollars) below which residual lines are never reclassified, guarding small recurring amounts. |
| `mobile_sync_dir` | unset | Optional. A cloud-synced folder (e.g. `G:\My Drive\Roost Mobile`) where each scan writes `roost-sync.json.gz` for the Android app and Roost Mobile. Holds only extracted statement numbers and calculation settings — no PDFs, paths or API key. Unset = nothing is written. The Windows app sets it from **Set phone sync auto-save location…** in the tray. |
| `profile.convention_level` | unset | Your ASB contract level (1–10), which sets the convention targets. Set it on the Convention page. |
| `profile.self_names` | `[]` | Names/LLCs you're paid under, so they count as you rather than a split partner. Set on the Convention page. |
| `profile.convention_pay_lag_days` | `0` | Shifts the convention window by this many days. Leave at 0 to match ASB's dashboard (credit on first payment). |
| `profile.convention_include` / `convention_exclude` | `[]` | Policy numbers you force-count or force-exclude for the convention (e.g. a replacement Roost missed). |

**Environment variables** (optional, or in a local `.env`): `PORT` (default 5000), `ROOST_HOST`
(default `127.0.0.1`, this computer only; `0.0.0.0` shares Roost with your local network, which has no sign-in), and `ROOST_HOME`
(data folder for `config.json` / `.parse_cache.json`, if it differs from the code folder; the Windows
app sets this to your Roost folder).

### Contact / feedback

The in-app Contact form saves every bug report and feature request to `feedback.jsonl` on your
computer. Roost's source ships **no** feedback destination (it's a public repo, so anything in the
source can be used by anyone). To have submissions sent on, set a destination in the gitignored
`.env` in your Roost folder: double-click **Set-Private-Settings.bat** (or run
`node localsecrets.js setup`) and paste a catch-hook URL per toggle (`FEEDBACK_RELAY_BUG` /
`FEEDBACK_RELAY_FEATURE`, e.g. a Make webhook that forwards to Slack), or set your own Slack/Discord
Incoming Webhook directly via `CONTACT_WEBHOOK_BUG` / `CONTACT_WEBHOOK_FEATURE` (or a single
`CONTACT_WEBHOOK` for both); see `.env.example`. With nothing set, the form says it saved the
message here and offers **Email it** (a prefilled email, addressed to `CONTACT_EMAIL` if set) and
**Copy message**. Developer mode (pads your own messages so they stand out in Slack) only appears on a
computer whose `.env` holds `DEV_UNLOCK_HASH`, an scrypt hash the same script makes; the password
itself is never stored. See [SECURITY.md](SECURITY.md).

## Convention points

The Convention page scores your production by the
**2027 American Senior Benefits Incentive Trip official rules** (qualification period
Feb 1, 2026 – Jan 31, 2027), as reconciled against ASB's own dashboard:

| Line of business | Credit |
|---|---|
| Medicare Advantage | 2,000 points per issued policy |
| Med Supp | 125% of annualized premium; AARP/UHC Med Supp a flat 1,500 |
| Annuities, single-premium life/LTC | 15% of premium |
| Life (lifetime or limited pay), LTC, hospital/supplemental, dental/vision | 250% of annualized premium |
| Part D, under-65 medical | Not counted |

How Roost applies them to your statements:

- **Credit date = first payment.** ASB credits a policy once it's issued *and* paid, so a policy
  counts when it first pays on a statement inside the window, whether that's an advance or an
  as-earned commission line.
- **Personal vs. combined.** Personal is your listed share of each policy (100% minus every other
  writing agent's listed cut). Combined adds your **downline's** share. A policy your downline wrote
  alone counts toward combined only; a split partner who isn't your downline counts toward neither.
- **Replacements don't count.** A new policy in the same line for the same client counts as a
  replacement only when the earlier policy stopped paying around then; buying a second policy isn't a
  replacement. Force-count or force-exclude any policy on the Convention page.
- **Short histories.** If your statements only go back a few months, older business can look new the
  first time it pays. Roost ignores as-earned policies that first pay within 45 days of your earliest
  statement, and never counts annuity trail commissions as new business. Results are most accurate
  with a year or more of statements.
- The page also tracks the 25-issued-app minimum and the 50%-from-non-MA rule.

The window runs from February 1 to January 31. When it closes, the next one opens by itself the day after: **2028 trip**
and **2027 trip** stand side by side on the page, so the closed one can be held against ASB's own list. Until ASB's new
rules are in an update, the new window is counted by the last known ones, and the page says so.

## Folder layout

Roost lives inside your **Commissions** folder, alongside your statements and
reference material:

```
Commissions/
  Statements/           commission statement PDFs, grouped by year:
    2024/  2025/  2026/   files named M-D-YY - Agent Name.pdf
  roost/                the app (this repository)
  Reports/              account & production summary exports
  Reference/            carrier compensation schedules and other reference docs
  _Archive/             retired / duplicate files kept for records, ignored by the app
```

Only four-digit year folders under `statements_dir` are scanned; everything else
is ignored.

Inside the repository:

```
roost/
  server.js  parser.js  pdftext.js  aggregate.js  clients.js  ai.js  xlsxlite.js  index.html
  localsecrets.js       private settings (feedback webhooks, developer password hash) read from .env
  Set-Private-Settings.bat   double-click to write those settings to .env
  test/                 zero-dependency test suites (npm test)
  desktop/              the Windows app (Electron wrapper around server.js)
  android/              the Android app (WebView around the Roost Mobile build)
  mobile/               builds Roost Mobile: index.html + modules bundled to run in a browser
  .github/workflows/    builds and publishes the Windows and Android releases
```

## How it works

Roost is a single small Node process with a five-stage pipeline. Every piece is
written from scratch using only Node built-ins (`http`, `fs`, `path`, `zlib`), so
there are no third-party packages to install or keep up to date.

```
PDF  ──▶  pdftext.js  ──▶  parser.js  ──▶  aggregate.js  ──▶  server.js  ──▶  browser
        extract text     structure it     roll it up        serve JSON       index.html
```

| File | Role |
|---|---|
| `pdftext.js` | Zero-dependency PDF text extractor. Parses the PDF object table, inflates content streams, decodes `ToUnicode` CMaps, replays the text-drawing operators, and reconstructs lines from glyph positions. |
| `parser.js` | Turns a statement's text into a structured record: pay-period and YTD totals, and line items with policy, client, product, carrier, premium, commission %, payable, and writing agents — split into advances / residual / chargebacks / pending sections. |
| `aggregate.js` | Rolls parsed records into the dashboard payload: yearly and monthly rollups, per-statement series, carrier and per-policy tables, downline overrides, cumulative-by-year curves, residual run-rate, projections, and plain-language insights. Also reclassifies Medicare Advantage initial payments out of residual. |
| `xlsxlite.js` | A minimal OOXML `.xlsx` writer — builds the workbook, styles, and a ZIP container by hand for the Excel export. |
| `aside.js` | Statements taken out by hand: which records count. |
| `bringback.js` | What was typed in, packed into the export ZIP and read back, the same file in Roost and HiStak. |
| `ziplite.js` | A minimal ZIP writer (DEFLATE via zlib) for the Export ZIP: the workbook plus a folder per client. |
| `server.js` | The HTTP server. Scans the statement folders, caches parses by file mtime, and serves the dashboard, the JSON API, the Excel export, and the upload endpoint. |
| `index.html` | The entire front end — a Material-Design single-page dashboard rendered with Chart.js (from `vendor/`, pinned by its integrity hash). |
| `vendor/` | Chart.js 4.4.1 (`chart.umd-4.4.1.js`) and the Inter, Space Grotesk and Roboto Mono fonts (latin, variable weight), byte-identical to their npm releases (`chart.js`, `@fontsource-variable/*`) with their licenses (MIT, SIL OFL 1.1). Served by Roost by exact name, shipped in the Windows app and inlined in Roost Mobile / the Android app, so charts and fonts work offline. To update one, add it under a new versioned name, list it in `VENDOR_FILES` (server.js), update `index.html` (and the `integrity` hash for a script) and the release hash in `test/vendor.test.js`. |
| `desktop/` | Windows app. Runs `server.js` in a background process against your Roost folder (`ROOST_HOME`), bound to `127.0.0.1`, and shows the dashboard in its own window. Adds the tray menu, phone-sync setup and self-updates. |
| `mobile/` | Bundles `index.html` and the modules with a small runtime that answers the page's `/api/*` calls in the browser (Roost Mobile). |
| `android/` | Android app around the `mobile/` build. `web/android-shim.js` stores data on the phone, reads the sync file through the Android file picker, and saves exports to Downloads. |
| `config.example.json` | Tracked template. Copy to `config.json` on first run (see [Configuration](#configuration)). |
| `config.json` | Your local settings — gitignored (holds personal data). |

### HTTP endpoints

| Method & path | Purpose |
|---|---|
| `GET /` | The dashboard UI. |
| `GET /api/data` | The full aggregated summary as JSON. |
| `GET /api/export` | Download the multi-sheet Excel workbook. |
| `GET /api/export/zip` | Download a ZIP: the workbook plus `Clients/<name>/<name>.xlsx` for every client, the statement PDFs, photos of receipts, what was typed in, and a README. |
| `POST /api/bring-back` | What was typed in, from an export ZIP: `{file, look: true}` says what is in it, `{file}` puts it in place and answers with what was there (`was`) for Undo. |
| `POST /api/upload?name=<filename>` | Upload one statement PDF (raw body). It's validated, dated, and filed automatically. |
| `GET /api/organize` | Dry-run plan of files to rename / re-file by parsed date. Add `?apply=1` to perform it. |
| `POST /api/plan` | Save, replace, delete or restore an income plan (`{ action, scenario }` / `{ action: 'delete', id }`), kept in the profile. |
| `GET /plan.js` | The income planner's module, loaded by the page to project as you type (the same file the server runs). |

### Caching

Parsed statements are stored in `.parse_cache.json`, keyed by file path,
modification time, and a `PARSE_VERSION`. Only new or changed files are
re-parsed; the cache regenerates automatically when a PDF changes or the parser
is updated, so it is always safe to delete.

## The dashboard, view by view

Everything on the **Home** page is reactive: the book-value hero, the convention trip card, the
summary KPIs, and the "money on the table" cards all click through to the relevant view. In-page
KPI jumps scroll the target into view *below* the sticky header (not hidden under it), and
switching views lands at the top of the new one.

| View | What it shows |
|---|---|
| **Home** | A narrated landing: the Getting started checklist until it's done, your book value, one line on why last month's pay moved (opens **What changed**), what's "money on the table," convention-trip progress, and headline numbers — each clickable to the detail view. Adapts to how much history you have: a new agent sees earnings, a tax set-aside, convention pace, and "start here" actions instead of a $0 book value; Projections and Retention carry a caveat until there's enough history to trust. |
| **Overview** | This week's digest, **What changed** (this month vs. last, by source and by policy, with clients that stopped paying flagged), headline KPIs (latest YTD total, all-years residual, new business, pending pipeline) and an income-over-time chart with a YTD running total. |
| **New Business** | Up-front advance commissions over time and by carrier. |
| **Residual Income** | Recurring renewal income — the book that keeps paying without new sales. |
| **Comparison** | Flexible side-by-side comparison across dimensions, types, and metrics. |
| **Cumulative** | Year-over-year cumulative curves overlaid by day-of-year to compare pace. |
| **By Carrier** | Residual and new business broken out per carrier, ranked by total. |
| **Downline** | Override production from agents on your roster, over time and by carrier. |
| **Projections** | Annualized run-rates plus interactive sliders for retention, growth, conversion, renewals, and chargebacks to model future income. |
| **Carrier Scorecard** | Each carrier marked on clients who stay, advances kept, paying right and on time, and answering disputes, with a grade and a verdict, what it pays you, what could still come back, and links to the pages behind it; a side-by-side table. Print / PDF or CSV. |
| **Ready to Sell** | The plan year's AHIP and each carrier's certification (the Medicare Advantage and Part D carriers from your statements), done by October 1, plus state licenses and E&O with their renewal dates; Mark done, Not selling, Renewed, Undo; a Home card for what's due. Print / PDF or CSV. |
| **Policies** | Searchable per-policy residual tracker with year-by-year payment history; **CSV** downloads the rows you've filtered to (e.g. every Humana Medicare Advantage policy, as a call list). |
| **Turning 65** | The people about to come onto Medicare: from the month each one turns 65, when to talk, when to sign up for cover from the first day, when the window closes and how long Medigap comes with no health questions; Log a call, stages, a Home card for who's in a window. CSV, print. |
| **Prospects** | The people who aren't clients yet: source, stage (won, or lost and why), the next step and its day on Follow-ups and Home; a win matched to the client on your statements; win rate and days to close by source and by month; from Turning 65 and Referrals. Quick add, CSV, print. |
| **Referrals** | Who referred whom (a client or a source) and what those clients have paid you, referrals to thank, the clients most worth asking, and households: each member's lines and the ones another member has that they don't. CSVs. |
| **Follow-ups** | Who to call and why: MA in the 90-day window, fresh chargebacks, stopped residual, annual reviews, prospects' next steps, cross-sell. Done / Snooze / Undo, filters, CSV; the red badge counts the urgent calls. |
| **Plan Changes** | Clients who moved to a new plan or carrier, by year: the new commission or renewal, any chargeback on the old policy, the residual a year before and after, like-plan changes paid as new that a carrier may adjust, carrier to carrier, by carrier. CSV. |
| **Clients** | Every client with their policies, net earned and cross-sell openings; **CSV** of the filtered rows. A client's page has their policies and their **History**: every payment and status change, newest first, with what's coming up (anniversaries) and anything Carrier Check flagged. CSV. |
| **Month Summary** | One month's pay for your books: the month and the year to date, by carrier, and statement by statement. Print / PDF or CSV. |
| **Year-End & 1099** | A calendar year for filing: totals by quarter and by carrier (new business, residual, chargebacks), expenses and net profit, trip awards, and each carrier's 1099 checked against your statements, with the likely reason for a difference; the four estimated-tax payments from what you earned in each IRS period, with what you paid and what's due next. Print / PDF or CSV. |
| **Carrier Check** | Per carrier, what it should have paid vs what it paid: missed residual, short payments and rate cuts, and new policies whose residual hasn't started, each linked to the client. CSV. |
| **Disputes** | Pay you've raised with a carrier: amount, date, case number; due a chase after two weeks, checked against later statements for the payment (Looks paid), closed as paid / part paid / denied / dropped, what you recovered and each carrier's record; what Carrier Check flags that isn't raised yet. CSV. |
| **Goals** | Your net-paid goal: pace, projected year-end, the pace by year / quarter / month / week with the apps each needs, and the trajectory to December. |
| **Income Planner** | Policies a month by line and an AEP multiplier → the next 12 or 24 months: book residual, first-year pay, new residual and chargebacks from your own statements' figures (typical ones, labelled, where your book is too thin), the year total toward your goal and how many more a month would close the gap; saved plans, CSV, print. An estimate, with its assumptions listed. |
| **Pay Rates** | Each carrier's commission schedule from your statements, new business and renewal, by year: rate cuts and raises, and new business paid under your rate. CSV. |
| **Chargeback Watch** | Advances a carrier could still take back: each policy until it's earned, the ones showing trouble (residual stopped, replaced, flagged by Carrier Check), the Medicare 3-month window, what's earned month by month, and your own chargeback record by line. CSV. |
| **AEP & OEP** | Each selling season: a target in apps and initial commission, the pace against the same season last year, by line and carrier, members kept through it, and who to call before it starts. |
| **Cash Flow** | The next 12 months of residual against each estimated-tax payment on its exact date (what's left to pay, or ✓ paid), a monthly set-aside and the reserve. |
| **Convention** | Personal and combined points toward the ASB incentive trip against your level's targets, the app-count and non-MA rules, points by product line, every credited policy (with force-include/exclude), and a "what will it take" planner. |

## Excel export

Clicking **Export** downloads a ZIP with the workbook and a workbook per client (Ctrl K → "Export to Excel"
gives just the workbook). The workbook has these sheets: **Yearly**,
**Monthly**, **Residual by Carrier**, **Residual Policies**, **Statements**,
**Downline Agents**, and **Downline Detail** — currency-formatted, with frozen
header rows.

## Releases & updates

Every push to `main` builds and publishes both apps with GitHub Actions; the tests run first, and a
failing test stops the release.

| Workflow | Builds when | Publishes | How installed copies update |
|---|---|---|---|
| `.github/workflows/desktop.yml` | Roost's code, `index.html` or `desktop/` changes | `Roost-Setup.exe` + update feed to the [`desktop`](https://github.com/lostak/roost/releases/tag/desktop) release | Checks every 30 minutes, downloads in the background, installs on restart (a notification offers to restart now) |
| `.github/workflows/android.yml` | Roost's code, `index.html`, `mobile/` or `android/` changes | `Roost.apk` + `version.json` to the [`android`](https://github.com/lostak/roost/releases/tag/android) release | Offers the new APK in a popup when the app opens; tap **Download**, then install |

Updates only download from these public releases, so users never need GitHub after the first
install. If this repo is made private, the update feeds stop working and need a public home.

## Privacy & security

- **Your data stays on your devices.** Roost reads files only from your own folders. No statement,
  client name, or commission figure is sent anywhere, except the optional phone sync file below.
- **Network exposure.** Roost has no sign-in, so its server listens only on `127.0.0.1` (this
  computer), whether started by the Windows app, `Start-Roost.bat` or `node server.js`. Set
  `ROOST_HOST=0.0.0.0` (e.g. in `.env`) only if you really want other computers on your network to
  open it; anyone on that network can then see your book.
- **Other websites can't reach it.** A page you visit can't change Roost's files or settings
  (state-changing `/api/` calls a browser marks as coming from another site are refused), can't read
  Roost through a domain name pointed at your computer (DNS rebinding: only IP addresses, one-word
  machine names, `*.localhost`, `*.local`, `*.ts.net` and names you add to `config.json`
  `"allowed_hosts"` are answered), and can't frame it. See `localguard.js`.
- **No secrets in the source.** Feedback webhook URLs and the developer password live only in your
  gitignored `.env` (the password as an scrypt hash, checked with a constant-time compare and capped
  at 10 wrong tries per 10 minutes). See [SECURITY.md](SECURITY.md).
- **Phone sync.** If you set `mobile_sync_dir`, `roost-sync.json.gz` (statement numbers, client
  names, and settings; no PDFs, paths or API key) is written to that folder and synced by your cloud
  provider. On the phone it's stored in Roost's private app storage.
- **Android signing key.** `android/roost.keystore` is committed so GitHub Actions can sign builds
  that install over each other. Only install Roost from the release page.
- **No external code at runtime.** Chart.js and the fonts ship in `vendor/` (byte-identical to their
  npm releases) and Chart.js is loaded with a Subresource Integrity hash; the page's
  Content-Security-Policy allows scripts, styles, fonts and requests from Roost itself only, so the
  dashboard works offline and no CDN is trusted. The server itself has zero dependencies.
- **The upload endpoint** accepts only local requests, validates that each upload
  is a real PDF, derives the destination filename itself (so uploads can't be
  used to write outside the statements folders), and caps file size.
- **Don't commit your data.** The included `.gitignore` excludes the parse cache;
  keep your `Statements/` PDFs out of any public repository.

## Troubleshooting

**The dashboard shows "0 statements" or looks empty.**
The Node server loads its code once at startup, but the dashboard page is re-read
on every request — so after moving folders or updating the code, the running
server can be out of date even though the page looks new. Stop the server (close
its console window or press `Ctrl+C`) and start it again with `Start-Roost.bat`
or `node server.js`, then refresh the browser.

**A statement didn't import.**
Statements are dated from the pay-period date printed inside the PDF, so the file can
be named anything (a date in the filename is only used as a fallback). If a file can't
be dated or parsed it's skipped and listed in the server console on load — check it's an
actual commission statement.

**The Windows app won't start or shows an error.**
Right-click the tray icon → **Server log** for the background server's output. If it can't find your
data, use **Change Roost folder…**. Don't run `Start-Roost.bat` at the same time.

**The phone says it can't read the sync file, or it's out of date.**
Check that `roost-sync.json.gz` exists in your sync folder on the computer and that the cloud app has
finished uploading it. If the phone shows an error, tap **Sync from desktop** again and re-pick the file.

**Convention points don't match ASB's dashboard.**
ASB counts everything paid through today; Roost counts the statements it has. Add the latest
statements first. Then check your contract level and self names on the Convention page, and
force-include/exclude any policy Roost classified differently.

**A carrier shows up as "Other."**
Carrier detection is a keyword list in `parser.js` (`CARRIERS`). Add the carrier's
keyword there and restart to pull it out of the "Other" bucket.

## Design principles

- **Local-first.** Your data stays on your machine.
- **Zero dependencies.** Only Node built-ins, so nothing to install, audit, or
  patch. The app should still run years from now.
- **Self-healing.** Caches rebuild themselves; the statements folder is
  auto-detected with a fallback; bad files are skipped, not fatal.
- **Config over code.** Everything you'd want to tune lives in `config.json`.

> **Maintainers:** when you add a feature or a view, update this README's
> **Features** / dashboard sections, the in-app guided tour (`TOUR_STEPS` in
> `index.html`), *and* the tests — in the **same** change — so docs, tour, and
> checks never drift from what the app does.

## Testing

```bash
npm test
```

`node qa/dates.js` runs the same suites as if it were tomorrow, New Year and months from now, so no test runs out of date by itself.

Zero-dependency suites: `parser` and `corpus` (statement parsing against fixtures),
`aggregate` (roll-up math, including the convention rules: first-payment window, as-earned
credit, split shares, downline-only-in-combined, and existing business on short histories),
and `ui-wiring` — static checks over `index.html` that every click target resolves to a real
view/element, in-page scrolling is header-aware, and the home page's hero, trip card, and KPIs
navigate, plus the client search's matching (names, policy numbers, carriers, products, typos). Both release workflows run `npm test` before building.

`money` (commissions, residuals, chargebacks, Year-End quarters, estimated-tax periods and IRS due dates, the 1099
check's year edges, Chargeback watch, the carrier scorecard, pay calendar dates and the income planner, each checked
against numbers worked out by hand), `parity` (the Roost <-> HiStak golden: the shared modules' sources, every summary
section of the demo book at a fixed clock, productFamily, the parser on the synthetic PDFs; `test/parity.test.js`,
`test/money.test.js` and `test/fixtures/parity-golden.json` are byte-identical in both repos, so a change to a shared
module fails the other repo's golden until it's ported: run `node test/parity.test.js --update`, review the diff, copy
the golden across) and `smoke` (the real server on a free port with a throwaway Commissions folder of synthetic statement PDFs: the page, /api/data's totals against hand-worked figures, the cache, a write).

`hotkeys` (the key map, when a key is typing rather than a shortcut, when Enter submits a form, the right-click menu's
items and when each is greyed out; `hotkeys.js` and this test are byte-identical in Roost and HiStak), `keys` (Playwright,
on the real page under its CSP: Copy puts the selection on the clipboard, Cut takes it out, Paste lands at the cursor,
Select all selects exactly the field's text, Undo/Redo; each right-click menu item does its editing command and is
greyed out when it can't apply; nothing blocks the right-click menu on any page; F5 / Ctrl+R / Refresh redraw new data
in place, keeping the page, a client's page, the scroll and a typed search, and a failed refresh leaves the page as it
was; Esc closes each dialog and menu, top one first; Enter submits; Ctrl+F and / find the search box; no shortcut fires
while typing; the Windows app's menus) and `rows` (Playwright: every view at 1360px and 390px on the demo book with
every fourth name made very long, and every table's and row list's rows measured: each is the same height as the rest
of its kind; the lists are `test/fixtures/row-lists.js`, shared with HiStak).

`secrets` checks that no webhook URL or password is in the source, that feedback goes only where `.env` says
(and is saved with an email / copy fallback otherwise), and that developer mode needs the hashed password.

`sweep` is the route sweep: it opens every view of the real page at 390px (a phone) and 1360px (a desktop) on
the demo book, and on a two-statement book for the empty states, and fails on a page error, sideways scrolling,
anything sticking out past the screen or cut off by its box, a field without a label, a button without a name,
a summary number too wide for its card, or a view without a heading; it also checks that Home shows before the
other views are drawn and that opening a view draws it at once. It serves the page with Roost's real
Content-Security-Policy and refuses every request to another site, so it also checks that the charts and fonts
work offline and nothing breaks the CSP. It also prints the Month summary, Year-End, the Scorecard, Ready to
sell, Turning 65, Annual reviews, Prospects and the Income planner (print media and a real PDF): white paper and dark text whatever the theme, no app bar, menu or buttons,
nothing off the paper, cards not cut across pages. It needs Playwright (Chart.js is vendored) and skips itself
without it; CI runs it in a job of its own.

Printing: every page prints as a report (Ctrl+P, or a page's **Print / PDF** button, which the Month summary,
Year-End, the Scorecard and Ready to sell have): only the page you're on, on white, without the menu or buttons, with
cards kept whole and table headers repeated on each page. Save as PDF from the print dialog.

`perf` and `perf-ui` are the big-book speed checks, on a synthetic book of about 2,000 clients and five years of
weekly statements (`test/fixtures/big-book.js`, the same file as HiStak's). `perf` times `buildSummary` (about 1 s on a
laptop; the budget is 10 s so a slow CI machine doesn't fail it) and checks it grows with the book, not its square.
`perf-ui` (Playwright, in the sweep job) times Home and five heavy pages from the data arriving to the page on
screen (Home about 0.2 s, a page opened from its address about 0.5 s; budgets 4 s and 6 s) and checks that Home
paints before the other views are drawn.

Data cache: `/api/data` keeps the built data in memory (`datacache.js`, the same file as HiStak's), so opening Roost
again answers in a few milliseconds instead of rebuilding it (about 1.5 s on the big book). It is keyed by everything
the data depends on (each statement file's path, modified time and size, `config.json`, the book being viewed, today's
date local and UTC, developer mode), so a new or changed statement, a hand-edited `config.json` or a new day makes a new
key and the data is built fresh. Every POST (and Organize with `?apply=1`) also drops it. The phone-sync file (the
Tailscale copy and Save phone sync file) is cached the same way. Memory only (never written to disk, nothing logged);
the response header `X-Data-Cache` says `hit` or `miss`. `datacache.test.js` (the same file as HiStak's) checks the
cache itself; `data-cache-server.test.js` checks it in the server: cold vs warm on the big book, hit/miss after every
write endpoint, statements and `config.json` changed on disk, a new day (a test clock, `test/fixtures/clock-shift.js`)
and the phone-sync copy.

`vendor` checks that each file in `vendor/` is byte-identical to its npm release (`NPM_VERIFY=1` re-downloads
them and checks the registry's sha512 too), that `index.html` pins Chart.js with the right sha384 `integrity`
and `crossorigin`, links nothing on another site and uses the vendored fonts, that the server serves exactly
these files under a CSP that trusts no other site, and that the Windows app, Roost Mobile / Android, the
screenshots and CI use them.

## License

Personal project — add a license of your choice (e.g. [MIT](https://choosealicense.com/licenses/mit/))
before sharing publicly.

## Setup from scratch

**Just using Roost?** Install the [Windows app](#windows-app-recommended) and point it at (or let it
create) your Roost folder; put your statement PDFs in the `Statements` folder next to it, or upload
them in the app. No Git or Node needed. The steps below are for running from source.

- Install Git
  - Go to [this](https://git-scm.com/install/) link to download Git
  - Click on the downloaded file and use all default suggestions to install

- Install Node.js
  - Go to [this](https://nodejs.org/en/download) link to download Node.js
  - Click on the downloaded file and use all default suggestions to install

- Download/Move Statements
  - Create the following directories
  ```
  Commissions/
    Statements/
      2024/ 2025/ 2026/ ...
    roost/
  ```
- Pull Repository
  - Open **../Commissions/roost** Powershell/Terminal by right-clicking in the File Explorer
  - Type the following
  ```
  git init
  git remote add origin https://github.com/lostak/roost.git
  git pull origin main
  ```
    This will download the code to your computer

- Start Roost
  - Open **../Commissions/roost/Start-Roost** to start the local server and open the web app in your browser

- Stop Roost
  - Close Terminal/Powershell
  