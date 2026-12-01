export type Line = {
  text: string;
  /** 0 = top of page, 1 = bottom */
  y: number;
  fontSize: number;
  /** Left and right edge, 0 = left of page, 1 = right (absent in hand-made test lines). */
  x?: number;
  x1?: number;
};
export type PageText = { page: number; lines: Line[] };
export type OutlineEntry = { title: string; page: number; depth: number };
export type ExtractedPdf = {
  pageCount: number;
  pages: PageText[];
  outline: OutlineEntry[];
  meta: { title?: string; author?: string };
};
export type HeadingCandidate = { page: number; text: string; fontSize: number };
export type CleanPage = {
  page: number;
  paragraphs: string[];
  headings: HeadingCandidate[];
  /** Indexes into `paragraphs` that are headings inside the text ("Experiences Create Ideas"): read as their own sentence. */
  titles?: number[];
};
