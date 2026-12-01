import type { HeadingCandidate, OutlineEntry } from "@/lib/pdf/types";
import type { ChapterDraft } from "./types";

const CHAPTERISH = /^(chapter|part|book|prologue|epilogue|introduction|preface|conclusion)\b|^\d+\.?\s+\S|^[IVXLC]+\.?\s/i;
/** "Chapter 3", "Part II", "Section One": the book numbers its chapters in words. */
const NUMBERED_CHAPTER = /^(chapter|part|section|book)\s+(\d{1,3}|[ivxlc]{1,7}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/i;
/** What may start a chapter in a book that numbers its chapters: the numbered headings and the named sections around them. */
const STRUCTURAL =
  /^(chapter|part|section|book|prologue|epilogue|introduction|preface|foreword|afterword|conclusion|preview|appendix|glossary|acknowledg\w*|about the author|notes|bibliography|index)\b/i;
/** A sentence set large (a pull quote, a key idea in a box), not a title. */
const tooLong = (t: string) => t.split(/\s+/).length > 12;

/** "4" → "Chapter 4", "IV" → "Chapter IV"; real titles are left as they are. */
export function chapterTitle(raw: string): string {
  const t = raw.trim();
  const bare = t.match(/^(\d{1,3}|[IVXLC]{1,7})\.?$/i);
  return bare ? `Chapter ${bare[1].toUpperCase()}` : t;
}

function onePerPage(list: ChapterDraft[]): ChapterDraft[] {
  const out: ChapterDraft[] = [];
  for (const c of [...list].sort((a, b) => a.page - b.page)) {
    if (!out.length || out[out.length - 1].page !== c.page) out.push({ ...c, title: chapterTitle(c.title) });
  }
  return out;
}

/**
 * Finds chapters without AI: the PDF's own top-level bookmarks first, then headings that look like
 * chapter titles (or are much larger than body text). Returns null when fewer than two are found.
 *
 * When the book clearly numbers its chapters ("Chapter 1", "Chapter 2"…), only those and the
 * named sections around them (Introduction, Part Two, Appendix…) count: large type elsewhere is a
 * quote box, a key idea or lettering in a picture, and must not start a chapter.
 */
export function detectChapters(i: {
  outline: OutlineEntry[];
  candidates: HeadingCandidate[];
  bodyFontSize: number;
  startPage: number;
  endPage: number;
}): ChapterDraft[] | null {
  const inRange = (p: number) => p >= i.startPage && p <= i.endPage;

  const fromOutline = onePerPage(
    i.outline.filter((o) => o.depth === 0 && inRange(o.page) && o.title).map((o) => ({ title: o.title, page: o.page })),
  );
  if (fromOutline.length >= 2) return fromOutline;

  const candidates = i.candidates.filter((c) => inRange(c.page));
  const numbered = new Set(candidates.filter((c) => NUMBERED_CHAPTER.test(c.text)).map((c) => c.page));
  const strict = numbered.size >= 3;

  const fromHeadings = onePerPage(
    candidates
      .filter((c) =>
        strict
          ? STRUCTURAL.test(c.text) && !tooLong(c.text)
          : CHAPTERISH.test(c.text) || (c.fontSize >= 1.5 * i.bodyFontSize && !tooLong(c.text)),
      )
      .map((c) => ({ title: c.text, page: c.page })),
  );
  return fromHeadings.length >= 2 ? fromHeadings : null;
}

/** Evenly sized parts when a book has no detectable chapters. */
export function fallbackChapters(startPage: number, endPage: number, every = 25): ChapterDraft[] {
  const out: ChapterDraft[] = [];
  for (let p = startPage, n = 1; p <= endPage; p += every, n++) out.push({ title: `Part ${n}`, page: p });
  return out;
}

/** Makes sure nothing between the chosen start page and the first chapter is skipped. */
export function ensureStart(chapters: ChapterDraft[], startPage: number): ChapterDraft[] {
  const sorted = [...chapters].sort((a, b) => a.page - b.page);
  if (!sorted.length || sorted[0].page > startPage) return [{ title: "Opening", page: startPage }, ...sorted];
  return sorted;
}
