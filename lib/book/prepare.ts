import { titleLike } from "@/lib/pdf/clean";
import type { CleanPage } from "@/lib/pdf/types";

/** Paragraphs from OCR text: blank lines separate paragraphs; single newlines are joined. */
export function ocrParagraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.replace(/-\n(?=[a-z])/g, "").replace(/\s*\n\s*/g, " ").trim())
    .filter(Boolean);
}

/** A scanned page's paragraphs, with its headings marked (OCR has no type sizes, so by how they read). */
function ocrPage(p: CleanPage, text: string): CleanPage {
  const paragraphs = ocrParagraphs(text);
  const titles = paragraphs.flatMap((t, i) => (titleLike(t) && !/^[a-z]/.test(paragraphs[i + 1] ?? "") ? [i] : []));
  return { page: p.page, headings: p.headings, paragraphs, ...(titles.length ? { titles } : {}) };
}

/** The cleaned pages inside [start, end], with OCR text swapped in for scanned pages. */
export function pagesInRange(clean: CleanPage[], start: number, end: number, ocr: Map<number, string>): CleanPage[] {
  return clean.filter((p) => p.page >= start && p.page <= end).map((p) => (ocr.has(p.page) ? ocrPage(p, ocr.get(p.page)!) : p));
}
