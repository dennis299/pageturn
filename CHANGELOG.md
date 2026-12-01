# Changelog

What changed in Pageturn, newest first. Each entry is one or more commits on `master`; Vercel deploys every push.

## 2026-12-01: Smarter PDF reading and a desktop crash fix

**The voice reads headings like a narrator**
- Headings inside a chapter ("Experiences Create Ideas") are read as their own sentence with a pause, instead of being run into the next sentence ("Experiences Create Ideas our minds are…"). This works even when the heading is printed in the same size type as the body, and on scanned (OCR) pages too.
- Running headers at the top of the page are never read, including a section's own header that repeats on only a few pages, or one set in small, spaced-out capitals ("U N D E R S T A N D I N G  T H E  P R O C E S S").
- Chapter labels printed after their title come first: "Chapter 1: General Knowledge", not "General Knowledge Chapter 1". Same for "Introduction:", "Preview:" and "Section One" (was "SectionOne").
- A title printed one word per line is read as one title ("The Adweek Copywriting Handbook", not "The. Adweek. Copywriting. Handbook.").
- A large first line that carries on in smaller type stays one sentence.

**Margin notes and quote boxes**
- Text in the page margin is no longer merged into the line beside it ("…instrument-rated multi- copywriters have a…").
- Margin quotes that only repeat the page's own text, and lone margin labels like "Axiom 12", are left out. Other margin notes are kept as their own paragraph.

**Better chapters**
- When a book numbers its chapters ("Chapter 1", "Chapter 2"…), only those and the named sections around them (Introduction, Part, Section, Preview, Epilogue, Appendix…) become chapters. Quote boxes, key ideas in large type and lettering inside pictures no longer start a chapter. Large sentences (pull quotes) never become chapter titles in other books either.

**Fixed: desktop player crashed at the next part**
- On desktop, with the page showing beside the player, moving on to the next part or chapter could crash the app to "This page couldn't load. Reload". Newer Chrome returns a Promise from `scrollIntoView`, and the reading view handed it back to React as a clean-up function.

Books already on your shelf keep the text they were imported with; add a book again to get the new reading.

## 2026-11-28: Locked-phone listening, a redesign pass and a safety net

**Listening with the phone in your pocket**
- Audio keeps playing with the phone locked: the next part starts in the same instant the last one ends, and silence holds the audio session while a part is still arriving (installed web apps were being suspended at the first part boundary, about two minutes in).
- The lock screen, Control Center and Android's media notification show the book's cover (or its cloth cover with the title) instead of the app icon.
- Paid chapters can be approved ahead ("This and the next 2", "The rest of the book"). At a chapter still waiting for approval, playback stops cleanly, the lock screen says what to do, and pressing play there approves it (never for ElevenLabs).
- When a voice hits its limit and another takes over, the player says which and why; Settings marks a voice with no credit left as skipped.
- Sleep timer fades out (where the phone allows it) and marks the active option.

**Voices and saving**
- Several OpenRouter accounts: `OPENROUTER_API_KEY`, `_2` … `_5`, used in turn when one hits its free daily limit.
- "Save without a voice" when importing: the book is saved and opens to read; nothing is made or charged until you press play.
- Fixed: PDFs whose text contains NUL characters failed to save.

**Offline and launch**
- Offline downloads open with no connection: the book's page, the shelf and their scripts are saved with the audio.
- No white screen while the app opens: the start page comes from the copy saved on the device, the first frame is the night colour, and there are iPhone launch images for every screen size (including iPhone Air).
- An animated launch: the Ribbon P is pressed like a foil stamp, a glint crosses the gold, the ribbon drops and settles (approved by impeccable's motion review).

**Control and safety**
- Undo after jumping from the chapter list, a bookmark or a tapped sentence; undo for deleting a bookmark.
- Deleting a book asks in a proper dialog and moves it to **Recently deleted** for 30 days (Undo right away, Restore or Delete forever in Settings). Migration `0005_recently_deleted.sql`.
- The reading view opens on the sentence you were hearing, with "Back to where you stopped listening" after reading on in silence.
- Opening a book without listening no longer moves it to the shelf's Continue card.

**Design (impeccable critique: 25 → 29 / 40)**
- Desktop player stays pinned beside the page and fits the screen; Space / arrows / Shift + arrows on the keyboard.
- Shelf: the Continue card's play button plays; no duplicate mini player; ribbons run down the cover's edge; finished books get a gold seal.
- Stats as a reading ledger with covers; Settings with everyday options first and voices tucked away; a cloth-bound login.
- Plainer wording throughout (voice tabs, voice engine, costs on the final import button), title-cased chapter names, a skeleton while a book opens, keyboard-reachable reading paragraphs, better contrast.

## 2026-11-11: Glass redesign and read-in-silence
- Glass redesign, silent reading (your place follows the page), cover photos and a per-book colour.
- Running headers just below a page's top strip are removed.
- A remade part no longer plays its old recording.

## 2026-11-09
- Fixed voice switching, scroll jank and relaunching from the home screen.

## 2026-11-06
- Easier voice changes per book, your own auto-route order, and the daily "Previously on…" recap.

## 2026-11-05: First release
- Private PDF-to-audiobook PWA: in-browser PDF extraction and cleanup, chapter detection, sentence chunking, three TTS providers, generate-ahead with a cost gate, read-along, resume anywhere, bookmarks, stats, offline chapters, installable.
- Instant-feeling taps (functions in Frankfurt next to the database, local token checks, streamed shelf).
- Voice auto-routing, guest accounts, native iOS and Android looks; free Gemini models.
- Automatic Vercel deploys from GitHub.
