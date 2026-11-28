"use client";
import { toast } from "sonner";
import { BlobUrlCache } from "@/lib/audio/blob-cache";
import { isCurrentTake } from "@/lib/audio/take";
import { displayTitle } from "@/lib/book/display";
import { formatClock } from "@/lib/book/progress-math";
import { shouldOfferRecap } from "@/lib/book/recap";
import { clothFor, coverSrc } from "@/lib/cover";
import { backfillCover } from "@/lib/cover-image";
import { BUCKET } from "@/lib/env";
import { dayKey } from "@/lib/stats/streak";
import type { BookRow, ChunkRow, ProviderId } from "@/lib/db/types";
import { createClient } from "@/lib/supabase/client";
import { estimateCost, type Cost } from "@/lib/tts/cost";
import { forgetOfflineAudio, loadOfflineBook } from "@/lib/offline/books";
import { mergeProgress, readLocalProgress, writeLocalProgress, type Progress } from "./progress";
import { chunksToGenerate, needsApproval } from "./queue";
import { bookArtwork } from "./artwork";
import { chapterTimeline, fromChapterTime, toChapterTime, type Timeline } from "./timeline";

export type ChunkMeta = Omit<ChunkRow, "text" | "user_id" | "claimed_at" | "updated_at">;
export type ChapterMeta = { idx: number; title: string; firstChunk: number; lastChunk: number; charCount: number };

export type PlayerState = {
  book: BookRow | null;
  chapters: ChapterMeta[];
  chunks: ChunkMeta[];
  pos: { chunkIdx: number; offsetSec: number };
  playing: boolean;
  /** You pressed play but the audio isn't ready yet. */
  waiting: boolean;
  rate: number;
  sleep: { endsAt: number; minutes: number } | { endOfChapter: true } | null;
  /** The voice changed on its own (the old one hit a limit): said in the player until you dismiss it. */
  voiceNotice: { name: string; from: string } | null;
  /** Where you last paused the voice, so reading on in silence can always go back to it. */
  listenMark: { chunkIdx: number; offsetSec: number } | null;
  credits: number | null;
  approvalFor: number | null;
  error: string | null;
  finished: boolean;
  offline: boolean;
  lastListenedAt: string | null;
  /** Today's "previously on…" recap: prepared on a new day, spoken on the first Play. */
  recap: { status: "none" | "preparing" | "ready" | "playing" | "done"; text: string | null };
};

export const RATES = [0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5];
const CHUNK_COLS = "id,book_id,idx,chapter_idx,page,char_count,status,audio_path,duration_sec,timings,provider,error";
const SESSION_GAP_MS = 5 * 60_000;
const MAX_PARALLEL = 2;
/** The sleep timer fades the voice out over its last seconds instead of cutting it off. */
const FADE_SEC = 12;

/**
 * Silence as a WAV data URL. 0.2 s played inside a tap unlocks audio on iOS; a looping second of
 * it keeps the phone's audio session alive while the next part is still on its way.
 */
function silentWav(seconds = 0.2): string {
  const rate = 8000;
  const n = Math.round(rate * seconds);
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF");
  v.setUint32(4, 36 + n * 2, true);
  w(8, "WAVE");
  w(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, "data");
  v.setUint32(40, n * 2, true);
  let bin = "";
  new Uint8Array(buf).forEach((b) => (bin += String.fromCharCode(b)));
  return `data:audio/wav;base64,${btoa(bin)}`;
}

export const initialPlayerState: PlayerState = {
  book: null,
  chapters: [],
  chunks: [],
  pos: { chunkIdx: 0, offsetSec: 0 },
  playing: false,
  waiting: false,
  rate: 1,
  sleep: null,
  voiceNotice: null,
  listenMark: null,
  credits: null,
  approvalFor: null,
  error: null,
  finished: false,
  offline: false,
  lastListenedAt: null,
  recap: { status: "none", text: null },
};

/** Owns the single <audio> element and everything about listening to one book. */
export class PlayerStore {
  private state: PlayerState = initialPlayerState;
  private listeners = new Set<() => void>();
  private audio: HTMLAudioElement;
  private blobs = new BlobUrlCache(4);
  private loadedChunk: number | null = null;
  /** The file of the recording that is loaded in the player: which take of the part it is. */
  private loadedPath: string | null = null;
  private loadToken = 0;
  private inflight = new Set<number>();
  private orPricing: { prompt: number; completion: number } | undefined;
  private askBeforePaid = true;
  private texts = new Map<number, string>();
  private sessionId: string | null = null;
  private lastPauseAt = 0;
  private listened = 0;
  private lastTick = 0;
  private lastLocalSave = 0;
  private syncTimer: ReturnType<typeof setInterval> | undefined;
  private unlocked = false;
  private mode: "book" | "recap" = "book";
  /** False while you only read, or while the last book is just sitting in the mini player: no audio is made until it's wanted. */
  private audioWanted = true;
  private hiddenAt = 0;
  private retried = new Set<string>();
  private art: { key: string; url: string | null } | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private opening: string | null = null;
  private recapAudio: Promise<{ text: string; url: string } | null> | null = null;
  /** Silence looping between parts (see holdWithSilence). */
  private fillerOn = false;
  private fillerTimer: ReturnType<typeof setTimeout> | undefined;
  private fillerUrl = silentWav(1);
  /** The place last sent to the server, so just opening a book doesn't re-save it (and promote it to "Continue"). */
  private savedPos: { chunkIdx: number; offsetSec: number } | null = null;

  constructor() {
    this.audio = new Audio();
    this.audio.preload = "auto";
    this.audio.setAttribute("playsinline", "");
    this.rateFromStorage();
    this.wireAudio();
    this.wireLifecycle();
  }

  // ---- subscription -------------------------------------------------------
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = () => this.state;
  private set(patch: Partial<PlayerState>) {
    this.state = { ...this.state, ...patch };
    if (patch.chunks) this.dropStaleAudio();
    // Nothing is waiting to play any more (paused, failed, needs approval): stop holding the audio session.
    if (this.fillerOn && !this.state.waiting) this.stopFiller();
    this.listeners.forEach((l) => l());
  }

  /**
   * The recording in the player belongs to one take of a part. If that part has since been sent
   * back to be remade, or remade (a new voice, corrected text), the recording is the old one:
   * let go of it, so play waits for the new audio instead of repeating the old.
   */
  private dropStaleAudio() {
    const idx = this.loadedChunk;
    if (idx === null || this.mode === "recap") return;
    const part = this.state.chunks[idx];
    if (isCurrentTake(part, this.loadedPath)) return;
    const wasPlaying = this.state.playing;
    this.loadedChunk = null;
    this.loadedPath = null;
    this.audio.pause();
    if (part) this.blobs.drop([part.id]);
    // The pause above is ignored by the audio events (nothing counts as loaded any more), so say it here.
    this.state = { ...this.state, playing: false, waiting: wasPlaying || this.state.waiting };
    // Already remade: load the new recording. Still being remade: the usual "part is ready" step loads it.
    if (part?.status === "ready" && part.audio_path) void this.load(idx, this.state.pos.offsetSec, this.state.waiting);
  }

  // ---- derived ------------------------------------------------------------
  chapterOf(chunkIdx: number): ChapterMeta | undefined {
    return this.state.chapters.find((c) => chunkIdx >= c.firstChunk && chunkIdx <= c.lastChunk);
  }
  timeline(chapter: ChapterMeta): Timeline {
    return chapterTimeline(this.state.chunks.slice(chapter.firstChunk, chapter.lastChunk + 1));
  }
  chapterCost(chapter: ChapterMeta): Cost {
    const b = this.state.book!;
    // Gemini runs on the owner's free AI Studio key.
    if (b.voice_provider === "gemini") return { unit: "free", amount: 0, label: "Free (AI Studio key)" };
    return estimateCost(chapter.charCount, b.voice_provider, b.voice_model ?? undefined, this.orPricing);
  }

  // ---- loading ------------------------------------------------------------
  /**
   * Opens a book. `quiet` loads it without making any audio yet: for silent reading, and for the
   * last book waiting in the mini player when the app starts.
   */
  async open(bookId: string, opts: { quiet?: boolean } = {}) {
    if (this.state.book?.id === bookId) {
      if (!opts.quiet) this.wantAudio();
      return;
    }
    if (this.opening === bookId) {
      // Already on its way (the mini player was loading it, or a double tap): don't load it twice.
      if (!opts.quiet) this.audioWanted = true;
      return;
    }
    this.opening = bookId;
    this.audioWanted = !opts.quiet;
    if (this.state.book) this.stop();
    this.set({ ...initialPlayerState, rate: this.state.rate });
    this.texts.clear();
    this.blobs.clear();
    this.loadedChunk = null;

    const supabase = createClient();
    try {
      // No connection: don't wait for requests that can't succeed, open the downloaded copy.
      if (!navigator.onLine) throw new Error("You're offline and this book isn't downloaded.");
      const [bookRes, chRes, ckRes, prRes] = await Promise.all([
        supabase.from("ab_books").select("*").eq("id", bookId).is("deleted_at", null).single(),
        supabase.from("ab_chapters").select("idx,title,first_chunk,last_chunk,char_count").eq("book_id", bookId).order("idx"),
        supabase.from("ab_chunks").select(CHUNK_COLS).eq("book_id", bookId).order("idx").range(0, 19999),
        supabase.from("ab_progress").select("chunk_idx,offset_sec,updated_at").eq("book_id", bookId).maybeSingle(),
      ]);
      if (this.opening !== bookId) return;
      if (bookRes.error) throw bookRes.error;
      if (chRes.error) throw chRes.error;
      if (ckRes.error) throw ckRes.error;
      const server: Progress | undefined = prRes.data
        ? { chunkIdx: prRes.data.chunk_idx, offsetSec: prRes.data.offset_sec, updatedAt: prRes.data.updated_at }
        : undefined;
      this.loadBook(
        bookRes.data as BookRow,
        (chRes.data ?? []).map((c) => ({ idx: c.idx, title: c.title, firstChunk: c.first_chunk, lastChunk: c.last_chunk, charCount: c.char_count })),
        (ckRes.data ?? []) as ChunkMeta[],
        server,
        false,
      );
    } catch (e) {
      const snap = await loadOfflineBook(bookId).catch(() => null);
      if (this.opening !== bookId) return;
      if (snap) {
        this.loadBook(snap.book, snap.chapters, snap.chunks, undefined, true);
        for (const [idx, text] of Object.entries(snap.texts)) this.texts.set(Number(idx), text);
      } else if (opts.quiet) {
        // The book that was waiting in the mini player is gone (deleted elsewhere): just drop it.
        forgetLastBook(bookId);
      } else {
        this.set({ error: e instanceof Error ? e.message : "Couldn't open this book." });
      }
    } finally {
      if (this.opening === bookId) this.opening = null;
    }
  }

  private loadBook(book: BookRow, chapters: ChapterMeta[], chunks: ChunkMeta[], server: Progress | undefined, offline: boolean) {
    const merged = mergeProgress(readLocalProgress(book.id), server);
    const last = chunks.length - 1;
    const pos = merged ? { chunkIdx: Math.min(Math.max(0, merged.chunkIdx), last), offsetSec: merged.offsetSec } : { chunkIdx: 0, offsetSec: 0 };
    const lastListenedAt = merged && Date.parse(merged.updatedAt) > 0 ? merged.updatedAt : null;
    this.set({ book, chapters, chunks, pos, offline, finished: Boolean(book.finished_at), lastListenedAt, recap: { status: "none", text: null } });
    this.savedPos = { ...pos };
    this.mode = "book";
    this.recapAudio = null;
    this.retried.clear();
    rememberLastBook(book.id);
    if (!offline) void backfillCover(book).then((c) => c && this.state.book?.id === book.id && this.patchBook(c));
    // The day's recap is only written when you've opened the book to listen, not for silent reading
    // and not for the book that's merely waiting in the mini player.
    if (!offline && this.audioWanted && shouldOfferRecap({ posIdx: pos.chunkIdx, lastListenedAt, recapHeardOn: recapHeardOn(book.id) })) {
      this.recapAudio = this.prepareRecap(book.id, pos.chunkIdx);
    }
    this.updateMediaSession();
    void this.prepareCosts().then(() => this.pump());
    void this.load(pos.chunkIdx, pos.offsetSec, false);
  }

  private async prepareCosts() {
    const b = this.state.book;
    if (!b || this.state.offline) return;
    if (b.voice_provider === "openrouter") {
      const r = await fetch("/api/voices?provider=openrouter").then((r) => r.json()).catch(() => null);
      const v = r?.voices?.find((x: { model?: string }) => x.model === b.voice_model);
      this.orPricing = v?.pricing ?? (b.voice_model?.endsWith(":free") ? { prompt: 0, completion: 0 } : undefined);
    }
    if (b.voice_provider === "elevenlabs") await this.refreshCredits();
    const { data: s } = await createClient().from("ab_settings").select("ask_before_paid").maybeSingle();
    this.askBeforePaid = s?.ask_before_paid ?? true;
  }

  async refreshCredits() {
    const r = await fetch("/api/elevenlabs/credits").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (r) this.set({ credits: r.remaining });
  }

  /** Text of a chunk (for read-along), fetched in small batches. */
  async getText(idx: number): Promise<string | null> {
    if (this.texts.has(idx)) return this.texts.get(idx)!;
    const b = this.state.book;
    if (!b) return null;
    const { data } = await createClient().from("ab_chunks").select("idx,text").eq("book_id", b.id).gte("idx", idx).lte("idx", idx + 4);
    for (const r of data ?? []) this.texts.set(r.idx, r.text);
    return this.texts.get(idx) ?? null;
  }

  /** The text of every part of a chapter, in order (one request for what isn't loaded yet). */
  async getChapterTexts(chapter: ChapterMeta): Promise<{ idx: number; text: string }[]> {
    const b = this.state.book;
    if (!b) return [];
    let missing = false;
    for (let i = chapter.firstChunk; i <= chapter.lastChunk; i++) if (!this.texts.has(i)) missing = true;
    if (missing && !this.state.offline) {
      const { data } = await createClient()
        .from("ab_chunks")
        .select("idx,text")
        .eq("book_id", b.id)
        .gte("idx", chapter.firstChunk)
        .lte("idx", chapter.lastChunk);
      for (const r of data ?? []) this.texts.set(r.idx, r.text);
    }
    const out: { idx: number; text: string }[] = [];
    for (let i = chapter.firstChunk; i <= chapter.lastChunk; i++) {
      const text = this.texts.get(i);
      if (text !== undefined) out.push({ idx: i, text });
    }
    return out;
  }

  /** Audio is wanted from now on (you opened the listening view or pressed play): start making it. */
  wantAudio() {
    this.audioWanted = true;
    this.pump();
  }

  /** You're only reading: stop making audio ahead of time (anything already playing carries on). */
  readQuietly() {
    if (!this.state.playing && !this.state.waiting) this.audioWanted = false;
  }

  /**
   * Your place while reading without the voice: the part at the top of the page. Listening later
   * starts from here. Ignored while the voice is playing, because then the voice sets your place.
   */
  readTo(chunkIdx: number) {
    if (!this.state.book || this.state.playing || this.state.waiting || this.mode === "recap") return;
    const idx = Math.min(Math.max(0, chunkIdx), this.state.chunks.length - 1);
    if (idx === this.state.pos.chunkIdx) return;
    this.set({ pos: { chunkIdx: idx, offsetSec: 0 }, finished: false });
    this.persistLocal(true);
    this.updateMediaSession();
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveProgress(), 4000);
  }

  /** Time spent reading counts towards your day like listening does. */
  addReadingTime(seconds: number) {
    if (!this.state.book || seconds <= 0) return;
    if (!this.sessionId || Date.now() - this.lastPauseAt > SESSION_GAP_MS) this.sessionId = crypto.randomUUID();
    this.lastPauseAt = Date.now();
    this.listened += Math.min(60, seconds);
  }

  /** You read to the last line of the book. */
  finishReading() {
    if (!this.state.book || this.state.finished || this.state.playing) return;
    this.set({ finished: true });
    this.saveProgress({ finished: true });
  }

  /** Applies changed book details (title, author, cover) to the open book. */
  patchBook(fields: Partial<BookRow>) {
    const b = this.state.book;
    if (!b) return;
    this.set({ book: { ...b, ...fields } });
    this.updateMediaSession(true);
  }

  // ---- playback -----------------------------------------------------------
  private async load(idx: number, offset: number, autoplay: boolean) {
    const token = ++this.loadToken;
    const chunk = this.state.chunks[idx];
    this.set({ pos: { chunkIdx: idx, offsetSec: offset } });
    this.updateMediaSession();
    if (!chunk || chunk.status !== "ready") {
      this.loadedChunk = null;
      this.set({ waiting: autoplay, playing: false });
      // Asked to play from the lock screen while the part is still being made: hold the audio
      // session with silence, or the phone suspends the app before the part arrives.
      if (autoplay && document.visibilityState === "hidden" && !this.fillerOn && this.unlocked) this.holdWithSilence();
      this.pump();
      return;
    }
    try {
      const url = await this.blobs.get(chunk);
      if (token !== this.loadToken) return;
      let started = false;
      if (this.loadedChunk !== idx || this.loadedPath !== chunk.audio_path) {
        this.fillerOn = false;
        clearTimeout(this.fillerTimer);
        this.audio.loop = false;
        this.audio.src = url;
        this.audio.volume = 1;
        this.loadedChunk = idx;
        this.loadedPath = chunk.audio_path;
        this.audio.playbackRate = this.state.rate;
        // From the top: press play right away, with no gap in which a locked phone decides the app has stopped.
        if (autoplay && offset < 0.05) {
          started = true;
          void this.audio
            .play()
            .catch((e) => token === this.loadToken && this.set({ error: `Playback was blocked: ${e.message}`, playing: false, waiting: false }));
        }
        await new Promise<void>((res) => {
          if (this.audio.readyState >= 1) return res();
          this.audio.addEventListener("loadedmetadata", () => res(), { once: true });
          this.audio.addEventListener("error", () => res(), { once: true });
        });
      }
      if (token !== this.loadToken) return;
      if (!started) this.audio.currentTime = Math.min(offset, Math.max(0, (chunk.duration_sec ?? offset) - 0.05));
      this.audio.playbackRate = this.state.rate;
      if (autoplay && !started) await this.audio.play().catch((e) => this.set({ error: `Playback was blocked: ${e.message}`, playing: false }));
      this.set({ waiting: false });
      // Warm up the next chunk.
      const next = this.state.chunks[idx + 1];
      if (next?.status === "ready") this.blobs.get(next).catch(() => {});
    } catch (e) {
      if (token === this.loadToken) this.set({ error: (e as Error).message, waiting: false, playing: false });
    }
  }

  /** Fetches (or reuses) the recap text and audio for this position, ready to play instantly. */
  private async prepareRecap(bookId: string, posIdx: number): Promise<{ text: string; url: string } | null> {
    this.set({ recap: { status: "preparing", text: null } });
    try {
      const res = await fetch(`/api/books/${bookId}/recap`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ posIdx }),
      });
      if (!res.ok) throw new Error("recap failed");
      const { text, audioPath } = (await res.json()) as { text: string; audioPath: string };
      const { data } = await createClient().storage.from(BUCKET).download(audioPath);
      if (!data || this.state.book?.id !== bookId) throw new Error("no audio");
      const url = URL.createObjectURL(data.type === "audio/mpeg" ? data : new Blob([data], { type: "audio/mpeg" }));
      if (this.state.recap.status === "preparing") this.set({ recap: { status: "ready", text } });
      return { text, url };
    } catch {
      // No recap today (AI busy, offline…): just carry on with the book.
      if (this.state.book?.id === bookId) this.set({ recap: { status: "none", text: null } });
      return null;
    }
  }

  private async playRecap() {
    const prepared = await this.recapAudio;
    if (!prepared || this.state.recap.status === "done") return this.finishRecap(true);
    this.mode = "recap";
    this.loadedChunk = null;
    this.fillerOn = false;
    this.audio.loop = false;
    this.audio.src = prepared.url;
    this.audio.playbackRate = 1;
    this.set({ recap: { status: "playing", text: prepared.text }, waiting: false });
    await this.audio.play().catch(() => this.finishRecap(true));
  }

  /** Ends today's recap (heard or skipped) and, if asked, carries on where you stopped. */
  finishRecap(continuePlaying: boolean) {
    const b = this.state.book;
    if (b) markRecapHeard(b.id);
    const wasRecap = this.mode === "recap";
    this.mode = "book";
    this.recapAudio = null;
    if (wasRecap) this.audio.pause();
    this.set({ recap: { status: "done", text: this.state.recap.text } });
    if (continuePlaying) void this.load(this.state.pos.chunkIdx, this.state.pos.offsetSec, true);
  }

  /**
   * Plays a book from outside its player (the shelf's Continue card). Audio is unlocked inside the
   * tap, so the play that follows once the book has loaded is allowed on iPhone.
   */
  playBook(bookId: string) {
    if (!this.unlocked) {
      this.audio.loop = false;
      this.audio.src = silentWav();
      this.audio.play().catch(() => {});
      this.unlocked = true;
    }
    if (this.state.book?.id === bookId && !this.opening) return this.play();
    void this.open(bookId).then(() => {
      if (this.state.book?.id === bookId) this.play();
    });
  }

  /** Call from a tap. */
  play() {
    if (!this.state.book) return;
    if (this.mode === "recap") {
      this.audio.play().catch(() => {});
      return;
    }
    if (!this.unlocked && this.loadedChunk === null) {
      // Unlock the element inside the tap so later async play() calls are allowed on iOS.
      this.audio.loop = false;
      this.audio.src = silentWav();
      this.audio.play().catch(() => {});
    }
    this.unlocked = true;
    this.audioWanted = true;
    this.set({ error: null });
    if (Date.now() - this.lastPauseAt > SESSION_GAP_MS || !this.sessionId) this.sessionId = crypto.randomUUID();
    if (this.recapAudio && this.state.recap.status !== "done") {
      this.set({ waiting: true });
      return void this.playRecap();
    }
    if (this.state.finished && this.state.pos.chunkIdx >= this.state.chunks.length - 1) {
      this.set({ finished: false });
      return void this.load(0, 0, true);
    }
    if (this.loadedChunk === this.state.pos.chunkIdx) {
      this.audio.playbackRate = this.state.rate;
      this.audio.play().catch((e) => this.set({ error: `Playback was blocked: ${e.message}` }));
    } else {
      void this.load(this.state.pos.chunkIdx, this.state.pos.offsetSec, true);
    }
  }

  pause() {
    this.audio.pause();
    this.set({ waiting: false });
    this.lastPauseAt = Date.now();
    this.saveProgress();
  }

  toggle() {
    if (this.state.playing || this.state.waiting) this.pause();
    else this.play();
  }

  seekTo(chunkIdx: number, offsetSec: number) {
    const autoplay = this.state.playing || this.state.waiting;
    const idx = Math.min(Math.max(0, chunkIdx), this.state.chunks.length - 1);
    if (idx === this.loadedChunk) {
      this.audio.currentTime = offsetSec;
      this.set({ pos: { chunkIdx: idx, offsetSec } });
      this.persistLocal(true);
    } else {
      void this.load(idx, offsetSec, autoplay);
    }
  }

  seekBy(delta: number) {
    const { chunkIdx, offsetSec } = this.state.pos;
    const ch = this.chapterOf(chunkIdx);
    if (!ch) return;
    // Work in book time across neighbouring chapters by hopping chunks.
    let idx = chunkIdx;
    let t = offsetSec + delta;
    const dur = (i: number) => this.state.chunks[i]?.duration_sec ?? this.state.chunks[i]?.char_count / 15;
    while (t < 0 && idx > 0) {
      idx--;
      t += dur(idx);
    }
    while (t > dur(idx) && idx < this.state.chunks.length - 1) {
      t -= dur(idx);
      idx++;
    }
    this.seekTo(idx, Math.max(0, t));
  }

  /** Seek within the current chapter's timeline (for the scrubber). */
  seekChapterTime(t: number) {
    const ch = this.chapterOf(this.state.pos.chunkIdx);
    if (!ch) return;
    const p = fromChapterTime(this.timeline(ch), t);
    this.seekTo(p.chunkIdx, p.offsetSec);
  }

  chapterTime(): { t: number; total: number; chapter: ChapterMeta | undefined } {
    const ch = this.chapterOf(this.state.pos.chunkIdx);
    if (!ch) return { t: 0, total: 0, chapter: undefined };
    const tl = this.timeline(ch);
    return { t: toChapterTime(tl, this.state.pos.chunkIdx, this.state.pos.offsetSec), total: tl.total, chapter: ch };
  }

  /**
   * Moves your place on purpose (a chapter in the list, a bookmark, a sentence tapped while
   * listening) and offers a way back for a few seconds, so a stray tap doesn't lose your place.
   */
  moveTo(chunkIdx: number, offsetSec: number, label: string) {
    const prev = { ...this.state.pos };
    const prevCh = this.chapterOf(prev.chunkIdx);
    this.seekTo(chunkIdx, offsetSec);
    const now = this.state.pos;
    if (now.chunkIdx === prev.chunkIdx && Math.abs(now.offsetSec - prev.offsetSec) < 3) return;
    const at = prevCh ? `${displayTitle(prevCh.title)}, ${formatClock(toChapterTime(this.timeline(prevCh), prev.chunkIdx, prev.offsetSec))}` : "";
    const bookId = this.state.book?.id;
    toast(label, {
      id: "moved",
      duration: 8000,
      description: at ? `You were at ${at}` : undefined,
      action: {
        label: "Undo",
        onClick: () => {
          if (this.state.book?.id === bookId) this.seekTo(prev.chunkIdx, prev.offsetSec);
        },
      },
    });
  }

  jumpChapter(ci: number) {
    const ch = this.state.chapters[ci];
    if (ch) this.seekTo(ch.firstChunk, 0);
  }

  prevChapter() {
    const ch = this.chapterOf(this.state.pos.chunkIdx);
    if (!ch) return;
    const { t } = this.chapterTime();
    this.jumpChapter(t > 5 || ch.idx === 0 ? ch.idx : ch.idx - 1);
  }

  nextChapter() {
    const ch = this.chapterOf(this.state.pos.chunkIdx);
    if (ch && ch.idx < this.state.chapters.length - 1) this.jumpChapter(ch.idx + 1);
  }

  setRate(rate: number) {
    this.audio.playbackRate = rate;
    this.audio.defaultPlaybackRate = rate;
    this.set({ rate });
    try {
      localStorage.setItem("ab-rate", String(rate));
    } catch {}
  }
  private rateFromStorage() {
    try {
      const r = Number(localStorage.getItem("ab-rate"));
      if (RATES.includes(r)) this.state = { ...this.state, rate: r };
    } catch {}
  }

  setSleep(minutes: number | "chapter" | null) {
    this.audio.volume = 1;
    if (minutes === null) this.set({ sleep: null });
    else if (minutes === "chapter") this.set({ sleep: { endOfChapter: true } });
    else this.set({ sleep: { endsAt: Date.now() + minutes * 60_000, minutes } });
  }

  /** Fades the voice out over the sleep timer's last seconds (phones that allow it; iPhone ignores volume). */
  private sleepFade() {
    const s = this.state.sleep;
    const a = this.audio;
    if (!s) return;
    if ("endsAt" in s) {
      const left = (s.endsAt - Date.now()) / 1000;
      if (left <= 0) {
        this.set({ sleep: null });
        this.pause();
        a.volume = 1;
      } else if (left < FADE_SEC) a.volume = Math.max(0.05, left / FADE_SEC);
      return;
    }
    const ch = this.loadedChunk === null ? undefined : this.chapterOf(this.loadedChunk);
    if (!ch || this.loadedChunk !== ch.lastChunk || !a.duration) return;
    const left = (a.duration - a.currentTime) / (a.playbackRate || 1);
    if (left < FADE_SEC) a.volume = Math.max(0.05, left / FADE_SEC);
  }

  /** Forget the open book (after it's deleted). */
  close() {
    forgetLastBook(this.state.book?.id);
    this.stop();
    this.blobs.clear();
    this.texts.clear();
    this.loadedChunk = null;
    this.set({ ...initialPlayerState, rate: this.state.rate });
  }

  private stop() {
    this.saveProgress();
    this.fillerOn = false;
    clearTimeout(this.fillerTimer);
    this.audio.loop = false;
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.audio.load();
    this.inflight.clear();
  }

  // ---- generation ---------------------------------------------------------
  /** Starts generating upcoming chunks (at most two at a time), asking first when a paid chapter needs approval. */
  pump() {
    const { book, chunks, chapters, pos, offline } = this.state;
    if (!book || offline || !navigator.onLine || !this.audioWanted) return;
    const todo = chunksToGenerate(
      chunks,
      chapters.map((c) => ({ idx: c.idx, firstChunk: c.firstChunk, lastChunk: c.lastChunk })),
      pos.chunkIdx,
    ).filter((i) => !this.inflight.has(i));

    // The free Gemini key has a low per-minute limit, so Gemini books make one part at a time.
    const parallel = book.voice_provider === "gemini" ? 1 : MAX_PARALLEL;
    for (const idx of todo) {
      if (this.inflight.size >= parallel) break;
      const ch = this.chapterOf(idx);
      if (!ch) continue;
      const cost = this.chapterCost(ch);
      if (needsApproval(this.state.book!, ch.idx, cost, this.state.credits ?? undefined, this.askBeforePaid)) {
        if (this.state.approvalFor === null) {
          this.set({ approvalFor: ch.idx });
          this.onApprovalNeeded(ch, cost);
        }
        break;
      }
      if (cost.unit !== "free" && !this.state.book!.approved_chapters.includes(ch.idx)) void this.recordApproval(ch.idx);
      void this.generate(idx);
    }
  }

  private async generate(idx: number) {
    const chunk = this.state.chunks[idx];
    if (!chunk) return;
    this.inflight.add(idx);
    this.patchChunk(idx, { status: "generating" });
    const voiceAtStart = voiceKey(this.state.book);
    try {
      const res = await fetch(`/api/chunks/${chunk.id}/generate`, { method: "POST" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? `Generation failed (${res.status})`);
      let row = j.chunk as ChunkRow;
      if (voiceKey(this.state.book) !== voiceAtStart) {
        // You changed the voice while this part was being made, and switchVoice already sent it back
        // to be remade: whatever came back is in the old voice, so drop it and make it again.
        row = { ...row, status: "pending", audio_path: null, duration_sec: null, timings: null, error: null };
        delete j.switchedTo;
      }
      this.patchChunk(idx, {
        status: row.status,
        audio_path: row.audio_path,
        duration_sec: row.duration_sec,
        timings: row.timings,
        error: row.error,
        provider: row.provider,
      });
      if (row.status === "failed") this.set({ error: row.error ?? "Couldn't make the audio for this part." });
      if (j.switchedTo) void this.onVoiceSwitched(j.switchedTo);
      if (row.status === "generating") setTimeout(() => this.refreshChunk(idx), 5000);
      if (row.status === "ready" && this.state.book?.voice_provider === "elevenlabs") void this.refreshCredits();
    } catch (e) {
      this.patchChunk(idx, { status: "failed", error: (e as Error).message });
      this.set({ error: (e as Error).message });
    } finally {
      this.inflight.delete(idx);
    }
    const now = this.state.chunks[idx];
    if (idx === this.state.pos.chunkIdx && now?.status === "ready" && this.loadedChunk !== idx) {
      void this.load(idx, this.state.pos.offsetSec, this.state.waiting);
    } else if (idx === this.state.pos.chunkIdx + 1 && now?.status === "ready") {
      this.blobs.get(now).catch(() => {});
    }
    if (now?.status !== "failed") this.pump();
  }

  /** The server routed to another voice because this one hit a limit: follow it for the rest of the book. */
  private async onVoiceSwitched(name: string) {
    const b = this.state.book;
    if (!b) return;
    toast.message(`Switched to ${name}`, { description: "The previous voice hit its limit, so the rest of the book uses this one." });
    this.set({ voiceNotice: { name, from: b.voice_name } });
    if (document.visibilityState === "hidden")
      void notify(`Now reading with ${name}`, `${b.voice_name} hit its limit, so the rest of “${b.title}” uses ${name}.`, `/book/${b.id}`, `voice-${b.id}`);
    const { data } = await createClient().from("ab_books").select("voice_provider,voice_id,voice_name,voice_model").eq("id", b.id).single();
    if (data) this.set({ book: { ...this.state.book!, ...data } as BookRow });
    this.orPricing = undefined;
    await this.prepareCosts();
  }

  private async refreshChunk(idx: number) {
    const c = this.state.chunks[idx];
    if (!c) return;
    const { data } = await createClient().from("ab_chunks").select(CHUNK_COLS).eq("id", c.id).single();
    if (data) {
      this.patchChunk(idx, data as ChunkMeta);
      if (data.status === "generating") setTimeout(() => this.refreshChunk(idx), 5000);
      else if (data.status === "ready" && idx === this.state.pos.chunkIdx && this.loadedChunk !== idx)
        void this.load(idx, this.state.pos.offsetSec, this.state.waiting);
      else this.pump();
    }
  }

  private patchChunk(idx: number, patch: Partial<ChunkMeta>) {
    const chunks = this.state.chunks.slice();
    if (!chunks[idx]) return;
    chunks[idx] = { ...chunks[idx], ...patch };
    this.set({ chunks });
  }

  private recordApproval(ci: number) {
    return this.recordApprovals([ci]);
  }

  private async recordApprovals(cis: number[]) {
    const b = this.state.book!;
    const add = cis.filter((c) => !b.approved_chapters.includes(c));
    if (!add.length) return;
    const approved = [...b.approved_chapters, ...add];
    this.set({ book: { ...b, approved_chapters: approved } });
    await createClient().from("ab_books").update({ approved_chapters: approved }).eq("id", b.id);
  }

  /** Chapters an approval covers: this one, the next few, or (with "rest") this one and every later one. */
  private approvalSpan(ci: number, span: number | "rest"): number[] {
    const last = span === "rest" ? this.state.chapters.length - 1 : Math.min(this.state.chapters.length - 1, ci + Math.max(1, span) - 1);
    const out: number[] = [];
    for (let i = ci; i <= last; i++) out.push(i);
    return out;
  }

  /** What approving this span would cost, from the chapters' length. */
  spanCost(ci: number, span: number | "rest"): Cost {
    const b = this.state.book!;
    const chars = this.approvalSpan(ci, span).reduce((n, i) => n + (this.state.chapters[i]?.charCount ?? 0), 0);
    if (b.voice_provider === "gemini") return { unit: "free", amount: 0, label: "Free (AI Studio key)" };
    return estimateCost(chars, b.voice_provider, b.voice_model ?? undefined, this.orPricing);
  }

  /**
   * Approves paid audio for a chapter and, if you like, the next ones too, so a night's listening
   * doesn't stop at every chapter waiting for a tap you can't give with the phone locked. "rest"
   * approves this chapter and turns on keep-going for the book (which still asks before an
   * ElevenLabs chapter would use more than 10% of the credits left).
   */
  async approve(ci: number, span: number | "rest" = 1) {
    const list = span === "rest" ? [ci] : this.approvalSpan(ci, span);
    await this.recordApprovals(list);
    if (span === "rest" && !this.state.book?.auto_continue) await this.setAutoContinue(true);
    this.set({ approvalFor: null });
    this.updateMediaSession(true);
    this.pump();
  }

  /**
   * A paid chapter needs your OK. If you're in the app the approval sheet shows; with the phone
   * locked you get a notification (when allowed), and if the audio has already run out the lock
   * screen says what to do instead of looping silence.
   */
  private onApprovalNeeded(ch: ChapterMeta, cost: Cost) {
    const b = this.state.book!;
    if (this.chapterOf(this.state.pos.chunkIdx)?.idx === ch.idx && this.fillerOn) {
      this.stopFiller();
      if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "paused";
    }
    this.updateMediaSession(true);
    if (document.visibilityState !== "hidden") return;
    void notify(
      `Approve “${displayTitle(ch.title)}” to keep listening`,
      lockScreenApproves(b)
        ? `${b.voice_name} is a paid voice (${cost.label}). Press play on the lock screen to make it, or open Pageturn.`
        : `${b.voice_name} is a paid voice (${cost.label}). Open Pageturn to approve it.`,
      `/book/${b.id}`,
      `approve-${b.id}`,
    );
  }

  /** The lock screen's play button: if playback is waiting on approval, pressing it is the approval (not for ElevenLabs). */
  private playFromLockScreen() {
    const pending = this.state.approvalFor;
    const b = this.state.book;
    if (b && pending !== null && this.chapterOf(this.state.pos.chunkIdx)?.idx === pending && lockScreenApproves(b)) void this.approve(pending);
    this.play();
  }

  /** Back to where you stopped listening, after reading on in silence. */
  backToListening() {
    const m = this.state.listenMark;
    if (!m) return;
    this.set({ listenMark: null });
    this.seekTo(m.chunkIdx, m.offsetSec);
    this.persistLocal(true);
  }

  dismissVoiceNotice() {
    this.set({ voiceNotice: null });
  }

  declineApproval() {
    this.set({ approvalFor: null, waiting: false });
  }

  async setAutoContinue(on: boolean) {
    const b = this.state.book!;
    this.set({ book: { ...b, auto_continue: on } });
    await createClient().from("ab_books").update({ auto_continue: on }).eq("id", b.id);
  }

  retry(idx: number) {
    this.set({ error: null });
    void this.generate(idx);
  }

  /**
   * Switches the voice from the next part on. The part playing now finishes in the old voice; every
   * later part that was already made ahead of time (or is being made) is remade in the new one, so
   * the voice really changes instead of flipping back for the parts made in advance.
   */
  async switchVoice(v: { provider: ProviderId; voiceId: string; voiceName: string; model?: string }) {
    const b = this.state.book!;
    const supabase = createClient();
    const patch = { voice_provider: v.provider, voice_id: v.voiceId, voice_name: v.voiceName, voice_model: v.model ?? null, approved_chapters: [] };
    const { error } = await supabase.from("ab_books").update(patch).eq("id", b.id);
    if (error) throw error;
    const from = this.state.pos.chunkIdx;
    const current = this.state.chunks[from];
    // The part you're on is remade too if it has no audio yet; otherwise it plays out in the old voice.
    const firstRedo = current && current.status !== "ready" ? from : from + 1;
    const redo = (c: ChunkMeta) => c.idx >= firstRedo && c.status !== "pending";
    const reset = this.state.chunks.filter(redo);
    if (reset.length) {
      const { error: e2 } = await supabase
        .from("ab_chunks")
        .update({ status: "pending", error: null, claimed_at: null })
        .eq("book_id", b.id)
        .gte("idx", firstRedo)
        .neq("status", "pending");
      if (e2) throw e2;
    }
    // Failed parts before your position get another go with the new voice too.
    await supabase.from("ab_chunks").update({ status: "pending", error: null }).eq("book_id", b.id).lt("idx", firstRedo).eq("status", "failed");
    // Forget old-voice audio already fetched or downloaded for the parts that will be remade.
    this.blobs.drop(reset.map((c) => c.id));
    void forgetOfflineAudio(b.id, reset.map((c) => c.id)).catch(() => {});
    this.set({
      book: { ...b, ...patch },
      chunks: this.state.chunks.map((c) =>
        redo(c) || (c.idx < firstRedo && c.status === "failed") ? { ...c, status: "pending", error: null } : c,
      ),
      error: null,
      approvalFor: null,
    });
    // The current part may have been waiting on the old voice; load it again once the new voice has made it.
    if (firstRedo === from) this.loadedChunk = null;
    this.orPricing = undefined;
    await this.prepareCosts();
    this.pump();
  }

  // ---- progress -----------------------------------------------------------
  private persistLocal(force = false) {
    const b = this.state.book;
    if (!b) return;
    const now = Date.now();
    if (!force && now - this.lastLocalSave < 2000) return;
    this.lastLocalSave = now;
    writeLocalProgress(b.id, { ...this.state.pos, updatedAt: new Date(now).toISOString() });
  }

  /** Sends your place (and listening time) to the server; uses sendBeacon when the page is closing. */
  saveProgress(opts: { beacon?: boolean; finished?: boolean } = {}) {
    const b = this.state.book;
    if (!b) return;
    // Nothing new (you only opened the book, or looked away): don't touch the saved place's time,
    // or the shelf would treat a book you merely opened as the one you're reading.
    const p = this.state.pos;
    const same = this.savedPos && this.savedPos.chunkIdx === p.chunkIdx && Math.abs(this.savedPos.offsetSec - p.offsetSec) < 0.5;
    if (same && !opts.finished && this.listened <= 0.5) return;
    this.savedPos = { ...p };
    const updatedAt = new Date().toISOString();
    writeLocalProgress(b.id, { ...this.state.pos, updatedAt });
    const body = JSON.stringify({
      bookId: b.id,
      chunkIdx: this.state.pos.chunkIdx,
      offsetSec: Math.round(this.state.pos.offsetSec * 10) / 10,
      updatedAt,
      sessionId: this.sessionId ?? undefined,
      addSeconds: this.listened > 0.5 ? Math.min(600, this.listened) : undefined,
      finished: opts.finished || undefined,
    });
    this.listened = 0;
    if (opts.beacon && navigator.sendBeacon) {
      navigator.sendBeacon("/api/progress", new Blob([body], { type: "application/json" }));
    } else {
      fetch("/api/progress", { method: "POST", body, headers: { "Content-Type": "application/json" }, keepalive: true }).catch(() => {
        queueOfflineProgress(body);
      });
    }
    this.set({ lastListenedAt: updatedAt });
  }

  // ---- audio + page events ------------------------------------------------
  private wireAudio() {
    const a = this.audio;
    // Tell the lock screen / Control Center whether Pageturn is playing, so it shows the right button.
    const mediaState = (s: MediaSessionPlaybackState) => {
      if ("mediaSession" in navigator) navigator.mediaSession.playbackState = s;
    };
    a.addEventListener("playing", () => mediaState("playing"));
    // A part ending (the next one starts at once) or the silence between parts isn't a real pause:
    // telling the phone "paused" there is what lets it put the app to sleep.
    a.addEventListener("pause", () => !a.ended && !this.fillerOn && mediaState("paused"));
    a.addEventListener("play", () => {
      if (this.mode === "recap") return this.set({ playing: true, waiting: false });
      if (this.loadedChunk === null) return; // the silent unlock clip
      this.lastTick = performance.now();
      this.set({ playing: true, waiting: false, listenMark: null });
      this.startSync();
    });
    a.addEventListener("pause", () => {
      if (this.mode === "recap") return this.set({ playing: false });
      if (this.loadedChunk === null) return;
      // A real pause (not a part ending): remember the spot, so reading on can find its way back.
      if (!a.ended) this.set({ playing: false, listenMark: { ...this.state.pos } });
      else this.set({ playing: false });
      this.stopSync();
    });
    a.addEventListener("timeupdate", () => {
      if (this.loadedChunk === null || this.loadedChunk !== this.state.pos.chunkIdx) return;
      const now = performance.now();
      if (!a.paused) this.listened += Math.min(2, Math.max(0, (now - this.lastTick) / 1000));
      this.lastTick = now;
      this.set({ pos: { chunkIdx: this.loadedChunk, offsetSec: a.currentTime } });
      this.persistLocal();
      this.updatePositionState();
      this.sleepFade();
    });
    a.addEventListener("error", () => {
      // A part that won't play (the phone dropped it while the app was away, or a bad download):
      // fetch it again once before giving up, instead of leaving the player stuck.
      if (this.mode === "recap") return this.finishRecap(true);
      const idx = this.loadedChunk;
      const chunk = idx === null ? undefined : this.state.chunks[idx];
      if (idx === null || !chunk) return;
      const wasPlaying = this.state.playing || this.state.waiting;
      this.blobs.drop([chunk.id]);
      this.loadedChunk = null;
      if (this.retried.has(chunk.id)) {
        this.retried.delete(chunk.id);
        this.set({ playing: false, waiting: false, error: "This part wouldn't play. Check your connection and press play again." });
        return;
      }
      this.retried.add(chunk.id);
      void this.load(idx, this.state.pos.offsetSec, wasPlaying);
    });
    a.addEventListener("ended", () => {
      if (this.mode === "recap") return this.finishRecap(true);
      if (this.loadedChunk === null) return;
      const idx = this.loadedChunk;
      const next = idx + 1;
      if (next >= this.state.chunks.length) {
        this.set({ playing: false, finished: true, pos: { chunkIdx: idx, offsetSec: this.state.chunks[idx]?.duration_sec ?? 0 } });
        this.saveProgress({ finished: true });
        return;
      }
      const s = this.state.sleep;
      const chapterEnds = this.chapterOf(next)?.idx !== this.chapterOf(idx)?.idx;
      if (s && "endOfChapter" in s && chapterEnds) {
        this.set({ sleep: null });
        this.audio.volume = 1;
        void this.load(next, 0, false);
        this.saveProgress();
        return;
      }
      this.handOff(next);
    });
  }

  /**
   * One part has ended: start the next one in the same moment. On a locked iPhone (and in an
   * installed web app in general) the phone suspends the app as soon as audio stops, so waiting
   * for anything here, even a quick fetch, is what made playback die after a part or two.
   */
  private handOff(next: number) {
    const chunk = this.state.chunks[next];
    const url = chunk?.status === "ready" ? this.blobs.peek(chunk) : undefined;
    if (chunk && url) {
      ++this.loadToken;
      this.fillerOn = false;
      clearTimeout(this.fillerTimer);
      this.audio.loop = false;
      this.audio.src = url;
      this.loadedChunk = next;
      this.loadedPath = chunk.audio_path;
      this.audio.playbackRate = this.state.rate;
      void this.audio.play().catch((e) => this.set({ error: `Playback was blocked: ${e.message}`, playing: false }));
      this.set({ pos: { chunkIdx: next, offsetSec: 0 }, waiting: false });
      this.updateMediaSession();
      const after = this.state.chunks[next + 1];
      if (after?.status === "ready") this.blobs.get(after).catch(() => {});
      this.pump();
      return;
    }
    // The next chapter is waiting for your OK: stop cleanly and say so on the lock screen, rather
    // than looping silence for minutes. Approving (in the app or with the lock screen's play) carries on.
    const nextCh = this.chapterOf(next);
    if (this.state.approvalFor !== null && nextCh?.idx === this.state.approvalFor) {
      this.loadedChunk = null;
      this.loadedPath = null;
      this.set({ pos: { chunkIdx: next, offsetSec: 0 }, playing: false, waiting: true });
      this.stopSync();
      this.saveProgress();
      this.updateMediaSession(true);
      if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "paused";
      return;
    }
    // The next part isn't here yet (still downloading or being made): keep the audio session
    // alive with silence until it is, then load() swaps it in.
    this.holdWithSilence();
    void this.load(next, 0, true);
  }

  /** Plays looping silence so the phone keeps the app awake while the next part arrives (3 minutes at most). */
  private holdWithSilence() {
    this.loadedChunk = null;
    this.loadedPath = null;
    this.fillerOn = true;
    this.set({ waiting: true, playing: false });
    this.audio.loop = true;
    this.audio.src = this.fillerUrl;
    void this.audio.play().catch(() => {});
    clearTimeout(this.fillerTimer);
    this.fillerTimer = setTimeout(() => {
      if (!this.fillerOn) return;
      this.stopFiller();
      this.set({ waiting: false, error: "The next part took too long to arrive. Press play to try again." });
    }, 180_000);
  }

  private stopFiller() {
    this.fillerOn = false;
    clearTimeout(this.fillerTimer);
    if (this.audio.loop) {
      this.audio.loop = false;
      this.audio.pause();
    }
  }

  private startSync() {
    this.stopSync();
    this.syncTimer = setInterval(() => this.saveProgress(), 10_000);
  }
  private stopSync() {
    if (this.syncTimer) clearInterval(this.syncTimer);
    this.syncTimer = undefined;
  }

  private wireLifecycle() {
    const flushHidden = () => {
      if (document.visibilityState === "hidden") {
        this.hiddenAt = Date.now();
        this.saveProgress({ beacon: true });
      } else {
        void this.resume();
      }
    };
    document.addEventListener("visibilitychange", flushHidden);
    window.addEventListener("pagehide", () => this.saveProgress({ beacon: true }));
    window.addEventListener("online", () => {
      flushOfflineProgress();
      this.pump();
    });
    if ("mediaSession" in navigator) {
      const ms = navigator.mediaSession;
      const on = (action: MediaSessionAction, fn: MediaSessionActionHandler) => {
        try {
          ms.setActionHandler(action, fn);
        } catch {}
      };
      on("play", () => this.playFromLockScreen());
      on("pause", () => this.pause());
      on("seekbackward", (d) => this.seekBy(-(d.seekOffset ?? 15)));
      on("seekforward", (d) => this.seekBy(d.seekOffset ?? 30));
      on("previoustrack", () => this.prevChapter());
      on("nexttrack", () => this.nextChapter());
      on("seekto", (d) => d.seekTime !== undefined && this.seekChapterTime(d.seekTime));
    }
  }

  /**
   * Back in the app after it was in the background. The phone may have paused the audio or thrown
   * away what was loaded, and parts may have finished being made meanwhile: bring the player back
   * in step with reality instead of showing a stale screen.
   */
  private async resume() {
    const b = this.state.book;
    if (!b) return;
    if (this.state.playing && this.audio.paused) this.set({ playing: false });
    if (this.state.offline || !navigator.onLine) return;
    void flushOfflineProgress();
    const away = Date.now() - this.hiddenAt;
    if (this.hiddenAt && away > 20_000 && !this.state.playing) {
      const { data } = await createClient().from("ab_chunks").select(CHUNK_COLS).eq("book_id", b.id).order("idx").range(0, 19999);
      if (data?.length && this.state.book?.id === b.id && data.length === this.state.chunks.length) {
        const fresh = data as ChunkMeta[];
        const old = this.state.chunks;
        const changed = fresh.some((c, i) => !this.inflight.has(i) && (c.status !== old[i].status || c.audio_path !== old[i].audio_path));
        // Parts being made by this window keep their local "generating" state.
        if (changed) this.set({ chunks: fresh.map((c, i) => (this.inflight.has(i) ? old[i] : c)) });
        const at = this.state.pos;
        if (this.state.chunks[at.chunkIdx]?.status === "ready" && this.loadedChunk !== at.chunkIdx) void this.load(at.chunkIdx, at.offsetSec, this.state.waiting);
      }
    }
    this.pump();
  }

  /**
   * Draws the book's lock-screen picture once per cover (photo, or cloth and title): a square
   * image held in memory, so it shows even without a connection.
   */
  private async loadArt(book: BookRow): Promise<void> {
    const src = coverSrc(book);
    const key = `${book.id}|${src ?? ""}|${book.title}|${book.author ?? ""}`;
    if (this.art?.key === key) return;
    this.art = { key, url: null };
    try {
      let photo: Blob | null = null;
      if (src) {
        const res = await fetch(src).catch(() => null);
        if (res?.ok) photo = await res.blob();
      }
      const url = await bookArtwork({ title: book.title, author: book.author, cloth: clothFor(book.id), photo });
      if (this.art?.key !== key || !url) return;
      this.art = { key, url };
      if (this.state.book?.id === book.id) this.updateMediaSession(true);
    } catch {}
  }

  private updateMediaSession(force = false) {
    if (!("mediaSession" in navigator) || !this.state.book) return;
    const book = this.state.book;
    void this.loadArt(book);
    const ch = this.chapterOf(this.state.pos.chunkIdx);
    // Stopped at a chapter that needs your OK: the lock screen says so, and what play will do.
    const blocked = ch && this.state.approvalFor === ch.idx && !this.state.playing;
    const title = blocked ? `Paused: approve “${displayTitle(ch.title)}”` : ch ? displayTitle(ch.title) : book.title;
    const artist = blocked
      ? lockScreenApproves(book)
        ? `Press play to make it (${this.chapterCost(ch).label})`
        : "Open Pageturn to approve it"
      : book.title;
    const cur = navigator.mediaSession.metadata;
    // Only when something changed: replacing the metadata on every part makes the iPhone lock screen redraw and flicker.
    if (!force && cur && cur.title === title && cur.artist === artist) return;
    const icon = (p: string) => new URL(p, location.origin).href;
    const cover = this.art?.key.startsWith(`${book.id}|`) ? this.art.url : null;
    navigator.mediaSession.metadata = new MediaMetadata({
      title,
      artist,
      album: book.author ?? "Pageturn",
      // Only the book's own picture once it's drawn: offered next to the app icon, phones pick the icon.
      artwork: cover
        ? [{ src: cover, sizes: "512x512", type: "image/jpeg" }]
        : [
            { src: icon("/icons/icon-192.png"), sizes: "192x192", type: "image/png" },
            { src: icon("/icons/icon-512.png"), sizes: "512x512", type: "image/png" },
          ],
    });
  }

  private updatePositionState() {
    if (!("mediaSession" in navigator) || !navigator.mediaSession.setPositionState) return;
    const { t, total } = this.chapterTime();
    if (!total) return;
    try {
      navigator.mediaSession.setPositionState({ duration: total, position: Math.min(t, total), playbackRate: this.state.rate });
    } catch {}
  }
}

/**
 * Whether pressing play on the lock screen may approve a paid chapter. Not for ElevenLabs: its
 * credits are shared with the YouTube narration, so that stays a decision made in the app.
 */
function lockScreenApproves(b: BookRow): boolean {
  return b.voice_provider !== "elevenlabs";
}

/** Shows a notification through the service worker, if you've allowed them (the daily reminder asks). */
async function notify(title: string, body: string, url: string, tag: string) {
  try {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.showNotification(title, { body, tag, icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", data: { url } });
  } catch {}
}

function voiceKey(b: BookRow | null): string {
  return b ? `${b.voice_provider}|${b.voice_id}|${b.voice_model ?? ""}` : "";
}

// ---- offline progress queue ----------------------------------------------
const QUEUE_KEY = "ab-progress-queue";
function queueOfflineProgress(body: string) {
  try {
    const q = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]") as string[];
    q.push(body);
    localStorage.setItem(QUEUE_KEY, JSON.stringify(q.slice(-200)));
  } catch {}
}
export async function flushOfflineProgress() {
  let q: string[] = [];
  try {
    q = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]");
    localStorage.removeItem(QUEUE_KEY);
  } catch {}
  for (const body of q) {
    await fetch("/api/progress", { method: "POST", body, headers: { "Content-Type": "application/json" } }).catch(() => queueOfflineProgress(body));
  }
}

// ---- daily recap bookkeeping (per device) --------------------------------
const recapKey = (bookId: string) => `ab-recap:${bookId}`;
function today(): string {
  return dayKey(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone);
}
function recapHeardOn(bookId: string): string | null {
  try {
    return localStorage.getItem(recapKey(bookId));
  } catch {
    return null;
  }
}
function markRecapHeard(bookId: string) {
  try {
    localStorage.setItem(recapKey(bookId), today());
  } catch {}
}

// ---- the book you had open last (per device) -------------------------------
const LAST_BOOK = "ab-last-book";
function rememberLastBook(bookId: string) {
  try {
    localStorage.setItem(LAST_BOOK, bookId);
  } catch {}
}
function forgetLastBook(bookId: string | undefined) {
  try {
    if (bookId && localStorage.getItem(LAST_BOOK) === bookId) localStorage.removeItem(LAST_BOOK);
  } catch {}
}
/** The book to put back in the mini player when the app starts. */
export function lastBookId(): string | null {
  try {
    return localStorage.getItem(LAST_BOOK);
  } catch {
    return null;
  }
}
