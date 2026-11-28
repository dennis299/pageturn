"use client";
import { AUDIO_CACHE, offlineAudioUrl, TAKE_HEADER } from "@/lib/audio/blob-cache";
import { offlineCopyUsable } from "@/lib/audio/take";
import { BUCKET } from "@/lib/env";
import type { BookRow, ChunkRow } from "@/lib/db/types";
import { createClient } from "@/lib/supabase/client";
import type { ChapterMeta, ChunkMeta } from "@/lib/player/store";

export type OfflineSnapshot = {
  book: BookRow;
  chapters: ChapterMeta[];
  chunks: ChunkMeta[];
  texts: Record<number, string>;
  chapterIdxs: number[];
  savedAt: string;
};

const snapUrl = (bookId: string) => `/offline-book/${bookId}`;

/**
 * Pages saved so a downloaded book opens with no connection. Kept apart from the service worker's
 * own cache (public/sw.js), which is emptied whenever the app is updated.
 */
export const PAGES_CACHE = "ab-pages-v1";
const bookPage = (bookId: string) => `/book/${bookId}`;

/**
 * Saves the book's page and the shelf, plus the scripts and styles they need. Opening a book is
 * normally an in-app navigation that never stores the page, so without this the player had
 * nothing to open offline.
 */
export async function savePagesForOffline(bookId: string): Promise<void> {
  const cache = await caches.open(PAGES_CACHE);
  const assets = new Set<string>();
  for (const path of [bookPage(bookId), "/"]) {
    const res = await fetch(path, { headers: { Accept: "text/html" }, credentials: "same-origin" }).catch(() => null);
    // A redirect means the login page came back instead: don't keep that as the book.
    if (!res?.ok || res.redirected || !res.headers.get("content-type")?.includes("text/html")) continue;
    const html = await res.clone().text();
    await cache.put(path, res);
    for (const m of html.matchAll(/\/_next\/static\/[^"'\s)\\]+/g)) assets.add(m[0]);
  }
  await Promise.all(
    [...assets].map(async (url) => {
      if (await caches.match(url)) return;
      const res = await fetch(url).catch(() => null);
      if (res?.ok) await cache.put(url, res);
    }),
  );
}

/** Asks the browser not to clear downloads when the phone is short of space. */
async function keepDownloads() {
  try {
    await navigator.storage?.persist?.();
  } catch {}
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Waits for a part that is being made elsewhere (by the player itself, usually) to be ready. */
async function waitUntilReady(chunkId: string): Promise<ChunkRow> {
  const supabase = createClient();
  for (let i = 0; i < 45; i++) {
    await sleep(4000);
    const { data } = await supabase.from("ab_chunks").select("*").eq("id", chunkId).single();
    const row = data as ChunkRow | null;
    if (row?.status === "ready") return row;
    if (row?.status === "failed") throw new Error(row.error ?? "Couldn't make the audio for part of this chapter.");
    if (row?.status === "pending") {
      // Handed back unfinished: make it here.
      const res = await fetch(`/api/chunks/${chunkId}/generate`, { method: "POST" });
      const j = await res.json().catch(() => ({}));
      if (j.chunk?.status === "ready") return j.chunk as ChunkRow;
    }
  }
  throw new Error("Part of this chapter is taking a long time to make. Try again in a few minutes.");
}

export async function loadOfflineBook(bookId: string): Promise<OfflineSnapshot | null> {
  if (!("caches" in window)) return null;
  const hit = await (await caches.open(AUDIO_CACHE)).match(snapUrl(bookId));
  return hit ? ((await hit.json()) as OfflineSnapshot) : null;
}

export async function listOfflineBooks(): Promise<OfflineSnapshot[]> {
  if (!("caches" in window)) return [];
  const cache = await caches.open(AUDIO_CACHE);
  const keys = (await cache.keys()).filter((r) => new URL(r.url).pathname.startsWith("/offline-book/"));
  const snaps = await Promise.all(keys.map((k) => cache.match(k).then((r) => r?.json() as Promise<OfflineSnapshot>)));
  return snaps.filter(Boolean);
}

/**
 * Saves chapters for listening without a connection: generates any missing audio (one part at a
 * time), stores the MP3s in Cache Storage, and keeps a snapshot of the book so it opens offline.
 * Approval for paid voices must be handled by the caller before this runs.
 */
export async function downloadChapters(
  book: BookRow,
  chapters: ChapterMeta[],
  chunks: ChunkMeta[],
  chapterIdxs: number[],
  onProgress: (done: number, total: number) => void,
): Promise<ChunkMeta[]> {
  const supabase = createClient();
  const cache = await caches.open(AUDIO_CACHE);
  const wanted = chunks.filter((c) => chapterIdxs.includes(c.chapter_idx));
  const updated = new Map(chunks.map((c) => [c.idx, c]));
  let done = 0;
  onProgress(0, wanted.length);

  for (const c of wanted) {
    let row: ChunkMeta = updated.get(c.idx)!;
    if (row.status !== "ready") {
      const res = await fetch(`/api/chunks/${c.id}/generate`, { method: "POST" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "Couldn't make the audio.");
      let fresh = j.chunk as ChunkRow;
      if (fresh.status === "failed") throw new Error(fresh.error ?? "Couldn't make the audio for part of this chapter.");
      // Already being made (the player makes parts ahead of you): wait for it rather than giving up.
      if (fresh.status !== "ready") fresh = await waitUntilReady(c.id);
      row = { ...row, status: "ready", audio_path: fresh.audio_path, duration_sec: fresh.duration_sec, timings: fresh.timings };
      updated.set(c.idx, row);
    }
    const saved = await cache.match(offlineAudioUrl(row.id));
    if (!saved || !offlineCopyUsable(saved.headers.get(TAKE_HEADER), row, true)) {
      const { data, error } = await supabase.storage.from(BUCKET).download(row.audio_path!);
      if (error || !data) throw new Error("Download failed. Check your connection.");
      // Labelled with the take it holds, so a part that is remade later isn't played from this copy.
      await cache.put(offlineAudioUrl(row.id), new Response(data, { headers: { "Content-Type": "audio/mpeg", [TAKE_HEADER]: row.audio_path! } }));
    }
    onProgress(++done, wanted.length);
  }

  const { data: textRows } = await supabase
    .from("ab_chunks")
    .select("idx,text")
    .eq("book_id", book.id)
    .in("chapter_idx", chapterIdxs);
  const prev = await loadOfflineBook(book.id);
  const allChunks = [...updated.values()].sort((a, b) => a.idx - b.idx);
  const snap: OfflineSnapshot = {
    book,
    chapters,
    chunks: allChunks,
    texts: { ...(prev?.texts ?? {}), ...Object.fromEntries((textRows ?? []).map((r) => [r.idx, r.text])) },
    chapterIdxs: [...new Set([...(prev?.chapterIdxs ?? []), ...chapterIdxs])].sort((a, b) => a - b),
    savedAt: new Date().toISOString(),
  };
  await cache.put(snapUrl(book.id), new Response(JSON.stringify(snap), { headers: { "Content-Type": "application/json" } }));
  await savePagesForOffline(book.id).catch(() => {});
  await keepDownloads();
  return allChunks;
}

/**
 * Drops downloaded audio for parts that are being remade (new voice), and marks their chapters as
 * no longer saved, so the download button offers to save them again in the new voice.
 */
export async function forgetOfflineAudio(bookId: string, chunkIds: string[]): Promise<void> {
  if (!("caches" in window) || !chunkIds.length) return;
  const snap = await loadOfflineBook(bookId);
  if (!snap) return;
  const cache = await caches.open(AUDIO_CACHE);
  const gone = new Set(chunkIds);
  await Promise.all(chunkIds.map((id) => cache.delete(offlineAudioUrl(id))));
  const stale = new Set(snap.chunks.filter((c) => gone.has(c.id)).map((c) => c.chapter_idx));
  const next: OfflineSnapshot = {
    ...snap,
    chunks: snap.chunks.map((c) => (gone.has(c.id) ? { ...c, status: "pending", audio_path: null } : c)),
    chapterIdxs: snap.chapterIdxs.filter((i) => !stale.has(i)),
  };
  await cache.put(snapUrl(bookId), new Response(JSON.stringify(next), { headers: { "Content-Type": "application/json" } }));
}

/** Removes a book's downloaded audio and snapshot. */
export async function removeDownload(bookId: string): Promise<void> {
  const snap = await loadOfflineBook(bookId);
  const cache = await caches.open(AUDIO_CACHE);
  if (snap) await Promise.all(snap.chunks.map((c) => cache.delete(offlineAudioUrl(c.id))));
  await cache.delete(snapUrl(bookId));
  await (await caches.open(PAGES_CACHE)).delete(bookPage(bookId));
}

/** Rough size of everything downloaded, in bytes. */
export async function offlineUsage(): Promise<number | null> {
  const est = await navigator.storage?.estimate?.().catch(() => undefined);
  return est?.usage ?? null;
}
