import type { CleanPage, HeadingCandidate, Line, PageText } from "./types";

const PAGE_NUMBER = /^\s*(page\s*)?\d{1,4}\s*$/i;
const ROMAN = /^\s*[ivxlcdm]{1,7}\s*$/i;
const EDGE = 0.1;
/**
 * A running header doesn't always sit in the top tenth of the page: a section with a deeper top
 * margin puts it a little lower. So the first (or last) line of a page counts too, down to here.
 */
const OUTER = 0.2;
/** A line in larger type than the body: a title, a lead-in, a quote box. */
const BIG = 1.15;
/** Ends like a sentence (or a clause that the next line carries on). */
const ENDS_SENTENCE = /[.!?:;,"”’)\]…—-]$/;

/**
 * A label printed after the title it belongs to ("General Knowledge  Chapter 1", "…designed to
 * Axiom 2"): pdf.js reads the line left to right, so the label lands at the end.
 */
const TRAILING_LABEL =
  /^(.+?)\s+((?:chapter|part|section|book|lesson|unit|step|axiom|rule|law|principle|appendix|module)\s+(?:\d{1,3}|[ivxlc]{1,7}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve))$/i;
/** A section word printed after its title ("The Origins of This Book  Introduction"). */
const TRAILING_WORD = /^(.+?)\s+(introduction|preface|foreword|prologue|epilogue|afterword|conclusion|preview|summary)$/i;
/** "SectionOne", "PartTwo": a label whose two words were set without a space. */
const GLUED = /^(chapter|part|section|book)(one|two|three|four|five|six|seven|eight|nine|ten|\d{1,3})$/i;

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function quantile(xs: number[], q: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
}

const atEdge = (l: Line) => l.y < EDGE || l.y > 1 - EDGE;
const repeatKey = (t: string) => t.toLowerCase().replace(/\d+/g, "").replace(/\s+/g, " ").trim();
/** The line's exact words (numbers kept), so "Chapter 1" and "Chapter 2" stay different lines. */
const exactKey = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();
const nonSpace = (t: string) => t.replace(/\s/g, "").length;
/** "U N D E R S T A N D I N G  T H E  P R O C E S S": display lettering, never prose. */
const letterSpaced = (t: string) => {
  const tokens = t.trim().split(/\s+/);
  return tokens.length >= 4 && tokens.filter((w) => w.length === 1).length >= 0.8 * tokens.length;
};
const words = (t: string) => t.toLowerCase().match(/[a-z0-9’']+/g) ?? [];

/** Puts a trailing label first: "General Knowledge Chapter 1" → "Chapter 1: General Knowledge". */
export function labelFirst(text: string): string {
  const glued = text.match(GLUED);
  if (glued) return `${glued[1]} ${glued[2]}`;
  const m = text.match(TRAILING_LABEL) ?? text.match(TRAILING_WORD);
  if (!m) return text;
  const rest = m[1].trim();
  const label = m[2][0].toUpperCase() + m[2].slice(1);
  return `${label}: ${rest}`;
}

/**
 * Looks like a heading rather than a line of prose: short, no closing punctuation, and set like a
 * title (Most Words Capitalised, or ALL CAPS).
 */
export function titleLike(text: string): boolean {
  const t = text.trim();
  if (!t || t.length > 90 || ENDS_SENTENCE.test(t) || !/^[\p{Lu}\d“"‘'(]/u.test(t)) return false;
  const ws = t.split(/\s+/);
  if (ws.length > 12) return false;
  const letters = t.replace(/[^\p{L}]/gu, "");
  if (letters.length >= 3 && letters === letters.toUpperCase()) return true;
  const long = ws.filter((w) => w.replace(/[^\p{L}]/gu, "").length >= 4);
  if (!long.length) return ws.length <= 4;
  return long.filter((w) => /^[“"‘'(]?\p{Lu}/u.test(w)).length >= 0.6 * long.length;
}

/**
 * Turns raw PDF lines into readable paragraphs: drops page numbers, running headers/footers,
 * footnotes and margin quotes that repeat the text, joins hyphenated words, marks the headings
 * inside the text, and collects heading candidates for chapter detection.
 */
export function cleanPages(pages: PageText[]): { pages: CleanPage[]; bodyFontSize: number; needsOcr: number[] } {
  const allLines = pages.flatMap((p) => p.lines).filter((l) => l.text.trim());
  const bodyFontSize = median(allLines.map((l) => l.fontSize)) || 11;

  // Running headers/footers: the same edge text (ignoring numbers) on many pages.
  const seen = new Map<string, Set<number>>();
  for (const p of pages)
    for (const l of p.lines) {
      if (!atEdge(l)) continue;
      const k = repeatKey(l.text);
      if (k.length < 3) continue;
      if (!seen.has(k)) seen.set(k, new Set());
      seen.get(k)!.add(p.page);
    }
  const repeatThreshold = Math.max(3, Math.ceil(0.3 * pages.length));
  const repeated = new Set([...seen].filter(([, set]) => set.size >= repeatThreshold).map(([k]) => k));

  // The same header again, but sitting just below the edge strip on some pages: the first or last
  // line of the page, in ordinary type, with exactly the same words as on many other pages. Exact
  // words (not the number-blind key above) so chapter titles that open several pages are kept.
  const outermost = new Map<number, { first?: Line; last?: Line }>();
  for (const p of pages) {
    const lines = p.lines.filter((l) => l.text.trim());
    let first: Line | undefined;
    let last: Line | undefined;
    for (const l of lines) {
      if (!first || l.y < first.y) first = l;
      if (!last || l.y > last.y) last = l;
    }
    outermost.set(p.page, { first, last });
  }
  const nearEdge = (l: Line, page: number) => {
    if (atEdge(l) || l.fontSize >= 1.25 * bodyFontSize) return false;
    const o = outermost.get(page);
    return (l === o?.first && l.y < OUTER) || (l === o?.last && l.y > 1 - OUTER);
  };
  const seenExact = new Map<string, Set<number>>();
  for (const p of pages)
    for (const l of p.lines) {
      if (!atEdge(l) && !nearEdge(l, p.page)) continue;
      const k = exactKey(l.text);
      if (k.length < 3) continue;
      if (!seenExact.has(k)) seenExact.set(k, new Set());
      seenExact.get(k)!.add(p.page);
    }
  const repeatedExact = new Set([...seenExact].filter(([, set]) => set.size >= repeatThreshold).map(([k]) => k));
  // A section's own running header ("THE PURPOSE OF ALL THE GRAPHIC ELEMENTS") only repeats over
  // that section's pages, far fewer than a third of the book. At the very edge of the page the
  // same words three times is enough.
  const repeatedAtEdge = new Set([...seenExact].filter(([, set]) => set.size >= 3).map(([k]) => k));

  const keep = (l: Line, page: number) => {
    if (!l.text.trim()) return false;
    if (atEdge(l) && (PAGE_NUMBER.test(l.text) || ROMAN.test(l.text))) return false;
    if (atEdge(l) && repeated.has(repeatKey(l.text))) return false;
    if (atEdge(l) && repeatedAtEdge.has(exactKey(l.text))) return false;
    // Headers are set in small or spaced-out type; real text at the very edge is body size.
    if (atEdge(l) && (letterSpaced(l.text) || l.fontSize < 0.8 * bodyFontSize)) return false;
    if (nearEdge(l, page) && repeatedExact.has(exactKey(l.text))) return false;
    if (l.y > 0.75 && l.fontSize < 0.85 * bodyFontSize) return false;
    return true;
  };

  const kept = pages.map((p) => ({ page: p.page, lines: p.lines.filter((l) => keep(l, p.page)).sort((a, b) => a.y - b.y) }));

  // Typical line spacing: the lower quartile of gaps between consecutive lines.
  const gaps = kept.flatMap((p) => p.lines.slice(1).map((l, i) => l.y - p.lines[i].y)).filter((g) => g > 0);
  const lineGap = quantile(gaps, 0.25) || 0.03;

  const needsOcr = pages.filter((p) => nonSpace(p.lines.map((l) => l.text).join("")) < 20).map((p) => p.page);

  const out: CleanPage[] = kept.map((p) => {
    const { body, asides, right } = splitAsides(p.lines);
    const paragraphs: string[] = [];
    const big: boolean[] = [];
    const lineCount: number[] = [];
    const headings: HeadingCandidate[] = [];
    let current = "";
    let currentBig = false;
    let lines = 0;
    let prev: Line | undefined;
    const push = () => {
      if (!current) return;
      paragraphs.push(current);
      big.push(currentBig);
      lineCount.push(lines);
    };
    for (const l of body) {
      let text = l.text.replace(/\s+/g, " ").trim();
      const isBig = l.fontSize >= BIG * bodyFontSize;
      if (isBig) text = labelFirst(text);
      const isHeading = l.fontSize >= 1.25 * bodyFontSize && text.length < 120;
      if (isHeading) headings.push({ page: p.page, text, fontSize: l.fontSize });

      // A sentence that carries on in lowercase is one paragraph, even when its first line is set
      // larger (a chapter's lead-in line, a quote box's label line).
      const carriesOn = prev !== undefined && /^[a-z]/.test(text) && !/[.!?]["”’)]?$/.test(current);
      // A heading in body type with hardly more space below it than between lines ("Experiences
      // Create Ideas" over "Our minds are…"): one short line that reads like a title, then a new
      // sentence.
      const afterHeading =
        prev !== undefined &&
        lines === 1 &&
        prev.fontSize < BIG * bodyFontSize &&
        titleLike(current) &&
        /^[\p{Lu}“"‘'(\d]/u.test(text) &&
        (prev.x1 !== undefined && right !== undefined ? prev.x1 < right - 0.08 : l.y - prev.y > 1.1 * lineGap);
      const breakHere =
        !prev ||
        afterHeading ||
        l.y - prev.y > 1.6 * lineGap ||
        (!carriesOn && Math.abs(l.fontSize - prev.fontSize) > 0.15 * bodyFontSize);
      if (breakHere) {
        push();
        current = text;
        currentBig = isBig;
        lines = 1;
      } else {
        if (/[a-z]-$/.test(current) && /^[a-z]/.test(text)) current = current.slice(0, -1) + text;
        else if (/-$/.test(current)) current += text;
        else current += " " + text;
        lines++;
      }
      prev = l;
    }
    push();

    // Margin notes that only repeat the body's own words (pull quotes) are left out; anything else
    // in the margin is kept, as its own paragraph after the text beside it.
    const bodyWords = new Set(words(paragraphs.join(" ")));
    for (const a of asides) {
      // A few words in the margin are a label ("Axiom 12"), not something to read out.
      if (a.text.split(/\s+/).length < 4) continue;
      const ws = words(a.text).filter((w) => w.length > 3);
      if (ws.length && ws.filter((w) => bodyWords.has(w)).length >= 0.8 * ws.length) continue;
      paragraphs.push(a.text);
      big.push(false);
      lineCount.push(1);
    }

    // Headings inside the text: a paragraph of one or two lines that reads like a title.
    const titles: number[] = [];
    paragraphs.forEach((t, i) => {
      if (lineCount[i] > 2) return;
      const next = paragraphs[i + 1];
      if (next !== undefined && /^[a-z]/.test(next)) return;
      if (titleLike(t) || (big[i] && t.length < 120 && !ENDS_SENTENCE.test(t) && t.split(/\s+/).length <= 12)) titles.push(i);
    });

    // A title set a word or two per line ("The" / "Adweek" / "Copywriting" / "Handbook") is one
    // title, not four.
    const merged: string[] = [];
    const mergedTitles: number[] = [];
    const short = (t: string) => t.split(/\s+/).length <= 3;
    paragraphs.forEach((t, i) => {
      const isTitle = titles.includes(i);
      const lastIdx = merged.length - 1;
      if (isTitle && mergedTitles.at(-1) === lastIdx && short(t) && short(paragraphs[i - 1]) && !ENDS_SENTENCE.test(merged[lastIdx])) {
        merged[lastIdx] += ` ${t}`;
        return;
      }
      merged.push(t);
      if (isTitle) mergedTitles.push(merged.length - 1);
    });
    return { page: p.page, paragraphs: merged, headings, ...(mergedTitles.length ? { titles: mergedTitles } : {}) };
  });

  // A heading at the bottom of a page whose text carries on in lowercase on the next page wasn't
  // a heading after all.
  out.forEach((p, i) => {
    const last = p.paragraphs.length - 1;
    const next = out[i + 1]?.paragraphs[0];
    if (p.titles?.includes(last) && next && /^[a-z]/.test(next)) {
      p.titles = p.titles.filter((t) => t !== last);
      if (!p.titles.length) delete p.titles;
    }
  });

  return { pages: out, bodyFontSize, needsOcr };
}

/**
 * Separates the text in a page's side margin (a quote box, a margin note) from the main block of
 * text. The main block is where the page's long lines start and end; a line sitting wholly to its
 * left or right is in the margin. Lines without positions (OCR, tests) are all main text.
 */
function splitAsides(lines: Line[]): { body: Line[]; asides: { text: string }[]; right?: number } {
  const placed = lines.filter((l) => l.x !== undefined && l.x1 !== undefined);
  const long = placed.filter((l) => l.x1! - l.x! >= 0.4);
  if (long.length < 3) return { body: lines, asides: [] };
  const left = median(long.map((l) => l.x!));
  const right = median(long.map((l) => l.x1!));
  const inMargin = (l: Line) => l.x !== undefined && l.x1 !== undefined && (l.x >= right - 0.01 || l.x1 <= left + 0.01);
  const body: Line[] = [];
  const marginLines: Line[] = [];
  for (const l of lines) (inMargin(l) ? marginLines : body).push(l);
  // Consecutive margin lines on the same side make one note.
  const asides: { text: string }[] = [];
  let note = "";
  let side: "l" | "r" | null = null;
  let lastY = -1;
  for (const l of marginLines) {
    const s = l.x! >= right - 0.01 ? "r" : "l";
    if (note && (s !== side || l.y - lastY > 0.06)) {
      asides.push({ text: note });
      note = "";
    }
    const text = l.text.replace(/\s+/g, " ").trim();
    note = !note ? text : /[a-z]-$/.test(note) && /^[a-z]/.test(text) ? note.slice(0, -1) + text : `${note} ${text}`;
    side = s;
    lastY = l.y;
  }
  if (note) asides.push({ text: note });
  return { body, asides, right };
}
