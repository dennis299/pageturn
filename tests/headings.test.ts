import { describe, expect, it } from "vitest";
import { detectChapters } from "@/lib/book/chapters";
import { buildChunks } from "@/lib/book/chunk";
import { cleanPages, labelFirst, titleLike } from "@/lib/pdf/clean";
import type { CleanPage, Line, PageText } from "@/lib/pdf/types";

// Shapes taken from a real book (The Adweek Copywriting Handbook): 12 pt body text in a column
// from x 0.12 to 0.69, a margin from 0.78 to 0.93.
const at = (text: string, y: number, o: Partial<Line> = {}): Line => ({ text, y, fontSize: 12, x: 0.12, x1: 0.69, ...o });
const prose = [
  "The best copywriters in the world are those who are curious about life and read",
  "a great deal, have many hobbies, like to travel, have a variety of interests and",
  "master many skills, get bored and then look for other skills to master again.",
];
const proseLines = (y0: number) => prose.map((t, i) => at(t, y0 + i * 0.021));
const text = (pages: PageText[]) => cleanPages(pages).pages.flatMap((p) => p.paragraphs).join(" ");

describe("headings inside the text", () => {
  it("drops a section's running header in small spaced-out capitals, even on only a few pages", () => {
    const header = "U N D E R S T A N D I N G T H E P R O C E S S";
    const pages = Array.from({ length: 20 }, (_, i) => ({
      page: i + 1,
      lines: [...(i < 4 ? [at(header, 0.048, { fontSize: 7, x: 0.4, x1: 0.6 })] : []), ...proseLines(0.12)],
    }));
    expect(text(pages)).not.toMatch(/U N D E R/);
  });

  it("makes a body-size heading its own paragraph and marks it, even with little space under it", () => {
    const page: PageText = {
      page: 1,
      lines: [
        ...proseLines(0.12),
        at("Experiences Create Ideas", 0.2, { x1: 0.35 }),
        at("Our minds are like giant computers. Every experience that goes", 0.224),
        at("into your brain becomes more material to recall and assemble.", 0.245),
      ],
    };
    const [p] = cleanPages([page]).pages;
    const i = p.paragraphs.indexOf("Experiences Create Ideas");
    expect(i).toBeGreaterThan(0);
    expect(p.titles).toContain(i);
    expect(p.paragraphs[i + 1]).toMatch(/^Our minds/);
  });

  it("doesn't take the short last line of a paragraph for a heading", () => {
    const page: PageText = {
      page: 1,
      lines: [at("He said that the copy should always flow", 0.12), at("Like Water", 0.141, { x1: 0.3 }), at("And so it did.", 0.2)],
    };
    const [p] = cleanPages([page]).pages;
    expect(p.paragraphs[0]).toBe("He said that the copy should always flow Like Water");
  });

  it("puts a chapter label printed after its title first", () => {
    expect(labelFirst("General Knowledge Chapter 1")).toBe("Chapter 1: General Knowledge");
    expect(labelFirst("The Origins of This Book Introduction")).toBe("Introduction: The Origins of This Book");
    expect(labelFirst("Understanding the Process Preview")).toBe("Preview: Understanding the Process");
    expect(labelFirst("SectionOne")).toBe("Section One");
    expect(labelFirst("A Day at the Beach")).toBe("A Day at the Beach");
  });

  it("keeps a large lead-in line and the smaller line that finishes its sentence together", () => {
    const page: PageText = {
      page: 1,
      lines: [
        at("All the elements in an advertisement are primarily designed to Axiom 2", 0.5, { fontSize: 18 }),
        at("do one thing and one thing only: get you to read the first sentence.", 0.521),
      ],
    };
    expect(cleanPages([page]).pages[0].paragraphs).toEqual([
      "Axiom 2: All the elements in an advertisement are primarily designed to do one thing and one thing only: get you to read the first sentence.",
    ]);
  });

  it("leaves out a margin quote that repeats the text, and a lone margin label", () => {
    const page: PageText = {
      page: 1,
      lines: [
        ...proseLines(0.12),
        at("The best", 0.12, { fontSize: 10, x: 0.85, x1: 0.93 }),
        at("copywriters are curious", 0.141, { fontSize: 10, x: 0.78, x1: 0.93 }),
        at("about life.", 0.162, { fontSize: 10, x: 0.83, x1: 0.93 }),
        at("Axiom 12", 0.3, { fontSize: 18, x: 0.85, x1: 0.93 }),
      ],
    };
    const t = text([page]);
    expect(t).toContain("The best copywriters in the world");
    expect(t).not.toContain("copywriters are curious");
    expect(t).not.toContain("Axiom 12");
  });

  it("reads a title set one word per line as one title", () => {
    const big = { fontSize: 36, x: 0.3, x1: 0.5 };
    const page: PageText = { page: 1, lines: [at("The", 0.2, big), at("Adweek", 0.3, big), at("Handbook", 0.4, big), ...proseLines(0.6)] };
    const [p] = cleanPages([page]).pages;
    expect(p.paragraphs[0]).toBe("The Adweek Handbook");
    expect(p.titles).toEqual([0]);
  });

  it("tells titles from prose", () => {
    expect(titleLike("Don’t Worry about the First Draft")).toBe(true);
    expect(titleLike("IMPOSSIBLE-TO-TRACE GUARANTEE")).toBe(true);
    expect(titleLike("When you looked at the ad overall, you may have noticed")).toBe(false);
    expect(titleLike("Look at my background.")).toBe(false);
  });
});

describe("chapters in a book that numbers them", () => {
  it("ignores large quote boxes and lettering once 'Chapter N' headings are found", () => {
    const r = detectChapters({
      outline: [],
      bodyFontSize: 12,
      startPage: 1,
      endPage: 100,
      candidates: [
        { page: 5, text: "Introduction: The Origins of This Book", fontSize: 24 },
        { page: 10, text: "Chapter 1: General Knowledge", fontSize: 24 },
        { page: 14, text: "Axiom 1: Copywriting is a mental process the successful execution of", fontSize: 18 },
        { page: 20, text: "Chapter 2: Specific Knowledge", fontSize: 24 },
        { page: 25, text: "Tcudorp", fontSize: 18 },
        { page: 30, text: "Chapter 3: Practice", fontSize: 24 },
        { page: 33, text: "2. Honesty", fontSize: 18 },
      ],
    });
    expect(r?.map((c) => c.title)).toEqual([
      "Introduction: The Origins of This Book",
      "Chapter 1: General Knowledge",
      "Chapter 2: Specific Knowledge",
      "Chapter 3: Practice",
    ]);
  });
});

describe("headings in the spoken text", () => {
  it("reads a heading as its own sentence instead of running it into the next one", () => {
    const pages: CleanPage[] = [
      {
        page: 1,
        paragraphs: ["Chapter 1: General Knowledge", "It was a long day at the office.", "Experiences Create Ideas", "Our minds are like giant computers."],
        headings: [],
        titles: [0, 2],
      },
    ];
    const { chunks } = buildChunks(pages, [{ title: "Chapter 1: General Knowledge", page: 1 }]);
    expect(chunks[0].text).toBe("Chapter 1: General Knowledge.\nIt was a long day at the office.\nExperiences Create Ideas.\nOur minds are like giant computers.");
  });
});
