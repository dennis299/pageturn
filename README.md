<div align="center">

![Pageturn: the player, approving paid chapters ahead, the reading view and the login](docs/screenshots/v2/hero-v2.png)

# Pageturn

**Turn any PDF into an audiobook you can listen to on your phone, with the screen locked, and pick up exactly where you left off.**

A private, installable web app: upload a PDF, choose where the book really starts, pick a voice (or none yet), press play.
It reads the book aloud chapter by chapter, keeps playing in your pocket, shows the book's cover on the lock screen,
highlights the sentence it's speaking, works offline, and remembers your place on every device.

[**Live app**](https://pageturn-chi.vercel.app) (private, invite only) · [Changelog](CHANGELOG.md) · [How it works](#how-it-works) · [What broke](#what-broke-and-how-it-was-fixed)

`Next.js 16` · `React 19` · `TypeScript` · `Supabase` · `Vercel` · `pdf.js` · `Service Worker` · `Media Session API` · `ElevenLabs` · `Gemini TTS` · `OpenRouter` · `PWA`

*A weekly build from the **Built & Broken** channel: one project, built in public, including everything that broke along the way.*

</div>

---

## Contents

- [Why I built it](#why-i-built-it)
- [What it does](#what-it-does)
- [Screens](#screens)
- [How it works](#how-it-works)
- [Engineering highlights](#engineering-highlights)
- [What broke (and how it was fixed)](#what-broke-and-how-it-was-fixed)
- [Design](#design)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Run it yourself](#run-it-yourself)
- [What it costs](#what-it-costs)
- [Tests](#tests)
- [Limits and next steps](#limits-and-next-steps)
- [License](#license)

---

## Why I built it

I have more PDFs I want to read than time to sit and read them. Audiobook apps only play books that were *made* into
audiobooks. I wanted something that would take **my** PDFs and read them to me on a walk, at the gym, or in bed with the
phone locked, without paying for a whole book's worth of narration up front, and without losing my place when I switch
from laptop to phone.

## What it does

**Reading a PDF**

- 📄 **PDF import in the browser.** Text is extracted with pdf.js; running headers, page numbers and footnotes are removed, and words hyphenated across lines (and pages) are re-joined. Nothing leaves the device until the book is saved.
- 🧭 **Chapter detection.** PDF bookmarks first, then large headings like "Chapter 3", then AI as a fallback, then even splits. Chapters can be renamed or merged.
- 🔍 **Scanned pages** are read by a free vision model; blank pages are detected on the device and skipped.
- 💾 **Save without a voice.** Out of voice credit? Save the book anyway, read it, and pick a voice later. Nothing is made or charged until you press play.

**Listening**

- 🔒 **Keeps playing with the phone locked.** The next part starts in the same instant the last one ends, and silence holds the audio session while a part is still arriving, so an installed web app isn't suspended between parts.
- 🖼️ **The book on the lock screen.** A square 512 × 512 picture of the book (its cover photo, or its cloth cover with the title) replaces the app icon in the lock screen, Control Center and Android's media notification.
- ✅ **Approve paid chapters ahead.** "Just this chapter", "This and the next 2" or "The rest of the book", each with its cost. If playback reaches a chapter still waiting for approval, it stops cleanly and the lock screen says so; pressing play there approves it (never for ElevenLabs, whose credits are shared).
- 📖 **Read-along.** The spoken sentence is highlighted and kept in view; the reading view opens on your sentence. Read on in silence and a "Back to where you stopped listening" button is always one tap away.
- ↩️ **Undo for jumps.** Jumping from the chapter list, a bookmark or a tapped sentence shows "Moved to … · Undo" with where you were.
- ⏪ **"Previously on…"** A spoken recap on your first play of a new day.
- 😴 **Sleep timer** that fades the voice out (on phones that allow it) and shows which option is on.
- ⌨️ **Keyboard on desktop.** Space plays or pauses, arrows skip back 15 / forward 30 seconds, Shift + arrows change chapter.

**Voices and money**

- 🗣️ **Many voices.** OpenRouter (free and near-free), Gemini TTS on a free AI Studio key, and ElevenLabs for the best quality.
- 💸 **Pay for what you hear.** Audio is generated a chapter ahead of where you are, never the whole book at once.
- 🔀 **Voice auto-routing.** If a voice hits a rate limit, daily cap or runs out of credit, the next part uses the next voice in your order, the book follows it, and the player tells you which voice took over and why.
- 🔑 **Several free accounts.** The app reads `OPENROUTER_API_KEY`, `_2` … `_5` and moves on to the next key when one hits its free daily limit, so a long book doesn't stall halfway.

**Your library**

- 🔁 **Resume anywhere.** Position saved every 10 s and on close; open another device and you're at the same sentence.
- 📶 **Offline.** Downloaded chapters play with no connection: the audio, the book's text and the pages themselves are saved.
- 🗑️ **Recently deleted.** Deleting a book moves it to a bin for 30 days with everything intact, with an Undo right away and Restore in Settings.
- 🔖 **Bookmarks with notes**, 📊 **stats** (a reading ledger, 14-day chart, 12-week heatmap, daily goal and streak) and an evening reminder.
- 👥 **Guest accounts** with per-guest limits: free voices only, minutes a month, books at once.
- 📱 **Installable, native-feeling.** iPhone gets iOS 26 Liquid Glass, Android gets Material 3 Expressive, both open on a dark launch screen with an animated logo (no white flash).
- 🔒 **Private.** Only the owner's emails and invited guests can log in; every database row and audio file is locked to its owner.

## Screens

| | | |
|:---:|:---:|:---:|
| ![The player](docs/screenshots/v2/player-listen.jpg) | ![Approve several paid chapters at once](docs/screenshots/v2/approve-ahead.jpg) | ![Read-along opens on your sentence](docs/screenshots/v2/read-view.jpg) |
| **Listen.** The cover's colour fills the player; ±15/30 s, speed, sleep, bookmarks, voice. | **Approve ahead.** One tap covers a night's listening, with the cost of each option. | **Read along.** Opens on the sentence you were hearing; tap any sentence to listen from there. |
| ![Voice switched on its own](docs/screenshots/v2/voice-switch.jpg) | ![Voice fallback order and costs](docs/screenshots/v2/settings-voices.jpg) | ![Login as a cloth-bound board](docs/screenshots/v2/login.jpg) |
| **Voice switches are said out loud.** When a voice hits its limit, the player tells you who took over. | **Voices in plain words.** Fallback order, what each costs, and a real switch for asking before paid chapters. | **A front board, not a form.** The login is styled like the covers on your shelf. |
| ![Choose the pages to read](docs/screenshots/import-pages.jpg) | ![Pick a voice and see the cost](docs/screenshots/import-voice.jpg) | ![Settings](docs/screenshots/v2/settings.jpg) |
| **Add a PDF.** Read on your device; the cover and contents are skipped automatically. | **Pick a voice, or none.** Samples and a cost estimate for the whole book. | **Settings.** Everyday settings first, voice plumbing tucked away, and Recently deleted. |

![Desktop: player and page side by side](docs/screenshots/v2/player-desktop.jpg)

**Desktop:** the player stays pinned beside the page, with keyboard shortcuts.

![The launch animation: the Ribbon P is pressed like a foil stamp, a glint crosses the gold, the ribbon drops and settles](docs/screenshots/v2/launch-filmstrip.png)

**Opening the app:** the Ribbon P on the night colour, exactly where the iPhone launch image draws it, comes alive like gold foil being stamped: a press, a glint, the ribbon dropping and settling. Pure CSS, about 1.4 s, once per session, and a simple fade with Reduce Motion on.

## How it works

```mermaid
flowchart LR
    subgraph Phone["Your browser (phone or laptop)"]
        A[PDF] --> B["pdf.js<br/>extract lines + font sizes"]
        B --> C["cleanPages()<br/>drop headers, page numbers,<br/>footnotes; join hyphens"]
        C --> D["detectChapters()<br/>bookmarks → headings → AI"]
        D --> E["buildChunks()<br/>≤1200 chars, sentence boundaries"]
        P["Player store<br/>one audio element, gapless hand-off,<br/>Media Session + lock-screen art"]
        SW["Service worker<br/>instant start page, offline pages,<br/>cached covers"]
        CS[("Cache Storage<br/>downloaded audio + text")]
    end
    subgraph Vercel["Vercel (Frankfurt)"]
        F["/api/books<br/>create · bin · restore"]
        G["/api/chunks/:id/generate"]
        H["/api/progress"]
    end
    subgraph Voices["Text-to-speech"]
        V1["OpenRouter<br/>(key 1 → key 2 …)"]
        V2[ElevenLabs]
        V3[Gemini]
    end
    subgraph Supa["Supabase (Frankfurt)"]
        DB[("Postgres + RLS<br/>ab_books, ab_chunks,<br/>ab_progress, ab_sessions…")]
        ST[("Storage<br/>private MP3s, PDFs, covers")]
    end
    E -->|chapters + chunks| F --> DB
    P -->|next chunks needed| G
    G -->|claim chunk once| DB
    G --> V1 & V2 & V3
    G -->|MP3| ST
    P -->|download MP3| ST
    P <--> CS
    P -->|position + minutes| H --> DB
```

**The heavy work happens on your device.** Opening a 300-page PDF, cleaning it and splitting it into chapters all runs
in the browser, so the server only ever handles small, quick jobs: "make the audio for this one chunk".

## Engineering highlights

| Piece | File | What's interesting |
|---|---|---|
| Text cleanup | [`lib/pdf/clean.ts`](lib/pdf/clean.ts) | Finds running headers by spotting the same edge text on ≥30% of pages (ignoring digits), footnotes by size and position, and paragraph breaks from line spacing. |
| Chunking | [`lib/book/chunk.ts`](lib/book/chunk.ts) | Splits on sentence boundaries with `Intl.Segmenter`, never crosses a chapter, and re-joins `remark-` + `able` across page breaks. |
| Generate exactly once | [`supabase/migrations/0001_audiobook.sql`](supabase/migrations/0001_audiobook.sql) → `ab_claim_chunk` | One atomic `UPDATE … RETURNING` claims a chunk, so two tabs or a double tap never pay for the same audio twice. A stuck claim can be retaken after 3 minutes. |
| Background playback | [`lib/player/store.ts`](lib/player/store.ts) → `handOff()` | The next part's audio URL is resolved ahead of time and swapped in synchronously inside `ended`; while a part is still on its way, a looping second of silence keeps the phone's audio session alive (3 minutes at most). |
| Lock-screen art | [`lib/player/artwork.ts`](lib/player/artwork.ts) | Draws one honest 512 × 512 square on a canvas (cover photo over a blurred copy of itself, or the cloth cover with the title) and offers only that, so phones stop choosing the square app icon over a tall cover. |
| Locked-phone approvals | [`lib/player/store.ts`](lib/player/store.ts) → `onApprovalNeeded()` | Approve a span of chapters; at a blocked boundary the player stops instead of looping silence, rewrites the Media Session title ("Paused: approve …") and notifies through the service worker. |
| Several free accounts | [`lib/openrouter-keys.ts`](lib/openrouter-keys.ts) | Tries each OpenRouter key in turn, rests a key for an hour after a 429/402, and is shared by the voice and AI-text paths. |
| Offline that opens | [`lib/offline/books.ts`](lib/offline/books.ts), [`public/sw.js`](public/sw.js) | Downloading saves the audio, a JSON snapshot, the book's page, the shelf and the scripts they need; the service worker serves them when the network fails and never stores a login redirect as a page. |
| Instant launch | [`public/sw.js`](public/sw.js), [`components/launch-splash.tsx`](components/launch-splash.tsx) | The start page comes from the copy saved last time (29 ms locally) while a fresh one is fetched; iPhone launch images for every screen size are generated by [`scripts/make-splash.mjs`](scripts/make-splash.mjs). |
| Recently deleted | [`lib/book/delete.ts`](lib/book/delete.ts), [`0005_recently_deleted.sql`](supabase/migrations/0005_recently_deleted.sql) | Soft delete with `deleted_at`; restore within 30 days; files and rows are purged after that or on "Delete forever". |
| Read-along timing | [`lib/tts/timings.ts`](lib/tts/timings.ts) | Exact character timestamps when the voice provides them, otherwise the audio's duration spread by character count. |
| Voices | [`lib/tts/`](lib/tts) | One `TtsProvider` interface for three APIs. Gemini returns raw PCM (encoded to MP3 with lamejs); HeyGen-on-OpenRouter only speaks 44.1 kHz PCM. |

## What broke (and how it was fixed)

The best part of building in public: here's what actually went wrong, each with the fix that now guards it.

1. **"Media could not be screened" (422).** Free vision models reject a blank page image. **Fix:** measure the ink on each rendered page and skip blank pages before any AI call (`lib/pdf/ink.ts`, `tests/ink.test.ts`).
2. **The free voice wouldn't play.** HeyGen's free TTS only answers in PCM at 44.1 kHz. **Fix:** retry with `pcm`, remember which models need it, read the rate from `Content-Type`, encode to MP3 (`tests/openrouter-tts.test.ts`).
3. **"remark… able".** A word hyphenated across a *page* break was read as two words. **Fix:** join across pages when building chunks (`tests/chunk.test.ts`).
4. **One bad scan stopped the whole import.** **Fix:** an OCR failure skips that page with a warning.
5. **"Not started" after 30 seconds of listening.** **Fix:** progress includes the time inside the current chunk (`tests/progress-math.test.ts`).
6. **Abandoned imports left PDFs in storage.** **Fix:** upload only when the book is created.
7. **Slow taps on the phone.** Functions ran in Washington DC while the database lives in Frankfurt. **Fix:** functions pinned to `fra1`, the login token verified locally with its ES256 key, the slow part of the shelf streamed.
8. **Audio stopped about two minutes after locking the phone.** That's one or two parts: the app paused to fetch the next part, and iPhone suspends an installed web app the moment audio stops ([WebKit bug 198277](https://bugs.webkit.org/show_bug.cgi?id=198277)). **Fix:** gapless synchronous hand-off plus a silence bridge (`handOff()` in the player store).
9. **The lock screen showed the app icon, not the book.** The tall cover was offered next to the square icon, and phones pick square. **Fix:** draw a square cover and offer only that (`lib/player/artwork.ts`).
10. **Offline downloads didn't open.** Opening a book is an in-app navigation, so its page was never stored. **Fix:** save the page, the shelf and their assets with the download; fall back to them in the service worker.
11. **A PDF that wouldn't save.** Some text layers contain the NUL character, which Postgres can't store in `text` ("unsupported Unicode escape sequence"). **Fix:** strip control characters on the way in (`lib/text-safe.ts`, `tests/text-safe.test.ts`).
12. **The desktop player scrolled away.** An un-layered `.player-panel { position: relative }` beat Tailwind's layered `lg:sticky`. **Fix:** keep `position` out of the un-layered rule at desktop sizes.
13. **A white screen while the app opened.** The launch image only covers start-up; then the page waited on a sleeping server. **Fix:** serve the start page from the service worker cache, paint the night colour before the stylesheet arrives, and add launch images for every iPhone size.
14. **A finished book deleted by mistake was gone for good.** The free database plan keeps no backups. **Fix:** Recently deleted, a 30-day bin with Undo and Restore (`0005_recently_deleted.sql`).

## Design

The look is a **bindery**: every book gets a generated cloth-bound cover (eight cloth colours, picked from the book's ID)
with a gold-stamped title, and a **red ribbon bookmark whose length shows your progress**; a finished book gets a gold
seal instead. The app is dark by default because you mostly listen at night with the screen locked. Fonts are Newsreader
for book text, Hanken Grotesk for the interface and IBM Plex Mono for times.

**Reviewed, not guessed.** The UI was audited with the [impeccable](https://github.com/pbakaus/impeccable) design skill:
two independent reviews per run (a design-director critique scored on Nielsen's 10 heuristics, and an automated
anti-pattern detector with an in-browser overlay), then fixed and re-run.

| Run | Score | What changed |
|---|---|---|
| First critique | **25 / 40** (Acceptable) | Desktop controls scrolled away, paid approvals invisible with the phone locked, no undo for jumps, ribbons cutting through titles. |
| After fixes | **29 / 40** (Good) | Pinned desktop player, approve-ahead and lock-screen prompts, undo, bindery Stats / Settings / Login, plainer wording; the detector's real findings (low contrast, layout overflow) are gone. |

The launch animation went through impeccable's motion review (frame captures in normal and reduced motion): its
first verdict asked for a fixed pivot, a hidden glint under Reduce Motion and no blind taps during the hold; the second
verdict was "ship".

The logo was designed with the [logo-design skill](https://github.com/kaankiziltug/logo-design-skill) process: a brief,
three concepts tested at 16 px, then a full icon set.

![Logo concepts](docs/screenshots/logo-concepts.png)

The chosen mark, **Ribbon P**, is a P whose stem becomes the bookmark ribbon. It ships as a favicon, an Apple touch icon,
an Android maskable icon (`brand/dist/`) and the iPhone launch screens (`public/splash/`).

## Tech stack

| Layer | Choice | Why |
|---|---|---|
| App | **Next.js 16** (App Router, Turbopack) + **React 19** + TypeScript | Server routes for the short TTS jobs, client components for everything interactive |
| UI | **Tailwind 4**, **shadcn/ui** (Base UI), lucide icons | Accessible primitives, custom "bindery" theme with iOS and Android variants |
| PDF | **pdf.js** (`pdfjs-dist`) in the browser | No upload size limits; the server never parses PDFs |
| Data + auth | **Supabase**: Postgres with Row Level Security, Storage, email + password auth | Every `ab_*` table and storage path is locked to its owner |
| Voices | **OpenRouter** (free/cheap TTS, several accounts), **ElevenLabs**, **Gemini TTS** | Free first, premium when it's worth it |
| Audio | `@breezystack/lamejs`, Media Session API, Cache Storage | PCM → 64 kbps MP3; lock-screen controls and art; offline chapters |
| Offline + launch | Service worker, iPhone launch images (sharp) | Instant start page, offline pages, no white flash |
| Hosting | **Vercel** (functions in Frankfurt), daily cron for the reminder | Same region as the database |
| Tests | **Vitest** (169 tests in 30 files) | Pure logic plus a real-PDF pipeline test |

## Project structure

```text
app/
  (app)/            Shelf, import wizard, player (/book/[id]), stats, settings; loading skeletons
  api/              books (create, bin, restore, deleted), chunks/[id]/generate, voices, progress, ai/*, recap, cron
  login/            Email + password login (allow-listed)
components/
  player/           Player screen, read-along, sheets (chapters, speed, sleep, bookmarks, approval), mini player
  import/           Import wizard and page thumbnails
  library/          Continue card play button, today's goal
  settings/         Voices and fallback order, guests, Recently deleted
  stats/            Bar chart, 12-week heatmap, goal ring
  launch-splash.tsx The opening animation
lib/
  pdf/              Extraction, cleanup, rendering, blank-page detection
  book/             Chapters, chunking, progress maths, recap, display titles, delete / bin
  tts/              Provider interface, ElevenLabs, Gemini, OpenRouter, routing, timings, cost
  player/           Player store, lock-screen artwork, generate-ahead queue, timeline
  offline/          Offline chapter and page downloads
  openrouter-keys.ts, text-safe.ts, supabase/
public/sw.js        Service worker: instant start page, offline pages, covers, notifications
public/splash/      iPhone launch images (scripts/make-splash.mjs)
supabase/migrations/  Schema, RLS, ab_claim_chunk(), storage bucket, guests, voice settings, covers, bin
brand/              Logo concepts, final mark, exported icon set
tests/              Unit tests + tests/fixtures/sample.pdf
```

## Run it yourself

**You need:** Node 20.9+, a Supabase project, and at least one voice key. A free [OpenRouter](https://openrouter.ai/keys) key is enough to start.

```bash
git clone https://github.com/dennis299/pageturn.git && cd pageturn
npm install                 # also copies the pdf.js worker into /public
cp .env.example .env.local  # then fill it in (see below)
```

1. **Database.** Run the files in [`supabase/migrations/`](supabase/migrations) in order (0001 → 0005) in the Supabase SQL editor. They create the `ab_*` tables, RLS policies, the claim function, the private `audiobooks` bucket, guests, voice settings, covers and the Recently deleted column.
2. **Your login.** In Supabase, **Authentication → Users → Add user**, enter your email and a password, tick *Auto Confirm User*, and put the same email in `ALLOWED_EMAILS`.
3. **Run it:** `npm run dev` and open http://localhost:3000.

| Variable | Needed for |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Everything |
| `ALLOWED_EMAILS` | Who may log in (comma-separated) |
| `OPENROUTER_API_KEY` | Free/cheap voices, free AI for chapters, OCR and recaps |
| `OPENROUTER_API_KEY_2` … `_5` | Optional: more free accounts, used when one hits its daily limit |
| `ELEVENLABS_API_KEY` | ElevenLabs voices |
| `GEMINI_API_KEY` | Gemini voices and backup AI |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `CRON_SECRET`, `SUPABASE_SECRET_KEY` | Optional: the daily reminder and guest accounts (`npx web-push generate-vapid-keys`) |

**Deploy:** import the repo in Vercel (framework: Next.js), add the same environment variables, and deploy. `vercel.json`
pins the functions to Frankfurt (`fra1`); change it to the region nearest your Supabase project.

## What it costs

Running the app is free on the Vercel Hobby and Supabase Free plans. The only real cost is the voice. For an average
80,000-word book (about 450k characters, or 9–10 hours of audio):

| Voice | Approximate cost for a whole book |
|---|---|
| OpenRouter free models (e.g. HeyGen Voice Turbo free) | **$0** (daily limit per account) |
| Kokoro 82M via OpenRouter | **≈ $0.28** |
| Gemini Flash-Lite TTS on a free AI Studio key | **$0** (about 10 parts a day) |
| ElevenLabs Flash | ≈ 225,000 credits |

Because audio is made a chapter ahead of where you are, you only pay for the chapters you actually listen to.

## Tests

```bash
npm test        # 169 tests: cleanup, chunking, chapters, timings, costs, MP3, queue, progress, key fallback, text safety…
npm run lint
npm run build
```

`tests/pdf-pipeline.test.ts` runs a real PDF (`tests/fixtures/sample.pdf`, generated by `scripts/make-fixture.mjs`) through
extraction, cleanup, chapter detection and chunking. The screenshots use an original demo book generated by
`scripts/make-demo-book.mjs`.

## Limits and next steps

- Free OpenRouter models are rate-limited per account per day; add another free key, or switch a long book to Kokoro.
- iPhone doesn't let web apps change audio volume, so the sleep timer's fade-out works on Android and desktop and simply stops on iPhone.
- iPhone reads launch images when the app is added to the Home Screen; after changing them, remove and re-add the app.
- Some PDFs merge a subtitle into the first sentence during extraction.
- Ideas: password reset by email, EPUB support, CarPlay-friendly chapter art, sharing a bookmark as an image.

## License

[MIT](LICENSE). The demo book in `docs/demo/` and the screenshots are original and covered by the same license.

---

<div align="center">
Built by <a href="https://github.com/dennis299">dennis299</a> with Claude Code · part of the Built &amp; Broken weekly builds
</div>
